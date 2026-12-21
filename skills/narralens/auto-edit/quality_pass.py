"""NL-022 增量质量诊断：只读已授权索引与本地缩略图，输出 OUT/quality.json。

范围与约束：
- 不改筛选结果、缩略图和原片，不调用 screen_media.scan / probe，不写 selection.json。
- 相似、重复与同名关联只用本地已有缩略图 OUT/<ref>.jpg；照片 EXIF 方向与比例用 PIL 读原片文件头。
- 可用且 >45 秒的视频按时长有限补采内部异常，异常点局部加密，并估计抖动与遮挡风险。
- ffmpeg 限时抽检音频静音与削波；单线程（cv2 与 ffmpeg 均限 1 线程）。
- 按签名复用 OUT/quality-cache.json；--quick 只做全部缩略图与照片关联，不碰视频与音频。
- 拒绝（未授权、坏行）与不可测（缺缩略图、超时、预算）逐条在 note / confidence 注明。
"""
import argparse
import array
import hashlib
import json
import math
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from screen_media import OUT, SRC, fingerprint, read  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

cv2.setNumThreads(1)

TOOL_VERSION = 'quality-pass@1'
KEYS = ('food', 'travel')
REF_RE = re.compile(r'(food|travel)-[0-9]+')
PHOTO_SUFFIXES = ('.jpeg', '.jpg', '.png', '.webp','.mpo')
USABLE_STATUS = ('keep', 'review')

LONG_VIDEO_MIN = 45.0          # 仅超过该时长的可用视频做内部补采
BASE_SAMPLES_MIN, BASE_SAMPLES_MAX = 6, 16
BASE_SAMPLE_SPAN = 8.0         # 每 8 秒一个基础采样点
REFINE_PER_ANOMALY = 4         # 异常点两侧加密点数
REFINE_CAP_FACTOR = 2          # 加密总量上限 = 基础点数 × 2

BLACK_MEAN, BLACK_STD = 16.0, 10.0
WHITE_MEAN = 240.0
OCC_RATIO = 0.6                # 均匀块占比阈值（遮挡/贴镜）
OCC_BLOCK_STD = 4.0
BLUR_ABS, BLUR_REL, BLUR_MEDIAN_MIN = 4.0, 0.3, 15.0
FREEZE_MOTION = 0.12           # 相邻帧平均绝对差低于此视为静止
SHAKE_SHIFT = 0.02             # 全局位移占画面宽度比例
SHAKE_RESP = 0.15              # 相位相关响应下限，低于此不判为全局抖动
SHAKE_REVERSALS = 3

AUDIO_RATE = 16000
AUDIO_WINDOW = 0.5
AUDIO_CHUNK = 4.0            # 单段时长
AUDIO_CHUNKS_MAX = 6         # 跨区间均匀抽检段数上限（合计 24 秒）
AUDIO_SILENCE_RMS = 60.0
AUDIO_CLIP_LEVEL = 32700
AUDIO_CLIP_MIN_SAMPLES = 8
AUDIO_SILENT_RATIO = 0.25
AUDIO_SILENT_RUN = 2.0

PHOTO_DUP, PHOTO_SIM = 4, 10
VIDEO_DUP, VIDEO_SIM = 5, 10
CROSS_SIM = 6
RELATED_CAP = 12

PER_VIDEO_BUDGET_S = 30.0
PER_AUDIO_TIMEOUT_S = 15.0
TOTAL_BUDGET_S = 900.0

REASON_FLAGS = {
    'BLACK': 'INTERNAL_BLACK',
    'WHITE': 'INTERNAL_WHITE',
    'BLUR': 'INTERNAL_BLUR',
    'FREEZE': 'FREEZE',
    'OCCLUSION': 'OCCLUSION_RISK',
    'SHAKE': 'SHAKE_RISK',
}


# ---------------------------------------------------------------- 基础工具

def dump(path, data):
    """原子写 JSON，不产生半截文件。"""
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=1))
    tmp.replace(path)


def hamming(a, b):
    return bin(int(a, 16) ^ int(b, 16)).count('1')


def dhash(img):
    """8x8 差值哈希，返回 16 位十六进制。"""
    small = img.convert('L').resize((9, 8), getattr(Image, 'Resampling', Image).BILINEAR)
    px = small.load()
    bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (1 if px[x, y] > px[x + 1, y] else 0)
    return format(bits, '016x')


def tile_distance(hashes_a, hashes_b):
    """按位置对齐比较；长度不同只比公共前缀。"""
    n = min(len(hashes_a), len(hashes_b))
    if n == 0:
        return 64.0
    return sum(hamming(hashes_a[i], hashes_b[i]) for i in range(n)) / n


def load_thumb(path, image):
    """读取缩略图；视频缩略图是三联条，照片是单幅。"""
    with Image.open(path) as im:
        if im.format not in ('JPEG', 'PNG', 'WEBP'):
            raise ValueError('unsupported thumbnail format')
        width, height = im.size
        if width <= 0 or height <= 0 or width * height > 40_000_000:
            raise ValueError('thumbnail size')
        im.load()
        if not image and width % 3 == 0 and width >= 3 * height:
            tiles = [im.crop((i * width // 3, 0, (i + 1) * width // 3, height)) for i in range(3)]
            layout = 'strip'
        else:
            tiles = [im]
            layout = 'photo' if image else 'single'
        hashes = [dhash(tile) for tile in tiles]
    return {
        'hashes': hashes,
        'sha': hashlib.sha256(path.read_bytes()).hexdigest(),
        'width': width,
        'height': height,
        'layout': layout,
    }


def photo_exif(path):
    """只读文件头取 EXIF 方向与原始/显示比例，不解码像素。"""
    with Image.open(path) as im:
        width, height = im.size
        try:
            raw = im.getexif().get(274)
        except Exception:
            raw = None
    if isinstance(raw, bool):
        raw = None
    if isinstance(raw, str) and raw.isdigit():
        raw = int(raw)
    orientation = raw if isinstance(raw, int) else None
    rotated = orientation in (5, 6, 7, 8)
    disp_w, disp_h = (height, width) if rotated else (width, height)
    return {
        'width': width,
        'height': height,
        'orientation': orientation,
        'rotated': rotated,
        'display_width': disp_w,
        'display_height': disp_h,
        'aspect': round(disp_w / disp_h, 4) if disp_h else None,
    }


# ---------------------------------------------------------------- 纯函数诊断

def classify(samples):
    """按采样指标给每点一个异常原因（'' 表示正常），并返回片段级估计。

    采样点须按 t 升序。相邻两点都满足条件才认定 FREEZE / SHAKE，避免单点噪声。
    """
    n = len(samples)
    sharps = [s['sharp'] for s in samples]
    median_sharp = statistics.median(sharps) if sharps else 0.0
    reasons = [''] * n
    for i, s in enumerate(samples):
        if s['mean'] < BLACK_MEAN and s['std'] < BLACK_STD:
            reasons[i] = 'BLACK'
        elif s['mean'] > WHITE_MEAN and s['std'] < BLACK_STD:
            reasons[i] = 'WHITE'
        elif s['occ'] >= OCC_RATIO:
            reasons[i] = 'OCCLUSION'
        elif median_sharp > BLUR_MEDIAN_MIN and s['sharp'] < max(BLUR_ABS, BLUR_REL * median_sharp):
            reasons[i] = 'BLUR'

    low = [s['motion'] is not None and s['motion'] < FREEZE_MOTION for s in samples]
    shake = [s['shift'] is not None and s['shift'] > SHAKE_SHIFT and s['resp'] > SHAKE_RESP
             for s in samples]
    for i in range(n):
        if reasons[i]:
            continue
        if low[i] and ((i > 0 and low[i - 1]) or (i < n - 1 and low[i + 1])):
            reasons[i] = 'FREEZE'
        elif shake[i] and ((i > 0 and shake[i - 1]) or (i < n - 1 and shake[i + 1])):
            reasons[i] = 'SHAKE'

    pairs = sum(1 for s in samples if s['motion'] is not None)
    reversals = 0
    for i in range(n - 1):
        for axis in ('dx', 'dy'):
            a, b = samples[i][axis], samples[i + 1][axis]
            if a is None or b is None:
                continue
            if abs(a) > 1.0 and abs(b) > 1.0 and a * b < 0:
                reversals += 1
    stats = {
        'median_sharp': round(median_sharp, 2),
        'pairs': pairs,
        'static_ratio': round(sum(low) / pairs, 3) if pairs else None,
        'shake_samples': sum(shake),
        'reversals': reversals,
    }
    return reasons, stats


def build_intervals(samples, reasons, start, end):
    """连续同原因采样点合成区间，边界取相邻采样中点（与筛选口径一致）。"""
    out = []
    n = len(samples)
    i = 0
    while i < n:
        if not reasons[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and reasons[j + 1] == reasons[i]:
            j += 1
        lo = start if i == 0 else (samples[i - 1]['t'] + samples[i]['t']) / 2
        hi = end if j == n - 1 else (samples[j]['t'] + samples[j + 1]['t']) / 2
        lo, hi = max(start, lo), min(end, hi)
        if hi - lo < 0.05:
            hi = min(end, lo + 0.05)
        if hi > lo:
            out.append({'start': round(lo, 3), 'end': round(hi, 3), 'reason': reasons[i]})
        i = j + 1
    return out


def shake_risk(stats):
    if not stats['pairs']:
        return False
    return stats['shake_samples'] >= max(2, 0.3 * stats['pairs']) or stats['reversals'] >= SHAKE_REVERSALS


# ---------------------------------------------------------------- 视频补采

class _Reader:
    def __init__(self, cap):
        self.cap = cap
        self.fresh = True

    def grab(self, t):
        if not self.fresh or t > 0:
            if not self.cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0):
                return None
        self.fresh = False
        ok, frame = self.cap.read()
        if not ok or frame is None:
            return None
        small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
        return cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)


def _measure_pair(reader, t, delta, start, end):
    a = reader.grab(t)
    if a is None:
        return None
    b = None
    if t + delta <= end:
        b = reader.grab(t + delta)
    elif t - delta >= start:
        b = reader.grab(t - delta)
    blocks = a.reshape(6, 30, 8, 40)
    sample = {
        't': round(t, 3),
        'mean': round(float(a.mean()), 2),
        'std': round(float(a.std()), 2),
        'sharp': round(float(cv2.Laplacian(a, cv2.CV_64F).var()), 2),
        'occ': round(float((blocks.std(axis=(1, 3)) < OCC_BLOCK_STD).mean()), 3),
        'motion': None, 'dx': None, 'dy': None, 'resp': None, 'shift': None,
    }
    if b is not None:
        window = cv2.createHanningWindow((320, 180), cv2.CV_32F)
        (dx, dy), resp = cv2.phaseCorrelate(a.astype(np.float32), b.astype(np.float32), window)
        sample['motion'] = round(float(np.abs(a.astype(np.int16) - b.astype(np.int16)).mean()), 3)
        sample['dx'], sample['dy'] = round(float(dx), 3), round(float(dy), 3)
        sample['resp'] = round(float(resp), 3)
        sample['shift'] = round(math.hypot(dx, dy) / 320.0, 4)
    return sample


def sample_video(path, start, end, budget_s):
    """在 [start, end] 内有限补采内部异常；异常点局部加密；超时标记 partial。"""
    began = time.monotonic()
    cap = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 1])
    if not cap.isOpened():
        raise ValueError('cannot open video')
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0:
            raise ValueError('fps')
        span = end - start
        base_n = max(BASE_SAMPLES_MIN, min(BASE_SAMPLES_MAX, round(span / BASE_SAMPLE_SPAN)))
        step = span / base_n
        delta = min(0.25, max(0.1, 3.0 / fps))
        reader = _Reader(cap)
        partial = False
        samples = []
        for i in range(base_n):
            if time.monotonic() - began > budget_s:
                partial = True
                break
            s = _measure_pair(reader, start + step * (i + 0.5), delta, start, end)
            if s:
                samples.append(s)
        if not partial and samples:
            reasons, _ = classify(samples)
            known = {s['t'] for s in samples}
            extra = set()
            for s, reason in zip(samples, reasons):
                if not reason:
                    continue
                for k in range(1, REFINE_PER_ANOMALY // 2 + 1):
                    for sign in (-1, 1):
                        t = round(s['t'] + sign * k * step / (REFINE_PER_ANOMALY // 2), 3)
                        if start <= t <= end and t not in known:
                            extra.add(t)
            for t in sorted(extra)[: base_n * REFINE_CAP_FACTOR]:
                if time.monotonic() - began > budget_s:
                    partial = True
                    break
                s = _measure_pair(reader, t, delta, start, end)
                if s:
                    samples.append(s)
        samples.sort(key=lambda s: s['t'])
        reasons, stats = classify(samples)
        intervals = build_intervals(samples, reasons, start, end)
        flags = {REASON_FLAGS[r] for r in reasons if r}
        if shake_risk(stats):
            flags.add('SHAKE_RISK')
        if partial:
            flags.add('BUDGET_TRUNCATED')
        return {
            'range': [round(start, 3), round(end, 3)],
            'samples': len(samples),
            'base_samples': base_n,
            'intervals': intervals,
            'flags': sorted(flags),
            'stats': stats,
            'partial': partial,
            'seconds': round(time.monotonic() - began, 3),
        }
    finally:
        cap.release()


# ---------------------------------------------------------------- 音频抽检

def _audio_windows(data, chunk_start):
    win = int(AUDIO_RATE * AUDIO_WINDOW)
    windows = []
    for i in range(0, len(data) - win + 1, win):
        seg = data[i:i + win]
        peak = max(max(seg), -min(seg))
        rms = math.sqrt(sum(v * v for v in seg) / win)
        windows.append({'t': round(chunk_start + i / AUDIO_RATE, 3), 'peak': peak, 'rms': round(rms, 2)})
    return windows


def _audio_intervals(windows, reason, predicate):
    out = []
    run = None
    for w in windows:
        if predicate(w):
            if run is None:
                run = [w['t'], w['t'] + AUDIO_WINDOW]
            else:
                run[1] = w['t'] + AUDIO_WINDOW
        elif run is not None:
            out.append({'start': round(run[0], 3), 'end': round(run[1], 3), 'reason': reason})
            run = None
    if run is not None:
        out.append({'start': round(run[0], 3), 'end': round(run[1], 3), 'reason': reason})
    return out


def _audio_chunks(start, end):
    """短片整段抽检；长片在区间内均匀取段，避免只看首尾。"""
    span = end - start
    if span <= AUDIO_CHUNK * AUDIO_CHUNKS_MAX:
        return [(start, span)]
    step = span / AUDIO_CHUNKS_MAX
    return [(start + step * (i + 0.5) - AUDIO_CHUNK / 2, AUDIO_CHUNK)
            for i in range(AUDIO_CHUNKS_MAX)]


def audio_probe(path, start, end, timeout_s):
    """限时抽检音频静音与削波；不可测时返回 error 并保留已测部分。"""
    span = end - start
    if not math.isfinite(span) or span <= 0:
        return {'error': 'empty range', 'chunks': []}
    chunks = _audio_chunks(start, end)
    result = {'chunks': [], 'absent': False, 'error': None, 'partial': False}
    windows, per_chunk, clipped_total, peak_all = [], [], 0, 0
    for chunk_start, chunk_dur in chunks:
        cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-threads', '1',
               '-ss', f'{chunk_start:.3f}', '-t', f'{chunk_dur:.3f}', '-i', str(path),
               '-vn', '-map', '0:a:0', '-ac', '1', '-ar', str(AUDIO_RATE), '-f', 's16le', '-']
        try:
            proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout_s)
        except FileNotFoundError:
            result['error'] = 'ffmpeg unavailable'
            break
        except subprocess.TimeoutExpired:
            result['error'] = 'ffmpeg timeout'
            result['partial'] = True
            break
        err = proc.stderr.decode('utf-8', 'replace').lower()
        if proc.returncode != 0 or not proc.stdout:
            if 'does not contain any stream' in err or 'stream specifier' in err or not proc.stdout:
                result['absent'] = True
            else:
                result['error'] = 'ffmpeg failed'
            break
        data = array.array('h')
        data.frombytes(proc.stdout[: len(proc.stdout) // 2 * 2])
        if sys.byteorder == 'big':
            data.byteswap()
        chunk_windows = _audio_windows(data, chunk_start)
        clipped = sum(1 for v in data if abs(v) >= AUDIO_CLIP_LEVEL)
        peak_all = max(peak_all, max(max(data), -min(data)))
        clipped_total += clipped
        windows.extend(chunk_windows)
        per_chunk.append(chunk_windows)
        result['chunks'].append({'start': round(chunk_start, 3), 'duration': round(chunk_dur, 3),
                                 'windows': len(chunk_windows), 'clipped': clipped})
    if result['absent'] or result['error']:
        result['intervals'] = []
        result['flags'] = ['AUDIO_ABSENT'] if result['absent'] else ['AUDIO_UNMEASURED']
        if result['partial']:
            result['flags'].append('AUDIO_PARTIAL')
        return result
    if not windows:
        result['error'] = 'audio too short to analyze'
        result['intervals'] = []
        result['flags'] = ['AUDIO_UNMEASURED']
        return result
    silent = [w for w in windows if w['rms'] < AUDIO_SILENCE_RMS]
    longest = 0.0
    intervals = []
    for chunk_windows in per_chunk:  # 逐段成区间，不跨未抽检的空档
        run = 0
        for w in chunk_windows:
            run = run + 1 if w['rms'] < AUDIO_SILENCE_RMS else 0
            longest = max(longest, run * AUDIO_WINDOW)
        intervals += _audio_intervals(chunk_windows, 'SILENCE',
                                      lambda w: w['rms'] < AUDIO_SILENCE_RMS)
        intervals += _audio_intervals(chunk_windows, 'CLIPPING',
                                      lambda w: w['peak'] >= AUDIO_CLIP_LEVEL)
    flags = []
    silent_ratio = len(silent) / len(windows)
    if silent_ratio >= AUDIO_SILENT_RATIO or longest >= AUDIO_SILENT_RUN:
        flags.append('AUDIO_SILENT')
    if clipped_total >= AUDIO_CLIP_MIN_SAMPLES:
        flags.append('AUDIO_CLIPPING')
    if result['partial']:
        flags.append('AUDIO_PARTIAL')
    result.update({
        'intervals': sorted(intervals, key=lambda x: (x['start'], x['reason'])),
        'flags': sorted(set(flags)),
        'windows': len(windows),
        'silent_ratio': round(silent_ratio, 3),
        'longest_silence': round(longest, 3),
        'clipped_samples': clipped_total,
        'peak': peak_all,
        'coverage': [round(chunks[0][0], 3), round(chunks[-1][0] + chunks[-1][1], 3)],
        'sampled_seconds': round(sum(d for _, d in chunks), 3),
    })
    return result


# ---------------------------------------------------------------- 单条诊断

def _blank(sig, mode):
    return {'signature': sig, 'mode': mode, 'basis': [], 'flags': [], 'intervals': [], 'notes': [],
            'thumb': None, 'exif': None, 'video': None, 'audio': None, 'partial': False,
            'rejected': False, 'meta': {}, 'range': None}


def _stat(path):
    if path is None:
        return None
    try:
        st = path.stat()
    except OSError:
        return None
    return [st.st_size, st.st_mtime_ns]


def make_signature(ref, key, row, sel, thumb_path, src_path):
    payload = {
        'v': TOOL_VERSION, 'ref': ref, 'key': key,
        'id': str(row.get('id')), 'path': str(row.get('path')),
        'sample': row.get('sample'), 'size': row.get('size'), 'duration': row.get('duration'),
        'status': (sel or {}).get('status'), 'start': (sel or {}).get('start'),
        'end': (sel or {}).get('end'), 'image': (sel or {}).get('image'),
        'thumb': _stat(thumb_path), 'src': _stat(src_path),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _num(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def collect(ref, key, row, sel, root, out, quick, sig):
    """单条素材诊断；拒绝或不可测都写入 flags / notes，不抛异常。"""
    m = _blank(sig, 'quick' if quick else 'full')
    m['meta'] = {'key': key}
    if not isinstance(row, dict) or not all(k in row for k in ('id', 'path', 'duration', 'size', 'sample')):
        m.update(rejected=True, flags=['REJECTED_INVALID_ROW'],
                 notes=['row missing required fields'])
        return m
    if not REF_RE.fullmatch(ref):
        m.update(rejected=True, flags=['REJECTED_INVALID_REF'], notes=['ref does not match collection-id'])
        return m
    try:
        path = Path(row['path']).resolve()
    except (TypeError, ValueError, OSError):
        m.update(rejected=True, flags=['REJECTED_INVALID_ROW'], notes=['path is not resolvable'])
        return m
    if not path.is_relative_to(root):
        m.update(rejected=True, flags=['REJECTED_UNAUTHORIZED'],
                 notes=['path outside authorized root; nothing read'])
        return m

    suffix = path.suffix.lower()
    image = sel.get('image') if isinstance(sel, dict) and isinstance(sel.get('image'), bool) else \
        suffix in PHOTO_SUFFIXES
    if isinstance(sel, dict) and isinstance(sel.get('image'), bool) and \
            sel['image'] != (suffix in PHOTO_SUFFIXES):
        m['flags'].append('SELECTION_IMAGE_MISMATCH')
        m['notes'].append('selection image flag disagrees with file suffix')
    m['meta'].update(image=image, sample=row.get('sample'), stem=path.stem.lower(),
                     path=str(path), suffix=suffix)

    if not isinstance(sel, dict):
        m['flags'].append('SELECTION_MISSING')
        m['notes'].append('no selection entry; source sampling skipped')
        status, start, end = None, 0.0, None
    else:
        status = sel.get('status')
        if sel.get('sample') is not None and sel.get('sample') != row.get('sample'):
            m['flags'].append('SELECTION_STALE')
            m['notes'].append('selection sample differs from index row; source sampling skipped')
            status = None
        start, end = _num(sel.get('start')), _num(sel.get('end'))

    duration = _num(row.get('duration'))
    if duration is None or duration <= 0:
        if not image:
            m['flags'].append('DURATION_INVALID')
            m['notes'].append('row duration unusable; source sampling skipped')
            status = None
        duration = None
    if not image:
        if start is None or end is None or duration is None or not (0 <= start < end <= duration):
            if isinstance(sel, dict) and (start is not None or end is not None):
                m['flags'].append('SELECTION_RANGE_INVALID')
                m['notes'].append('selection range invalid; fell back to full duration')
            start, end = 0.0, (duration if duration is not None else 0.0)
        m['range'] = [round(start, 3), round(end, 3)] if duration is not None else None
    usable = status in USABLE_STATUS and duration is not None

    # 缩略图：相似/重复/同名关联的唯一依据
    thumb_path = out / (ref + '.jpg')
    if not thumb_path.exists():
        m['flags'].append('THUMBNAIL_MISSING')
        m['notes'].append('no local thumbnail; similarity and duplicates unmeasured')
    else:
        try:
            m['thumb'] = load_thumb(thumb_path, image)
            m['basis'].append('thumbnail')
        except (OSError, ValueError, Image.DecompressionBombError) as exc:
            m['flags'].append('THUMBNAIL_UNREADABLE')
            m['notes'].append('thumbnail unreadable: %s' % type(exc).__name__)

    source_ok = False
    if path.exists():
        try:
            source_ok = path.stat().st_size == row.get('size')
        except OSError:
            source_ok = False
        if not source_ok:
            m['flags'].append('SOURCE_CHANGED')
            m['notes'].append('source size differs from index row; source not read')
    else:
        m['flags'].append('SOURCE_MISSING')
        m['notes'].append('source file not present; source measures unmeasured')

    # 照片：EXIF 方向与比例（只读文件头）
    if image and source_ok:
        try:
            m['exif'] = photo_exif(path)
            m['basis'].append('exif')
            if m['exif']['rotated']:
                m['flags'].append('EXIF_ROTATED')
            if m['exif']['orientation'] is not None and not 1 <= m['exif']['orientation'] <= 8:
                m['flags'].append('EXIF_ORIENTATION_INVALID')
                m['notes'].append('EXIF orientation outside 1-8')
            if m['thumb'] and m['exif']['aspect']:
                thumb_aspect = m['thumb']['width'] / m['thumb']['height']
                if abs(thumb_aspect - m['exif']['aspect']) / m['exif']['aspect'] > 0.08:
                    m['flags'].append('THUMBNAIL_ASPECT_MISMATCH')
                    m['notes'].append('thumbnail aspect differs from display aspect')
        except (OSError, ValueError, Image.DecompressionBombError) as exc:
            m['flags'].append('EXIF_UNMEASURED')
            m['notes'].append('EXIF unreadable: %s' % type(exc).__name__)
    elif image and path.exists() and not source_ok:
        m['flags'].append('EXIF_UNMEASURED')

    if quick or not usable or image:
        if not quick and not image and duration is not None and duration > LONG_VIDEO_MIN and not usable:
            m['flags'].append('LONG_VIDEO_UNSAMPLED')
            m['notes'].append('long video not usable in selection; internal sampling skipped')
        if quick and not image and duration is not None and duration > LONG_VIDEO_MIN:
            m['flags'].append('LONG_VIDEO_UNSAMPLED')
            m['notes'].append('quick mode: internal sampling skipped')
        return m

    # 源文件校验后才做补采与音频抽检
    if not source_ok:
        if duration > LONG_VIDEO_MIN:
            m['flags'].append('LONG_VIDEO_UNSAMPLED')
        m['flags'].append('AUDIO_UNMEASURED')
        m['notes'].append('source unavailable or changed; video and audio unmeasured')
        return m
    try:
        if fingerprint(path) != row.get('sample'):
            m['flags'].append('SOURCE_CHANGED')
            m['notes'].append('source fingerprint differs from index row; video and audio unmeasured')
            if duration > LONG_VIDEO_MIN:
                m['flags'].append('LONG_VIDEO_UNSAMPLED')
            m['flags'].append('AUDIO_UNMEASURED')
            return m
    except OSError as exc:
        m['flags'].append('SOURCE_UNREADABLE')
        m['notes'].append('source unreadable: %s' % type(exc).__name__)
        m['flags'].append('AUDIO_UNMEASURED')
        return m

    if duration > LONG_VIDEO_MIN:
        try:
            m['video'] = sample_video(path, start, end, PER_VIDEO_BUDGET_S)
            m['basis'].append('video')
            m['flags'].extend(m['video']['flags'])
            m['intervals'].extend(m['video']['intervals'])
            if m['video']['partial']:
                m['partial'] = True
                m['notes'].append('internal sampling hit per-video time budget; coverage partial')
        except (ValueError, OSError, cv2.error) as exc:
            m['flags'].append('VIDEO_UNMEASURED')
            m['notes'].append('internal sampling failed: %s' % type(exc).__name__)

    audio = audio_probe(path, start, end, PER_AUDIO_TIMEOUT_S)
    m['audio'] = audio
    if audio.get('error'):
        m['notes'].append('audio unmeasured: %s' % audio['error'])
    else:
        m['basis'].append('audio')
    m['flags'].extend(audio.get('flags', []))
    m['intervals'].extend(audio.get('intervals', []))
    if audio.get('partial'):
        m['partial'] = True
    sampled = audio.get('sampled_seconds')
    if sampled is not None and m['range'] and sampled < (m['range'][1] - m['range'][0]) - 0.01:
        m['notes'].append('audio spot check covers %.1fs of %.1fs; gaps unmeasured'
                          % (sampled, m['range'][1] - m['range'][0]))
    return m


# ---------------------------------------------------------------- 跨素材关联

def relate(measures):
    """只用缩略图哈希、索引签名与文件名做重复/相似/同名关联；同组合内比较。"""
    flags = {ref: set() for ref in measures}
    related = {ref: set() for ref in measures}
    notes = {ref: [] for ref in measures}

    def link(a, b):
        related[a].add(b)
        related[b].add(a)

    by_key = {}
    for ref, m in measures.items():
        if m['rejected'] or not m['thumb']:
            continue
        by_key.setdefault(m['meta'].get('key'), []).append(ref)

    for refs in by_key.values():
        # 缩略图字节一致
        groups = {}
        for ref in refs:
            groups.setdefault(measures[ref]['thumb']['sha'], []).append(ref)
        for members in groups.values():
            if len(members) > 1:
                for a in members:
                    flags[a].add('DUPLICATE_THUMBNAIL')
                    for b in members:
                        if a != b:
                            related[a].add(b)
        # 索引签名一致（同源文件）
        groups = {}
        for ref in refs:
            sample = measures[ref]['meta'].get('sample')
            if sample:
                groups.setdefault(sample, []).append(ref)
        for members in groups.values():
            if len(members) > 1:
                for a in members:
                    flags[a].add('DUPLICATE_SOURCE')
                    for b in members:
                        if a != b:
                            related[a].add(b)

        videos = {}
        for ref in refs:
            meta = measures[ref]['meta']
            if not meta.get('image') and meta.get('suffix') == '.mp4':
                videos.setdefault(meta['stem'], []).append(ref)
        for ref in refs:
            meta = measures[ref]['meta']
            if not meta.get('image'):
                continue
            matches = videos.get(meta['stem'], [])
            if matches:
                flags[ref].add('SAME_NAME_PAIR')
                for v in matches:
                    related[ref].add(v)
                    flags[v].add('SAME_NAME_PAIR')
                    related[v].add(ref)
                if len(matches) > 1:
                    flags[ref].add('SAME_NAME_AMBIGUOUS')
                    notes[ref].append('photo stem matches %d videos' % len(matches))

        pairs = []
        for i, a in enumerate(refs):
            for b in refs[i + 1:]:
                ma, mb = measures[a], measures[b]
                ia, ib = ma['meta'].get('image'), mb['meta'].get('image')
                ha, hb = ma['thumb']['hashes'], mb['thumb']['hashes']
                if ia and ib:
                    d, kind = hamming(ha[0], hb[0]), 'PHOTO'
                elif not ia and not ib:
                    d, kind = tile_distance(ha, hb), 'VIDEO'
                else:
                    other = hb if ia else ha
                    mine = ha if ia else hb
                    d, kind = min(hamming(h, mine[0]) for h in other), 'CROSS'
                pairs.append((d, a, b, kind))
        for d, a, b, kind in sorted(pairs):
            if kind == 'PHOTO':
                code = 'NEAR_DUPLICATE' if d <= PHOTO_DUP else ('SIMILAR' if d <= PHOTO_SIM else None)
            elif kind == 'VIDEO':
                code = 'NEAR_DUPLICATE' if d <= VIDEO_DUP else ('SIMILAR' if d <= VIDEO_SIM else None)
            else:
                code = 'CROSS_TYPE_SIMILAR' if d <= CROSS_SIM else None
            if not code:
                continue
            for ref in (a, b):
                flags[ref].add(code)
                related[ref].add(b if ref == a else a)

    for ref in measures:
        if len(related[ref]) > RELATED_CAP:
            keep = sorted(related[ref])[:RELATED_CAP]
            notes[ref].append('related list capped at %d of %d' % (RELATED_CAP, len(related[ref])))
            related[ref] = set(keep)
    return flags, related, notes


# ---------------------------------------------------------------- 输出

def confidence_of(m, quick):
    if m['rejected']:
        return 'rejected'
    basis = set(m['basis'])
    if not basis:
        return 'unmeasured'
    if m['partial']:
        return 'low' if 'thumbnail' in basis else 'unmeasured'
    expected = {'thumbnail'}
    if m['meta'].get('image'):
        expected.add('exif')
    elif not quick:
        if m['range'] and m['range'][1] - m['range'][0] > LONG_VIDEO_MIN:
            expected.add('video')
        expected.add('audio')
    level = 'high' if expected <= basis else ('medium' if len(basis) > 1 else 'low')
    if quick and level == 'high':
        level = 'medium'
    return level


def build_entry(ref, m, rel_flags, rel_related, rel_notes, quick):
    flags = sorted(set(m['flags']) | set(rel_flags))
    intervals = sorted(m['intervals'], key=lambda x: (x['start'], x['end'], x['reason']))
    notes = list(m['notes']) + list(rel_notes)
    measured = {}
    if m['thumb']:
        measured['thumbnail'] = {'width': m['thumb']['width'], 'height': m['thumb']['height'],
                                 'layout': m['thumb']['layout']}
    if m['exif']:
        measured['photo'] = {k: m['exif'][k] for k in
                             ('width', 'height', 'orientation', 'rotated', 'display_width',
                              'display_height', 'aspect')}
    if m['video']:
        measured['video'] = {'range': m['video']['range'], 'samples': m['video']['samples'],
                             'base_samples': m['video']['base_samples'], 'stats': m['video']['stats']}
    if m['audio']:
        audio = m['audio']
        measured['audio'] = {k: audio[k] for k in
                             ('coverage', 'windows', 'silent_ratio', 'longest_silence',
                              'clipped_samples', 'peak', 'absent', 'error') if k in audio}
    return {
        'flags': flags,
        'intervals': intervals,
        'related': sorted(rel_related),
        'confidence': confidence_of(m, quick),
        'note': '; '.join(notes),
        'basis': sorted(m['basis']),
        'mode': m['mode'],
        'signature': m['signature'],
        'range': m['range'],
        'measured': measured,
    }


def run(limit=None, quick=False, src=None, out=None):
    """增量诊断：命中缓存直接复用，未命中按预算补测，写 OUT/quality.json 与缓存。"""
    src = Path(src) if src else SRC
    out = Path(out) if out else OUT
    mode = 'quick' if quick else 'full'
    began = time.monotonic()
    out.mkdir(parents=True, exist_ok=True)
    meta = read(src / 'metadata-sample.json')
    roots = {k: Path(meta[k]['root']).resolve(strict=True) for k in KEYS if k in meta}
    selection_path = out / 'selection.json'
    selection = read(selection_path) if selection_path.exists() else {}
    if not isinstance(selection, dict):
        selection = {}
    cache_path = out / 'quality-cache.json'
    cache = read(cache_path) if cache_path.exists() else {}
    if not isinstance(cache, dict):
        cache = {}

    measures, new_cache = {}, {}
    processed = cached = deferred = rejected = 0
    skipped_keys = []
    for key in KEYS:
        rows_path = src / (key + '.json')
        if key not in roots or not rows_path.exists():
            skipped_keys.append(key)
            continue
        for row in read(rows_path):
            ref = '%s-%s' % (key, row.get('id') if isinstance(row, dict) else '?')
            sel = selection.get(ref)
            thumb_path = out / (ref + '.jpg')
            src_path = None
            if isinstance(row, dict) and isinstance(row.get('path'), str):
                try:
                    candidate = Path(row['path']).resolve()
                    src_path = candidate if candidate.is_relative_to(roots[key]) else None
                except (ValueError, OSError):
                    src_path = None
            sig = make_signature(ref, key, row if isinstance(row, dict) else {}, sel, thumb_path, src_path)
            hit = cache.get(ref)
            if isinstance(hit, dict) and hit.get('signature') == sig and not hit.get('partial') \
                    and hit.get('mode') in (mode, 'full') and isinstance(hit.get('measure'), dict):
                measures[ref] = hit['measure']
                new_cache[ref] = hit
                cached += 1
                continue
            if (limit is not None and processed >= limit) or \
                    (not quick and time.monotonic() - began > TOTAL_BUDGET_S):
                m = _blank(sig, mode)
                m['flags'] = ['DEFERRED']
                m['notes'] = ['not processed this run (--limit or time budget); no measurement']
                measures[ref] = m
                deferred += 1
                continue
            m = collect(ref, key, row, sel, roots[key], out, quick, sig)
            measures[ref] = m
            processed += 1
            if m['rejected']:
                rejected += 1
            if not m['partial']:
                new_cache[ref] = {'signature': sig, 'mode': mode, 'measure': m}

    rel_flags, rel_related, rel_notes = relate(measures)
    entries = {ref: build_entry(ref, m, rel_flags[ref], rel_related[ref], rel_notes[ref], quick)
               for ref, m in measures.items()}
    dump(out / 'quality.json', entries)
    dump(cache_path, new_cache)

    counts = {}
    for entry in entries.values():
        for code in entry['flags']:
            counts[code] = counts.get(code, 0) + 1
    return {
        'mode': mode,
        'refs': len(entries),
        'processed': processed,
        'cached': cached,
        'deferred': deferred,
        'rejected': rejected,
        'skipped_keys': skipped_keys,
        'flags': dict(sorted(counts.items())),
        'seconds': round(time.monotonic() - began, 3),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description='NL-022 incremental quality diagnosis (read-only on media)')
    parser.add_argument('--limit', type=int, help='max refs newly diagnosed this run')
    parser.add_argument('--quick', action='store_true',
                        help='thumbnails and photo association only; no video or audio sampling')
    args = parser.parse_args(argv)
    if args.limit is not None and args.limit < 0:
        parser.error('--limit must be >= 0')
    print(json.dumps(run(limit=args.limit, quick=args.quick), ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
