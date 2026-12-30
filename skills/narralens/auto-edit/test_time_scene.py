"""time-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
以公开测试文稿（dialog 第 17–21 轮，含第 22 镜修正句「把观察时间拉长，结果又不一样。」）
及独立核心意象（秒表实验、店名拐角、评委挑招牌、工作量膨胀、下班散步、路口空白、关电脑）
校验 window.mountTimeScene(root, lines, durations) -> { seek(seconds) } 合同、
文案关键词路由（不硬编码序号、不把观察当秒表、不画疲劳下降）、景别与版式多样性、
无连续重复构图、底部 220px 字幕安全区纯净度、动作峰值与独立重入乱序定位。

零私人数据、零 var/、零模型、零联网外链、不抢 GPU。
运行：python3 -B skills/narralens/auto-edit/test_time_scene.py
"""
import subprocess
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
TIME_SCENE_JS = (BASE / "time-scene.js").read_text("utf-8")

# Public test script chapters (Turns 17..21, with Shot 22 revised per approval)
CHAPTER_17 = [
    "可别误会，写得快，确实能省时间。",
    "诺伊和张做过一个职业写作实验。",
    "能用聊天工具那组，平均用时少了百分之四十。",
    "但秒表一停，实验里的任务就结束了。",
    "你的工作日呢？",
    "今天还会接几件活，下班有多累，秒表都没量。",
]

CHAPTER_18 = [
    "咱们把秒表往后多开一会儿。",
    "假设今天要给新店起个名字。",
    "原本交一版，你已经想好了，叫拐角。",
    "可再想一版，反正也就顺手的事。",
    "再来一页。再换个风格。",
    "刚才只要起个名字，现在你得当评委了。",
]

CHAPTER_19 = [
    "把观察时间拉长，结果又不一样。",
    "伯克利的研究者，观察了一家美国科技公司。",
    "他们发现，员工干活的节奏快了。",
    "手伸得也更远，开始接以前不碰的活。",
    "这只是一家公司的观察，没法替所有人喊累。",
    "一件事做得快，和一天塞得满，完全可以同时发生。",
]

CHAPTER_20 = [
    "那多试几版，就一定是坏事吗？",
    "再回到那家拐角小店。",
    "要是我开店，我还真想多试几块招牌。",
    "白天看一眼，等天黑了，再看看亮灯的样子。",
    "省下找人反复改图的工夫，刚好够我慢慢挑。",
    "可如果每一版，明早都得交呢？",
]

CHAPTER_21 = [
    "所以我更在意，谁有权说，做到这儿就够了。",
    "明天试一次，打开工具之前，先写下你要改的那一句。",
    "比如，只改日期。核对完，按发送。",
    "要是能早一点合上电脑，就去街上走走。",
    "路过拐角，替我看看，那块招牌亮了没有。",
]

ALL_CHAPTERS = [CHAPTER_17, CHAPTER_18, CHAPTER_19, CHAPTER_20, CHAPTER_21]

CORE_7_LINES = [
    "职业写作实验平均用时少百分之四十。",
    "假设今天要给街角新店起个名字。",
    "现在你得当评委挑招牌。",
    "省下的时间账被工作量膨胀填满。",
    "下班去街上散步吹吹晚风。",
    "在十字路口停顿留出一片空白。",
    "早一点关电脑，把屏幕合上。",
]
CORE_7_EXPECTED = [
    "stopwatch_40",
    "corner_shop",
    "judge_signs",
    "time_ledger_bloat",
    "evening_walk",
    "crosswalk_blank",
    "close_laptop",
]

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #ECE7DD; }
  #stage { width: 1920px; height: 1080px; }
</style>
</head>
<body>
  <div id="stage"></div>
  <div id="stage-b" style="display:none;width:1920px;height:1080px;"></div>
</body>
</html>
"""


def _launch_cpu_browser(pw):
    return pw.chromium.launch(
        headless=True,
        args=["--disable-gpu", "--disable-dev-shm-usage"],
    )


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=TIME_SCENE_JS)
    return page


def _mean_diff(img_a: Image.Image, img_b: Image.Image) -> float:
    diff = ImageChops.difference(img_a.convert("RGB"), img_b.convert("RGB"))
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / 3.0


class TimeSceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    def test_ticket_time_math_and_seek(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines = ["把车票翻过来。", "右边这道，写上出发时间。",
                 "车六点开，路上八分钟，往回推，就是五点五十二。",
                 "左边那道，写发出去的五点四十八。",
                 "夹在两道杠之间的，才是你能用的四分钟。", "要是电梯今天特别慢呢？"]
        def mount(text):
            page.evaluate("rows=>{window.scene=mountTimeScene(document.querySelector('#stage'),rows,rows.map(()=>4))}",text)
        mount(lines)
        page.evaluate('scene.seek(19)')
        text = page.locator('[data-ticket]').text_content()
        for token in ['5点52','5点48','6点整','路上 8 分钟','4 分钟']:
            self.assertIn(token,text)
        frame = page.screenshot()
        page.evaluate('scene.seek(10)')
        self.assertNotIn('4 分钟',page.locator('[data-ticket]').text_content())
        page.evaluate('scene.seek(19)')
        self.assertEqual(frame,page.screenshot())
        mount([s.replace('四分钟','五分钟') for s in lines])
        self.assertEqual(page.locator('[data-ticket]').count(),0)
        mount([s.replace('车六点','车五点').replace('五点五','四点五').replace('五点四','四点四') for s in lines])
        page.evaluate('scene.seek(19)')
        self.assertIn('4点52',page.locator('[data-ticket]').text_content())

    def test_static_hygiene_and_offline_purity(self):
        res = subprocess.run(
            ["node", "--check", str(BASE / "time-scene.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)

        forbidden = [
            "innerHTML",
            "outerHTML",
            "requestAnimationFrame",
            "setInterval",
            "setTimeout",
            "Date.now",
            "performance.now",
            "@keyframes",
            "http://",
            "https://",
        ]
        # Allow only the standard W3C SVG namespace URI string
        sanitized = TIME_SCENE_JS.replace("http://www.w3.org/2000/svg", "")
        for token in forbidden:
            self.assertNotIn(token, sanitized, f"forbidden token found: {token}")

    def test_turns_17_to_21_coverage_varied_layouts_and_safe_zone(self):
        page = _load_scene_page(self._browser)
        try:
            layouts_seen = set()
            prev_global_motif = None

            for ch_idx, lines in enumerate(ALL_CHAPTERS, start=17):
                self.assertLessEqual(len(lines), 6)
                for line in lines:
                    self.assertLessEqual(len(line), 30, f"turn {ch_idx} line > 30 chars: {line}")

                durs = [3.5] * len(lines)
                page.evaluate(
                    "([l, d]) => { window.__s = window.mountTimeScene(document.getElementById('stage'), l, d); }",
                    [lines, durs],
                )
                chapter_motifs = []
                for i, line in enumerate(lines):
                    t_settled = i * 3.5 + 3.5 * 0.82
                    meta = page.evaluate(
                        """t => {
                            window.__s.seek(t);
                            const svg = document.querySelector('#stage svg');
                            const copyGroup = svg.querySelector('[data-layer="copy"] > g');
                            const copyText = Array.from(svg.querySelectorAll('[data-layer="copy"] text'))
                                .map(el => el.textContent).join('');
                            const nodes = svg.querySelectorAll('[data-layer="stage"] *, [data-layer="copy"] *');
                            let maxBottom = 0;
                            for (const el of nodes) {
                                const r = el.getBoundingClientRect();
                                if (r.width > 0 && r.height > 0 && r.bottom > maxBottom) maxBottom = r.bottom;
                            }
                            return {
                                motif: svg.getAttribute('data-shot-motif'),
                                layout: copyGroup ? copyGroup.getAttribute('data-layout') : '',
                                copyText,
                                allText: svg.textContent,
                                maxBottom: Math.round(maxBottom),
                            };
                        }""",
                        t_settled,
                    )
                    self.assertEqual(meta["copyText"], line)
                    self.assertLessEqual(meta["maxBottom"], 852, f"turn {ch_idx} shot {i} bled into subtitle zone")

                    # No consecutive identical motif within a chapter or across chapter boundaries
                    if prev_global_motif is not None:
                        self.assertNotEqual(
                            meta["motif"],
                            prev_global_motif,
                            f"consecutive repeat motif {meta['motif']} at turn {ch_idx} shot {i}",
                        )
                    prev_global_motif = meta["motif"]
                    chapter_motifs.append(meta["motif"])
                    layouts_seen.add(meta["layout"])

                    # Critical semantic checks from approval
                    if line == "把观察时间拉长，结果又不一样。":
                        self.assertEqual(meta["motif"], "horizon_stretch")
                        self.assertNotEqual(meta["motif"], "stopwatch_40")
                    if "百分之四十" in line:
                        self.assertEqual(meta["motif"], "stopwatch_40")
                        self.assertIn("-40%", meta["allText"])
                        self.assertIn("平均用时少 40%", meta["allText"])
                        self.assertNotIn("单次用时少 40%", meta["allText"])
                        self.assertNotIn("疲劳下降", meta["allText"])
                    if line == "刚才只要起个名字，现在你得当评委了。":
                        self.assertEqual(meta["motif"], "judge_signs")
                    if line == "要是我开店，我还真想多试几块招牌。":
                        self.assertEqual(meta["motif"], "shop_try_signs")
                    if "塞得满" in line:
                        self.assertEqual(meta["motif"], "time_ledger_bloat")
                        self.assertIn("示意", meta["allText"])

                # Every shot in a chapter is unique (no repeated templates inside a chapter)
                self.assertEqual(len(set(chapter_motifs)), len(lines), f"turn {ch_idx} repeated motif: {chapter_motifs}")

            # Must use varied typographic framings, never monotonous single layout
            self.assertGreaterEqual(len(layouts_seen), 4, f"expected >= 4 distinct layouts, got {layouts_seen}")
        finally:
            page.close()

    def test_core_7_motion_peaks_safe_zone_and_order_invariance(self):
        page = _load_scene_page(self._browser)
        try:
            durs = [3.5] * len(CORE_7_LINES)
            info = page.evaluate(
                """([l, d]) => {
                    window.__s = window.mountTimeScene(document.getElementById('stage'), l, d);
                    const svg = document.querySelector('#stage svg');
                    const r = svg.getBoundingClientRect();
                    return { viewBox: svg.getAttribute('viewBox'), w: Math.round(r.width), h: Math.round(r.height) };
                }""",
                [CORE_7_LINES, durs],
            )
            self.assertEqual(info, {"viewBox": "0 0 1920 1080", "w": 1920, "h": 1080})

            settled_imgs = []
            for i in range(len(CORE_7_LINES)):
                t0 = i * 3.5 + 3.5 * 0.14
                t1 = i * 3.5 + 3.5 * 0.82

                page.evaluate("t => window.__s.seek(t)", t0)
                early_img = Image.open(BytesIO(page.screenshot(type="png")))

                motif = page.evaluate(
                    """t => {
                        window.__s.seek(t);
                        return document.querySelector('#stage svg').getAttribute('data-shot-motif');
                    }""",
                    t1,
                )
                settled_img = Image.open(BytesIO(page.screenshot(type="png")))

                self.assertEqual(motif, CORE_7_EXPECTED[i])

                # Bottom 220px subtitle safe zone spotless
                safe_strip = settled_img.crop((0, 860, 1920, 1080)).convert("RGB")
                safe_std = max(ImageStat.Stat(safe_strip).stddev)
                self.assertLess(safe_std, 2.0, f"core shot {i} ({motif}) subtitle zone stddev={safe_std}")

                # Visible motion peak between u=0.14 and u=0.82
                self.assertGreater(_mean_diff(early_img, settled_img), 0.15, f"core shot {i} ({motif}) static")
                settled_imgs.append(settled_img)

            for i in range(len(settled_imgs)):
                for j in range(i + 1, len(settled_imgs)):
                    self.assertGreater(_mean_diff(settled_imgs[i], settled_imgs[j]), 2.0)

            # Reversed order must yield reversed motifs (strictly copy-driven, not index-hardcoded)
            rev_motifs = page.evaluate(
                """([l, d]) => {
                    const s = window.mountTimeScene(document.getElementById('stage'), l, d);
                    return l.map((_, i) => {
                        s.seek(i * 2.0 + 1.5);
                        return document.querySelector('#stage svg').getAttribute('data-shot-motif');
                    });
                }""",
                [list(reversed(CORE_7_LINES)), [2.0] * len(CORE_7_LINES)],
            )
            self.assertEqual(rev_motifs, list(reversed(CORE_7_EXPECTED)))
        finally:
            page.close()

    def test_40_percent_guard_and_signboard_separation(self):
        page = _load_scene_page(self._browser)
        try:
            cases = [
                # Explicit declarative 40% -> stopwatch_40 with 平均用时少 40%
                ("能用聊天工具那组，平均用时少了百分之四十。", "stopwatch_40", True),
                ("实验组平均用时少40%。", "stopwatch_40", True),
                # Generic stopwatch / no explicit 40% / question / negation -> MUST NOT show 40%
                ("按一下秒表记个时。", "stopwatch_generic", False),
                ("大家平均用时确实少了一点。", "stopwatch_generic", False),
                ("平均用时真的少了百分之四十吗？", "stopwatch_generic", False),
                ("平均用时并没有少40%。", "stopwatch_generic", False),
                # Judge vs trying signs on shopfront MUST be separate compositions
                ("刚才只要起个名字，现在你得当评委了。", "judge_signs", False),
                ("要是我开店，我还真想多试几块招牌。", "shop_try_signs", False),
            ]
            lines = [c[0] for c in cases]
            durs = [3.0] * len(lines)
            page.evaluate(
                "([l, d]) => { window.__s = window.mountTimeScene(document.getElementById('stage'), l, d); }",
                [lines, durs],
            )
            judge_img = None
            try_img = None
            for i, (line, expected_motif, allow_40) in enumerate(cases):
                meta = page.evaluate(
                    """t => {
                        window.__s.seek(t);
                        const svg = document.querySelector('#stage svg');
                        return {
                            motif: svg.getAttribute('data-shot-motif'),
                            text: svg.textContent,
                        };
                    }""",
                    i * 3.0 + 2.4,
                )
                self.assertEqual(meta["motif"], expected_motif, f"line={line}")
                if allow_40:
                    self.assertIn("40%", meta["text"])
                    self.assertIn("平均用时少 40%", meta["text"])
                else:
                    # Must not inject 40% into the graphic when copy doesn't assert it
                    stripped = meta["text"].replace(line, "")
                    self.assertNotIn("40%", stripped, f"unexpected 40% drawn for: {line}")
                if expected_motif == "judge_signs":
                    judge_img = Image.open(BytesIO(page.screenshot(type="png")))
                elif expected_motif == "shop_try_signs":
                    try_img = Image.open(BytesIO(page.screenshot(type="png")))

            self.assertIsNotNone(judge_img)
            self.assertIsNotNone(try_img)
            self.assertGreater(_mean_diff(judge_img, try_img), 5.0, "judge_signs and shop_try_signs must look clearly different")
        finally:
            page.close()

    def test_out_of_order_reentrant_and_openfilm_film_contract(self):
        page = _load_scene_page(self._browser)
        try:
            durs = [3.5] * len(CHAPTER_19)
            page.evaluate(
                """([l, d]) => {
                    window.__s1 = window.mountTimeScene(document.getElementById('stage'), l, d);
                }""",
                [CHAPTER_19, durs],
            )
            probes = [0.0, 2.7, 11.4, 19.8, 6.2, 15.1, 21.0, -3.0, 999.0]
            dom_a = {}
            png_a = {}
            for t in probes:
                dom_a[t] = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                png_a[t] = page.screenshot(type="png")

            for t in [15.1, 2.7, 999.0, 11.4, -3.0, 19.8, 0.0, 6.2, 21.0]:
                dom_b = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                self.assertEqual(dom_b, dom_a[t])
                self.assertEqual(page.screenshot(type="png"), png_a[t])

            # Re-mount on same root + second independent root + OpenFilm window.film shim
            ok = page.evaluate(
                """([l, d]) => {
                    const s2 = window.mountTimeScene(document.getElementById('stage'), l, d);
                    const sB = window.mountTimeScene(document.getElementById('stage-b'), l.slice(0, 2), [2, 2]);
                    sB.seek(2.8);
                    window.film = {
                        width: 1920,
                        height: 1080,
                        duration: d.reduce((a, b) => a + b, 0),
                        ready: document.fonts ? document.fonts.ready : Promise.resolve(),
                        frame(t) { s2.seek(t); },
                    };
                    window.film.frame(19.8);
                    const x = document.querySelector('#stage svg').outerHTML;
                    window.film.frame(2.7);
                    window.film.frame(19.8);
                    const y = document.querySelector('#stage svg').outerHTML;
                    return x === y && window.film.width === 1920 && window.film.duration === 21;
                }""",
                [CHAPTER_19, durs],
            )
            self.assertTrue(ok)
            self.assertEqual(page.screenshot(type="png"), png_a[19.8])
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
