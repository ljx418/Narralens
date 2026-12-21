"""NL-029 flow_check：纯函数流程校验，只输出脱敏记录。

前提：base 必须是 style_cut.validate(cut, selection) 返回的 base 片段列表；
本模块不读文件、不写文件、不渲染、不派生，只复核不依赖文件系统的约束：
slot 合法、帧范围、selection keep 与源区间、必留覆盖（含照片）、静音、照片用途。
非法一律抛 ValueError；合法则按成片顺序返回每镜一条脱敏字典，
键固定为 slot / at_frame / frames / mute / photo_style / required。
"""
import math
import re

FPS = 30
PHOTO_STYLES = ('pip', 'full', 'push')
KEYS = ('slot', 'at_frame', 'frames', 'mute', 'photo_style', 'required')
COLLECTION = re.compile(r'[a-z0-9-]+')


def _int(value, name):
    if type(value) is not int:
        raise ValueError('not int: ' + name)
    return value


def _time(value, name):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError('bad time: ' + name)
    return value


def _field(mapping, name, label):
    if name not in mapping:
        raise ValueError('missing ' + label + ' ' + name)
    return mapping[name]


def _kept(selection, ref, image, pattern):
    """selection 中该源必须存在、状态 keep、且照片/视频标记与用法一致。"""
    if type(ref) is not str or not pattern.fullmatch(ref):
        raise ValueError('source id')
    picked = selection.get(ref)
    if not isinstance(picked, dict):
        raise ValueError('unknown source ' + str(ref))
    if picked.get('status') != 'keep' or picked.get('image') is not image:
        raise ValueError('excluded or changed ' + ref)
    if image:
        return picked  # Still images have no source time range.
    _time(_field(picked, 'start', 'selection'), 'selection start ' + ref)
    _time(_field(picked, 'end', 'selection'), 'selection end ' + ref)
    return picked


def check(cut, base, selection):
    """复核 edit 与 selection 的流程约束，返回每镜一条脱敏字典。

    cut 为原 edit 字典，base 为 validate 返回的片段列表，selection 为选集字典。
    at_frame 为该镜在成片中的起始帧；photo_style 无照片时为 None；
    required 表示该镜在主视频中是否必留（主源或所含照片任一必留即为 True）。
    """
    if not isinstance(cut, dict) or not isinstance(base, list) or not isinstance(selection, dict):
        raise ValueError('input shape')
    key = cut.get('collection')
    if type(key) is not str or not COLLECTION.fullmatch(key):
        raise ValueError('collection')
    shots = cut.get('shots')
    if not isinstance(shots, list) or not shots:
        raise ValueError('empty')
    if not base:
        raise ValueError('base')
    pattern = re.compile(re.escape(key) + r'-\d+')
    used = set()
    flow = []
    at = 0
    for shot in shots:
        if not isinstance(shot, dict):
            raise ValueError('shot')
        slot = _int(_field(shot, 'slot', 'shot'), 'slot')
        offset = _int(_field(shot, 'offset', 'shot'), 'offset')
        frames = _int(_field(shot, 'frames', 'shot'), 'frames')
        mute = _field(shot, 'mute', 'shot')
        if type(mute) is not bool:
            raise ValueError('mute switch')
        if not 1 <= slot <= len(base):
            raise ValueError('slot')
        clip = base[slot - 1]
        if not isinstance(clip, dict):
            raise ValueError('base clip')
        total = _int(_field(clip, 'frames', 'base'), 'clip frames')
        start = _time(_field(clip, 'start', 'base'), 'clip start')
        caption = _field(clip, 'caption', 'base')
        if frames <= 0 or offset < 0 or frames + offset > total:
            raise ValueError('proxy range')
        ref = key + '-' + str(_field(clip, 'id', 'base'))
        picked = _kept(selection, ref, False, pattern)
        used.add(ref)
        head = round(start + offset / FPS, 6)
        if head < picked['start'] or round(head + frames / FPS, 6) > picked['end']:
            raise ValueError('trim ' + ref)
        if picked.get('mute') and not mute:
            raise ValueError('mute ' + ref)
        required = bool(picked.get('required'))
        style = None
        photo = shot.get('photo')
        if photo:
            if not isinstance(photo, dict):
                raise ValueError('photo')
            photo_ref = _field(photo, 'ref', 'photo')
            photo_picked = _kept(selection, photo_ref, True, pattern)
            used.add(photo_ref)
            if photo_picked.get('purpose') and photo_picked['purpose'] != photo.get('purpose'):
                raise ValueError('purpose conflict')
            if photo_picked.get('style') and photo_picked['style'] != photo.get('style'):
                raise ValueError('style conflict')
            photo_at = _int(_field(photo, 'at', 'photo'), 'photo at')
            photo_frames = _int(_field(photo, 'frames', 'photo'), 'photo frames')
            purpose = _field(photo, 'purpose', 'photo')
            if photo.get('style') not in PHOTO_STYLES or type(purpose) is not str or not purpose:
                raise ValueError('overlay')
            if not 0 <= photo_at < photo_at + photo_frames <= frames or caption:
                raise ValueError('overlay')
            style = photo['style']
            required = required or bool(photo_picked.get('required'))
        flow.append(dict(slot=slot, at_frame=at, frames=frames, mute=mute,
                         photo_style=style, required=required))
        at += frames
    prefix = key + '-'
    missing = sorted(ref for ref, picked in selection.items()
                     if type(ref) is str and ref.startswith(prefix)
                     and isinstance(picked, dict) and picked.get('required') and ref not in used)
    if missing:
        raise ValueError('required ' + str(missing))
    return flow
