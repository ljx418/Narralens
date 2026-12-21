#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""mv_qc.py 的自测：自产小夹具（ffmpeg lavfi）+ CLI 级端到端断言。仅用标准库。"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
QC = os.path.join(HERE, "mv_qc.py")
sys.path.insert(0, HERE)

import mv_qc as qc  # noqa: E402

FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
VCODEC = "libx264"


def make(path, vsrc=None, asrc=None, vdur=None, adur=None, extra=None):
    """用 lavfi 生成一个小夹具文件。"""
    cmd = [FFMPEG, "-hide_banner", "-nostdin", "-v", "error", "-threads", "1", "-y"]
    if vsrc:
        cmd += ["-f", "lavfi", "-i", vsrc]
    if asrc:
        cmd += ["-f", "lavfi", "-i", asrc]
    if vsrc:
        cmd += ["-c:v", VCODEC, "-pix_fmt", "yuv420p"]
    if asrc:
        cmd += ["-c:a", "aac"]
    if extra:
        cmd += extra
    cmd += [path]
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        raise AssertionError("fixture failed: %s\n%s" % (path, p.stderr.decode("utf-8", "replace")))
    return path


def run_qc(*files):
    p = subprocess.run(
        [sys.executable, QC] + list(files),
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    return p.returncode, json.loads(p.stdout.decode("utf-8")), p.stderr.decode("utf-8", "replace")


class QCTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="qcfix_")
        d = cls.tmp
        cls.good = make(
            os.path.join(d, "good.mp4"),
            "testsrc=s=160x120:r=10:d=2", "sine=f=440:d=2",
        )
        cls.black = make(
            os.path.join(d, "black.mp4"),
            "color=c=black:s=160x120:r=10:d=2", "anullsrc=r=8000:cl=mono",
            extra=["-t", "2"],
        )
        cls.freeze = make(
            os.path.join(d, "freeze.mp4"),
            "color=c=gray:s=160x120:r=10:d=3", "sine=f=440:d=3",
        )
        cls.noaudio = make(
            os.path.join(d, "noaudio.mp4"),
            "testsrc=s=160x120:r=10:d=1",
        )
        cls.mismatch = make(
            os.path.join(d, "mismatch.mp4"),
            "testsrc=s=160x120:r=10:d=1", "sine=f=440:d=3",
        )
        cls.corrupt = os.path.join(d, "corrupt.mp4")
        with open(cls.corrupt, "wb") as fh:
            fh.write(b"\x00\x01not-a-media-file" * 40)
        cls.dash = shutil.copy(cls.good, os.path.join(d, "-dash name.mp4"))
        cls.results = None

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_cli_outputs_array_in_order(self):
        rc, data, err = run_qc(self.good, self.black, self.noaudio)
        self.assertIsInstance(data, list)
        self.assertEqual(len(data), 3)
        self.assertEqual([d["file"] for d in data],
                         [self.good, self.black, self.noaudio])
        self.assertEqual(rc, 0, err)

    def test_02_good_file_metrics(self):
        _, data, _ = run_qc(self.good)
        r = data[0]
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["video"]["width"], 160)
        self.assertEqual(r["video"]["height"], 120)
        self.assertEqual(r["video"]["frames"], 20)
        self.assertAlmostEqual(r["video"]["duration"], 2.0, delta=0.2)
        self.assertEqual(r["black_time"], 0.0)
        self.assertEqual(r["freeze_time"], 0.0)
        self.assertEqual(r["silence_time"], 0.0)
        self.assertIsNotNone(r["lufs_i"])
        self.assertGreater(r["lufs_i"], -60.0)
        self.assertIsNotNone(r["true_peak_dbfs"])
        self.assertLess(r["av_duration_diff"], 0.3)
        self.assertEqual(r["decode_errors"], [])

    def test_03_black_and_silence(self):
        _, data, _ = run_qc(self.black)
        r = data[0]
        self.assertGreater(r["black_time"], 1.5)
        self.assertGreater(r["silence_time"], 1.5)
        self.assertTrue(r["events"]["black"])
        self.assertTrue(r["events"]["silence"])

    def test_04_freeze(self):
        _, data, _ = run_qc(self.freeze)
        r = data[0]
        self.assertGreater(r["freeze_time"], 2.0)
        self.assertEqual(r["black_time"], 0.0)

    def test_05_no_audio_stream(self):
        _, data, _ = run_qc(self.noaudio)
        r = data[0]
        self.assertTrue(r["ok"], r)
        self.assertIsNone(r["audio"])
        self.assertIsNone(r["lufs_i"])
        self.assertIsNone(r["av_duration_diff"])
        self.assertEqual(r["video"]["frames"], 10)

    def test_06_av_duration_diff(self):
        _, data, _ = run_qc(self.mismatch)
        r = data[0]
        self.assertGreater(r["av_duration_diff"], 1.0)

    def test_07_corrupt_file_reported(self):
        rc, data, _ = run_qc(self.corrupt)
        r = data[0]
        self.assertFalse(r["ok"])
        self.assertTrue(r["error"])
        self.assertEqual(rc, 1)
        # 失败文件不影响同批其它文件
        rc2, data2, _ = run_qc(self.corrupt, self.good)
        self.assertEqual(rc2, 1)
        self.assertTrue(data2[1]["ok"])

    def test_08_missing_file_reported(self):
        rc, data, _ = run_qc(os.path.join(self.tmp, "nope.mp4"))
        self.assertEqual(rc, 1)
        self.assertFalse(data[0]["ok"])
        self.assertIn("not a regular file", data[0]["error"])

    def test_09_dash_and_space_filename_safe(self):
        rc, data, err = run_qc(self.dash)
        self.assertEqual(rc, 0, err)
        self.assertTrue(data[0]["ok"], data[0])
        self.assertEqual(data[0]["video"]["frames"], 20)

    def test_10_thread_limit_and_cmd_shape(self):
        cmd = qc.build_decode_cmd("-x.mp4")
        self.assertEqual(cmd[cmd.index("-threads") + 1], qc.THREADS)
        self.assertEqual(cmd[cmd.index("-filter_threads") + 1], qc.THREADS)
        self.assertTrue(os.path.isabs(cmd[cmd.index("-i") + 1]))
        pcmd = qc.build_probe_cmd("-x.mp4")
        self.assertEqual(pcmd[pcmd.index("-threads") + 1], qc.THREADS)
        self.assertIn("-count_frames", pcmd)

    def test_11_no_shell_and_parsers(self):
        self.assertTrue(os.path.isabs(qc.safe_path("-x")))
        with self.assertRaises(ValueError):
            qc.safe_path("")
        with self.assertRaises(ValueError):
            qc.safe_path("a\x00b")
        t = ("black_start:0.0 black_end:1.5 black_duration:1.5\n"
             "silence_start: -0.02\n"
             "silence_end: 2.0 | silence_duration: 2.02\n"
             "[lavfi @ 0x1] lavfi.freezedetect.freeze_start: 1.0\n"
             "[lavfi @ 0x1] lavfi.freezedetect.freeze_end: 3.0 | lavfi.freezedetect.freeze_duration: 2.0\n")
        self.assertEqual(qc.parse_black(t)[0], 1.5)
        self.assertEqual(qc.parse_silence(t, 4.0)[0], 2.02)
        self.assertEqual(qc.parse_freeze(t, 4.0)[0], 2.0)
        self.assertEqual(qc.parse_errors(t), [])
        self.assertEqual(len(qc.parse_errors("[h264 @ 0x1] error while decoding MB 1\n")), 1)
        e = ("[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n"
             "    I:         -23.0 LUFS\n  Loudness range:\n    LRA:        5.0 LU\n"
             "  True peak:\n    Peak:       -1.5 dBFS\n")
        self.assertEqual(qc.parse_ebur128(e), (-23.0, 5.0, -1.5))

    def test_12_usage_error(self):
        p = subprocess.run([sys.executable, QC], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 2)
        self.assertEqual(p.stdout.decode(), "")


if __name__ == "__main__":
    unittest.main(verbosity=2)
