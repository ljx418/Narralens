"""Local singing diagnostics. Timing and transcription are hypotheses, never signoff."""
import re
import numpy as np
from scipy.ndimage import median_filter


def spans(mask):
    edges = np.diff(np.r_[0, np.asarray(mask, dtype=int), 0])
    return list(zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)))


def long_notes(f0, energy):
    """Propose steady runs on a 10 ms grid, with pitch and level breaks."""
    pitch = median_filter(np.where((f0 > 0) & (energy > .005),
                                   12*np.log2(np.maximum(f0, 1)/440), -100), 5)
    for start, end in spans(pitch > -90):
        while start < end:
            stop = start + 1
            while stop < end:
                center = np.median(pitch[start:min(stop, start+15)])
                if abs(pitch[stop]-center) >= 1.25 or energy[stop] <= .22*np.median(energy[start:stop]):
                    break
                stop += 1
            if stop-start >= 12:
                yield int(start), int(stop)
            start = stop


def excess(voice, guide):
    """Compare with longest overlapping guide note. None means no usable reference."""
    ref = list(long_notes(*guide))
    for i, j in long_notes(*voice):
        if j-i < 45:
            continue
        duration = max((b-a for a,b in ref if a < j and i < b), default=None)
        if duration is None or j-i >= duration+20:
            yield i, j, duration


def compare(lines, transcript, encode):
    """Separate invalid transcripts, missing anchors and phonetic substitutions."""
    target = [encode(line) for line in lines]
    u, v = sum(target, []), encode(transcript)
    if (not u or not v or len(v)>1.7*len(u) or
            re.search('订阅|打赏|明镜|点赞',transcript) and not re.search('订阅|打赏|明镜|点赞',''.join(lines))):
        return None
    costs = [list(range(len(v)+1))]
    for i,c in enumerate(u):
        row = [i+1]
        for j,d in enumerate(v):
            row.append(min(row[-1]+1,costs[i][j+1]+1,costs[i][j]+(c!=d)))
        costs.append(row)
    i,j = len(u),len(v)
    anchors = [None]*i
    while i or j:
        if i and j and costs[i][j]==costs[i-1][j-1]+(u[i-1]!=v[j-1]):
            i,j=i-1,j-1
            if u[i]==v[j]:
                anchors[i]=j
        elif i and costs[i][j]==costs[i-1][j]+1:
            i-=1
        else:
            j-=1
    grouped=[]
    for line in target:
        grouped.append(anchors[i:i+len(line)])
        i+=len(line)
    return dict(distance=costs[-1][-1], count=len(u), anchors=grouped)
