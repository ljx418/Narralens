import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import studio as s
import folder_cut as fc
from PIL import Image


class Director(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        home=root/'registry'
        home.mkdir()
        self.a=root/'实拍 空格'
        self.b=root/'同名素材'
        for folder,color in [(self.a,'orange'),(self.b,'blue')]:
            folder.mkdir()
            Image.effect_noise((800,600),60).convert('RGB').save(folder/'原片.jpg')
        for p in [patch.object(s,'HOME',home),patch.dict(os.environ,NARRALENS_REGISTRY=str(home))]:
            p.start()
            self.addCleanup(p.stop)
        with patch.object(s,'choose_folder',return_value=self.a):
            self.d=s.desk('open',dict(mode='food'))['project']
        self.key=self.d['id']

    def act(self,op,**args):
        return s.desk(op,dict(id=self.key,**args))['project']

    def test_director_advice_does_not_select_current_clip(self):
        ref=self.d['refs'][0]
        for text in ('三分钟纯漫步不设冲突，只保留环境声。首行只写所选的四个字，再用两句话说为什么。',
                     '只用现场声，开头如何安排','建议哪种开头','开头保留原声还是静音，为什么？'):
            with patch.object(s.director,'ask',return_value=dict(answer='慢起渐热',calls=1)) as model:
                result=self.act('chat',text=text,refs=[ref],preview=True)
                model.assert_called_once()
                self.assertFalse(result['pending'])
                self.assertFalse(result['plan'])
                self.assertEqual(result['dialog'][-1]['answer'],'慢起渐热')

    def test_local_replay_keeps_command_punctuation(self):
        text='只用！'
        result=self.act('chat',text=text,refs=[self.d['refs'][0]],preview=True)
        saved=fc.read(s.ws.resolve(s.HOME,self.key)/'project.json')
        self.assertEqual(saved['dialog'][-1]['user'],text)
        self.assertTrue(result['pending'])
        self.assertFalse(result['plan'])

    def test_local_peak_recipe_does_not_carry_sound_permission(self):
        import recipe_session
        p=self.a/'.narralens'
        d=fc.read(p/'project.json')
        row=dict(s.director.references(p,d)[0],mute=False)
        d.update(plan=[row,dict(row,start=0.2)],revision='abcdefabcd',audio=True,account='studio_a')
        def send(text):
            return s.director.propose(p,d,dict(text=text))
        send('第1镜原声限峰。')
        self.assertFalse(recipe_session.adopted(d))
        s.director.confirm(p,d,d['pending'],'apply')
        self.assertEqual(recipe_session.adopted(d)[0]['method'],'field_peak')
        send('把已采用的决定提炼成配方')
        send('确认安装 c1')
        self.assertIn('第1镜原声限峰',send('取出声音处理 r1')['message'])
        cmd='第2镜试用配方 r1'
        d['account']='studio_b'
        self.assertNotIn('第1镜原声限峰',send('取出声音处理 r1')['message'])
        self.assertIn('需要本作品',send(cmd)['message'])
        self.assertFalse(d.get('pending'))
        d['account']='studio_a'
        d['audio']=False
        with self.assertRaisesRegex(ValueError,'excluded'):send(cmd)
        d['audio']=True
        send(cmd)
        self.assertNotIn('limitPeak',d['plan'][1])
        self.assertTrue(d['pending']['plan'][1]['limitPeak'])
        self.assertEqual(d['dialog'][-1]['user'],cmd)
        s.director.confirm(p,d,d['pending'],'discard')
        send('禁用 r1')
        send(cmd)
        self.assertNotIn('pending',d)

    def test_peak_protection_requires_permission_and_preview(self):
        p=self.a/'.narralens'
        d=fc.read(p/'project.json')
        row=dict(s.director.references(p,d)[0],mute=False)
        d.update(plan=[row],revision='abcdefabcd')
        request=dict(text='第1镜原声限峰')
        with self.assertRaisesRegex(ValueError,'excluded'):
            s.director.propose(p,d,request)
        d['audio']=True
        row['mute']=True
        with self.assertRaisesRegex(ValueError,'excluded'):
            s.director.propose(p,d,request)
        row['mute']=False
        s.director.propose(p,d,request)
        self.assertNotIn('limitPeak',row)
        self.assertIn('原声限峰',d['pending']['changes'][0])
        s.director.confirm(p,d,d['pending'],'apply')
        self.assertTrue(d['plan'][0]['limitPeak'])
        s.director.change(d,'undo')
        self.assertEqual(d['plan'],[row])
        s.director.change(d,'redo')
        s.director.propose(p,d,dict(text='第1镜取消原声限峰'))
        self.assertEqual(d['pending']['plan'],[row])

    def test_field_peak_limiter_keeps_video_and_neighbor_level(self):
        import array
        import subprocess as sp
        source=self.a/'input.mp4'
        result=self.a/'out.mp4'
        sp.run(['ffmpeg','-v','error','-f','lavfi','-i','color=black:r=30:s=160x90:d=2',
                '-f','lavfi','-i','aevalsrc=0.95*sin(880*2*PI*t):s=48000:d=2',
                '-c:v','libx264','-c:a','aac',source],check=True)
        fc.limit_field_peaks([dict(frames=30,mute=False,limitPeak=True),
                               dict(frames=30,mute=False)],source,result)
        def packets(path):
            return sp.check_output(['ffmpeg','-v','error','-i',path,'-map','0:v',
                                    '-c:v','copy','-f','hash','-'])
        self.assertEqual(packets(source),packets(result))
        samples=array.array('f',sp.check_output(['ffmpeg','-v','error','-i',result,
                           '-map','0:a','-ac','1','-ar','48000','-f','f32le','-']))
        self.assertLess(max(samples[12000:36000]),.84)
        self.assertGreater(max(samples[60000:84000]),.9)
        self.assertAlmostEqual(len(samples)/48000,2,delta=.03)

    def test_roots(self):
        with patch.object(s,'choose_folder',return_value=self.b):
            d=self.act('link')
        self.assertEqual(len(d['refs']),2)
        ref=d['refs'][1]['id']
        self.act('chat',text='保留',refs=[dict(id=ref)])
        self.assertEqual(self.act('scan')['plan'][0]['id'],ref)
        (self.b/'原片.jpg').rename(self.b/'移动.jpg')
        self.assertIn('移动',self.act('scan')['plan'][0]['label'])
        self.act('collect')
        self.assertEqual(len(self.act('unlink')['refs']),2)
        self.assertTrue((self.b/'移动.jpg').is_file())
        s.action('pick',dict(id=self.key))
        self.assertEqual(fc.read(s.HOME/'recent.json')['last'],self.key)

    def test_revoke_and_reconnect(self):
        with patch.object(s,'choose_folder',return_value=self.b):
            ref=self.act('link')['refs'][1]
        self.act('chat',text='只用',refs=[ref])
        d=self.act('unlink')
        with self.assertRaisesRegex(ValueError,'stale'):
            self.act('render',revision=d['revision'])
        self.assertEqual(self.act('undo')['plan'],[])
        self.assertEqual(self.act('redo')['plan'],d['plan'])

    def test_preview_cannot_grant_sound_to_a_cut(self):
        # Even a stale album reporting sound must not override the workspace.
        p=self.a/'.narralens'
        d=fc.read(p/'project.json')
        self.assertFalse(d.get('audio'))
        book=p/d['book']/'album.json'
        album=fc.read(book)
        album['media'][0].update(previewSound=True,sound=True)
        fc.write(book,album)
        ref=s.director.references(p,d)[0]
        self.assertTrue(ref['mute'])
        plan=self.act('chat',text='只用这段',refs=[ref])['plan']
        self.assertTrue(plan[0]['mute'])
        d.update(plan=[dict(plan[0],mute=False)],revision='abcd123456')
        with self.assertRaisesRegex(ValueError,'excluded'):
            s.director.export(p,d,dict(revision=d['revision']))

    def test_reveal_only_registered_export(self):
        p=self.a/'.narralens/project.json'
        d=fc.read(p)
        f=self.a/s.sources.EXPORT/'0123456789.mp4'
        f.parent.mkdir(exist_ok=True)
        f.write_bytes(b'candidate')
        d['versions']=[dict(path=f.relative_to(self.a).as_posix(),sha=fc.sha(f))]
        fc.write(p,d)
        with patch.object(s.subprocess,'check_output',return_value='selected') as locate,patch.object(s.subprocess,'Popen') as launch:
            for index in [-1,1,False,'../a']:
                with self.assertRaises(ValueError):
                    s.desk('reveal',dict(id=self.key,film=index))
            s.desk('reveal',dict(id=self.key,film=0))
            locate.assert_called_once_with(['wslpath','-w',f],text=True)
            launch.assert_called_once_with(['explorer.exe','/select,','selected'])
            f.write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError,'changed movie'):
                s.desk('reveal',dict(id=self.key,film=0))
            self.assertEqual(launch.call_count,1)

    def test_bad_refs(self):
        with self.assertRaises(ValueError):
            s.sources.relative(self.a,'../同名素材/原片.jpg')
        (self.a/'link').symlink_to(self.b)
        self.assertEqual(len(self.act('scan')['refs']),1)
        r=self.d['refs'][0]
        with self.assertRaisesRegex(ValueError,'range'):
            self.act('chat',refs=[dict(r,end=20)],text='保留')
        fc.write(self.a/'.narralens/notes.json',dict(notes=[dict(media=r['id'],decision='exclude')]))
        self.assertIn(r['id'].split('-')[0],s.director.decisions(self.a/'.narralens')[0])
