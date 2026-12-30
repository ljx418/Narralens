"""Editing proposals never publish private material or commit themselves."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import studio_director as dr


class Session(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        shots=[dict(id=f'{i}-0',label='重复文件名',start=0,end=7,mute=False) for i in range(3)]
        self.d=dict(id='demo',mode='travel',brief='',revision='base',plan=shots)
        refs=patch.object(dr,'references',return_value=shots)
        refs.start()
        self.addCleanup(refs.stop)

    def say(self,text,**args):
        return dr.propose(self.p,self.d,dict(text=text,preview=True,**args))

    def test_withdrawal_drops_model_context_not_replay(self):
        doc=dict(mode='knowledge',brief='old')
        doc['dialog']=[dict(user='question',answer='answer',contextDigest=dr.evidence(doc))]
        self.assertEqual(dr.model_history(doc),[['question','answer']])
        doc['brief']='changed'
        self.assertEqual(dr.model_history(doc),[])
        self.assertEqual(len(doc['dialog']),1)

    def test_resume_partial_publish_preserves_foreign_bytes(self):
        d=dict(id='demo',mode='knowledge',brief='',plan=[],revision='ab12345678')
        p=self.p/'.narralens'
        target=p/'idea-abcdef12/work/cut-123456abcd'
        cover=target/'cover-wide/cover.jpg'
        cover.parent.mkdir(parents=True)
        movie=target/'mix.mp4'
        cover.write_bytes(b'cover')
        movie.write_bytes(b'film')
        src=target.with_suffix('.json')
        dr.fc.write(src,{})
        receipt=dict(state='running',phase='registering',revision=d['revision'],source=str(target.relative_to(p)),
            output='mix.mp4',hashes=[dr.fc.sha(cover),dr.fc.sha(movie)],edit=dr.fc.sha(src),context=dr.publication_context(p,d))
        dr.fc.write(p/'render-status.json',receipt)
        out=self.p/dr.EXPORT
        out.mkdir()
        existing=out/(d['revision']+'.mp4')
        existing.write_bytes(b'foreign')
        with patch.object(dr.fc,'check'),patch.object(dr,'export',side_effect=AssertionError):
            with self.assertRaisesRegex(ValueError,'collision'):dr.produce(p,d,d)
            self.assertEqual(existing.read_bytes(),b'foreign')
            existing.unlink()
            dr.produce(p,d,d)
            self.assertEqual(existing.read_bytes(),b'film')
            self.assertEqual(len(d['versions']),1)
            d['versions'].clear()
            movie.write_bytes(b'modified')
            with self.assertRaisesRegex(ValueError,'changed movie'):dr.produce(p,d,d)

    def test_progress_includes_mid_chapter_inserts(self):
        shots=[dict(chapter=1),dict(chapter=1,scene='door',artCue='松手回桌'),
               dict(chapter=1,scene='door',artCue='门把停顿'),dict(chapter=1),
               dict(chapter=2,scene='units'),dict(chapter=2,scene='units')]
        self.assertEqual(dr.art_progress(self.p,shots),
                         (self.p/'door-1',self.p/'door-2',self.p/'units-4'))

    def test_export_status_tracks_verified_chapters_only(self):
        stages=dr.art_progress(self.p,[dict(scene='review',chapter=1)]*2+
                               [dict(chapter=2),dict(scene='history',chapter=3)])
        self.assertEqual(stages,(self.p/'review-0',self.p/'history-3'))
        for stage in stages:
            stage.mkdir()
            (stage/'chapter.mp4').touch()
        dr.fc.write(self.p/'render-status.json',dict(state='running',phase='encoding'))
        with patch.object(dr,'RUNNING',{self.p}),patch.object(dr,'_ART_PROGRESS',{self.p:stages}):
            self.assertIn('0/2',dr.status(self.p)['message'])
            (stages[0]/'reuse.json').touch()
            self.assertIn('1/2',dr.status(self.p)['message'])
            (stages[1]/'reuse.json').touch()
            self.assertIn('合成',dr.status(self.p)['message'])
            dr.fc.write(self.p/'render-status.json',dict(state='running',phase='waiting',message='等候'))
            self.assertEqual(dr.status(self.p)['message'],'等候')
        self.assertEqual(dr.status(self.p)['state'],'interrupted')

    def test_elapsed_survives_refresh_and_phase_change(self):
        receipt=self.p/'render-status.json'
        with patch.dict(dr._RENDER_STARTS,{self.p:11.5}),patch.object(dr,'RUNNING',{self.p}):
            for phase,now in [('waiting',18),('encoding',91),('registering',140)]:
                dr.fc.write(receipt,dict(state='running',phase=phase))
                with patch.object(dr.time,'monotonic',return_value=now):
                    self.assertEqual(dr.status(self.p)['elapsedSeconds'],int(now-11.5))
                self.assertNotIn('elapsedSeconds',dr.fc.read(receipt))
            dr.fc.write(receipt,dict(state='done'))
            self.assertNotIn('elapsedSeconds',dr.status(self.p))

    def test_reopened_host_reads_live_progress_without_taking_over(self):
        import fcntl
        receipt=self.p/'render-status.json'
        target=self.p/'idea-0123abcd/work/cut-0123456789'
        target.mkdir(parents=True)
        dr.fc.write(target/'shot-progress.json',dict(prepared=2))
        ticket=dict(state='running',phase='encoding',message='准备中',shotCount=6,
                    source=str(target.relative_to(self.p)))
        dr.fc.write(receipt,ticket)
        with (self.p/'write.lock').open('a') as stream:
            fcntl.flock(stream,fcntl.LOCK_EX)
            self.assertIn('2/6',dr.status(self.p)['message'])
            self.assertEqual(dr.fc.read(receipt),ticket)
            for bad in (dict(shotCount=None),dict(source='../unrelated'),dict(shotCount=True)):
                dr.fc.write(receipt,dict(ticket,**bad))
                self.assertEqual(dr.status(self.p)['message'],'准备中')
        self.assertEqual(dr.status(self.p)['state'],'interrupted')

    def test_shot_progress_only_for_active_encode(self):
        receipt=self.p/'render-status.json'
        report=self.p/'shot-progress.json'
        dr.fc.write(receipt,dict(state='running',phase='encoding',message='准备中'))
        with patch.object(dr,'RUNNING',{self.p}),patch.object(dr,'_SHOT_PROGRESS',{self.p:(self.p,192)}):
            with patch.dict(dr._SHOT_PROGRESS,{self.p:(self.p/'not-started',192)}):
                self.assertEqual(dr.status(self.p)['phase'],'waiting')
                self.assertEqual(dr.fc.read(receipt)['phase'],'encoding')
            for bad in (None,True,-1,193,'完成'):
                dr.fc.write(report,dict(prepared=bad))
                self.assertEqual(dr.status(self.p)['message'],'准备中')
            dr.fc.write(report,dict(prepared=76))
            self.assertIn('76/192',dr.status(self.p)['message'])
            dr.fc.write(report,dict(prepared=192))
            self.assertIn('正在合成',dr.status(self.p)['message'])
            for marker,label in [('manifest.json','画面索引'),('ranges.json','合成画面'),
                                 ('mix.mp4','混音'),('cost.json','登记版本')]:
                (self.p/marker).touch()
                live=dr.status(self.p)
                self.assertIn(label,live['message'])
                self.assertEqual(live['state'],'running')
                self.assertEqual(dr.fc.read(receipt)['message'],'准备中')
                if marker=='manifest.json':
                    (self.p/'picture').mkdir()
                    self.assertIn('无声画面轨',dr.status(self.p)['message'])
                    (self.p/'proxy-index').mkdir()
                    self.assertIn('变化镜头',dr.status(self.p)['message'])
                    (self.p/'proxy-index/segment-index.json').touch()
                    self.assertIn('时间基',dr.status(self.p)['message'])
            dr.fc.write(receipt,dict(state='failed',message='失败'))
            self.assertEqual(dr.status(self.p)['message'],'失败')

    def test_multi(self):
        for mode in ['food','walk','travel','life']:
            self.d['mode']=mode
            self.say('第二镜静音，然后第一镜剪短一秒')
            self.assertFalse(self.d['plan'][1]['mute'])
            x=self.d['pending']
            self.assertEqual(len(x['changes']),2)
            dr.confirm(self.p,self.d,x,'apply')
            self.assertTrue(self.d['plan'][1]['mute'])
            self.assertEqual(self.d['plan'][0]['end'],6)
            dr.change(self.d,'undo')
            self.assertEqual(self.d['plan'][0]['end'],7)
            dr.change(self.d,'redo')
            self.assertTrue(self.d['plan'][1]['mute'])
            dr.change(self.d,'undo')

    def test_draft_and_stale(self):
        self.say('第二镜静音')
        x=self.d['pending']
        (self.p/'notes.json').write_text('{"notes":[]}')
        with self.assertRaises(ValueError):dr.confirm(self.p,self.d,x,'apply')
        self.say('我收回刚才的话')
        self.assertNotIn('pending',self.d)
        self.assertEqual(self.d['revision'],'base')

    def test_no_partial(self):
        for cmd in ['第二镜静音，第一镜缩短九秒','第二镜静音，然后随便改','刚才那段静音']:
            with self.assertRaises(ValueError):self.say(cmd)
            self.assertNotIn('pending',self.d)
            self.assertFalse(self.d['plan'][1]['mute'])

    def test_anchor(self):
        a=dict(id='1-0',previous='0-0',at=6)
        self.assertEqual(self.say('再往前五秒',anchor=a)['jump']['start'],1)
        self.say('刚才那段静音',anchor=a)
        self.assertTrue(self.d['pending']['plan'][0]['mute'])

    def test_idea(self):
        self.d.update(mode='knowledge',brief='问题\n来源',plan=[])
        with patch.object(dr,'ask',return_value=dict(answer='开场\n原句\n收束')),patch.object(
                dr,'references',return_value=[dict(id='b1',label='论据线索 · 来源')]):
            self.say('三句大纲',refs=[dict(id='b1')])
        dr.confirm(self.p,self.d,self.d['pending'],'apply')
        self.assertEqual(self.d['plan'][1]['label'],'原句')
        self.assertEqual(self.d['plan'][1]['references'],['b1'])
        self.d['brief']='换个问题\n来源'
        self.assertFalse(dr.stale_shots(self.d))
        self.d['brief']='修订'
        with self.assertRaises(ValueError):dr.produce(self.p,self.d,self.d)

    def test_orphan(self):
        dr.fc.write(self.p/'render-status.json',dict(state='running'))
        self.assertEqual(dr.status(self.p)['state'],'interrupted')

    def test_correct_claim(self):
        self.d.update(mode='knowledge',brief='快剪\n从15秒到14秒',plan=[])
        with patch.object(dr,'ask',return_value=dict(answer='删减两秒\n原句\n收束')),patch.object(
                dr,'references',return_value=[dict(id='b1',label='论据线索 · 从15秒到14秒')]):
            self.say('三句大纲',refs=[dict(id='b1')])
        self.assertNotIn('pending',self.d)
        self.assertEqual(self.d['plan'],[])
        self.assertIn('删减两秒',self.d['dialog'][-1]['answer'])
        with patch.object(dr,'ask',return_value=dict(answer='15秒藏在哪里？\n1. 原句\n收束')),patch.object(
                dr,'references',return_value=[dict(id='b1',label='论据线索 · 从15秒到14秒')]):
            self.say('三句大纲',refs=[dict(id='b1')])
        dr.confirm(self.p,self.d,self.d['pending'],'apply')
        self.assertEqual(self.d['plan'][0]['label'],'15秒藏在哪里？')
        self.assertEqual(self.d['plan'][1]['label'],'原句')
        self.say('第一句改成少剪一秒，好看了吗？')
        self.assertEqual(self.d['pending']['plan'][0]['label'],'少剪一秒，好看了吗？')
        self.assertEqual(self.d['pending']['plan'][1:],self.d['plan'][1:])

    def test_partial_number_is_not_evidence(self):
        self.d.update(mode='knowledge',brief='5秒\n15秒',plan=[])
        with patch.object(dr,'ask',return_value=dict(answer='5秒结束\n继续')),patch.object(
                dr,'references',return_value=[dict(id='b1',label='论据线索 · 15秒')]):
            self.say('写两句旁白',refs=[dict(id='b1')])
        self.assertNotIn('pending',self.d)
        self.assertFalse(self.d['plan'])

    def test_eating_memory(self):
        self.d['mode']='food'
        self.say('这段去掉原声，我们等了好久，终于吃到了。',anchor=dict(id='0-0'))
        self.assertTrue(self.d['pending']['plan'][0]['mute'])
        self.assertFalse(self.d['pending']['plan'][1]['mute'])

    def test_duplicate_needs_live_export(self):
        folder=self.p/dr.EXPORT
        folder.mkdir()
        base=folder/'0123456789'
        base.with_suffix('.mp4').write_bytes(b'bytes')
        base.with_suffix('.jpg').write_bytes(b'cover')
        self.d.update(revision=base.name,versions=[dict(revision=base.name,
            path=dr.EXPORT+'/'+base.name+'.mp4',cover=dr.EXPORT+'/'+base.name+'.jpg',
            sha=dr.fc.sha(base.with_suffix('.mp4')))])
        self.assertEqual(dr.produce(self.p/'.narralens',self.d,self.d)['message'],'此版已导出')
        base.with_suffix('.mp4').write_bytes(b'changed')
        with self.assertRaises(ValueError):dr.produce(self.p/'.narralens',self.d,self.d)

    def test_interrupt_before_launch(self):
        self.d.update(revision='0123456789')
        def stop(p,d,x):
            dr.cancel(d['id'])
            self.assertIn(d['id'],dr.CANCELLING)
            raise ValueError('cancel')
        with patch.object(dr,'export',side_effect=stop),self.assertRaisesRegex(ValueError,'interrupted'):
            dr.produce(self.p,self.d,self.d)
        self.assertEqual(dr.status(self.p)['state'],'interrupted')
        self.assertNotIn(self.d['id'],dr.EXPORTING)
