"""Offline, advisory only. Keep transcripts and feedback inside the local workspace."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time

import reaction
import folder_cut as fc
from folder_cut import album_session as session

RULES = [
    ('exclude',r'不要用|整段删|误拍|不能放'),
    ('silent',r'去掉原声|静音|不要原声|关掉声音'),
    ('detail',r'补充画面|作细节|当作伏笔'),
    ('anchor',r'一定要保留|最想留|作为开头|当主线'),
]
CUES = [('expectation',r'等了|期待|排队'),('contrast',r'没想到|结果却|居然|终于'),
        ('taste',r'味道|口感|好吃|太辣'),('memory',r'记得|想起|当时'),
        ('question',r'为什么|怎么会|凭什么'),('emotion_hint',r'开心|难过|失望|紧张')]


def meaning(text):
    actions = [k for k,p in RULES if re.search(p,text)]
    uncertain = re.search(r'不想|不用|不要去掉|别|取消|要不要|是不是|不确定|[?？]|不静音|不能静音|不要静音',text)
    action = actions[0] if len(actions)==1 and not uncertain else 'review'
    cues = [k for k,p in CUES if re.search(p,text)]
    return action,cues


def millis(value):
    h,m,s,ms=map(int,re.split('[:,.]',value))
    return ((h*60+m)*60+s)*1000+ms


def parse(srt):
    last=0
    for part in re.split(r'\n\s*\n',srt.strip().replace('\r','')):
        _,interval,words=part.split('\n',2)
        start,end=map(millis,interval.split(' --> '))
        fc.require(last<=start<end and words.strip(),'invalid ASR interval')
        last=start
        yield start,end,words.strip()


def locate(note,start,end,media):
    # Keep ambiguous seeks and cross-clip recollections for review.
    t=start/1000
    log=note.get('trace') or []
    prior=[x for x in log if x['at']<=t]
    if not prior:
        return None
    x=prior[-1]
    m=media.get(x['media'])
    if not m or any(y['media']!=x['media'] or y.get('event') in ('seeking','seeked','switch','resume')
                    for y in log if t<y['at']<end/1000):
        return None
    sec=x['from']
    if sec is not None:
        if x['playing']:
            if t-x['at']>1: return None
            sec+=(t-x['at'])*x['rate']
        if not m['first']<=sec*30<m['last']: return None
    return {'media':x['media'],'from':sec}


def verify(w,series,doc):
    fc.require(re.fullmatch('[a-z0-9_-]+',series) and not (w/series).is_symlink(),'album')
    a=fc.read(w/series/'album.json')
    fc.require(doc['format']=='narralens.reaction@1' and doc['account']==a['account']==fc.grant(w)[0]['account']
               and doc['session']==a['session']==session(w,a['route']['default']['mode'],series),'wrong album')
    return {m['id']:m for m in a['media']}


def analyse(w,series,path,out):
    start=time.monotonic()
    raw=path.read_bytes()
    doc=json.loads(raw)
    media=verify(w,series,doc)
    # Even a silent/withdrawn package invalidates previous derived candidates.
    pointer=w/('voice-'+doc['session']+'.json')
    current=fc.read(pointer) if pointer.exists() else {}
    digest=hashlib.sha256(raw).hexdigest()
    stale=set(current.get('superseded',[]))
    fc.require(digest not in stale,'old backup; explicitly renew approval in a new round')
    if current.get('digest') and current['digest']!=digest:
        stale.add(current['digest'])
    fc.write(pointer,dict(digest=digest,superseded=sorted(stale)))
    out.mkdir(mode=0o700)
    base=dict(session=doc['session'], account=doc['account'], package=hashlib.sha256(raw).hexdigest(),
              privacy='local-only',unit='recording_ms_half_open')
    records=[]; hints=[]
    for i,n in enumerate(doc['notes'],1):
        if n.get('removed') or n.get('revoked'):continue
        uri=n.get('voice') or n.get('screen')
        if not uri:continue
        row=dict(note=i,sha256=hashlib.sha256(uri.encode()).hexdigest(),status='pending',segments=[])
        records.append(row)
        try:
            text=reaction.transcribe(uri)
            if not text:continue
            segments=list(parse(text))
        except (ValueError,KeyError,OSError,subprocess.SubprocessError):
            row['status']='error'
            continue
        row['status']='unverified'
        for j,(a,b,words) in enumerate(segments,1):
            uid=f'{i}.{j}'
            src=locate(n,a,b,media)
            row['segments'].append(dict(id=uid,start=a,end=b,text=words,confidence=None))
            action,cues=meaning(words)
            hints.append(dict(note=i,id=uid,start=a,end=b,source=src,cues=cues,
                              action=action if src else 'review',state='suggested',uses=[]))
    fc.write(out/'transcript.json',dict(base,format='narralens.transcript@1',engine='SenseVoice Q8 + FSMN',model_files=reaction.MODEL_FILES,records=records))
    fc.write(out/'feedback.json',dict(base,format='narralens.feedback@1',items=hints))
    return dict(notes=len(records),segments=len(hints),pending=sum(not r['segments'] for r in records),
                seconds=round(time.monotonic()-start,3))


def command(root,argv):
    p=argparse.ArgumentParser()
    p.add_argument('work',type=Path)
    p.add_argument('series')
    p.add_argument('notes',type=Path)
    p.add_argument('name')
    p.add_argument('--use',type=Path,help='explicit local adoption receipt')
    a=p.parse_args(argv)
    w=a.work.resolve(strict=True)
    fc.require(w.is_relative_to(root.resolve()) and re.fullmatch('[a-z0-9_-]+',a.name),'workspace')
    if a.use:
        from voice_use import adopt
        raw=a.notes.read_bytes()
        notes=json.loads(raw)
        verify(w,a.series,notes)
        fc.require(fc.read(w/('voice-'+notes['session']+'.json'))['digest']==hashlib.sha256(raw).hexdigest(),
                   'superseded approval')
        return adopt(w,a.series,notes,raw,w/a.name,fc.read(a.use))
    return analyse(w,a.series,a.notes,w/a.name)
