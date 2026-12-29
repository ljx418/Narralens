"""Local-only proxy normalization and motion evidence; never infer animal behaviour."""
import json, subprocess, sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageOps
from style_cut import read, write, sha
from screen_media import measure
from quality_pass import dhash
from select_media import select

def motion_pair(prev,g):
    flow=cv2.calcOpticalFlowFarneback(prev,g,None,.5,2,13,2,5,1.2,0)[::3,::3]
    pan=np.median(flow,axis=(0,1))
    shift=float(np.linalg.norm(pan))
    motion=float(np.percentile(np.linalg.norm(flow-pan,axis=2),90))
    return shift,motion

def run(*cmd):
    subprocess.run(cmd, check=True)

def scan(d):
    index=read(d/'index/segment-index.json')
    out=d/'proxy'
    out.mkdir(exist_ok=True)
    photos=[]
    root=Path(index['roots'][0]).resolve()
    for p in sorted(root.rglob('*')):
        if p.suffix.lower() not in ('.jpg','.jpeg','.png','.webp') or not p.resolve().is_relative_to(root): continue
        with Image.open(p) as im:
            im=ImageOps.exif_transpose(im)
            photos.append(dict(sha=sha(p),size=im.size,hash=dhash(im),use='未选，保留动作连续性'))
    rows=[]
    for i,s in enumerate(index['sources']):
        p=(Path(s['root'])/s['relative_path']).resolve()
        if not p.is_relative_to(root) or sha(p)!=s['sha256']: raise ValueError('source changed')
        if any(r['sha']==s['sha256'] for r in rows): continue
        target=out/f'{i:02}.mp4'
        pts=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','V:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',str(p)]))
        times=[float(v['best_effort_timestamp_time']) for v in pts['frames']]
        audio=s['probe']['audio_stream_count']
        bg='[0:V:0]fps=30,split[b][f];[b]scale=180:320:force_original_aspect_ratio=increase,crop=180:320,boxblur=10,scale=720:1280,setsar=1[bg];[f]scale=720:1280:force_original_aspect_ratio=decrease,setsar=1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]'
        if not target.exists():
            tmp=target.with_suffix('.tmp.mp4')
            run('ffmpeg','-v','error','-y','-filter_complex_threads','2','-i',str(p),*([] if audio else ['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']),'-filter_complex',bg,'-map','[v]','-map','0:a:0' if audio else '1:a','-af','aresample=48000:async=1:first_pts=0,apad','-shortest','-c:v','libx264','-preset','veryfast','-crf','17','-threads','3','-video_track_timescale','90000','-c:a','aac','-ac','2','-b:a','192k',str(tmp))
            tmp.rename(target)
        cap=cv2.VideoCapture(str(target))
        prev=None
        metrics=[]
        while True:
            ok,f=cap.read()
            if not ok: break
            if s['probe']['display_width']>s['probe']['display_height']: f=f[440:840]
            sm=cv2.resize(f,(108,192 if f.shape[0]>f.shape[1] else 60),interpolation=cv2.INTER_AREA)
            g=cv2.cvtColor(sm,cv2.COLOR_BGR2GRAY)
            shift=motion=0.
            if prev is not None:
                shift,motion=motion_pair(prev,g)
            prev=g
            metrics.append(dict(**measure(f,len(metrics)/30),pan=round(shift,4),motion=round(motion,4)))
        cap.release()
        if abs(len(metrics)/30-s['probe']['duration_us']/1e6)>.15: raise ValueError('proxy duration')
        sample=dict(sample=s['sha256'],points=metrics[::6],image=False)
        choice=select(dict(duration=len(metrics)/30,sample=s['sha256']),sample,None)
        rows.append(dict(id=i,sha=s['sha256'],proxy_sha=sha(target),pts=times,metrics=metrics,selection=choice,audio=audio))
    write(d/'scan.json',dict(videos=rows,photos=photos))
def picture(d):
    # Music-only cuts have no authority to infer or splice untranscribed dialogue.
    v=d/'picture'
    v.mkdir()
    for p in (d/'proxy').glob('[0-9][0-9].mp4'):
        run('ffmpeg','-v','error','-n','-i',str(p),'-map','0:V:0','-c:v','copy','-an',str(v/p.name))
    write(d/'picture.json',{p.name:sha(p) for p in v.glob('*.mp4')})

if __name__=='__main__':
    folder=Path(sys.argv[1])
    if len(sys.argv)==2:scan(folder)
    picture(folder)
