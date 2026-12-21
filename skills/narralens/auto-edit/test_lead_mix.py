"""lead_mix 自测：仅合成信号，python3 test_lead_mix.py。

覆盖：主声保持、实测 gap 命中、只降不升、静音不抬高、过载保护、渐变平滑、参数校验。
"""
import json
import unittest

import numpy as np

from lead_mix import CEILING, SILENCE_FLOOR, gain_curves, mix

SR = 48000


def _tone(seconds, freq, amp):
    t = np.arange(int(seconds * SR), dtype=np.float64) / SR
    x = amp * np.sin(2 * np.pi * freq * t)
    return np.repeat(x[:, None], 2, axis=1).astype(np.float32)


def _rms(x):
    return float(np.sqrt(np.mean(x.astype(np.float64) ** 2)))


def _one(seconds, lead="real", gap=8.0):
    return [{"start": 0.0, "end": seconds, "lead": lead, "gap": gap}]


class LeadMixTest(unittest.TestCase):
    def test_shape_dtype_and_json_report(self):
        real = _tone(2.0, 220.0, 0.3)
        music = _tone(2.0, 440.0, 0.2)
        out, report = mix(real, music, _one(2.0), sr=SR)
        self.assertEqual(out.shape, real.shape)
        self.assertEqual(out.dtype, np.float32)
        json.dumps(report)  # 必须可序列化
        self.assertEqual(report["samples"], real.shape[0])
        self.assertEqual(len(report["segments"]), 1)
        for key in ("tracks", "mix", "segments"):
            self.assertIn(key, report)
        for name in ("real", "music"):
            for key in ("input_rms_db", "input_peak", "out_rms_db", "out_peak", "gain_min", "gain_max"):
                self.assertIn(key, report["tracks"][name])

    def test_lead_preserved_and_silent_aux_not_boosted(self):
        real = _tone(1.5, 220.0, 0.3)
        music = np.zeros_like(real)
        out, report = mix(real, music, _one(1.5), sr=SR)
        np.testing.assert_array_equal(out, real)
        self.assertTrue(report["mix"]["lead_preserved"])
        self.assertIsNone(report["segments"][0]["measured_gap_db"])

    def test_sub_floor_aux_is_muted(self):
        real = _tone(1.0, 220.0, 0.3)
        music = _tone(1.0, 440.0, 1e-7)
        self.assertLess(_rms(music), SILENCE_FLOOR)
        out, _ = mix(real, music, _one(1.0), sr=SR)
        np.testing.assert_array_equal(out, real)

    def test_measured_gap_matches_request(self):
        real = _tone(2.0, 220.0, 0.3)
        music = _tone(2.0, 440.0, 0.6)
        for lead in ("real", "music"):
            out, report = mix(real, music, _one(2.0, lead=lead, gap=8.0), sr=SR)
            seg = report["segments"][0]
            self.assertAlmostEqual(seg["measured_gap_db"], 8.0, delta=0.3, msg=lead)
            self.assertAlmostEqual(seg["lead_out_peak"], 0.3 if lead == "real" else 0.6, delta=1e-3)

    def test_aux_never_boosted(self):
        real = _tone(2.0, 220.0, 0.5)
        music = _tone(2.0, 440.0, 0.05)
        out, report = mix(real, music, _one(2.0, gap=8.0), sr=SR)
        self.assertAlmostEqual(report["tracks"]["music"]["out_rms_db"],
                               report["tracks"]["music"]["input_rms_db"], delta=0.05)
        self.assertLessEqual(report["tracks"]["music"]["gain_max"], 1.0)
        self.assertLessEqual(report["tracks"]["real"]["gain_max"], 1.0)

    def test_no_clipping_with_equal_levels(self):
        real = _tone(2.0, 220.0, 0.7)
        music = _tone(2.0, 440.0, 0.7)
        out, report = mix(real, music, _one(2.0, gap=0.0), sr=SR)
        self.assertLessEqual(report["mix"]["peak"], CEILING + 1e-6)
        self.assertLessEqual(float(np.abs(out).max()), CEILING + 1e-6)
        self.assertTrue(report["mix"]["lead_preserved"])
        self.assertAlmostEqual(report["segments"][0]["lead_out_peak"], 0.7, delta=1e-3)

    def test_lead_overload_is_trimmed_and_reported(self):
        real = _tone(1.0, 220.0, 1.2)
        music = _tone(1.0, 440.0, 0.05)
        out, report = mix(real, music, _one(1.0), sr=SR)
        self.assertTrue(report["mix"]["lead_overload"])
        self.assertFalse(report["mix"]["lead_preserved"])
        self.assertLess(report["mix"]["lead_trim_db"], 0.0)
        self.assertLessEqual(float(np.abs(out).max()), CEILING + 1e-6)

    def test_alternating_segments_follow_their_lead(self):
        real = _tone(12.0, 220.0, 0.4)
        music = _tone(12.0, 440.0, 0.4)
        segs = [
            {"start": 0.0, "end": 3.0, "lead": "real", "gap": 6.0},
            {"start": 3.0, "end": 6.0, "lead": "music", "gap": 6.0},
            {"start": 6.0, "end": 9.0, "lead": "real", "gap": 12.0},
            {"start": 9.0, "end": 12.0, "lead": "music", "gap": 3.0},
        ]
        out, report = mix(real, music, segs, sr=SR)
        self.assertEqual(out.shape, real.shape)
        for seg in report["segments"]:
            self.assertAlmostEqual(seg["measured_gap_db"], seg["gap_db"], delta=2.0)
        # 第三段 gap 更大：real 段内 music 应比第一段更小
        self.assertLess(report["segments"][2]["aux_out_rms_db"], report["segments"][0]["aux_out_rms_db"])

    def test_crossfade_is_smooth_and_lead_interior_is_unity(self):
        real = _tone(2.0, 220.0, 0.4)
        music = _tone(2.0, 440.0, 0.4)
        segs = [
            {"start": 0.0, "end": 1.0, "lead": "real", "gap": 12.0},
            {"start": 1.0, "end": 2.0, "lead": "music", "gap": 12.0},
        ]
        centers, g_real, g_music = gain_curves(real, music, segs, sr=SR)
        for g in (g_real, g_music):
            self.assertGreaterEqual(float(g.min()), 0.0)
            self.assertLessEqual(float(g.max()), 1.0)
            self.assertLess(float(np.abs(np.diff(g)).max()), 0.15)  # 没有阶跃
        early = centers < 0.2 * SR
        self.assertTrue(np.all(g_real[early] == 1.0))
        late = centers > 1.8 * SR
        self.assertTrue(np.all(g_music[late] == 1.0))

    def test_rejects_bad_input(self):
        real = _tone(1.0, 220.0, 0.3)
        music = _tone(1.0, 440.0, 0.3)
        good = _one(1.0)
        cases = [
            (real, music[:-10], good),
            (real[:, 0], music, good),
            (real, music, []),
            (real, music, [{"start": 0.0, "end": 0.5, "lead": "real", "gap": 8.0}]),
            (real, music, [{"start": 0.1, "end": 1.0, "lead": "real", "gap": 8.0}]),
            (real, music, [{"start": 0.0, "end": 0.4, "lead": "real", "gap": 8.0},
                           {"start": 0.6, "end": 1.0, "lead": "music", "gap": 8.0}]),
            (real, music, [{"start": 0.0, "end": 1.0, "lead": "voice", "gap": 8.0}]),
            (real, music, [{"start": 0.0, "end": 1.0, "lead": "real", "gap": -3.0}]),
            (real, music, [{"start": 0.0, "end": 1.0, "lead": "real"}]),
            (real, music, [{"start": 0.0, "end": 1.0, "lead": "real", "gap": 8.0},
                           {"start": 1.0, "end": 1.0, "lead": "music", "gap": 8.0}]),
        ]
        for r, m, segs in cases:
            with self.assertRaises(ValueError):
                mix(r, m, segs, sr=SR)
        bad = real.copy()
        bad[5, 0] = np.nan
        with self.assertRaises(ValueError):
            mix(bad, music, good, sr=SR)
        with self.assertRaises(ValueError):
            mix(real, music, good, sr=0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
