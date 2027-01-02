"""One local window over existing candidate files. No formal project writes."""
import progressive
import codex_session
import argparse, os, time, fcntl, hashlib
import workspace as ws, studio_sources as sources, studio_director as director
import json
import math
import mimetypes
import re
import sys
import secrets
import subprocess
import threading
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from album import session, refresh, propose
from voice_review import analyse, verify
import folder_cut as fc

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2] / 'var/main-transfer/NL-029'
HOME = Path(os.environ.get('NARRALENS_REGISTRY',ROOT/'studio'))
LOCK = threading.RLock()
ASR = threading.Lock()


# Transient UI telemetry only. Keep it independent of the workspace and model locks.
IMPORT_LOCK=threading.Lock()
PROGRESS_LOCK=threading.Lock()
IMPORT_ACTIONS={'research','emotion','direct-take','open','file','link','scan','relink','unlink','collect','default','attach'}
_import_state={}


def progress(phase,done=0,total=0,percent=None):
    now=time.monotonic()
    with PROGRESS_LOCK:
        if not _import_state:return
        _import_state.update(phase=phase,done=done,total=total,percent=percent,touched=now)


def other_import():
    """Observe an earlier desktop server only while it owns the workspace lock."""
    if not HOME.is_dir():return None
    try:
        keys=ws.entries(HOME)
    except (OSError,ValueError):return None
    for key in keys:
        try:
            reg=HOME/(key+'.links.json')
            if not reg.is_file():continue
            p=ws.resolve(HOME,key)
            lock=p/'write.lock'
            if not lock.is_file() or lock.is_symlink():continue
            with lock.open('rb') as stream:
                try:
                    fcntl.flock(stream,fcntl.LOCK_SH|fcntl.LOCK_NB)
                    continue
                except BlockingIOError:pass
            epoch=fc.read(sources.plain(reg))['epoch']
            if not re.fullmatch('[0-9a-f]{16}',epoch):continue
            w=sources.relative(p,'source-'+epoch)
            if fc.read(p/'project.json').get('source')==w.name:continue
            rows=fc.read(sources.plain(w/'discovery.json'))['items']
            total=sum(1 for r in rows.values() if r['status']=='keep' and r['kind'] in ('photo','video'))
            a=sources.plain(w/'album')
            files=[f for f in a.iterdir() if not f.is_symlink() and f.suffix in ('.jpg','.mp4')]
            done=sum(f.suffix=='.jpg' for f in files)
            now=time.time()
            last=max([a.stat().st_mtime]+[f.stat().st_mtime for f in files])
            return dict(active=True,phase='proxy',elapsed=max(0,int(now-reg.stat().st_mtime)),
                        updated=max(0,int(now-last)),done=done,total=max(total,done),percent=None,
                        bytes=sum(f.stat().st_size for f in files),external=True)
        except (OSError,KeyError,ValueError,TypeError):continue
    return None


def import_status():
    now=time.monotonic()
    with PROGRESS_LOCK:
        state=dict(_import_state)
    if not state:return other_import() or dict(active=False)
    return dict(active=True,elapsed=max(0,int(now-state.pop('started'))),
                updated=max(0,int(now-state.pop('touched'))),**state)


def importing(name,fn,*args):
    if name not in IMPORT_ACTIONS:return fn(*args)
    fc.require(IMPORT_LOCK.acquire(blocking=False),'busy')
    try:
        fc.require(not other_import(),'busy')
        now=time.monotonic()
        with PROGRESS_LOCK:
            phase='discover' if name in ('scan','collect','unlink') else 'picker'
            _import_state.update(started=now,touched=now,phase=phase,done=0,total=0,percent=None)
        return fn(*args)
    finally:
        with PROGRESS_LOCK:_import_state.clear()
        IMPORT_LOCK.release()


def project(key):
    fc.require(re.fullmatch('[a-f0-9]{12}',key),'project')
    if key in ws.entries(HOME):return sources.checked(ws.resolve(HOME,key))
    p = HOME/key
    fc.require(not p.is_symlink() and (p/'project.json').is_file(),'project')
    return p


def local(name):
    path = (ROOT/name).resolve(strict=True)
    fc.require(path.is_relative_to(ROOT) and not path.is_relative_to(HOME),'candidate path')
    return path


def _lock(lock):
    """One writer per work. A busy lock is a normal condition, not an opaque failure."""
    try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:raise ValueError('busy') from None


def review_route(p):
    # Only already registered workspaces in the acceptance tree qualify.
    if p.name=='.narralens' and len(p.parents)>2 and p.parents[2]==HERE.parents[2]/'创作验收':
        route=p.parents[1].name
        if route in ('Codex','云端','本机27B','混合智能内部复核'):return route
    return None


def has_review(p,data):
    # An index hint only. Playback/export still use the original validation path.
    try:
        v=data['versions'][-1]
        rev=data['revision']
        if v['revision']!=rev or not re.fullmatch('[a-f0-9]{10}',rev):return False
        if not re.fullmatch(r'(idea|source)-[a-f0-9]+/(work/)?cut-[a-f0-9]+',v['source']):return False
        for key,ext in [('path','.mp4'),('cover','.jpg')]:
            name=sources.EXPORT+'/'+rev+ext
            if v[key]!=name or not sources.relative(p.parent,name).is_file():return False
        report=fc.read(sources.relative(p,v['source']+'/main-review.json'))
        expected=5400  # Legacy fixed-duration acceptance matrix.
        if review_route(p)=='混合智能内部复核':
            if data.get('mode')!='knowledge' or director.stale_shots(data):return False
            expected=sum(round((r['end']-r['start'])*30) for r in data['plan'])
            if expected<=0 or not report.get('fullDecode') is True:return False
        return (report['revision']==rev and report['sha']==v['sha']
                and report['frames']==expected and report['unique']==len(data['plan'])
                and any(x.get('codec_type')=='audio' or x.get('codec_name')=='aac'
                        for x in report['probe']['streams']))
    except (OSError,ValueError,TypeError,IndexError,KeyError,AttributeError):
        return False


def shot_playback(p,data):
    """Expose frame offsets only for a current export with valid evidence."""
    try:
        v=data['versions'][-1]
        rev=data['revision']
        idea=data.get('mode')=='knowledge'
        pattern='idea-[a-f0-9]+/work/cut-[a-f0-9]+' if idea else 'source-[a-f0-9]+/cut-[a-f0-9]+'
        if (data.get('staleShots')
                or not re.fullmatch('[a-f0-9]{10}',rev) or v['revision']!=rev
                or not re.fullmatch(pattern,v['source'])
                or v['path']!=sources.EXPORT+'/'+rev+'.mp4'
                or not sources.relative(p.parent,v['path']).is_file()):
            return None
        raw=sources.relative(p,v['source']+'/manifest.json').read_bytes()
        if 'manifestSha' in v and hashlib.sha256(raw).hexdigest()!=v['manifestSha']:return None
        clips=json.loads(raw)['clips']
        if not clips or len(clips)!=len(data['plan']):return None
        offset=0
        frames=[]
        if not idea:
            if v['source'].split('/')[0]!=data.get('source'):return None
            blocked,silent=director.decisions(p)
            live={r['id']:r for r in data['refs'] if 'start' in r and 'end' in r}
        for row,clip in zip(data['plan'],clips):
            count=clip['frames']
            if not idea:
                key=row['id']
                ref=live[key]
                if (clip['id']!=key.split('-')[0] or clip['id'] in blocked
                        or clip['base']!=round(row['start']*30) or clip['mute']!=row['mute']
                        or not ref['start']<=row['start']<row['end']<=ref['end']
                        or count!=(round(row['end']*30)-round(row['start']*30))//3*3
                        or (not row['mute'] and (data.get('audio') is not True or ref['mute'] or key in silent))):
                    return None
            if type(count) is not int or count<=0 or clip['output_frame']!=offset:return None
            if idea and 'voiceFrames' in row and row['voiceFrames']>count:return None
            frames.append(offset)
            offset+=count
        return dict(revision=rev,film=len(data['versions'])-1,starts=frames,end=offset)
    except (OSError,ValueError,TypeError,IndexError,KeyError,AttributeError):
        return None


def watch_key(data):
    """A playback bookmark is client state, never a revision or playback grant."""
    versions=data.get('versions') or []
    if not versions:return None
    v=versions[-1]
    rev=v.get('revision')
    sha=v.get('sha')
    if (not isinstance(rev,str) or not re.fullmatch('[a-f0-9]{10}',rev)
            or not isinstance(sha,str) or not re.fullmatch('[a-f0-9]{64}',sha)
            or v.get('path')!=f'{sources.EXPORT}/{rev}.mp4'):return None
    return hashlib.sha256(f"{data['id']}/{rev}/{sha}".encode()).hexdigest()


def watch_mark(p,key):
    try:
        data=fc.read(sources.relative(p,'watch-position.json'))
        at=data['seconds']
        if data['key']==key and type(at) in (float,int) and 0<=at<86400:return at
    except (OSError,ValueError,KeyError,TypeError,OverflowError):
        pass
    return 0


def save_watch(x):
    with LOCK:
        p=project(x['id'])
        fc.require(p.name=='.narralens','project')
        at=x['seconds']
        fc.require(type(at) in (float,int) and 0<=at<86400,'position')
        key=watch_key(fc.read(p/'project.json'))
        fc.require(key and key==x['key'],'stale')
        tmp=p/('.watch-'+secrets.token_hex(12))
        stream=tmp.open('x',encoding='utf8')
        try:
            with stream:json.dump(dict(key=key,seconds=at),stream,allow_nan=False)
            tmp.replace(p/'watch-position.json')
        finally:tmp.unlink(missing_ok=True)
        return dict(saved=True)


def trial_present(p):
    """Whether the handoff file this trial would read is present.

    Presence only: it says there is something to verify, never that the trial
    succeeded. No audio is read, nothing is written and no path is returned.
    """
    try:
        path=sources.plain(p/'narration-receipt.json')
    except (OSError,ValueError):
        return False
    return path.is_file()


def info(p):
    data = fc.read(p/'project.json')
    data['reviewRoute']=review_route(p)
    data['reviewReady']=bool(data['reviewRoute'] and has_review(p,data))
    if p.name=='.narralens':

        data.setdefault("pending",None)
        data.pop("recipeBook",None)  # Only the session engine needs recipe history.
        data.update(managed=True,codexAvailable=codex_session.available(),staleShots=director.stale_shots(data),refs=director.references(p,data),links=linked(data['id']),task=director.status(p))
        if data.get('mode')=='knowledge':
            data['trialPresent']=trial_present(p)
        if any(t.get('observations') for t in data.get('dialog',[])):
            # 手记不可读时一律标失效：撤权或改动后不得留下看似可用的旧事件。
            # decisions 读 notes.json：文件不可读、JSON 非法、缺 notes/decision/media 键或类型不对。
            try:
                excluded,_=director.decisions(p)
                live={r['id'] for r in data['refs'] if 'start' in r and r['id'].split('-')[0] not in excluded}
            except (OSError,ValueError,KeyError,TypeError,AttributeError):
                live=set()
            for turn in data['dialog']:
                for event in turn.get('observations',[]):
                    event['invalid']=event.get('sourceEpoch')!=data.get('source') or event.get('id') not in live
        data['canUndo']=bool(data.pop('history',None))
        data['canRedo']=bool(data.pop('future',None))
    data['shotPlayback']=shot_playback(p,data) if p.name=='.narralens' else None
    if data.get('mode')=='knowledge':
        import emotion_reference
        data['voiceDirections']=emotion_reference.active_directions(data)
        digest=director.evidence(data)
        for turn in data.get('dialog',[]):
            turn.pop('voiceCue',None)
            turn.pop('visualOptions',None)
            options=director.suggested_actions(turn,digest)
            if options:turn['visualOptions']=options
    # Undo/redo assigns a new revision. Never equate matching titles or durations.
    for turn in data.get('dialog',[]):
        turn.pop('matchesExport',None)
        if data['shotPlayback'] and turn.get('state')=='apply' and turn.get('plan')==data['plan']:
            turn['matchesExport']=True
    # The web client only needs the association state, never local source details.
    for entry in [data,data.get('pending'),*data.get('dialog',[])]:
        for row in (entry or {}).get('plan') or []:
            if isinstance(row,dict) and 'narrationImport' in row:row['narrationImport']=True
    key=watch_key(data) if p.name=='.narralens' else None
    films = data.pop('versions',[])
    data['films'] = [dict(title=x['title'],url=f"film/{data['id']}/{i}") for i,x in enumerate(films)]
    if p.name=='.narralens':
        for item,version in zip(data['films'], films):
            rev=version.get('revision')
            if isinstance(rev,str) and re.fullmatch('[a-f0-9]{10}',rev):
                item['revision']=rev
    if key:data['films'][-1].update(watchKey=key,resumeAt=watch_mark(p,key))
    data['album'] = bool(data.pop('book',None))
    return data


def book(p):
    name=fc.read(p/'project.json')['book']
    path=sources.relative(p,name) if p.name=='.narralens' else local(name)
    a = fc.read(path/'album.json')
    w = path.parent
    if p.name=='.narralens':
        grant=fc.read(sources.plain(w/'grant.json'))
        fc.require(grant.get('owner')==fc.read(p/'identity.json')['id'],'scope')
        sources.roots(w,grant)
    g,_,_=fc.catalog(w)
    fc.require(a['series']==path.name and a['account']==g['account'] and
               session(w,a['route']['default']['mode'],path.name)==a['session'],'rescan')
    return path,a


def register(key,folder,movie,title):
    p=project(key)
    data=fc.read(p/'project.json')
    fc.require(p.name!='.narralens','legacy only')
    if folder:
        path=local(folder.resolve())
        a=fc.read(path/'album.json')
        verify(path.parent,path.name,dict(a,format='narralens.reaction@1'))
        fc.require(not data.get('book') and a['route']['default']['mode']==data['mode'],'different album or mode')
        data['book']=str(path.relative_to(ROOT))
    if movie:
        path=local(movie.resolve())
        fc.require(path.suffix.lower()=='.mp4' and title and path.stat().st_size,'movie')
        data.setdefault('versions',[]).append(dict(title=title,path=str(path.relative_to(ROOT)),sha=fc.sha(path)))
    fc.write(p/'project.json',data)


def save_notes(p,doc):
    path,a=book(p)
    w=path.parent
    verify(w,path.name,doc)
    fc.require(isinstance(doc['notes'],list) and type(doc['round']) is int,'notes')
    f=p/'notes.json'
    if f.exists():
        old=fc.read(f)['notes']
        if any(n.get('revoked') or n.get('removed') or not set(n.get('uses',[])).issuperset(
                old[i].get('uses',[]) if i<len(old) else []) for i,n in enumerate(doc['notes'])) or len(old)>len(doc['notes']):
            pointer=w/('voice-'+doc['session']+'.json')
            if pointer.exists():
                prior=fc.read(pointer)
                fc.write(pointer,dict(digest='withdrawn',superseded=list(set(prior.get('superseded',[])+[prior['digest']]))))
            (p/'speech.json').unlink(missing_ok=True)
            for r in p.glob('speech-*'):
                if re.fullmatch('speech-[a-f0-9]{12}',r.name) and not r.is_symlink():
                    for file in ['transcript.json','feedback.json']:(r/file).unlink(missing_ok=True)
    fc.write(p/'notes-next.json',doc)
    (p/'notes-next.json').replace(f)
    state=refresh(w,a,doc)
    # Only the decision and source handle leave the private note file.
    try:
        chosen=propose(w,a,doc)
        chosen.update(state)
    except (ValueError, KeyError, TypeError):
        chosen=dict(state="awaiting_selection",**state)
    fc.write(p/'selection.json',chosen)
    return dict(saved=True)


def speech(p,retry=False):
    path,a=book(p)
    with ASR:
        with LOCK:
            # A different local candidate directory for each analysis. No stage is published until complete.
            rev=p/('speech-'+secrets.token_hex(6))
            digest=fc.sha(p/'notes.json')
            cached=speech_data(p)
            if cached and not retry:return cached
        result=analyse(path.parent,path.name,p/'notes.json',rev)
        with LOCK:
            fc.require(fc.sha(p/'notes.json')==digest,'notes changed')
            fc.write(p/'speech.json',dict(digest=digest,folder=rev.name))
            return speech_data(p)


def speech_data(p):
    if not (p/'speech.json').exists():return []
    status=fc.read(p/'speech.json')
    fc.require(re.fullmatch('speech-[0-9a-f]{12}',status['folder']),'revision')
    if status['digest']!=fc.sha(p/'notes.json'):
        # Reuse unchanged recordings when only written notes/decisions have changed.
        import hashlib
        current=fc.read(p/'notes.json')['notes']
        before=fc.read(p/status['folder']/'transcript.json')['records']
        if [(n['note'],n['sha256']) for n in before] != [
            (i, hashlib.sha256((n.get('voice') or n.get('screen')).encode()).hexdigest())
            for i,n in enumerate(current,1) if not n.get('revoked') and not n.get('removed')
            and (n.get('voice') or n.get('screen'))]:return []
    return [fc.read(p/status['folder']/file) for file in ('transcript.json','feedback.json')]


def choose_folder():
    # Native dialog only. No client-supplied filesystem paths or PowerShell code.
    script=HERE.parents[2]/'tools/windows/Choose-Folder.ps1'
    native=subprocess.check_output(['wslpath','-w',script],text=True).strip()
    value=subprocess.check_output(['powershell.exe','-NoProfile','-STA','-ExecutionPolicy','Bypass',
                                   '-File',native],timeout=300).decode('utf8').strip()
    if not value:return None
    fc.require(re.match(r'^[a-zA-Z]:\\.+',value),'local folder only')
    return sources.rootdir(Path(subprocess.check_output(['wslpath','-u',value],text=True).strip()))


def attach(key,sound):
    import album
    p=project(key)
    data=info(p)
    fc.require(p.name!='.narralens','legacy only')
    fc.require(not data['album'] and data['mode'] in album.FIELD and type(sound) is bool,'already attached')
    source=choose_folder()
    if not source:return dict(cancelled=True)
    progress('discover')
    fc.require(source.is_dir() and not source.is_relative_to(HOME) and not HOME.is_relative_to(source),
               'use an independent source directory')
    w=ROOT/('footage-'+key+'-'+secrets.token_hex(3))
    w.mkdir()
    fc.write(w/'grant.json',dict(scope='local-preview',account='local_'+key,root=str(source),
                                audio=sound,evidence='local studio folder selection'))
    with ASR:
        subprocess.run([sys.executable,'-B',HERE/'direct.py','folder',w,'scan'],cwd=HERE.parents[2],
                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
        album.build(w,w/'album',data['mode'],progress=progress)
    with LOCK:register(key,w/'album',None,None)
    return info(p)


def action(name,x):
    if name=='create':
        title=x['title'].strip()
        fc.require(0<len(title)<=120 and x['mode'] in ['food','travel','life','walk','knowledge'],'creation')
        p=HOME/secrets.token_hex(6)
        p.mkdir()
        fc.write(p/'project.json',dict(id=p.name,title=title,brief=str(x.get('brief','')),mode=x['mode'],comments=[],position=0))
        fc.write(HOME/'recent.json',dict(last=p.name))
        return info(p)
    p=project(x['id'])
    data=fc.read(p/'project.json')
    if name=='pick':
        if data.get('progressive'):
            progressive.worker(p,data)
        if not review_route(p):fc.write(HOME/'recent.json',dict(last=data['id']))
    elif name=='brief':
        current=data.get('brief','')
        fc.require(x.get('expectedBrief',current)==current,'brief changed')
        if current!=x['brief']:fc.require(not data.get('pending'),'pending')
        data['brief']=str(x['brief'])
        fc.write(p/'project.json',data)
    elif name=='comment':
        fc.require(x['film'] in [v['url'] for v in info(p)['films']] and
                   math.isfinite(x['at']) and x['at']>=0 and x['text'].strip(),'comment')
        data['comments'].append(dict(film=x['film'],at=x['at'],text=x['text']))
        data['position']=x['at']
        fc.write(p/'project.json',data)
    else:raise ValueError()
    return info(p)


def recent():
    result=[]
    for key in [*ws.entries(HOME),*(p.parent.name for p in HOME.glob('*/project.json'))]:
        try:result.append(info(project(key)))
        except (OSError,KeyError,ValueError):
            result.append(dict(id=key,title='作品离线 · 请重新打开原文件夹',offline=True,managed=True))
    return result


def choose_file(*, emotion=False, research=False):
    code="""Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$d=New-Object Windows.Forms.OpenFileDialog
if ($d.ShowDialog() -eq 'OK') { [Console]::WriteLine($d.FileName) }
$d.Dispose()"""
    value=subprocess.check_output(['powershell.exe','-NoProfile','-STA','-Command',code],timeout=300).decode().strip()
    if not value:return None
    fc.require(re.match(r'^[a-zA-Z]:\\.+',value),'local')
    path=sources.plain(Path(subprocess.check_output(['wslpath','-u',value],text=True).strip()))
    if research:return path
    if emotion:
        fc.require(path.name=='handoff.json','emotion invalid')
        return path
    fc.require(path.suffix.lower() in fc.VIDEO|fc.PHOTO|fc.AUDIO and '.narralens' not in path.parts,'file')
    return path


def linked(key):
    reg=HOME/(key+'.links.json')
    if not reg.exists():return []
    grants=fc.read(reg)
    files=grants.get('files',[])
    return [dict(index=i,label=Path(path).name,online=Path(path).exists(),
                 file=i in files or Path(path).is_file())
            for i,path in enumerate(grants['links']) if i and path]


def queue_status(key,x=None):
    p=project(key)
    data=fc.read(p/'project.json')
    fc.require(data['id']==key and p.name=='.narralens','scope')
    w=progressive.worker(p,data)
    sources.roots(w.w,w.g)
    if x:w.command(x)
    return dict(w.snapshot(),refs=director.references(p,data))


def chat_snapshot(data):
    # Retry only the same local turn against the same work, including permissions.
    raw=json.dumps(data,sort_keys=True,ensure_ascii=False).encode()
    return hashlib.sha256(raw).hexdigest()


class WaitingForGPU(ValueError):
    pass


def review_pack(path):
    """Read the selected file only. No sibling traversal or active HTML."""
    import research_pack as rp
    try:
        path=sources.plain(path)
        fc.require(path.is_file() and path.suffix.lower() in ('.htm','.html'),'research')
        pack=rp._read_html_pack(path, check_siblings=False)
        brief=rp.validate_brief(pack['brief'])
        prod=pack['production']
        if prod is not None:rp.validate_production(prod,brief,pack['warnings'])
        rows=[brief['intent']['central_question']]
        for item in brief['materials']:
            rows.append(' '.join([item['id'],item['verification'],item['text'],*item['source_urls']]))
        rows.extend(f"{part['heading']} · {part['point']} {' '.join(part['material_ids'])}"
                    for part in brief['draft']['outline'])
        text='\n'.join(' '.join(line.split()) for line in rows)
        fc.require(len(text.encode('utf-16-le'))<=4000,'research size')
        return dict(title=brief['title'][:60],brief=text)
    except (rp.PackError,KeyError,TypeError,RecursionError,OSError) as exc:
        raise ValueError('research') from exc


def desk(action_name,x):
    if action_name=='research':
        fc.require(x=={},'scope')
        path=choose_file(research=True)
        return review_pack(path) if path else dict(cancelled=True)
    if action_name in ('emotion','recorder'):
        import emotion_reference
        fc.require(set(x)=={'id'},'scope')
        p=project(x['id'])
        data=fc.read(p/'project.json')
        fc.require(data['id']==x['id'] and data['mode']=='knowledge','scope')
        if action_name=='recorder':
            # Reveal only. Never launch third-party code or request microphone access.
            recorder=HERE.parents[3]/'Draqiva/recorder/Open-Recorder.cmd'
            if not recorder.is_file() or recorder.resolve()!=recorder:
                return dict(message='未找到本机录音台。已有交接单仍可直接核验。')
            location=subprocess.check_output(['wslpath','-w',recorder],text=True).strip()
            subprocess.Popen(['explorer.exe','/select,',location])
            return dict(message='请自行打开选中的 Open-Recorder.cmd，阅读用途后再决定是否录制。')
        path=choose_file(emotion=True)
        if not path:return dict(cancelled=True)
        fc.require(p==project(x['id']),'scope')
        return emotion_reference.inspect(path)
    if action_name=='queue':
        return queue_status(x['id'],x)
    if action_name=='cancel':return director.cancel(x['id'])
    pick=None
    if action_name=='direct-take':
        import emotion_reference
        fc.require(set(x)=={'id','moods','revision'} and isinstance(x['moods'],list)
                   and 1<=len(x['moods'])<=6 and all(isinstance(m,str) and m in emotion_reference.EMOTIONS for m in x['moods']),'scope')
        target=project(x['id'])
        current=fc.read(target/'project.json')
        fc.require(current.get('mode')=='knowledge' and current.get('revision')==x['revision']
                   and len(current.get('plan',[]))==len(x['moods']) and not current.get('pending'),'stale')
        snapshot=chat_snapshot(current)
        pick=choose_file(emotion=True)
        if not pick:return dict(cancelled=True,message='已取消，原方案未变。')
    if action_name in ('open','link','default','file','relink'):
        file=action_name=='file'
        if action_name=='relink':
            project(x['id'])
            file=next(i['file'] for i in linked(x['id']) if i['index']==x['index'])
        pick=choose_file() if file else choose_folder()
        if not pick:return dict(message='已取消')
        progress('discover')
        if not file:sources.rootdir(pick)
    with LOCK:
        if action_name=='default':
            ws.set_default(HOME,pick)
            return dict(message='新建位置已修改')
        if action_name in ('new','open'):
            mode=x.get('mode','life')
            fc.require(mode in ('food','walk','life','travel','knowledge','talking','script','music'),'mode')
            if pick:
                fc.require(not (pick/'.narralens').exists() or (pick/'.narralens/identity.json').is_file(),'unknown metadata')
                p=ws.open_folder(HOME,pick)
            else:
                parent=ws.default(HOME)
                parent.mkdir(parents=True,exist_ok=True)
                p=ws.create(HOME,x['title'].strip(),sources.rootdir(parent))
            sources.checked(p)
            identity=fc.read(p/'identity.json')
            key=identity['id']
            if not (p/'project.json').exists():
                fc.write(p/'project.json',dict(id=key,title=identity['title'],brief=x.get('brief',''),mode=mode,
                                                comments=[],dialog=[],position=0,plan=[],revision=''))
            if not review_route(p):fc.write(HOME/'recent.json',dict(last=key))
        else:
            key=x['id']
            if action_name=='remove':
                progressive.stop_workspace(key)
                ws.remove(HOME,key)
                return dict(message='已移出列表，文件保留')
            p=sources.checked(ws.resolve(HOME,key))
        data=fc.read(p/'project.json')
        fc.require(data['id']==key,'identity')
        if action_name=='reveal':
            if 'film' in x:
                index=x['film']
                versions=data.get('versions',[])
                fc.require(type(index) is int and 0<=index<len(versions),'stale')
                item=versions[index]
                director.check_imports(p,item.get('voiceProof',[]))
                fc.require(re.fullmatch(sources.EXPORT+r'/[0-9a-f]{10}\.mp4',item['path']),'export only')
                movie=sources.relative(p.parent,item['path'])
                fc.require(movie.is_file() and fc.sha(movie)==item['sha'],'changed movie')
                location=subprocess.check_output(['wslpath','-w',movie],text=True).strip()
                subprocess.Popen(['explorer.exe','/select,',location])
                return dict(message='已请求在导出目录中选中此版本')
            subprocess.Popen(['explorer.exe',subprocess.check_output(['wslpath','-w',p.parent],text=True).strip()])
            return dict(message='已打开作品目录')
        if action_name in ('new','open') and (data.get('source') or not pick or data['mode']=='knowledge'):
            return dict(project=info(p))
    if action_name=='voice':
        import reaction,voice_review
        start=time.monotonic()
        with ASR:
            parts=list(voice_review.parse(reaction.transcribe(x['uri'])))
        return dict(transcript=' '.join(t for _,_,t in parts),segments=parts,seconds=time.monotonic()-start,
                    message='已识别，请核对再发送' if parts else '未识别，请重试')
    with (p/'write.lock').open('a') as lock:
        _lock(lock)
        data=fc.read(p/'project.json')
        result={}
        initial_brief=data['brief']
        if action_name in ('open','scan','file','link','unlink','relink','collect'):
            reg=HOME/(key+'.links.json')
            links=fc.read(reg)['links'] if reg.exists() else ['']
            if action_name=='collect':sources.collect(p,data)
            if action_name=='unlink':
                if 'index' in x:
                    ix=x['index']
                    fc.require(type(ix) is int and 0<ix<len(links),'index')
                    links.pop(ix)
                else:links=['']
            if action_name in ('link','file') and str(pick) not in links:links.append(str(pick))
            if action_name=='relink':
                ix=int(x['index'])
                fc.require(0<ix<len(links),'index')
                links[ix]=str(pick)
                data['relink']=ix
            data['previousSource']=data.get('source')
            if (action_name=='open' and not data.get('source')
                and not reg.exists() and progressive.register(HOME,p,data,x.get('sound') is True)):
                progressive.worker(p,data)
                return dict(project=info(p),message='作品已打开，素材在后台逐条准备')
            if data.get('progressive'):
                fc.require(not progressive.worker(p,data).snapshot()['active'],'busy')
                if action_name=='scan' and progressive.register(HOME,p,data,x.get('sound') is True,rescan=True):
                    progressive.worker(p,data)
                    return dict(project=info(p),message='已刷新，未变预览继续使用')
            with ASR,LOCK:
                for k in ['comments','position','brief']:data[k]=fc.read(p/'project.json')[k]
                data.pop('pending',None)
                sources.index(HOME,p,data,links,x.get('sound') is True,progress=progress)
            result=dict(message='已整理素材' if data['book'] else '暂无通过初筛的画面')
        elif action_name=='direct-take':
            import copy
            fc.require(p==target and data['mode']=='knowledge' and data['id']==x['id']
                       and snapshot==chat_snapshot(data) and data.get('revision')==x['revision'],'stale')
            fc.require(not data.get('pending'),'pending')
            fc.require(len(data['plan'])==len(x['moods']) and not director.stale_shots(data),'evidence')
            candidate=emotion_reference.direct_plan(p,data['plan'],pick,x['moods'])
            director.check_imports(p,candidate)
            work=copy.deepcopy(data)
            director.save_plan(work,candidate)
            name='、'.join(emotion_reference.EMOTIONS[m] for m in x['moods'])
            msg=f'{name}首选原录，仅本机试配。按实际录音保留足够镜长，替换原配音和拟音。'
            work['dialog'].append(dict(user='预览逐句原录 · '+name,answer=msg,refs=[],engine='local-command'))
            result=director.stage(p,data,work,dict(preview=True),dict(message=msg))
        elif action_name=='selection':
            selection=fc.read(p/'selection.json')
            fc.require(selection.get('shots') and selection['discovery']==fc.sha(book(p)[0].parent/'discovery.json'),'select source')
            plan=[]
            for shot in selection['shots']:
                a=shot['offset']/30
                b=a+shot['frames']/30
                match=next(r for r in director.references(p,data) if r['id'].startswith(shot['ref']+'-') and r['start']<=a and b<=r['end']+1e-7)
                plan.append(dict(match,start=a,end=b,mute=shot['mute'] or match['mute']))
            director.save_plan(data,plan)
            result=dict(message='已按相册取舍建立分镜')
        elif action_name=='chat':
            previous_turns=len(data.get('dialog',[]))
            snapshot=chat_snapshot(data)
            if 'retrySnapshot' in x:
                fc.require(x.get('provider') in (None,'local') and x['retrySnapshot']==snapshot,'stale')
            try:
                result=director.propose(p,data,x)
            except ValueError as exc:
                if str(exc)!='gpu busy' or x.get('provider') not in (None,'local'):raise
                # The request never reached inference. Release write.lock before waiting.
                wait=WaitingForGPU('gpu busy')
                wait.snapshot=snapshot
                raise wait from exc
            if data['mode']=='knowledge' and len(data.get('dialog',[]))==previous_turns+1:
                data['dialog'][-1]['contextDigest']=director.evidence(data)
            # Parse normalized commands, but replay exactly what the author sent.
            # External turns keep the provider's own sanitized payload.
            if x.get('provider') in (None,'local') and len(data.get('dialog',[]))==previous_turns+1:
                data['dialog'][-1]['user']=x['text']
        elif action_name in ('apply','discard'):
            result=director.confirm(p,data,x,action_name)
        elif action_name in ('undo','redo'):
            result=director.change(data,action_name,p)
            data.pop('pending',None)
        elif action_name=='render':
            fc.require(not data.get('pending'),'pending')
            result=director.produce(p,data,dict(x,_writer=lock))
        else:raise ValueError()
        with LOCK:
            latest=fc.read(p/'project.json')
            for field in ['comments','position']:data[field]=latest[field]
            if data['brief']==initial_brief:data['brief']=latest['brief']
            else:fc.require(latest['brief']==initial_brief,'stale')
            if action_name=='render':
                fc.require(any(v.get('revision')==data['revision'] for v in data.get('versions',[])),'export')
            fc.write(p/'project.json',data)
            if action_name=='render':
                fc.write(p/'render-status.json',dict(state='done',revision=data['revision'],message=result['message']))
            return dict(project=info(p),**result)


# Cache only hashes, never movie bytes or access grants. Resolve the workspace
# and reopen the file for every request, including seeks in a warm player.
_FILM_BLOCK = 1024 * 1024
_FILM_LOCKS = [threading.Lock() for _ in range(8)]


def _stamp(stream):
    s = os.fstat(stream.fileno())
    return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns


@lru_cache(maxsize=16)
def _film_hashes(path, stamp, expected):
    digest = hashlib.sha256()
    blocks = []
    with path.open('rb') as stream:
        fc.require(_stamp(stream) == stamp, 'changed movie')
        while chunk := stream.read(_FILM_BLOCK):
            digest.update(chunk)
            blocks.append(hashlib.sha256(chunk).digest())
        fc.require(_stamp(stream) == stamp and digest.hexdigest() == expected, 'changed movie')
    return tuple(blocks)


def _film_range(path, stream, start, end, expected):
    stamp = _stamp(stream)
    # Serialize concurrent metadata and seek requests for this movie only.
    with _FILM_LOCKS[hash(path) % len(_FILM_LOCKS)]:
        hashes = _film_hashes(path, stamp, expected)
    first = start // _FILM_BLOCK
    stream.seek(first * _FILM_BLOCK)
    for index in range(first, (end - 1) // _FILM_BLOCK + 1):
        chunk = stream.read(_FILM_BLOCK)
        base = index * _FILM_BLOCK
        fc.require(_stamp(stream) == stamp and index < len(hashes)
                   and hashlib.sha256(chunk).digest() == hashes[index], 'changed movie')
        yield chunk[max(0, start - base):end - base]


def desktop_assets():
    # Bind the shell to the running backend, even when files change on disk.
    html=(HERE/'studio.html').read_bytes()
    script=(HERE/'director-ui.js').read_bytes()
    backend=tuple((p.name,p.stat().st_mtime_ns,p.stat().st_size)
                  for p in sorted(HERE.glob('*.py')) if not p.name.startswith('test_'))
    return html,script,backend


def desktop_page(server):
    loaded=getattr(server,'desktop_assets',None)
    if loaded is None:return (HERE/'studio.html').read_bytes()
    html=loaded[0]
    try:
        if loaded==desktop_assets():return html
    except OSError:
        pass
    notice=('<aside role="status" style="background:#fff3ca;color:#432e1e;padding:10px 5%">'
            '本机工作台文件已变化，当前仍使用启动时的界面。请先保存草稿，等待制作任务完成后再更新本机服务。'
            '</aside>').encode()
    return html.replace(b'<body>',b'<body>'+notice,1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass

    def send(self,body,mime='application/json',status=200,extra=None):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; media-src 'self' data: blob:; img-src 'self' data:")
        for k,v in (extra or {}).items(): self.send_header(k,v)
        self.end_headers()
        self.wfile.write(body)

    def file(self,path,*,expected=None):
        size=path.stat().st_size
        r=self.headers.get('Range')
        parts=re.fullmatch(r'bytes=(\d+)-(\d*)',r or '')
        start=int(parts[1]) if parts else 0
        end=min(size,int(parts[2])+1) if parts and parts[2] else size
        if not 0<=start<end:return self.send(b'',status=416)
        with path.open('rb') as f:
            if expected is not None:
                fc.require(os.fstat(f.fileno()).st_size == size, 'changed movie')
                chunks = _film_range(path, f, start, end, expected)
                first = next(chunks)  # Reject before emitting success headers.
            self.send_response(206 if parts else 200)
            self.send_header('Content-Type',mimetypes.guess_type(path)[0] or 'application/octet-stream')
            self.send_header('Accept-Ranges','bytes')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(end-start))
            if parts:self.send_header('Content-Range',f'bytes {start}-{end-1}/{size}')
            self.end_headers()
            if expected is not None:
                self.wfile.write(first)
                try:
                    for chunk in chunks:
                        self.wfile.write(chunk)
                except (OSError, ValueError):
                    # A file changed mid-response. Never append JSON to video.
                    self.close_connection = True
                return
            f.seek(start)
            while start<end:
                chunk=f.read(min(262144,end-start))
                if not chunk:break
                self.wfile.write(chunk)
                start+=len(chunk)

    def handle_request(self):
        prefix=self.server.prefix
        uri=urlsplit(self.path).path
        host='127.0.0.1:'+str(self.server.server_port)
        if self.headers.get('Host')!=host or not uri.startswith(prefix):
            return self.send(b'{}',status=404)
        route=uri[len(prefix):]
        post=self.command=='POST'
        if post:
            fc.require(self.headers.get('Origin')=='http://'+host and
                       self.headers.get_content_type()=='application/json','origin')
            length=int(self.headers['Content-Length'])
            fc.require(0<length<=256*1024*1024,'body')
            x=json.loads(self.rfile.read(length))
        if not route and not post:
            return self.send(desktop_page(self.server),'text/html; charset=utf-8')
        if post and route=='shot-review':
            from shot_review import lookup,prepare
            review=prepare if x.get('analyse') is True else lookup
            rows=review(x['id'],x['revision'],x['chapter'],runtime=sys.modules[__name__],shot=x.get('shot'))
            return self.send(json.dumps(dict(rows=rows)).encode())
        if not post and route=='state':
            # Atomic project snapshots stay readable during long proxy creation.
            result=dict(projects=recent(),last=fc.read(HOME/'recent.json')['last']
                        if (HOME/'recent.json').exists() else '')
            return self.send(json.dumps(result).encode())
        if not post and re.fullmatch('inference/[a-f0-9]{12}',route):
            return self.send(json.dumps(director.model_progress(route.split('/')[1])).encode())
        if not post and route.startswith('task/'):
            return self.send(json.dumps(director.status(project(route[5:]))).encode())
        if not post and route.startswith('queue/'):
            return self.send(json.dumps(queue_status(route[6:])).encode())
        if not post and route=='import-status':
            return self.send(json.dumps(import_status()).encode())
        if not post and (drawing:=re.fullmatch(r'drawing/(fridge|units|keys|review|time|commute|stopwatch|parcel|press|door)-([a-f0-9]{64})[.]js',route)):
            script=(HERE/(drawing[1]+'-scene.js')).read_bytes()
            fc.require(hashlib.sha256(script).hexdigest()==drawing[2],'scene changed')
            return self.send(script,'application/javascript')
        if not post and route=='director-ui.js':
            loaded=getattr(self.server,'desktop_assets',None)
            return self.send(loaded[1] if loaded else (HERE/route).read_bytes(),'application/javascript')
        if post and route=='watch-position':
            return self.send(json.dumps(save_watch(x)).encode())
        if route.startswith('desk/') and post:
            result=importing(route[5:],desk,route[5:],x)
        elif route=='attach' and post:
            result=importing('attach',attach,x['id'],x['sound'])
        elif route.startswith('album/') and route.endswith('/listen') and post:
            result=speech(project(route.split('/')[1]),x.get('retry') is True)
        elif not post and route.startswith('cover/'):
            _,key,digest=route.split('/')
            p=project(key)
            return self.send(director.cover_bytes(p,fc.read(p/'project.json'),digest),'image/jpeg')
        elif not post and route.startswith('film/'):
            _,key,index=route.split('/')
            p=project(key)
            item=fc.read(p/'project.json')['versions'][int(index)]
            director.check_imports(p,item.get('voiceProof',[]))
            if p.name=='.narralens':
                fc.require(re.fullmatch(sources.EXPORT+r'/[0-9a-f]{10}\.mp4',item['path']),'export only')
            path=sources.relative(p.parent,item['path']) if p.name=='.narralens' else local(item['path'])
            fc.require(isinstance(item['sha'],str),'changed movie')
            return self.file(path, expected=item['sha'])
        else:
            media=None
            with LOCK:
                if route.startswith('album/'):
                    _,key,name=route.split('/')
                    p=project(key)
                    path,a=book(p)
                    if post:
                        fc.require(name=='notes','notes')
                        if p.name=='.narralens':
                            with (p/'write.lock').open('a') as lock:
                                _lock(lock)
                                result=save_notes(p,x)
                        else:result=save_notes(p,x)
                    elif name=='data.js':
                        obj=json.dumps(a,ensure_ascii=True)
                        return self.send(('const album='+obj+';window.studio=true;').encode(),'application/javascript')
                    elif name in ('album.js','album.html'):
                        return self.send((HERE/name).read_bytes(),('application/javascript' if name.endswith('js') else 'text/html')+'; charset=utf-8')
                    elif name=='notes':
                        result=dict(doc=fc.read(p/'notes.json') if (p/'notes.json').exists() else None,files=speech_data(p))
                    else:
                        direct=next((m for m in a['media'] if m.get('engine')=='direct'
                                     and name==m.get('url')),None)
                        if direct:
                            w=path.parent
                            g,_,rows=fc.catalog(w)
                            fc.require(g.get('progressive') and name==direct['ref']+'-0.mp4','scope')
                            media=progressive.direct_path(w,rows[direct['ref']])
                        else:
                            fc.require(re.fullmatch('[0-9a-f]+-[0-9]+[.](mp4|jpg)',name) and
                                   any(name in (m['url'],m['poster']) for m in a['media']) and not (path/name).is_symlink(),'media')
                            media=sources.relative(path,name)
                elif post and route=='brief' and (base:=project(x['id'])).name=='.narralens':
                    with (base/'write.lock').open('a') as lock:
                        _lock(lock)
                        result=action(route,x)
                elif post:result=action(route,x)
                else:raise ValueError()
            if media:return self.file(media)
        self.send(json.dumps(result).encode())

    def do_GET(self):
        try:self.handle_request()
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception as error:
            if os.getenv('NARRALENS_TEST_DEBUG'):
                import traceback
                traceback.print_exc()
            messages={'vision wait':'本机资源暂时不足，请稍后再试。没有改动成片。',
                      'vision model':'本机识读模型尚未就绪。可先点时码回看。',
                      'vision error':'本机分析未完成，请核对导出与模型后重试。',
                      'trim chapters':'请指定当前章号并至少保留一章，例如「预览删去第2、4章」。','manuscript':'请在「预览长稿」下按空行分章，每章 2 至 6 句，每行一句且不超过 48 字。章首可注明「依据第2行」。',
                      'research':'请选含有效研究资料的 Narralens HTML 包。','research size':'构思摘要超过 2000 字，请先通过编导 Skill 精简研究包。',
                      'direct invalid':'请核对录音台实时清单、当前首选、逐字稿及直接采用权限。只授权参考不能使用原录。','emotion invalid':'无法核实录音交接单。请检查 handoff.json、授权与同目录原始 WAV。','trial missing':'本作品尚无本机试配交接单。保留原声，未调用合成。',
                      'voice cue':'请核对镜号、情绪和读法，读法限 100 字。','voice mismatch':'试配范围、参考情绪或读法与本版安排不符，未采用。请重新交接或撤回本版配音安排。',
                      'trial mismatch':'交接的镜头或文稿不匹配，请按当前镜头顺序交接一段连续的定稿。',
                      'trial base':'请先预览本次试配并确认整稿，再局部重配。',
                      'trial group':'这几句来自同一段连读录音，请选完整的连读段一起重配。',
                      'trial expired':'试配授权、录音或讲稿已变化，已停止采用。请重新核对本机交接单。',
                      'remove narration':'请先移除现有旁白，或使用静默改稿预览整片去声差异。',
                      'collision':'导出位置存在不同内容。已保护原文件，请核对后重试。',
                      'export':'未能完成导出，已保留分镜，请查看任务状态。',
                      'model unavailable':'所选本机模型文件未就绪，请核对模型位置。没有启动推理或切换提供方。',
                      'gpu busy':'当前空闲显存不足以容纳所选权重。请稍后重试，未切换模型。','public scope':'请在独立公开输入框确认本次内容，不包含私人引用和路径。',
                      'provider unavailable':'指定导演未返回完整结果，请检查本机配置或网络。未切换模型。',
                      'ledger evidence':'冰箱便条适合六镜连续演示三种口径或月表登记假设。请核对台词顺序或选择其他画法。','unit evidence':'单位对照需六镜，核对实验来源、质量变化、假设基数和减法，再预览。',
                      'writing evidence':'剪纸夜班的实验镜头缺少匹配的 MIT 写作实验依据，请重新绑定或改用其他画法。',
                      'overlap':'所选区间与同一素材的其他镜头重叠。请调整起止秒，或指定要替换的镜头。',
                      'unknown shot':'找不到该镜头或章节，请按当前分镜编号重试。',
                      'provider length':'回答达到输出上限，未采用残句。请缩短任务或分段讨论。',
                      'provider incomplete':'响应流提前结束，未确认完成。请先检查历史再决定是否重发。',
                      'provider auth':'服务拒绝访问，请核对本机提供方授权。未切换模型。',
                      'provider timeout':'指定导演超时，未自动重试。','provider budget':'本轮调用预算已用尽，未发起新请求。','provider limit':'请求受限，保留草稿。未切换模型。',
                      'codex unavailable':'Codex 尚未连接，不会使用其他模型代答。',
                      'memory busy':'本机内存紧张，保留现有分镜，请稍后重试。','verifying':'正在核验所选原片，完成后可导出。','changed movie':'已登记文件丢失或内容变更，请核对导出目录后恢复文件。','brief changed':'构思已在别处更新。草稿仍在，请刷新版本后核对。','pending':'请先确认或放弃分镜变更。','evidence':'构思中的证据已变，请重新引用并生成大纲。',
                      'interrupted':'导出已中断，可按原分镜重试。','busy':'作品正在处理，请稍后再试。','offline':'来源离线，请重连或解除外链。','stale':'引用或版本失效，请重连或重新选择。','excluded':'分镜与相册排除或静音冲突，请调整后再导出。',
                      'select video':'请选择一条视频。','narration':'旁白未生成，请检查本机音色资源和文案字符。','short narration':'镜头短于旁白，请先改稿或去掉本机旁白。','presence unavailable':'缺少本机正脸检测组件，仍可找画面变化。','ocr unavailable':'本机未就绪 RapidOCR，仍可找画面变化。','sample failed':'无法读取足够画面，请调整区间或重连。','duplicate chapter':'这轮回答已经在分镜里。','long draft':f'当前分镜超过 {director.MAX_IDEA_SHOTS} 镜，请先精简章节。','draft lines':'请让导演给出 2 至 6 行短句，每行至多 48 字。','range':'区间超出可用范围。','no history':'没有可恢复的修改。','ambiguous':'请明确镜号或用 @ 选择素材，每项改动单独说清。','sound protected':'该段原声未获准入片或已标记静音。请先核对作品原声权限和素材取舍。',
                      'different source':'指纹不符，未重绑。','empty':'请至少保留一镜。','select source':'请用 @ 引用一段素材。',
                      'model cancelled':'本机回答已中断，未采用本轮结果。',
                      'timeout wait':'等待显存超时，尚未加载模型。可继续看片，资源空闲后再发送。',
                      'timeout load':'本机模型加载超时，尚未开始回答。已停止本次加载，保留当前方案。可继续看片，资源空闲后再发送。',
                      'timeout context':'本机对话上下文初始化超时，尚未开始回答。保留当前方案，未切换模型。',
                      'timeout':'本机导演等待超时。保留当前方案，请重试本轮提问。未切换模型。',
                      'context memory':'模型已加载，但当前内存或显存不足以创建对话上下文。请等资源空闲后重试。',
                      'context setup':'模型已加载，但对话上下文初始化失败，尚未开始回答。保留当前方案，未切换模型。',
                      'no response':'本机导演未返回完整回答。可重试提问，仍可标记和播放。','changed source':'原片变化，请重新整理或重连。'}
            batch=re.fullmatch(r'narration ([0-9]{1,3})-([0-9]{1,3})',str(error))
            if batch:
                messages[str(error)]=f'第 {batch[1]} 至 {batch[2]} 句旁白未完成。本次会话重试会复用已核对的句子。'
            detail=dict(error='unavailable',message=messages.get(str(error)))
            if isinstance(error,WaitingForGPU):
                detail.update(error='gpu_wait',retrySnapshot=error.snapshot)
            self.send(json.dumps(detail).encode(),status=400)
    do_POST=do_GET


def desktop(url):
    # Only the server generates the URL. Do not expose arbitrary arguments to PowerShell.
    fc.require(re.fullmatch(r'http://127[.]0[.]0[.]1:[0-9]+/[A-Za-z0-9_-]+/',url),'studio url')
    launcher=HERE.parents[2]/'tools/windows/Open-Director.ps1'
    winpath=subprocess.check_output(['wslpath','-w',str(launcher)],text=True).strip()
    result=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-File',winpath],
                          input=(url+'\n').encode(),check=False)
    if result.returncode==0:return
    fc.require(result.returncode==3,'desktop')
    # Compatibility only on PCs where the native host has not been installed.
    command = r"""
$ErrorActionPreference='Stop'
$url='URL_HERE'
foreach ($dir in @(${env:ProgramFiles(x86)}, $env:ProgramFiles)) {
  foreach ($app in @('Microsoft\Edge\Application\msedge.exe','Google\Chrome\Application\chrome.exe')) {
    $exe=Join-Path $dir $app
    if (Test-Path -LiteralPath $exe) {
      Start-Process -FilePath $exe -ArgumentList ("--app="+$url)
      exit 0
    }
  }
}
Start-Process $url
"""
    subprocess.run(['powershell.exe','-NoProfile','-Command',command.replace('URL_HERE',url)],check=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--bind')
    parser.add_argument('--album',type=Path)
    parser.add_argument('--movie',type=Path)
    parser.add_argument('--title')
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--browser',action='store_true')
    args=parser.parse_args()
    HOME.mkdir(exist_ok=True,parents=True)
    if args.check:
        assert (HERE/'studio.html').is_file()
        print('Narralens studio ready')
        return
    if args.bind:
        register(args.bind,args.album,args.movie,args.title)
        return
    if args.browser:
        # Hold a per-user lock for the server lifetime. Reopen the same import on repeat launch.
        import tempfile
        state=Path(tempfile.gettempdir())/('narralens-'+str(os.getuid()))
        state.mkdir(mode=0o700,exist_ok=True)
        fc.require(state.owner()==Path.home().owner() and not state.is_symlink()
                   and not state.stat().st_mode&0o077,'session directory')
        token=state/(hashlib.sha256(str(HOME.resolve()).encode()).hexdigest()+'.url')
        lease=token.open('a+')
        try:fcntl.flock(lease,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            for _ in range(30):
                lease.seek(0)
                url=lease.read().strip()
                if url:
                    desktop(url)
                    return
                time.sleep(.1)
            raise ValueError('studio starting')
        lease.truncate(0)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    server.prefix='/'+secrets.token_urlsafe(32)+'/'
    url=f'http://127.0.0.1:{server.server_port}'+server.prefix
    if args.browser:
        server.desktop_assets=desktop_assets()
        lease.write(url)
        lease.flush()
        threading.Thread(target=server.serve_forever,daemon=True).start()
        desktop(url)
        print('Narralens · Local studio. Keep this window open.',flush=True)
        threading.Event().wait()
    else:print(url,flush=True)
    server.serve_forever()


if __name__=='__main__':main()
