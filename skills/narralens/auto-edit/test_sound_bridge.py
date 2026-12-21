"""NL-024/027 sound_bridge 自测：仅标准库，python3 test_sound_bridge.py。

合成正弦做 FFmpeg 实测：总样本数、J/L 边界效果、静音镜头不混入与拒绝。
"""
import array
import copy
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import wave

from sound_bridge import BRIDGE_SAMPLES, SAMPLES_PER_FRAME, audio_filter

RATE = 48000
D = BRIDGE_SAMPLES
CLIPS3 = [{"frames": 30, "mute": False}, {"frames": 45, "mute": False}, {"frames": 20, "mute": False}]
FREQS3 = (200.0, 400.0, 800.0)
S1, S2, S3 = (clip["frames"] * SAMPLES_PER_FRAME for clip in CLIPS3)
TOTAL3 = S1 + S2 + S3
MUTE_CLIPS = [{"frames": 20, "mute": False}, {"frames": 10, "mute": True}, {"frames": 15, "mute": False}]
MUTE_FREQS = (300.0, 500.0, 700.0)


def _write_sine(path, frames, freq):
    total = frames * SAMPLES_PER_FRAME
    step = 2 * math.pi * freq / RATE
    buf = array.array("h")
    for i in range(total):
        value = int(0.5 * 32767 * math.sin(step * i))
        buf.append(value)
        buf.append(value)
    if sys.byteorder != "little":
        buf.byteswap()
    with wave.open(path, "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(buf.tobytes())


def _render(workdir, clips, bridges, freqs, real_frames=None):
    """按 export-candidate.ts 的形状跑 FFmpeg：输入 0 占位，音频输入序号 1..N，输出 [mix]。"""
    filter_text = audio_filter(clips, bridges)
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "testsrc=size=16x16:rate=30:duration=1"]
    for i, clip in enumerate(clips, 1):
        path = os.path.join(workdir, f"in{i}.wav")
        frames = clip["frames"] if real_frames is None else real_frames[i - 1]
        _write_sine(path, frames, freqs[i - 1])
        args += ["-i", path]
    out = os.path.join(workdir, "mix.raw")
    args += ["-filter_complex", filter_text, "-map", "[mix]",
             "-f", "s16le", "-ac", "2", "-ar", str(RATE), out]
    done = subprocess.run(args, capture_output=True, text=True)
    if done.returncode != 0:
        raise AssertionError(done.stderr.strip())
    with open(out, "rb") as handle:
        data = handle.read()
    return filter_text, struct.unpack("<%dh" % (len(data) // 2), data)


def _amplitude(samples, freq, offset, count):
    """Goertzel：返回该窗口内 freq 的幅度估计（满幅正弦约 0.5）。"""
    coeff = 2 * math.cos(2 * math.pi * freq / RATE)
    s1 = s2 = 0.0
    for i in range(offset, offset + count):
        s0 = samples[2 * i] + coeff * s1 - s2
        s2, s1 = s1, s0
    power = s1 * s1 + s2 * s2 - coeff * s1 * s2
    return 2.0 * math.sqrt(max(power, 0.0)) / count / 32767.0


class PureTest(unittest.TestCase):
    def test_shape_and_purity(self):
        clips = copy.deepcopy(CLIPS3)
        bridges = {1: "J", 2: "L"}
        snapshot = copy.deepcopy((clips, bridges))
        text = audio_filter(clips, bridges)
        self.assertEqual((clips, bridges), snapshot)
        self.assertTrue(text.endswith("concat=n=3:v=0:a=1[mix]"))
        for i in (1, 2, 3):
            self.assertIn(f"[{i}:a]", text)
        self.assertEqual(text, audio_filter(CLIPS3, {2: "L", 1: "J"}))

    def test_muted_input_never_referenced(self):
        text = audio_filter(MUTE_CLIPS, {})
        self.assertNotIn("[2:a]", text)
        self.assertIn("anullsrc", text)
        self.assertTrue(text.endswith("concat=n=3:v=0:a=1[mix]"))

    def test_no_bridge_variants(self):
        for bridges in (None, {}):
            text = audio_filter(CLIPS3, bridges)
            self.assertNotIn("amix", text)
            self.assertIn("[mix]", text)

    def test_rejections(self):
        cases = [
            ([], {}),
            (CLIPS3, {0: "J"}),
            (CLIPS3, {3: "J"}),
            (CLIPS3, {1: "X"}),
            (CLIPS3, {1: 1}),
            (CLIPS3, {True: "J"}),
            (CLIPS3, {"1": "J"}),
            (CLIPS3, []),
            ([{"frames": 0, "mute": False}], {}),
            ([{"frames": True, "mute": False}], {}),
            ([{"frames": 1.5, "mute": False}], {}),
            ([{"frames": 10}], {}),
            ([{"frames": 10, "mute": "no"}], {}),
            ([{"frames": 30, "mute": False}, {"frames": 5, "mute": False}], {1: "J"}),
            ([{"frames": 5, "mute": False}, {"frames": 30, "mute": False}], {1: "L"}),
            (MUTE_CLIPS, {1: "J"}),
            (MUTE_CLIPS, {2: "L"}),
            ([{"frames": 8, "mute": False}] * 3, {1: "L", 2: "J"}),
        ]
        for clips, bridges in cases:
            with self.subTest(clips=clips, bridges=bridges):
                with self.assertRaises(ValueError):
                    audio_filter(clips, bridges)

    def test_two_windows_fit_when_long_enough(self):
        clips = [{"frames": 12, "mute": False}] * 3
        self.assertIn("amix", audio_filter(clips, {1: "L", 2: "J"}))


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg 不可用")
class FfmpegTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workdir = tempfile.mkdtemp(prefix="nl-sound-bridge-")
        cls.plain = _render(cls.workdir, CLIPS3, {}, FREQS3)
        cls.bridged = _render(cls.workdir, CLIPS3, {1: "J", 2: "L"}, FREQS3)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.workdir, ignore_errors=True)

    def test_total_samples_unchanged(self):
        for _, samples in (self.plain, self.bridged):
            self.assertEqual(len(samples) // 2, TOTAL3)
            self.assertEqual(len(samples) // 2, sum(c["frames"] for c in CLIPS3) * SAMPLES_PER_FRAME)

    def test_j_cut_leads_next_ambience_in(self):
        _, samples = self.bridged
        window = S1 - D
        self.assertGreater(_amplitude(samples, 400.0, window, D), 0.05)   # 后镜声音先入
        self.assertLess(_amplitude(samples, 800.0, window, D), 0.01)      # 第三镜不参与
        self.assertLess(_amplitude(samples, 200.0, window, D), 0.45)      # 前镜在叠化中退场
        self.assertGreater(_amplitude(samples, 200.0, window, D), 0.02)
        _, plain = self.plain
        self.assertLess(_amplitude(plain, 400.0, window, D), 0.01)

    def test_l_cut_lags_previous_ambience_out(self):
        _, samples = self.bridged
        window = S1 + S2
        self.assertGreater(_amplitude(samples, 400.0, window, D), 0.05)   # 前镜声音延后
        self.assertLess(_amplitude(samples, 200.0, window, D), 0.01)
        self.assertGreater(_amplitude(samples, 800.0, window, D), 0.02)   # 后镜在叠化中进场
        _, plain = self.plain
        self.assertLess(_amplitude(plain, 400.0, window, D), 0.01)

    def test_segments_keep_their_own_ambience_and_level(self):
        _, samples = self.bridged
        for offset, freq in ((0, 200.0), (S1 + D, 400.0), (S1 + S2 + D, 800.0)):
            self.assertAlmostEqual(_amplitude(samples, freq, offset + 2000, 4000), 0.5, delta=0.02)

    def test_short_inputs_are_padded_not_read_past_end(self):
        real = (30, 4, 20)  # 第二镜实际音频远短于声明帧数，其余为补齐静音
        _, samples = _render(self.workdir, CLIPS3, {1: "J", 2: "L"}, FREQS3, real_frames=real)
        self.assertEqual(len(samples) // 2, TOTAL3)
        # J 取第二镜头部区，仍含真实素材，先入成立；
        self.assertGreater(_amplitude(samples, 400.0, S1 - D, D), 0.05)
        # L 取第二镜尾部区，整段落在补齐静音里：不得出现任何越界内容。
        self.assertLess(_amplitude(samples, 400.0, S1 + S2, D), 0.01)
        self.assertGreater(_amplitude(samples, 800.0, S1 + S2, D), 0.02)

    def test_muted_clip_is_silent_and_never_mixed(self):
        _, samples = _render(self.workdir, MUTE_CLIPS, {}, MUTE_FREQS)
        total = sum(c["frames"] for c in MUTE_CLIPS) * SAMPLES_PER_FRAME
        self.assertEqual(len(samples) // 2, total)
        start = MUTE_CLIPS[0]["frames"] * SAMPLES_PER_FRAME
        stop = start + MUTE_CLIPS[1]["frames"] * SAMPLES_PER_FRAME
        self.assertEqual(max(abs(v) for v in samples[2 * start:2 * stop]), 0)
        self.assertGreater(_amplitude(samples, 300.0, 2000, 4000), 0.4)
        self.assertGreater(_amplitude(samples, 700.0, stop + 2000, 4000), 0.4)
        with self.assertRaises(ValueError):
            audio_filter(MUTE_CLIPS, {1: "J"})


if __name__ == "__main__":
    unittest.main()
