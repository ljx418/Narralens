"""观点代表段的离线纸张风分镜静态图。

draw(dest, title, lines) 按用户文案逐条绘制 1920x1080 横版静态图，供已有 OpenFilm 当照片使用。
只依赖 Pillow 与本机字体：不调用模型、不联网、不渲染视频、不读写 var 或私人资料，
画面文字只有用户给的标题与该条文案，不添加任何数字、日期、来源或图表刻度。
"""
from __future__ import annotations

import math
import os
import random
import zlib
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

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

    def frame(self, inset=56):
        self.d.rectangle([inset, inset, W - inset, H - inset], outline=_rgba(self.colors["ink"], 70),
                         width=2)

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
            if line_h * len(rows) <= bh or size <= min_size:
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


def _frame(title, line, index, total):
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
    paths = []
    for index, line in enumerate(lines):
        path = dest / f"idea-{index + 1:02d}.jpg"
        _frame(title, line.strip(), index, len(lines)).save(
            path, "JPEG", quality=92, subsampling=0, optimize=True)
        paths.append(path)
    return paths
