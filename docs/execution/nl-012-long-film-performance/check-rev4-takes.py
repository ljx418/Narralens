"""Replay the rev4 first-use screen from the frozen snapshot. No project writes."""
import hashlib, json, sys, itertools
from pathlib import Path
import cv2
import numpy as np
p = Path(__file__).resolve().parent
idx = json.loads((p / 'V2_REV4_SHOT_INDEX.json').read_text())
plan = json.load(sys.stdin)
folder = Path(sys.argv[1])
if folder.name != idx['snapshot'] or len(plan['paragraphs']) != 126:
    raise ValueError('Expected rev4 snapshot and 126 segments')
assets = {f.name.split('-', 1)[1].split('.')[0]: f for f in (folder / 'source/assets/video').glob('*.mp4')}

def sha(f):
    return hashlib.sha256(f.read_bytes()).hexdigest()
cv2.setNumThreads(1)
rows = []
samples = []
for shot, q in zip(idx['shots'], plan['paragraphs'], strict=True):
    if not shot['group']:
        continue
    y = q['background_slices'][0]
    assert not y['reuse'] and shot['start'] == y['film_start_frame'] and (shot['group'] == q['camera_group'])
    f = assets[shot['sha256']]
    assert sha(f) == shot['sha256']
    n = y['duration_frames']
    ts = sorted(set((int((n - 1) * a / 8) for a in range(1, 8))))
    cap = cv2.VideoCapture(str(f), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 1])
    assert cap.isOpened() and abs(cap.get(cv2.CAP_PROP_FPS) - 30) < 0.001
    ph = []
    for t in range(ts[-1] + 1):
        assert cap.grab()
        if t not in ts:
            continue
        ok, img = cap.retrieve()
        assert ok
        rgb = cv2.resize(img, (128, 128), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(cv2.resize(rgb, (32, 32), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        dct = cv2.dct(gray.astype(np.float32))[:8, :8]
        mask = dct > np.median(dct)
        h = int.from_bytes(np.packbits(mask).tobytes(), 'big')
        hist = np.array([np.bincount(c.ravel() >> 5, minlength=8) for a in np.split(rgb, 4) for sub in np.split(a, 4, axis=1) for c in cv2.split(sub)], np.float32).ravel()
        ph.append((t, h, hist / np.linalg.norm(hist)))
    cap.release()
    samples.append(ph)
    rows.append(dict(group=shot['group'], uid=y['uid'], shot=shot['id'], src=y['source_sha256'], offset=y['source_offset_seconds'], frames=n, start=shot['start'], notice=shot['notice'], samples=ts, hashes=[f'{h:016x}' for _, h, _ in ph]))
pairs = []
overlaps = []
for i, j in itertools.combinations(range(len(rows)), 2):
    x, z = (rows[i], rows[j])
    if x['src'] == z['src'] and min(x['offset'] + x['frames'] / 30, z['offset'] + z['frames'] / 30) > max(x['offset'], z['offset']) + 0.001:
        overlaps.append([i, j])
    hits = [(int((a ^ c).bit_count()), round(float(u @ v), 4), t, r) for t, a, u in samples[i] for r, c, v in samples[j] if (a ^ c).bit_count() <= 10 and u @ v >= 0.93]
    if hits:
        pairs.append([i, j, len(hits), min(hits)])
result = dict(rows=rows, overlaps=overlaps, pairs=pairs)
reference = json.loads((p / 'V2_TAKE_AUDIT.json').read_text())
if json.loads(json.dumps(result)) != reference['screen']:
    raise ValueError('Screen changed. Review the input and decoder before counting.')
print('103 first-use groups, 5253 pairs. Screen matches. Independence requires review.')
