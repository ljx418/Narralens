"""Local review of authorized NL-019 inputs. Never changes media or project files."""
import hashlib, json, math, time
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[3]/'var/main-transfer'
SRC, OUT = ROOT/'NL-019', ROOT/'NL-022'
cv2.setNumThreads(1)

def read(p):
    return json.loads(p.read_text())

def write(p, data):
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,allow_nan=False))
    tmp.replace(p)

def fingerprint(path):
    size=path.stat().st_size
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for pos in (0,size//2,max(0,size-65536)):
            stream.seek(pos)
            h.update(stream.read(65536))
    return h.hexdigest()

def measure(frame,t):
    small=cv2.resize(frame,(320,180),interpolation=cv2.INTER_AREA)
    gray=cv2.cvtColor(small,cv2.COLOR_BGR2GRAY)
    return dict(t=t,mean=round(gray.mean(),2),std=round(gray.std(),2),
                sharp=round(cv2.Laplacian(gray,cv2.CV_64F).var(),2))

def probe(row,ref,path,photo):
    if photo:
        with Image.open(path) as im:
            if im.format not in ('JPEG','PNG','WEBP','MPO') or im.width*im.height>60000000 or (im.format!='MPO' and getattr(im,'is_animated',False)):
                raise ValueError('unsupported')
            im.draft('RGB',(960,960))
            im.thumbnail((960,960))
            im=ImageOps.exif_transpose(im).convert('RGBA')
            im=Image.alpha_composite(Image.new('RGBA',im.size,'#11191d'),im).convert('RGB')
            im.save(OUT/(ref+'.jpg'),quality=88,exif=b'')
            return [measure(cv2.cvtColor(np.asarray(im),cv2.COLOR_RGB2BGR),0)]
    d=row['duration']
    if not math.isfinite(d) or d<=0: raise ValueError('duration')
    cap=cv2.VideoCapture(str(path),cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2])
    try:
        fps=cap.get(cv2.CAP_PROP_FPS)
        if fps<=0: raise ValueError('fps')
        last=max(0,d-1.5/fps)
        times=sorted({round(max(0,min(last,t)),4) for t in [0,.4,1.25,d/2,last-1.25,last-.4,last]})
        samples=[]; thumbs=[]
        for t in times:
            if t and not cap.set(cv2.CAP_PROP_POS_MSEC,t*1000):continue
            ok,frame=cap.read()
            if not ok:continue
            samples.append(measure(frame,t))
            thumbs.append(cv2.resize(frame,(192,108),interpolation=cv2.INTER_AREA))
        if thumbs:cv2.imwrite(str(OUT/(ref+'.jpg')),np.hstack([thumbs[i] for i in (0,len(thumbs)//2,-1)]))
        return samples
    finally: cap.release()

def scan(key):
    rows=read(SRC/(key+'.json'))
    root=Path(read(SRC/'metadata-sample.json')[key]['root']).resolve(strict=True)
    videos={Path(r['path']).stem.lower() for r in rows if r['path'].lower().endswith('.mp4')}
    dest=OUT/(key+'-samples.json')
    done=read(dest) if dest.exists() else {}
    for r in sorted(rows,key=lambda x:x['path'].lower().endswith('.mp4')):
        p=Path(r['path']).resolve()
        if not p.is_relative_to(root): raise ValueError('not authorized')
        ref=key+'-'+str(r['id'])
        photo=p.suffix.lower() in ('.jpeg','.jpg','.png','.webp','.mpo')
        if not photo and p.suffix.lower()!='.mp4':continue
        try:
            if p.stat().st_size!=r['size'] or fingerprint(p)!=r['sample']:raise ValueError('source changed')
            if done.get(ref,{}).get('sample')==r['sample'] and done[ref].get('points') and (OUT/(ref+'.jpg')).exists():continue
            start=time.monotonic()
            pts=probe(r,ref,p,photo)
            done[ref]=dict(points=pts,sample=r['sample'],image=photo,pair=photo and p.stem.lower() in videos,elapsed=round(time.monotonic()-start,3))
        except (ValueError,OSError,cv2.error,Image.DecompressionBombError):
            done[ref]=dict(points=[],sample=None,image=photo,pair=False)
        write(dest,done)
        if len(done)%10==0: print(key,len(done),flush=True)

if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    for k in ('food','travel'):scan(k)
