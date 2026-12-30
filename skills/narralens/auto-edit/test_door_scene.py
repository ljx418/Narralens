"""door-scene.js 离线自测（CPU 无头 Chromium 1920x1080）：
校验 window.mountDoorScene(root, lines, durations) -> { seek(seconds) } 合同、
文案语义路由（11 个叙事有别的镜头，绝不按固定序号硬编码）、门口与桌前反打、
画面内零文字零数字零卡片、全部纸雕不越界、底部 220px 字幕安全区纯净度、
乱序重入跳转一致性，以及 OpenFilm window.film.frame(t) 接入兼容性。

零私人素材、零 var/、零模型、零联网、不抢 GPU、不批量渲染。
运行：python3 -B skills/narralens/auto-edit/test_door_scene.py
"""
import re
import subprocess
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
DOOR_SCENE_JS = (BASE / "door-scene.js").read_text("utf-8")


# 每句文案对应一个语义镜头；顺序故意打乱，证明路由不靠序号。
LINES = [
    "蹲下来系鞋带，朱红的那根。",
    "手机亮了。",
    "同事把表格推过来。",
    "手搭在门把上。",
    "出门散个步。",
    "回来又接了活。",
    "整理一下笔记。",
    "累了，谁也没说话。",
    "任务转交给别人。",
    "明天再做吧。",
    "省下来的时间归谁。",
]
EXPECTED = [
    "tie_laces", "phone_lit", "colleague_sheet", "hand_on_handle", "walk_out",
    "come_back_work", "organize_notes", "fatigue_silence", "task_handover",
    "tomorrow", "door_quiet",
]
DURATIONS = [3.0] * len(LINES)
SETTINGS = {
    "tie_laces": "door", "phone_lit": "desk", "colleague_sheet": "desk",
    "hand_on_handle": "door", "walk_out": "door", "come_back_work": "door",
    "organize_notes": "desk", "fatigue_silence": "desk", "task_handover": "desk",
    "tomorrow": "door", "door_quiet": "door",
}

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #12211D; }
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
SAFE_TOP = 860
PLINTH = (0x12, 0x21, 0x1D)


def _launch_cpu_browser(pw):
    return pw.chromium.launch(headless=True, args=["--no-sandbox", "--mute-audio", "--disable-gpu", "--disable-dev-shm-usage"])


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=DOOR_SCENE_JS)
    return page


def _mount(page, lines=None, durations=None, stage="stage"):
    lines = LINES if lines is None else lines
    durations = DURATIONS if durations is None else durations
    page.evaluate(
        """([stage, lines, durations]) => {
            window.scene = mountDoorScene(document.getElementById(stage), lines, durations);
        }""",
        [stage, lines, durations],
    )


def _seek_html(page, t):
    return page.evaluate(
        """t => { window.scene.seek(t); return document.getElementById('stage').innerHTML; }""",
        t,
    )


class DoorSceneTests(unittest.TestCase):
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
        res = subprocess.run(["node", "--check", str(BASE / "door-scene.js")],
                             capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        src = DOOR_SCENE_JS
        # 外链：除 SVG 命名空间外不得出现任何协议、引用或取数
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
        got = page.evaluate("lines => lines.map(t => mountDoorScene.classifyLine(t))", LINES)
        self.assertEqual(got, EXPECTED)
        self.assertEqual(page.evaluate("() => mountDoorScene.classifyLine('也可能让人更轻松。')"),'walk_out')
        for negative in ('没那么轻松','并不轻松','谈不上轻松'):
            self.assertEqual(page.evaluate("x => mountDoorScene.classifyLine(x)",negative),'fatigue_silence')
        # 路由与顺序无关：打乱后每句仍命中同一个镜头
        shuffled = list(reversed(LINES))
        again = page.evaluate("lines => lines.map(t => mountDoorScene.classifyLine(t))", shuffled)
        self.assertEqual(again, list(reversed(EXPECTED)))
        # 未知句子落到安静的门口镜头，而不是报错或随机
        for text in ["", "省下来的时间归谁。", "嗯。", "这跟门口没关系。"]:
            self.assertEqual(page.evaluate("t => mountDoorScene.classifyLine(t)", text), "door_quiet")
        for bad in [None, 42, {}, []]:
            self.assertEqual(page.evaluate("t => mountDoorScene.classifyLine(t)", bad), "door_quiet")
        page.close()

    def test_at_least_eight_distinct_shots_and_reverse_cuts(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        fingerprints = []
        settings = []
        for i, motif in enumerate(EXPECTED):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            info = page.evaluate(
                """() => ({
                    motif: document.querySelector('#stage svg').getAttribute('data-shot-motif'),
                    setting: document.querySelector('#stage svg').getAttribute('data-shot-setting'),
                    flipped: document.querySelector('#stage svg').getAttribute('data-shot-flipped'),
                    art: document.querySelector('#stage [data-layer=art]').innerHTML,
                })"""
            )
            self.assertEqual(info["motif"], motif)
            self.assertEqual(info["setting"], SETTINGS[motif])
            fingerprints.append(info["art"])
            settings.append(info["setting"])
            if i and settings[i] == settings[i - 1]:
                self.assertEqual(info["flipped"], "true", "连续同场景应反打：" + motif)
        self.assertGreaterEqual(len(set(fingerprints)), 8, "至少 8 个叙事有别的镜头")
        self.assertEqual(len(set(fingerprints)), len(EXPECTED), "镜头之间不得共用同一套构图")
        self.assertEqual(set(settings), {"door", "desk"}, "门口与桌前都要出现")
        page.close()

    # ------------------------------------------------------------------ 画面纪律
    def test_no_text_numbers_or_cards(self):
        page = _load_scene_page(self._browser)
        _mount(page, LINES[:6], [3.0] * 6)
        for i in range(6):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.2)
            counts = page.evaluate(
                """() => ({
                    text: document.querySelectorAll('#stage text').length,
                    tspan: document.querySelectorAll('#stage tspan').length,
                    image: document.querySelectorAll('#stage image').length,
                    foreign: document.querySelectorAll('#stage foreignObject').length,
                    script: document.querySelectorAll('#stage script').length,
                    textContent: (document.getElementById('stage').textContent || '').trim().length,
                })"""
            )
            self.assertEqual(counts, {"text": 0, "tspan": 0, "image": 0, "foreign": 0,
                                      "script": 0, "textContent": 0}, "画面不得出现文字或卡片")
        page.close()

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
                self.assertLessEqual(box["b"], ART_BOTTOM + 0.5, "侵入字幕安全区 @%s" % t)
        page.close()

    def test_subtitle_safe_zone_is_spotless(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            png = page.screenshot(type="png")
            image = Image.open(BytesIO(png)).convert("RGB")
            self.assertEqual(image.size, (1920, 1080))
            band = image.crop((0, SAFE_TOP + 6, 1920, 1074))
            extrema = band.getextrema()
            for channel, (lo, hi) in enumerate(extrema):
                self.assertLessEqual(hi - lo, 2, "字幕安全区出现画面内容 @镜 %d 通道 %d" % (i, channel))
            for channel, (lo, hi) in enumerate(extrema):
                self.assertTrue(abs(lo - PLINTH[channel]) <= 2 and abs(hi - PLINTH[channel]) <= 2,
                                "字幕安全区底色被改动 @镜 %d" % i)
            # 画面区确实有内容，不是空白帧
            art = image.crop((0, 0, 1920, ART_BOTTOM))
            self.assertGreater(len(art.getcolors(maxcolors=1 << 20) or []), 8, "画面区不应为空")
        page.close()

    # ------------------------------------------------------------------ 跳转一致
    def test_seek_is_deterministic_and_reversible(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        marks = [0.0, 1.5, 4.2, 7.75, 10.5, 16.25, 22.9, 29.5, 32.99]
        forward = {t: _seek_html(page, t) for t in marks}
        # 乱序、重复、倒退再前进，同一时间戳必须逐字节相同
        for t in [29.5, 0.0, 16.25, 16.25, 4.2, 32.99, 1.5, 22.9, 7.75, 10.5]:
            self.assertEqual(_seek_html(page, t), forward[t], "跳转不一致 @%s" % t)
        # 两个独立挂载互不干扰
        _mount(page, stage="stage-b")
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        self.assertEqual(page.evaluate("t => { window.scene.seek(t); return document.getElementById('stage-b').innerHTML; }", 16.25),
                         forward[16.25])
        page.close()

    def test_openfilm_host_wiring(self):
        page = _load_scene_page(self._browser)
        _mount(page, LINES[:6], [2.0] * 6)
        page.evaluate(
            """() => {
                window.film = { width: 1920, height: 1080, duration: 12,
                                frame: t => window.scene.seek(t) };
            }"""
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
                self.assertEqual(page.evaluate("() => document.querySelectorAll('#stage text').length"), 0)
        # 越界时间戳被夹到片尾，不产生新镜头
        _mount(page)
        total = sum(DURATIONS)
        tail = _seek_html(page, 1e9)
        self.assertEqual(tail, _seek_html(page, total))
        self.assertEqual(page.evaluate("() => document.querySelector('#stage svg').getAttribute('data-shot-index')"),
                         str(len(LINES) - 1))
        page.close()

    # ------------------------------------------------------------------ 交接抽帧
    def test_sample_frame_is_written(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        page.evaluate("t => window.scene.seek(t)", 1.8)
        png = page.screenshot(type="png")
        image = Image.open(BytesIO(png)).convert("RGB")
        small = image.resize((960, 540), Image.LANCZOS)
        buf = BytesIO()
        small.save(buf, format="JPEG", quality=88)
        self.assertGreater(buf.tell(), 4096)
        with Image.open(buf) as reopened:
            self.assertEqual(reopened.size, (960, 540))
        page.close()

    def test_production_caption_follows_seek_as_text(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines = ["该有人核对", "我来核对", "<script>xx</script>", "鞋带又散了"]
        page.evaluate("""lines => {
            window.scene = mountDoorScene(document.getElementById('stage'),
                lines, [4, 4, 4, 4], true);
        }""", lines)
        for i in (3, 1, 2, 0, 3):
            _seek_html(page, i*4+1)
            self.assertEqual(page.locator('[data-layer="caption"]').text_content(), lines[i])
            self.assertEqual(page.locator('#stage script').count(), 0)

    def test_visual_insert_is_seekable_and_preserves_caption(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        ends=[]
        for cue in ['松手回桌','门把停顿']:
            page.evaluate("cue=>{window.scene=mountDoorScene(document.getElementById('stage'),['附件'],[5],true,cue)}",cue)
            mid=_seek_html(page,2.6)
            ends.append(_seek_html(page,4.9))
            self.assertNotEqual(mid,ends[-1])
            self.assertEqual(_seek_html(page,2.6),mid)
            self.assertEqual(page.locator('[data-layer="caption"]').text_content(),'附件')
        self.assertNotEqual(*ends)

    def test_hand_off_moves_with_conversation(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        page.evaluate("""() => {
          window.scene = mountDoorScene(document.getElementById('stage'),
              ['工作笔记', '第二天，挑件差不多的活儿。'], [2, 8.8], true);
        }""")
        self.assertNotIn('>交接<', _seek_html(page, 4))
        self.assertIn('>交接<', _seek_html(page, 10))
        self.assertNotIn('>交接<', _seek_html(page, 5))

    def test_reply_counts_and_handover(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines = ["省下的十分钟，怎么换来了两份新活儿？", "你随口一回，行。",
                 "同事回你一句，明天碰头再定。", "任务单上，负责人的名字就先空着。",
                 "你早点交给他，他就能早点出门。", "接了多少工作，猜不出他累不累。"]
        page.evaluate("""lines => {
          window.scene = mountDoorScene(document.getElementById('stage'), lines, lines.map(()=>4), true);
        }""", lines)
        self.assertEqual(_seek_html(page, 3.7).count('M-338 194'), 2)
        self.assertIn('phone_lit', _seek_html(page, 6))
        self.assertIn('task_handover', _seek_html(page, 10))
        self.assertIn('先留空', _seek_html(page, 15))
        self.assertIn('walk_out', _seek_html(page, 18))
        self.assertEqual(_seek_html(page, 23.9).count('>？<'), 2)

    def test_n38_and_legacy_key_story_beats(self):
        """Verify L01 envelope, L49 pending owner, L59 relief desk, L62 notebook, L70 blank door, L71 grand door light."""
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        # 1. L01 envelope + L49 pending owner + L59 relief vs L60 walkout + L70 blank slot + L71 door light (both new & old)
        for lines in (
            [
                "想象一下，今晚最后一封邮件，你提前写完了。",
                "你说，“表我可以做。谁负责，还得再定。”",
                "那就接呀。多做一件，说不定还更轻松。",
                "也有人想早点出门，吹吹傍晚的风。",
                "要是那一格还空着，你能说一句“明天再做”吗？",
                "那封邮件，早就发出去了。你呢，走出那扇门了吗？",
            ],
            [
                "假如今晚，你提前写完了最后一封邮件。",
                "你说，我可以做张表，负责人待确认。",
                "那就接。多做一件事，也可能让人更轻松。",
                "还有人愿意早点出门，赶上傍晚的风。",
                "如果这一格留空，你能不能说，明天再做？",
                "那封邮件，早就发出去了。你走出那扇门了吗？",
            ],
        ):
            page.evaluate("""lines => {
                window.scene = mountDoorScene(document.getElementById('stage'),
                    lines, lines.map(() => 4), true);
            }""", lines)
            # L01: correspondence envelope + clock (zero text inside art)
            l01_html = _seek_html(page, 1.8)
            self.assertIn("M-338 -200L-5 46L328 -200Z", l01_html)
            # L49: pledge card with 负责人 + 待确认
            _seek_html(page, 4 + 3.2)
            l49_art = page.locator('#stage [data-layer="props"]').text_content()
            self.assertIn("负责人", l49_art)
            self.assertIn("待确认", l49_art)
            # L59 (relief desk) must visibly differ from L60 (walk out)
            l59_html = _seek_html(page, 8 + 2.8)
            l60_html = _seek_html(page, 12 + 2.8)
            self.assertIn("M-20 2 L-5 17 L22 -14", l59_html)
            self.assertNotEqual(l59_html, l60_html)
            # L70: split blank-slot card ('负责人' + '留空') + evening door
            _seek_html(page, 16 + 3.0)
            l70_art = page.locator('#stage [data-layer="props"]').text_content()
            self.assertIn("负责人", l70_art)
            self.assertIn("留空", l70_art)
            # L71: grand doorway + L01 wax envelope echo, animates open across u=0.1 -> u=0.8
            l71_early = _seek_html(page, 20 + 0.4)
            l71_late = _seek_html(page, 20 + 3.4)
            self.assertIn("M-168 -98 L0 26 L168 -98 Z", l71_late)
            self.assertNotEqual(l71_early, l71_late)

        # 2. L62-L66 two-day notebook in BOTH n38edit wording and legacy wording
        for nb_lines in (
            [
                "要不，试着花两天，简单记记自己的工作？",
                "第一天，先写下今天打算做完哪几件事。",
                "下班前，把任务单上临时加的活儿圈出来。",
                "第二天，挑件差不多的活儿，先说好做到哪一步交接。",
                "出门时看一眼表，再问问自己，“今天累吗？”",
            ],
            [
                "试试看，给自己留两天极简的工作笔记。",
                "第一天，记下你原本打算做完哪几件事。",
                "下班前，圈出任务单上临时加进来的活。",
                "第二天，挑件差不多的活，提前约定交接到哪一步。",
                "出门的时候，看一眼表，也问问自己，今天累吗？",
            ],
        ):
            page.evaluate("""lines => {
                window.scene = mountDoorScene(document.getElementById('stage'),
                    lines, lines.map(() => 4), true);
            }""", nb_lines)
            _seek_html(page, 2.5)
            self.assertIn("第一天", page.locator('#stage [data-layer="props"]').text_content())
            self.assertNotIn("原计划", page.locator('#stage [data-layer="props"]').text_content())
            _seek_html(page, 8 + 2.8)
            self.assertIn("临时加进来", page.locator('#stage [data-layer="props"]').text_content())
            _seek_html(page, 16 + 3.0)
            self.assertIn("感受？", page.locator('#stage [data-layer="props"]').text_content())

        # 3. Editorial Ch11/Ch14/Ch15 revised lines (L49, L62, L67, L68)
        ed_lines = [
            "你说，“表我来做。可谁负责，得再确认一下。”",
            "其实，出门前就有这么一刻。",
            "那句“这事儿很快”刚说出口，先别急着接。",
            "停一下。看看任务单上，写的是谁的名字。",
            "如果这一格留空，你能不能说，明天再做？",
            "那封邮件，早就发出去了。你走出那扇门了吗？",
        ]
        page.evaluate("""lines => {
            window.scene = mountDoorScene(document.getElementById('stage'),
                lines, lines.map(() => 4), true);
        }""", ed_lines)
        _seek_html(page, 3.2)
        self.assertIn("待确认", page.locator('#stage [data-layer="props"]').text_content())
        # L67: thresholdPause (no giant extended arm sleeve)
        l67_html = _seek_html(page, 4 + 2.5)
        self.assertNotIn("M-153 -2350", l67_html)
        # L68: pauseBeforeAccept desk pause (distinct from empty doorway, has pause badge + grid sheet)
        l68_html = _seek_html(page, 8 + 2.8)
        self.assertIn("translate(900 226)", l68_html)
        self.assertNotEqual(l67_html, l68_html)

    def test_notebook_intro_sequential_handwriting_and_tail_hold(self):
        """Ch14 notebook intro writes Day 1 -> Day 2 sequentially, holds tail, never leaks future notes, reversible."""
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        # Sanitized 2-day notebook copy (4.8s intro + follow-up line)
        lines = [
            "试试花两天，记一份简单工作笔记。",
            "第一天，先记下几件日常事项。",
        ]
        page.evaluate("""lines => {
            window.scene = mountDoorScene(document.getElementById('stage'), lines, [4.8, 4.0], true);
        }""", lines)

        def props_state(t):
            _seek_html(page, t)
            props_html = page.evaluate("() => document.querySelector('#stage [data-layer=\"props\"]').innerHTML")
            txt = page.locator('#stage [data-layer="props"]').text_content() or ""
            return props_html, txt

        # 1. Early (t=0.1s, u=0.02): neither day written yet, zero future leak
        h0, t0 = props_state(0.1)
        self.assertEqual(t0.strip(), "")

        # 2. Day 1 writing (t=1.2s, u=0.25): Day 1 in progress, Day 2 not yet started
        h1, t1 = props_state(1.2)
        self.assertIn("第", t1)
        self.assertNotIn("二", t1)
        self.assertNotEqual(h0, h1)

        # 3. Day 1 finished / hopping spine (t=2.0s, u=0.42): 第一天 complete, 第二天 not yet started
        h2, t2 = props_state(2.0)
        self.assertIn("第一天", t2)
        self.assertNotIn("第二天", t2)
        self.assertNotEqual(h1, h2)

        # 4. Day 2 writing (t=3.0s, u=0.625): 第一天 complete and 第二天 writing
        h3, t3 = props_state(3.0)
        self.assertIn("第一天", t3)
        self.assertIn("二", t3)
        self.assertNotEqual(h2, h3)

        # 5. Tail reading hold (t=4.2s vs t=4.75s, u=0.875..0.99): both days present and byte-identical stillness
        h4, t4 = props_state(4.2)
        h5, t5 = props_state(4.75)
        self.assertIn("第一天", t4)
        self.assertIn("第二天", t4)
        self.assertEqual(h4, h5, "Tail reading hold should remain completely still")

        # 6. Zero leakage of future Day-1/Day-2 tasks at every probe
        for txt in (t0, t1, t2, t3, t4, t5):
            for forbidden in ("原计划", "临时加进来", "约好交到哪一步", "感受"):
                self.assertNotIn(forbidden, txt)

        # 7. Reversible scrubbing determinism (backwards & forwards)
        self.assertEqual(props_state(1.2)[0], h1)
        self.assertEqual(props_state(4.2)[0], h4)
        self.assertEqual(props_state(2.0)[0], h2)

    def test_notebook_l63_l64_single_pencil_continuity_and_circle_sync(self):
        """L63 staggers Day-1 plan with tail hold; L64 slips in extra task, circles with exact tip sync, rests clear of text."""
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines = [
            "试试花两天，记一份简单工作笔记。",
            "第一天，先写下今天打算做完哪几件事。",
            "下班前，把任务单上临时加的活儿圈出来。",
            "第二天，挑件差不多的活儿，先说好做到哪一步交接。",
        ]
        page.evaluate("""lines => {
            window.scene = mountDoorScene(document.getElementById('stage'), lines, [4.8, 4.0, 4.0, 4.0], true);
        }""", lines)

        def props_info(t):
            _seek_html(page, t)
            return page.evaluate("""() => {
                const props = document.querySelector('#stage [data-layer="props"]');
                const paths = [...props.querySelectorAll('path[stroke="#D1412B"]')];
                const lastPathD = paths.length ? paths[paths.length - 1].getAttribute('d') : '';
                const gs = [...props.querySelectorAll('g[transform*="translate("][transform*="rotate("]')];
                const penTransform = gs.length ? gs[gs.length - 1].getAttribute('transform') : '';
                return {
                    html: props.innerHTML,
                    text: props.textContent || '',
                    lastPathD,
                    penTransform,
                };
            }""")

        # L63 (t = 4.8..8.8): staggers 3 plan items, continuous pen path across u=0.16/0.34/0.52/0.70, tail hold identical
        s63_early = props_info(4.8 + 0.9)
        s63_mid = props_info(4.8 + 2.2)
        s63_h1 = props_info(4.8 + 3.45)
        s63_h2 = props_info(4.8 + 3.92)
        self.assertIn("原计划", s63_mid["text"])
        self.assertNotIn("临时加进来", s63_h1["text"])
        self.assertNotEqual(s63_early["html"], s63_mid["html"])
        self.assertNotEqual(s63_mid["html"], s63_h1["html"])
        self.assertEqual(s63_h1["html"], s63_h2["html"], "L63 tail reading hold must stay still")

        # Fine pen-tip continuity sweep across L63 (du=0.005): zero teleportation at u=0.16/0.34/0.52/0.70
        prev_xy = None
        for step in range(201):
            u = step / 200.0
            pt_info = props_info(4.8 + 4.0 * u)
            m = re.search(r"translate\((-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\)", pt_info["penTransform"])
            self.assertIsNotNone(m)
            xy = (float(m.group(1)), float(m.group(2)))
            if prev_xy is not None:
                dist = ((xy[0] - prev_xy[0]) ** 2 + (xy[1] - prev_xy[1]) ** 2) ** 0.5
                self.assertLess(dist, 58.0, f"L63 pen tip jumped {dist:.1f}px at u={u:.3f}")
            prev_xy = xy

        # L64 (t = 8.8..12.8): Beat 1 slip-in (no red circle yet) -> Beat 2 circle endpoint === pencil tip -> Beat 3 tail hold
        s64_ins = props_info(8.8 + 0.8)
        self.assertIn("临时加进来", s64_ins["text"])
        self.assertEqual(s64_ins["lastPathD"], "", "Red circle should not appear before slip-in completes")

        for u_probe in (0.48, 0.58, 0.68):
            info = props_info(8.8 + 4.0 * u_probe)
            pts = re.findall(r"[ML](-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)", info["lastPathD"])
            self.assertGreater(len(pts), 4)
            end_x, end_y = float(pts[-1][0]), float(pts[-1][1])
            m = re.search(r"translate\((-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\)", info["penTransform"])
            self.assertIsNotNone(m)
            pen_x, pen_y = float(m.group(1)), float(m.group(2))
            self.assertAlmostEqual(end_x, pen_x, places=1, msg="Pencil tip must match red circle leading end exactly")
            self.assertAlmostEqual(end_y, pen_y, places=1, msg="Pencil tip must match red circle leading end exactly")

        s64_h1 = props_info(8.8 + 3.55)
        s64_h2 = props_info(8.8 + 3.95)
        self.assertEqual(s64_h1["html"], s64_h2["html"], "L64 tail reading hold must stay still")
        # The note remains pinned while the viewer moves to the next day.
        def left_page(t):
            _seek_html(page,t)
            return page.locator('#stage [data-layer="props"] text').filter(
                has_text="临时加进来").evaluate("node => [node.parentNode.outerHTML, node.parentNode.nextElementSibling.outerHTML]")
        self.assertEqual(left_page(12.72),left_page(13.6))
        # Reversible scrubbing check
        self.assertEqual(props_info(4.8 + 2.2)["html"], s63_mid["html"])
        self.assertEqual(props_info(8.8 + 3.55)["html"], s64_h1["html"])


if __name__ == "__main__":
    unittest.main()
