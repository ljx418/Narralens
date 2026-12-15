"""Apply verified source substitutions without re-routing any other slice."""
import hashlib
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parent
spec = json.loads((root/'V2_PORT_REPLACEMENTS.json').read_text())
if hashlib.sha256((root/'V2_RECONCILED_WINDOWS.json').read_bytes()).hexdigest() != spec['base']:
    raise ValueError('Window baseline changed')
plan = json.load(sys.stdin)
changes = {x['replaces']: x for x in spec['windows']}
counts = {}
for shot in plan['paragraphs']:
    if shot['camera_group'] in changes:
        shot['camera_group'] = changes[shot['camera_group']]['uid']
    for cut in shot['background_slices']:
        if cut['uid'] not in changes:
            continue
        x = changes[cut['uid']]
        asset = spec['sources'][x['source']]
        path = Path(asset['local']).expanduser()
        uid = x['uid']
        if cut['source_key'] != 'v2-cork' or cut['duration_frames'] > x['frames'] or x['alerts']:
            raise ValueError(uid)
        if not cut['reuse']:
            if [cut['film_start_frame'], cut['film_end_frame']] != x['span']:
                raise ValueError('Anchor drift')
            counts[uid] = counts.get(uid, 0) + 1
        elif cut['reuse_span_in_window'][0] != 0:
            raise ValueError('Unexpected offset')
        else:
            cut.update(reuse_uid=uid, reuse_identity=dict(uid=uid, sha256=asset['sha256'],
                       path=asset['local'], sample_sha256=x['sample_sha256']))
        cut.update(uid=uid, source_key='v2-'+path.stem, source_path=str(path),
                   source_path_receipt=asset['local'], source_sha256=asset['sha256'],
                   source_offset_seconds=x['offset_seconds'], sample_sha256=x['sample_sha256'])
excluded_digest = '8c68364e0c823ec38fd3f4fda76c40881c2e61769be551a79c9b40d4d937e3bc'
if any(c['source_sha256'] == excluded_digest for r in plan['paragraphs'] for c in r['background_slices']):
    raise ValueError('Excluded source digest')
if len(counts) != 9 or max(counts.values()) != 1 or 'cork.webm' in json.dumps(plan):
    raise ValueError('Incomplete substitution')
print(json.dumps(plan, ensure_ascii=False))
