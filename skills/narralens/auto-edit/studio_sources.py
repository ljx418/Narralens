"""Resolve only indexed items from registered roots. Absolute paths never come from chat."""
import os
from pathlib import Path
import secrets
import shutil
import folder_cut as fc
import album

EXPORT='叙镜导出'


def plain(path):
    path=Path(path)
    fc.require(path.is_absolute() and '..' not in path.parts,'invalid path')
    for part in [*reversed(path.parents),path]:
        fc.require(not part.is_symlink() and not getattr(part.stat(),'st_file_attributes',0)&1024,'link')
    fc.require(path.resolve(strict=True)==path,'redirect')
    return path


def rootdir(path):
    p=plain(path)
    fc.require(p.is_dir() and len(p.parts)>2 and not (str(p).startswith('/mnt/') and len(p.parts)<4)
               and '.narralens' not in p.parts and EXPORT not in p.parts,'folder scope')
    return p


def relative(p,name):
    q=plain(p/name)
    fc.require(q.is_relative_to(p) and not Path(name).is_absolute(),'outside project')
    return q


def roots(w,g):
    # Registered by the host, independent from the portable project file.
    import workspace
    home=Path(os.environ.get('NARRALENS_REGISTRY',fc.ROOT/'NL-029/studio'))
    base=workspace.resolve(home,g['owner'])
    fc.require(w.parent==base and w.name.startswith('source-'),'unregistered workspace')
    grants=fc.read(home/(g['owner']+'.links.json'))
    fc.require(grants['epoch']==g['epoch'] and w.name=='source-'+g['epoch'],'link expired')
    if 'manifest' in grants:
        fc.require(grants['manifest']==[fc.sha(plain(w/name)) for name in ('grant.json','discovery.json')],'changed source')
    return base,grants['links']


def source(w,g,row):
    base,links=roots(w,g)
    link=links[row['origin']]
    root=base.parent if not link else Path(link)
    if root.is_file():
        fc.require(root.name==row['rel'],'file name')
        path=plain(root)
    else:
        path=relative(rootdir(root),row['rel'])
    fc.require('.narralens' not in path.parts and EXPORT not in path.parts and
               path.suffix.lower() in fc.VIDEO|fc.PHOTO|fc.AUDIO and fc.sha(path)==row['digest'],'changed source')
    return path


def files(path):
    if path.is_file():
        yield plain(path)
        return
    for root,dirs,names in os.walk(rootdir(path),followlinks=False):
        d=Path(root)
        dirs[:]=[k for k in dirs if not k.startswith('.') and k!=EXPORT and not (d/k).is_symlink()
                 and not (d/k/'.narralens').exists() and not getattr((d/k).stat(),'st_file_attributes',0)&1024]
        for n in sorted(names):
            if not n.startswith('.') and not (d/n).is_symlink() and (d/n).suffix.lower() in fc.VIDEO|fc.PHOTO|fc.AUDIO:
                yield plain(d/n)


def index(home,p,data,links,sound):
    key=data['id']
    epoch=secrets.token_hex(8)
    w=p/('source-'+epoch)
    w.mkdir()
    old={}
    if data.get('source'):
        old=fc.read(relative(p,data['source'])/'discovery.json')['items']
    rows={}
    for i,link in enumerate(links):
        folder=Path(link) if link else p.parent
        fc.require(folder.exists(),'offline')
        for path in files(folder):
            suffix=path.suffix.lower()
            if suffix not in fc.VIDEO|fc.PHOTO|fc.AUDIO:continue
            h=fc.sha(path)
            ref=h[:20]
            if ref in rows:continue
            kind='photo' if suffix in fc.PHOTO else 'video' if suffix in fc.VIDEO else 'audio'
            try:
                r=dict(old[ref]) if ref in old and old[ref]['digest']==h else fc.probe(path,kind)
            except Exception:
                r=dict(status='review',sound=False)
            rows[ref]=dict(r,kind=kind,rel=str(path.relative_to(folder)) if folder.is_dir() else path.name,
                           origin=i,digest=h,sample=fc.fingerprint(path),stamp=[path.stat().st_size,path.stat().st_mtime_ns])
    # Explicit re-link must preserve every formerly referenced external byte.
    if data.get('relink'):
        fc.require(set(old)<=set(rows),'different source')
    grant=dict(scope='local-preview',evidence='local chooser',account='local_'+key,audio=sound,owner=key,epoch=epoch)
    fc.write(w/'grant.json',grant)
    fc.write(w/'discovery.json',dict(key=fc.sha(w/'grant.json'),items=rows))
    reg=home/(key+'.links.json')
    previous=fc.read(reg) if reg.exists() else None
    fc.write(reg,dict(epoch=epoch,links=links,manifest=[fc.sha(w/name) for name in ('grant.json','discovery.json')]))
    try:
        book=None
        if any(r['status']=='keep' and r['kind']!='audio' for r in rows.values()):
            album.build(w,w/'album',data['mode'] if data['mode'] in album.FIELD else 'life')
            book=str((w/'album').relative_to(p))
        data.update(book=book,source=w.name,audio=sound)
        data.pop('relink',None)
        # Preserve references by digest, including missing items pending reconnection.
        for plan in [data.get('plan',[])]+data.get('history',[])+data.get('future',[]):
            for shot in plan:
                row=rows.get(shot['id'].split('-')[0])
                if row:
                    shot.update(label=('外部 · ' if row['origin'] else '')+row['rel'])
                    if not sound:shot['mute']=True
        if old and data.get('revision'):data['revision']=secrets.token_hex(5)
        if book and (p/'notes.json').exists():
            doc=fc.read(p/'notes.json')
            doc['session']=fc.read(p/book/'album.json')['session']
            fc.write(p/'notes.json',doc)
        for name in ['speech.json','selection.json']:
            (p/name).unlink(missing_ok=True)
        data.pop('previousSource',None)
        fc.write(p/'project.json',data)
    except Exception:
        if previous:fc.write(reg,previous)
        else:reg.unlink(missing_ok=True)
        raise


def collect(p,data):
    w=relative(p,data['source'])
    g,_,rows=fc.catalog(w)
    folder=p.parent/'收集素材'
    folder.mkdir(exist_ok=True)
    plain(folder)
    for row in rows.values():
        if not row['origin']:continue
        origin=source(w,g,row)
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
        fc.require(not child.is_symlink() and not getattr(child.stat(),'st_file_attributes',0)&1024,'link')
    return p
