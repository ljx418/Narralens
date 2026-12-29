"""AI 疲劳主题纸页四态离线测试：零联网、零模型、不读 var 或私人数据。

运行：python3 -B skills/narralens/auto-edit/test_ai_fatigue_frames.py
"""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import idea_frames as frames  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageStat  # noqa: E402

AI_TITLE = "AI时代人为什么更累"
AI_LINES = [
    "工具越来越快，为什么我们反而更没空？",
    "省下的时间没有变成休息，而是被更多第二稿和并发任务填满。",
    "单次改稿变快，不等于全天不再疲惫。",
    "也有人准时下班，这里只保留个人观察边界。",
]


class AiFatigueFramesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def _draw_case(self, name, title, lines):
        dest = self.root / name
        dest.mkdir()
        return frames.draw(dest, title, lines)

    def test_scope_limited_to_ai_fatigue_topic(self):
        self.assertTrue(frames._is_ai_fatigue(AI_TITLE, AI_LINES))
        self.assertTrue(frames._is_ai_fatigue("AI 与疲劳", ["效率变快", "人更累"]))
        self.assertFalse(frames._is_ai_fatigue("秦制传承", ["郡县制度", "文官体系"]))
        self.assertFalse(frames._is_ai_fatigue("为什么我们总在深夜下单", ["白天像工作", "深夜补偿"]))

    def test_four_states_distinct_and_deterministic(self):
        p1 = self._draw_case("a", AI_TITLE, AI_LINES)
        p2 = self._draw_case("b", AI_TITLE, AI_LINES)
        self.assertEqual(len(p1), 4)
        for a, b in zip(p1, p2):
            self.assertEqual(a.read_bytes(), b.read_bytes())
        thumbs = []
        for path in p1:
            with Image.open(path) as im:
                self.assertEqual(im.size, (1920, 1080))
                self.assertEqual(im.format, "JPEG")
                thumbs.append(im.resize((96, 54), Image.BILINEAR).convert("RGB"))
        for i, a in enumerate(thumbs):
            for b in thumbs[i + 1:]:
                diff = ImageStat.Stat(ImageChops.difference(a, b)).mean
                self.assertGreater(max(diff), 6.0)

    def test_subtitle_safe_zone_is_clean_for_voiced_narrative(self):
        paths = self._draw_case("safe", AI_TITLE, AI_LINES)
        for path in paths:
            with Image.open(path) as im:
                # 底部 220px 单行字幕安全区（y=860..1080）只保留纸纹底色，无正文/圆点/插画侵入
                band = im.crop((120, frames.SUBTITLE_SAFE_Y + 6, 1800, 1050)).convert("L")
                self.assertLess(ImageStat.Stat(band).stddev[0], 14.0, path.name)

    def test_only_user_text_is_drawn_no_invented_digits(self):
        seen = []
        real = ImageDraw.ImageDraw.text

        def spy(draw_self, xy, text, *args, **kwargs):
            seen.append(text)
            return real(draw_self, xy, text, *args, **kwargs)

        with mock.patch.object(ImageDraw.ImageDraw, "text", spy):
            self._draw_case("txt", AI_TITLE, AI_LINES)
        drawn = "".join(seen)
        allowed = AI_TITLE + "".join(AI_LINES)
        self.assertTrue(drawn)
        for ch in drawn:
            self.assertIn(ch, allowed)
        self.assertFalse(any(ch.isdigit() for ch in drawn))

    def test_two_to_six_frames_all_supported(self):
        extra = AI_LINES + [
            "一次次打断让整块专注拆成碎片。",
            "先守住每天最后一块不被打扰的时间。",
        ]
        for n in range(2, 7):
            paths = self._draw_case(f"n{n}", AI_TITLE, extra[:n])
            self.assertEqual(len(paths), n)


if __name__ == "__main__":
    unittest.main(verbosity=2)
