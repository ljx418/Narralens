"""Desensitised checks for local event evidence. Only synthetic lavfi clips are used."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import perception_local as pl


def clip(path, *args):
    subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y', *args, str(path)], check=True)
    return path


class Perception(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def still(self):
        return clip(self.dir / 'still.mp4', '-f', 'lavfi', '-i', 'color=c=gray:s=320x180:r=10:d=4',
                    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p')

    def moving(self):
        return clip(self.dir / 'moving.mp4', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=4',
                    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p')

    def jump(self):
        return clip(self.dir / 'jump.mp4', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=10:d=2',
                    '-f', 'lavfi', '-i', 'color=c=white:s=320x180:r=10:d=2',
                    '-filter_complex', 'concat=n=2:v=1:a=0', '-c:v', 'libx264',
                    '-preset', 'ultrafast', '-pix_fmt', 'yuv420p')

    def test_still_clip_reports_measured_stillness_only(self):
        doc = pl.analyse(self.still(), every=0.5)
        self.assertTrue(any(a['type'] == 'still' for a in doc['actions']))
        self.assertFalse(any(a['type'] == 'motion' for a in doc['actions']))
        self.assertTrue(all(a['kind'] == 'action' for a in doc['actions']))

    def test_brightness_jump_is_measured_and_only_interpreted(self):
        doc = pl.analyse(self.jump(), every=0.25)
        jumps = [a for a in doc['actions'] if a['type'] == 'brightness_change']
        self.assertEqual(len(jumps), 1)
        self.assertGreaterEqual(jumps[0]['values']['delta'], 12)
        self.assertLess(jumps[0]['values']['mean_before'], jumps[0]['values']['mean_after'])
        claims = [s for s in doc['speculation'] if '切换' in s['claim']]
        self.assertEqual(len(claims), 1)
        self.assertEqual(claims[0]['kind'], 'speculation')
        self.assertTrue(claims[0]['basis'])
        self.assertIn(claims[0]['confidence'], pl.CONFIDENCE)

    def test_moving_clip_reports_motion_actions(self):
        doc = pl.analyse(self.moving(), every=0.25)
        self.assertTrue(any(a['type'] == 'motion' for a in doc['actions']))
        for a in doc['actions']:
            self.assertGreaterEqual(a['values'].get('motion', a['values'].get('motion_max', 0)), 0)

    def test_budget_caps_frames_and_widens_the_cadence(self):
        doc = pl.sample(self.moving(), every=0.05, seconds=4, budget=8)
        self.assertLessEqual(len(doc['frames']), 8)
        self.assertGreater(doc['sampling']['effectiveEvery'], doc['sampling']['requestedEvery'])
        self.assertEqual(doc['sampling']['frames'], len(doc['frames']))

    def test_sampling_stays_inside_the_requested_window(self):
        doc = pl.sample(self.moving(), start=2, seconds=1, every=0.5)
        self.assertAlmostEqual(doc['frames'][0]['t'], 2.0, places=6)
        self.assertAlmostEqual(doc['sampling']['seconds'], 1.0, places=6)
        self.assertLessEqual(doc['frames'][-1]['t'], 3.0)
        self.assertTrue(all(2.0 <= f['t'] <= 3.0 for f in doc['frames']))

    def test_refusals(self):
        source = self.moving()
        (self.dir / 'notes.txt').write_text('not a video', 'utf-8')
        for bad in [self.dir / 'missing.mp4', self.dir, self.dir / 'notes.txt']:
            with self.assertRaises(ValueError):
                pl.sample(bad)
        for kw in [dict(start=-1), dict(every=0), dict(every=float('nan')), dict(seconds=0),
                   dict(budget=0), dict(budget=pl.MAX_FRAMES + 1), dict(budget=True),
                   dict(box=(8, 8)), dict(box=(320.0, 180)), dict(start=float('inf'))]:
            with self.assertRaises(ValueError):
                pl.sample(source, **kw)
        with self.assertRaises(ValueError):
            pl.sample(source, start=99)

    def test_actions_and_speculation_never_mix(self):
        doc = pl.analyse(self.jump(), every=0.25)
        claims = {s['claim'] for s in doc['speculation']}
        for a in doc['actions']:
            self.assertEqual(a['kind'], 'action')
            self.assertIsInstance(a['values'], dict)
            self.assertTrue(a['values'])
            for value in a['values'].values():
                self.assertIsInstance(value, (int, float, list))
        for s in doc['speculation']:
            self.assertEqual(s['kind'], 'speculation')
            self.assertIn(s['confidence'], pl.CONFIDENCE)
            self.assertTrue(s['basis'])
            for item in s['basis']:
                self.assertIn(item['metric'], ('mean', 'motion'))
                self.assertIsInstance(item['value'], (int, float))
        self.assertFalse(claims & {a.get('claim') for a in doc['actions']})
        self.assertTrue(any('未做模型推理' in line for line in doc['limits']))

    def test_same_clip_gives_the_same_evidence(self):
        source = self.jump()
        first = json.dumps(pl.analyse(source, every=0.25), sort_keys=True)
        second = json.dumps(pl.analyse(source, every=0.25), sort_keys=True)
        self.assertEqual(first, second)

    def test_sampling_writes_nothing_next_to_the_source(self):
        source = self.moving()
        before = sorted(p.name for p in self.dir.iterdir())
        pl.analyse(source, every=0.5)
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), before)

    def test_command_line_prints_json(self):
        import io
        from contextlib import redirect_stdout
        out = io.StringIO()
        with redirect_stdout(out):
            pl.main([str(self.still()), '--every', '1', '--budget', '4'])
        doc = json.loads(out.getvalue())
        self.assertEqual(doc['sampling']['budget'], 4)
        self.assertIn('limits', doc)


if __name__ == '__main__':
    unittest.main()
