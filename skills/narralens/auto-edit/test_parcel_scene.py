"""parcel-scene.js 离线自测（CPU 无头 Chromium 1920x1080）。

校验 window.mountParcelScene(root, lines, durations, captions = true, chapterStart) -> { seek(seconds) } 合同、
40 句公开口播的语义路由（26 个叙事有别的镜头，绝不按固定序号硬编码）、相邻两镜绝不重复、
空白纸与邮戳绝不连续替补、首镜一定看得到牛皮纸包裹、第三章三张复写单三次错误、
第五章两张等大工牌按口播渐显公司名与约数、第八章三指标空栏问号不画刻度、
每帧标明演绎或资料或评论、画面上的词只取本章口播里真实出现的词、同一帧不重复落词也不叠字、
画面里没有阿拉伯数字、全部画面不越界、captions 开关下全幅字幕带的行为、
乱序与冷启动跳转一致，以及 OpenFilm window.film.frame(t) 接入兼容性。

只读：不改工作树里任何文件，抽帧一律走 BytesIO 或 TemporaryDirectory。
零私人素材、零模型、零联网、不抢 GPU、不批量渲染、不读也不写任何固定 /tmp 路径。
运行：python3 -B skills/narralens/auto-edit/test_parcel_scene.py
"""
import json
import re
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
SCENE_JS = (BASE / "parcel-scene.js").read_text("utf-8")

# 40 句公开口播，按十章分好（每章四句）。这是回归用的真文，不是示意文案。
SCRIPT = [
    ["假如你正等一个包裹，门铃没响", "电话响了，快递在七楼", "你住十七楼，地址上少了个一", "这时候，多一道手续，你嫌烦吗"],
    ["倒带，回到发货前", "发货员打来电话", "您住七楼，还是十七楼", "一笔添上去，省了十层楼的折腾"],
    ["再来一次，这回得填三张表", "第二个人，照着第一张抄", "第三个人，把前两张仔细核了一遍", "错得整整齐齐"],
    ["华为的大公司病，格外严重吗", "今天只看一种病，反复填，照样错", "可跟谁比呢", "同样做通信设备，拿爱立信来比呢"],
    ["二零二五年底，华为约二十一万三千人", "爱立信呢，约八万九千人", "两家业务不同", "数完工牌，还是不知道谁多填了表"],
    ["翻开华为二零二五年报，读到两件事", "合同在代表处审结，缩短决策链", "也提到加强监管", "光读这几行，算不出客户少等了几天"],
    ["换成合同赔偿条款呢", "少写一个零，谁来担这个损失", "复核，可能拦下这笔错", "风险差这么远，光比谁盖章少，公平吗"],
    ["不如挑同一年，同类、风险相近的订单", "从资料齐备到正确交付，一共等多久", "同一个地址，手工重复填了几次", "最后，送错的订单占了多大比例"],
    ["假如反复填得更多，送得更慢", "差错没少，再追问", "可这两份年报，凑不齐这三笔账", "格外严重这四个字，我先留个问号"],
    ["再看那三张表", "想删一张，先问上一次填完它", "究竟改变了谁的决定", "门铃响了，这回，是十七楼"],
]
LINES = [s for ch in SCRIPT for s in ch]
assert len(LINES) == 40

EXPECTED_MOTIFS = [
    "parcel_wait", "call_floor", "label_typo", "check_step",
    "rewind", "call_floor", "label_typo", "stairs_short",
    "three_forms", "forms_copy", "forms_check", "forms_errors",
    "fold_away", "forms_errors", "badge_unknown", "scale_pair_right",
    "scale_pair", "scale_pair_right", "scale_pair", "badge_unknown",
    "report_chain", "decision_chain", "report_guard", "three_metrics",
    "clause_gate", "clause_missing", "clause_gate", "stamp_pair",
    "order_pick", "metric_wait", "metric_repeat", "metric_error",
    "falsify", "three_metrics", "report_chain", "badge_unknown",
    "three_forms", "who_decided", "decision_chain", "back_to_label",
]
# 前三章与末章标演绎；年报引述与年报口径人数标资料；其余叙述者自己的判断标评论。
EXPECTED_NATURES = (
    ["演绎"] * 12
    + ["评论"] * 4
    + ["资料", "资料", "评论", "评论"]
    + ["资料", "资料", "资料", "评论"]
    + ["评论"] * 8
    + ["演绎", "演绎", "评论", "评论"]
    + ["演绎"] * 4
)
assert len(EXPECTED_NATURES) == 40

DURATIONS = [3.0] * len(LINES)
SHOT_SECONDS = 3.0
MID = 1.5

ALL_MOTIFS = {
    "parcel_wait", "call_floor", "label_typo", "check_step", "rewind", "stairs_short",
    "three_forms", "forms_copy", "forms_check", "forms_errors", "fold_away", "badge_unknown",
    "scale_pair", "scale_pair_right", "report_chain", "decision_chain", "report_guard",
    "three_metrics", "metric_wait", "metric_repeat", "metric_error", "clause_gate",
    "clause_missing", "stamp_pair", "order_pick", "falsify", "who_decided", "back_to_label",
    "ledger_tease", "closeup_label", "closeup_postmark", "closeup_carbon", "closeup_stamp",
}
CLOSEUP_NAMES = {"closeup_label", "closeup_postmark", "closeup_carbon", "closeup_stamp"}
# 空白纸与邮戳：这两族近看绝不能相邻。
PAPER_OR_POSTMARK = {"closeup_label", "closeup_postmark"}
NATURE_KINDS = {"演绎", "资料", "评论"}

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #0C1528; }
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
BAND_COLOR = (0x0C, 0x15, 0x28)
LABEL_FILL = "#F1E9D6"
KRAFT_FILL = "#C9A46B"
CARBON_RULE = "#22335C"
POSTMARK = "#C8372D"
AMBER = "#E8A33D"

FRAME_JS = """([stage, t]) => {
  window.scene.seek(t);
  const root = document.getElementById(stage);
  const svg = root.querySelector('svg');
  const art = root.querySelector('[data-layer=art]');
  const box = (n) => { const r = n.getBoundingClientRect();
    return {text: n.textContent, word: n.getAttribute('data-word') === '1',
            mark: n.getAttribute('data-mark') || '', x: r.x, y: r.y, w: r.width, h: r.height}; };
  return {
    motif: svg.getAttribute('data-shot-motif'),
    origin: svg.getAttribute('data-shot-origin'),
    kind: svg.getAttribute('data-shot-kind'),
    index: Number(svg.getAttribute('data-shot-index')),
    texts: [...art.querySelectorAll('text')].map(box),
    captions: [...root.querySelectorAll('[data-layer=caption] text')].map(box),
    rects: [...art.querySelectorAll('rect')].map(n => ({
      fill: n.getAttribute('fill'), stroke: n.getAttribute('stroke'),
      w: Number(n.getAttribute('width')), h: Number(n.getAttribute('height')),
      dash: n.getAttribute('stroke-dasharray')})),
    circles: [...art.querySelectorAll('circle')].filter(n => !n.closest('[data-illustration=metric]')).map(n => ({
      r: Number(n.getAttribute('r')), fill: n.getAttribute('fill'), stroke: n.getAttribute('stroke')})),
    lines: [...art.querySelectorAll('line')].filter(n => !n.closest('[data-illustration=metric]')).map(n => ({
      stroke: n.getAttribute('stroke'), dash: n.getAttribute('stroke-dasharray')})),
    html: root.innerHTML,
  };
}"""


def _launch_cpu_browser(pw):
    return pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=SCENE_JS)
    return page


def _mount(page, lines=None, durations=None, captions=True, stage="stage", chapter=None):
    lines = LINES if lines is None else lines
    durations = DURATIONS if durations is None else durations
    page.evaluate(
        """([stage, lines, durations, captions, chapter]) => {
            window.scene = mountParcelScene(document.getElementById(stage), lines, durations, captions, chapter);
        }""",
        [stage, lines, durations, captions, chapter],
    )


def _frame(page, t, stage="stage"):
    return page.evaluate(FRAME_JS, [stage, t])


def _words(frame):
    return [t["text"] for t in frame["texts"] if t["word"]]


def _marks(frame):
    return [t["text"] for t in frame["texts"] if t["mark"]]


def _shot_times(n=len(LINES), dur=SHOT_SECONDS):
    return [i * dur + dur * 0.5 for i in range(n)]


def _overlap(a, b, tol=1.0):
    return not (a["x"] + a["w"] - tol <= b["x"] or b["x"] + b["w"] - tol <= a["x"]
                or a["y"] + a["h"] - tol <= b["y"] or b["y"] + b["h"] - tol <= a["y"])


class ParcelSceneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls.browser = _launch_cpu_browser(cls._pw)
        cls.page = _load_scene_page(cls.browser)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls._pw.stop()

    def setUp(self):
        self.page.evaluate("() => { document.getElementById('stage').innerHTML = ''; }")

    # ---------------------------------------------------------------- 合同
    def test_mount_returns_seek_and_renders_immediately(self):
        self.page.evaluate(
            """() => { window.scene = mountParcelScene(document.getElementById('stage'), %s, %s); }"""
            % (_js_list(LINES[:4]), _js_list(DURATIONS[:4]))
        )
        self.assertEqual(self.page.evaluate("() => typeof window.scene.seek"), "function")
        svg = self.page.evaluate("() => !!document.querySelector('#stage svg')")
        self.assertTrue(svg, "mount 之后必须立刻有画面")

    def test_mount_without_root_throws(self):
        err = self.page.evaluate(
            "() => { try { mountParcelScene(null, ['包裹'], [1]); return ''; } catch (e) { return String(e.message); } }"
        )
        self.assertIn("root", err)

    def test_seek_is_deterministic_across_orders(self):
        _mount(self.page)
        times = _shot_times(8)
        first = {t: _frame(self.page, t)["html"] for t in times}
        for t in reversed(times):
            _frame(self.page, t)
        for t in times:
            self.assertEqual(first[t], _frame(self.page, t)["html"], "乱序跳转后同一时间戳画面必须一致 @%s" % t)

    def test_cold_start_jump_matches_sequential(self):
        _mount(self.page)
        seq = [_frame(self.page, t)["html"] for t in _shot_times(12)]
        self.page.evaluate("() => { document.getElementById('stage').innerHTML = ''; }")
        _mount(self.page)
        cold = _frame(self.page, _shot_times(12)[-1])["html"]
        self.assertEqual(seq[-1], cold, "冷启动直接跳到末镜必须与顺序播放一致")

    def test_openfilm_frame_bridge(self):
        _mount(self.page, LINES[:4], DURATIONS[:4])
        self.page.evaluate("() => { window.film = { frame: (t) => window.scene.seek(t) }; }")
        for t in (0.0, 1.5, 4.5, 11.9):
            self.page.evaluate("t => window.film.frame(t)", t)
            frame = _frame(self.page, t)
            self.assertIn(frame["motif"], ALL_MOTIFS)
            self.assertEqual(len(frame["captions"]), 1)

    def test_bad_durations_fall_back_to_one_second(self):
        _mount(self.page, ["假如你正等一个包裹，门铃没响", "电话响了，快递在七楼"], [0, -3])
        frame = _frame(self.page, 0.5)
        self.assertEqual(frame["index"], 0)
        frame = _frame(self.page, 1.5)
        self.assertEqual(frame["index"], 1, "非法时长必须按一秒兜底")

    # ---------------------------------------------------------------- 路由
    def test_every_public_line_routes_to_expected_motif(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            frame = _frame(self.page, t)
            self.assertEqual(frame["motif"], EXPECTED_MOTIFS[i], "第 %d 句路由错" % (i + 1))
            self.assertIn(frame["motif"], ALL_MOTIFS)

    def test_routing_does_not_depend_on_index(self):
        order = list(range(len(LINES)))
        order = order[1::2] + order[0::2]
        shuffled = [LINES[i] for i in order]
        _mount(self.page, shuffled, [SHOT_SECONDS] * len(shuffled))
        for pos, original in enumerate(order):
            frame = _frame(self.page, pos * SHOT_SECONDS + MID)
            # 撞镜时允许换近看，但句子本身的语义落点（origin）绝不随序号变。
            self.assertEqual(frame["origin"], EXPECTED_MOTIFS[original],
                             "打乱顺序后第 %d 句仍须落到同一语义镜头" % (original + 1))

    def test_no_adjacent_duplicate_shots(self):
        _mount(self.page)
        motifs = [_frame(self.page, t)["motif"] for t in _shot_times()]
        for i in range(1, len(motifs)):
            self.assertNotEqual(motifs[i], motifs[i - 1], "第 %d 句与上一句撞镜" % (i + 1))

    def test_public_script_uses_no_closeup_substitutes(self):
        _mount(self.page)
        motifs = [_frame(self.page, t)["motif"] for t in _shot_times()]
        self.assertEqual([m for m in motifs if m in CLOSEUP_NAMES], [],
                         "40 句真文不该出现任何近看替补")

    def test_blank_paper_and_postmark_never_substitute_back_to_back(self):
        pairs = [("closeup_label", "closeup_postmark", True), ("closeup_postmark", "closeup_label", True),
                 ("closeup_label", "closeup_label", True), ("closeup_postmark", "closeup_postmark", True),
                 ("closeup_label", "closeup_carbon", False), ("closeup_carbon", "closeup_stamp", False),
                 ("label_typo", "closeup_postmark", False)]
        for a, b, want in pairs:
            got = self.page.evaluate("([x, y]) => mountParcelScene.bannedPair(x, y)", [a, b])
            self.assertEqual(got, want, "空白纸与邮戳相邻规则错: %s / %s" % (a, b))
        # 全部句子都没有关键词时，回退出的近看会连成一串，空白纸与邮戳仍不得相邻。
        blank = ["一句没有关键词的话"] * 6
        _mount(self.page, blank, [SHOT_SECONDS] * len(blank))
        motifs = [_frame(self.page, t)["motif"] for t in _shot_times(len(blank))]
        self.assertTrue(all(m in CLOSEUP_NAMES for m in motifs), "无关键词句子应当回退成近看")
        for i in range(1, len(motifs)):
            self.assertNotEqual(motifs[i], motifs[i - 1])
            pair = {motifs[i], motifs[i - 1]}
            self.assertFalse(pair <= PAPER_OR_POSTMARK,
                             "空白纸与邮戳不得连续替补 @%d: %s" % (i + 1, motifs[i - 1:i + 1]))
        # 全部句子都撞同一镜时也不得连出空白纸接邮戳。
        clash = ["假如你正等一个包裹，门铃没响"] * 14
        _mount(self.page, clash, [SHOT_SECONDS] * len(clash))
        motifs = [_frame(self.page, t)["motif"] for t in _shot_times(len(clash))]
        for i in range(1, len(motifs)):
            self.assertNotEqual(motifs[i], motifs[i - 1])
            pair = {motifs[i], motifs[i - 1]}
            self.assertFalse(pair <= PAPER_OR_POSTMARK,
                             "空白纸与邮戳不得连续替补 @%d: %s" % (i + 1, motifs[i - 1:i + 1]))

    def test_chapter_mount_keeps_chapter_shots(self):
        for ch in range(10):
            block = SCRIPT[ch]
            _mount(self.page, block, [SHOT_SECONDS] * 4, True, "stage", ch + 1)
            for i in range(4):
                frame = _frame(self.page, i * SHOT_SECONDS + MID)
                self.assertEqual(frame["motif"], EXPECTED_MOTIFS[ch * 4 + i],
                                 "第 %d 章第 %d 句章内 mount 跑偏" % (ch + 1, i + 1))

    # ---------------------------------------------------------------- 画面纪律
    def test_first_shot_shows_a_kraft_parcel(self):
        _mount(self.page, LINES[:4], DURATIONS[:4])
        frame = _frame(self.page, MID)
        self.assertEqual(frame["motif"], "parcel_wait")
        kraft = [r for r in frame["rects"] if r["fill"] == KRAFT_FILL]
        self.assertTrue(kraft, "首镜必须真的看得到牛皮纸包裹")
        self.assertTrue(max(r["w"] for r in kraft) >= 400, "首镜包裹不能只是个小道具")

    def test_chapter_three_shows_three_sheets_and_three_errors(self):
        _mount(self.page, SCRIPT[2], [SHOT_SECONDS] * 4)
        frame = _frame(self.page, 3 * SHOT_SECONDS + MID)
        self.assertEqual(frame["motif"], "forms_errors")
        sheets = [r for r in frame["rects"] if r["fill"] == CARBON_RULE and r["w"] >= 400]
        self.assertEqual(len(sheets), 3, "第三章末镜必须有三张复写单")
        rings = [c for c in frame["circles"] if c["stroke"] == POSTMARK]
        self.assertEqual(len(rings), 3, "三处错必须各有一个朱红圈")
        crosses = [l for l in frame["lines"] if l["stroke"] == POSTMARK]
        self.assertGreaterEqual(len(crosses), 6, "每处错都要有朱红叉")

    def test_chapter_five_has_two_equal_badges_and_no_badge_wall(self):
        _mount(self.page, SCRIPT[4], [SHOT_SECONDS] * 4)
        for i in range(4):
            frame = _frame(self.page, i * SHOT_SECONDS + MID)
            cards = [r for r in frame["rects"] if r["fill"] == LABEL_FILL and r["w"] >= 300]
            self.assertEqual(len(cards), 2, "第五章只能是左右两张工牌 @句 %d" % (i + 1))
            self.assertEqual(cards[0]["w"], cards[1]["w"], "两张工牌必须等大，不表示效率")
            self.assertEqual(cards[0]["h"], cards[1]["h"], "两张工牌必须等高，不表示效率")
            tiny = [c for c in frame["circles"] if c["r"] <= 20]
            self.assertEqual(tiny, [], "不得再出现工牌墙的人头")

    def test_chapter_five_reveals_names_and_figures_as_narrated(self):
        _mount(self.page, SCRIPT[4], [SHOT_SECONDS] * 4)
        first = _words(_frame(self.page, 0 * SHOT_SECONDS + MID))
        self.assertIn("华为", first)
        self.assertIn("二十一万三千人", first)
        self.assertNotIn("爱立信", first, "爱立信还没念到，不许提前出现")
        second = _words(_frame(self.page, 1 * SHOT_SECONDS + MID))
        self.assertIn("爱立信", second)
        self.assertIn("八万九千人", second)
        self.assertIn("华为", second, "同一章里念过的公司名要留着")

    def test_chapter_eight_metrics_are_empty_columns_with_question_marks(self):
        _mount(self.page, SCRIPT[7], [SHOT_SECONDS] * 4)
        # 第一句是挑订单，不是指标栏；后三句各对应一个指标。
        first = _frame(self.page, 0 * SHOT_SECONDS + MID)
        self.assertEqual(first["motif"], "order_pick")
        self.assertEqual([t for t in first["texts"] if t["mark"] == "question"], [])
        for i in (1, 2, 3):
            frame = _frame(self.page, i * SHOT_SECONDS + MID)
            marks = [t for t in frame["texts"] if t["mark"] == "question"]
            self.assertEqual(len(marks), 3, "三个指标各留一个问号 @句 %d" % (i + 1))
            self.assertEqual([m["text"] for m in marks], ["？"] * 3)
            self.assertEqual(self.page.locator("[data-illustration=metric]").count(),1)
            self.assertEqual(frame["circles"], [], "不得画游标")
            ticks = [l for l in frame["lines"] if l["stroke"] == LABEL_FILL]
            self.assertEqual(ticks, [], "不得画虚假刻度")
            empties = [r for r in frame["rects"] if r["fill"] == "none" and r["w"] >= 300]
            self.assertEqual(len(empties), 3, "三个指标必须是空栏 @句 %d" % (i + 1))

    def test_hypothesis_lines_are_dashed(self):
        _mount(self.page, SCRIPT[8], [SHOT_SECONDS] * 4)
        frame = _frame(self.page, 0 * SHOT_SECONDS + MID)
        self.assertEqual(frame["motif"], "falsify")
        drawn = [l for l in frame["lines"] if l["stroke"] in (POSTMARK, AMBER) and l["dash"]]
        self.assertTrue(drawn, "假设线必须是虚线，不能画成实线数据")
        solid = [l for l in frame["lines"] if l["stroke"] in (POSTMARK, AMBER) and not l["dash"]]
        self.assertEqual(solid, [], "第九章不得出现实线趋势")

    def test_every_frame_marks_its_nature(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            frame = _frame(self.page, t)
            natures = [x["text"] for x in frame["texts"] if x["mark"] == "nature"]
            self.assertEqual(len(natures), 1, "每帧必须恰好一个性质标注 @句 %d" % (i + 1))
            self.assertIn(natures[0], NATURE_KINDS)
            self.assertEqual(natures[0], EXPECTED_NATURES[i], "第 %d 句性质错" % (i + 1))
            self.assertEqual(frame["kind"], EXPECTED_NATURES[i])

    def test_words_only_come_from_the_chapter_script(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            block = LINES[(i // 4) * 4:(i // 4) * 4 + 4]
            joined = "｜".join(block)
            for w in _words(_frame(self.page, t)):
                self.assertTrue(w and w in joined,
                                "第 %d 句画面上的词不在本章口播里: %s" % (i + 1, w))

    def test_no_duplicate_word_in_one_frame(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            words = _words(_frame(self.page, t))
            self.assertEqual(len(words), len(set(words)), "第 %d 句同一帧重复落词: %s" % (i + 1, words))

    def test_duplicate_guard_holds_when_two_slots_want_the_same_word(self):
        # 这一句里两个槽位都想要同一个词，去重必须让其中一个不落字。
        line = "只看到年报两个字"
        _mount(self.page, [line], [SHOT_SECONDS])
        frame = _frame(self.page, MID)
        self.assertEqual(frame["motif"], "report_chain")
        self.assertEqual(_words(frame), ["年报"], "撞词时同一帧只能落一次")

    def test_no_arabic_digits_anywhere(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            frame = _frame(self.page, t)
            for node in frame["texts"] + frame["captions"]:
                self.assertIsNone(re.search(r"[0-9]", node["text"]),
                                  "第 %d 句画面出现阿拉伯数字: %s" % (i + 1, node["text"]))

    def test_text_boxes_never_overlap(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            boxes = _frame(self.page, t)["texts"]
            for a in range(len(boxes)):
                for b in range(a + 1, len(boxes)):
                    self.assertFalse(_overlap(boxes[a], boxes[b]),
                                     "第 %d 句文字框相交: %s / %s"
                                     % (i + 1, boxes[a]["text"], boxes[b]["text"]))

    def test_all_art_stays_above_the_caption_band(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            frame = _frame(self.page, t)
            for node in frame["texts"]:
                self.assertLessEqual(node["y"] + node["h"], ART_BOTTOM + 1,
                                     "第 %d 句画面文字越界: %s" % (i + 1, node["text"]))
                self.assertGreaterEqual(node["x"], -1)
                self.assertLessEqual(node["x"] + node["w"], 1921)

    # ---------------------------------------------------------------- 字幕带
    def test_one_full_width_caption_line_per_shot(self):
        _mount(self.page)
        for i, t in enumerate(_shot_times()):
            frame = _frame(self.page, t)
            self.assertEqual(len(frame["captions"]), 1, "每镜恰好一行字幕 @句 %d" % (i + 1))
            cap = frame["captions"][0]
            self.assertEqual(cap["text"], LINES[i])
            self.assertGreaterEqual(cap["y"], BAND_TOP)
            self.assertLessEqual(cap["y"] + cap["h"], 1080)
            self.assertLessEqual(cap["w"], 1801, "字幕必须收在一行之内")

    def test_captions_false_keeps_the_band_clean(self):
        _mount(self.page, LINES[:4], DURATIONS[:4], False)
        frame = _frame(self.page, MID)
        self.assertEqual(frame["captions"], [])
        shot = Image.open(BytesIO(self.page.screenshot(type="png"))).convert("RGB")
        for y in (880, 960, 1040):
            for x in range(0, 1920, 40):
                self.assertEqual(shot.getpixel((x, y)), BAND_COLOR,
                                 "captions=false 时底部必须纯净")

    # ---------------------------------------------------------------- 性质
    def test_nature_follows_text_then_chapter(self):
        natures = self.page.evaluate("ls => mountParcelScene.planNatures(ls)", LINES)
        self.assertEqual(natures, EXPECTED_NATURES)

    def test_nature_is_the_same_when_mounted_per_chapter(self):
        for ch in range(10):
            natures = self.page.evaluate(
                "([ls, c]) => mountParcelScene.planNatures(ls, c)", [SCRIPT[ch], ch + 1])
            self.assertEqual(natures, EXPECTED_NATURES[ch * 4:ch * 4 + 4], "第 %d 章性质错" % (ch + 1))

    def test_chapter_nature_only_applies_when_chapter_is_passed(self):
        lone = ["发货员打来电话"]
        self.assertEqual(self.page.evaluate("ls => mountParcelScene.planNatures(ls)", lone), ["评论"])
        self.assertEqual(
            self.page.evaluate("([ls, c]) => mountParcelScene.planNatures(ls, c)", [lone, 2]),
            ["演绎"], "传入章号时第二章按章标演绎")

    def test_source_and_figure_lines_are_marked_as_source(self):
        cases = {
            "合同在代表处审结，缩短决策链": "资料",
            "也提到加强监管": "资料",
            "翻开华为二零二五年报，读到两件事": "资料",
            "二零二五年底，华为约二十一万三千人": "资料",
            "爱立信呢，约八万九千人": "资料",
            "光读这几行，算不出客户少等了几天": "评论",
            "可这两份年报，凑不齐这三笔账": "评论",
        }
        for line, want in cases.items():
            got = self.page.evaluate("s => mountParcelScene.planNatures([s])[0]", line)
            self.assertEqual(got, want, "性质口径错: %s" % line)

    def test_thought_experiment_lines_are_marked_as_deduction(self):
        for line in ("假如你正等一个包裹，门铃没响", "倒带，回到发货前", "再来一次，这回得填三张表",
                     "假如反复填得更多，送得更慢", "再看那三张表", "门铃响了，这回，是十七楼"):
            got = self.page.evaluate("s => mountParcelScene.planNatures([s])[0]", line)
            self.assertEqual(got, "演绎", "假想句必须标演绎: %s" % line)

    def test_classify_line_is_exported_and_never_returns_empty(self):
        got = self.page.evaluate("s => mountParcelScene.classifyLine(s)", "门铃响了，这回，是十七楼")
        self.assertEqual(got, "back_to_label")
        self.assertEqual(self.page.evaluate("s => mountParcelScene.classifyLine(s)", "一句没有关键词的话"),
                         "label_typo")


def _js_list(values):
    return json.dumps(values, ensure_ascii=False)


if __name__ == "__main__":
    unittest.main(verbosity=2)
