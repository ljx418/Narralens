"""mail-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
校验 window.mountMailScene(root, lines, durations) -> { seek(seconds) } 合同、
独立重入乱序定位、按文案语义选物件（不硬编码顺序）、统一 #12211D 底部字幕带（y=852..1080）
与艺术区严格裁切（y<=852）、兼容旧 9 句与 n38edit/public-script 第 7–8 章全稿，
以及 OpenFilm window.film.frame(t) 接入兼容性。

零真实素材、零 var/、零模型、零联网、不抢 GPU。
运行：python3 -B skills/narralens/auto-edit/test_mail_scene.py
"""
import re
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

N38_CH78_LINES = [
    "再比如，你要发邮件跟朋友改个时间。",
    "周五的会挪到下周一。改一句话就行。",
    "你想写得客气点，AI 顺手补了个理由。",
    "“临时有事。”你盯着这四个字，有点儿尴尬。",
    "你只是想把周五晚上空出来。",
    "三版都摆在眼前，你的手却停在了发送键上。",
    "要是老朋友，也许不用多解释。",
    "可要是只见过一面的人呢？",
    "把日期圈出来，几秒钟的事。",
    "跟谁解释、解释到哪一步，这分寸，AI 拿得准吗？",
]

OLD_CH78_LINES = [
    "换个场景。你得给朋友发一封改期邮件。",
    "周五的会，挪到下周一。改一句话就行。",
    "想再客气点，工具顺手补了个理由。",
    "临时有事。你盯着这四个字，觉得有点尴尬。",
    "你只是想把周五晚上空出来。",
    "现在，发送键上面，悬着三份稿。",
    "跟老朋友，你也许不用解释。",
    "如果发给刚见过一面的人呢？",
    "圈出日期，几秒钟的事。",
    "要向谁解释多少，这个分寸，工具替你拿得准吗？",
]

EXPECTED_CH78_STATES = [
    "single_sentence",
    "calendar_reschedule",
    "politeness_bloat",
    "question_reason",
    "single_sentence",
    "hover_send_tri",
    "audience_explain_load",
    "audience_explain_load",
    "circle_markup",
    "audience_explain_load",
]

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #12211D; }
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
        args=["--no-sandbox", "--mute-audio", "--disable-gpu", "--disable-dev-shm-usage"],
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
        res = subprocess.run(
            ["node", "--check", str(BASE / "mail-scene.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)

        for hit in re.findall(r"https?://[^\s'\"\)]+", MAIL_SCENE_JS):
            self.assertEqual(hit, "http://www.w3.org/2000/svg", f"external URL found: {hit}")

        forbidden = [
            "innerHTML",
            "outerHTML",
            "insertAdjacentHTML",
            "requestAnimationFrame",
            "setInterval",
            "setTimeout",
            "Date.now",
            "performance.now",
            "Math.random",
            "@keyframes",
        ]
        for token in forbidden:
            self.assertNotIn(token, MAIL_SCENE_JS, f"forbidden token found: {token}")

    def test_contract_1920x1080_unified_plinth_and_motion(self):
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
                        const cap = svg.querySelector('[data-layer="caption"]');
                        const capRect = cap.getBoundingClientRect();
                        const ws = svg.querySelector('[data-layer="workspace"]');
                        const wsRect = ws.getBoundingClientRect();
                        return {
                            idx: Number(svg.getAttribute('data-shot-index')),
                            state: svg.getAttribute('data-shot-state'),
                            captionText: cap.textContent,
                            captionY: Number(cap.getAttribute('y')),
                            captionRight: capRect.right,
                            wsBottom: Math.round(wsRect.bottom),
                        };
                    }""",
                    t_settled,
                )
                settled_img = Image.open(BytesIO(page.screenshot(type="png")))

                self.assertEqual(meta["idx"], idx)
                self.assertEqual(meta["state"], EXPECTED_9_STATES[idx])
                self.assertEqual(meta["captionText"], REAL_9_LINES[idx])
                self.assertEqual(meta["captionY"], 984)
                self.assertLess(meta["captionRight"], 1920)
                self.assertLessEqual(meta["wsBottom"], 853, f"shot {idx} workspace bled into plinth")

                # Unified #12211D plinth border strip at y=856..876 must match door/keys plinth
                plinth_edge = settled_img.crop((0, 856, 1920, 876)).convert("RGB")
                for ch, target in enumerate((0x12, 0x21, 0x1D)):
                    lo, hi = plinth_edge.getextrema()[ch]
                    self.assertLessEqual(abs(lo - target), 2)
                    self.assertLessEqual(abs(hi - target), 2)

                self.assertGreater(
                    _mean_diff(early_img, settled_img),
                    0.08,
                    f"shot {idx} ({meta['state']}) appears frozen between u=0.12 and u=0.82",
                )

                states.append(meta["state"])
                settled_imgs.append(settled_img)

            self.assertEqual(len(set(states)), 9)
            for i in range(len(settled_imgs)):
                for j in range(i + 1, len(settled_imgs)):
                    diff = _mean_diff(settled_imgs[i], settled_imgs[j])
                    self.assertGreater(diff, 1.5, f"shots {i} and {j} look too similar (diff={diff:.2f})")
        finally:
            page.close()

    def test_n38_and_old_ch78_scripts_full_compatibility(self):
        page = _load_scene_page(self._browser)
        try:
            for label, script_lines in (("n38edit", N38_CH78_LINES), ("old_public", OLD_CH78_LINES)):
                durs = [3.5] * len(script_lines)
                res = page.evaluate(
                    """([lines, durs]) => {
                        const s = window.mountMailScene(document.getElementById('stage'), lines, durs);
                        return lines.map((_, i) => {
                            s.seek(i * 3.5 + 2.6);
                            const svg = document.querySelector('#stage svg');
                            const fEl = svg.querySelector('[data-framing]');
                            const cap = svg.querySelector('[data-layer="caption"]');
                            return {
                                state: svg.getAttribute('data-shot-state'),
                                framing: fEl ? fEl.getAttribute('data-framing') : '',
                                caption: cap ? cap.textContent : '',
                                text: svg.querySelector('[data-layer="workspace"]').textContent,
                            };
                        });
                    }""",
                    [script_lines, durs],
                )
                got_states = [r["state"] for r in res]
                self.assertEqual(got_states, EXPECTED_CH78_STATES, f"{label} state routing mismatch")
                # L29 shows 周五/下周一, L31 cleanly strips Chinese quotes around 临时有事
                self.assertIn("周五", res[1]["text"])
                self.assertIn("下周一", res[1]["text"])
                self.assertIn("临时有事", res[3]["text"])
                self.assertNotIn("““", res[3]["text"])
                self.assertNotIn("”", res[3]["text"])
                # L32 evening free, L34 old friend, L35 acquaintance, L37 balance all have distinct framings
                self.assertEqual(res[4]["framing"], "evening_free")
                self.assertEqual(res[6]["framing"], "audience_friend")
                self.assertEqual(res[7]["framing"], "audience_acquaintance")
                self.assertEqual(res[9]["framing"], "audience_balance")
                # Every caption matches exact line
                for i, line in enumerate(script_lines):
                    self.assertEqual(res[i]["caption"], line)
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
                self.assertEqual(page.screenshot(type="png"), forward_png[t])
        finally:
            page.close()

    def test_semantic_routing_not_hardcoded_to_order(self):
        page = _load_scene_page(self._browser)
        try:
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
                            text: svg.querySelector('[data-layer="workspace"]').textContent,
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

    def test_openfilm_window_film_shim_and_xss_safety(self):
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

            # Hostile script string must never execute or inject script tag
            xss = page.evaluate(
                """() => {
                    const s = window.mountMailScene(document.getElementById('stage'), ['<script>alert(1)</script>'], [3]);
                    s.seek(1.5);
                    return {
                        scripts: document.querySelectorAll('#stage script').length,
                        caption: document.querySelector('#stage [data-layer="caption"]').textContent,
                    };
                }"""
            )
            self.assertEqual(xss["scripts"], 0)
            self.assertEqual(xss["caption"], "<script>alert(1)</script>")
        finally:
            page.close()

    def test_upgraded_shots_3_7_9_multibeat_motion(self):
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
                            const ws = svg.querySelector('[data-layer="workspace"]');
                            return {
                                state: svg.getAttribute('data-shot-state'),
                                framing: fEl ? fEl.getAttribute('data-framing') : '',
                                wsBottom: Math.round(ws.getBoundingClientRect().bottom),
                            };
                        }""",
                        t,
                    )
                    self.assertEqual(meta["state"], state)
                    self.assertEqual(meta["framing"], framing)
                    self.assertLessEqual(meta["wsBottom"], 853)
                    imgs.append(Image.open(BytesIO(page.screenshot(type="png"))))

                self.assertGreater(_mean_diff(imgs[0], imgs[1]), 0.15, f"shot {idx+1} flat between u=0.12 and u=0.48")
                self.assertGreater(_mean_diff(imgs[1], imgs[2]), 0.15, f"shot {idx+1} flat between u=0.48 and u=0.84")
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
