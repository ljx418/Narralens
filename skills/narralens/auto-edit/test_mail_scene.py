"""mail-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
校验 window.mountMailScene(root, lines, durations) -> { seek(seconds) } 合同、
独立重入乱序定位、按文案语义选物件（不硬编码顺序）、底部 220px 字幕安全区纯净度、
同一邮件编辑窗跨镜位置连续性，以及 OpenFilm window.film.frame(t) 接入兼容性。

零真实素材、零 var/、零模型、零联网、不抢 GPU。
运行：python3 -B skills/narralens/auto-edit/test_mail_scene.py
"""
import json
import subprocess
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
MAIL_SCENE_JS = (BASE / "mail-scene.js").read_text("utf-8")

REAL_9_LINES = [
    "手指悬在发送键上。三份稿子，发哪一份？",
    "你只想让 AI 帮忙改一句话。",
    "现在，你得当三份稿子的主编。",
    "可要是只请它圈出改动的地方呢？",
    "比如，你想把周五的会改到下周一。",
    "它写得很客气，还替你补了个理由。",
    "临时有事。可你真想这么说吗？",
    "你又得决定，解释多少，向谁解释。",
    "要是它只改日期，那封邮件早就发出去了。",
]
REAL_9_DURATIONS = [3.5, 3.0, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5, 4.0]

EXPECTED_9_STATES = [
    "hover_send_tri",
    "single_sentence",
    "three_drafts_editor",
    "circle_markup",
    "calendar_reschedule",
    "politeness_bloat",
    "question_reason",
    "audience_explain_load",
    "clean_date_sent",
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
    page.add_script_tag(content=MAIL_SCENE_JS)
    return page


def _mean_diff(img_a: Image.Image, img_b: Image.Image) -> float:
    diff = ImageChops.difference(img_a.convert("RGB"), img_b.convert("RGB"))
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / 3.0


class MailSceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    def test_static_hygiene_and_syntax(self):
        # Node syntax check
        res = subprocess.run(
            ["node", "--check", str(BASE / "mail-scene.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)

        # Must remain pure deterministic SVG DOM without innerHTML or wall-clock animations
        forbidden = [
            "innerHTML",
            "outerHTML",
            "requestAnimationFrame",
            "setInterval",
            "setTimeout",
            "Date.now",
            "performance.now",
            "@keyframes",
        ]
        for token in forbidden:
            self.assertNotIn(token, MAIL_SCENE_JS, f"forbidden token found: {token}")

    def test_contract_1920x1080_continuity_and_subtitle_safe_zone(self):
        page = _load_scene_page(self._browser)
        try:
            info = page.evaluate(
                """([lines, durs]) => {
                    const root = document.getElementById('stage');
                    window.__scene = window.mountMailScene(root, lines, durs);
                    const svg = root.querySelector('svg');
                    const rect = svg.getBoundingClientRect();
                    return {
                        hasSeek: typeof window.__scene?.seek === 'function',
                        viewBox: svg.getAttribute('viewBox'),
                        w: Math.round(rect.width),
                        h: Math.round(rect.height),
                    };
                }""",
                [REAL_9_LINES, REAL_9_DURATIONS],
            )
            self.assertTrue(info["hasSeek"])
            self.assertEqual(info["viewBox"], "0 0 1920 1080")
            self.assertEqual((info["w"], info["h"]), (1920, 1080))

            states = []
            settled_imgs = []
            t_cursor = 0.0

            for idx, dur in enumerate(REAL_9_DURATIONS):
                t_early = t_cursor + dur * 0.12
                t_settled = t_cursor + dur * 0.82
                t_cursor += dur

                page.evaluate("t => window.__scene.seek(t)", t_early)
                early_img = Image.open(BytesIO(page.screenshot(type="png")))

                meta = page.evaluate(
                    """t => {
                        window.__scene.seek(t);
                        const svg = document.querySelector('#stage svg');
                        const win = svg.querySelector('[data-layer="workspace"] > rect:nth-of-type(2)');
                        const copyTexts = Array.from(svg.querySelectorAll('[data-layer="copy"] text'))
                            .map(el => el.textContent).join('');
                        // Check no visual element inside copy/workspace bleeds below y=855
                        const nodes = svg.querySelectorAll('[data-layer="copy"] *, [data-layer="workspace"] *');
                        let maxBottom = 0;
                        for (const el of nodes) {
                            const r = el.getBoundingClientRect();
                            if (r.width > 0 && r.height > 0 && r.bottom > maxBottom) {
                                maxBottom = r.bottom;
                            }
                        }
                        return {
                            idx: Number(svg.getAttribute('data-shot-index')),
                            state: svg.getAttribute('data-shot-state'),
                            winBox: win ? [
                                Number(win.getAttribute('x')),
                                Number(win.getAttribute('y')),
                                Number(win.getAttribute('width')),
                                Number(win.getAttribute('height')),
                            ] : null,
                            copyTexts,
                            maxBottom: Math.round(maxBottom),
                        };
                    }""",
                    t_settled,
                )
                settled_img = Image.open(BytesIO(page.screenshot(type="png")))

                self.assertEqual(meta["idx"], idx)
                self.assertEqual(meta["state"], EXPECTED_9_STATES[idx])
                if meta["state"] in ("three_drafts_editor", "question_reason", "clean_date_sent"):
                    self.assertNotEqual(
                        meta["winBox"],
                        [668, 132, 1156, 690],
                        f"upgraded shot {idx} ({meta['state']}) should break out of locked 35:65 framing",
                    )
                else:
                    self.assertEqual(meta["winBox"], [668, 132, 1156, 690], "untouched composer frame must stay locked")
                self.assertEqual(meta["copyTexts"], REAL_9_LINES[idx])
                self.assertLessEqual(meta["maxBottom"], 852, f"shot {idx} bled into subtitle zone")

                # Subtitle safe zone y=860..1080 must be flat & clean
                safe_strip = settled_img.crop((0, 860, 1920, 1080)).convert("RGB")
                safe_std = max(ImageStat.Stat(safe_strip).stddev)
                self.assertLess(safe_std, 2.0, f"shot {idx} subtitle zone noisy: stddev={safe_std}")

                # Intra-shot animation must actually move between early and settled timestamps
                self.assertGreater(
                    _mean_diff(early_img, settled_img),
                    0.08,
                    f"shot {idx} ({meta['state']}) appears frozen between u=0.12 and u=0.82",
                )

                states.append(meta["state"])
                settled_imgs.append(settled_img)

            # All 9 shots have distinct semantic states and visibly distinct frames
            self.assertEqual(len(set(states)), 9)
            for i in range(len(settled_imgs)):
                for j in range(i + 1, len(settled_imgs)):
                    diff = _mean_diff(settled_imgs[i], settled_imgs[j])
                    self.assertGreater(diff, 1.5, f"shots {i} and {j} look too similar (diff={diff:.2f})")
        finally:
            page.close()

    def test_out_of_order_and_reentrant_determinism(self):
        page = _load_scene_page(self._browser)
        try:
            page.evaluate(
                """([lines, durs]) => {
                    window.__s1 = window.mountMailScene(document.getElementById('stage'), lines, durs);
                }""",
                [REAL_9_LINES, REAL_9_DURATIONS],
            )
            probes = [0.0, 2.8, 15.6, 29.9, 8.2, 22.1, 31.5, -2.0, 999.0]

            forward_dom = {}
            forward_png = {}
            for t in probes:
                dom = page.evaluate(
                    """t => {
                        window.__s1.seek(t);
                        return document.getElementById('stage').querySelector('svg').outerHTML;
                    }""",
                    t,
                )
                forward_dom[t] = dom
                forward_png[t] = page.screenshot(type="png")

            # Shuffled reverse seek order on same mount
            shuffled = [22.1, 2.8, 999.0, 15.6, -2.0, 29.9, 0.0, 31.5, 8.2]
            for t in shuffled:
                dom = page.evaluate(
                    """t => {
                        window.__s1.seek(t);
                        return document.getElementById('stage').querySelector('svg').outerHTML;
                    }""",
                    t,
                )
                self.assertEqual(dom, forward_dom[t], f"out-of-order SVG mismatch at t={t}")
                self.assertEqual(page.screenshot(type="png"), forward_png[t], f"out-of-order PNG mismatch at t={t}")

            # Independent re-mount on the same root + a second independent root
            page.evaluate(
                """([lines, durs]) => {
                    window.__s2 = window.mountMailScene(document.getElementById('stage'), lines, durs);
                    window.__sB = window.mountMailScene(document.getElementById('stage-b'), lines.slice(0, 3), [2, 2, 2]);
                    window.__sB.seek(3.1);
                }""",
                [REAL_9_LINES, REAL_9_DURATIONS],
            )
            for t in [29.9, 15.6, 2.8]:
                page.evaluate("t => window.__s2.seek(t)", t)
                self.assertEqual(
                    page.screenshot(type="png"),
                    forward_png[t],
                    f"re-entrant re-mount PNG mismatch at t={t}",
                )
        finally:
            page.close()

    def test_semantic_routing_not_hardcoded_to_order(self):
        page = _load_scene_page(self._browser)
        try:
            # 1. Reversed real lines must keep their semantic states per line
            rev_lines = list(reversed(REAL_9_LINES))
            rev_durs = [2.0] * len(rev_lines)
            rev_states = page.evaluate(
                """([lines, durs]) => {
                    const s = window.mountMailScene(document.getElementById('stage'), lines, durs);
                    return lines.map((_, i) => {
                        s.seek(i * 2.0 + 1.5);
                        return document.querySelector('#stage svg').getAttribute('data-shot-state');
                    });
                }""",
                [rev_lines, rev_durs],
            )
            self.assertEqual(rev_states, list(reversed(EXPECTED_9_STATES)))

            # 2. Paraphrased variant copy + dynamic day extraction (no hardcoded 周五/下周一)
            variants = [
                ("把周三的例会改约到周四。", "calendar_reschedule"),
                ("只标出改动的那几个词。", "circle_markup"),
                ("AI多写了一大段客套借口。", "politeness_bloat"),
                ("鼠标停在发送按钮上，两版草稿选哪个？", "hover_send_tri"),
                ("改完日期直接就发出去了。", "clean_date_sent"),
            ]
            v_lines = [v[0] for v in variants]
            v_durs = [3.0] * len(v_lines)
            result = page.evaluate(
                """([lines, durs]) => {
                    const s = window.mountMailScene(document.getElementById('stage'), lines, durs);
                    return lines.map((_, i) => {
                        s.seek(i * 3.0 + 2.4);
                        const svg = document.querySelector('#stage svg');
                        return {
                            state: svg.getAttribute('data-shot-state'),
                            text: svg.textContent,
                        };
                    });
                }""",
                [v_lines, v_durs],
            )
            for i, (_, expected_state) in enumerate(variants):
                self.assertEqual(result[i]["state"], expected_state)
            self.assertIn("周三", result[0]["text"])
            self.assertIn("周四", result[0]["text"])
            self.assertNotIn("周五", result[0]["text"])
        finally:
            page.close()

    def test_openfilm_window_film_shim(self):
        page = _load_scene_page(self._browser)
        try:
            ok = page.evaluate(
                """([lines, durs]) => {
                    const scene = window.mountMailScene(document.getElementById('stage'), lines, durs);
                    window.film = {
                        width: 1920,
                        height: 1080,
                        duration: durs.reduce((a, b) => a + b, 0),
                        ready: document.fonts ? document.fonts.ready : Promise.resolve(),
                        frame(t) { scene.seek(t); },
                    };
                    window.film.frame(14.5);
                    const a = document.querySelector('#stage svg').outerHTML;
                    window.film.frame(2.0);
                    window.film.frame(14.5);
                    const b = document.querySelector('#stage svg').outerHTML;
                    return { same: a === b, duration: window.film.duration, width: window.film.width };
                }""",
                [REAL_9_LINES, REAL_9_DURATIONS],
            )
            self.assertTrue(ok["same"])
            self.assertEqual(ok["width"], 1920)
            self.assertAlmostEqual(ok["duration"], sum(REAL_9_DURATIONS), places=4)
        finally:
            page.close()

    def test_upgraded_shots_3_7_9_multibeat_motion_and_safe_zone(self):
        page = _load_scene_page(self._browser)
        try:
            page.evaluate(
                "([lines, durs]) => { window.__s = window.mountMailScene(document.getElementById('stage'), lines, durs); }",
                [REAL_9_LINES, REAL_9_DURATIONS],
            )
            starts = []
            acc = 0.0
            for d in REAL_9_DURATIONS:
                starts.append(acc)
                acc += d

            expected_framings = {
                2: ("three_drafts_editor", "wide_desk"),
                6: ("question_reason", "closeup_reason"),
                8: ("clean_date_sent", "focused_send"),
            }
            for idx, (state, framing) in expected_framings.items():
                dur = REAL_9_DURATIONS[idx]
                imgs = []
                for u in (0.12, 0.48, 0.84):
                    t = starts[idx] + dur * u
                    meta = page.evaluate(
                        """t => {
                            window.__s.seek(t);
                            const svg = document.querySelector('#stage svg');
                            const fEl = svg.querySelector('[data-framing]');
                            const nodes = svg.querySelectorAll('[data-layer="copy"] *, [data-layer="workspace"] *');
                            let maxBottom = 0;
                            for (const el of nodes) {
                                const r = el.getBoundingClientRect();
                                if (r.width > 0 && r.height > 0 && r.bottom > maxBottom) maxBottom = r.bottom;
                            }
                            return {
                                state: svg.getAttribute('data-shot-state'),
                                framing: fEl ? fEl.getAttribute('data-framing') : '',
                                maxBottom: Math.round(maxBottom),
                            };
                        }""",
                        t,
                    )
                    self.assertEqual(meta["state"], state)
                    self.assertEqual(meta["framing"], framing)
                    self.assertLessEqual(meta["maxBottom"], 852, f"shot {idx+1} u={u} bled into subtitle zone")

                    img = Image.open(BytesIO(page.screenshot(type="png")))
                    safe_strip = img.crop((0, 860, 1920, 1080)).convert("RGB")
                    self.assertLess(max(ImageStat.Stat(safe_strip).stddev), 2.0)
                    imgs.append(img)

                # Continuous multi-beat progress: both early->mid AND mid->late must visibly advance
                self.assertGreater(_mean_diff(imgs[0], imgs[1]), 0.15, f"shot {idx+1} flat between u=0.12 and u=0.48")
                self.assertGreater(_mean_diff(imgs[1], imgs[2]), 0.15, f"shot {idx+1} flat between u=0.48 and u=0.84")
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
