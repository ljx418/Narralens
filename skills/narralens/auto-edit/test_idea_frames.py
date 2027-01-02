"""idea_frames 离线自测：全部在临时目录内完成，不读 var、不联网、不调用模型。

运行：python3 -B skills/narralens/auto-edit/test_idea_frames.py
"""
import ast
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import idea_frames as frames  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageStat  # noqa: E402

TITLE = "为什么我们总在深夜下单"
LINES = [
    "白天做的决定太像工作，深夜的购物车才像自己的生活。",
    "我们买的不只是东西，是那一刻对自己的补偿。",
    "但补偿很快过期，于是下一次还需要再买一次。",
    "先承认这一点，再决定要不要按下付款。",
    "没有把握的时候，先做那件最小的事。",
    "确定感是做完之后才出现的，不是想清楚之后。",
]
ALLOWED_IMPORTS = {"__future__", "functools", "hashlib", "math", "os", "pathlib", "random", "zlib", "PIL"}


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.dest = self.root / "frames"
        self.dest.mkdir()

    def draw(self, title=TITLE, lines=None, dest=None):
        return frames.draw(dest or self.dest, title, LINES[:2] if lines is None else lines)


class Contract(Base):
    def test_dest_must_be_existing_empty_dir(self):
        with self.assertRaises(ValueError):
            self.draw(dest=self.root / "missing")
        self.assertFalse((self.root / "missing").exists())
        a_file = self.root / "note.txt"
        a_file.write_text("keep", encoding="utf-8")
        with self.assertRaises(ValueError):
            self.draw(dest=a_file)
        (self.dest / "old.jpg").write_bytes(b"x")
        with self.assertRaises(ValueError):
            self.draw()
        self.assertEqual((self.dest / "old.jpg").read_bytes(), b"x")
        self.assertEqual(sorted(p.name for p in self.dest.iterdir()), ["old.jpg"])

    def test_input_contract(self):
        cases = [
            dict(lines=LINES[:1]),
            dict(lines=LINES + ["多出来的一条"]),
            dict(lines=["", "第二条"]),
            dict(lines=["  ", "第二条"]),
            dict(lines=["第一条", None]),
            dict(title="   "),
            dict(title=None),
        ]
        for case in cases:
            with self.assertRaises(ValueError):
                self.draw(**case)
            self.assertEqual(list(self.dest.iterdir()), [], case)

    def test_only_writes_into_dest(self):
        sibling = self.root / "sibling"
        sibling.mkdir()
        (sibling / "keep.txt").write_text("keep", encoding="utf-8")
        paths = self.draw(lines=LINES[:3])
        self.assertEqual([p.name for p in paths], ["idea-01.jpg", "idea-02.jpg", "idea-03.jpg"])
        self.assertEqual(sorted(p.name for p in self.dest.iterdir()),
                         ["idea-01.jpg", "idea-02.jpg", "idea-03.jpg"])
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["frames", "sibling"])
        self.assertEqual((sibling / "keep.txt").read_text(encoding="utf-8"), "keep")


class Output(Base):
    def test_two_to_six_frames(self):
        for count in range(2, 7):
            dest = self.root / f"n{count}"
            dest.mkdir()
            paths = self.draw(lines=LINES[:count], dest=dest)
            self.assertEqual(len(paths), count)
            for path in paths:
                with Image.open(path) as im:
                    self.assertEqual(im.format, "JPEG")
                    self.assertEqual(im.size, (1920, 1080))
                    self.assertEqual(im.mode, "RGB")

    def test_frames_are_not_alike(self):
        paths = self.draw(lines=LINES)
        blobs = [p.read_bytes() for p in paths]
        self.assertEqual(len(set(blobs)), len(paths))
        thumbs = []
        for path in paths:
            with Image.open(path) as im:
                thumbs.append(im.resize((96, 54), Image.BILINEAR).convert("RGB"))
        for i, a in enumerate(thumbs):
            for b in thumbs[i + 1:]:
                diff = ImageStat.Stat(ImageChops.difference(a, b)).mean
                self.assertGreater(max(diff), 6.0)

    def test_same_input_same_bytes(self):
        other = self.root / "again"
        other.mkdir()
        first = self.draw(lines=LINES[:3])
        second = self.draw(lines=LINES[:3], dest=other)
        for a, b in zip(first, second):
            self.assertEqual(a.read_bytes(), b.read_bytes())

    def test_long_and_unpunctuated_lines(self):
        long_line = ("这是一段明显偏长的文案，用来确认字号会自动缩小、折行不会丢字，"
                     "同时行首不会出现收尾标点，行尾也不会出现起始标点，"
                     "整体仍然保持可读的大小与行距，不会溢出画面。")
        paths = self.draw(title="一个很长的标题用来测试自动缩小与折行是否稳定",
                          lines=[long_line, "没有标点的短句"])
        self.assertEqual(len(paths), 2)
        for path in paths:
            with Image.open(path) as im:
                self.assertEqual(im.size, (1920, 1080))
                self.assertGreater(ImageStat.Stat(im.convert("L")).stddev[0], 8.0)

    def test_only_user_text_is_drawn(self):
        seen = []
        real = ImageDraw.ImageDraw.text

        def spy(draw_self, xy, text, *args, **kwargs):
            seen.append(text)
            return real(draw_self, xy, text, *args, **kwargs)

        with mock.patch.object(ImageDraw.ImageDraw, "text", spy):
            self.draw(lines=LINES[:2])
        drawn = "".join(seen)
        allowed = TITLE + "".join(LINES[:2])
        self.assertTrue(drawn)
        for ch in drawn:
            self.assertIn(ch, allowed)
        self.assertIn(TITLE, drawn)
        for line in LINES[:2]:
            self.assertIn(line, drawn)
        self.assertFalse(any(ch.isdigit() for ch in drawn))


class Typography(unittest.TestCase):
    def test_wrap_keeps_every_character(self):
        font = frames._font("body", 60)
        text = "先承认这一点，再决定要不要按下付款。\n第二段：不要停在原地（哪怕只是写一行）。"
        for width in (240, 400, 760, 1200):
            rows = frames._wrap(text, font, width)
            self.assertEqual("".join(row for row, _, _ in rows), text.replace("\n", ""))
            for row, start, end in rows:
                self.assertEqual(text[start:end], row)

    def test_no_head_or_tail_punctuation(self):
        font = frames._font("body", 60)
        text = ("我们买的不只是东西，是那一刻对自己的补偿；他说：“先别急着下结论”，"
                "《夜行》这本书里写着（慢慢来），然后呢？！")
        for width in range(200, 1400, 37):
            rows = [row for row, _, _ in frames._wrap(text, font, width)]
            for row in rows:
                self.assertNotIn(row[0], frames.NO_HEAD, (width, row))
                self.assertNotIn(row[-1], frames.NO_TAIL, (width, row))

    def test_clause_end_marks_first_clause_only(self):
        self.assertEqual(frames._clause_end("先承认这一点，再决定。"), 7)
        self.assertEqual(frames._clause_end("没有标点的短句"), 0)

    def test_fonts_render_chinese(self):
        for role in ("title", "body"):
            self.assertTrue(frames._font_file(role).is_file())
            mask = frames._font(role, 48).getmask("中")
            self.assertGreater(mask.size[0], 0)
            self.assertTrue(any(mask))


class Offline(unittest.TestCase):
    def test_imports_stay_local(self):
        source = Path(frames.__file__).read_text(encoding="utf-8")
        names = set()
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.Import):
                names.update(alias.name.split(".")[0] for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                names.add(node.module.split(".")[0])
        self.assertLessEqual(names, ALLOWED_IMPORTS, names - ALLOWED_IMPORTS)

    def test_source_touches_no_project_or_private_paths(self):
        source = Path(frames.__file__).read_text(encoding="utf-8").replace("不读写 var 或私人资料", "")
        for banned in ("var/", "var\\", "http://", "https://", "subprocess", "socket", "urllib"):
            self.assertNotIn(banned, source)


if __name__ == "__main__":
    unittest.main(verbosity=2)
