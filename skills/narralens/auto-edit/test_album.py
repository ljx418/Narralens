import io
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
import album
from album import route,session,propose,refresh
import folder_cut as fc


class Album(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.w=Path(tmp.name)/'edit'
        self.w.mkdir()
        src=self.w.parent/'raw'
        src.mkdir()
        fc.write(self.w/'grant.json',dict(root=str(src),account='demo',scope='local-preview',
                                         evidence='test',audio=True))
        for i in range(2):
            (src/f'{i}.mp4').write_bytes(bytes([i]))
        with patch.object(fc,'probe',return_value=dict(status='keep',start=1,end=6,sound=True)):
            fc.scan(self.w)
        self.album=dict(account='demo',series='show',route=route('food'),
                        session=session(self.w,'food','show'),
                        media=[dict(id=str(i),ref=ref,first=30,last=180,photo=False)
                               for i,ref in enumerate(fc.catalog(self.w)[2])])

    def plan(self,notes,**kw):
        doc=dict(account='demo',session=self.album['session'],format='narralens.reaction@1',notes=notes)
        return propose(self.w,self.album,{**doc,**kw})

    def test_dispatch(self):
        r=route('travel',{'chart':'knowledge'})
        self.assertFalse(r['sections']['chart']['album'])
        self.assertEqual(r['default']['charts'],'off')
        self.assertEqual(route('walk')['default']['narration'],'off')
        for m in ['script','music','talking','knowledge']:
            self.assertFalse(route(m)['default']['album'])

    def test_reaction(self):
        n=dict(media='0',decision='anchor',text='private')
        a=self.plan([n])
        b=self.plan([{**n,'media':'1'}])
        self.assertNotEqual(a['shots'][0]['ref'],b['shots'][0]['ref'])
        self.assertNotIn('private',str(a))
        self.assertEqual(a,self.plan([n]))
        self.assertTrue(self.plan([{**n,'decision':'silent'}])['shots'][0]['mute'])
        for notes in [[],[dict(n,revoked=True)],[dict(n,removed=True)],[dict(n,decision='note')],
                      [n,dict(n,decision='exclude')],[dict(n,**{'from':10})]]:
            with self.assertRaises(ValueError):self.plan(notes)
        for kw in [dict(account='other'),dict(session=session(self.w,'food','other'))]:
            with self.assertRaises(ValueError):self.plan([n],**kw)

    def test_withdraw(self):
        notes=dict(format='narralens.reaction@1',account='demo',session=self.album['session'],
                   notes=[dict(media='0',decision='anchor')])
        edit=self.plan(notes['notes'])
        edit.update(refresh(self.w,self.album,notes))
        fc.check(self.w,edit)
        fc.write(self.w/'first.json',edit)
        notes['notes'][0]['revoked']=True
        refresh(self.w,self.album,notes)
        with self.assertRaises(ValueError):fc.check(self.w,edit)
        self.assertEqual(fc.read(self.w/('current-'+self.album['session']+'.json'))['stale'],['first.json'])


class Build(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.serial=0
        self.prepare(120)

    def prepare(self,end,audio=True,owner=False,track=True):
        """An old standalone album uses a root grant; a new workbench grant carries an owner."""
        self.serial+=1
        tag=f'{self.serial}-{end}'
        self.w=self.root/f'edit-{tag}'
        self.w.mkdir()
        self.src=self.w.parent/f'raw-{tag}'
        self.src.mkdir()
        self.grant=dict(account='demo',scope='local-preview',evidence='test',audio=audio)
        if owner:
            self.grant.update(owner='a'*12,epoch='b'*16)
        else:
            self.grant['root']=str(self.src)
        fc.write(self.w/'grant.json',self.grant)
        (self.src/'clip.mp4').write_bytes(b'not-a-real-movie')
        with patch.object(fc,'grant',return_value=(self.grant,self.src)),                patch.object(fc,'probe',return_value=dict(status='keep',start=0,end=end,sound=track)):
            fc.scan(self.w)

    def run_build(self,progress=None,sounding=None):
        calls=[]
        tracks={}

        def fake_encode(args,seconds,report=None):
            args=[str(a) for a in args]
            calls.append((args,seconds))
            out=Path(args[-1])
            out.write_bytes(b'proxy')
            tracks[out.name]='-map' in args and '0:a:0' in args
            for percent in (0,50,100):
                if report is not None:report(percent)

        def fake_run(cmd,check=True,**kw):
            Path(cmd[-1]).write_bytes(b'poster')

        # Unless a test overrides it, the generated proxy carries exactly what was asked for.
        probe_track=sounding if sounding is not None else (lambda path: tracks.get(Path(path).name,False))
        dest=self.w/'album'
        with patch.object(album,'_encode',fake_encode),patch.object(album,'captured',lambda path,photo: None),\
                patch.object(album,'_sounding',probe_track),patch.object(album.sp,'run',fake_run),\
                patch.object(fc,'grant',return_value=(self.grant,self.src)),\
                patch.object(fc,'resolve_source',lambda w,g,root,row: root/row['rel']):
            result=album.build(self.w,dest,'food',progress=progress)
        return result,calls,dest

    def media(self,dest):
        return fc.read(dest/'album.json')['media']

    def test_build_reports_phases_and_keeps_software_fast_encode(self):
        seen=[]
        result,calls,dest=self.run_build(lambda phase,done,total,percent=None: seen.append((phase,done,total,percent)))
        self.assertEqual(result['items'],1)
        phases=[p for p,_,_,_ in seen]
        self.assertEqual(phases[0],'discover')
        self.assertEqual(phases[-1],'finish')
        self.assertIn('proxy',phases)
        self.assertEqual({p for p in phases},{'discover','proxy','finish'})
        self.assertTrue(all(total==1 for _,_,total,_ in seen))
        self.assertTrue(all(percent is None or 0<=percent<=100 for _,_,_,percent in seen))
        self.assertEqual([p for _,_,_,p in seen if p is not None],[0,50,100])
        args,seconds=calls[0]
        self.assertEqual(seconds,120.0)
        joined=' '.join(args)
        self.assertIn('-c:v libx264',joined)
        self.assertIn('-preset ultrafast',joined)
        self.assertIn('scale=640:360',joined)
        self.assertNotIn('nvenc',joined)
        self.assertIn('-map 0:a:0 -c:a aac',joined)
        self.assertIn('-ss 0.0',joined)
        self.assertIn('-t 120.0',joined)
        self.assertIn('-map_metadata -1',joined)
        self.assertTrue((dest/'album.json').is_file())

    def test_short_segment_keeps_the_larger_preview_box(self):
        self.prepare(6)
        _,calls,_=self.run_build()
        self.assertIn('scale=960:720',' '.join(calls[0][0]))

    def test_encode_reads_the_real_ffmpeg_clock(self):
        lines=['frame=1','out_time_us=-1','out_time_us=0','out_time_us=5000000','bitrate=1',
               'out_time_us=9000000','progress=end']
        seen=[]

        class Proc:
            def __init__(self,cmd,**kw):
                self.cmd=cmd
                self.stdout=io.StringIO('\n'.join(lines)+'\n')

            def wait(self):
                return 0

        with patch.object(album.sp,'Popen',Proc):
            album._encode(['-i','x'],10.0,seen.append)
        self.assertEqual(seen,[0,50,90])

        class Failing(Proc):
            def wait(self):
                return 1

        with patch.object(album.sp,'Popen',Failing):
            with self.assertRaises(ValueError):
                album._encode(['-i','x'],10.0,None)

    def test_build_without_progress_still_works(self):
        result,_,dest=self.run_build()
        self.assertEqual(result['items'],1)
        self.assertTrue((dest/'data.js').is_file())

    def test_old_album_keeps_its_sound_limits(self):
        self.prepare(6,audio=False)
        _,calls,dest=self.run_build()
        joined=' '.join(calls[0][0])
        self.assertIn('-an',joined)
        self.assertNotIn('-map 0:a:0',joined)
        m=self.media(dest)[0]
        self.assertFalse(m['sound'])
        self.assertFalse(m['previewSound'])

    def test_workbench_previews_original_sound_without_widening_the_cut(self):
        self.prepare(6,audio=False,owner=True)
        _,calls,dest=self.run_build()
        self.assertIn('-map 0:a:0 -c:a aac',' '.join(calls[0][0]))
        m=self.media(dest)[0]
        self.assertFalse(m['sound'])
        self.assertTrue(m['previewSound'])

    def test_workbench_without_a_track_stays_silent(self):
        self.prepare(6,audio=True,owner=True,track=False)
        _,calls,dest=self.run_build()
        self.assertIn('-an',' '.join(calls[0][0]))
        m=self.media(dest)[0]
        self.assertFalse(m['sound'])
        self.assertFalse(m['previewSound'])

    def test_published_sound_follows_the_generated_track(self):
        self.prepare(6,audio=False,owner=True)
        with self.assertRaises(ValueError) as caught:
            self.run_build(sounding=lambda path: False)
        self.assertEqual(str(caught.exception),'proxy sound mismatch')
        self.assertFalse((self.w/'album'/'album.json').exists())
        self.prepare(6,audio=False)
        with self.assertRaises(ValueError) as caught:
            self.run_build(sounding=lambda path: True)
        self.assertEqual(str(caught.exception),'proxy sound mismatch')


if __name__ == '__main__':
    unittest.main()
