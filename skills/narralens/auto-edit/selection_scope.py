"""NL-022 取舍的本地纯函数 scope：把一条已通过的取舍换算成导演台可用的帧区间。

    selection_scope.resolve(root, records, selection, collection, file_path)
        -> None 或 {'first': int, 'last': int, 'mute': bool, 'required': bool}

约定
  * first / last 是 30fps 帧号，区间 [first, last)，last 排他。
  * 首尾按 30fps 保守向内取整：first = ceil(start * 30)，last = floor(end * 30)。
    浮点误差只会让区间再窄一帧，绝不会向外多给一帧。
  * 任何一项核不过一律返回 None。调用方必须把 None 当作不可用，不得当作通过。
  * 只做样本摘要初筛：sample 是 head / 中段 / tail 各 64KB 的 sha256，不是整片摘要。
    导出环节必须另验整片摘要；resolve 不提供也不暗示整片保证。
  * mute 只表示 NL-022 是否要求静音，缺省按 True 处理。
    mute=False 不是原声授权：原声是否可用须另行核 audio_origin 与批准区间，
    与本函数无关，本函数也不输出任何原声授权字段。
  * 不读任何索引或私人文件，只碰调用方给出的 root 与 file_path；不改任何入参。

拒绝项（全部返回 None）
  越界、链接、同名、含糊、尺寸或 sample 不匹配、非 keep、空区间、异常字段。
  记录层先整体核一遍：只要有一条记录读不出 id 或 path，就无法证明序号与同名唯一，
  整次调用按不可用处理。
"""
import math
import os
import re
from pathlib import Path

from screen_media import fingerprint

FPS = 30
COLLECTION_RE = re.compile(r'[a-z][a-z0-9]*')
VIDEO_SUFFIX = '.mp4'
SCOPE_KEYS = ('first', 'last', 'mute', 'required')


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _is_bool(value):
    return isinstance(value, bool)


def _is_number(value):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and 0 <= value < 2**53 / FPS and math.isfinite(value))


def _absolute(value):
    """只接受无 NUL 的绝对路径字符串或 Path；其余一律 None。"""
    if isinstance(value, Path):
        text = str(value)
    elif isinstance(value, str):
        text = value
    else:
        return None
    if not text or '\x00' in text:
        return None
    path = Path(text)
    return path if path.is_absolute() else None


def resolve(root, records, selection, collection, file_path):
    """返回导演台可用的帧区间 scope；任何一项核不过返回 None。"""
    if not isinstance(collection, str) or not COLLECTION_RE.fullmatch(collection):
        return None
    if not isinstance(records, list) or not isinstance(selection, dict):
        return None
    root_path = _absolute(root)
    target = _absolute(file_path)
    if root_path is None or target is None:
        return None

    # 记录层整体核验：序号唯一、文件名唯一，否则无法证明目标文件对应哪一条。
    ids, paths, names = [], [], []
    for row in records:
        if not isinstance(row, dict):
            return None
        rid = row.get('id')
        rpath = _absolute(row.get('path'))
        if not _is_int(rid) or rid < 0 or rpath is None:
            return None
        ids.append(rid)
        paths.append(rpath)
        names.append(rpath.name.lower())
    if len(set(ids)) != len(ids) or len(set(names)) != len(names):
        return None

    try:
        root_real = root_path.resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        return None
    if root_path != root_real or not root_real.is_dir():
        return None

    # 越界与链接：目标必须字面上就在 root 之下，root 往下每一级都不是链接。
    if not target.is_relative_to(root_path):
        return None
    probe = root_path
    for part in target.relative_to(root_path).parts:
        if part == '..':
            return None
        probe = probe / part
        try:
            if os.path.islink(probe):
                return None
        except (OSError, RuntimeError, ValueError):
            return None

    try:
        target_real = target.resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        return None
    if not target_real.is_relative_to(root_real) or not target_real.is_file():
        return None
    if target_real.suffix.lower() != VIDEO_SUFFIX:
        return None

    # 含糊：目标必须恰好对应一条记录。
    # Only exact records can bind. Do not stat every neighbouring source for each clip.
    hits = [i for i, p in enumerate(paths) if p == target_real]
    if len(hits) != 1:
        return None
    row = records[hits[0]]

    size = row.get('size')
    sample = row.get('sample')
    duration = row.get('duration')
    if not _is_int(size) or size < 0:
        return None
    if not isinstance(sample, str) or not sample:
        return None
    if not _is_number(duration) or duration <= 0:
        return None

    # 尺寸与样本摘要：只做初筛，导出另验整片摘要。
    try:
        if target_real.stat().st_size != size:
            return None
        if fingerprint(target_real) != sample:
            return None
    except (OSError, RuntimeError, ValueError):
        return None

    entry = selection.get(collection + '-' + str(row['id']))
    if not isinstance(entry, dict):
        return None
    if entry.get('status') != 'keep':
        return None
    if entry.get('sample') != sample:
        return None
    if entry.get('image') is not False:
        return None
    if not _is_number(entry.get('duration')) or entry['duration'] != duration:
        return None

    start = entry.get('start')
    end = entry.get('end')
    if not _is_number(start) or not _is_number(end):
        return None
    if start < 0 or end > duration or start >= end:
        return None

    # mute 缺省按 True：没有记录就按静音处理，绝不因为缺省而放行原声。
    if 'mute' in entry:
        if not _is_bool(entry['mute']):
            return None
        mute = entry['mute']
    else:
        mute = True
    if 'required' in entry:
        if not _is_bool(entry['required']):
            return None
        required = entry['required']
    else:
        required = False

    first = math.ceil(start * FPS)
    last = math.floor(end * FPS)
    if first >= last or last > math.floor(duration * FPS):
        return None
    return {'first': first, 'last': last, 'mute': mute, 'required': required}


def retained_windows(scope, prior):
    """Intersect a freshly resolved scope with a verified prior catalog row.

    Return only usable frame ranges. Never infer audio or portrait grants here.
    Callers must match source identity and independently verify usage rights.
    """
    if not isinstance(scope, dict) or not isinstance(prior, dict):
        return []
    if prior.get('kind') != 'video' or prior.get('status') != 'keep':
        return []
    first, last = scope.get('first'), scope.get('last')
    start, end = prior.get('start'), prior.get('end')
    if not (_is_int(first) and _is_int(last) and 0 <= first < last
            and _is_number(start) and _is_number(end) and start < end):
        return []
    windows = [(max(first, math.ceil(start * FPS)), min(last, math.floor(end * FPS)))]
    avoid = prior.get('avoid', [])
    if not isinstance(avoid, list):
        return []
    for block in avoid:
        if not isinstance(block, (list, tuple)) or len(block) != 2:
            return []
        lo, hi = block
        if not (_is_number(lo) and _is_number(hi) and lo < hi):
            return []
        left, right = math.floor(lo * FPS), math.ceil(hi * FPS)
        windows = [(a,b) for u,v in windows
                   for a,b in ((u,min(v,left)),(max(u,right),v)) if a < b]
    return [(a,b) for a,b in windows if a < b]
