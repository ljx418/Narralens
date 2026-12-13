"""Small control tests: synthetic counters, no browser and no memory stress."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import json
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('budget', Path(__file__).parents[1] / 'run-resource-bounded.py')
budget = importlib.util.module_from_spec(spec)
spec.loader.exec_module(budget)


class ResourceBudgetTests(unittest.TestCase):
    def test_measured_cpu_tasks_keep_browser_and_runtime_reserves(self):
        state = dict(windows_available=4.8 * budget.GIB, wsl_available=4 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        self.assertEqual(budget.violations(state, start=True, profile='speech-align'), [])
        self.assertEqual(budget.violations(state, start=True, profile='review-encode'), [])
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, start=True, profile='heavy'))
        state['windows_available'] = 2.4 * budget.GIB
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, profile='review-encode'))
        state['windows_available'] = 1.9 * budget.GIB
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, profile='speech-align'))

    def test_inspection_budget_is_distinct_from_encoding_and_browser(self):
        state = dict(windows_available=3.5 * budget.GIB, wsl_available=4 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        self.assertEqual(budget.violations(state, start=True, profile='media-inspect'), [])
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, start=True, profile='media-edit'))
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, start=True, profile='heavy'))
        state['windows_available'] = 1.9 * budget.GIB
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, profile='media-inspect'))

    def test_unknown_windows_memory_refuses_start(self):
        state = dict(windows_available=None, wsl_available=10 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        self.assertIn('WINDOWS_MEMORY_UNAVAILABLE', budget.violations(state, start=True))

    def test_low_host_memory_refuses_even_with_free_wsl_memory(self):
        state = dict(windows_available=4.5 * budget.GIB, wsl_available=12 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, start=True))

    def test_light_edit_profile_has_lower_rss_and_keeps_host_stop_reserve(self):
        self.assertEqual(budget.PROFILES['media-edit']['rss'], 512 * budget.MIB)
        self.assertEqual(budget.PROFILES['media-edit']['cores'], 1)
        state = dict(windows_available=6 * budget.GIB, wsl_available=8 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, start=True))
        self.assertEqual(budget.violations(state, start=True, profile='media-edit'), [])
        state['windows_available'] = 3.9 * budget.GIB
        self.assertIn('WINDOWS_MEMORY_RESERVE', budget.violations(state, profile='media-edit'))

    def test_simulated_over_budget_stops_only_owned_child(self):
        # Two tiny sleeping processes; only accounting is synthetic. Do not allocate GiBs.
        sentinel = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'])
        real_table = budget.proc_table

        def fake_rss():
            return {pid: (parent, birth, 3 * budget.GIB) for pid, (parent, birth, _) in real_table().items()}

        state = dict(windows_available=10 * budget.GIB, wsl_available=10 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                log = Path(tmp) / 'result.jsonl'
                argv = ['guard', '--cache', tmp, '--log', str(log), '--',
                        sys.executable, '-c', 'import time; time.sleep(30)']
                with patch.object(sys, 'argv', argv), patch.object(budget, 'snapshot', return_value=state), \
                     patch.object(budget, 'proc_table', side_effect=fake_rss):
                    self.assertEqual(budget.main(), 3)
                self.assertIsNone(sentinel.poll(), 'Unrelated sibling must remain alive')
                text = log.read_text()
                self.assertIn('OWNED_TREE_RSS_LIMIT', text)
                self.assertIn('"remaining_owned": []', text)
        finally:
            sentinel.terminate()
            sentinel.wait(timeout=5)

    def test_fast_parent_exit_adopts_and_cleans_detached_child(self):
        state = dict(windows_available=10 * budget.GIB, wsl_available=10 * budget.GIB,
                     c_free=20 * budget.GIB, cache_disk_free=20 * budget.GIB, cache_bytes=0)
        with tempfile.TemporaryDirectory() as tmp:
            marker = Path(tmp) / 'detached-pid'
            launcher = ('import subprocess,sys,pathlib; '
                        'p=subprocess.Popen([sys.executable,"-c","import time; time.sleep(30)"],start_new_session=True); '
                        f'pathlib.Path({str(marker)!r}).write_text(str(p.pid))')
            log = Path(tmp) / 'result.jsonl'
            argv = ['guard', '--cache', tmp, '--log', str(log), '--', sys.executable, '-c', launcher]
            with patch.object(sys, 'argv', argv), patch.object(budget, 'snapshot', return_value=state):
                self.assertEqual(budget.main(), 0)
            pid = int(marker.read_text())
            self.assertNotIn(pid, budget.proc_table())
            self.assertIn('"remaining_owned": []', log.read_text())

    def test_sigterm_cleans_launched_foreground_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / 'result.jsonl'
            code = f'''
import importlib.util,sys
spec=importlib.util.spec_from_file_location('guard',{str(Path(budget.__file__))!r})
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
m.snapshot=lambda cache:dict(windows_available=10*m.GIB,wsl_available=10*m.GIB,c_free=20*m.GIB,cache_disk_free=20*m.GIB,cache_bytes=0)
sys.argv=['guard','--cache',{tmp!r},'--log',{str(log)!r},'--',sys.executable,'-c','import time; time.sleep(30)']
raise SystemExit(m.main())
'''
            wrapper = subprocess.Popen([sys.executable, '-B', '-c', code])
            try:
                deadline = time.monotonic() + 5
                started = None
                while time.monotonic() < deadline:
                    if log.exists():
                        rows = [json.loads(line) for line in log.read_text().splitlines()]
                        started = next((row for row in rows if row['event'] == 'started'), None)
                        if started:
                            break
                    time.sleep(.05)
                self.assertIsNotNone(started)
                wrapper.terminate()
                self.assertEqual(wrapper.wait(timeout=8), 3)
                self.assertNotIn(started['pid'], budget.proc_table())
                self.assertIn('SIGNAL_SIGTERM', log.read_text())
                self.assertIn('"remaining_owned": []', log.read_text())
            finally:
                if wrapper.poll() is None:
                    wrapper.kill()
                    wrapper.wait(timeout=3)


if __name__ == '__main__':
    unittest.main()
