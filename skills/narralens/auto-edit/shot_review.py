"""Private, read-only keyframe checks on a registered knowledge export.

Run the command under the existing heavy guard. The client may request local analysis explicitly.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import folder_cut as fc
import studio_sources as sources


def identity(key, revision, chapter, *, runtime=None, shot=None):
    if runtime is None:
        import studio
    else:
        studio=runtime
    fc.require(type(chapter) is int and chapter > 0 and re.fullmatch('[a-f0-9]{12}',key),'chapter')
    fc.require(key in studio.ws.entries(studio.HOME),'registration')
    p = studio.project(key)
    doc = fc.read(sources.relative(p,'project.json'))
    fc.require(doc['mode']=='knowledge' and doc['id']==key and doc['revision']==revision,'revision')
    doc['staleShots'] = studio.director.stale_shots(doc)
    offsets = studio.shot_playback(p,doc)
    version = doc['versions'][-1]
    fc.require(offsets and version.get('manifestSha') and studio.watch_key(doc),'export')
    studio.director.check_imports(p,version.get('voiceProof',[]))
    movie = sources.relative(p.parent,version['path'])
    ends = offsets['starts'][1:]+[offsets['end']]
    points = [[i+1,(start+ends[i])//2] for i,start in enumerate(offsets['starts'])
              if doc['plan'][i].get('chapter',1)==chapter]
    fc.require(1<=len(points)<=12,'chapter size')
    if shot is not None:
        fc.require(type(shot) is int and any(n==shot for n,_ in points),'shot')
        start,end=offsets['starts'][shot-1],ends[shot-1]
        points=[[shot,n] for n in sorted({start+(end-start)*q//100 for q in (5,25,50,75,95)})]
    bind = dict(project=key,revision=revision,chapter=chapter,sha=version['sha'],
                manifest=version['manifestSha'],points=points,
                plan=hashlib.sha256(json.dumps(doc['plan'],sort_keys=True).encode()).hexdigest())
    if shot is not None:bind.update(sampleShot=shot)
    tag = hashlib.sha256(json.dumps(bind,sort_keys=True).encode()).hexdigest()
    return movie,bind,sources.plain(studio.HOME)/('review-'+tag+'.json')


def verify(rows, points):
    fc.require(isinstance(rows,list) and len(rows)==len(points),'length')
    result=[]
    for i,(row,(shot,frame)) in enumerate(zip(rows,points)):
        fc.require(type(row.get('index')) is int and row['index']==i and
                   re.fullmatch('[0-9a-f]{64}',row['sha256']),'order')
        text=row['hypothesis']
        fc.require(isinstance(text,str) and 0<len(text.strip())<=1024,'caption')
        result.append(dict(shot=shot,frame=frame,hypothesis=text.strip()))
    return result


def lookup(key,revision,chapter,*,runtime=None,shot=None):
    args=key,revision,chapter
    movie,bind,path=identity(*args,runtime=runtime,shot=shot)
    if sources.absent(path):
        return []
    fc.require(sources.plain(path).stat().st_size<=128*1024,'size')
    doc=fc.read(path)
    fc.require(doc['binding']==bind and fc.sha(movie)==bind['sha'] and
               identity(*args,runtime=runtime,shot=shot)==(movie,bind,path),'expired')
    return verify(doc['frames'],bind['points'])


def previous_frames(key,bind,path):
    """Only the immediately preceding export of this registered work is eligible."""
    import studio
    try:
        p=studio.project(key)
        current=fc.read(sources.relative(p,'project.json'))
        old=current['versions'][-2]
        rows=current['history'][-1]
        if studio.director.stale_shots(dict(current,plan=rows)):
            return []
        studio.director.check_imports(p,old.get('voiceProof',[]))
        previous=dict(bind,revision=old['revision'],manifest=old['manifestSha'],sha=old['sha'],
                      plan=hashlib.sha256(json.dumps(rows,sort_keys=True).encode()).hexdigest())
        tag=hashlib.sha256(json.dumps(previous,sort_keys=True).encode()).hexdigest()
        item=sources.plain(path.with_name('review-'+tag+'.json'))
        if item.stat().st_size>128*1024:
            return []
        doc=fc.read(item)
        if doc['binding']==previous:
            verify(doc['frames'],previous['points'])
            return doc['frames']
    except (OSError,IndexError,KeyError,TypeError,ValueError,AttributeError):
        pass
    return []


def analyse(stills,prior):
    hashes=[fc.sha(im) for im in stills]
    frames=[None]*len(stills)
    missing=[]
    for i,digest in enumerate(hashes):
        if i<len(prior) and prior[i]['sha256']==digest:
            frames[i]=prior[i]
        else:
            missing.append(i)
    if missing:
        raw=subprocess.check_output([sys.executable,'-B',Path(__file__).with_name('keyframe_caption.py'),
                                     *(stills[i] for i in missing)],timeout=900,stderr=subprocess.DEVNULL)
        fresh=json.loads(raw)
        verify(fresh,[(i,0) for i in missing])
        for i,row in zip(missing,fresh):
            fc.require(hashes[i]==row['sha256'],'digest')
            frames[i]=dict(row,index=i)
    return frames,len(missing)


def run(key,revision,chapter,shot=None):
    args=key,revision,chapter
    movie,bind,path=identity(*args,shot=shot)
    if lookup(*args,shot=shot):
        return 'cached'
    fc.require(fc.sha(movie)==bind['sha'],'changed')
    with tempfile.TemporaryDirectory() as tmp:
        stills=[]
        for number,frame in bind['points']:
            image=Path(tmp)/f'{number}-{frame}.png'
            subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-threads','1','-ss',
                            f'{frame/30:.8f}','-i',movie,'-an','-frames:v','1','-vf',
                            'scale=960:-2','-threads','1',image],check=True,timeout=40,
                           stderr=subprocess.DEVNULL)
            stills.append(image)
        frames,inferred=analyse(stills,previous_frames(key,bind,path))
        verify(frames,bind['points'])
    fd,name=tempfile.mkstemp(dir=path.parent,prefix='.review-')
    try:
        with os.fdopen(fd,'w',encoding='utf8') as out:
            json.dump(dict(binding=bind,frames=frames,inferred=inferred),out,ensure_ascii=False)
        fc.require(fc.sha(movie)==bind['sha'] and identity(*args,shot=shot)==(movie,bind,path),'expired')
        fc.require(sources.absent(path),'exists')
        os.link(name,path)
    finally:
        Path(name).unlink(missing_ok=True)
    return f'sampled={len(frames)} inferred={inferred}'


def prepare(key,revision,chapter,*,runtime,shot=None):
    """Explicit UI request only. Reuse the director's resource lane and registered home."""
    studio=runtime
    args=key,revision,chapter
    fc.require(studio.director.MODEL.acquire(False),'busy')
    try:
        fc.require(studio.director.ENCODER.acquire(False),'busy')
    finally:
        studio.director.MODEL.release()
    try:
        existing=lookup(*args,runtime=runtime,shot=shot)
        if existing:
            return existing
        model=Path(os.environ.get('NARRALENS_FLORENCE',
                   '/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/Florence-2-base-ft'))
        fc.require((model/'model.safetensors').is_file(),'vision model')
        repo=Path(__file__).resolve().parents[3]
        env=dict(os.environ,NARRALENS_REGISTRY=str(studio.HOME),NARRALENS_FLORENCE=str(model),
                 OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1')
        with tempfile.TemporaryDirectory() as tmp:
            log=Path(tmp)/'resources'
            code=subprocess.run([sys.executable,'tools/run-resource-bounded.py','--profile','heavy',
                                 '--allow-windows-paging','--observe-cache-disk-only',
                                 '--cache','var/main-transfer/NL-019/cache','--log',log,
                                 '--',sys.executable,'-B',Path(__file__).resolve(),key,revision,str(chapter),
                                 *([] if shot is None else [str(shot)])],
                                cwd=repo,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode
            fc.require(code not in (3,75),'vision wait')
            fc.require(code==0,'vision error')
        return lookup(*args,runtime=runtime,shot=shot)
    finally:
        studio.director.ENCODER.release()


if __name__=='__main__':
    try:
        print(run(sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]) if len(sys.argv)>4 else None))
    except Exception as exc:
        raise SystemExit('Local review unavailable: '+type(exc).__name__) from None
