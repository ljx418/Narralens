"""stopwatch-scene.js 离线自测（CPU 无头 Chromium 1920x1080）。

校验 window.mountStopwatchScene(root, lines, durations, captions = true) -> { seek(seconds) } 合同、
文案语义路由（29 个叙事有别的镜头，绝不按固定序号硬编码）、相邻两镜绝不重复、
撞车换近看时主信息词照旧落在画面上、末句未命中时回到开场两只秒表的首尾呼应、
每帧标明演绎或资料或评论、画面上的词只取文案里真实出现的词、同一帧不重复落词也不叠字、
画面里没有阿拉伯数字、全部画面不越界、captions 开关下全幅字幕带的行为、
乱序与冷启动跳转一致，以及 OpenFilm window.film.frame(t) 接入兼容性。

只读：不改工作树里任何文件，抽帧一律走 BytesIO 或 TemporaryDirectory。
零私人素材、零模型、零联网、不抢 GPU、不批量渲染、不读也不写任何固定 /tmp 路径。
运行：python3 -B skills/narralens/auto-edit/test_stopwatch_scene.py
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
SCENE_JS = (BASE / "stopwatch-scene.js").read_text("utf-8")

# 25 个有路由的镜头各取一句代表文案；顺序故意打乱，证明路由不靠序号。
# 性质一列是这句单独成片时的口径：句面自述设想标演绎，引述年报标资料，其余标评论。
SHOT_SPEC = [
    ("echo_close", "回到两只秒表。", "closeup_dial", "评论"),
    ("no_ranking", "材料不足以按严重程度排名。", "closeup_crown", "评论"),
    ("review_slows_saves", "复核变慢也可能减少返工。", "closeup_gear", "评论"),
    ("three_stages", "测从资料齐备到拍板，再到客户获知。", "closeup_crown", "评论"),
    ("compare_axes", "比较同类业务、条款风险与时期。", "closeup_dial", "评论"),
    ("headcount_not_measure", "约二十一万人，人员规模不能衡量等候。", "closeup_crown", "资料"),
    ("headcount_left", "华为约二十一万三千人。", "closeup_crown", "资料"),
    ("headcount_right", "爱立信约八万九千人。", "closeup_dial", "资料"),
    ("authorize_supervise", "向前方授权同时加强监管。", "closeup_gear", "资料"),
    ("rep_office_close", "合同在代表处审结。", "closeup_gear", "资料"),
    ("chain_shorten", "要缩短决策链。", "closeup_gear", "资料"),
    ("report_page", "我在年报里看到一句话。", "closeup_crown", "资料"),
    ("same_risk_compare", "同风险比较。", "closeup_dial", "评论"),
    ("review_gate", "复核避免返工。", "closeup_gear", "评论"),
    ("rework_loop", "返工一遍。", "closeup_gear", "评论"),
    ("chaser_noise", "催单噪音不断。", "closeup_envelope", "评论"),
    ("outbox_stuck", "发件箱卡住了。", "closeup_gear", "评论"),
    ("contract_same_day", "两份合同同一天送来。", "closeup_envelope", "评论"),
    ("terms_changed", "这一份改了赔偿条款。", "closeup_envelope", "评论"),
    ("signed_sheet", "咱们先翻左边这份，字也签了。", "closeup_envelope", "评论"),
    ("done_claim", "负责签字的人说，我这儿办完了。", "closeup_gear", "评论"),
    ("notice_wait", "等通知。", "closeup_envelope", "评论"),
    ("decision_wait", "等决定。", "closeup_dial", "评论"),
    ("two_watches", "用一张合同和两只秒表讲等待和风险。", "closeup_dial", "评论"),
    ("blueprint_open", "只用公开材料。", "closeup_dial", "资料"),
]
CLOSEUP_KIND = {"closeup_dial": "演绎", "closeup_crown": "演绎",
                "closeup_gear": "演绎", "closeup_envelope": "演绎"}
ALL_MOTIFS = sorted({row[0] for row in SHOT_SPEC} | set(CLOSEUP_KIND))
LINES = [row[1] for row in SHOT_SPEC]
EXPECTED_ROUTE = [row[0] for row in SHOT_SPEC]
DURATIONS = [3.0] * len(LINES)

# 画面上可能出现过的全部标注词；出现白名单以外的词即视为错字或伪造。
KNOWN_LABELS = {
    "两只秒表", "秒表", "合同", "等待", "风险", "通知", "客户", "收到", "寄出",
    "公开材料", "设想", "回到", "同一天", "同日", "送来", "续约", "一份", "到期",
    "赔偿条款", "条款", "普通", "字也签了", "签了", "签字", "左边", "这份",
    "等决定", "决定", "拍板", "时间", "多出来", "等通知", "提醒", "经办人",
    "发件箱", "卡住", "发不出去", "办完", "办完了", "负责", "下回",
    "催单", "催办", "催", "噪音", "复核", "看一眼", "返工", "返了工", "重来", "通过",
    "同风险", "比较", "同类", "代表处", "审结", "决策链", "审核人", "缩短", "砍掉", "快多少",
    "授权", "监管", "年报", "后面", "半句", "一句话", "翻到", "挺有意思",
    "员工", "人员规模", "规模", "工牌", "人数", "衡量", "等候", "华为", "年底", "人", "爱立信",
    "同类业务", "时期", "条款风险", "第一只", "三个阶段", "阶段",
    "资料齐备", "齐备", "资料齐", "获知", "变慢", "减少",
    "排名", "排不出", "严重", "排队", "严重程度", "材料",
}

# 公开评论片 42 句初排，每章句数依次为 3,4,4,4,4,4,4,4,4,4,3。
CHAPTERS = [3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3]
PUBLIC_LINES = [
    "一份合同，为什么得用两只秒表",
    "合同签完了，客户还在等",
    "多出来的时间，算谁的",
    "想象一下，你桌上摊着两份合同",
    "左手这份到期了，照旧续约",
    "右手那份，有人动了赔偿条款",
    "你会先翻哪一份",
    "咱们先翻左边这份，字也签了",
    "可邮件还躺在发件箱里",
    "负责签字的人说，我这儿办完了",
    "客户问，我怎么还没收到",
    "再翻右边这份，先别忙着催",
    "赔偿条款改了一处，要重新核对",
    "今天省了复核，明天可能得返工",
    "刚才是个设想，咱们回到华为",
    "华为的大公司病，格外严重吗",
    "我在二零二五年报里看到一句话",
    "合同在代表处审结",
    "华为说，要缩短决策链",
    "翻到后面，还有半句挺有意思",
    "向前方授权，同时加强监管",
    "我理解，谁来拍板是一回事",
    "什么情况下要多看一眼，是另一回事",
    "数数工牌，能看出谁等得久吗",
    "那年年底，华为约二十一万三千人",
    "爱立信约八万九千人",
    "业务都不一样，别急着拿人数排队",
    "真想比，我会挑同一时期的同类业务",
    "把普通续约单独摆一排",
    "改过赔偿条款的，另摆一排",
    "两只秒表，这时候才派上用场",
    "资料齐了，按下第一只",
    "拍板那一刻，停表，换第二只",
    "客户收到通知，这只才停",
    "再回头看看，哪份合同返了工",
    "要是时间都耗在发件箱里",
    "砍掉一个审核人，又能快多少呢",
    "不如试试，签完就提醒经办人",
    "别给每个人再塞一封催办邮件",
    "光凭这几页年报，我排不出谁更严重",
    "可我知道，下回谁跟我说办完了",
    "我会多问一句，客户收到了吗",
]
# 性质按句面口径与设想段状态判定：开场设问与叙述者判断标评论，设想段标演绎，
# 引述年报内容或年报口径人数的句子标资料。
PUBLIC_NATURES = (
    ["评论"] * 3 + ["演绎"] * 12 + ["评论"] + ["资料"] * 3 + ["评论"] + ["资料"]
    + ["评论"] * 3 + ["资料"] * 2 + ["评论"] * 9 + ["演绎"] + ["评论"] * 6
)

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #081A33; }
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
BAND_COLOR = (0x08, 0x1A, 0x33)


def _launch_cpu_browser(pw):
    return pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=SCENE_JS)
    return page


def _mount(page, lines=None, durations=None, captions=True, stage="stage"):
    lines = LINES if lines is None else lines
    durations = DURATIONS if durations is None else durations
    page.evaluate(
        """([stage, lines, durations, captions]) => {
            window.scene = mountStopwatchScene(document.getElementById(stage), lines, durations, captions);
        }""",
        [stage, lines, durations, captions],
    )


def _seek_html(page, t, stage="stage"):
    return page.evaluate(
        """([stage, t]) => { window.scene.seek(t); return document.getElementById(stage).innerHTML; }""",
        [stage, t],
    )


def _art_texts(page):
    return page.evaluate(
        "() => [...document.querySelectorAll('#stage [data-layer=art] text')].map(n => n.textContent)"
    )


def _art_labels(page):
    return [t for t in _art_texts(page) if t not in ("演绎", "资料", "评论")]


def _shot_info(page):
    return page.evaluate(
        """() => ({
            motif: document.querySelector('#stage svg').getAttribute('data-shot-motif'),
            origin: document.querySelector('#stage svg').getAttribute('data-shot-origin'),
            kind: document.querySelector('#stage svg').getAttribute('data-shot-kind'),
            art: document.querySelector('#stage [data-layer=art]').innerHTML,
        })"""
    )


def _art_shape(page):
    """画面层的构图骨架：去掉全部文本节点，只留图形，用于比较镜头是否同一套构图。"""
    return page.evaluate(
        """() => document.querySelector('#stage [data-layer=art]').innerHTML
                 .replace(new RegExp('<text[^>]*>[^<]*</text>', 'g'), '')"""
    )


def _text_boxes(page):
    return page.evaluate(
        """() => [...document.querySelectorAll('#stage [data-layer=art] text')].map(n => {
            const q = n.getBoundingClientRect();
            return {t: n.textContent, l: q.left, r: q.right, top: q.top, b: q.bottom};
        })"""
    )


def _art_bounds(page):
    return page.evaluate(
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


class StopwatchSceneTests(unittest.TestCase):
    def test_commute_has_two_distinct_endpoints_and_rewinds(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        _mount(page, ['拿起秒表。','要等到上公交车吗？','只计到交稿。','交稿以后的路呢？',
                      '把时间重过一遍。','隔壁桌。'], [4]*6)
        for i,beat in enumerate(('dial','choice','stop','walk','rewind','desk')):
            self.assertIn('data-journey="'+beat+'"',_seek_html(page,i*4+2))
        before = _seek_html(page,13)
        self.assertNotEqual(before,_seek_html(page,15))
        self.assertEqual(before,_seek_html(page,13))
        self.assertIn('交稿',_art_texts(page))
        self.assertIn('上车',_art_texts(page))

    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls._browser = _launch_cpu_browser(cls._pw)

    @classmethod
    def tearDownClass(cls):
        cls._browser.close()
        cls._pw.stop()

    # ------------------------------------------------------------------ 静态卫生
    def test_readable_comparison_and_reversible_transition(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        _mount(page, ['这只是我举的例子。实验里掐的是另一只表。','能用聊天工具的那组，完成任务平均少花了四成时间。'], [6,6])
        early = _seek_html(page,1)
        self.assertNotIn('少花四成',_art_texts(page))
        _seek_html(page,6.5)
        self.assertNotIn('少花四成',_art_texts(page))
        _seek_html(page,10)
        self.assertNotIn('少花四成',_art_texts(page))
        self.assertEqual(page.locator('[data-layer=caption] tspan').all_text_contents(),
                         ['能用聊天工具的那组，','完成任务平均少花了四成时间。'])
        _seek_html(page,11)
        self.assertIn('少花四成',_art_texts(page))
        self.assertEqual(page.locator('[data-layer=props] rect[y="580"][width="98"]').count(),16)
        for box in page.locator('[data-layer=props] text').all():
            self.assertGreaterEqual(float(box.get_attribute('font-size')),60)
            self.assertLessEqual(box.evaluate('n=>n.getBBox().x+n.getBBox().width'),1870)
        self.assertEqual(early,_seek_html(page,1))

    def test_experiment_and_illustration_return_to_distinct_scenes(self):
        page = _load_scene_page(self._browser)
        self.addCleanup(page.close)
        lines=['四百五十三位专业人士参加了一场写作实验。','交稿，停表。可你还坐在工位上呢。','要是交完就能走，这十二分钟，真能换来一趟直达车。']
        _mount(page,lines,[6,5,7])
        for t,word,kind in [(16,'直达车','演绎'),(4,'写作实验','资料'),(10,'还在工位','评论')]:
            _seek_html(page,t)
            self.assertIn(word,_art_texts(page))
            self.assertEqual(page.locator('#stage svg').get_attribute('data-shot-kind'),kind)
            bounds=page.locator('[data-layer=caption] text').evaluate('e=>e.getBoundingClientRect().toJSON()')
            self.assertGreaterEqual(bounds['top'],860)
            self.assertLessEqual(bounds['bottom'],1080)

    def test_static_hygiene_and_no_external_links(self):
        res = subprocess.run(["node", "--check", str(BASE / "stopwatch-scene.js")],
                             capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        src = SCENE_JS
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
        self.assertTrue(page.evaluate("() => typeof mountStopwatchScene.planMotifs === 'function'"))
        self.assertTrue(page.evaluate("() => typeof mountStopwatchScene.planShots === 'function'"))
        self.assertEqual(
            page.evaluate("() => document.querySelector('#stage svg').getAttribute('data-stopwatch-scene')"),
            "v1")
        got = page.evaluate("lines => lines.map(t => mountStopwatchScene.classifyLine(t))", LINES)
        self.assertEqual(got, EXPECTED_ROUTE)
        shuffled = list(reversed(LINES))
        again = page.evaluate("lines => lines.map(t => mountStopwatchScene.classifyLine(t))", shuffled)
        self.assertEqual(again, list(reversed(EXPECTED_ROUTE)))
        for text in ["", "这封请示还没写完。", "嗯。", "今天的风很轻。"]:
            self.assertEqual(page.evaluate("t => mountStopwatchScene.classifyLine(t)", text), "two_watches")
        for bad in [None, 42, {}, []]:
            self.assertEqual(page.evaluate("t => mountStopwatchScene.classifyLine(t)", bad), "two_watches")
        page.close()

    def test_twentynine_distinct_shots(self):
        page = _load_scene_page(self._browser)
        seen = {}
        for motif, line, closeup, kind in SHOT_SPEC:
            # 同一句连放两遍：第二遍必须让位给近看，四个近看镜头因此全部可达。
            _mount(page, [line, line], [3.0, 3.0])
            page.evaluate("t => window.scene.seek(t)", 1.5)
            first = _shot_info(page)
            first_shape = _art_shape(page)
            self.assertEqual(first["motif"], motif, "路由错位：" + line)
            self.assertEqual(first["kind"], kind, "性质标错：" + motif)
            page.evaluate("t => window.scene.seek(t)", 4.5)
            second = _shot_info(page)
            second_shape = _art_shape(page)
            self.assertEqual(second["motif"], closeup, "撞车后应换成近看：" + motif)
            self.assertEqual(second["origin"], motif, "近看必须记下它替谁说话：" + motif)
            self.assertEqual(second["kind"], kind, "近看沿用所替镜头的性质：" + motif)
            for info, shape in ((first, first_shape), (second, second_shape)):
                # 同一个近看会被多个镜头共用，构图骨架必须一致，只允许标注词不同
                self.assertEqual(seen.setdefault(info["motif"], shape), shape,
                                 "同一镜头两次渲染不一致：" + info["motif"])
        self.assertEqual(sorted(seen), ALL_MOTIFS, "必须是 29 个镜头")
        self.assertEqual(len(seen), 29)
        self.assertEqual(len(set(seen.values())), 29, "镜头之间不得共用同一套构图")
        page.close()

    def test_label_word_lists_carry_no_digits_and_stay_in_the_whitelist(self):
        page = _load_scene_page(self._browser)
        words = page.evaluate("() => mountStopwatchScene.labelWords")
        self.assertEqual(sorted(words), sorted({row[0] for row in SHOT_SPEC}))
        for motif, spec in words.items():
            self.assertTrue(spec, "镜头必须有词表：" + motif)
            for slot in spec:
                self.assertTrue(slot, "词表槽位不得为空：" + motif)
                for word in slot:
                    self.assertFalse(re.search(r"[0-9]", word), "标注词不得含数字：%s" % word)
                    self.assertFalse(re.search(r"[x×*]", word), "标注词不得是符号：%s" % word)
                    self.assertIn(word, KNOWN_LABELS, "白名单以外的标注词：%s" % word)
        page.close()

    def test_closeup_keeps_the_main_word_on_screen(self):
        page = _load_scene_page(self._browser)
        for motif, line, closeup, _kind in SHOT_SPEC:
            _mount(page, [line, line], [3.0, 3.0])
            page.evaluate("t => window.scene.seek(t)", 1.5)
            main = _art_labels(page)
            page.evaluate("t => window.scene.seek(t)", 4.5)
            detail = _art_labels(page)
            self.assertTrue(main, "代表句必须落标注：" + line)
            for word in main:
                self.assertIn(word, detail, "近看不得盖掉主信息词 %s：%s" % (word, line))
        page.close()

    # ------------------------------------------------------------------ 计划与呼应
    def test_plan_never_repeats_a_shot(self):
        page = _load_scene_page(self._browser)
        plan = page.evaluate("lines => mountStopwatchScene.planMotifs(lines)", LINES)
        self.assertEqual(len(plan), len(LINES))
        for i in range(1, len(plan)):
            self.assertNotEqual(plan[i], plan[i - 1], "相邻两镜不得重复 @镜 %d" % i)
        page.close()

    def test_unmatched_last_line_echoes_the_opening(self):
        page = _load_scene_page(self._browser)
        shots = page.evaluate(
            "l => mountStopwatchScene.planShots(l)", ["等决定。", "今天的风很轻。"])
        self.assertEqual(shots[0]["motif"], "decision_wait")
        self.assertEqual(shots[1]["motif"], "echo_close")
        _mount(page, ["等决定。", "今天的风很轻。"], [3.0, 3.0])
        page.evaluate("t => window.scene.seek(t)", 4.5)
        info = _shot_info(page)
        self.assertEqual(info["motif"], "echo_close")
        self.assertEqual(info["kind"], "评论")
        page.close()

    def test_unmatched_line_falls_back_by_context(self):
        page = _load_scene_page(self._browser)
        shots = page.evaluate(
            "l => mountStopwatchScene.planShots(l)",
            ["等决定。", "今天的风很轻。", "等通知。"])
        self.assertEqual(shots[1]["motif"], "closeup_envelope")
        self.assertEqual(shots[1]["origin"], "notice_wait")
        tails = ["等决定。", "发件箱卡住了。", "催单噪音不断。"]
        picks = {page.evaluate("l => mountStopwatchScene.planShots(l)", ["今天的风很轻。", tail])[0]["motif"]
                 for tail in tails}
        self.assertEqual(len(picks), 3, "回退不得固定成同一个近看：" + str(picks))
        page.close()

    def test_unmatched_line_takes_its_nature_from_its_own_words(self):
        page = _load_scene_page(self._browser)
        # 句面自述设想：标演绎
        _mount(page, ["等决定。", "想象一下，风很轻。", "等通知。"], [3.0, 3.0, 3.0])
        page.evaluate("t => window.scene.seek(t)", 4.5)
        self.assertEqual(_shot_info(page)["kind"], "演绎")
        # 句面引述年报：标资料
        _mount(page, ["等决定。", "年报里没有这一段。", "等通知。"], [3.0, 3.0, 3.0])
        page.evaluate("t => window.scene.seek(t)", 4.5)
        self.assertEqual(_shot_info(page)["kind"], "资料")
        # 设想段里没有口径词的句子：跟着段落标演绎
        _mount(page, ["想象一下。", "今天的风很轻。", "等通知。"], [3.0, 3.0, 3.0])
        page.evaluate("t => window.scene.seek(t)", 4.5)
        self.assertEqual(_shot_info(page)["kind"], "演绎")
        # 设想段之外没有口径词的句子：叙述者自己的话，标评论
        _mount(page, ["等决定。", "今天的风很轻。", "等通知。"], [3.0, 3.0, 3.0])
        page.evaluate("t => window.scene.seek(t)", 4.5)
        self.assertEqual(_shot_info(page)["kind"], "评论")
        page.close()

    # ------------------------------------------------------------------ 公开初排整片
    def test_public_draft_plays_as_one_coherent_film(self):
        page = _load_scene_page(self._browser)
        self.assertEqual(len(PUBLIC_LINES), 42)
        self.assertEqual(sum(CHAPTERS), 42)
        plan = page.evaluate("l => mountStopwatchScene.planShots(l)", PUBLIC_LINES)
        motifs = [p["motif"] for p in plan]
        missed = [PUBLIC_LINES[i] for i, p in enumerate(plan) if not p["matched"]]
        self.assertEqual(missed, [], "公开初排每一句都必须命中路由")
        for i in range(1, len(motifs)):
            self.assertNotEqual(motifs[i], motifs[i - 1], "相邻两镜不得重复 @%d" % i)
            self.assertFalse(motifs[i].startswith("closeup") and motifs[i - 1].startswith("closeup"),
                             "不得连续两镜近看 @%d" % i)
        self.assertGreaterEqual(len(set(motifs)), 23, "42 句至少要有 23 个不同镜头")
        self.assertEqual(motifs[0], "two_watches")
        self.assertEqual(motifs[-1], "echo_close", "末句必须回到开场的两只秒表")
        natures = page.evaluate("l => mountStopwatchScene.planNatures(l)", PUBLIC_LINES)
        self.assertEqual(natures, PUBLIC_NATURES)
        self.assertEqual(set(natures), {"演绎", "资料", "评论"})
        _mount(page, PUBLIC_LINES, [3.0] * len(PUBLIC_LINES))
        for i, line in enumerate(PUBLIC_LINES):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            labels = _art_labels(page)
            self.assertTrue(labels, "每一句都必须落标注：%s" % line)
            for word in labels:
                self.assertIn(word, line, "标注必须真实出现在文案里：%s @%s" % (word, line))
            boxes = _text_boxes(page)
            texts = [b["t"] for b in boxes]
            self.assertEqual(len(set(texts)), len(texts), "同一帧不得重复落同一个词 @%d" % i)
            for a in range(len(boxes)):
                for b in range(a + 1, len(boxes)):
                    p, q = boxes[a], boxes[b]
                    self.assertFalse(p["l"] < q["r"] and q["l"] < p["r"]
                                     and p["top"] < q["b"] and q["top"] < p["b"],
                                     "文字不得叠在一起 @%d：%s 与 %s" % (i, p["t"], q["t"]))
            art_text = "".join(_art_texts(page))
            self.assertFalse(re.search(r"[0-9]", art_text), "画面不得出现阿拉伯数字 @%d" % i)
            self.assertEqual(_shot_info(page)["kind"], PUBLIC_NATURES[i])
        page.close()

    # ------------------------------------------------------------------ 文字纪律
    def test_contract_chapters_are_independent(self):
        page = _load_scene_page(self._browser)
        groups = [
            (["咱们先翻左边这份，字也签了","可邮件还躺在发件箱里"],"演绎"),
            (["那年年底，华为约二十一万三千人","爱立信约八万九千人"],"资料"),
            (["资料齐了，按下第一只","拍板那一刻，停表，换第二只","客户收到通知，这只才停"],"评论")
        ]
        for lines,kind in groups:
            _mount(page,lines,[4.0]*len(lines))
            for i,line in enumerate(lines):
                page.evaluate("t => window.scene.seek(t)",i*4+2.0)
                self.assertEqual(_shot_info(page)['kind'],kind)
                if kind=="资料":
                    self.assertIn(line[line.index('约'):],_art_labels(page))
                if kind=="评论":
                    self.assertEqual(page.locator('[data-layer=props] circle[r="255.36"]').count(),2)
        page.close()

    def test_labels_only_use_words_that_appear_in_the_line(self):
        page = _load_scene_page(self._browser)
        for line in LINES:
            _mount(page, [line], [3.0])
            for frac in (0.0, 0.5, 1.0):
                page.evaluate("t => window.scene.seek(t)", frac * 2.999)
                labels = _art_labels(page)
                for word in labels:
                    if re.fullmatch(r"约[零一二三四五六七八九十百千万]+人",word):
                        self.assertIn(word,line)
                        continue
                    self.assertIn(word, KNOWN_LABELS, "白名单以外的标注：" + word)
                    self.assertIn(word, line, "标注必须真实出现在文案里：%s @%s" % (word, line))
        page.close()

    def test_no_duplicated_or_overlapping_text(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            for frac in (0.0, 0.5, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                boxes = _text_boxes(page)
                texts = [b["t"] for b in boxes]
                self.assertEqual(len(set(texts)), len(texts), "同一帧不得重复落同一个词 @%s" % t)
                for a in range(len(boxes)):
                    for b in range(a + 1, len(boxes)):
                        p, q = boxes[a], boxes[b]
                        overlap = (p["l"] < q["r"] and q["l"] < p["r"]
                                   and p["top"] < q["b"] and q["top"] < p["b"])
                        self.assertFalse(overlap, "文字不得叠在一起 @%s：%s 与 %s" % (t, p["t"], q["t"]))
        page.close()

    def test_mark_states_reconstruction_source_or_commentary(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, (motif, _line, _closeup, kind) in enumerate(SHOT_SPEC):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            info = page.evaluate(
                """() => {
                    const n = document.querySelector('#stage [data-layer=mark] text');
                    const q = n.getBoundingClientRect();
                    return {text: n.textContent, size: Number(n.getAttribute('font-size')),
                            kind: document.querySelector('#stage svg').getAttribute('data-shot-kind'),
                            l: q.left, r: q.right, top: q.top, b: q.bottom};
                }"""
            )
            self.assertIn(info["text"], ("演绎", "资料", "评论"))
            self.assertEqual(info["text"], kind)
            self.assertEqual(info["kind"], kind)
            self.assertGreaterEqual(info["size"], 34, "性质标注要够大 @镜 %d" % i)
            self.assertGreaterEqual(info["l"], 0)
            self.assertLessEqual(info["r"], 1920.5)
            self.assertGreaterEqual(info["top"], 0)
            self.assertLessEqual(info["b"], ART_BOTTOM)
        page.close()

    def test_no_fabricated_text_or_digits(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.2)
            art_text = "".join(_art_texts(page))
            self.assertFalse(re.search(r"[0-9]", art_text), "画面不得出现阿拉伯数字：" + art_text)
            self.assertFalse(re.search(r"[x×*]", art_text), "不得落成符号文字：" + art_text)
            stats = page.evaluate(
                """() => ({
                    image: document.querySelectorAll('#stage image').length,
                    foreign: document.querySelectorAll('#stage foreignObject').length,
                    script: document.querySelectorAll('#stage script').length,
                })"""
            )
            self.assertEqual(stats["image"], 0)
            self.assertEqual(stats["foreign"], 0)
            self.assertEqual(stats["script"], 0)
        page.close()

    # ------------------------------------------------------------------ 字幕开关
    def test_captions_can_be_switched_off(self):
        page = _load_scene_page(self._browser)
        _mount(page, captions=False)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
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

    def test_full_width_caption_band_per_shot(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, line in enumerate(LINES):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            texts = page.evaluate(
                "() => [...document.querySelectorAll('#stage text')].map(n => n.textContent)"
            )
            self.assertEqual(texts[-1], line, "最后一层文本必须是字幕 @镜 %d" % i)
            self.assertEqual(texts[-2], SHOT_SPEC[i][3], "性质标注必须在字幕之前 @镜 %d" % i)
            self.assertEqual(page.evaluate(
                "() => Number(document.querySelector('#stage [data-layer=caption] text')"
                ".getAttribute('font-size'))"), 74, "短句字幕不得被压缩 @镜 %d" % i)
            box = page.evaluate(
                """() => {
                    const band = document.querySelector('#stage [data-layer=caption] rect');
                    const cap = document.querySelector('#stage [data-layer=caption] text');
                    const q = cap.getBoundingClientRect();
                    const r = band.getBoundingClientRect();
                    return {l: q.left, r: q.right, t: q.top, b: q.bottom, bl: r.left, br: r.right};
                }"""
            )
            self.assertEqual((box["bl"], box["br"]), (0, 1920), "字幕带必须全幅 @镜 %d" % i)
            self.assertGreaterEqual(box["t"], BAND_TOP, "字幕必须落在字幕带内 @镜 %d" % i)
            self.assertLessEqual(box["b"], 1080.5, "字幕不得出画 @镜 %d" % i)
            self.assertGreaterEqual(box["l"], 0)
            self.assertLessEqual(box["r"], 1920.5)
        page.close()

    # ------------------------------------------------------------------ 越界与跳转
    def test_nothing_leaves_the_frame(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            for frac in (0.0, 0.25, 0.5, 0.75, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                box = _art_bounds(page)
                self.assertGreaterEqual(box["l"], -0.5, "左越界 @%s" % t)
                self.assertGreaterEqual(box["t"], -0.5, "上越界 @%s" % t)
                self.assertLessEqual(box["r"], 1920.5, "右越界 @%s" % t)
                self.assertLessEqual(box["b"], ART_BOTTOM + 0.5, "侵入字幕带 @%s" % t)
        page.close()

    def test_every_shot_keeps_moving(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 0.2)
            early = _seek_html(page, i * 3.0 + 0.2)
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            mid = _seek_html(page, i * 3.0 + 1.5)
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 2.8)
            late = _seek_html(page, i * 3.0 + 2.8)
            self.assertNotEqual(early, mid, "画面不得静止 @镜 %d" % i)
            self.assertNotEqual(mid, late, "画面不得静止 @镜 %d" % i)
        page.close()

    def test_seek_is_deterministic_and_reversible(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        total = sum(DURATIONS)
        marks = [0.0, 1.5, 4.2, 7.75, 10.5, 13.25, 16.9, 19.5, 23.99, 25.4, 31.2, 34.9, 38.5,
                 41.99, total]
        forward = {t: _seek_html(page, t) for t in marks}
        for t in [total, 41.99, 0.0, 13.25, 13.25, 4.2, 19.5, 1.5, 25.4, 38.5, 16.9, 7.75,
                  10.5, 31.2, 34.9, 23.99]:
            self.assertEqual(_seek_html(page, t), forward[t], "跳转不一致 @%s" % t)
        _mount(page, stage="stage-b")
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        self.assertEqual(_seek_html(page, 13.25, stage="stage-b"), forward[13.25])
        page.close()

    def test_every_shot_is_independently_seekable(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        sequential = [_seek_html(page, i * 3.0 + 1.5) for i in range(len(LINES))]
        for i in reversed(range(len(LINES))):
            self.assertEqual(_seek_html(page, i * 3.0 + 1.5), sequential[i],
                             "乱序跳转必须与顺序播放一致 @镜 %d" % i)
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        for i in (0, 3, 7, 11, 15, 18):
            _mount(page, stage="stage-b")
            self.assertEqual(_seek_html(page, i * 3.0 + 1.5, stage="stage-b"), sequential[i],
                             "任何一镜都必须能独立 seek @镜 %d" % i)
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
        thumbs = []
        for _motif, line, _closeup, _kind in SHOT_SPEC:
            _mount(page, [line, line], [3.0, 3.0])
            for t in (1.5, 4.5):
                page.evaluate("t => window.scene.seek(t)", t)
                image = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
                thumbs.append(image.resize((480, 270), Image.LANCZOS))
        self.assertEqual(len(thumbs), 50)
        sheet = Image.new("RGB", (1920, 1080), BAND_COLOR)
        for i, thumb in enumerate(thumbs[:16]):
            sheet.paste(thumb, ((i % 4) * 480, (i // 4) * 270))
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "stopwatch-storyboard.jpg"
            sheet.save(out, format="JPEG", quality=88)
            self.assertTrue(out.is_file())
            self.assertGreater(out.stat().st_size, 8192)
            with Image.open(out) as reopened:
                self.assertEqual(reopened.size, (1920, 1080))
        page.close()


if __name__ == "__main__":
    unittest.main()
