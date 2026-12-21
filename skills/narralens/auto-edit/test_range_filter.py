"""NL-022 range_filter 自测：仅标准库，python3 test_range_filter.py。"""
import copy
import math
import unittest

from range_filter import REASON_CODES, decide


def row(t, mean=120.0, std=40.0, sharp=180.0):
    return {"t": t, "mean": mean, "std": std, "sharp": sharp}


def clip(n=6, duration=6.0, **kw):
    return [row(round(i * duration / (n - 1), 3), **kw) for i in range(n)]


class DecideTest(unittest.TestCase):
    def test_clean_keeps_full_range(self):
        out = decide(6.0, clip())
        self.assertEqual(out, {"status": "keep", "start": 0.0, "end": 6.0,
                               "reasons": ["CLEAN"], "override": None})

    def test_head_black_suggests_trimmed_start(self):
        rows = clip()
        rows[0] = row(0.0, mean=4.0, std=2.0, sharp=1.0)
        out = decide(6.0, rows)
        self.assertEqual((out["status"], out["start"], out["end"]), ("keep", 0.6, 6.0))
        self.assertEqual(out["reasons"], ["HEAD_BLACK"])

    def test_tail_blur_suggests_trimmed_end(self):
        rows = clip()
        rows[-1] = row(6.0, sharp=3.0)
        out = decide(6.0, rows)
        self.assertEqual((out["status"], out["start"], out["end"]), ("keep", 0.0, 5.4))
        self.assertEqual(out["reasons"], ["TAIL_BLUR"])

    def test_head_and_tail_both_trimmed(self):
        rows = clip()
        rows[0] = row(0.0, mean=250.0, std=3.0, sharp=1.0)
        rows[-1] = row(6.0, mean=6.0, std=1.0, sharp=0.5)
        out = decide(6.0, rows)
        self.assertEqual((out["status"], out["start"], out["end"]), ("keep", 0.6, 5.4))
        self.assertEqual(out["reasons"], ["HEAD_WHITE", "TAIL_BLACK"])

    def test_all_bad_reviews_full_range(self):
        out = decide(6.0, clip(mean=3.0, std=1.0, sharp=0.0))
        self.assertEqual((out["status"], out["start"], out["end"]), ("review", 0.0, 6.0))
        self.assertEqual(out["reasons"], ["ALL_BAD"])

    def test_middle_bad_reviews(self):
        rows = clip()
        rows[3] = row(3.6, sharp=2.0)
        out = decide(6.0, rows)
        self.assertEqual((out["status"], out["start"], out["end"]), ("review", 0.0, 6.0))
        self.assertEqual(out["reasons"], ["MID_BLUR"])

    def test_too_short_usable_range_reviews(self):
        rows = [row(0.0, mean=5.0, std=1.0, sharp=0.0), row(0.2), row(0.4),
                row(0.6, mean=5.0, std=1.0, sharp=0.0), row(0.8, mean=5.0, std=1.0, sharp=0.0),
                row(1.0, mean=5.0, std=1.0, sharp=0.0)]
        out = decide(1.0, rows)
        self.assertEqual((out["status"], out["start"], out["end"]), ("review", 0.0, 1.0))
        self.assertIn("TOO_SHORT", out["reasons"])

    def test_low_evidence_reviews(self):
        self.assertEqual(decide(6.0, [])["reasons"], ["LOW_EVIDENCE"])
        self.assertEqual(decide(6.0, [row(0.0), row(6.0)])["status"], "review")
        sparse = [row(0.0), row(0.5), row(6.0)]
        out = decide(6.0, sparse)
        self.assertEqual((out["status"], out["reasons"]), ("review", ["LOW_EVIDENCE"]))

    def test_never_auto_excludes(self):
        cases = [clip(), clip(mean=2.0, std=1.0, sharp=0.0), clip(n=2), []]
        for rows in cases:
            self.assertIn(decide(6.0, rows)["status"], ("keep", "review"))

    def test_override_keep_exclude_trim(self):
        rows = clip(mean=2.0, std=1.0, sharp=0.0)
        keep = decide(6.0, rows, {"action": "keep"})
        self.assertEqual((keep["status"], keep["start"], keep["end"], keep["override"]),
                         ("keep", 0.0, 6.0, "keep"))
        self.assertEqual(keep["reasons"], ["ALL_BAD", "MANUAL_KEEP"])
        cut = decide(6.0, rows, {"action": "exclude"})
        self.assertEqual((cut["status"], cut["override"]), ("exclude", "exclude"))
        trim = decide(6.0, clip(), {"action": "trim", "start": 1.5, "end": 4.5})
        self.assertEqual((trim["status"], trim["start"], trim["end"], trim["override"]),
                         ("keep", 1.5, 4.5, "trim"))
        self.assertEqual(trim["reasons"], ["CLEAN", "MANUAL_TRIM"])

    def test_input_not_mutated_and_deterministic(self):
        rows = clip()
        rows[0] = row(0.0, mean=3.0, std=1.0, sharp=0.0)
        before = copy.deepcopy(rows)
        self.assertEqual(decide(6.0, rows), decide(6.0, rows))
        self.assertEqual(rows, before)

    def test_reasons_are_fixed_codes(self):
        for rows in (clip(), clip(mean=1.0, std=0.0, sharp=0.0), [row(0.0), row(6.0)]):
            for code in decide(6.0, rows)["reasons"]:
                self.assertIn(code, REASON_CODES)


class ValidationTest(unittest.TestCase):
    def test_rejects_non_finite_and_out_of_range(self):
        bad = [
            (float("nan"), clip()), (float("inf"), clip()), (0.0, clip()), (-1.0, clip()),
            (6.0, [row(0.0, mean=float("nan"))]), (6.0, [row(0.0, mean=300.0)]),
            (6.0, [row(0.0, mean=-1.0)]), (6.0, [row(0.0, std=-0.1)]),
            (6.0, [row(0.0, sharp=float("inf"))]), (6.0, [row(7.0)]), (6.0, [row(-0.5)]),
            (6.0, [row(1.0), row(0.5)]), (6.0, [{"t": 1.0}]), (6.0, [1.0]),
            (6.0, [row(0.0, mean=True)]), (6.0, [row("0")]), ("6", clip()),
        ]
        for duration, rows in bad:
            with self.assertRaises(ValueError):
                decide(duration, rows)

    def test_rejects_bad_override(self):
        for override in ({"action": "delete"}, {}, {"action": "trim", "start": 2.0, "end": 2.0},
                        {"action": "trim", "start": 3.0, "end": 1.0},
                        {"action": "trim", "start": 0.0, "end": 9.0},
                        {"action": "trim", "start": 0.0, "end": float("nan")},
                        {"action": "trim", "start": -1.0, "end": 2.0}, "keep"):
            with self.assertRaises(ValueError):
                decide(6.0, clip(), override)

    def test_accepts_boundary_values(self):
        rows = [row(0.0, mean=0.0, std=0.0, sharp=0.0), row(3.0, mean=255.0, std=0.0, sharp=0.0),
                row(6.0, mean=120.0, std=0.0, sharp=0.0)]
        self.assertEqual(decide(6.0, rows)["status"], "review")
        self.assertTrue(math.isfinite(decide(6.0, rows)["start"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
