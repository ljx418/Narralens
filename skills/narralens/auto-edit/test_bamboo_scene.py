"""bamboo-scene.js v2 离线自测（CPU 无头 Chromium 1920x1080）。

校验 window.mountBambooScene(root, lines, durations, captions = true) -> { seek(seconds) } 合同，
以及 v2 新增的三条纪律：
  * 27 个叙事有别的镜头（23 个文案路由 + 4 个近看），绝不按固定序号硬编码；
  * 相邻两镜绝不重复；没有命中任何路由的句子按前后语境回退到邻近镜头的近看；
  * 首镜乘号画在青黑水面上，用浅竹黄墨线，底色上必须看得清。

同时保留 v1 的全部纪律：每帧标明演绎或示意、画面上的词只取文案里真实出现的词、
同一帧不重复落词也不叠字、画面里没有阿拉伯数字、乘号不落文字、全部画面不越界、
captions 开关下底部字幕带的行为、乱序与冷启动跳转一致、OpenFilm window.film.frame(t) 接入。

零私人素材、零模型、零联网、不抢 GPU、不批量渲染、不读也不写任何固定 /tmp 路径。
运行：python3 -B skills/narralens/auto-edit/test_bamboo_scene.py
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
BAMBOO_SCENE_JS = (BASE / "bamboo-scene.js").read_text("utf-8")

# ---------------------------------------------------------------- 14 句合成用例
# 覆盖井口、心算、简牍形制与四组制度变化；顺序故意打乱，证明路由不靠序号。
LINES = [
    "里耶古井里，简牍一层层露出水面。",
    "心算七八多少。",
    "七八五十六。",
    "九九表写在简上。",
    "户籍一册册记下。",
    "赋税按户征收。",
    "邮驿一站站传下去。",
    "司法也要落笔。",
    "迁陵县的封检，写着洞庭郡。",
    "汉初郡国并行。",
    "州从监察变成行政。",
    "隋文帝废郡。",
    "唐设道，宋设路。",
    "回到井口。",
]
# classifyLine 的逐句路由：只看这一句的词，不看前后。
EXPECTED_ROUTE = [
    "well_lookdown", "seven_times_eight", "seven_times_eight", "jiujiu_table",
    "household", "tax", "post", "justice", "seal_diagram", "dual_track",
    "zhou_to_admin", "sui_abolish", "tang_song", "back_to_well",
]
# planMotifs 的成片计划：第 2 句与第 1 句撞车，被换成近看墨迹。
EXPECTED_PLAN = list(EXPECTED_ROUTE)
EXPECTED_PLAN[2] = "closeup_ink"
EXPECTED_KIND = {
    "well_lookdown": "演绎", "seven_times_eight": "演绎", "jiujiu_table": "演绎",
    "household": "演绎", "tax": "演绎", "post": "演绎", "justice": "演绎",
    "back_to_well": "演绎", "closeup_ink": "演绎", "seal_diagram": "示意",
    "dual_track": "示意", "zhou_to_admin": "示意", "sui_abolish": "示意",
    "tang_song": "示意",
}
# 每句画面上允许出现的标注，顺序即绘制顺序；空列表表示这一镜一个标注都不许有。
EXPECTED_LABELS = [
    ["里耶"],
    ["心算", "七", "八"],
    [],
    ["九九"],
    ["户籍"],
    ["赋税"],
    ["邮驿"],
    ["司法"],
    ["封检", "迁陵县", "洞庭郡"],
    ["郡", "国"],
    ["监察", "行政"],
    ["郡"],
    ["道", "路"],
    ["井口"],
]
# 画面上可能出现过的全部标注词；出现白名单以外的词即视为错字或伪造。
KNOWN_LABELS = {
    "里耶", "古井", "井", "井口", "井底", "算术题",
    "心算", "七", "八", "五十六", "九九", "九九表",
    "户籍", "户口", "赋税", "田租", "算赋", "邮驿", "驿站", "司法",
    "封检", "迁陵县", "迁陵", "洞庭郡", "洞庭",
    "算税", "算账", "推法", "证明不了",
    "时间点", "时间", "推广", "发明",
    "宋代", "郡县", "郡", "县", "王国", "封国", "诸侯国", "国",
    "州", "看走眼", "监察", "行政", "道", "路",
    "目光", "挪",
}
DURATIONS = [3.0] * len(LINES)

# ---------------------------------------------------------------- 公开稿 42 句
# 逐句抄录的公开稿，测试不依赖任何外部临时文件。
PUBLIC_LINES = [
    "七八是多少？先把答案攥在手心里",
    "我想带你去湖南里耶，低头看一口井",
    "井底有道算术题，跟县有什么关系？",
    "二零零二年，里耶古城一号井里",
    "出土了一张秦代的九九乘法口诀表",
    "要是只看九九表，我也想问，谁在背？",
    "先忍住，咱们把目光往旁边挪一点",
    "看另一件东西，寄送文书用的封检",
    "从迁陵县寄出，收件地是洞庭郡",
    "迁陵是县，洞庭是郡，地址倒是清楚",
    "可里面写了什么，光看封检可猜不着",
    "再往下看，井里有跟户籍有关的记录",
    "还有赋税这笔账",
    "公文怎么送？还有邮驿",
    "司法上的事，也有记录",
    "等等，乘法表和赋税记录在同一口井里",
    "所以，这张九九表就是拿来算税的？",
    "照这个推法，还能拿它算邮费呢",
    "出土在一起，可证明不了怎么算账",
    "说到郡县，还有个容易算错的时间点",
    "秦统一之前，已经有郡，也已经有县",
    "秦统一之后，把郡县制推向了全国",
    "把推广算成发明，时间就对不上了",
    "再往后到汉初，你会看到郡国并行",
    "就算进了王国，里头也照样找得到县",
    "这时候，单给你一个县字，你往上猜",
    "郡，还是王国？这回可有两个选项",
    "还有个字比县更容易看走眼，州",
    "汉武帝时的州，主要是个监察区",
    "打个比方，先是来看看你办得怎么样",
    "后来州成了行政层级，自己也管事",
    "到了隋文帝手里，干脆撤掉了郡这一层",
    "翻到唐代后期，往上看，还会看到道",
    "换到宋代，醒目的那个字又成了路",
    "道和路可不光是换块牌子，职责也有差别",
    "再把目光移回里耶的简牍",
    "它把县这个大字，拆成了一件件小事",
    "户籍怎么记，文书从哪儿寄到哪儿",
    "县字留得久，规矩未必照旧",
    "好，手心摊开吧，七八五十六",
    "算术题有一个答案，历史得先问哪一代",
    "回到井口。县还在，上头换了几回？",
]
PUBLIC_PLAN = [
    "seven_times_eight", "well_lookdown", "well_arithmetic", "well_lookdown",
    "jiujiu_table", "closeup_ink", "look_aside", "seal_diagram",
    "address_route", "seal_diagram", "closeup_cord", "household",
    "tax", "post", "justice", "tax",
    "tax_guess", "closeup_ink", "tax_guess", "time_axis",
    "commandery_rollout", "rollout_detail", "time_axis", "dual_track",
    "kingdom_counties", "county_guess", "county_answer", "zhou_eye",
    "zhou_to_admin", "closeup_cord", "zhou_to_admin", "sui_abolish",
    "tang_song", "song_road", "way_and_road", "look_aside",
    "county_unpacked", "household", "county_unpacked", "seven_times_eight",
    "well_arithmetic", "back_to_well",
]
PUBLIC_DURATIONS = [3.0] * len(PUBLIC_LINES)
# 派发点名的五处语境：郡县推广、王国里仍有县、算税猜想、道与路、回扣。
# 相邻两句提及同一件事时，后一句的近看仍须解释主信息。
PUBLIC_KEY_SHOTS = {
    8: ("address_route", ["迁陵县", "洞庭郡"]),
    21: ("rollout_detail", ["郡县", "县"]),
    26: ("county_answer", ["郡", "王国"]),
    33: ("song_road", ["宋代", "路"]),
    20: ("commandery_rollout", ["郡", "县"]),
    24: ("kingdom_counties", ["王国", "县"]),
    16: ("tax_guess", ["算税"]),
    34: ("way_and_road", ["道", "路"]),
    41: ("back_to_well", ["井口"]),
}
# 井口取景的镜头；相邻两镜不得同时落在这里。
WELL_FRAMING = {"well_lookdown", "back_to_well"}

# ---------------------------------------------------------------- 27 个镜头
# (镜头, 代表文案, 与前一镜撞车时换成的近看, 性质)
SHOT_SPEC = [
    ("back_to_well", "回到井口。", "closeup_rubbing", "演绎"),
    ("seven_times_eight", "心算七八多少。", "closeup_ink", "演绎"),
    ("well_arithmetic", "井底有道算术题。", "closeup_ink", "演绎"),
    ("tax_guess", "这张表就是拿来算税的？", "closeup_ink", "示意"),
    ("seal_diagram", "迁陵县的封检，写着洞庭郡。", "closeup_cord", "示意"),
    ("tax", "赋税按户征收。", "closeup_grain", "演绎"),
    ("jiujiu_table", "九九表写在简上。", "closeup_ink", "演绎"),
    ("household", "户籍一册册记下。", "closeup_ink", "演绎"),
    ("post", "邮驿一站站传下去。", "closeup_cord", "演绎"),
    ("justice", "司法也要落笔。", "closeup_rubbing", "演绎"),
    ("time_axis", "还有个容易算错的时间点。", "closeup_cord", "示意"),
    ("commandery_rollout", "秦统一之后，把郡县制推向了全国。", "closeup_grain", "示意"),
    ("dual_track", "汉初郡国并行。", "closeup_grain", "示意"),
    ("county_guess", "单给你一个县字，你往上猜。", "closeup_grain", "示意"),
    ("kingdom_counties", "就算进了王国，里头也照样找得到县。", "closeup_cord", "示意"),
    ("zhou_to_admin", "州从监察变成行政。", "closeup_cord", "示意"),
    ("zhou_eye", "还有个字更容易看走眼，州。", "closeup_rubbing", "示意"),
    ("sui_abolish", "隋文帝废郡。", "closeup_cord", "示意"),
    ("way_and_road", "道和路可不光是换块牌子。", "closeup_grain", "示意"),
    ("tang_song", "唐设道，宋设路。", "closeup_grain", "示意"),
    ("county_unpacked", "它把县这个大字，拆成了一件件小事。", "closeup_ink", "示意"),
    ("look_aside", "先忍住，咱们把目光往旁边挪一点。", "closeup_rubbing", "演绎"),
    ("well_lookdown", "里耶古井里，简牍一层层露出水面。", "closeup_rubbing", "演绎"),
]
CLOSEUP_KIND = {
    "closeup_grain": "演绎", "closeup_cord": "演绎",
    "closeup_ink": "演绎", "closeup_rubbing": "演绎",
}
ALL_MOTIFS = sorted({row[0] for row in SHOT_SPEC} | set(CLOSEUP_KIND))

HOST_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #0B1616; }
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
BAND_COLOR = (0x0B, 0x16, 0x16)


def _launch_cpu_browser(pw):
    return pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])


def _load_scene_page(browser):
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.set_content(HOST_HTML)
    page.add_script_tag(content=BAMBOO_SCENE_JS)
    return page


def _mount(page, lines=None, durations=None, captions=True, stage="stage"):
    lines = LINES if lines is None else lines
    durations = DURATIONS if durations is None else durations
    page.evaluate(
        """([stage, lines, durations, captions]) => {
            window.scene = mountBambooScene(document.getElementById(stage), lines, durations, captions);
        }""",
        [stage, lines, durations, captions],
    )


def _seek_html(page, t, stage="stage"):
    return page.evaluate(
        """([stage, t]) => { window.scene.seek(t); return document.getElementById(stage).innerHTML; }""",
        [stage, t],
    )


def _art_texts(page):
    """画面层全部文本节点，按绘制顺序，含小字标记。"""
    return page.evaluate(
        "() => [...document.querySelectorAll('#stage [data-layer=art] text')].map(n => n.textContent)"
    )


def _art_labels(page):
    """画面层里除演绎或示意标记以外的文本节点。"""
    return [t for t in _art_texts(page) if t not in ("演绎", "示意")]


def _shot_info(page):
    return page.evaluate(
        """() => ({
            motif: document.querySelector('#stage svg').getAttribute('data-shot-motif'),
            kind: document.querySelector('#stage svg').getAttribute('data-shot-kind'),
            art: document.querySelector('#stage [data-layer=art]').innerHTML,
        })"""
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


def _luminance(image, x, y):
    r, g, b = image.getpixel((x, y))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


class BambooSceneTests(unittest.TestCase):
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
        res = subprocess.run(["node", "--check", str(BASE / "bamboo-scene.js")],
                             capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        src = BAMBOO_SCENE_JS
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
        self.assertTrue(page.evaluate("() => typeof mountBambooScene.planMotifs === 'function'"))
        self.assertEqual(
            page.evaluate("() => document.querySelector('#stage svg').getAttribute('data-bamboo-scene')"),
            "v2")
        got = page.evaluate("lines => lines.map(t => mountBambooScene.classifyLine(t))", LINES)
        self.assertEqual(got, EXPECTED_ROUTE)
        shuffled = list(reversed(LINES))
        again = page.evaluate("lines => lines.map(t => mountBambooScene.classifyLine(t))", shuffled)
        self.assertEqual(again, list(reversed(EXPECTED_ROUTE)))
        for text in ["", "这封请示还没写完。", "嗯。", "今天的云很低。"]:
            self.assertEqual(page.evaluate("t => mountBambooScene.classifyLine(t)", text), "well_lookdown")
        for bad in [None, 42, {}, []]:
            self.assertEqual(page.evaluate("t => mountBambooScene.classifyLine(t)", bad), "well_lookdown")
        page.close()

    def test_twentyseven_distinct_shots(self):
        page = _load_scene_page(self._browser)
        seen = {}
        for motif, line, closeup, kind in SHOT_SPEC:
            # 同一句连放两遍：第二遍必须让位给近看，四个近看镜头因此全部可达。
            _mount(page, [line, line], [3.0, 3.0])
            page.evaluate("t => window.scene.seek(t)", 1.5)
            first = _shot_info(page)
            self.assertEqual(first["motif"], motif, "路由错位：" + line)
            self.assertEqual(first["kind"], kind, "性质标错：" + motif)
            page.evaluate("t => window.scene.seek(t)", 4.5)
            second = _shot_info(page)
            self.assertEqual(second["motif"], closeup, "撞车后应换成近看：" + motif)
            self.assertEqual(second["kind"], CLOSEUP_KIND[closeup])
            for info in (first, second):
                # 同一个近看会被多个镜头共用，必须渲染出同一套构图
                self.assertEqual(seen.setdefault(info["motif"], info["art"]), info["art"],
                                 "同一镜头两次渲染不一致：" + info["motif"])
        self.assertEqual(sorted(seen), ALL_MOTIFS, "必须是 27 个镜头")
        self.assertEqual(len(seen), 27)
        self.assertEqual(len(set(seen.values())), 27, "镜头之间不得共用同一套构图")
        page.close()

    # ------------------------------------------------------------------ 成片计划
    def test_public_script_plan_has_no_repeats(self):
        page = _load_scene_page(self._browser)
        plan = page.evaluate("lines => mountBambooScene.planMotifs(lines)", PUBLIC_LINES)
        self.assertEqual(len(plan), 42)
        self.assertEqual(plan, PUBLIC_PLAN)
        for i in range(1, len(plan)):
            self.assertNotEqual(plan[i], plan[i - 1], "相邻两镜不得重复 @镜 %d" % i)
            self.assertFalse(plan[i] in WELL_FRAMING and plan[i - 1] in WELL_FRAMING,
                             "不得连续重复井口 @镜 %d" % i)
        self.assertGreaterEqual(len(set(plan)), 20, "42 句里至少要铺开 20 个不同镜头")
        page.close()

    def test_key_context_lines_land_where_directed(self):
        page = _load_scene_page(self._browser)
        _mount(page, PUBLIC_LINES, PUBLIC_DURATIONS)
        for index, (motif, words) in PUBLIC_KEY_SHOTS.items():
            page.evaluate("t => window.scene.seek(t)", index * 3.0 + 1.5)
            info = _shot_info(page)
            self.assertEqual(info["motif"], motif, "语境落错 @镜 %d" % index)
            labels = _art_labels(page)
            for word in words:
                self.assertIn(word, labels, "主信息没落上画面 @镜 %d：%s" % (index, word))
        page.close()

    def test_unmatched_lines_fall_back_by_context(self):
        page = _load_scene_page(self._browser)
        cases = [
            (["今天的云很低。", "秦统一之后，把郡县制推向了全国。"],
             ["closeup_grain", "commandery_rollout"]),
            (["秦统一之后，把郡县制推向了全国。", "今天的云很低。"],
             ["commandery_rollout", "closeup_grain"]),
            (["今天的云很低。", "迁陵县的封检。"], ["closeup_cord", "seal_diagram"]),
            (["今天的云很低。", "司法也要落笔。"], ["closeup_rubbing", "justice"]),
            (["赋税按户征收。", "今天的云很低。", "司法也要落笔。"],
             ["tax", "closeup_rubbing", "justice"]),
        ]
        for lines, expected in cases:
            got = page.evaluate("l => mountBambooScene.planMotifs(l)", lines)
            self.assertEqual(got, expected, "回退必须跟着前后语境走：" + " / ".join(lines))
        # 同一句没头没尾的话，落在不同语境里必须换成不同的近看。
        tails = ["秦统一之后，把郡县制推向了全国。", "迁陵县的封检。", "司法也要落笔。"]
        picks = {page.evaluate("l => mountBambooScene.planMotifs(l)", ["今天的云很低。", tail])[0]
                 for tail in tails}
        self.assertEqual(len(picks), 3, "回退不得固定成同一个近看：" + str(picks))
        page.close()

    def test_repeated_well_never_follows_itself(self):
        page = _load_scene_page(self._browser)
        plan = page.evaluate(
            "l => mountBambooScene.planMotifs(l)",
            ["里耶古井里，简牍一层层露出水面。", "里耶古井里，简牍一层层露出水面。"],
        )
        self.assertEqual(plan[0], "well_lookdown")
        self.assertNotEqual(plan[1], "well_lookdown")
        self.assertEqual(plan[1], "closeup_rubbing")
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
                    self.assertIn(word, line, "标注必须真实出现在文案里：" + word)
        page.close()

    def test_public_script_labels_come_from_the_script(self):
        page = _load_scene_page(self._browser)
        _mount(page, PUBLIC_LINES, PUBLIC_DURATIONS)
        for i, line in enumerate(PUBLIC_LINES):
            for frac in (0.0, 0.5, 1.0):
                t = i * 3.0 + frac * 2.999
                page.evaluate("t => window.scene.seek(t)", t)
                labels = _art_labels(page)
                for word in labels:
                    self.assertIn(word, KNOWN_LABELS, "白名单以外的标注：" + word)
                    self.assertIn(word, line, "标注必须真实出现在文案里：%s @镜 %d" % (word, i))
        page.close()

    def test_no_duplicated_or_overlapping_text(self):
        page = _load_scene_page(self._browser)
        for lines, durations in ((LINES, DURATIONS), (PUBLIC_LINES, PUBLIC_DURATIONS)):
            _mount(page, lines, durations)
            for i in range(len(lines)):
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

    def test_mark_states_reconstruction_or_schematic(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, motif in enumerate(EXPECTED_PLAN):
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
            self.assertIn(info["text"], ("演绎", "示意"))
            self.assertEqual(info["text"], EXPECTED_KIND[motif])
            self.assertEqual(info["kind"], EXPECTED_KIND[motif])
            self.assertGreaterEqual(info["size"], 34, "性质标注要够大 @镜 %d" % i)
            self.assertGreaterEqual(info["l"], 0)
            self.assertLessEqual(info["r"], 1920.5)
            self.assertGreaterEqual(info["top"], 0)
            self.assertLessEqual(info["b"], ART_BOTTOM)
        page.close()

    def test_answer_only_appears_when_the_line_says_it(self):
        page = _load_scene_page(self._browser)
        _mount(page, ["心算七八多少。"], [3.0])
        page.evaluate("t => window.scene.seek(t)", 1.5)
        self.assertEqual(_art_labels(page), ["心算", "七", "八"])
        self.assertNotIn("五十六", _art_texts(page))
        _mount(page, ["七八五十六。"], [3.0])
        page.evaluate("t => window.scene.seek(t)", 1.5)
        self.assertEqual(_art_labels(page), ["七", "八", "五十六"])
        # 乘号是画出来的两道墨线，不是任何文字
        self.assertNotIn("×", "".join(_art_texts(page)))
        page.close()

    def test_seven_and_eight_only_when_the_line_pairs_them(self):
        page = _load_scene_page(self._browser)
        for line in ["心算五十六。", "心算这一笔。"]:
            _mount(page, [line], [3.0])
            page.evaluate("t => window.scene.seek(t)", 1.5)
            labels = _art_labels(page)
            self.assertNotIn("七", labels, "文案没有把七八连写时不得摆出七八：" + line)
            self.assertNotIn("八", labels, "文案没有把七八连写时不得摆出七八：" + line)
            for word in labels:
                self.assertIn(word, line, "标注必须真实出现在文案里：" + word)
        page.close()

    def test_absent_keyword_means_no_label_at_all(self):
        page = _load_scene_page(self._browser)
        for line in ["今天的云很低。", "这封请示还没写完。", "七个人八匹马。"]:
            _mount(page, [line], [3.0])
            for t in (0.0, 1.5, 2.999):
                page.evaluate("t => window.scene.seek(t)", t)
                self.assertEqual(_art_labels(page), [], "句中没有可标注的词时不得标注：" + line)
        page.close()

    def test_no_fabricated_text_or_digits(self):
        page = _load_scene_page(self._browser)
        for lines, durations in ((LINES, DURATIONS), (PUBLIC_LINES, PUBLIC_DURATIONS)):
            _mount(page, lines, durations)
            for i in range(len(lines)):
                page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.2)
                art_text = "".join(_art_texts(page))
                self.assertFalse(re.search(r"[0-9]", art_text), "画面不得出现阿拉伯数字：" + art_text)
                self.assertFalse(re.search(r"[x×*]", art_text), "乘号不得落成文字：" + art_text)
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

    # ------------------------------------------------------------------ 首镜乘号
    def test_seal_covers_the_ink_when_contents_are_unknown(self):
        page = _load_scene_page(self._browser)
        _mount(page, ["可里面写了什么，光看封检可猜不着"], [5.0])
        def location(t):
            page.evaluate("t => window.scene.seek(t)", t)
            return page.evaluate("""() => {
                const tag = [...document.querySelectorAll('svg text')].find(n=>n.textContent==='封检');
                return tag.getBoundingClientRect().x + tag.getBoundingClientRect().width/2;
            }""")
        self.assertAlmostEqual(location(4), 960, delta=2)
        self.assertAlmostEqual(location(0), 330, delta=2)
        self.assertAlmostEqual(location(4), 960, delta=2)
        page.close()

    def test_first_shot_multiplication_sign_reads_on_the_water(self):
        page = _load_scene_page(self._browser)
        _mount(page, [PUBLIC_LINES[0]], [3.0])
        page.evaluate("t => window.scene.seek(t)", 1.5)
        image = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
        # 乘号两笔的交点与四臂中点都必须明显亮过底色
        for x, y in [(800, 430), (780, 410), (820, 410), (780, 450), (820, 450)]:
            self.assertGreater(_luminance(image, x, y), 120,
                               "乘号笔画必须亮过底色 @(%d,%d)" % (x, y))
        # 乘号四周必须仍是深色水面，笔画才立得住
        for x, y in [(800, 330), (800, 530), (700, 430), (900, 430)]:
            self.assertLess(_luminance(image, x, y), 60,
                            "乘号周围必须是深色水面 @(%d,%d)" % (x, y))
        page.close()

    # ------------------------------------------------------------------ 字幕开关
    def test_captions_can_be_switched_off(self):
        page = _load_scene_page(self._browser)
        _mount(page, captions=False)
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            self.assertEqual(_art_labels(page), EXPECTED_LABELS[i])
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

    def test_one_caption_line_per_shot(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        for i, line in enumerate(LINES):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            texts = page.evaluate(
                "() => [...document.querySelectorAll('#stage text')].map(n => n.textContent)"
            )
            self.assertEqual(texts, EXPECTED_LABELS[i] + [EXPECTED_KIND[EXPECTED_PLAN[i]], line])
            box = page.evaluate(
                """() => {
                    const cap = document.querySelector('#stage [data-layer=caption] text');
                    const q = cap.getBoundingClientRect();
                    return {l: q.left, r: q.right, t: q.top, b: q.bottom};
                }"""
            )
            self.assertGreaterEqual(box["t"], BAND_TOP, "字幕必须落在字幕带内 @镜 %d" % i)
            self.assertLessEqual(box["b"], 1080.5, "字幕不得出画 @镜 %d" % i)
            self.assertGreaterEqual(box["l"], 0)
            self.assertLessEqual(box["r"], 1920.5)
        page.close()

    # ------------------------------------------------------------------ 越界与跳转
    def test_nothing_leaves_the_frame(self):
        page = _load_scene_page(self._browser)
        for lines, durations in ((LINES, DURATIONS), (PUBLIC_LINES, PUBLIC_DURATIONS)):
            _mount(page, lines, durations)
            for i in range(len(lines)):
                for frac in (0.0, 0.5, 1.0):
                    t = i * 3.0 + frac * 2.999
                    page.evaluate("t => window.scene.seek(t)", t)
                    box = _art_bounds(page)
                    self.assertGreaterEqual(box["l"], -0.5, "左越界 @%s" % t)
                    self.assertGreaterEqual(box["t"], -0.5, "上越界 @%s" % t)
                    self.assertLessEqual(box["r"], 1920.5, "右越界 @%s" % t)
                    self.assertLessEqual(box["b"], ART_BOTTOM + 0.5, "侵入字幕带 @%s" % t)
        page.close()

    def test_seek_is_deterministic_and_reversible(self):
        page = _load_scene_page(self._browser)
        _mount(page)
        marks = [0.0, 1.5, 4.2, 7.75, 10.5, 13.25, 16.9, 19.5, 23.99, 25.4, 31.2, 34.9, 38.5, 41.99]
        forward = {t: _seek_html(page, t) for t in marks}
        for t in [41.99, 0.0, 13.25, 13.25, 4.2, 19.5, 1.5, 25.4, 38.5, 16.9, 7.75, 10.5, 31.2, 34.9, 23.99]:
            self.assertEqual(_seek_html(page, t), forward[t], "跳转不一致 @%s" % t)
        _mount(page, stage="stage-b")
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        self.assertEqual(_seek_html(page, 13.25, stage="stage-b"), forward[13.25])
        page.close()

    def test_every_public_shot_is_independently_seekable(self):
        page = _load_scene_page(self._browser)
        _mount(page, PUBLIC_LINES, PUBLIC_DURATIONS)
        sequential = [_seek_html(page, i * 3.0 + 1.5) for i in range(len(PUBLIC_LINES))]
        for i in reversed(range(len(PUBLIC_LINES))):
            self.assertEqual(_seek_html(page, i * 3.0 + 1.5), sequential[i],
                             "乱序跳转必须与顺序播放一致 @镜 %d" % i)
        # 冷启动：重新挂载后直接跳到任意一镜，不经过前面任何一帧
        page.evaluate("() => { document.getElementById('stage-b').style.display = 'block'; }")
        for i in (0, 5, 8, 16, 21, 24, 26, 34, 41):
            _mount(page, PUBLIC_LINES, PUBLIC_DURATIONS, stage="stage-b")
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
        _mount(page)
        thumbs = []
        for i in range(len(LINES)):
            page.evaluate("t => window.scene.seek(t)", i * 3.0 + 1.5)
            image = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
            thumbs.append(image.resize((480, 270), Image.LANCZOS))
        sheet = Image.new("RGB", (1920, 1080), BAND_COLOR)
        for i, thumb in enumerate(thumbs):
            sheet.paste(thumb, ((i % 4) * 480, (i // 4) * 270))
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "bamboo-storyboard.jpg"
            sheet.save(out, format="JPEG", quality=88)
            self.assertTrue(out.is_file())
            self.assertGreater(out.stat().st_size, 8192)
            with Image.open(out) as reopened:
                self.assertEqual(reopened.size, (1920, 1080))
        page.close()


if __name__ == "__main__":
    unittest.main()
