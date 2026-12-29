"""dispatch-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
校验 window.mountDispatchScene(root, lines, durations, captions=true) -> { seek(seconds) } 合同、
文案语义路由（10 个叙事有别的镜头，绝不按固定序号硬编码）、每一帧都带小字「演绎」、
层级标注只取文案里真实出现的词（句中没有那个词就一个标注都不画，绝不替文案补字）、
画面里没有任何数字、不出现固定层级数、全部纸雕不越界、captions 开关下底部字幕带的行为、
乱序重入跳转一致性，以及 OpenFilm window.film.frame(t) 接入兼容性。

零私人素材、零 var/、零模型、零联网、不抢 GPU、不批量渲染、不写固定 /tmp 路径。
运行：python3 -B skills/narralens/auto-edit/test_dispatch_scene.py
"""
import re
import subprocess
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
DISPATCH_SCENE_JS = (BASE / "dispatch-scene.js").read_text("utf-8")

# 覆盖一封请示投到哪里的机制与两组桌面拆折；顺序故意打乱，证明路由不靠序号。
LINES = [
    "一封请示要投到哪里去。",
    "把请示拆开看看。",
    "郡县推广开来。",
    "汉初郡国并行。",
    "封国内有县。",
    "州从监察变成行政。",
    "隋文帝废郡。",
    "唐羁縻是例外。",
    "县名延续至今。",
    "把请示折好收起。",
]
EXPECTED = [
    "seal_and_fold", "desk_unfold", "commandery_rollout", "dual_track",
    "kingdom_has_counties", "zhou_from_inspection", "sui_abolish_commandery",
    "tang_jimi_exception", "county_names_endure", "desk_fold",
]
# 每句画面上允许出现的标注，顺序即绘制顺序；空列表表示这一镜一个标注都不许有。
EXPECTED_LABELS = [
    [],
    [],
    ["县"],
    ["郡", "国"],
    ["封国", "县"],
    ["州", "监察", "行政"],
    ["郡"],
    ["羁縻"],
    ["县"],
    [],
]
# 画面上可能出现过的全部标注词；出现白名单以外的词即视为伪造文字。
KNOWN_LABELS = {
    "中枢", "中央", "县", "郡", "王国", "封国", "诸侯国", "国", "州",
    "监察", "行政", "羁縻", "世袭", "首领", "边疆",
}
DURATIONS = [3.0] * len(LINES)

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #121C33; }
  #stage { width: 1920px; height: 1080px; }
  #stage-b { width: 1920px; height: 1080px; }
</style>
</head>
<body>
  <div id="stage"></div>
  <div id="stage-b" style="display:none"></div>
</body>
</html>
"""

ART_BOTTOM = 852
BAND_TOP = 860
BAND_COLOR = (0x12, 0x1C, 0x33)


def _launch_cpu_browser(pw):
    return pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=DISPATCH_SCENE_JS)
    return page


def _mount(page, lines=None, durations=None, captions=True, stage="stage"):
    lines = LINES if lines is None else lines
    durations = DURATIONS if durations is None else durations
    page.evaluate(
        """([stage, lines, durations, captions]) => {
            window.scene = mountDispatchScene(document.getElementById(stage), lines, durations, captions);
        }""",
        [stage, lines, durations, captions],
    )


def _seek_html(page, t):
    return page.evaluate(
        """t => { window.scene.seek(t); return document.getElementById('stage').innerHTML; }""",
        t,
    )


def _art_labels(page):
    """画面层里除小字演绎以外的全部文本节点，按绘制顺序。"""
    return page.evaluate(
        """() => [...document.querySelectorAll('#stage [data-layer=art] text')]
                 .map(n => n.textContent).filter(s => s !== '演绎')"""
    )


class DispatchSceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    # ------------------------------------------------------------------ 静态卫生
    def test_static_hygiene_and_no_external_links(self):
        res = subprocess.run(["node", "--check", str(BASE / "dispatch-scene.js")],
                             capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        src = DISPATCH_SCENE_JS
        for hit in re.findall(r"https?://[^\s'\"\)]+", src):
            self.assertEqual(hit, "http://www.w3.org/2000/svg", "外部链接：" + hit)
        for banned in ("<image", "xlink:href", "href=", "@import", "fetch(", "XMLHttpRequest",
                       "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write",
                       "Math.random", "Date.now", "new Date", "setTimeout", "setInterval",
                       "requestAnimationFrame", "localStorage", "sessionStorage"):
            self.assertNotIn(banned, src, "源码不应包含：" + banned)
        for ref in re.findall(r"url\(([^)]*)\)", src):
            self.assertTrue(ref.startswith("#"), "只允许内部片段引用：" + ref)

    # ------------------------------------------------------------------ 合同与语义路由
    def test_contract_and_semantic_routing(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        self.assertTrue(page.evaluate("() => typeof window.scene.seek === 'function'"))
        self.assertEqual(
            page.evaluate("() => document.querySelector('#stage svg').getAttribute('data-dispatch-scene')"),
            "v2")
        got = page.evaluate("lines => lines.map(t => mountDispatchScene.classifyLine(t))", LINES)
        self.assertEqual(got, EXPECTED)
        shuffled = list(reversed(LINES))
        again = page.evaluate("lines => lines.map(t => mountDispatchScene.classifyLine(t))", shuffled)
        self.assertEqual(again, list(reversed(EXPECTED)))
        for text in ["", "这封请示还没写完。", "嗯。", "今天的云很低。"]:
            self.assertEqual(page.evaluate("t => mountDispatchScene.classifyLine(t)", text), "seal_and_fold")
        for bad in [None, 42, {}, []]:
            self.assertEqual(page.evaluate("t => mountDispatchScene.classifyLine(t)", bad), "seal_and_fold")
        page.close()

    def test_route_changes_with_office_and_period(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines = ["一度是州管郡，郡再管县", "这回州直接管县", "宋代有路，元代又有了省", "收件人先空着"]
        _mount(page, lines, [4]*4)
        for i, words in enumerate([["州","郡","县"],["州","县"],["宋","路","元","省"],["收件人"]]):
            a = _seek_html(page, i*4+2)
            self.assertEqual(_art_labels(page), words)
            _seek_html(page, 0)
            self.assertEqual(a, _seek_html(page, i*4+2))

    def test_desk_shots_take_priority_over_wireframes(self):
        page = _load_scene_page(self._browser)
        for text in ["把请示拆开看看。", "把封条拆封。", "把文书摊开。", "抽出这一页。"]:
            self.assertEqual(page.evaluate("t => mountDispatchScene.classifyLine(t)", text), "desk_unfold", text)
        for text in ["把请示折好收起。", "把文书合上。", "把它叠好装回。"]:
            self.assertEqual(page.evaluate("t => mountDispatchScene.classifyLine(t)", text), "desk_fold", text)
        # 桌面动作优先：同一句里既有机制词又有拆折词时，先给桌面近景
        self.assertEqual(
            page.evaluate("t => mountDispatchScene.classifyLine(t)", "把郡国并行的文书折好收起。"),
            "desk_fold")
        page.close()

    def test_ten_distinct_shots(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        prints = []
        for i, motif in enumerate(EXPECTED):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            info = page.evaluate(
                """() => ({
                    motif: document.querySelector('#stage svg').getAttribute('data-shot-motif'),
                    art: document.querySelector('#stage [data-layer=art]').innerHTML,
                })"""
            )
            self.assertEqual(info["motif"], motif)
            prints.append(info["art"])
        self.assertEqual(len(set(prints)), len(EXPECTED), "镜头之间不得共用同一套构图")
        self.assertGreaterEqual(len(set(prints)), 10)
        page.close()

    # ------------------------------------------------------------------ 文字纪律
    def test_labels_only_use_words_that_appear_in_the_line(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, line in enumerate(LINES):
            for frac in (0.0, 0.5, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                labels = _art_labels(page)
                self.assertEqual(labels, EXPECTED_LABELS[i],
                                 "标注必须与文案严格对应 @%s：%s" % (t, labels))
                for word in labels:
                    self.assertIn(word, KNOWN_LABELS, "白名单以外的标注：" + word)
                    self.assertIn(word, line, "标注必须真实出现在文案里：%s" % word)
        page.close()

    def test_absent_keyword_means_no_label_at_all(self):
        page = _load_scene_page(self._browser)
        for line in ["一封请示要投到哪里去。", "今天的云很低。", "这封请示还没写完。"]:
            _mount(page, [line], [3.0])
            for t in (0.0, 1.5, 2.999):
                page.evaluate("t => window.scene.seek(t)", t)
                self.assertEqual(_art_labels(page), [], "句中没有层级词时不得标注：" + line)
        page.close()

    def test_only_the_mark_and_one_caption_line(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, line in enumerate(LINES):
            for frac in (0.0, 0.5, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                texts = page.evaluate(
                    "() => [...document.querySelectorAll('#stage text')].map(n => n.textContent)"
                )
                self.assertEqual(texts, EXPECTED_LABELS[i] + ["演绎", line],
                                 "画面只允许文案标注、小字演绎与一行原文字幕 @%s" % t)
                box = page.evaluate(
                    """() => {
                        const cap = document.querySelector('#stage [data-layer=caption] text');
                        const q = cap.getBoundingClientRect();
                        return {l: q.left, r: q.right, t: q.top, b: q.bottom};
                    }"""
                )
                self.assertGreaterEqual(box["t"], BAND_TOP, "字幕必须落在字幕带内 @%s" % t)
                self.assertLessEqual(box["b"], 1080.5, "字幕不得出画 @%s" % t)
                self.assertGreaterEqual(box["l"], 0, "字幕左越界 @%s" % t)
                self.assertLessEqual(box["r"], 1920.5, "字幕右越界 @%s" % t)
        page.close()

    def test_mark_is_present_and_legible_on_every_frame(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            info = page.evaluate(
                """() => {
                    const n = document.querySelector('#stage [data-layer=mark] text');
                    const q = n.getBoundingClientRect();
                    return {text: n.textContent, size: Number(n.getAttribute('font-size')),
                            l: q.left, r: q.right, t: q.top, b: q.bottom};
                }"""
            )
            self.assertEqual(info["text"], "演绎")
            self.assertGreaterEqual(info["size"], 34, "小字演绎要够大 @镜 %d" % i)
            self.assertGreaterEqual(info["l"], 0)
            self.assertLessEqual(info["r"], 1920.5)
            self.assertGreaterEqual(info["t"], 0)
            self.assertLessEqual(info["b"], ART_BOTTOM)
        page.close()

    def test_captions_can_be_switched_off(self):
        page = _load_scene_page(self._browser)
        _mount(page, captions=False)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            texts = page.evaluate(
                "() => [...document.querySelectorAll('#stage text')].map(n => n.textContent)"
            )
            self.assertEqual(texts, EXPECTED_LABELS[i] + ["演绎"], "关掉字幕后只剩标注与小字演绎")
            self.assertEqual(page.evaluate(
                "() => document.querySelectorAll('#stage [data-layer=caption] text').length"), 0)
            self.assertEqual(page.evaluate(
                "() => document.querySelector('#stage svg').getAttribute('data-captions')"), "false")
            image = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
            band = image.crop((0, BAND_TOP + 6, 1920, 1074))
            for channel, (lo, hi) in enumerate(band.getextrema()):
                self.assertLessEqual(hi - lo, 2, "关掉字幕后底部必须纯净 @镜 %d" % i)
                self.assertTrue(abs(lo - BAND_COLOR[channel]) <= 2 and abs(hi - BAND_COLOR[channel]) <= 2)
        page.close()

    def test_no_fabricated_text_or_fixed_tier_count(self):
        page = _load_scene_page(self._browser)
        _mount(page, LINES[:6], [3.0] * 6)
        for i in range(6):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.2)
            stats = page.evaluate(
                """() => ({
                    image: document.querySelectorAll('#stage image').length,
                    foreign: document.querySelectorAll('#stage foreignObject').length,
                    script: document.querySelectorAll('#stage script').length,
                    dashed: document.querySelectorAll('#stage [data-layer=art] line').length,
                })"""
            )
            self.assertEqual(stats["image"], 0)
            self.assertEqual(stats["foreign"], 0)
            self.assertEqual(stats["script"], 0)
            self.assertGreater(stats["dashed"], 0, "档数必须留虚线，不得画成定数")
        # 画面里不出现任何数字
        for i, line in enumerate(LINES):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.2)
            art_text = page.evaluate(
                """() => [...document.querySelectorAll('#stage [data-layer=art] text')]
                         .map(n => n.textContent).join('')"""
            )
            self.assertFalse(re.search(r"[0-9]", art_text), "画面不得出现数字：" + art_text)
            self.assertIn("演绎", art_text)
        _mount(page, ["一封请示。"], [3.0])
        page.evaluate("t => window.scene.seek(t)", 1.0)
        self.assertEqual(_art_labels(page), [])
        page.close()

    # ------------------------------------------------------------------ 越界与跳转
    def test_nothing_leaves_the_frame(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            for frac in (0.0, 0.25, 0.5, 0.75, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                box = page.evaluate(
                    """() => {
                        const art = document.querySelector('#stage [data-layer=art]');
                        const w = {l: 1e9, t: 1e9, r: -1e9, b: -1e9};
                        for (const node of art.querySelectorAll('*')) {
                            const q = node.getBoundingClientRect();
                            if (!q.width && !q.height) continue;
                            w.l = Math.min(w.l, q.left); w.t = Math.min(w.t, q.top);
                            w.r = Math.max(w.r, q.right); w.b = Math.max(w.b, q.bottom);
                        }
                        return w;
                    }"""
                )
                self.assertGreaterEqual(box["l"], -0.5, "左越界 @%s" % t)
                self.assertGreaterEqual(box["t"], -0.5, "上越界 @%s" % t)
                self.assertLessEqual(box["r"], 1920.5, "右越界 @%s" % t)
                self.assertLessEqual(box["b"], ART_BOTTOM + 0.5, "侵入字幕带 @%s" % t)
        page.close()

    def test_seek_is_deterministic_and_reversible(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        marks = [0.0, 1.5, 4.2, 7.75, 10.5, 13.25, 16.9, 19.5, 23.99, 25.4, 29.99]
        forward = {t: _seek_html(page, t) for t in marks}
        for t in [29.99, 0.0, 13.25, 13.25, 4.2, 19.5, 1.5, 25.4, 16.9, 7.75, 10.5, 23.99]:
            self.assertEqual(_seek_html(page, t), forward[t], "跳转不一致 @%s" % t)
        _mount(page, stage="stage-b")
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        self.assertEqual(
            page.evaluate("t => { window.scene.seek(t); return document.getElementById('stage-b').innerHTML; }", 13.25),
            forward[13.25])
        page.close()

    def test_openfilm_host_wiring(self):
        page = _load_scene_page(self._browser)
        _mount(page, LINES[:6], [2.0] * 6)
        page.evaluate(
            """() => { window.film = { width: 1920, height: 1080, duration: 12,
                                     frame: t => window.scene.seek(t) }; }"""
        )
        for t in (0, 3.3, 11.9):
            page.evaluate("t => window.film.frame(t)", t)
            self.assertEqual(page.evaluate("() => document.querySelectorAll('#stage svg').length"), 1)
        page.close()

    # ------------------------------------------------------------------ 异常输入
    def test_hostile_input_never_throws(self):
        page = _load_scene_page(self._browser)
        cases = [
            ([], []),
            (["只有一句"], []),
            (["一句", "两句"], [0, -3]),
            (["一句", "两句"], [None, "abc"]),
            ([None, 42], [2, 2]),
            (["<script>alert(1)</script>"], [2]),
        ]
        for lines, durations in cases:
            _mount(page, lines, durations)
            for t in (0, 1.5, -4, 1e9, float("nan")):
                page.evaluate("t => window.scene.seek(t)", t)
                self.assertEqual(page.evaluate("() => document.querySelectorAll('#stage script').length"), 0)
        _mount(page)
        total = sum(DURATIONS)
        self.assertEqual(_seek_html(page, 1e9), _seek_html(page, total))
        page.close()

    # ------------------------------------------------------------------ 交接抽帧
    def test_storyboard_sheet_is_built_in_a_temp_dir(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        thumbs = []
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            image = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
            thumbs.append(image.resize((384, 216), Image.LANCZOS))
        sheet = Image.new("RGB", (1920, 432), BAND_COLOR)
        for i, thumb in enumerate(thumbs):
            sheet.paste(thumb, ((i % 5) * 384, (i // 5) * 216))
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "dispatch-storyboard.jpg"
            sheet.save(out, format="JPEG", quality=88)
            self.assertTrue(out.is_file())
            self.assertGreater(out.stat().st_size, 8192)
            with Image.open(out) as reopened:
                self.assertEqual(reopened.size, (1920, 432))
        page.close()


if __name__ == "__main__":
    unittest.main()
