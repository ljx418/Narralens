"""Build a private, unadopted alternate plan. Input is the post-port rev4 plan."""
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent


def build(plan, spec):
    shots = plan['paragraphs']
    source_index = json.loads((HERE / 'V2_REV4_SHOT_INDEX.json').read_text())
    if source_index['snapshot'] != spec['snapshot'] or len(shots) != 126:
        raise ValueError('Wrong source snapshot')
    old = [cut for shot in shots for cut in shot['background_slices']]
    inserted = []
    for row in spec['windows']:
        i = row['index']
        shot = shots[i]
        target = source_index['shots'][i]
        first = shot['background_slices'][0]
        start, n = row['seconds'], row['frames']
        if (shot['paragraph_id'] != target['id'] or target['group'] or shot['camera_group']
                or shot['start_frame'] != target['start'] or shot['end_frame'] != target['end']
                or not first['reuse'] or first['uid'] != row['replaces']
                or first['reuse_span_in_window'] != [0, first['duration_frames']]
                or not 0 < n <= first['duration_frames']):
            raise ValueError(f'Unexpected transition {i}')
        source = next(c for c in old if c['source_key'] == row['source_key'])
        digest = row['source_sha256']
        if source['source_sha256'] != digest or source['crop'] != row['crop']:
            raise ValueError('Changed source')
        for cut in old + inserted:
            at = cut['source_offset_seconds']
            if cut['source_sha256'] == digest and min(start+n/30, at+cut['duration_frames']/30) > max(start, at)+1e-6:
                raise ValueError(f'Source collision {i}')
        head = {key: source[key] for key in ('source_key','source_path','source_path_receipt','source_sha256','crop')}
        head.update({key: first[key] for key in ('legacy_clip_id','legacy_scene_id','baseline_source_key')})
        head.update(uid=row['uid'], origin='bound_window', reuse=False, reuse_of=None, reuse_round=None,
                    pending_review=True, sample_sha256=row['sample_sha256'], source_offset_seconds=start,
                    duration_frames=n, film_start_frame=target['start'], film_end_frame=target['start']+n,
                    paragraph_start_frame=0)
        inserted.append(head)
        remaining = first['duration_frames'] - n
        pieces = [head]
        if remaining:
            # Preserve the existing reuse prefix and its time origin.
            pieces.append(dict(first, film_start_frame=head['film_end_frame'], duration_frames=remaining,
                               paragraph_start_frame=n, reuse_span_in_window=[0,remaining]))
        shot['background_slices'][:1] = pieces
        shot['camera_group'] = head['uid']
        cursor = shot['start_frame']
        for cut in shot['background_slices']:
            if cursor != cut['film_start_frame'] or cursor-shot['start_frame'] != cut['paragraph_start_frame']:
                raise ValueError('Timeline gap')
            cursor += cut['duration_frames']
            if cursor != cut['film_end_frame']:
                raise ValueError('Slice length changed')
        if cursor != target['end']:
            raise ValueError('Shot length changed')
    return plan


if __name__ == '__main__':
    spec = json.loads((HERE/'V2_TRIAL_TAKES.json').read_text())
    for name, digest in spec['inputs'].items():
        if hashlib.sha256((HERE/name).read_bytes()).hexdigest() != digest:
            raise ValueError('Changed input: '+name)
    print(json.dumps(build(json.load(sys.stdin), spec), ensure_ascii=False))
