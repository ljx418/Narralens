"""候选包字幕与图解揭示 QA（只读，标准库）。只读文本清单，不读音视频、不渲染、不联网。
用法: python3 -B cue_audit.py <候选包根目录>"""
import hashlib, json, re, sys
from pathlib import Path

root = Path(sys.argv[1])
FPS, FRAMES, N, SHORT, FIGS = 30, 39095, 454, 30, 14
REQUIRED = ['comparison.json', 'OpenFilm/draft-plan.json', '核对字幕.vtt', 'layout.json', 'reveals.json']
missing = [r for r in REQUIRED if not (root / r).is_file()]
if missing or not list((root / 'OpenFilm/assets/vo').glob('*.vtt')):
    print(json.dumps({'包': str(root), '状态': '异常', '异常': ['缺文件: %s' % m for m in missing] or ['OpenFilm/assets/vo 下无 vtt'],
                      '说明': '只读文本清单核对；未读音视频、未渲染。'}, ensure_ascii=False, indent=1))
    sys.exit(1)
anom = []
bad = anom.append
CUE = re.compile(r'(\d\d):(\d\d):(\d\d)[.,](\d{3}) --> (\d\d):(\d\d):(\d\d)[.,](\d{3})\n(.*?)(?=\n\n|\Z)', re.S)
norm = lambda s: ' '.join(s.split())


def vtt(rel):
    out = []
    for g in CUE.finditer((root / rel).read_text()):
        a = g.groups()
        ms = lambda h, m, s, x: int(h) * 3600000 + int(m) * 60000 + int(s) * 1000 + int(x)
        if '\n' in a[8].rstrip('\n'):
            bad(f'{rel} 多行字幕 {len(out)+1}')
        out.append((ms(*a[0:4]), ms(*a[4:8]), norm(a[8])))
    return out


comp = json.loads((root / 'comparison.json').read_text())
plan = json.loads((root / 'OpenFilm/draft-plan.json').read_text())
if hashlib.sha256(json.dumps(plan,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()!=comp['digest']:
    bad('计划摘要不符')
sb = plan['storyboard']
cues, scenes = sb['subtitle_cues'], sb['explainer_scenes']
lay = json.loads((root / 'layout.json').read_text())
rev = json.loads((root / 'reveals.json').read_text())
subs = vtt('核对字幕.vtt')
vo_files = sorted((root / 'OpenFilm/assets/vo').glob('*.vtt'))
vo = vtt(str(vo_files[0].relative_to(root))) if len(vo_files) == 1 else []
if len(vo_files) != 1:
    bad('OpenFilm/assets/vo 下 vtt 数量为 %d，应为 1' % len(vo_files))

# 帧率与总帧
bad('计划帧率不是 30/1') if plan['fps'] != {'den': 1, 'num': 30} else None
bad('总帧数或帧率不是 39095/30') if not (comp['frame_count'] == FRAMES == rev['frame_count'] and rev['fps'] == FPS) else None
bad('镜头帧数合计不等于 39095') if sum(s['duration_frames'] for s in sb['shots']) != FRAMES else None
bad('reveals.json digest 与 comparison.json 不一致') if rev['digest'] != comp['digest'] else None
bad('首尾字幕未覆盖 0..39095') if not (cues[0]['start_frame'] == 0 and cues[-1]['end_frame'] == FRAMES) else None

# 条数、逐行文字、毫秒误差
bad('字幕条数不是 454') if not (len(cues) == len(subs) == len(lay) == len(vo) == comp['cues'] == N) else None
text_ok = sum(1 for a, b in zip(cues, subs) if norm(a['text']) == b[2])
vo_ok = sum(1 for a, b in zip(cues, vo) if norm(a['text']) == b[2])
bad('计划与核对字幕逐行文字不一致 %d 条' % (N - text_ok)) if text_ok != N else None
bad('计划与旁白 vtt 逐行文字不一致 %d 条' % (N - vo_ok)) if vo_ok != N else None


def ms_err(track):
    return max(max(abs(b[0] - round(a['start_frame'] * 1000 / FPS)),
                   abs(b[1] - round(a['end_frame'] * 1000 / FPS))) for a, b in zip(cues, track)) if track else None


err_sub, err_vo = ms_err(subs), ms_err(vo)
bad('毫秒误差超过 1ms（核对字幕 %s／旁白 %s）' % (err_sub, err_vo)) if (err_sub or 0) > 1 or (err_vo or 0) > 1 else None

# 连续性、重叠；空隙与短读单列审查
overlap = [i for i in range(1, len(cues)) if cues[i]['start_frame'] < cues[i - 1]['end_frame']]
gaps = [{'前条序号': i, '间隔帧': cues[i]['start_frame'] - cues[i - 1]['end_frame']}
        for i in range(1, len(cues)) if cues[i]['start_frame'] > cues[i - 1]['end_frame']]
short = [{'序号': i + 1, 'cue_id': c['cue_id'], '帧数': c['end_frame'] - c['start_frame']}
         for i, c in enumerate(cues) if c['end_frame'] - c['start_frame'] < SHORT]
bad('存在字幕重叠 %d 处' % len(overlap)) if overlap else None

# 布局
bad('layout 序号未对齐') if [x['i'] for x in lay] != list(range(len(lay))) else None
if any(x['lines']!=1 for x in lay) or any('\n' in x['text'] for x in cues):
    bad('存在非单行字幕')
if any(x['end_frame']<=x['start_frame'] for x in cues):
    bad('存在无效字幕区间')
over = sum(1 for x in lay if x['overflow'])
bad('layout 存在溢出 %d 条' % over) if over else None

# 14 图各次揭示：关联实际字幕（核对字幕.vtt）与相对位置
bad('图解数量不是 14') if not (len(scenes) == rev['figures'] == len(rev['figure_records']) == FIGS) else None
sub_frames = [(round(a * FPS / 1000), round(b * FPS / 1000)) for a, b, _ in subs]
figs, steps_total = [], 0
for s, rec in zip(scenes, rev['figure_records']):
    start, dur = s['timing_binding']['shot_start_frame'], s['duration_frames']
    bad('%s 与 reveals.json 步骤不一致' % s['scene_id']) if rec['scene_id'] != s['scene_id'] or len(rec['reveal']) != len(s['reveal_steps']) else None
    if rec['frames'] != dict(start=start,end=start+dur,duration=dur):
        bad(s['scene_id']+' 图解区间不符')
    steps = []
    for k, st in enumerate(s['reveal_steps'], 1):
        a0, a1 = start + st['start_frame'], start + st['end_frame']
        bad('%s 步骤 %d 越界' % (s['scene_id'], k)) if not (0 <= st['start_frame'] < st['end_frame'] <= dur) else None
        if k<=len(rec['reveal']):
            ref=rec['reveal'][k-1]
            if (ref['abs_start'],ref['start'],ref['end'],ref['group'],ref['action']) != (a0,st['start_frame'],st['end_frame'],st.get('group_id','layer'),st['action']):
                bad(f"{s['scene_id']} 步骤 {k} 与揭示记录不符")
        hit = [i + 1 for i, (x, y) in enumerate(sub_frames) if x < a1 and y > a0]
        steps.append({'序': k, '组': st.get('group_id', 'layer'), '动作': st['action'], '绝对开始帧': a0, '绝对结束帧': a1,
                      '相对位置': round(st['start_frame'] / dur, 3), '字幕数': len(hit),
                      '首条序号': hit[0] if hit else None, '末条序号': hit[-1] if hit else None})
    steps_total += len(steps)
    figs.append({'scene_id': s['scene_id'], '起点帧': start, '时长帧': dur, '步骤': steps})

print(json.dumps({
    '包': str(root), '状态': '异常' if anom else '通过',
    '帧率与总帧': {'fps': plan['fps'], 'comparison总帧': comp['frame_count'], '镜头合计': sum(s['duration_frames'] for s in sb['shots']),
                   'reveals总帧': rev['frame_count'], 'digest一致': rev['digest'] == comp['digest']},
    '字幕': {'条数': {'计划': len(cues), '核对字幕': len(subs), '旁白vtt': len(vo), '布局': len(lay), 'comparison': comp['cues']},
             '逐行文字一致': {'核对字幕': text_ok, '旁白vtt': vo_ok},
             '毫秒误差最大': {'核对字幕': err_sub, '旁白vtt': err_vo}},
    '连续性': {'重叠': len(overlap), '空隙数': len(gaps),
               '空隙帧范围': [min(g['间隔帧'] for g in gaps), max(g['间隔帧'] for g in gaps)] if gaps else None},
    '布局': {'条数': len(lay), '溢出': over, '最大宽度': max(x['width'] for x in lay), '最大行数': max(x['lines'] for x in lay),
             '行数合计': sum(x['lines'] for x in lay)},
    '图解揭示': {'图数': len(figs), '步骤总数': steps_total, '记录': figs},
    '审查项': {'空隙': gaps, '短读': short, '短读阈值帧': SHORT},
    '异常': anom,
    '说明': '只读文本清单核对；未读音视频、未渲染，不作实读同步声明。空隙与短读仅列审查，不自动判失败。',
}, ensure_ascii=False, indent=1))
sys.exit(1 if anom else 0)
