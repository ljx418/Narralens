"""Read-only candidate binding. Pipe stdout to a receipt, never to a production plan."""
import hashlib
import json
import re
from collections import Counter
from fractions import Fraction
from pathlib import Path

root = Path(__file__).resolve().parent
home = Path.home()
public = home / '.cache/narralens-nl012-public'
objects = home / '.local/state/narralens-v1-personal-film-001/local-assets/objects'
bound = {}
inputs = {}

def read(key):
    path = root / ('V2_' + key + '.json')
    data = path.read_bytes()
    inputs[path.name] = hashlib.sha256(data).hexdigest()
    return json.loads(data)

def bind(path, expected):
    if path not in bound:
        with path.open('rb') as stream:
            bound[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    if bound[path] != expected:
        raise ValueError(f'Source changed: {path}')
    return '~/' + path.relative_to(home).as_posix()

plan = read('CACHED_TAKES')
early = read('UNIFIED_WINDOWS')['windows']
extensions = {x['uid']: x for x in read('CONTINUITY')['extensions']}
later = {}
for batch in [read('TOKYO_WINDOWS'), read('PORT_SERVICES'), read('CLASSROOM_MACHINING'), plan]:
    for w in batch['windows']:
        if w['selected']:
            source = batch['sources'][w['source']] if 'sources' in batch else batch['source']
            later[w['shot_uid']] = w, source['sha256']

def resolve(uid, paragraph, start, end):
    crop = None
    if uid in later:
        w, digest = later[uid]
        assert w['paragraph'] == paragraph
        path = public / (w['source'] + '.webm')
    else:
        row, = [v for v in early if v['status'].startswith('candidate')
                and (v['shot_uid'] or v['id']) == uid and v['paragraph'] == paragraph
                and v['film_frames_30fps'][0] == start]
        digest = row['source_sha256']
        path = public / row['source_file']
        if row['origin'] == 'local_binding':
            path = objects / row['source_file']
            a, b = row['local_file_frames']
            assert b-a == end-start
            offset = Fraction(a, 30)
        elif uid in ('UW-051', 'UW-052'):
            path = public.parent / 'narralens-nl012-c2' / row['source_file']
            offset = Fraction(row['local_file_frames'][0], 1) / (Fraction(30000, 1001) if uid == 'UW-051' else 30)
        elif row['origin'] == 'public_window':
            offset = Fraction(str(row['source_interval']['pts'][0]))
            if uid == 'UW-044':
                path = public / 'port-review.webm'
                digest = '7098e3266614d143628c1a525637010a77947f4088f7330fb055a1b032676857'
        else:
            path = public / (row['source_file'] + '.webm')
            offset = Fraction(str(row['source_interval']['seconds'][0]))
            crop = row['source_interval']['filter']
        assert row['film_frames_30fps'] == extensions.get(uid, {}).get('original', [start,end])
    if uid in later or uid in extensions:
        if uid in extensions:
            w = extensions[uid]
            assert digest == w['sha256']
        assert w['film'] == [start,end]
        offset = Fraction(str(w['source_seconds'][0]))
        crop = w['filter']
    if crop and crop.startswith('crop='):
        width,height,x,y = map(int, re.fullmatch(r'crop=(\d+):(\d+):(\d+):(\d+),fps=30',crop).groups())
        crop = [x,y,width,height]
    else:
        assert crop in (None, 'fps=30')
        crop = None
    return dict(uid=uid, paragraph=paragraph, span=[start,end], path=bind(path,digest),
                sha256=digest, offset_seconds=round(float(offset),9), crop=crop)

rows = []
for part in plan['schedule']:
    pos, stop = part['span']
    for start,end,uid in part['windows_start_end_uid']:
        assert pos <= start < end <= stop
        rows.append(resolve(uid,part['paragraph'],start,end))
        pos = end
frames = sum(r['span'][1]-r['span'][0] for r in rows)
assert frames == plan['combined']['frames'] and len(rows) == plan['combined']['windows']
print(json.dumps(dict(scope='只读文件绑定。偏移按来源时基换算，未验证实际解码寻帧、采用或发布。',inputs=inputs,
                      files=len(bound), frames=frames, crops=Counter(str(r['crop']) for r in rows),
                      windows=rows),ensure_ascii=False,indent=2))
