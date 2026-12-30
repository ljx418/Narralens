import json
import runpy
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import studio_director as dr

rp=dr.review_pressure
M=1024**2
B=512*M


def point(mib=1500, **fields):
    return dict(dict(available=mib*M,full=0,some=0,at=10,swap_io=0),**fields)


class Pressure(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        self.d=dict(id='test',mode='food',plan=[],revision='a123456789')

    def test_model_phase_is_private_and_scoped_to_running_project(self):
        from io import BytesIO
        from unittest.mock import Mock
        agent=Mock(stderr=BytesIO(b'studio-phase load\nsecret\nstudio-phase private detail\n'))
        agent.poll.return_value=None
        with patch.object(dr,'PROCESS',agent),patch.dict(dr.ACTIVE,{'a':agent,'b':Mock()}):
            dr.watch_model(agent)
            self.assertEqual(dr.model_progress('a'),dict(phase='load'))
            self.assertEqual(dr.model_progress('b'),{})
            self.assertEqual(dr.model_progress('other'),{})
            agent.stderr=BytesIO(b'studio-load 45\nstudio-load 112\nstudio-load bad\n')
            dr.watch_model(agent)
            self.assertEqual(dr.model_progress('a'),dict(phase='load',loadPercent=45))
            self.assertEqual(dr.model_progress('b'),{})
            agent.stderr=BytesIO(b'studio-phase context\nstudio-load 90\n')
            dr.watch_model(agent)
            self.assertEqual(dr.model_progress('a'),dict(phase='context'))
            agent.poll.return_value=1
            self.assertEqual(dr.model_progress('a'),{})

    def test_pressure(self):
        for s,reason in [(point(),'ok'),(point(900),'memory'),(point(full=8),'pressure'),
                         (point(swap_io=21*M),'paging'),(point(1110),'falling'),(None,'unknown')]:
            self.assertEqual(rp.decision(s,point(at=9),B),reason)
        self.assertEqual(rp.decision(point(800),None,B,True),'ok')
        self.assertEqual(rp.decision(point(480),None,B,True),'memory')

    def test_render_done_requires_registration(self):
        import studio
        self.d.update(brief='',comments=[],position=0,versions=[])
        dr.fc.write(self.p/'project.json',self.d)
        def register(root,doc,request):
            doc['versions'].append(dict(revision=doc['revision']))
            return dict(message='registered')
        with patch.object(studio.ws,'resolve',return_value=self.p), \
             patch.object(studio.sources,'checked',return_value=self.p), \
             patch.object(studio,'info',return_value={}), \
             patch.object(dr,'produce',return_value=dict(message='not saved')) as produce:
            with self.assertRaisesRegex(ValueError,'export'):
                studio.desk('render', self.d)
            self.assertFalse((self.p/'render-status.json').exists())
            produce.side_effect=register
            studio.desk('render', self.d)
            self.assertEqual(dr.status(self.p)['state'],'done')
            self.assertEqual(dr.fc.read(self.p/'project.json')['versions'][0]['revision'],self.d['revision'])

    def test_wait_then_run_once(self):
        phases=[]
        with patch.object(rp,'sample',side_effect=[point(780),point()]), \
             patch.object(dr.time,'sleep',lambda _:phases.append(dr.status(self.p)['phase'])), \
             patch.object(dr,'export',return_value={'message':'test'}) as export:
            dr.produce(self.p,self.d,self.d)
        self.assertEqual(phases,['waiting'])
        export.assert_called_once()
        # produce() alone cannot sign off a persisted version. Only desk() can.
        self.assertEqual(dr.status(self.p)['state'],'interrupted')
        self.assertFalse(dr.ENCODER.locked())

    def test_owned_budget_failure_does_not_request_redrawing(self):
        with patch.object(rp,'sample',return_value=point()),patch.object(
                dr,'export',side_effect=ValueError('render memory limit')):
            with self.assertRaisesRegex(ValueError,'render memory limit'):
                dr.produce(self.p,self.d,self.d)
        receipt=dr.status(self.p)
        self.assertEqual(receipt['state'],'failed')
        self.assertIn('内存预算',receipt['message'])
        self.assertNotIn('更新过期图解',receipt['message'])
        self.assertFalse(dr.ENCODER.locked())

    def test_cancel_queued(self):
        with dr.ENCODER, patch.object(rp,'sample',return_value=point()), \
             patch.object(dr.time,'sleep',lambda _:dr.cancel('test')),patch.object(dr,'export') as export:
            with self.assertRaisesRegex(ValueError,'interrupted'):
                dr.produce(self.p,self.d,self.d)
            export.assert_not_called()
            self.assertTrue(dr.ENCODER.locked())
        self.assertEqual(dr.status(self.p)['state'],'interrupted')

    def test_guard_compatibility(self):
        script=Path(rp.__file__).with_name('run-resource-bounded.py')
        guard=runpy.run_path(str(script))
        log=self.p/'guard'
        argv=[str(script),'--allow-windows-paging','--observe-cache-disk-only','--preflight-only',
              '--profile','review-encode','--cache',str(self.p),'--log',str(log)]
        def probe(pressure,adaptive=True,free=100*1024*M):
            snapshot=dict(windows_available=None,wsl_available=1500*M,wsl_swap_free=0,
                          c_free=free,cache_disk_free=free,cache_bytes=0)
            with patch.dict(sys.modules,review_pressure=rp),patch.object(rp,'sample',return_value=pressure), \
                 patch.dict(guard['main'].__globals__,snapshot=lambda _:snapshot), \
                 patch.object(sys,'argv',argv+(['--adaptive-review'] if adaptive else [])):
                return guard['main']()
        self.assertEqual(probe(point(),False),3)
        self.assertEqual(probe(point()),0)
        self.assertEqual(probe(None),75)
        self.assertEqual(probe(point(full=7)),75)
        self.assertEqual(probe(point(),free=M),3)
        self.assertNotIn('started',[json.loads(l)['event'] for l in log.read_text().splitlines()])

    def test_model_checks_before_loading(self):
        model=self.p/'test.gguf'
        model.write_bytes(b'weight')
        env=dict(NARRALENS_GGUF=str(model),NARRALENS_GPU='cuda')
        with patch.object(dr,'PROCESS',None),patch.object(dr,'model_env',return_value=env), \
             patch.object(dr.sp,'Popen') as spawn,patch.object(rp,'sample',return_value=point()), \
             patch.object(dr.sp,'check_output',return_value='0\n'):
            with self.assertRaisesRegex(ValueError,'gpu busy'):dr.prepare_model()
            spawn.assert_not_called()

    def test_desktop_budget_matches_guard(self):
        guard=runpy.run_path(str(Path(rp.__file__).with_name('run-resource-bounded.py')))
        self.assertEqual(guard['PROFILES']['review-encode']['rss'],rp.REVIEW_RSS)

    def test_ask_does_not_preload_during_export(self):
        with dr.ENCODER,patch.object(dr,'PROCESS',None),patch.object(dr,'prepare_model') as load:
            with self.assertRaisesRegex(ValueError,'busy'):
                dr.ask(self.d,'测试',[])
            load.assert_not_called()


class NarrationBus(unittest.TestCase):
    def test_full_voice_requires_grant_and_exact_clock(self):
        import wave
        import folder_cut as fc
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            voice=root/'voice.wav'
            with wave.open(str(voice),'wb') as out:
                out.setparams((2,2,48000,0,'NONE','NONE'))
                out.writeframes(bytes(1600*4))
            row=dict(kind='audio',rel=voice.name,sample=fc.fingerprint(voice),
                     status='keep',start=0,end=1)
            grant=dict(audio=False)
            track=dict(ref='v',offset=0,sha256=fc.sha(voice),purpose='local approved narration',
                       segments=[dict(start=0,end=1,lead='voice',gap=10)])
            edit=dict(collection='knowledge',shots=[dict(frames=30,mute=True)],soundtrack=track)
            with patch.object(fc,'catalog',return_value=(grant,root,{'v':row})),patch.object(fc.sp,'run') as run:
                args=(root,edit,root/'video.mp4',root/'mix.mp4')
                with self.assertRaisesRegex(ValueError,'audio permission'):
                    fc.local_audio(*args)
                grant['audio']=True
                with self.assertRaisesRegex(ValueError,'narration clock'):
                    fc.local_audio(*args)
                run.assert_not_called()

    def test_truncated_and_silent_voice_never_published(self):
        import wave
        import folder_cut as fc
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            voice=root/'voice.wav'
            with wave.open(str(voice),'wb') as out:
                out.setparams((2,2,48000,0,'NONE','not compressed'))
                out.writeframes(bytes(48000*4))
            raw=voice.read_bytes()
            for data,reason in [(raw[:-400],'short track'),(raw,'narration levels'),(bytes(5000),'narration format')]:
                voice.write_bytes(data)
                row=dict(kind='audio',rel=voice.name,sample=fc.fingerprint(voice),
                         status='keep',start=0,end=1)
                track=dict(ref='v',offset=0,sha256=fc.sha(voice),purpose='local approved narration',
                           segments=[dict(start=0,end=1,lead='voice',gap=10)])
                edit=dict(collection='knowledge',shots=[dict(frames=30,mute=True)],soundtrack=track)
                with patch.object(fc,'catalog',return_value=(dict(audio=True),root,{'v':row})):
                    with self.assertRaisesRegex(ValueError,reason):
                        fc.local_audio(root,edit,root/'video.mp4',root/'mix.mp4')
                    self.assertFalse((root/'mix.mp4').exists())

    def test_short_take_meter_padding_never_reaches_output(self):
        import subprocess
        import folder_cut as fc
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            voice=root/'voice.wav'
            movie=root/'video.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=s=64x64:r=30:d=0.2',
                            '-f','lavfi','-i','sine=sample_rate=48000:duration=0.2',
                            '-map','0:v',movie,'-map','1:a','-ac','2',voice],check=True)
            row=dict(kind='audio',rel=voice.name,sample=fc.fingerprint(voice),
                     status='keep',start=0,end=1)
            track=dict(ref='v',offset=0,sha256=fc.sha(voice),purpose='local approved narration',
                       segments=[dict(start=0,end=.2,lead='voice',gap=12)])
            edit=dict(collection='knowledge',shots=[dict(frames=6,mute=True)],soundtrack=track)
            with patch.object(fc,'catalog',return_value=(dict(audio=True),root,{'v':row})):
                fc.local_audio(root,edit,movie,root/'mix.mp4')
                track['purpose']='local preset narration'
                with patch.object(fc.sp, 'check_output', side_effect=AssertionError('full PCM capture')):
                    fc.local_audio(root,edit,movie,root/'preset.mp4')
                self.assertEqual(fc.read(root/'preset.json')['roles']['voice'],track['purpose'])
            seconds=subprocess.check_output(['ffprobe','-v','error','-select_streams','a:0',
                '-show_entries','stream=duration','-of','csv=p=0',root/'mix.mp4'])
            self.assertAlmostEqual(float(seconds),.2,places=2)
