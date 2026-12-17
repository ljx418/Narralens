"""NL-013 图解揭示验收：只读离线副本，JSON 输出到 stdout，不写文件、不渲染、不联网。
用法: cd Narralens && python3 -B docs/execution/nl-013-six-chapter/reveal_check.py <recut2 副本>"""
from pathlib import Path
import hashlib, json, re, sys

root = Path(sys.argv[1]).resolve()
plan = json.loads((root / 'source/draft-plan.json').read_text())
figs = json.loads((root / 'figures.json').read_text())
cmp_ = json.loads((root / 'comparison.json').read_text())
board = plan['storyboard']
scenes, cues = board['explainer_scenes'], board['subtitle_cues']
shots = {s['shot_id']: s for s in board['shots']}
timeline = {r['shot']: r for r in cmp_['timeline']}
FPS, TOTAL, bounds = 30, cmp_['frame_count'], sorted(cmp_['transitions'])
stamp = lambda n: '%02d:%02d:%02d' % (n // 1800, n // 30 % 60, n % 30)                # compare.py 口径 分:秒:帧
unstamp = lambda s: int(s.split(':')[0]) * 1800 + int(s.split(':')[1]) * 30 + int(s.split(':')[2])
# figures.py 的来源文件映射与停留口径
DATA = {0: 'docs/execution/nl-004-candidates/data/datasets.json',
        4: 'docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-preparation/population-chart-inputs.json',
        5: 'docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-preparation/population-chart-inputs.json',
        6: 'docs/execution/chat-to-video-v1/inputs/china-us-2040/productivity-sensitivity-2026-2050.csv'}
anomalies, missing, out_figs = [], [], []


def caliber(src):
    label, kind = src.get('label', ''), src.get('kind')
    ds = re.search(r'\b(DS-[A-Z0-9-]+|WPP\d{4}|[\w-]+\.csv)\b', label)
    tag = ('情景假设' if 'ILLUSTRATIVE' in label else '数据集' if kind == 'verified_data' or ds else '编辑解读' if 'Editorial reading' in label
           else '图示' if 'Lucide' in label else '示意假设' if 'ILLUSTRATIVE' in label else '其他')
    return dict(kind=kind, tag=tag, dataset=ds.group(1) if ds else None, is_data=tag == '数据集',
                sha256=src['sha256'][:16])


htmls = {}
for p in sorted((root / 'source/scenes').glob('*.html')):
    t = p.read_text()
    spec = re.search(r'const spec=(\{.*?\});const root', t, re.S)
    dur = re.search(r'duration:(\d+)/30', t)
    htmls[p.name] = dict(groups=set(re.findall(r'data-reveal-group="([^"]+)"', t)),
                         duration=int(dur.group(1)) if dur else None,
                         steps=json.loads(spec.group(1))['reveal_steps'] if spec else None)
side = json.loads((root / 'source/scenes/explainer-sources.json').read_text())['scenes']
if side != scenes:
    anomalies.append('侧车 explainer-sources.json 与计划 explainer_scenes 不一致')
if [s['timing_binding']['shot_start_frame'] for s in scenes] != cmp_['scenes']:
    anomalies.append('comparison.scenes 与计划图解起点不一致')
holds = {h['scene']: h for h in figs['holds']}

for i, s in enumerate(scenes):
    sid, start, dur = s['scene_id'], s['timing_binding']['shot_start_frame'], s['duration_frames']
    end, steps = start + dur, s['reveal_steps']
    rec = dict(index=i, scene_id=sid, paragraph_id=s['paragraph_id'], host_shot=s['shot_id'],
               frames=dict(start=start, end=end, duration=dur), timecode=dict(start=stamp(start), end=stamp(end)))
    # 新旧时间码：comparison.timeline 给出该镜头的 old/new；旧包对比不在本副本内
    row = timeline.get(s['shot_id'])
    if row:
        old_f, new_f = unstamp(row['old']), unstamp(row['new'])
        if new_f != start: anomalies.append(sid+' 起点和实际镜头不符')
        rec['old_new'] = dict(old=row['old'], new=row['new'], delta_frames=new_f - old_f,
                              donor_shot=row['from_shot'], swapped=row['from_shot'] != s['shot_id'])
    else:
        missing.append('%s: comparison.timeline 无该镜头的新旧时间码' % sid)
    # 图内逐步揭示
    rec['reveal'] = [dict(group=a.get('group_id', 'layer'), action=a['action'], start=a['start_frame'],
                          end=a['end_frame'], abs_start=start + a['start_frame'],
                          tc=stamp(start + a['start_frame'])) for a in steps]
    hold = dur - max(a['end_frame'] for a in steps)
    rec['final_hold'] = dict(frames=hold, tc=stamp(start + dur - hold), matches_figures_json=holds.get(sid, {}).get('hold_frames') == hold)
    if not rec['final_hold']['matches_figures_json']:
        anomalies.append('%s: 停留帧与 figures.json 不一致' % sid)
    # 越界
    oob = []
    if start < 0 or end > TOTAL:
        oob.append('图解超出全片帧范围')
    if shots[s['shot_id']]['duration_frames'] != dur:
        oob.append('图解时长与宿主镜头不一致')
    if any(not (0 <= a['start_frame'] < a['end_frame'] <= dur) for a in steps):
        oob.append('揭示步越界或起止颠倒')
    if [a['start_frame'] for a in steps] != sorted(a['start_frame'] for a in steps):
        oob.append('揭示步起点非单调')
    if i and start < scenes[i - 1]['timing_binding']['shot_start_frame'] + scenes[i - 1]['duration_frames']:
        oob.append('与上一图解重叠')
    rec['out_of_bounds'] = oob
    anomalies += ['%s: %s' % (sid, x) for x in oob]
    # 错章
    chapter = 1 + sum(1 for b in bounds if b <= start)
    hit = [c for c in cues if c['start_frame'] < end and c['end_frame'] > start]
    cue_chapters = sorted({c['paragraph_id'][:3] for c in hit})
    wrong = [c['cue_id'] for c in hit if c['paragraph_id'][:3] != s['paragraph_id'][:3]]
    rec['chapter'] = dict(expected=int(s['paragraph_id'][1:3]), by_frames=chapter, ok=chapter == int(s['paragraph_id'][1:3]))
    rec['cues'] = dict(count=len(hit), first=hit[0]['cue_id'] if hit else None,
                       last=hit[-1]['cue_id'] if hit else None,
                       paragraphs=sorted({c['paragraph_id'] for c in hit}), chapters=cue_chapters, wrong_chapter=wrong)
    if not rec['chapter']['ok']:
        anomalies.append('%s: 帧位属第 %d 章，段落为第 %d 章' % (sid, chapter, int(s['paragraph_id'][1:3])))
    if wrong:
        anomalies.append('%s: %d 条字幕跨章 %s' % (sid, len(wrong), wrong))
    if not hit:
        missing.append('%s: 图解区间内无字幕 cue' % sid)
    # 来源口径与摘要
    src = s['sources'][0]
    rec['source'] = caliber(src)
    path = DATA.get(i)
    if path and Path(path).exists():
        rec['source']['digest_verified'] = hashlib.sha256(Path(path).read_bytes()).hexdigest() == src['sha256']
        if not rec['source']['digest_verified']:
            anomalies.append('%s: 来源文件摘要与计划不符' % sid)
    else:
        rec['source']['digest_verified'] = None
        missing.append('%s: 来源为 %s，无可复算文件，摘要未验' % (sid, rec['source']['tag']))
    # 打包 html 与计划一致性
    groups = {g for l in s['layers'] for pr in l['primitives'] if pr['kind'] == 'svg_group' for g in pr.get('reveal_group_ids', [])}
    match = [n for n, h in htmls.items() if h['duration'] == dur and h['groups'] == groups]
    if len(match) == 1 and match[0] == '%03d.html' % (list(shots).index(s['shot_id'])+1):
        rec['html'] = dict(file=match[0], steps_match=htmls[match[0]]['steps'] == steps)
        if not rec['html']['steps_match']:
            anomalies.append('%s: %s 内嵌揭示步与计划不一致' % (sid, match[0]))
    else:
        rec['html'] = None
        missing.append('%s: source/scenes 中无唯一匹配的 html（候选 %d）' % (sid, len(match)))
    out_figs.append(rec)

missing.append('本副本不含上一包 comparison.json，跨包旧时间码无法核对；old/new 为同一次重剪前后口径')
if len(htmls) != 14:
    anomalies.append('source/scenes html 数量为 %d，应为 14' % len(htmls))
old_new_zero = sum(1 for f in out_figs if f.get('old_new') and f['old_new']['delta_frames'] == 0)
print(json.dumps(dict(
    digest=cmp_['digest'], fps=FPS, frame_count=TOTAL, chapters=len(bounds) + 1, figures=len(out_figs),
    summary=dict(min_final_hold=min(f['final_hold']['frames'] for f in out_figs),
                 out_of_bounds=sum(1 for f in out_figs if f['out_of_bounds']),
                 wrong_chapter=sum(1 for f in out_figs if not f['chapter']['ok'] or f['cues']['wrong_chapter']),
                 old_equals_new=old_new_zero, swapped_hosts=sum(1 for f in out_figs if f.get('old_new', {}).get('swapped')),
                 source_tags=sorted({f['source']['tag'] for f in out_figs}),
                 digest_verified=sum(1 for f in out_figs if f['source']['digest_verified'] is True),
                 html_matched=sum(1 for f in out_figs if f['html'])),
    anomalies=anomalies, missing_evidence=missing, figure_records=out_figs), ensure_ascii=False, indent=1))

if anomalies or len(out_figs)!=14 or any(not f['html'] or not f['cues']['count'] or not f.get('old_new') for f in out_figs):sys.exit(1)
