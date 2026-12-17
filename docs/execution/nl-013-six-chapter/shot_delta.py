"""按章比较两个 comparison.json：低清帧、30 秒内重复入点、变动镜头。

只读两个命令行参数给定的 comparison.json，结果 JSON 打到 stdout，不写任何文件。
口径与 compare.py 一致：时间码为分:秒:帧，usage 按 start 平铺整条时间线。
"""
from pathlib import Path
import json, re, sys

FRAMES, TRANSITIONS, FIGURES, CUES, WINDOW = 39095, 5, 14, 454, 900
ROW_KEYS = ('start', 'length', 'height', 'source', 'offset', 'uid', 'shot', 'target')


def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def stamp(n):
    return f'{n // 1800:02}:{n // 30 % 60:02}:{n % 30:02}'


def chapter(shot):
    found = re.search(r'c(\d+)', shot)
    return int(found.group(1)) if found else 0


def ordered(data):
    return sorted(data['usage'], key=lambda row: row['start'])


def key_of(row):
    return (row['source'], row['offset'])


def signature(row):
    return (row['start'], row['length']) + key_of(row) + (row['height'], row['uid'], row['shot'])


def spans(data):
    """target -> [start, end, [signature...], asset]"""
    asset = {item['shot']: item.get('asset') for item in data['timeline']}
    out = {}
    for row in ordered(data):
        entry = out.setdefault(row['target'], [row['start'], row['start'], [], asset.get(row['target'])])
        entry[1] = row['start'] + row['length'] - 1
        entry[2].append(signature(row))
    return out


def validate(label, data, errors):
    missing = [k for k in ('usage', 'timeline', 'transitions', 'scenes', 'cues', 'frame_count') if k not in data]
    if missing:
        errors.append(f'{label} 缺字段 {missing}')
        return
    if data['frame_count'] != FRAMES:
        errors.append(f'{label} 帧数 {data["frame_count"]} ≠ {FRAMES}')
    if len(data['transitions']) != TRANSITIONS:
        errors.append(f'{label} 转场 {len(data["transitions"])} ≠ {TRANSITIONS}')
    if len(data['scenes']) != FIGURES:
        errors.append(f'{label} 图例 {len(data["scenes"])} ≠ {FIGURES}')
    if data['cues'] != CUES:
        errors.append(f'{label} 字幕 {data["cues"]} ≠ {CUES}')
    if len(data['timeline']) != 126 or len(set(x['shot'] for x in data['timeline'])) != 126:
        errors.append(f'{label} 镜头数不符')
    cursor = 0
    for row in ordered(data):
        if any(k not in row for k in ROW_KEYS):
            errors.append(f'{label} usage 行缺字段 @{row.get("start")}')
            return
        if row['length'] <= 0 or row['start'] != cursor:
            errors.append(f'{label} usage 在 {row["start"]} 处空洞或重叠（应为 {cursor}）')
            break
        cursor = row['start'] + row['length']
    else:
        if cursor != FRAMES:
            errors.append(f'{label} usage 终点 {cursor} ≠ {FRAMES}')
    grouped = {}
    for row in ordered(data):
        grouped.setdefault(row['target'], []).append(row)
    if list(grouped) != [x['shot'] for x in data['timeline']]:
        errors.append(f'{label} 镜头顺序不符')
    for target, items in grouped.items():
        for left, right in zip(items, items[1:]):
            if left['start'] + left['length'] != right['start']:
                errors.append(f'{label} target {target} 段不连续 {left["start"]}+{left["length"]} ≠ {right["start"]}')


def stats(data):
    """章 -> 低清帧、不足 900 帧重复、恰好 900 帧（另计）；重复按时间线跨章连续。"""
    per, last = {}, {}
    for row in ordered(data):
        bucket = per.setdefault(chapter(row['target']), {'低清帧': 0, '重复': 0, '恰好900': 0})
        if row['height'] < 1080:
            bucket['低清帧'] += row['length']
        key = key_of(row)
        if key in last:
            gap = row['start'] - last[key]
            if gap < WINDOW:
                bucket['重复'] += 1
            elif gap == WINDOW:
                bucket['恰好900'] += 1
        last[key] = row['start']
    return per


def changed(old_spans, new_spans):
    out = {}
    for target in sorted(old_spans):
        if old_spans[target][2] != new_spans[target][2] or old_spans[target][3] != new_spans[target][3]:
            start, end = new_spans[target][0], new_spans[target][1]
            out.setdefault(chapter(target), []).append(
                {'镜头': target, '时间码': stamp(start), 'start': start, 'end': end})
    return out


def main(argv):
    if len(argv) != 3:
        print(json.dumps({'错误': ['用法：shot_delta.py 旧comparison.json 新comparison.json']}, ensure_ascii=False))
        return 2
    errors = []
    try:
        old, new = load(argv[1]), load(argv[2])
    except Exception as error:
        print(json.dumps({'错误': [f'读取失败：{error}']}, ensure_ascii=False))
        return 1
    validate('旧', old, errors)
    validate('新', new, errors)
    old_spans = new_spans = {}
    if not errors:
        if old['transitions'] != new['transitions'] or old['scenes'] != new['scenes']:
            errors.append('转场或图解偏移')
        old_spans, new_spans = spans(old), spans(new)
        for target in sorted(set(old_spans) | set(new_spans)):
            if target not in old_spans or target not in new_spans:
                errors.append(f'target {target} 只出现在一侧')
            elif old_spans[target][:2] != new_spans[target][:2]:
                errors.append(f'target {target} 起止帧前后不一致 {old_spans[target][:2]} / {new_spans[target][:2]}')
            if chapter(target) == 0:
                errors.append(f'target {target} 无法解析章号')
    if errors:
        print(json.dumps({'错误': errors}, ensure_ascii=False, indent=2))
        return 1
    old_stats, new_stats, diff = stats(old), stats(new), changed(old_spans, new_spans)
    chapters = sorted(set(old_stats) | set(new_stats) | set(diff))
    pick = lambda table, ch, name: table.get(ch, {}).get(name, 0)
    rows = [{
        '章': ch,
        '旧低清帧': pick(old_stats, ch, '低清帧'), '新低清帧': pick(new_stats, ch, '低清帧'),
        '旧重复': pick(old_stats, ch, '重复'), '新重复': pick(new_stats, ch, '重复'),
        '旧恰好900': pick(old_stats, ch, '恰好900'), '新恰好900': pick(new_stats, ch, '恰好900'),
        '变动镜头': diff.get(ch, []),
    } for ch in chapters]
    total = lambda name: sum(row[name] for row in rows)
    out = {
        '旧': {'路径': argv[1], 'digest': old.get('digest'), 'usage': len(old['usage']), 'target': len(old_spans)},
        '新': {'路径': argv[2], 'digest': new.get('digest'), 'usage': len(new['usage']), 'target': len(new_spans)},
        '校验': {
            'usage无空洞重叠': True, '帧数': FRAMES, '转场': TRANSITIONS, '图例': FIGURES, '字幕': CUES,
            'target起止前后一致': True,
            '旧低清与exposure一致': total('旧低清帧') == old.get('exposure', {}).get('1080'),
            '新低清与exposure一致': total('新低清帧') == new.get('exposure', {}).get('1080'),
        },
        '章': rows,
        '合计': {
            '旧低清帧': total('旧低清帧'), '新低清帧': total('新低清帧'),
            '旧重复': total('旧重复'), '新重复': total('新重复'),
            '旧恰好900': total('旧恰好900'), '新恰好900': total('新恰好900'),
            '变动镜头数': sum(len(row['变动镜头']) for row in rows),
        },
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
