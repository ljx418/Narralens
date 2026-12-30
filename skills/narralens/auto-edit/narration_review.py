"""Offline check of a Draqiva public trial. No playback or adoption rights."""
import hashlib
import math
import re

import numpy as np
from narration_wave import decode


def inspect_trial(wav, receipt, lines):
    """Compare a continuous take to its requested window, without slicing speech."""
    if not lines or not isinstance(receipt, dict):
        raise ValueError('empty trial')
    digest = hashlib.sha256(wav).hexdigest()
    if receipt.get('sha256') != digest:
        raise ValueError('wave changed')
    rows = receipt.get('lines')
    if not isinstance(rows, list) or len(rows) != len(lines):
        raise ValueError('line count')
    pcm = np.frombuffer(decode(wav), dtype='<i2')
    duration = len(pcm) / 48000
    blocks = pcm[:len(pcm)//480*480].astype(float).reshape(-1, 480)
    rms = np.sqrt(np.mean(blocks**2, axis=1))
    active = np.flatnonzero(rms > max(32, np.percentile(rms, 95)*0.04))
    if not len(active):
        raise ValueError('no active audio')
    last = 0
    seen = set()
    estimates = []
    for row, line in zip(rows, lines, strict=True):
        if not isinstance(row, dict) or not isinstance(line, dict):
            raise ValueError('line data')
        key = row.get('id')
        if (not isinstance(key, str) or not re.fullmatch(r'L[0-9]{2}', key)
                or key in seen or key != line.get('id')
                or not row.get('text') or row['text'] != line.get('text')):
            raise ValueError('script changed')
        seen.add(key)
        start, end = row.get('start'), row.get('end')
        if (any(type(t) not in (float, int) or not math.isfinite(t) for t in (start, end))
                or not last <= start < end <= duration + .02):
            raise ValueError('alignment requires review')
        estimates.append(dict(id=key, gapMs=round((start-last)*1000),
                              estimatedStartFrame=round(start*30),
                              estimatedEndFrame=round(end*30)))
        last = end
    return dict(sha256=digest, seconds=round(duration, 3),
                leadingMs=int(active[0])*10, trailingMs=round(duration*1000)-(int(active[-1])+1)*10,
                clipped=int(np.count_nonzero((pcm == 32767) | (pcm == -32768))),
                alignmentEstimates=estimates, status='review-only')


def review_window(wav, receipt, script, first, last):
    """Use caller-selected script positions. The receipt cannot select the target."""
    if (not isinstance(script, dict) or script.get('fps') != 30
            or not isinstance(script.get('lines'), list)
            or not 1 <= first <= last <= len(script['lines'])):
        raise ValueError('window')
    return inspect_trial(wav, receipt, script['lines'][first-1:last])


if __name__ == '__main__':
    import argparse
    import json
    from pathlib import Path
    from narration_wave import MAX_INPUT

    cli = argparse.ArgumentParser(description='离线核验公开配音样本，无声只读，不导入工程。')
    cli.add_argument('wav', type=Path)
    cli.add_argument('receipt', type=Path)
    cli.add_argument('script', type=Path)
    cli.add_argument('first', type=int)
    cli.add_argument('last', type=int)
    args = cli.parse_args()
    with args.wav.open('rb') as src:
        data = src.read(MAX_INPUT+1)
    print(json.dumps(review_window(data, json.loads(args.receipt.read_text('utf8')),
                                   json.loads(args.script.read_text('utf8')), args.first, args.last)))
