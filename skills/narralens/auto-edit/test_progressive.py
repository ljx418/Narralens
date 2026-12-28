import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import studio as s
import progressive as pg


class Progressive(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base=Path(tmp.name)
        home=base/'registry'
        home.mkdir()
        self.folder=base/'试 带空格'
        self.folder.mkdir()
        for ctx in [patch.object(s,'HOME',home),patch.dict(os.environ,NARRALENS_REGISTRY=str(home)),
                    patch.object(s,'choose_folder',return_value=self.folder)]:
            ctx.start()
            self.addCleanup(ctx.stop)
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=30',
            '-t','3','-c:v','libx264','-threads','1',self.folder/'a.mp4'],check=True)

    def start(self):
        d=s.desk('open',dict(mode='food'))['project']
        self.key=d['id']
        self.p=self.folder/'.narralens'
        self.w=pg.worker(self.p,d)
        return d

    def wait(self):
        for _ in range(300):
            if not self.w.snapshot()['active']:return
            time.sleep(.05)
        self.fail('worker timed out')

    def test_preempt_resume_and_cancel(self):
        with patch.object(pg.Worker,'kick'):
            d=self.start()
            uid=next(iter(self.w.items))
            for op in ['pause','cancel']:
                s.queue_status(self.key,dict(op=op,item=uid))
            self.assertEqual(self.w.snapshot()['items'][0]['state'],'cancelled')
            s.queue_status(self.key,dict(op='retry',item=uid))
            pg._workers.pop(self.w.w)
            self.w=pg.worker(self.p,d)
            self.assertTrue(self.w.snapshot()['paused'])
        s.queue_status(self.key,dict(op='resume'))
        self.wait()
        self.assertEqual(self.w.snapshot()['items'][0]['engine'],'direct')

    def test_isolate_failure_preserve_id_and_notes(self):
        (self.folder/'broken.mp4').write_bytes(b'not video')
        self.start()
        self.wait()
        ready,bad=self.w.snapshot()['items']
        self.assertEqual([ready['state'],bad['state']],['ready','failed'])
        self.assertEqual(self.w.rows[ready['ref']]['digest'],s.fc.sha(self.folder/'a.mp4'))
        r=s.desk('chat',dict(id=self.key,text='只用这段',refs=[dict(id=ready['id'],start=.3,end=2)],preview=True))
        s.desk('apply',dict(id=self.key,token=r['project']['pending']['token']))
        (self.folder/'broken.mp4').unlink()
        d=s.desk('scan',dict(id=self.key,sound=False))['project']
        self.w=pg.worker(self.p,d)
        self.wait()
        self.assertEqual(d['plan'][0]['id'],d['refs'][0]['id'])
        self.assertEqual(d['refs'][0]['id'],ready['id'])
        self.assertTrue(d['refs'][0]['mute'])
        (self.folder/'a.mp4').write_bytes(b'different')
        with self.assertRaises(ValueError):pg.local(self.w.w,self.w.rows[ready['ref']])

    def test_temporal_preview(self):
        with patch.object(pg.Worker,'kick'):
            self.start()
            m=next(iter(self.w.items.values()))
            with self.assertRaises(ValueError):self.w.command(dict(op='preview',item=m['id'],at=float('nan')))
            self.w.command(dict(op='priority',item=m['id']))
            self.assertEqual(len(self.w.todo),1)

    def open_work(self,**kw):
        d=s.desk('open',dict(mode='food',**kw))['project']
        self.key=d['id']
        self.p=self.folder/'.narralens'
        self.w=pg.worker(self.p,d)
        return d

    def with_track(self):
        """Give the synthetic clip one real audio track; no private material is involved."""
        src=self.folder/'a.mp4'
        tmp=self.folder/'sounding.mp4'
        subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-i',str(src),'-f','lavfi','-i',
                        'sine=frequency=440:duration=3','-c:v','copy','-c:a','aac','-shortest',
                        str(tmp)],check=True)
        tmp.replace(src)

    def test_silent_source_never_claims_sound(self):
        self.start()
        self.wait()
        item=self.w.snapshot()['items'][0]
        self.assertEqual(item['engine'],'direct')
        self.assertFalse(item['sound'])
        self.assertFalse(item['previewSound'])

    def test_preview_carries_original_sound_without_widening_the_cut(self):
        self.with_track()
        d=self.open_work()
        self.wait()
        item=self.w.snapshot()['items'][0]
        self.assertFalse(self.w.g['audio'])
        self.assertFalse(d['audio'])
        self.assertFalse(item['sound'])
        self.assertTrue(item['previewSound'])
        self.assertTrue(pg.sounding(self.w.file.parent/item['url']))

    def test_revoking_the_cut_permission_keeps_the_local_preview(self):
        self.with_track()
        self.open_work(sound=True)
        self.wait()
        first=self.w.snapshot()['items'][0]
        self.assertTrue(first['sound'])
        self.assertTrue(first['previewSound'])
        d=s.desk('scan',dict(id=self.key,sound=False))['project']
        self.w=pg.worker(self.p,d)
        self.wait()
        item=self.w.snapshot()['items'][0]
        self.assertFalse(self.w.g['audio'])
        self.assertFalse(d['audio'])
        self.assertFalse(item['sound'])
        self.assertTrue(item['previewSound'])
        self.assertTrue(pg.sounding(self.w.file.parent/item['url']))

    def test_cached_silent_proxy_is_not_reused_as_sounding(self):
        self.with_track()
        self.open_work(sound=True)
        self.wait()
        item=self.w.snapshot()['items'][0]
        album_dir=self.w.file.parent
        proxy=album_dir/item['url']
        silent=album_dir/'silent.mp4'
        subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-i',str(proxy),'-an','-c:v','copy',
                        str(silent)],check=True)
        silent.replace(proxy)
        self.assertFalse(pg.sounding(proxy))
        row=self.w.rows[item['ref']]
        # The recorded stamp no longer matches the file, so nothing may be trusted.
        self.assertIsNone(pg.cached(album_dir,item,row))
        # A legacy record without a stamp is probed: a silent proxy is never reused for a
        # source that carries a track, and it is only kept as the silent preview it is.
        legacy={k:v for k,v in item.items() if k!='previewStamp'}
        self.assertIsNone(pg.cached(album_dir,legacy,dict(row,sound=True)))
        self.assertIs(pg.cached(album_dir,legacy,dict(row,sound=False)),False)
        with patch.object(pg.Worker,'kick'):
            d=s.desk('scan',dict(id=self.key,sound=True))['project']
            fresh=s.fc.read(self.p/d['source']/'album'/'album.json')['media'][0]
        self.assertEqual(fresh['state'],'queued')
        self.assertFalse(fresh['previewSound'])
        self.w=pg.worker(self.p,d)
        self.w.kick()
        self.wait()
        item=self.w.snapshot()['items'][0]
        self.assertTrue(item['previewSound'])
        self.assertTrue(pg.sounding(self.w.file.parent/item['url']))
