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
            agent.poll.return_value=1
            self.assertEqual(dr.model_progress('a'),{})

    def test_pressure(self):
        for s,reason in [(point(),'ok'),(point(900),'memory'),(point(full=8),'pressure'),
                         (point(swap_io=21*M),'paging'),(point(1110),'falling'),(None,'unknown')]:
            self.assertEqual(rp.decision(s,point(at=9),B),reason)
        self.assertEqual(rp.decision(point(800),None,B,True),'ok')
        self.assertEqual(rp.decision(point(480),None,B,True),'memory')

    def test_wait_then_run_once(self):
        phases=[]
        with patch.object(rp,'sample',side_effect=[point(780),point()]), \
             patch.object(dr.time,'sleep',lambda _:phases.append(dr.status(self.p)['phase'])), \
             patch.object(dr,'export',return_value={'message':'test'}) as export:
            dr.produce(self.p,self.d,self.d)
        self.assertEqual(phases,['waiting'])
        export.assert_called_once()
        self.assertEqual(dr.status(self.p)['state'],'done')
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
