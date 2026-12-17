"""Compare native checkpoint first frames to their intended and initial source frames.
Only unobscured live-action shots are assessed. No rendering or editing.
"""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

import numpy as np


def load(path):
    return json.loads(path.read_bytes())


def sha(path):
    with path.open('rb') as src:
        return hashlib.file_digest(src,'sha256').hexdigest()


def sample(path, frames):
    select = '+'.join(f'eq(n\\,{f})' for f in sorted(set(frames)))
    cmd = ['ffmpeg','-nostdin','-v','error','-xerror','-threads','1','-i',str(path),
           '-filter_threads','1','-vf',f'select={select},scale=160:90:flags=area,crop=160:64:0:0,format=gray',
           '-fps_mode','passthrough','-frames:v',str(len(set(frames))),'-f','rawvideo','-']
    data = subprocess.check_output(cmd)
    return dict(zip(sorted(set(frames)),np.frombuffer(data,np.uint8).reshape(-1,64,160).astype(float),strict=True))


def inspect(package, group):
    plan = load(package/'OpenFilm/draft-plan.json')
    key = hashlib.sha256(json.dumps(plan,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    reveals = load(package/'reveals.json')
    if key!=reveals['digest'] or key!=load(package/'comparison.json')['digest']:
        raise ValueError('revision mismatch')
    assets = {r['asset_id']:r for r in load(package/'OpenFilm/rights.json')['assets']}
    shots = []
    start = 0
    for s in plan['storyboard']['shots']:
        shots.append((start,start+s['duration_frames'],s))
        start += s['duration_frames']
    if start!=39095:
        raise ValueError('frame count')
    rows = []
    for a in range(0,start,1200):
        b = min(a+1200,start)
        meta = group/f'{a}-{b}.json'
        if not meta.exists():
            break
        m = load(meta)
        if (m['key'],m['from'],m['to'])!=(group.name,a,b):
            raise ValueError(meta)
        clip = group/(m['sha256']+'.mp4')
        if clip.resolve().parent!=group.resolve() or sha(clip)!=m['sha256']:
            raise ValueError(clip)
        lo,hi,shot = next(z for z in shots if z[0]<=a<z[1])
        d = a-lo
        row = dict(frame=a,segment_sha256=m['sha256'],shot=shot['shot_id'],source_frame=d)
        rows.append(row)
        if any(r['frames']['start']<=a<r['frames']['end'] for r in reveals['figure_records']):
            row['status']='OVERLAY_MANUAL'
            continue
        asset = assets[shot['asset_id']]
        src = package/'OpenFilm'/asset['path']
        if src.resolve().parent!=(package/'OpenFilm/assets/video').resolve() or sha(src)!=asset['sha256']:
            raise ValueError(src)
        raw = sample(src,[0,d,d+1] if hi>a+1 else [0,d])
        observed = sample(clip,[0,1])
        def mae(i,j):
            return round(float(np.abs(observed[i]-raw[j]).mean()),4)
        row.update(source_sha256=asset['sha256'],expected_mae=mae(0,d),initial_mae=mae(0,0),
                   next_mae=mae(1,d+1) if d+1 in raw else None)
        row['status']=('POSSIBLE_RESET' if d and mae(0,0)+2<mae(0,d) else
                       'CHECK' if mae(0,d)>5 else 'NO_RESET_DETECTED')
    return dict(candidate=key,group=group.name,completed=b if len(rows)==33 else len(rows)*1200,rows=rows)


if __name__=='__main__':
    result=inspect(*map(Path,sys.argv[1:]))
    print(json.dumps(result,indent=2))
