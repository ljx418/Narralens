"""history-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
以 7 章实际叙事语句覆盖（第 1 章卸任/儿子/桌子/传家宝；第 2 章任命/统一/父子；
第 3 章郡国并行/王国内有县；第 4 章州监察改行政/隋撤郡/楼上装修；第 5 章唐代羁縻州首领可世袭；
第 6 章县下乡里/假想洪水田埂报损；第 7 章县延续/落款/泥脚印），
校验 window.mountHistoryScene(root, lines, durations) -> { seek(seconds) } 合同、
文案语义路由（绝不把大量句子误判为印章、不靠固定序号）、洪水和泥脚印专属视觉变化、
全虚拟文书标示「演绎」、无地图、无编造官印文字、无自动补无史实依据的数据、
底部 220px 字幕安全区纯净度及 OpenFilm window.film 乱序重入一致性。

零私人数据、零 var/、零外链、零模型、不抢 GPU。
运行：python3 -B skills/narralens/auto-edit/test_history_scene.py
"""
import subprocess
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
HISTORY_SCENE_JS = (BASE / "history-scene.js").read_text("utf-8")

SEVEN_CHAPTERS = [
    # Ch 1: 卸任、儿子、桌子、传家宝
    [
        ("一位地方官任满卸任，儿子却不能替他接下官位。", "rotate_office"),
        ("公案上的桌子与印信都带不走，官位不是传家宝。", "heirloom_desk"),
        ("哪怕干得再久，离任交接时也得把印信留在衙门。", "rotate_office"),
    ],
    # Ch 2: 任命、统一、父子
    [
        ("一枚印章、一封任命书，把地方官的权力系于中枢。", "seal_and_edict"),
        ("秦统一后废分封、推行郡县制，将地方统属收归中央。", "qin_unify"),
        ("从此地方职位不再父子相传，而是由朝廷任免流官。", "father_son_split"),
    ],
    # Ch 3: 郡国并行、王国内有县
    [
        ("汉初一度实行郡国并行，郡县与诸侯封国两套并存。", "han_dual_track"),
        ("有意思的是，诸侯王国内部照样设县，底下仍是县。", "kingdom_has_counties"),
        ("后来借推恩削藩逐步拆分封国，重心仍落回直属郡县。", "han_dual_track"),
    ],
    # Ch 4: 州监察改行政、隋撤郡、楼上装修
    [
        ("原本负责巡查监察的州，后来慢慢变成握有实权的行政层级。", "inspector_to_governor"),
        ("到了隋代干脆撤郡并层，好比楼上反复装修翻修。", "floor_renovation"),
        ("后世行政层级反复变化，中层起伏而基层县始终稳固。", "tier_evolution"),
    ],
    # Ch 5: 唐代羁縻州首领可世袭
    [
        ("不过制度并非铁板一块，边疆羁縻州就允许当地首领世袭。", "jimi_hereditary"),
        ("受距离衰减与成本制约，治理总有收放两难的制度边界。", "institution_boundary"),
    ],
    # Ch 6: 县下乡里与假想洪水田埂报损
    [
        ("县以下治理并不全靠官衙，日常还得依托乡里宗族承接。", "below_county"),
        ("假想一场洪水冲断田埂，乡里要先查勘庄稼再向县署报损。", "flood_field_report"),
        ("政令文书自上而下，赋税账册自下而上往返驿传。", "dispatch_relay"),
    ],
    # Ch 7: 县延续、落款、泥脚印
    [
        ("上层名称几经更迭，基层县制却一路延续至今。", "county_endures"),
        ("翻到一纸文书末尾的落款，常还能看见熟悉的地名。", "signature_colophon"),
        ("纸上的制度落到田间地面，留下的是一串沾着泥的泥脚印。", "muddy_footprints"),
    ],
]

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #EDE7DC; }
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
    page.add_script_tag(content=HISTORY_SCENE_JS)
    return page


def _mean_diff(img_a: Image.Image, img_b: Image.Image) -> float:
    diff = ImageChops.difference(img_a.convert("RGB"), img_b.convert("RGB"))
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / 3.0


class HistorySceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    def test_static_hygiene_and_historical_guardrails(self):
        res = subprocess.run(
            ["node", "--check", str(BASE / "history-scene.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)

        sanitized = HISTORY_SCENE_JS.replace("http://www.w3.org/2000/svg", "")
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
            # Historical guardrails: zero fabricated seal slogans, zero hardcoded unsupported counts/dynasty tables
            "受命于天",
            "奉天承运",
            "三十六郡",
            "36郡",
            "三省六部",
            "道州县",
            "省府县",
            "行中书省",
            "两千年",
            "2000年",
            "三千亩",
        ]
        for token in forbidden:
            self.assertNotIn(token, sanitized, f"forbidden token found: {token}")

    def test_seven_chapters_semantic_routing_no_seal_overcollapse_and_safe_zone(self):
        page = _load_scene_page(self._browser)
        try:
            all_motifs = []
            layouts = set()
            seen_by_motif = {}

            for ch_idx, chapter in enumerate(SEVEN_CHAPTERS, start=1):
                lines = [c[0] for c in chapter]
                durs = [3.5] * len(lines)
                page.evaluate(
                    "([l, d]) => { window.__s = window.mountHistoryScene(document.getElementById('stage'), l, d); }",
                    [lines, durs],
                )
                prev_motif = None
                for i, (line, expected_motif) in enumerate(chapter):
                    meta = page.evaluate(
                        """t => {
                            window.__s.seek(t);
                            const svg = document.querySelector('#stage svg');
                            const copyGroup = svg.querySelector('[data-layer="copy"] > g');
                            const copyText = Array.from(svg.querySelectorAll('[data-layer="copy"] text'))
                                .map(el => el.textContent).join('');
                            const stageText = Array.from(svg.querySelectorAll('[data-layer="stage"] text'))
                                .map(el => el.textContent).join('');
                            const sealTextNodes = svg.querySelectorAll('[data-seal-impression] text, [data-object="bronze-seal"] text').length;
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
                                stageText,
                                sealTextNodes,
                                maxBottom: Math.round(maxBottom),
                            };
                        }""",
                        i * 3.5 + 3.5 * 0.84,
                    )
                    self.assertEqual(meta["motif"], expected_motif, f"ch{ch_idx} shot{i}: {line}")
                    self.assertEqual(meta["copyText"], line)
                    self.assertIn("演绎", meta["stageText"], f"{expected_motif} missing 演绎 badge")
                    self.assertEqual(meta["sealTextNodes"], 0, f"{expected_motif} drew text on seal")
                    self.assertLessEqual(meta["maxBottom"], 852, f"ch{ch_idx} shot{i} bled into subtitle zone")
                    if prev_motif is not None:
                        self.assertNotEqual(meta["motif"], prev_motif, f"consecutive repeat in ch{ch_idx}: {prev_motif}")
                    prev_motif = meta["motif"]
                    all_motifs.append(meta["motif"])
                    layouts.add(meta["layout"])

                    if expected_motif not in seen_by_motif:
                        img = Image.open(BytesIO(page.screenshot(type="png")))
                        safe_strip = img.crop((0, 860, 1920, 1080)).convert("RGB")
                        self.assertLess(max(ImageStat.Stat(safe_strip).stddev), 2.0)
                        seen_by_motif[expected_motif] = img

            # Must NOT collapse unrelated lines onto seal_and_edict
            self.assertEqual(all_motifs.count("seal_and_edict"), 1)
            self.assertEqual(len(seen_by_motif), 18)
            self.assertGreaterEqual(len(layouts), 4)
        finally:
            page.close()

    def test_question_and_prop_hold(self):
        page = _load_scene_page(self._browser)
        try:
            labels = page.evaluate("""() => {
                const stage = document.getElementById('stage');
                const s = window.mountHistoryScene(stage, ['桌上那枚县印。','爹，这个能不能留给我？'], [4,4]);
                return [3,7].map(t => {
                    s.seek(t);
                    return [stage.querySelector('svg').dataset.shotMotif,stage.innerText || stage.textContent];
                });
            }""")
            self.assertEqual([r[0] for r in labels], ['seal_closeup','open_question'])
            self.assertIn('印信特写', labels[0][1])
            self.assertIn('设问', labels[1][1])
        finally:
            page.close()

    def test_flood_mud_and_new_motifs_continuous_motion_and_order_invariance(self):
        page = _load_scene_page(self._browser)
        try:
            focus_cases = [
                ("唐朝在一些边疆地区，设过羁縻州。", "jimi_hereditary"),
                ("公案上的桌子与印信都带不走，官位不是传家宝。", "heirloom_desk"),
                ("从此地方职位不再父子相传，而是由朝廷任免流官。", "father_son_split"),
                ("诸侯王国内部照样设县，底下仍是县。", "kingdom_has_counties"),
                ("原本负责巡查监察的州，慢慢变成握有实权的行政层级。", "inspector_to_governor"),
                ("到了隋代干脆撤郡并层，好比楼上反复装修翻修。", "floor_renovation"),
                ("边疆羁縻州就允许当地首领世袭。", "jimi_hereditary"),
                ("假想一场洪水冲断田埂，乡里查勘后向县署报损。", "flood_field_report"),
                ("翻到一纸文书末尾的落款，常还能看见熟悉的地名。", "signature_colophon"),
                ("纸上的制度落到田间地面，留下的是一串沾着泥的泥脚印。", "muddy_footprints"),
            ]
            lines = [c[0] for c in focus_cases]
            durs = [3.5] * len(lines)
            page.evaluate(
                "([l, d]) => { window.__s = window.mountHistoryScene(document.getElementById('stage'), l, d); }",
                [lines, durs],
            )
            for i, (_, expected_motif) in enumerate(focus_cases):
                imgs = []
                fp_counts = []
                for u in (0.14, 0.50, 0.86):
                    meta = page.evaluate(
                        """t => {
                            window.__s.seek(t);
                            const svg = document.querySelector('#stage svg');
                            return {
                                motif: svg.getAttribute('data-shot-motif'),
                                footprints: svg.querySelectorAll('[data-motif-element="mud-footprint"]').length,
                                stageText: Array.from(svg.querySelectorAll('[data-layer="stage"] text')).map(e => e.textContent).join(''),
                            };
                        }""",
                        i * 3.5 + 3.5 * u,
                    )
                    self.assertEqual(meta["motif"], expected_motif)
                    if expected_motif == "flood_field_report":
                        self.assertIn("假想", meta["stageText"])
                        self.assertIn("报损", meta["stageText"])
                    fp_counts.append(meta["footprints"])
                    imgs.append(Image.open(BytesIO(page.screenshot(type="png"))))

                if expected_motif == "muddy_footprints":
                    # Footprints must progressively step across the trail
                    self.assertLess(fp_counts[0], fp_counts[1])
                    self.assertLess(fp_counts[1], fp_counts[2])

                self.assertGreater(_mean_diff(imgs[0], imgs[1]), 0.15, f"{expected_motif} flat early->mid")
                self.assertGreater(_mean_diff(imgs[1], imgs[2]), 0.15, f"{expected_motif} flat mid->late")

            # Reversed order must preserve exact semantic routing per sentence (zero index dependence)
            rev_got = page.evaluate(
                """([l, d]) => {
                    const s = window.mountHistoryScene(document.getElementById('stage'), l, d);
                    return l.map((_, i) => {
                        s.seek(i * 2.0 + 1.5);
                        return document.querySelector('#stage svg').getAttribute('data-shot-motif');
                    });
                }""",
                [list(reversed(lines)), [2.0] * len(lines)],
            )
            self.assertEqual(rev_got, [c[1] for c in reversed(focus_cases)])
        finally:
            page.close()

    def test_out_of_order_reentrant_and_openfilm_film_shim(self):
        page = _load_scene_page(self._browser)
        try:
            lines = [c[0] for c in SEVEN_CHAPTERS[5] + SEVEN_CHAPTERS[6]]
            durs = [3.5] * len(lines)
            page.evaluate(
                "([l, d]) => { window.__s1 = window.mountHistoryScene(document.getElementById('stage'), l, d); }",
                [lines, durs],
            )
            probes = [0.0, 2.8, 9.6, 17.4, 5.2, 13.8, 21.0, -2.0, 999.0]
            dom_a = {}
            png_a = {}
            for t in probes:
                dom_a[t] = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                png_a[t] = page.screenshot(type="png")

            for t in [13.8, 2.8, 999.0, 9.6, -2.0, 17.4, 0.0, 5.2, 21.0]:
                dom_b = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                self.assertEqual(dom_b, dom_a[t])
                self.assertEqual(page.screenshot(type="png"), png_a[t])

            ok = page.evaluate(
                """([l, d]) => {
                    const s2 = window.mountHistoryScene(document.getElementById('stage'), l, d);
                    const sB = window.mountHistoryScene(document.getElementById('stage-b'), l.slice(0, 2), [2, 2]);
                    sB.seek(2.5);
                    window.film = {
                        width: 1920,
                        height: 1080,
                        duration: d.reduce((a, b) => a + b, 0),
                        ready: document.fonts ? document.fonts.ready : Promise.resolve(),
                        frame(t) { s2.seek(t); },
                    };
                    window.film.frame(17.4);
                    const x = document.querySelector('#stage svg').outerHTML;
                    window.film.frame(2.8);
                    window.film.frame(17.4);
                    const y = document.querySelector('#stage svg').outerHTML;
                    return x === y && window.film.width === 1920 && window.film.duration === 21;
                }""",
                [lines, durs],
            )
            self.assertTrue(ok)
            self.assertEqual(page.screenshot(type="png"), png_a[17.4])
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
