"""观点代表段的离线纸张风分镜静态图。

draw(dest, title, lines) 按用户文案逐条绘制 1920x1080 横版静态图，供已有 OpenFilm 当照片使用。
只依赖 Pillow 与本机字体：不调用模型、不联网、不渲染视频、不读写 var 或私人资料，
画面文字只有用户给的标题与该条文案，不添加任何数字、日期、来源或图表刻度。
"""
from __future__ import annotations

import hashlib
import math
import os
import random
import zlib
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

PAPER_SOURCE = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()

W, H = 1920, 1080
SS = 2  # 形状层超采样，缩回 1x 后边缘更干净
MARGIN = 110
MIN_FRAMES, MAX_FRAMES = 2, 6

# 纸张底色、墨色、强调色、第二色。方向沿用 visual_style 的四色配方，底色统一为纸。
TONES = (
    ("#f3e8ce", "#112e33", "#cd3823", "#477d79"),
    ("#f7f2e6", "#231837", "#fa4524", "#d8a531"),
    ("#eef0e4", "#082c54", "#e0a92e", "#5dbac9"),
    ("#f6e7dc", "#3b1d1a", "#c9402a", "#e3a13c"),
    ("#e8eef1", "#061528", "#ff5946", "#559fbb"),
    ("#f2eee4", "#26262a", "#cf4a2f", "#6f9078"),
)

# AI 疲劳主题语义色本：同一印刷体系，按台词语义切换明暗与松紧，形成清晰戏剧反差。
AI_SEMANTIC_TONES = {
    "overload_todo": ("#f2ede0", "#162624", "#c94a2b", "#4f7b72"),     # 暖纸 + 陶土红橙待办压迫
    "close_off": ("#edf2eb", "#1c3330", "#4f7b72", "#d69e4e"),         # 浅青暖纸 + 灰绿松弛 + 暖黄昏微光（撤红）
    "contrast_question": ("#162624", "#f3ede0", "#dc5435", "#6aa095"), # 深青墨反差底 + 象牙大字 + 红橙焦点
    "split_rhythm": ("#f5f1e6", "#162624", "#c94a2b", "#4f7b72"),      # 档案对比纸 + 灰绿/红橙对照
    "calm_boundary": ("#eef2ec", "#162624", "#4f7b72", "#87a49b"),     # 开阔留白纸 + 灰绿收束
}
_AI_KEYS = ("ai", "人工智能")
_FATIGUE_KEYS = ("累", "疲劳", "更忙", "过载", "返工", "倦", "待办", "下班", "没空")
_CLOSE_KEYS = ("合上电脑", "合上", "关机", "准点回家", "准时下班", "回家", "休息", "放下", "停下来")
_QUESTION_KEYS = ("为什么", "反而", "为何", "更累", "更没空", "怎么会", "？", "?")
_SPLIT_KEYS = ("单次", "更快", "更碎", "碎片", "打断", "切换", "对比", "不等于")
_OVERLOAD_KEYS = ("待办", "加班", "处理", "第二稿", "返工", "并发", "填满", "堆积", "还在", "过载", "更忙")
_BOUNDARY_KEYS = ("边界", "个人观察", "断言", "承认", "留白", "先守住", "克制")
SUBTITLE_SAFE_Y = 860  # 有声叙事 1080p 底部单行字幕安全线上沿（y=860..1080 留白）


def _is_ai_fatigue(title, lines):
    """仅对 AI 疲劳主题启用语义纸艺与有声字幕安全版式，其他主题保持原样。"""
    joined = (title + "\n" + "\n".join(lines)).lower()
    return any(k in joined for k in _AI_KEYS) and any(k in joined for k in _FATIGUE_KEYS)


def _classify_ai_line(line, index, total):
    """按台词语义路由视觉隐喻，避免按序号机械错配。"""
    s = line.strip()
    if any(k in s for k in _CLOSE_KEYS):
        if any(k in s for k in _BOUNDARY_KEYS):
            return "calm_boundary"
        return "close_off"
    if any(k in s for k in _OVERLOAD_KEYS):
        if any(k in s for k in _SPLIT_KEYS) and index > 0:
            return "split_rhythm"
        return "overload_todo"
    if any(k in s for k in _QUESTION_KEYS):
        return "contrast_question"
    if any(k in s for k in _SPLIT_KEYS):
        return "split_rhythm"
    if any(k in s for k in _BOUNDARY_KEYS):
        return "calm_boundary"
    if index == 0:
        return "overload_todo"
    if index == total - 1:
        return "calm_boundary"
    return "split_rhythm" if index % 2 == 1 else "overload_todo"


def _ai_highlight_span(text):
    """为语义主句返回高亮区间 (start, end)：反问/转折/假设句高亮核心后半句，而非虚词前半句。"""
    end = _clause_end(text)
    if not end or end >= len(text):
        return (0, 0)
    first = text[:end]
    rest = text[end:].strip()
    if not rest:
        return (0, end)
    lead_ins = ("为什么", "那为什么", "假设", "如果", "但是", "但", "可", "然而", "其实", "也有人", "单次", "虽然")
    if any(k in first for k in lead_ins) or text.endswith(("？", "?")):
        start = len(text) - len(text[end:].lstrip())
        return (start, len(text))
    return (0, end)

# 避头尾：行首不出现的收尾标点，行尾不出现的起始标点。
NO_HEAD = set("，。、；：？！）》」』”’％%…—·,.;:?!)]}")
NO_TAIL = set("（《「『“‘([{")
BREAKS = set("，。；：？！、,;:?!")

SANS_NAMES = ("msyhbd.ttc", "msyh.ttc", "NotoSansSC-VF.ttf", "NotoSansSC-Regular.otf",
             "simhei.ttf", "wqy-zenhei.ttc", "wqy-microhei.ttc", "NotoSansCJK-Regular.ttc",
             "NotoSansCJKsc-Regular.otf", "SourceHanSansSC-Regular.otf",
             "DroidSansFallbackFull.ttf", "PingFang.ttc", "Hiragino Sans GB.ttc",
             "Arial Unicode.ttf")
SERIF_NAMES = ("NotoSerifSC-VF.ttf", "NotoSerifSC-Regular.otf", "simsun.ttc",
              "NotoSerifCJK-Regular.ttc", "NotoSerifCJKsc-Regular.otf",
              "SourceHanSerifSC-Regular.otf", "uming.ttc", "Songti.ttc", "STSong.ttf")
# 标题优先衬线，正文优先黑体；缺一种时退回另一种。
FONT_NAMES = {"title": SERIF_NAMES + SANS_NAMES, "body": SANS_NAMES + SERIF_NAMES}
FONT_DIRS = (
    "C:/Windows/Fonts", "/mnt/c/Windows/Fonts", "/usr/share/fonts",
    "/usr/local/share/fonts", "/Library/Fonts", "/System/Library/Fonts",
)


def _rgb(value):
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def _rgba(color, alpha=255):
    return (color[0], color[1], color[2], alpha)


def _mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def _colors(tone):
    paper, ink, accent, second = (_rgb(x) for x in tone)
    return {
        "paper": paper,
        "ink": ink,
        "accent": accent,
        "second": second,
        "tint": _mix(paper, (255, 255, 255), 0.55),
        "shade": _mix(paper, (0, 0, 0), 0.16),
    }


@lru_cache(maxsize=1)
def _font_files():
    """扫描本机字体目录，返回 {文件名: 路径}。只读系统字体，不碰任何项目或私人目录。"""
    found = {}
    for raw in FONT_DIRS:
        root = Path(raw)
        if not root.is_dir():
            continue
        try:
            entries = sorted(root.rglob("*"))
        except OSError:
            continue
        for path in entries:
            if path.suffix.lower() in (".ttc", ".ttf", ".otf") and path.name not in found:
                found[path.name] = path
    return found


@lru_cache(maxsize=None)
def _font_file(role):
    files = _font_files()
    for name in FONT_NAMES[role]:
        path = files.get(name)
        if path is None:
            continue
        try:
            ImageFont.truetype(str(path), 40)
        except OSError:
            continue
        return path
    raise RuntimeError("未找到可用的中文字体，无法离线排版")


@lru_cache(maxsize=None)
def _font(role, size):
    return ImageFont.truetype(str(_font_file(role)), size)


def _row_width(row, font, tracking=0):
    if not row:
        return 0
    return font.getlength(row) + tracking * (len(row) - 1)


def _wrap(text, font, max_w, tracking=0):
    """按宽度折行，返回 [(行文本, 起始下标, 结束下标)]。下标指向原文，不丢字。"""
    rows, cur = [], []

    def width(items):
        return sum(font.getlength(ch) for ch, _ in items) + tracking * max(0, len(items) - 1)

    i = 0
    while i < len(text):
        ch = text[i]
        if ch == "\n":
            rows.append(cur)
            cur = []
            i += 1
            continue
        trial = cur + [(ch, i)]
        if not cur or width(trial) <= max_w:
            cur = trial
            i += 1
            continue
        # 收尾标点悬挂：宁可略微出框，也不让它落到行首。
        if ch in NO_HEAD:
            cur = trial
            i += 1
            continue
        carry = []
        while cur and cur[-1][0] in NO_TAIL:
            carry.insert(0, cur.pop())
        if not cur:
            cur = trial
            i += 1
            continue
        rows.append(cur)
        cur = carry
    if cur:
        rows.append(cur)
    return [("".join(ch for ch, _ in row), row[0][1], row[-1][1] + 1) for row in rows if row]


def _clause_end(text):
    """第一分句的结束下标；整句没有停顿标点时不加标记。"""
    for i, ch in enumerate(text):
        if ch in BREAKS:
            return i + 1
    return 0


def _grain(img, rng, dark=24, light=18, tile=256):
    """确定性纸纹：按种子生成一块噪声并平铺，只做轻微明暗调制。"""
    patch = Image.new("L", (tile, tile))
    patch.putdata([rng.randrange(256) for _ in range(tile * tile)])
    full = Image.new("L", (W, H))
    for y in range(0, H, tile):
        for x in range(0, W, tile):
            full.paste(patch, (x, y))
    img.paste((20, 16, 12), (0, 0),
              full.point(lambda v: int((128 - v) / 128 * dark) if v < 128 else 0))
    img.paste((255, 255, 255), (0, 0),
              full.point(lambda v: int((v - 128) / 128 * light) if v >= 128 else 0))


def _paper(colors, rng):
    img = Image.new("RGB", (W, H), colors["paper"])
    _grain(img, rng, 26, 18)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(420):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        ang, length = rng.uniform(0, math.pi), rng.uniform(8, 34)
        if rng.random() < 0.6:
            col = (60, 45, 30, rng.randrange(10, 26))
        else:
            col = (255, 255, 255, rng.randrange(14, 30))
        d.line([(x, y), (x + math.cos(ang) * length, y + math.sin(ang) * length)],
               fill=col, width=1)
    img.paste(layer, (0, 0), layer)
    small = (W // 8, H // 8)
    mask = Image.new("L", small, 0)
    ImageDraw.Draw(mask).ellipse([14, 10, small[0] - 15, small[1] - 11], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(14)).resize((W, H), Image.BICUBIC)
    dark = Image.blend(img, Image.new("RGB", (W, H), colors["shade"]), 0.30)
    return Image.composite(img, dark, mask)


class _Plate:
    """一块插画版位：形状层与投影层分开画，最后缩回 1x 贴到纸上。"""

    def __init__(self, box, colors, rng, radius=0):
        self.x0, self.y0, self.x1, self.y1 = box
        self.w, self.h = self.x1 - self.x0, self.y1 - self.y0
        self.colors, self.rng, self.radius = colors, rng, radius
        size = (self.w * SS, self.h * SS)
        self.layer = Image.new("RGBA", size, (0, 0, 0, 0))
        self.shade = Image.new("L", size, 0)
        self.d = ImageDraw.Draw(self.layer)
        self.s = ImageDraw.Draw(self.shade)

    def _pts(self, pts, dx=0, dy=0):
        return [((x + dx) * SS, (y + dy) * SS) for x, y in pts]

    def card(self, color):
        self.d.rounded_rectangle([0, 0, self.w * SS - 1, self.h * SS - 1],
                                 radius=self.radius * SS, fill=color)

    def poly(self, pts, color, shadow=True):
        if shadow:
            self.s.polygon(self._pts(pts, 7, 10), fill=105)
        self.d.polygon(self._pts(pts), fill=color)

    def rect(self, x0, y0, x1, y1, color, angle=0, shadow=True):
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        hw, hh = (x1 - x0) / 2, (y1 - y0) / 2
        a = math.radians(angle)
        pts = []
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            px, py = sx * hw, sy * hh
            pts.append((cx + px * math.cos(a) - py * math.sin(a),
                        cy + px * math.sin(a) + py * math.cos(a)))
        self.poly(pts, color, shadow)

    def circle(self, cx, cy, r, color, shadow=True):
        box = [(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS]
        if shadow:
            self.s.ellipse([box[0] + 7 * SS, box[1] + 10 * SS, box[2] + 7 * SS, box[3] + 10 * SS],
                           fill=105)
        self.d.ellipse(box, fill=color)

    def arc(self, cx, cy, r, start, end, width, color):
        box = [(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS]
        self.d.arc(box, start, end, fill=color, width=int(width * SS))

    def stroke(self, pts, color, width=6, jitter=1.5):
        rng = self.rng
        q = [((x + rng.uniform(-jitter, jitter)) * SS, (y + rng.uniform(-jitter, jitter)) * SS)
             for x, y in pts]
        self.d.line(q, fill=color, width=max(1, int(width * SS)), joint="curve")
        r = width * SS / 2
        for x, y in (q[0], q[-1]):
            self.d.ellipse([x - r, y - r, x + r, y + r], fill=color)

    def leaf(self, cx, cy, length, width, angle, color):
        a = math.radians(angle)
        pts = []
        n = 16
        for i in range(n + 1):
            t = i / n
            pts.append(((t - 0.5) * length, math.sin(math.pi * t) * width / 2))
        for i in range(n - 1, 0, -1):
            t = i / n
            pts.append(((t - 0.5) * length, -math.sin(math.pi * t) * width / 2))
        self.poly([(cx + u * math.cos(a) - v * math.sin(a), cy + u * math.sin(a) + v * math.cos(a))
                   for u, v in pts], color)

    def arch(self, x0, y0, x1, y1, color):
        r = (x1 - x0) / 2
        self.circle((x0 + x1) / 2, y0 + r, r, color)
        self.poly([(x0, y0 + r), (x1, y0 + r), (x1, y1), (x0, y1)], color, shadow=False)

    def wave(self, x0, x1, y, amp, color, phase=0.0, step=64):
        pts = []
        x = x0
        while x <= x1 + step:
            pts.append((x, y + math.sin((x / step) * math.pi + phase) * amp * 0.35))
            x += step / 2
        pts += [(x1, self.h), (x0, self.h)]
        self.poly(pts, color, shadow=False)

    def render(self):
        shade = self.shade.filter(ImageFilter.GaussianBlur(SS * 5)).point(lambda v: int(v * 0.40))
        out = Image.new("RGBA", self.layer.size, (0, 0, 0, 0))
        out.paste((26, 20, 16, 255), (0, 0), shade)
        out.alpha_composite(self.layer)
        if self.radius:
            keep = Image.new("L", self.layer.size, 0)
            ImageDraw.Draw(keep).rounded_rectangle(
                [0, 0, self.layer.size[0] - 1, self.layer.size[1] - 1],
                radius=self.radius * SS, fill=255)
            out.putalpha(Image.composite(out.getchannel("A"), Image.new("L", out.size, 0), keep))
        return out.resize((self.w, self.h), Image.LANCZOS)


def _motif_sun(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    cx, cy, r = w * 0.66, h * 0.38, min(w, h) * 0.22
    for k in range(4):
        p.arc(cx, cy, r * (1.22 + 0.2 * k), 195, 345, 5, _rgba(c["second"], 200 - 40 * k))
    p.circle(cx, cy, r, _rgba(c["accent"]))
    top = h * 0.63
    p.poly([(0, top), (w, top), (w, h), (0, h)], _rgba(c["ink"]), shadow=False)
    for k in range(6):
        y = top + (h - top) * (0.16 + 0.15 * k)
        p.stroke([(w * (0.10 + 0.04 * k), y), (w * (0.90 - 0.05 * k), y)],
                 _rgba(c["paper"], 210), 5)
    p.circle(cx, top + (h - top) * 0.42, r * 0.16, _rgba(c["accent"]), shadow=False)


def _motif_blocks(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    p.rect(w * 0.10, h * 0.12, w * 0.62, h * 0.60, _rgba(c["second"]), angle=-6)
    p.rect(w * 0.34, h * 0.30, w * 0.88, h * 0.78, _rgba(c["accent"]), angle=5)
    p.rect(w * 0.16, h * 0.62, w * 0.56, h * 0.92, _rgba(c["ink"]), angle=-3)
    p.circle(w * 0.72, h * 0.22, min(w, h) * 0.10, _rgba(c["paper"]))
    for k in range(5):
        x = w * (0.22 + 0.06 * k)
        p.stroke([(x, h * 0.76), (x + w * 0.12, h * 0.76)], _rgba(c["paper"], 220), 5)


def _motif_arch(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    ax0, ax1, ay0, ay1 = w * 0.26, w * 0.76, h * 0.14, h * 0.90
    r = (ax1 - ax0) / 2
    p.arch(ax0, ay0, ax1, ay1, _rgba(c["second"]))
    p.circle((ax0 + ax1) / 2, ay0 + r * 0.98, r * 0.40, _rgba(c["accent"]))
    for k in range(4):
        y = h * (0.86 - 0.08 * k)
        p.rect(w * 0.12, y, w * (0.30 + 0.13 * k), h * 0.95, _rgba(c["ink"]), shadow=False)
    p.stroke([(w * 0.08, h * 0.95), (w * 0.92, h * 0.95)], _rgba(c["ink"]), 6)


def _motif_rings(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    cx, cy, base = w * 0.5, h * 0.5, min(w, h) * 0.14
    p.circle(cx, cy, base * 0.55, _rgba(c["accent"]))
    for k in range(4):
        rr = base * (1.5 + 0.75 * k)
        a0 = (k * 67) % 360
        p.arc(cx, cy, rr, a0, a0 + 250, 6,
              _rgba(c["ink"] if k % 2 else c["second"], 230))
        ang = math.radians(a0 + 250)
        p.circle(cx + rr * math.cos(ang), cy + rr * math.sin(ang), 10 + 3 * k,
                 _rgba(c["accent"] if k % 2 else c["ink"]))


def _motif_waves(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    p.circle(w * 0.30, h * 0.28, min(w, h) * 0.14, _rgba(c["accent"]))
    for k, col in enumerate(("second", "ink", "accent", "second", "ink")):
        p.wave(0, w, h * (0.50 + 0.11 * k), h * 0.12, _rgba(c[col]), phase=k * 0.9)


def _motif_leaf(p):
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))

    def stem(t):
        return w * 0.5 + w * 0.16 * math.sin(t * 2.4), h * (0.92 - 0.80 * t)

    p.stroke([stem(i / 24) for i in range(25)], _rgba(c["ink"]), 7, jitter=1.0)
    size = min(w, h)
    for k in range(9):
        t = 0.12 + 0.09 * k
        x, y = stem(t)
        side = -1 if k % 2 else 1
        p.leaf(x + side * size * 0.07, y - size * 0.02, size * 0.17, size * 0.07,
               -28 * side, _rgba(c["accent"] if k % 3 else c["second"]))
    p.stroke([(w * 0.2, h * 0.94), (w * 0.8, h * 0.94)], _rgba(c["ink"]), 6)


MOTIFS = (_motif_sun, _motif_blocks, _motif_arch, _motif_rings, _motif_waves, _motif_leaf)


def _motif_overload_todo(p):
    """语义态 1（加班待办/返工过载）：敞开未关的笔记本电脑 + 溢出叠压的 AI 待办纸页与红橙折签。"""
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    # 后景敞开屏幕外框与柔和微光内屏
    p.rect(w * 0.14, h * 0.24, w * 0.86, h * 0.75, _rgba(c["ink"]), angle=0)
    p.rect(w * 0.17, h * 0.27, w * 0.83, h * 0.72, _rgba(_mix(c["paper"], c["second"], 0.12)), shadow=False)
    # 从敞开屏幕上方不断溢出的层叠待办纸页 + 递增红橙催办折签
    sheets = (
        (0.20, 0.22, 0.76, 0.68, -6.5, c["second"], 130),
        (0.26, 0.17, 0.82, 0.65, 5.0, c["paper"], 248),
        (0.19, 0.13, 0.75, 0.62, -2.5, c["tint"], 255),
        (0.23, 0.09, 0.79, 0.59, 1.2, c["paper"], 255),
    )
    for idx, (x0, y0, x1, y1, ang, col, alpha) in enumerate(sheets):
        p.rect(w * x0, h * y0, w * x1, h * y1, _rgba(col, alpha), angle=ang)
        if idx >= 1:
            tx = w * (x1 - 0.12)
            ty = h * (y0 + 0.015)
            p.rect(tx, ty, tx + w * 0.12, ty + h * 0.055, _rgba(c["accent"], 210 + 15 * idx), angle=ang, shadow=False)
    # 最上层待办清单勾选框与条纹（无任何数字）
    for k in range(5):
        y = h * (0.19 + 0.072 * k)
        box_col = c["accent"] if k < 2 else c["ink"]
        p.rect(w * 0.28, y - 9, w * 0.32, y + 9, _rgba(box_col, 225), shadow=False)
        p.stroke([(w * 0.35, y), (w * (0.72 - 0.05 * (k % 2)), y)], _rgba(c["ink"], 195), 5, jitter=0.5)
    # 前景敞开笔记本键盘底座 + 拇指凹槽（压住屏幕底缘，轮廓清晰无穿帮）
    p.rect(w * 0.13, h * 0.74, w * 0.87, h * 0.79, _rgba(_mix(c["ink"], c["second"], 0.30)), shadow=False)
    p.rect(w * 0.07, h * 0.785, w * 0.93, h * 0.865, _rgba(c["ink"]), angle=0)
    p.rect(w * 0.42, h * 0.798, w * 0.58, h * 0.828, _rgba(c["paper"], 195), shadow=False)


def _motif_close_off(p):
    """语义态 2（合上电脑/准点回家）：看得懂的合盖笔记本电脑 + 夕阳窗光与归家暖窗小屋线索，撤除红橙。"""
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    # 右上：黄昏落日与窗格暖光（下班时间线索）
    p.rect(w * 0.56, h * 0.10, w * 0.88, h * 0.48, _rgba(_mix(c["second"], c["paper"], 0.42)), shadow=False)
    p.circle(w * 0.76, h * 0.26, min(w, h) * 0.105, _rgba(c["second"], 238), shadow=False)
    p.stroke([(w * 0.72, h * 0.10), (w * 0.72, h * 0.48)], _rgba(c["paper"], 238), 5, jitter=0.3)
    p.stroke([(w * 0.56, h * 0.29), (w * 0.88, h * 0.29)], _rgba(c["paper"], 238), 5, jitter=0.3)
    p.poly([(w * 0.56, h * 0.48), (w * 0.88, h * 0.48), (w * 0.74, h * 0.76), (w * 0.38, h * 0.76)],
           _rgba(c["second"], 42), shadow=False)
    # 左侧：暖灯小屋剪影（准点回家的温暖意象）
    p.rect(w * 0.33, h * 0.22, w * 0.37, h * 0.32, _rgba(c["accent"], 200), shadow=False)
    p.poly([(w * 0.13, h * 0.37), (w * 0.28, h * 0.21), (w * 0.43, h * 0.37)], _rgba(c["accent"]), shadow=False)
    p.rect(w * 0.17, h * 0.37, w * 0.39, h * 0.56, _rgba(c["accent"], 220), shadow=False)
    # 屋内透出的一格暖黄灯光窗
    p.rect(w * 0.23, h * 0.42, w * 0.33, h * 0.51, _rgba(_mix(c["second"], c["paper"], 0.25)), shadow=False)
    p.stroke([(w * 0.28, h * 0.42), (w * 0.28, h * 0.51)], _rgba(c["accent"], 220), 3, jitter=0.2)
    p.stroke([(w * 0.23, h * 0.465), (w * 0.33, h * 0.465)], _rgba(c["accent"], 220), 3, jitter=0.2)
    # 下方桌面线 + 清晰可辨的「已合盖笔记本电脑」（上盖与底座紧合 + 中央开合缝与指扣凹槽）
    p.stroke([(w * 0.08, h * 0.84), (w * 0.92, h * 0.84)], _rgba(c["ink"], 110), 4, jitter=0.3)
    p.poly([(w * 0.17, h * 0.69), (w * 0.83, h * 0.69), (w * 0.87, h * 0.755), (w * 0.13, h * 0.755)],
           _rgba(_mix(c["ink"], c["accent"], 0.28)), shadow=True)
    p.rect(w * 0.13, h * 0.755, w * 0.87, h * 0.772, _rgba(c["paper"], 240), shadow=False)
    p.rect(w * 0.13, h * 0.772, w * 0.87, h * 0.822, _rgba(c["ink"]), shadow=False)
    p.rect(w * 0.43, h * 0.766, w * 0.57, h * 0.790, _rgba(c["accent"], 235), shadow=False)


def _motif_contrast_question(p):
    """语义态 3（“反而更累”强反差高潮）：在深青墨反差底上并置「已合盖电脑」与「压顶溢出纸堆」。"""
    c, w, h = p.colors, p.w, p.h
    deep_card = _mix(c["paper"], (255, 255, 255), 0.07)
    p.card(_rgba(deep_card))
    # 上方：沉重逼近的溢出待办纸堆（沿用镜 1 物件，在暗底上形成强烈红橙压迫）
    pile = (
        (0.14, 0.10, 0.72, 0.46, -7.0, _mix(c["ink"], c["paper"], 0.18), 235),
        (0.28, 0.13, 0.86, 0.50, 5.5, c["ink"], 250),
        (0.18, 0.19, 0.78, 0.55, -2.5, _mix(c["ink"], c["paper"], 0.08), 255),
    )
    for idx, (x0, y0, x1, y1, ang, col, alpha) in enumerate(pile):
        p.rect(w * x0, h * y0, w * x1, h * y1, _rgba(col, alpha), angle=ang)
        tx = w * (x1 - 0.14)
        ty = h * (y0 + 0.015)
        p.rect(tx, ty, tx + w * 0.14, ty + h * 0.055, _rgba(c["accent"], 225 + 10 * idx), angle=ang, shadow=False)
    for k in range(5):
        y = h * (0.27 + 0.052 * k)
        col = c["accent"] if k % 2 == 0 else c["paper"]
        p.stroke([(w * 0.25, y), (w * (0.71 - 0.06 * (k % 2)), y)], _rgba(col, 225), 5, jitter=0.5)
    # 视觉反差分割线（陶土红橙斜向张力线）
    p.stroke([(w * 0.10, h * 0.62), (w * 0.90, h * 0.56)], _rgba(c["accent"], 235), 6, jitter=0.3)
    # 下方：沿用镜 2 的合盖电脑物件（被压在下方、缩小成克制灰绿剪影，形成强烈反差）
    p.poly([(w * 0.24, h * 0.71), (w * 0.76, h * 0.71), (w * 0.79, h * 0.765), (w * 0.21, h * 0.765)],
           _rgba(c["second"], 215), shadow=False)
    p.rect(w * 0.21, h * 0.765, w * 0.79, h * 0.782, _rgba(c["ink"], 230), shadow=False)
    p.rect(w * 0.21, h * 0.782, w * 0.79, h * 0.826, _rgba(_mix(c["second"], c["paper"], 0.45)), shadow=False)
    p.rect(w * 0.44, h * 0.776, w * 0.56, h * 0.798, _rgba(c["accent"]), shadow=False)


def _motif_split_rhythm(p):
    """语义态 4（快与碎对照）：左一整块灰绿长稳节奏 vs 右密集红橙碎片切块，零假数字。"""
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    mid = w * 0.46
    p.rect(w * 0.09, h * 0.14, w * 0.39, h * 0.84, _rgba(c["second"]), angle=0)
    p.rect(w * 0.13, h * 0.22, w * 0.35, h * 0.26, _rgba(c["paper"], 210), shadow=False)
    p.rect(w * 0.13, h * 0.74, w * 0.28, h * 0.77, _rgba(c["paper"], 160), shadow=False)
    p.stroke([(mid, h * 0.10), (mid, h * 0.90)], _rgba(c["ink"], 110), 4, jitter=0.4)
    n = 9
    top, bot = h * 0.13, h * 0.86
    step = (bot - top) / n
    for k in range(n):
        y0 = top + k * step + 4
        y1 = top + (k + 1) * step - 8
        shift = (k % 3 - 1) * w * 0.025
        col = c["accent"] if k % 2 == 0 else c["ink"]
        p.rect(w * 0.54 + shift, y0, w * 0.89 + shift * 0.5, y1, _rgba(col, 235 if k % 2 == 0 else 205), shadow=False)


def _motif_calm_boundary(p):
    """语义态 5（边界与克制收尾）：开阔印刷留白 + 灰绿竖向边线 + 摆正单页。"""
    c, w, h = p.colors, p.w, p.h
    p.card(_rgba(c["tint"]))
    p.rect(w * 0.14, h * 0.14, w * 0.86, h * 0.86, _rgba(c["paper"]), angle=0)
    p.rect(w * 0.22, h * 0.14, w * 0.255, h * 0.86, _rgba(c["accent"]), shadow=False)
    for k in range(4):
        y = h * (0.34 + 0.105 * k)
        p.stroke([(w * 0.34, y), (w * (0.76 - 0.08 * (k == 3)), y)], _rgba(c["ink"], 145 if k == 0 else 95), 6 if k == 0 else 4)


AI_SEMANTIC_MOTIFS = {
    "overload_todo": _motif_overload_todo,
    "close_off": _motif_close_off,
    "contrast_question": _motif_contrast_question,
    "split_rhythm": _motif_split_rhythm,
    "calm_boundary": _motif_calm_boundary,
}


class _Type:
    """标题与正文排版。文字只用用户给的标题和该条文案。"""

    def __init__(self, img, title, body, colors, index, total):
        self.img, self.title, self.body_text = img, title, body
        self.colors, self.index, self.total = colors, index, total
        self.d = ImageDraw.Draw(img)
        self.mark = Image.new("RGBA", img.size, (0, 0, 0, 0))
        self.md = ImageDraw.Draw(self.mark)

    def rule(self, x, y, length, color, width=8):
        self.d.rectangle([x, y, x + length, y + width], fill=color)

    def frame(self, inset=56, bottom=None):
        y1 = H - inset if bottom is None else bottom
        self.d.rectangle([inset, inset, W - inset, y1], outline=_rgba(self.colors["ink"], 70),
                         width=2)

    def eyebrow_title(self, x, y, width, size=29):
        """后续镜头的清晰版心眉标：小屏可辨且不抢正文焦点。"""
        font = _font("body", size)
        rows = _wrap(self.title, font, width, 3)
        col = _mix(self.colors["ink"], self.colors["paper"], 0.28)
        line_h = int(size * 1.25)
        for i, (row, _, _) in enumerate(rows[:2]):
            self._text(row, x, y + i * line_h, font, 3, col)
        return y + min(len(rows), 2) * line_h

    def header_hairline(self, y=124):
        """开放式印刷版心眉线，代替封闭方框，自然过渡到底部字幕安全区。"""
        col = _mix(self.colors["ink"], self.colors["paper"], 0.72)
        self.d.rectangle([MARGIN, y, W - MARGIN, y + 2], fill=col)

    def body_semantic(self, box, align="left", max_size=96, min_size=36, highlight_span=None,
                      underline_alpha=165, prefer_clause_break=True):
        """语义高亮版正文排版：自然按分句断行不拆词，克制基线彩条紧贴核心字不拖尾。"""
        x0, y0, x1, y1 = box
        bw, bh = x1 - x0, y1 - y0
        raw = self.body_text
        clause = _clause_end(raw) if prefer_clause_break else 0
        use_clause_split = bool(clause and 2 <= clause <= len(raw) - 2 and len(raw) <= 26 and "\n" not in raw)
        size = max_size
        while True:
            font = _font("body", size)
            if use_clause_split:
                r1 = _wrap(raw[:clause], font, bw)
                r2 = _wrap(raw[clause:].lstrip(), font, bw)
                off2 = len(raw) - len(raw[clause:].lstrip())
                rows = r1 + [(row, s + off2, e + off2) for row, s, e in r2]
            else:
                rows = _wrap(raw, font, bw)
            line_h = int(size * 1.48)
            orphan = (getattr(self, "balance", False) and len(rows) > 1
                      and len(rows[-1][0].strip("，。？！、 ")) < 3)
            if (line_h * len(rows) <= bh and not orphan) or size <= min_size:
                break
            size -= 4
        top = y0 + max(0, (bh - line_h * len(rows)) // 2)
        h_start, h_end = highlight_span if highlight_span is not None else _ai_highlight_span(raw)
        for i, (row, start, end) in enumerate(rows):
            ov0, ov1 = max(start, h_start), min(end, h_end)
            if ov1 > ov0:
                rx = self._row_x(row, x0, bw, font, align)
                pre_txt = row[:ov0 - start]
                hit_txt = row[ov0 - start:ov1 - start]
                trim = hit_txt.rstrip("。，、；：？！")
                if trim:
                    hit_txt = trim
                pre_w = font.getlength(pre_txt)
                hit_w = font.getlength(hit_txt)
                self.md.rounded_rectangle(
                    [rx + pre_w - 2, top + i * line_h + size * 0.96,
                     rx + pre_w + hit_w + 2, top + i * line_h + size * 1.15],
                    radius=max(3, int(size * 0.06)),
                    fill=_rgba(self.colors["accent"], underline_alpha))
        self.img.paste(self.mark, (0, 0), self.mark)
        for i, (row, _, _) in enumerate(rows):
            self._text(row, self._row_x(row, x0, bw, font, align), top + i * line_h, font, 0,
                       self.colors["ink"])

    def dots(self, x, y, align="left"):
        """进度圆点：只用位置表示第几张，不写任何数字。"""
        gap, r = 30, 8
        span = gap * (self.total - 1)
        if align == "center":
            x -= span / 2
        for i in range(self.total):
            cx = x + gap * i
            if i <= self.index:
                self.d.ellipse([cx - r, y - r, cx + r, y + r], fill=self.colors["accent"])
            else:
                self.d.ellipse([cx - r, y - r, cx + r, y + r], outline=_rgba(self.colors["ink"], 120),
                               width=2)

    def title_h(self, x, y, size, width, align="left", tracking=None):
        tr = size // 8 if tracking is None else tracking
        while True:
            font = _font("title", size)
            rows = _wrap(self.title, font, width, tr)
            if len(rows) * int(size * 1.3) <= 260 or size <= 30:
                break
            size -= 4
        line_h = int(size * 1.3)
        for i, (row, _, _) in enumerate(rows):
            rw = _row_width(row, font, tr)
            rx = x if align == "left" else x + (width - rw) / 2
            self._text(row, rx, y + i * line_h, font, tr, self.colors["ink"])
        return y + len(rows) * line_h

    def title_v(self, x, y, size, height):
        while len(self.title) * int(size * 1.14) > height and size > 30:
            size -= 2
        font = _font("title", size)
        for i, ch in enumerate(self.title):
            if ch.isspace():
                continue
            self.d.text((x, y + i * int(size * 1.14)), ch, font=font, fill=self.colors["ink"])

    def body(self, box, align="left", max_size=104, min_size=24):
        x0, y0, x1, y1 = box
        bw, bh = x1 - x0, y1 - y0
        size = max_size
        while True:
            font = _font("body", size)
            rows = _wrap(self.body_text, font, bw)
            line_h = int(size * 1.46)
            orphan = (getattr(self, 'balance', False) and len(rows)>1
                      and len(rows[-1][0].strip('，。？！、 '))<3)
            if (line_h * len(rows) <= bh and not orphan) or size <= min_size:
                break
            size -= 4
        top = y0 + max(0, (bh - line_h * len(rows)) // 2)
        clause = _clause_end(self.body_text)
        for i, (row, start, end) in enumerate(rows):
            if clause and start < clause:
                hit = row[:min(len(row), clause - start)]
                hx = self._row_x(row, x0, bw, font, align)
                self.md.rounded_rectangle(
                    [hx - 8, top + i * line_h + size * 0.56, hx + font.getlength(hit) + 8,
                     top + i * line_h + size * 1.16],
                    radius=int(size * 0.14), fill=_rgba(self.colors["accent"], 96))
        self.img.paste(self.mark, (0, 0), self.mark)
        for i, (row, _, _) in enumerate(rows):
            self._text(row, self._row_x(row, x0, bw, font, align), top + i * line_h, font, 0,
                       self.colors["ink"])

    def _row_x(self, row, x0, bw, font, align):
        if align == "center":
            return x0 + (bw - font.getlength(row)) / 2
        return x0

    def _text(self, row, x, y, font, tracking, color):
        if not tracking:
            self.d.text((x, y), row, font=font, fill=color)
            return
        for ch in row:
            self.d.text((x, y), ch, font=font, fill=color)
            x += font.getlength(ch) + tracking


def _mount(paper, motif, box, colors, rng, radius=18):
    plate = _Plate(box, colors, rng, radius)
    motif(plate)
    img = plate.render()
    paper.paste(img, (box[0], box[1]), img)


def _layout_column(paper, t, colors, rng, motif):
    _mount(paper, motif, (980, 150, 1810, 930), colors, rng)
    t.frame()
    t.rule(MARGIN, 150, 120, colors["accent"])
    t.title_h(MARGIN, 190, 54, 780)
    t.body((MARGIN, 380, 900, 880), max_size=108)
    t.dots(MARGIN, 985)


def _layout_corner(paper, t, colors, rng, motif):
    _mount(paper, motif, (1230, 130, 1810, 570), colors, rng)
    t.frame()
    t.rule(MARGIN, 150, 120, colors["accent"])
    t.title_h(MARGIN, 190, 60, 1020)
    t.body((MARGIN, 430, 1180, 900), max_size=100)
    t.dots(MARGIN, 985)


def _layout_vertical(paper, t, colors, rng, motif):
    _mount(paper, motif, (MARGIN, 130, 880, 950), colors, rng)
    t.frame()
    t.title_v(1740, 150, 62, 800)
    t.rule(960, 250, 90, colors["accent"])
    t.body((960, 320, 1640, 900), max_size=96)
    t.dots(960, 985)


def _layout_bleed(paper, t, colors, rng, motif):
    _mount(paper, motif, (0, 0, 880, H), colors, rng, radius=0)
    t.rule(980, 170, 120, colors["accent"])
    t.title_h(980, 210, 56, 830)
    t.body((980, 370, 1810, 900), max_size=100)
    t.dots(980, 985)


def _layout_band(paper, t, colors, rng, motif):
    _mount(paper, motif, (MARGIN, 110, 1810, 590), colors, rng)
    t.frame()
    t.title_h(MARGIN, 640, 52, 1700)
    t.rule(MARGIN, 720, 90, colors["accent"])
    t.body((MARGIN, 760, 1560, 960), max_size=84)
    t.dots(1810 - 30 * (t.total - 1), 990, align="left")


def _layout_center(paper, t, colors, rng, motif):
    _mount(paper, motif, (660, 110, 1260, 520), colors, rng)
    t.frame()
    t.rule(915, 580, 90, colors["accent"])
    t.title_h(360, 610, 54, 1200, align="center")
    t.body((240, 720, 1680, 930), align="center", max_size=92)
    t.dots(960, 990, align="center")


LAYOUTS = (_layout_column, _layout_corner, _layout_vertical, _layout_bleed, _layout_band,
           _layout_center)


def _layout_ai_open(paper, t, colors, rng, motif):
    """开场第 1 镜：清晰印刷标题层级 + 右侧语义母题 + 开放式底部 220px 字幕留白。"""
    _mount(paper, motif, (1000, 148, 1810, 824), colors, rng)
    t.dots(MARGIN, 84)
    t.header_hairline(120)
    t.rule(MARGIN, 152, 118, colors["accent"], width=9)
    font = _font("body", 54)
    rows = _wrap(t.title, font, 820, 4)
    ty = 186
    for row, _, _ in rows[:2]:
        t._text(row, MARGIN, ty, font, 4, _mix(colors["ink"], colors["paper"], 0.14))
        ty += 70
    t.body_semantic((MARGIN, max(320, ty + 32), 920, 816), max_size=88, min_size=36)


def _layout_ai_right_plate(paper, t, colors, rng, motif):
    """右图左文：清晰眉标 + 开放式版心眉线 + 底部 220px 单行字幕安全区。"""
    _mount(paper, motif, (1000, 154, 1810, 824), colors, rng)
    t.eyebrow_title(MARGIN, 74, 920, size=29)
    t.dots(1810 - 30 * (t.total - 1), 88)
    t.header_hairline(124)
    t.rule(MARGIN, 174, 96, colors["accent"], width=8)
    t.body_semantic((MARGIN, 224, 920, 816), max_size=92, min_size=36)


def _layout_ai_left_plate(paper, t, colors, rng, motif):
    """左图右文：交替构图节奏，开放式留白过渡至底部字幕区。"""
    _mount(paper, motif, (MARGIN, 154, 910, 824), colors, rng)
    t.eyebrow_title(MARGIN, 74, 920, size=29)
    t.dots(1810 - 30 * (t.total - 1), 88)
    t.header_hairline(124)
    t.rule(980, 174, 96, colors["accent"], width=8)
    t.body_semantic((980, 224, 1810, 816), max_size=92, min_size=36)


def _layout_ai_contrast(paper, t, colors, rng, motif):
    """高反差反问镜（深青墨底）：左侧上下物件反差图 + 右侧聚焦大字与充裕留白。"""
    _mount(paper, motif, (MARGIN, 154, 870, 824), colors, rng)
    t.eyebrow_title(MARGIN, 74, 920, size=29)
    t.dots(1810 - 30 * (t.total - 1), 88)
    t.header_hairline(124)
    t.rule(948, 224, 132, colors["accent"], width=10)
    short_punch = len(t.body_text) <= 16
    t.body_semantic((948, 276, 1810, 796), max_size=102 if short_punch else 88, min_size=38,
                    underline_alpha=185)


def _frame_ai_fatigue(title, line, index, total, bucket, prev_bucket=None):
    seed = zlib.crc32(f"ai-semantic\x1f{title}\x1f{line}\x1f{bucket}\x1f{index}".encode("utf-8"))
    rng = random.Random(seed)
    colors = _colors(AI_SEMANTIC_TONES[bucket])
    paper = _paper(colors, rng)
    typo = _Type(paper, title, line, colors, index, total)
    typo.balance = True
    motif = AI_SEMANTIC_MOTIFS[bucket]
    if index == 0:
        _layout_ai_open(paper, typo, colors, rng, motif)
    elif bucket == "contrast_question":
        _layout_ai_contrast(paper, typo, colors, rng, motif)
    elif bucket in ("close_off", "calm_boundary"):
        if prev_bucket == bucket and index % 2 == 1:
            _layout_ai_right_plate(paper, typo, colors, rng, motif)
        else:
            _layout_ai_left_plate(paper, typo, colors, rng, motif)
    elif index % 2 == 1:
        _layout_ai_right_plate(paper, typo, colors, rng, motif)
    else:
        _layout_ai_left_plate(paper, typo, colors, rng, motif)
    _grain(paper, rng, 10, 8)
    return paper


def _frame(title, line, index, total, ai_fatigue=False, bucket=None, prev_bucket=None):
    if ai_fatigue:
        return _frame_ai_fatigue(title, line, index, total, bucket or _classify_ai_line(line, index, total), prev_bucket)
    seed = zlib.crc32(f"{title}\x1f{line}\x1f{index}".encode("utf-8"))
    rng = random.Random(seed)
    colors = _colors(TONES[index % len(TONES)])
    paper = _paper(colors, rng)
    LAYOUTS[index % len(LAYOUTS)](paper, _Type(paper, title, line, colors, index, total),
                                  colors, rng, MOTIFS[index % len(MOTIFS)])
    _grain(paper, rng, 12, 10)
    return paper


def draw(dest: Path, title: str, lines: list[str]) -> list[Path]:
    """把每条文案画成一张 1920x1080 横版静态图，返回按顺序写出的文件路径。

    dest 必须是已存在的空目录；lines 需 2–6 条非空文案。只在 dest 内写图，不写别处。
    """
    dest = Path(dest)
    if not isinstance(title, str) or not title.strip():
        raise ValueError("标题不能为空")
    if not isinstance(lines, (list, tuple)) or not MIN_FRAMES <= len(lines) <= MAX_FRAMES:
        raise ValueError("文案需 2–6 条")
    if any(not isinstance(line, str) or not line.strip() for line in lines):
        raise ValueError("文案不能为空")
    if not dest.is_dir():
        raise ValueError("dest 必须是已存在的目录")
    if any(dest.iterdir()):
        raise ValueError("dest 必须是空目录")
    title = title.strip()
    clean_lines = [line.strip() for line in lines]
    ai_fatigue = _is_ai_fatigue(title, clean_lines)
    buckets = [_classify_ai_line(line, i, len(clean_lines)) for i, line in enumerate(clean_lines)] if ai_fatigue else []
    paths = []
    for index, line in enumerate(clean_lines):
        path = dest / f"idea-{index + 1:02d}.jpg"
        prev_b = buckets[index - 1] if ai_fatigue and index > 0 else None
        cur_b = buckets[index] if ai_fatigue else None
        _frame(title, line, index, len(clean_lines), ai_fatigue=ai_fatigue, bucket=cur_b, prev_bucket=prev_b).save(
            path, "JPEG", quality=92, subsampling=0, optimize=True)
        paths.append(path)
    return paths
