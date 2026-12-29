"""AI 疲劳主题语义选图、连续隐喻与强反差排版离线测试。

不修改原有测试、零联网、零模型、不读 var 或私人数据。
运行：python3 -B skills/narralens/auto-edit/test_idea_semantic.py
"""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import idea_frames as frames  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageStat  # noqa: E402

TITLE = "AI时代人为什么更累"
REAL_OPENING = [
    "假设下班后，你还在处理AI生成的待办。",
    "也有人合上电脑，准点回家",
    "那为什么，人反而更累？",
]


class IdeaSemanticTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def _draw_case(self, name, title, lines):
        dest = self.root / name
        dest.mkdir()
        return frames.draw(dest, title, lines)

    def test_semantic_routing_for_real_opening_and_variants(self):
        self.assertEqual(frames._classify_ai_line(REAL_OPENING[0], 0, 3), "overload_todo")
        self.assertEqual(frames._classify_ai_line(REAL_OPENING[1], 1, 3), "close_off")
        self.assertEqual(frames._classify_ai_line(REAL_OPENING[2], 2, 3), "contrast_question")
        # 顺序互换时仍按台词语义匹配，而非按位置硬绑定
        self.assertEqual(frames._classify_ai_line("也有人合上电脑，准点回家", 0, 3), "close_off")
        self.assertEqual(frames._classify_ai_line("单次改稿更快，但全天被切成碎片。", 1, 3), "split_rhythm")
        self.assertEqual(frames._classify_ai_line("这里只保留个人观察边界。", 2, 3), "calm_boundary")

    def test_highlight_targets_core_clause_not_filler_lead_in(self):
        s = "那为什么，人反而更累？"
        a, b = frames._ai_highlight_span(s)
        self.assertEqual(s[a:b], "人反而更累？")
        s2 = "假设下班后，你还在处理AI生成的待办。"
        a2, b2 = frames._ai_highlight_span(s2)
        self.assertEqual(s2[a2:b2], "你还在处理AI生成的待办。")

    def test_frame3_has_strong_tonal_contrast_against_frame2(self):
        paths = self._draw_case("real3", TITLE, REAL_OPENING)
        self.assertEqual(len(paths), 3)
        lumas = []
        thumbs = []
        for path in paths:
            with Image.open(path) as im:
                self.assertEqual(im.size, (1920, 1080))
                # 底部 220px 单行字幕安全区净空
                band = im.crop((120, frames.SUBTITLE_SAFE_Y + 6, 1800, 1050)).convert("L")
                self.assertLess(ImageStat.Stat(band).stddev[0], 14.0, path.name)
                lumas.append(ImageStat.Stat(im.convert("L")).mean[0])
                thumbs.append(im.resize((96, 54), Image.BILINEAR).convert("RGB"))
        # 镜 2（浅亮收工）与镜 3（深青墨强反差反问）须有显著明暗反差
        self.assertGreater(lumas[1], 180.0)
        self.assertLess(lumas[2], 120.0)
        self.assertGreater(lumas[1] - lumas[2], 80.0)
        for i, a in enumerate(thumbs):
            for b in thumbs[i + 1:]:
                diff = ImageStat.Stat(ImageChops.difference(a, b)).mean
                self.assertGreater(max(diff), 10.0)

    def test_only_user_text_is_drawn(self):
        seen = []
        real = ImageDraw.ImageDraw.text

        def spy(draw_self, xy, text, *args, **kwargs):
            seen.append(text)
            return real(draw_self, xy, text, *args, **kwargs)

        with mock.patch.object(ImageDraw.ImageDraw, "text", spy):
            self._draw_case("txt", TITLE, REAL_OPENING)
        drawn = "".join(seen)
        allowed = TITLE + "".join(REAL_OPENING)
        self.assertTrue(drawn)
        for ch in drawn:
            self.assertIn(ch, allowed)
        self.assertFalse(any(ch.isdigit() for ch in drawn))

    def test_non_ai_topics_remain_unchanged(self):
        self.assertFalse(frames._is_ai_fatigue("秦制传承", ["郡县制度", "文官体系"]))
        paths = self._draw_case("qin", "秦制传承", ["郡县制度改变了地方权力结构。", "文官体系塑造了长周期治理。"])
        self.assertEqual(len(paths), 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
