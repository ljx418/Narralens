"""Lower the reviewed NL-012 placement map into existing native shot boundaries.
Print a preparation input to stdout. No asset registration or project writes.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
BASE = ROOT.parent / 'nl-005-full-film-continuation'
BOARD = BASE / 'art-rollout-run-01/formal/chapters-storyboard.json'
BINDINGS = ROOT / 'V2_RECONCILED_WINDOWS.json'


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def build():
    source = read(BASE / 'fullfilm-source-map.json')
    original = read(BOARD)
    placements = read(BINDINGS)['windows']
    mapping = read(ROOT / 'V2_WINDOW_PROVENANCE.json')
    plan = json.loads(subprocess.check_output([
        sys.executable, str(ROOT / 'plan-v2-backgrounds.py'), '--bindings', str(BINDINGS)
    ]))
    for name, digest in read(ROOT / 'V2_RECONCILED_CHECK.json')['inputs'].items():
        path = (BASE if name == 'fullfilm-source-map.json' else ROOT) / name
        require(hashlib.sha256(path.read_bytes()).hexdigest() == digest, name)
    require(plan['verification']['passes'], 'Invalid background plan')
    require(len(placements) == len(mapping['windows']), 'Placement count changed')
    require(len(original['subtitle_cues']) == len(source['subtitle_cues']) == 448, 'Cue count')
    for a, b in zip(original['subtitle_cues'], source['subtitle_cues'], strict=True):
        require(a['cue_id'] == b['legacy_cue_id'] and all(
            a[k] == b[k] for k in ('paragraph_id', 'text', 'start_frame', 'end_frame')
        ), 'Cue drift')

    anchors = {}
    for window, fact in zip(placements, mapping['windows'], strict=True):
        require(all(window[k] == fact[k] for k in ('span', 'uid', 'sha256', 'paragraph'))
                and window['camera_group'] == fact['group'], 'Provenance drift')
        anchors.setdefault(fact['group'], window)
    shots, records, retained = [], [], set()
    cursor = 0
    for para, old in zip(plan['paragraphs'], original['shots'], strict=True):
        pid = para['paragraph_id']
        require(pid == old['paragraph_id'] and cursor == para['start_frame']
                and old['duration_frames'] == para['duration_frames'], pid)
        # A first appearance always starts its own editable shot. Reuse before
        # that point remains an uncounted transition, including entire paragraphs.
        starts = {cursor: None}
        for window in anchors.values():
            if window['paragraph'] == pid:
                starts[window['span'][0]] = window
        edges = sorted(starts) + [para['end_frame']]
        if len(starts) == 1:
            retained.add(old['shot_id'])
        for i, (lo, hi) in enumerate(zip(edges, edges[1:])):
            key = old['shot_id'] if len(starts) == 1 else f"{old['shot_id']}-{i}"
            anchor = starts[lo]
            parts = [dict(s, paragraph_start_frame=s['film_start_frame'] - lo)
                     for s in para['background_slices'] if lo <= s['film_start_frame'] < hi]
            require(parts and lo == cursor and parts[-1]['film_end_frame'] == hi, key)
            if anchor:
                require(not parts[0]['reuse'] and parts[0]['uid'] == anchor['uid']
                        and parts[0]['source_sha256'] == anchor['sha256']
                        and parts[0]['film_end_frame'] == anchor['span'][1], key)
            records.append(dict(paragraph_id=key, chapter_id=para['chapter_id'],
                                original_paragraph_id=pid, start_frame=lo, end_frame=hi,
                                duration_frames=hi-lo, background_slices=parts,
                                camera_group=anchor['camera_group'] if anchor else None))
            shots.append(dict(old, shot_id=key, duration_frames=hi-lo, asset_id='pending-'+key))
            cursor = hi
    require(cursor == source['total_frames'] == 39095, 'Duration changed')
    require(len(shots) == 126 and len(anchors) == 103, 'Frozen shot count changed')
    require(sum(len(r['background_slices']) for r in records) == 300, 'Lost cuts')
    scenes = [s for s in original['explainer_scenes'] if s['shot_id'] in retained]
    require(len(scenes) == 5, 'Unexpected retained scenes')
    return dict(status='PREPARATION_ONLY_PENDING_ASSET_IDS', fps=source['fps'],
                chapters=source['chapters'], total_frames=cursor, paragraphs=records,
                storyboard_template=dict(original, shots=shots, explainer_scenes=scenes))


if __name__ == '__main__':
    print(json.dumps(build(), ensure_ascii=False))
