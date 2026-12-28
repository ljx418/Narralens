"""Resolve only indexed items from registered roots. Absolute paths never come from chat.

Every external source is bound by full-file digests, never by name. One source may be
reconnected on its own; other sources that are offline stay pending until they are
reconnected, and a failed rescan leaves grants, project files and caller data untouched.
"""
import copy
import json
import os
import re
import secrets
import shutil
import stat
from pathlib import Path
import folder_cut as fc
import album

EXPORT='叙镜导出'
MEDIA=fc.VIDEO|fc.PHOTO|fc.AUDIO
SOURCE=re.compile(r'source-[0-9a-f]{16}')
KEY=re.compile(r'[0-9a-f]{12}')
DIGEST=re.compile(r'[0-9a-f]{64}')
REPARSE=1024


def registry_home():
    return Path(os.environ.get('NARRALENS_REGISTRY',fc.ROOT/'NL-029/studio'))


def _linked(st):
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st,'st_file_attributes',0)&REPARSE)


def _norm(path):
    return os.path.normcase(os.path.normpath(str(path)))


def plain(path):
    path=Path(path)
    fc.require(path.is_absolute() and '..' not in path.parts,'invalid path')
    for part in [*reversed(path.parents),path]:
        try:
            st=os.lstat(part)
        except OSError:
            raise ValueError(f'{part} is not available') from None
        fc.require(not _linked(st),'link')
    fc.require(path.resolve(strict=True)==path,'redirect')
    return path


def absent(path):
    """True only when a component is missing. Links and redirects are never 'offline'."""
    path=Path(path)
    fc.require(path.is_absolute() and '..' not in path.parts,'invalid path')
    for part in [*reversed(path.parents),path]:
        try:
            st=os.lstat(part)
        except FileNotFoundError:
            return True
        except OSError:
            raise ValueError(f'{part} is not available') from None
        fc.require(not _linked(st),'link')
    return False


def rootdir(path):
    p=plain(path)
    fc.require(p.is_dir() and len(p.parts)>2 and not (str(p).startswith('/mnt/') and len(p.parts)<4)
               and '.narralens' not in p.parts and EXPORT not in p.parts,'folder scope')
    return p


def relative(p,name):
    q=plain(p/name)
    fc.require(q.is_relative_to(p) and not Path(name).is_absolute(),'outside project')
    return q


def _safe_rel(rel):
    fc.require(isinstance(rel,str) and rel and not Path(rel).is_absolute()
               and '..' not in Path(rel).parts,'outside project')
    return rel


def roots(w,g):
    # Registered by the host, independent from the portable project file.
    import workspace
    home=registry_home()
    base=workspace.resolve(home,g['owner'])
    fc.require(w.parent==base and w.name.startswith('source-'),'unregistered workspace')
    grants=fc.read(plain(home/(g['owner']+'.links.json')))
    fc.require(grants.get('epoch')==g['epoch'] and w.name=='source-'+g['epoch'],'link expired')
    links=grants.get('links')
    fc.require(isinstance(links,list) and links and all(isinstance(x,str) for x in links),'links')
    fc.require(grants.get('manifest')==[fc.sha(plain(w/name)) for name in ('grant.json','discovery.json')],
               'changed source')
    return base,links


def source(w,g,row):
    base,links=roots(w,g)
    origin=row.get('origin')
    fc.require(type(origin) is int and 0<=origin<len(links),'origin')
    fc.require(not row.get('pending') and row.get('status')!='offline','offline source')
    rel=_safe_rel(row.get('rel'))
    link=links[origin]
    root=base.parent if not link else Path(link)
    if root.is_file():
        fc.require(root.name==rel,'file name')
        path=plain(root)
    else:
        path=relative(rootdir(root),rel)
    fc.require('.narralens' not in path.parts and EXPORT not in path.parts and
               path.suffix.lower() in MEDIA and isinstance(row.get('digest'),str)
               and DIGEST.fullmatch(row['digest']) and fc.sha(path)==row['digest'],'changed source')
    return path


def files(path):
    if path.is_file():
        yield plain(path)
        return
    for root,dirs,names in os.walk(rootdir(path),followlinks=False):
        d=Path(root)
        dirs[:]=[k for k in dirs if not k.startswith('.') and k!=EXPORT and not (d/k).is_symlink()
                 and not (d/k/'.narralens').exists() and not getattr((d/k).stat(),'st_file_attributes',0)&REPARSE]
        for n in sorted(names):
            if not n.startswith('.') and not (d/n).is_symlink() and (d/n).suffix.lower() in MEDIA:
                yield plain(d/n)


def _external(folder,p):
    """An external source may not be, contain or sit inside any work folder."""
    outer=p.parent
    fc.require(folder!=outer and not folder.is_relative_to(outer) and not outer.is_relative_to(folder),
               'nested project')
    fc.require('.narralens' not in folder.parts and EXPORT not in folder.parts,'folder scope')
    if not folder.is_dir():
        return
    for root,dirs,_ in os.walk(folder,followlinks=False):
        d=Path(root)
        fc.require(not (d/'.narralens').exists(),'nested project')
        keep=[]
        for k in dirs:
            if k.startswith('.'):
                continue
            try:
                st=os.lstat(d/k)
            except OSError:
                raise ValueError(f'{d/k} is not available') from None
            fc.require(not _linked(st),'link')
            keep.append(k)
        dirs[:]=keep


def _pending(row,origin):
    keep=dict(row)
    keep.update(origin=origin,status='offline',pending=True,
                restored=row.get('restored',row.get('status','review')))
    fc.require(isinstance(keep.get('digest'),str) and DIGEST.fullmatch(keep['digest'])
               and isinstance(keep.get('rel'),str),'changed source')
    _safe_rel(keep['rel'])
    return keep


def _report(progress,phase,done,total,percent=None):
    if progress is not None:
        progress(phase,done,total,percent)


def _restore(path,backup):
    if backup is None:
        path.unlink(missing_ok=True)
    else:
        path.write_bytes(backup)


def index(home,p,data,links,sound,progress=None):
    """Rebuild one source epoch. Caller contract stays unchanged; progress is optional."""
    home=Path(home)
    fc.require(_norm(home)==_norm(registry_home()),'registry mismatch')
    key=data['id']
    fc.require(isinstance(key,str) and KEY.fullmatch(key),'project')
    fc.require(isinstance(links,list) and links and all(isinstance(x,str) for x in links)
               and not links[0],'links')
    fc.require(len({_norm(x) for x in links if x})==sum(1 for x in links if x),'duplicate source')
    relink=None
    if 'relink' in data:
        # An explicit re-link always names one live source; anything else is refused.
        relink=data['relink']
        fc.require(type(relink) is int and 0<relink<len(links),'relink index')
    old_name=data.get('previousSource',data.get('source'))
    fc.require(data.get('source') in (None,old_name),'source mismatch')
    old={};old_dir=None
    if old_name is not None:
        fc.require(isinstance(old_name,str) and SOURCE.fullmatch(old_name),'previous source')
        old_dir=relative(p,old_name)
        fc.require(old_dir.is_dir(),'previous source')
        old=fc.read(plain(old_dir/'discovery.json'))['items']
        if fc.read(plain(old_dir/'grant.json')).get('progressive'):
            from progressive import enrich
            enrich(old_dir,old)
    reg=home/(key+'.links.json')
    previous=None
    if reg.exists():
        previous=plain(reg).read_bytes()
        grants=json.loads(previous)
        fc.require(isinstance(grants,dict) and isinstance(grants.get('links'),list)
                   and all(isinstance(x,str) for x in grants['links']),'links')
    if relink is not None:
        fc.require(previous is not None and old_dir is not None
                   and old_dir.name=='source-'+str(json.loads(previous).get('epoch')),'link expired')
    old_links=json.loads(previous)['links'] if previous is not None else None
    known={r['digest']:ref for ref,r in old.items() if r.get('digest')}
    new_index={_norm(x):i for i,x in enumerate(links) if x}

    def remap(old_origin):
        if relink is not None and old_origin==relink:
            return relink
        if old_links is None or type(old_origin) is not int or not 0<=old_origin<len(old_links):
            return None
        path=old_links[old_origin]
        return 0 if not path else new_index.get(_norm(path))

    rows={};found={};offline=set();candidates=[]
    for i,link in enumerate(links):
        folder=Path(link) if link else p.parent
        if i:
            if absent(folder):
                fc.require(i!=relink,'offline')
                offline.add(i)
                continue
            _external(folder,p)
        found[i]={}
        for path in files(folder):
            if path.suffix.lower() in MEDIA:
                candidates.append((i,folder,path))
    total=len(candidates)
    _report(progress,'discover',total,total)
    done=0
    for i,folder,path in candidates:
        _report(progress,'probe',done,total)
        suffix=path.suffix.lower()
        h=fc.sha(path)
        ref=known.get(h,h[:20])
        found[i][ref]=h
        if ref in rows:
            done+=1
            continue
        kind='photo' if suffix in fc.PHOTO else 'video' if suffix in fc.VIDEO else 'audio'
        r=None
        if ref in old and old[ref].get('digest')==h:
            r=dict(old[ref])
            r.pop('pending',None)
            restored=r.pop('restored',None)
            if restored is not None:r['status']=restored
        if r is None or r.get('status')=='offline':
            try:
                r=fc.probe(path,kind)
            except Exception:
                r=dict(status='review',sound=False)
        rows[ref]=dict(r,kind=kind,rel=str(path.relative_to(folder)) if folder.is_dir() else path.name,
                       origin=i,digest=h,sample=fc.fingerprint(path),
                       stamp=[path.stat().st_size,path.stat().st_mtime_ns])
        done+=1
    if offline:
        # An offline source keeps its rows pending; it never loses or rebinds a reference.
        fc.require(old and old_links is not None,'offline')
        for ref,row in old.items():
            j=remap(row.get('origin'))
            if j is None or j not in offline:continue
            fc.require(ref not in rows,'different source')
            rows[ref]=_pending(row,j)
    if relink is not None:
        # Only this source is compared, and only by every raw byte it used to provide.
        mine={ref:row for ref,row in old.items() if row.get('origin')==relink}
        fc.require(mine,'nothing to relink')
        for ref,row in mine.items():
            fc.require(found[relink].get(ref)==row.get('digest')
                       and rows.get(ref,{}).get('origin')==relink,'different source')

    epoch=secrets.token_hex(8)
    w=p/('source-'+epoch)
    work=copy.deepcopy(data)
    created=False;notes=None;caches={}
    try:
        w.mkdir()
        created=True
        grant=dict(scope='local-preview',evidence='local chooser',account='local_'+key,audio=sound,owner=key,epoch=epoch)
        fc.write(w/'grant.json',grant)
        fc.write(w/'discovery.json',dict(key=fc.sha(w/'grant.json'),items=rows))
        old_files={_norm(old_links[i]) for i in grants.get('files',[]) if 0<i<len(old_links)} if previous else set()
        kinds=[i for i,l in enumerate(links) if l and (Path(l).is_file() or _norm(l) in old_files)]
        fc.write(reg,dict(epoch=epoch,links=links,files=kinds,manifest=[fc.sha(w/name) for name in ('grant.json','discovery.json')]))
        book=None
        if any(r['status']=='keep' and r['kind']!='audio' for r in rows.values()):
            album.build(w,w/'album',work['mode'] if work['mode'] in album.FIELD else 'life',
                        progress=(lambda phase,d,t,percent=None: _report(progress,'proxy',d,t,percent) if phase=='proxy' else None)
                        if progress is not None else None)
            book=str((w/'album').relative_to(p))
        work.pop('progressive',None)
        work.update(book=book,source=w.name,audio=sound)
        work.pop('relink',None)
        # Preserve references by digest, including items pending reconnection.
        for plan in [work.get('plan',[])]+work.get('history',[])+work.get('future',[]):
            for shot in plan:
                row=rows.get(shot['id'].split('-')[0])
                if row:
                    shot.update(label=('外部 · ' if row['origin'] else '')+row['rel'])
                    if not sound:shot['mute']=True
        if old and work.get('revision'):work['revision']=secrets.token_hex(5)
        if book and (p/'notes.json').exists():
            notes=(p/'notes.json').read_bytes()
            doc=fc.read(p/'notes.json')
            doc['session']=fc.read(p/book/'album.json')['session']
            fc.write(p/'notes.json',doc)
        for name in ['speech.json','selection.json']:
            caches[name]=(p/name).read_bytes() if (p/name).exists() else None
            (p/name).unlink(missing_ok=True)
        work.pop('previousSource',None)
        fc.write(p/'project.json',work)
    except Exception:
        _restore(reg,previous)
        if notes is not None:_restore(p/'notes.json',notes)
        for name,backup in caches.items():_restore(p/name,backup)
        if created:shutil.rmtree(w,ignore_errors=True)
        raise
    data.clear()
    data.update(work)
    _report(progress,'finish',total,total)


def collect(p,data):
    w=relative(p,data['source'])
    g,_,rows=fc.catalog(w)
    # Every external origin is resolved before the first byte is copied.
    plan=[(row,source(w,g,row)) for row in rows.values() if row.get('origin')]
    folder=p.parent/'收集素材'
    folder.mkdir(exist_ok=True)
    plain(folder)
    for row,origin in plan:
        dest=folder/(row['digest']+origin.suffix)
        if dest.exists():
            fc.require(fc.sha(plain(dest))==row['digest'],'collision')
            continue
        try:
            out=dest.open('xb')
        except FileExistsError:
            raise ValueError('collision')
        try:
            with out,origin.open('rb') as stream:shutil.copyfileobj(stream,out)
            fc.require(fc.sha(dest)==row['digest'],'copy changed')
        except Exception:
            dest.unlink(missing_ok=True)
            raise


def checked(p):
    plain(p)
    for child in p.iterdir():
        fc.require(not child.is_symlink() and not getattr(child.stat(),'st_file_attributes',0)&REPARSE,'link')
    return p
