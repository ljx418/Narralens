"""Publish playable items in the existing album. Only the local registry can attest digests."""
import copy
import shutil
import hashlib
import math
import secrets
import subprocess as sp
import threading
from collections import deque

import album
import folder_cut as fc
import preview_codec as codec
import studio_sources as ss

_guard = threading.RLock()
_workers = {}
_encoder = threading.Lock()
_hash_slot = threading.Lock()


def stamp(path):
    st = path.stat()
    return [st.st_size, st.st_mtime_ns]


def receipts(w):
    g = fc.read(w/'grant.json')
    return ss.registry_home()/(g['owner']+'.'+g['epoch']+'.verified.json')


def enrich(w, rows):
    path = receipts(w)
    if path.exists():
        for ref, values in fc.read(ss.plain(path)).items():
            if ref in rows:
                rows[ref].update(values)


def sounding(path):
    """The audio track a local file really carries, never the intention it was made with."""
    try:
        return codec._audio(codec._probe(path)) is not None
    except (OSError,ValueError,sp.SubprocessError):
        return False


def cached(folder,m,row):
    """Reuse a validated proxy only for the same source stamp and file revision."""
    if m.get('state')!='ready':return None
    uid=m['id']
    if m.get('poster')!=uid+'.jpg':return None
    try:
        ss.plain(folder/m['poster'])
        if m['photo']:return False
        if m.get('url')!=uid+'.mp4':return None
        if m.get('engine')=='direct':return False
        proxy=ss.plain(folder/m['url'])
        version=stamp(proxy)
        if version[0]<=0:return None
        if m.get('previewStamp')==version and type(m.get('previewSound')) is bool:
            return m['previewSound']
        # Legacy workspaces already probed the original. Never scan all sources on open.
        if 'previewStamp' in m or not row.get('digest'):return None
        actual=codec._audio(codec._probe(proxy)) is not None
        if actual!=row.get('sound'):return None
        m['previewStamp']=version
        return actual
    except (KeyError,ValueError,OSError,sp.SubprocessError):
        return None


def register(home,p,data,sound,rescan=False):
    """First local open only. Freeze file identities before any background reads."""
    key=data['id']
    reg=home/(key+'.links.json')
    prior={}
    previous=None
    if rescan:
        prev=ss.relative(p,data['source'])
        g,_,old=fc.catalog(prev)
        if ss.roots(prev,g)[1]!=['']:return False
        previous=ss.plain(reg).read_bytes()
        for m in fc.read(ss.relative(prev,'album/album.json'))['media']:
            r=old[m['ref']]
            prior[r['rel']]=(r,m)
    else:
        fc.require(not reg.exists() and not data.get('source'),'busy')
    reuse=[]
    verified={}
    epoch=secrets.token_hex(8)
    w=p/('source-'+epoch)
    rows={}
    items=[]
    for src in ss.files(p.parent):
        kind='photo' if src.suffix.lower() in fc.PHOTO else 'video' if src.suffix.lower() in fc.VIDEO else 'audio'
        ref=secrets.token_hex(10)
        rows[ref]=dict(kind=kind,origin=0,rel=str(src.relative_to(p.parent)),stamp=stamp(src),
                       status='review',sound=False)
        rel=rows[ref]['rel']
        if rel in prior:
            r,m=prior[rel]
            if rows[ref]['stamp']==r['stamp'] and r.get('sample')==fc.fingerprint(src):
                rows[m['ref']]=rows.pop(ref)
                ref=m['ref']
                if r.get('digest'):
                    verified[ref]={k:v for k,v in r.items() if k not in ('rel','origin','stamp','kind')}
                # The grant decides the cut, the local file decides the preview. A stored
                # proxy is reused only when its own track already matches what we want now.
                actual=cached(ss.relative(prev,'album'),m,r)
                if actual is not None:
                    m=dict(m,sound=bool(sound and actual and not r.get("mute")),previewSound=actual)
                    items.append(m)
                    reuse.append(m)
                    continue
        if kind!='audio':
            items.append(dict(id=ref+'-0',ref=ref,first=0,last=0,photo=kind=='photo',
                              sound=False,previewSound=False,state='queued',url='',poster='',
                              offset=0,percent=None,group=1,date='',engine=''))
    if not any(not m['photo'] for m in items):
        return False
    grant=dict(scope='local-preview',account='local_'+key,audio=sound,owner=key,
               epoch=epoch,evidence='local chooser',progressive=True)
    mode=data['mode'] if data['mode'] in album.FIELD else 'life'
    (w/'album').mkdir(parents=True)
    for m in reuse:
        names={m['poster']}
        if m['engine']!='direct':names.add(m['url'])
        for name in names:
            fc.require(name in (m['id']+'.jpg',m['id']+'.mp4'),'invalid cached file')
            src=ss.relative(prev/'album',name)
            dst=w/'album'/name
            try:dst.hardlink_to(src)
            except OSError:shutil.copyfile(src,dst)
    fc.write(w/'grant.json',grant)
    if verified:fc.write(receipts(w),verified)
    fc.write(w/'discovery.json',dict(key=fc.sha(w/'grant.json'),items=rows))
    fc.write(w/'album/album.json',dict(project=key,series='album',progressive=True,
             account=grant['account'],session=album.session(w,mode,'album'),
             route=album.route(mode),media=items,fixture=False))
    fc.write(reg,dict(epoch=epoch,links=[''],files=[],manifest=[fc.sha(w/name)
             for name in ('grant.json','discovery.json')]))
    notes=p/'notes.json'
    original=None
    try:
        if rescan:
            data.pop('pending',None)
            if data.get('revision'):data['revision']=secrets.token_hex(5)
            if notes.exists():
                original=ss.plain(notes).read_bytes()
                doc=fc.read(notes)
                doc.update(session=album.session(w,mode,'album'),groups=[m['group'] for m in items])
                fc.write(notes,doc)
            if not sound:
                for plan in [data.get('plan',[])]+data.get('history',[])+data.get('future',[]):
                    for shot in plan:shot['mute']=True
        data.pop('previousSource',None)
        data.update(source=w.name,book=w.name+'/album',progressive=True,audio=sound)
        fc.write(p/'project.json',data)
    except Exception:
        ss._restore(reg,previous)
        if original is not None:ss._restore(notes,original)
        raise
    return True


def local(w,row):
    """For preview only. Export still requires a full rehash in studio_sources.source."""
    src=ss.relative(w.parent.parent,ss._safe_rel(row['rel']))
    fc.require(src.suffix.lower() in ss.MEDIA and ss.EXPORT not in src.parts and
               '.narralens' not in src.parts and row['origin']==0 and stamp(src)==row['stamp'],
               'changed source')
    for parent in src.parents:
        if parent==w.parent.parent:break
        fc.require(not (parent/'.narralens').exists(),'nested')
    return src


_direct=set()


def direct_path(w,row):
    src=local(w,row)
    fc.require(src.suffix.lower()=='.mp4','scope')
    if (w,row['rel'],tuple(row['stamp'])) not in _direct:
        info=codec._probe(src)
        v=codec._video(info)
        fc.require(len(info['streams'])==1 and v and v['codec_name']=='h264','scope')
        _direct.add((w,row['rel'],tuple(row['stamp'])))
    return src


def stop_workspace(key):
    with _guard:
        for w,job in list(_workers.items()):
            if job.g['owner']==key:
                if job.running or job.verifying:raise ValueError('busy')
                del _workers[w]


class Worker:
    def __init__(self,w):
        self.w=w
        self.g,_,self.rows=fc.catalog(w)
        self.file=ss.relative(w,'album/album.json')
        self.doc=fc.read(self.file)
        self.items={m['id']:m for m in self.doc['media']}
        self.lock=threading.RLock()
        self.todo=deque()
        self.current=None
        self.event=threading.Event()
        self.running=False
        self.attested=fc.read(ss.plain(receipts(w))) if receipts(w).exists() else {}
        for uid,m in self.items.items():
            fc.require(uid==m['ref']+'-0' and m['ref'] in self.rows,'invalid media')
            if m['state']=='ready':
                try:
                    src=local(w,self.rows[m['ref']])
                except (ValueError,OSError):
                    m.update(state='offline',url='',poster='',sound=False,previewSound=False)
                else:
                    # Re-derive both fields from the grant and the files, never from the record.
                    row=self.rows[m['ref']]
                    actual=cached(self.file.parent,m,row)
                    if actual is None:
                        m.update(state='queued',url='',poster='',sound=False,previewSound=False)
                    else:
                        m.update(sound=bool(self.g['audio'] and actual and not row.get('mute')),previewSound=actual)
            if m['state'] in ('queued','working','short'):
                m['state']='short' if m['url'] else 'queued'
                m.update(sound=bool(m.get('sound') and self.g['audio']),previewSound=False)
                self.todo.append((uid,None))
        if self.doc!=fc.read(self.file):self.save()
        self.verifying=set()
        self.audit=deque()
        self.auditing=False
        for m in self.items.values():
            if m['state']=='ready':self.schedule_check(m)
        self.kick()

    def save(self):
        fc.write(self.file,self.doc)

    def kick(self):
        with self.lock:
            if not self.running and self.todo and not self.doc.get('paused'):
                self.running=True
                threading.Thread(target=self.run,daemon=True).start()

    def command(self,x):
        op=x['op']
        with self.lock:
            if op in ('pause','resume'):
                self.doc['paused']=op=='pause'
                if op=='pause':self.event.set()
            else:
                uid=x['item']
                m=self.items[uid]
                fc.require(op in ('priority','cancel','retry','preview'),'unknown operation')
                if m['state']=='ready':return
                at=float(x.get('at') or 0) if op=='preview' else None
                fc.require(at is None or math.isfinite(at) and at>=0,'range')
                self.todo=deque(job for job in self.todo if job[0]!=uid)
                if self.current==uid and op=='preview' and not at and not m.get('url'):
                    if self.event.is_set():self.todo.appendleft((uid,at))
                    return
                if self.current==uid or (op!='cancel' and self.current):self.event.set()
                if op=='cancel':
                    m.update(state='cancelled',percent=None)
                else:
                    m.update(state='short' if m['url'] else 'queued',percent=None)
                    self.todo.appendleft((uid,at))
            self.save()
            self.kick()

    def snapshot(self):
        with self.lock:
            return dict(active=self.running or bool(self.verifying),verifying=len(self.verifying),
                        paused=self.doc.get('paused',False),items=copy.deepcopy(list(self.items.values())))

    def run(self):
        while True:
            with self.lock:
                if self.doc.get('paused') or not self.todo:
                    self.running=False
                    return
                uid,at=self.todo.popleft()
                self.current=uid
                self.event.clear()
                m=self.items[uid]
                m.update(state='short' if m['url'] else 'working',percent=None)
            try:
                with _encoder:
                    self.process(m,at)
            except InterruptedError:
                with self.lock:
                    if m['state']!='cancelled' and not any(j[0]==uid for j in self.todo):
                        self.todo.append((uid,at))
                        m.update(state='short' if m['url'] else 'queued',percent=None)
            except Exception:
                with self.lock:
                    if m['state']!='cancelled':
                        m.update(state='failed',percent=None)
            finally:
                with self.lock:
                    self.current=None
                    try:self.save()
                    except OSError:
                        self.running=False
                        return

    def check(self):
        if self.event.is_set():raise InterruptedError()

    def process(self,m,at):
        self.check()
        ss.roots(self.w,self.g)
        r=self.rows[m['ref']]
        try:src=local(self.w,r)
        except (ValueError,OSError):
            m.update(state='offline',url='',poster='',sound=False,previewSound=False)
            return
        uid=m['id']
        folder=ss.plain(self.file.parent)
        photo=m['photo']
        info={} if photo else codec._probe(src)
        v={} if photo else codec._video(info)
        duration=4 if photo else float(v.get('duration') or info['format']['duration'])
        first=r.get('start',0)
        last=min(r.get('end',duration),duration)
        fc.require(last>first and math.isfinite(last),'duration')
        # preview follows the local file, sound stays the cut permission this grant carries.
        preview=bool(not photo and codec._audio(info) is not None)
        sound=bool(self.g['audio'] and preview and not r.get('mute'))
        with self.lock:
            m.update(first=math.ceil(first*30),last=math.floor(last*30),sound=sound,
                     previewSound=False)
        first,last=m['first']/30,m['last']/30
        jpg=folder/(uid+'.jpg')
        if not jpg.exists():
            tmp=folder/(secrets.token_hex(10)+'.jpg')
            if photo:
                with fc.Image.open(src) as im:
                    fc.require(im.width*im.height<=60000000,'photo')
                    im.thumbnail((1280,1280))
                    fc.ImageOps.exif_transpose(im).convert('RGB').save(tmp,quality=92)
            else:
                sp.run(['ffmpeg','-nostdin','-v','error','-threads','2','-ss',str(first),
                        '-i',src,'-map','0:V:0','-frames:v','1','-vf','scale=320:-2',tmp],
                       stderr=sp.DEVNULL,timeout=25,check=True)
            tmp.replace(jpg)
        with self.lock:
            m.update(poster=jpg.name)
            self.save()
        self.check()
        direct=(not photo and src.suffix.lower()=='.mp4' and v.get('codec_name')=='h264'
                and v.get('pix_fmt')=='yuv420p' and not codec._hdr(v) and not codec._rotation(v)
                and first==0 and abs(last-duration)<.034 and len(info['streams'])==1)
        if direct:_direct.add((self.w,r['rel'],tuple(r['stamp'])))
        if photo or direct:
            url=jpg.name if photo else uid+'.mp4'
            engine='photo' if photo else 'direct'
            actual=False
        else:
            short=last-first>18 and not m['url'] and (at is not None or not any(
                j.get('url') for j in self.items.values()))
            offset=min(max((at or first)-first,0),last-first-4) if short else 0
            seconds=min(12,last-first-offset) if short else last-first
            out=folder/(m['ref']+('-1.mp4' if short else '-0.mp4'))
            def update(n):
                with self.lock:m['percent']=n
            engine=codec.make(src,out,first+offset,seconds,preview,update,self.event.is_set)
            # Only the track the proxy really carries may be published as the local sound.
            actual=sounding(out)
            if actual!=preview:
                out.unlink(missing_ok=True)
                raise ValueError('preview sound mismatch')
            url=out.name
            if short:
                with self.lock:
                    self.check()
                    m.update(state='short',url=url,offset=offset,engine=engine,percent=None,
                             sound=sound,previewSound=actual)
                    self.todo.append((uid,None))
                return
        local(self.w,r)
        with self.lock:
            self.check()
            if not (photo or direct):m['previewStamp']=stamp(out)
            m.update(url=url,offset=0,engine=engine,state='ready',percent=100,
                     sound=sound,previewSound=actual)
            self.save()
        with self.lock:self.schedule_check(m)

    def schedule_check(self,m):
        r=self.rows[m['ref']]
        if r.get('digest') or m['ref'] in self.verifying:return
        self.verifying.add(m['ref'])
        self.audit.append(m)
        if not self.auditing:
            self.auditing=True
            threading.Thread(target=self.background,daemon=True).start()

    def background(self):
        while True:
            with self.lock:
                if not self.audit:
                    self.auditing=False
                    return
                m=self.audit.popleft()
                r=self.rows[m['ref']]
            try:
                with _hash_slot:
                    ss.roots(self.w,self.g)
                    self.verify(local(self.w,r),r,m)
            except Exception:
                with self.lock:
                    m.update(state='failed',percent=None)
                    self.save()
            finally:
                with self.lock:self.verifying.discard(m['ref'])


    def verify(self,src,r,m):
        # No UI lock while hashing. Keep the immutable discovery/session stable.
        h=hashlib.sha256()
        with src.open('rb') as f:
            while block:=f.read(2**20):
                h.update(block)
        values=fc.probe(src,r['kind'])
        local(self.w,r)
        values.update(digest=h.hexdigest(),sample=fc.fingerprint(src))
        self.attested[m['ref']]=values
        fc.write(receipts(self.w),self.attested)
        r.update(values)


def worker(p,data):
    fc.require(data.get('progressive') and ss.SOURCE.fullmatch(data['source']),'no queue')
    w=ss.relative(p,data['source'])
    with _guard:
        if w not in _workers:_workers[w]=Worker(w)
        return _workers[w]
