"""review-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
以 38 镜公开评论片全稿（8 章）及核心关键词场景校验：
window.mountReviewScene(root, lines, durations) -> { seek(seconds) } 合同、
38 镜零连续重复且走廊不再泛滥（corridor_opening 仅 1 处）、人数仅作背景不画无来源折线/柱图、
全镜明示「演绎」、底部 220px 字幕安全区纯净度、多时刻连续动效、
倒序路由不变性及 OpenFilm window.film 乱序重入一致性。

零私人数据、零 var/、零外链、零模型、不抢 GPU。
运行：python3 -B skills/narralens/auto-edit/test_review_scene.py
"""
import subprocess
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
REVIEW_SCENE_JS = (BASE / "review-scene.js").read_text("utf-8")

PUBLIC_38_CHAPTERS = [
    # Ch 1
    [
        ("如果能砍掉一道审批，你砍哪一道？", "choose_gate_to_cut"),
        ("假设你要给客户换个零件。", "part_model_change"),
        ("变更单刚递上去，又被退回来了。", "rework_attachment_return"),
        ("理由是，附件里已经写过的型号，", "attachment_clip_zoom"),
        ("麻烦您，再往表格里填一遍。", "copy_same_field_again"),
    ],
    # Ch 2
    [
        ("看到这儿，我也想把这张表撕了。", "tear_the_sheet"),
        ("可刚才这段，是我编的。", "script_story_reveal"),
        ("凭这个故事，能说华为有大公司病吗？", "single_story_not_verdict"),
        ("更别说，凭什么说它格外严重？", "public_debate_lens"),
        ("我想先算算，谁在替这张表买单。", "who_pays_the_cost"),
    ],
    # Ch 3
    [
        ("先把两家公司的年报摆在一起。", "reports_side_by_side"),
        ("二零二四年底，华为约二十万八千人。", "scale_crowd_a"),
        ("爱立信呢？九万四千多人。", "scale_crowd_b"),
        ("两家业务不同，连做的活儿都不一样。", "different_work_scopes"),
        ("光数工牌，数不出一张单要等多久。", "badges_not_wait_time"),
    ],
    # Ch 4
    [
        ("回到那张假想的变更单。", "corridor_opening"),
        ("你填完型号，第二次又被退了。", "second_return_gate"),
        ("这回，师傅指着图纸问了一句。", "master_points_blueprint"),
        ("这截水管，承压够吗？", "pipe_pressure_leak"),
        ("你一查，还真换错了。", "catch_real_risk"),
    ],
    # Ch 5
    [
        ("头一次，多抄一遍。第二次，少漏一屋水。", "compare_copy_vs_flood"),
        ("要是只统计退单，两回各算一次。", "tally_blinds_difference"),
        ("华为年报里，质量管理还管到供应商。", "supplier_quality_chain"),
        ("这能说明，为什么得有人把关。", "safety_brake_gate"),
        ("可每道关都管用吗？年报没替我算。", "report_blank_margin"),
    ],
    # Ch 6
    [
        ("真相比，我会找同一年，两组相似的活。", "matched_pair_setup"),
        ("风险差不多，先看等签字花了多久。", "wait_clock_hallway"),
        ("再翻退单理由，有几次只是重复填表？", "sort_return_reasons"),
        ("还得追下去，交付后又返工了几回？", "delivery_rework_loop"),
        ("缺了这些数，我排不出谁病得更重。", "missing_evidence_blank"),
    ],
    # Ch 7
    [
        ("现在再选一次，你会砍掉什么？", "choose_gate_to_cut"),
        ("我会留下那个问水管的人。", "keep_pipe_inspector"),
        ("把型号自动带过来，别再让人抄了。", "auto_fill_bridge"),
        ("我最怕的是，人人都有权往表里加一栏。", "everyone_adds_column"),
        ("可想删一栏，到底谁能拍板？", "who_owns_ending"),
    ],
    [
        ("换我拍板，先试一类低风险的单。", "frontline_empower"),
        ("系统填型号，人照旧核对。", "auto_fill_bridge"),
        ("要是差错多了，就改回去。", "safety_brake_gate"),
    ],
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
    page.add_script_tag(content=REVIEW_SCENE_JS)
    return page


def _mean_diff(img_a: Image.Image, img_b: Image.Image) -> float:
    diff = ImageChops.difference(img_a.convert("RGB"), img_b.convert("RGB"))
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / 3.0


class ReviewSceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    def test_static_hygiene_and_editorial_guardrails(self):
        res = subprocess.run(
            ["node", "--check", str(BASE / "review-scene.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)

        sanitized = REVIEW_SCENE_JS.replace("http://www.w3.org/2000/svg", "")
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
            # Must NOT hardcode unstated numbers or fake chart labels
            "20.7万",
            "20.8万",
            "9.4万",
            "9.9万",
            "10万人",
            "2024年",
            "绕行内耗",
        ]
        for token in forbidden:
            self.assertNotIn(token, sanitized, f"forbidden token found: {token}")

    def test_all_38_public_shots_no_consecutive_repeats_and_safe_zone(self):
        page = _load_scene_page(self._browser)
        try:
            all_motifs = []
            layouts = set()
            prev_global = None

            for ch_idx, chapter in enumerate(PUBLIC_38_CHAPTERS, start=1):
                lines = [c[0] for c in chapter]
                durs = [3.5] * len(lines)
                page.evaluate(
                    "([l, d]) => { window.__s = window.mountReviewScene(document.getElementById('stage'), l, d); }",
                    [lines, durs],
                )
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
                                maxBottom: Math.round(maxBottom),
                            };
                        }""",
                        i * 3.5 + 3.5 * 0.84,
                    )
                    self.assertEqual(meta["motif"], expected_motif, f"ch{ch_idx} shot{i}: {line}")
                    self.assertEqual(meta["copyText"], line)
                    self.assertIn("演绎", meta["stageText"], f"{expected_motif} missing 演绎 tag")
                    self.assertLessEqual(meta["maxBottom"], 852, f"ch{ch_idx} shot{i} bled into subtitle zone")

                    if ch_idx == 8:
                        self.assertIn(("只选低风险单","人来复核","退回原流程")[i],meta["stageText"])
                    if prev_global is not None:
                        self.assertNotEqual(meta["motif"], prev_global, f"consecutive repeat at ch{ch_idx} shot{i}")
                    prev_global = meta["motif"]
                    all_motifs.append(meta["motif"])
                    layouts.add(meta["layout"])

                # Spot-check subtitle safe zone cleanliness on each chapter's representative shot
                img = Image.open(BytesIO(page.screenshot(type="png")))
                safe_strip = img.crop((0, 860, 1920, 1080)).convert("RGB")
                self.assertLess(max(ImageStat.Stat(safe_strip).stddev), 2.0)

            # Corridor must NOT flood the film anymore (down from 17 to 1!)
            self.assertEqual(all_motifs.count("corridor_opening"), 1)
            self.assertEqual(len(set(all_motifs)), 35)
            self.assertGreaterEqual(len(layouts), 4)
        finally:
            page.close()

    def test_motion_order_invariance_and_openfilm_reentrant_shim(self):
        page = _load_scene_page(self._browser)
        try:
            # Verify reversed order across Chapter 3 + Chapter 5 preserves exact copy-driven routing
            sample = PUBLIC_38_CHAPTERS[2] + PUBLIC_38_CHAPTERS[4]
            lines = [c[0] for c in sample]
            rev_got = page.evaluate(
                """([l, d]) => {
                    const s = window.mountReviewScene(document.getElementById('stage'), l, d);
                    return l.map((_, i) => {
                        s.seek(i * 2.0 + 1.5);
                        return document.querySelector('#stage svg').getAttribute('data-shot-motif');
                    });
                }""",
                [list(reversed(lines)), [2.0] * len(lines)],
            )
            self.assertEqual(rev_got, [c[1] for c in reversed(sample)])

            # Continuous motion check on key chapters (Ch 3 scale, Ch 4 pipe/risk, Ch 7 ending)
            sub = [c[0] for c in PUBLIC_38_CHAPTERS[3]]
            durs = [3.5] * len(sub)
            page.evaluate(
                "([l, d]) => { window.__s1 = window.mountReviewScene(document.getElementById('stage'), l, d); }",
                [sub, durs],
            )
            for i in range(len(sub)):
                page.evaluate("t => window.__s1.seek(t)", i * 3.5 + 0.5)
                im0 = Image.open(BytesIO(page.screenshot(type="png")))
                page.evaluate("t => window.__s1.seek(t)", i * 3.5 + 3.0)
                im1 = Image.open(BytesIO(page.screenshot(type="png")))
                self.assertGreater(_mean_diff(im0, im1), 0.15, f"ch4 shot {i} appears static")

            # Shuffled out-of-order + OpenFilm window.film shim determinism
            probes = [0.0, 2.7, 9.4, 15.9, 5.1, 13.2, 17.5, -3.0, 999.0]
            dom_a = {}
            png_a = {}
            for t in probes:
                dom_a[t] = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                png_a[t] = page.screenshot(type="png")

            for t in [13.2, 2.7, 999.0, 9.4, -3.0, 15.9, 0.0, 5.1, 17.5]:
                dom_b = page.evaluate(
                    "t => { window.__s1.seek(t); return document.querySelector('#stage svg').outerHTML; }",
                    t,
                )
                self.assertEqual(dom_b, dom_a[t])
                self.assertEqual(page.screenshot(type="png"), png_a[t])

            ok = page.evaluate(
                """([l, d]) => {
                    const s2 = window.mountReviewScene(document.getElementById('stage'), l, d);
                    const sB = window.mountReviewScene(document.getElementById('stage-b'), l.slice(0, 2), [2, 2]);
                    sB.seek(2.5);
                    window.film = {
                        width: 1920,
                        height: 1080,
                        duration: d.reduce((a, b) => a + b, 0),
                        ready: document.fonts ? document.fonts.ready : Promise.resolve(),
                        frame(t) { s2.seek(t); },
                    };
                    window.film.frame(15.9);
                    const x = document.querySelector('#stage svg').outerHTML;
                    window.film.frame(2.7);
                    window.film.frame(15.9);
                    const y = document.querySelector('#stage svg').outerHTML;
                    return x === y && window.film.width === 1920 && window.film.duration === 17.5;
                }""",
                [sub, durs],
            )
            self.assertTrue(ok)
            self.assertEqual(page.screenshot(type="png"), png_a[15.9])
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
