"""Offline album over the existing local selection. Never embed notes in an edit."""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
import re
import shutil
import hashlib
import subprocess as sp
import tempfile
import folder_cut as fc

HERE = Path(__file__).resolve().parent
ROUTES = dict(knowledge='问题、证据、反例与解释', travel='见闻与空间',
              food='期待、味觉与互动', life='人物与记忆', walk='连续声景',
              talking='口语与论点', script='场景与动作', music='乐句与动作')
FIELD = {'travel','food','life','walk'}
# Previews stay on the software encoder already in use; long segments drop resolution.
LONG_FRAMES = 30*60
PRESET = 'ultrafast'


def _report(progress, phase, done, total, percent=None):
    if progress is not None:
        progress(phase, done, total, percent)


def _sounding(path):
    """The audio track a file really carries, never the intention it was encoded with."""
    raw = sp.check_output(['ffprobe','-v','error','-select_streams','a','-show_entries',
                           'stream=index','-of','json',str(path)],timeout=20)
    return bool(json.loads(raw).get('streams'))


def _box(frames):
    return '640:360' if frames > LONG_FRAMES else '960:720'


def _encode(args, seconds, report=None):
    """Run one segment proxy and report the real FFmpeg clock, never a synthetic one."""
    cmd = ['ffmpeg','-v','error','-nostdin','-n','-threads','2','-filter_threads','2',
           '-progress','pipe:1','-nostats',*args]
    with tempfile.TemporaryFile() as err:
        proc = sp.Popen(cmd, stdout=sp.PIPE, stderr=err, text=True)
        try:
            for line in proc.stdout:
                key, _, value = line.partition('=')
                if key != 'out_time_us' or report is None or seconds <= 0:
                    continue
                try:
                    clock = int(value)
                except ValueError:
                    continue
                if clock >= 0:
                    report(min(100, int(clock/(seconds*1e6)*100)))
        finally:
            proc.stdout.close()
            code = proc.wait()
        if code:
            err.seek(0)
            raise ValueError('proxy encode failed: '+err.read().decode('utf-8','replace').strip()[-400:])


def route(kind, sections=None):
    def defaults(k):
        return dict(mode=k, focus=ROUTES[k], album=k in FIELD,
                    charts='only-if-needed' if k=='knowledge' else 'off',
                    narration='off' if k=='walk' else 'optional')
    return dict(default=defaults(kind), sections={s:defaults(k) for s,k in (sections or {}).items()})


def captured(path, photo):
    try:
        if photo:
            with fc.Image.open(path) as im:
                tag = im.getexif().get(306)
            return dt.datetime.strptime(tag,'%Y:%m:%d %H:%M:%S') if tag else None
        raw=sp.check_output(['ffprobe','-v','error','-show_entries','format_tags=creation_time',
                             '-of','json',path],timeout=20)
        return dt.datetime.fromisoformat(json.loads(raw)['format']['tags']['creation_time'])
    except (KeyError,ValueError,TypeError,sp.SubprocessError):
        return None


session = fc.album_session


def build(w, dest, kind, progress=None):
    fc.require(kind in FIELD,'select an experiential section for the album')
    g,root,rows=fc.catalog(w)
    dest.mkdir()
    jobs=[]
    for ref,row in rows.items():
        if row['status']!='keep' or row['kind'] not in ('photo','video'):
            continue
        src=fc.resolve_source(w,g,root,row)
        fc.require(fc.fingerprint(src)==row['sample']
                   and row['stamp']==[src.stat().st_size,src.stat().st_mtime_ns],'source changed')
        photo=row['kind']=='photo'
        date=captured(src,photo)
        start,end=(0,4) if photo else (row['start'],row['end'])
        allowed=[(start,end)]
        for lo,hi in row.get('avoid',[]):
            allowed=[(a,b) for u,v in allowed for a,b in [(u,min(lo,v)),(max(hi,u),v)] if b>a]
        for ix,(a,b) in enumerate(allowed):
            first,last=math.ceil(a*30),math.floor(b*30)
            if last<=first:
                continue
            # sound stays the cut permission. A new workbench previews the original sound
            # whenever the local work has a track; an old standalone album keeps its limits.
            cut=bool(g['audio'] and row.get('sound',False) and not row.get('mute'))
            preview=cut or ('owner' in g and not photo and bool(row.get('sound',False)))
            jobs.append(dict(ref=ref,src=src,photo=photo,date=date,first=first,last=last,
                             uid=f'{ref}-{ix}',jpg=f'{ref}-{ix}.jpg',sound=cut,preview=preview))
    total=len(jobs)
    _report(progress,'discover',total,total)
    media=[]
    done=0
    for job in jobs:
        uid,jpg,photo,src=job['uid'],job['jpg'],job['photo'],job['src']
        first,last,sound=job['first'],job['last'],job['sound']
        preview=job['preview']
        def ff(*args):
            sp.run(['ffmpeg','-v','error','-nostdin','-n','-threads','2','-filter_threads','2',
                    *args],check=True)
        _report(progress,'proxy',done,total)
        actual=False
        if photo:
            with fc.Image.open(src) as im:
                im=fc.ImageOps.exif_transpose(im).convert('RGB')
                im.thumbnail((1440,1080))
                im.save(dest/jpg,quality=93)
        else:
            _encode(['-ss',str(first/30),'-i',src,'-t',str((last-first)/30),'-map','0:V:0',
                     *(['-map','0:a:0','-c:a','aac'] if preview else ['-an']),
                     '-vf','scale=%s:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1'
                          % _box(last-first),
                     '-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-preset',PRESET,
                     '-map_metadata','-1',dest/(uid+'.mp4')],
                    (last-first)/30,
                    lambda percent: _report(progress,'proxy',done,total,percent))
            # Publish only the track the proxy really carries, never the request.
            actual=_sounding(dest/(uid+'.mp4'))
            fc.require(actual==bool(preview),'proxy sound mismatch')
            ff('-ss',str((last-first)/60),'-i',dest/(uid+'.mp4'),'-frames:v','1',
               '-vf','scale=320:-2',dest/jpg)
        media.append(dict(id=uid,ref=job['ref'],first=first,last=last,photo=photo,sound=bool(sound),
                          previewSound=bool(actual),
                          date=job['date'].isoformat() if job['date'] else '',poster=jpg,
                          url=jpg if photo else uid+'.mp4'))
        done+=1
    fc.require(media,'no eligible sources')
    media.sort(key=lambda m:(not m['date'],m['date']))
    prev=None
    group=0
    for m in media:
        now=dt.datetime.fromisoformat(m['date']) if m['date'] else None
        if not now or not prev or now.tzinfo!=prev.tzinfo or not 0<=(now-prev).total_seconds()<=900:
            group+=1
        m['group']=group
        prev=now
    data=dict(session=session(w,kind,dest.name),series=dest.name,account=g['account'],route=route(kind),media=media,fixture=g.get('fixture') is True)
    fc.write(dest/'album.json',data)
    for name in ('album.html','album.js'):
        shutil.copyfile(HERE/name,dest/name)
    (dest/'data.js').write_text('const album='+json.dumps(data,ensure_ascii=True))
    _report(progress,'finish',total,total)
    return dict(file=str(dest/'album.html'),items=len(media))


def propose(w, album, notes):
    g,_,rows=fc.catalog(w)
    fc.require(notes['format']=='narralens.reaction@1' and
               notes['session']==album['session']==session(w,album['route']['default']['mode'],album['series']) and
               notes['account']==album['account']==g['account'],'stale or foreign album')
    media={m['id']:m for m in album['media']}
    chosen={}
    blocked=set()
    for i,n in enumerate(notes['notes'],1):
        if n.get('removed') or n.get('revoked') or n['decision']=='note':
            continue
        fc.require(n.get('media') in media,'unresolved source')
        m=media[n['media']]
        if n['decision']=='exclude':
            blocked.add(m['ref'])
        else:
            fc.require(n['decision'] in ('anchor','detail','silent'),'unsupported instruction')
            chosen[m['id']]=(i,n,m)
    mode=album['route']['default']['mode']
    fc.require(mode in FIELD,'not a field section')
    shots=[]
    for i,n,m in sorted(chosen.values(),key=lambda x:x[1]['decision']=='detail'):
        ref=m['ref']
        if ref in blocked:
            continue
        a,b=m['first'],m['last']
        if not m['photo'] and n.get('from') is not None:
            focus=round(n['from']*30)
            fc.require(a<=focus<=b,'anchor outside approved interval')
            a=max(a,focus-45)
            b=min(b,focus+75)
        # SegmentIndex serializes segment ends in milliseconds. Keep complete 100 ms blocks.
        if not m["photo"] and b-a>=3:
            b-=(b-a)%3
        row=rows[ref]
        shots.append(dict(ref=ref,offset=a,frames=b-a,chapter=1,
                          reason=f"reaction {i} / {n['decision']}",
                          mute=bool(n['decision']=='silent' or row.get('mute') or not g['audio'])))
    fc.require(shots and any(s['reason'].split()[-1]!='detail' for s in shots),'no main event')
    edit=dict(collection=mode, account=g['account'], grant=fc.sha(w/'grant.json'),
              discovery=fc.sha(w/'discovery.json'),intent=ROUTES[mode],shots=shots)
    # A note yields a proposal only. Production still calls check() against the original.
    if not album.get('progressive'):fc.check(w,edit)
    return edit



def picture_proposal(w,edit_file,d):
    """Use the existing picture-only index contract. Keep audio outside it."""
    edit=fc.read(edit_file)
    rows,paths=fc.check(w,edit)
    d.mkdir()
    picture=d/'picture'
    picture.mkdir()
    for ref,path in paths.items():
        fc.require(rows[ref]['kind']=='video','photos use the folder candidate')
        shot=next(x for x in edit['shots'] if x['ref']==ref)
        fc.require(sum(x['ref']==ref for x in edit['shots'])==1,'split repeated source into separate plans')
        sp.run(['ffmpeg','-v','error','-n','-threads','2','-filter_threads','2','-ss',str(shot['offset']/30),
                '-i',path,'-map','0:V:0','-an','-map_metadata','-1','-vf','fps=30,scale=640:-2',
                '-frames:v',str(shot['frames']),'-pix_fmt','yuv420p','-c:v','libx264','-threads','2',
                picture/(ref+'.mp4')],check=True)
    ts='node_modules/.bin/tsx'
    sp.run([ts,HERE/'beat-index.ts',d,'proxy',picture],check=True)
    sp.run([ts,HERE/'album-proposal.ts',w,d/'proxy-index/segment-index.json',edit_file,
            d/'proposal.json'],check=True)


def refresh(w, album, notes):
    """Invalidate old local cuts on receipt of changed selections, even if all were revoked."""
    fc.require(notes['session']==album['session']==session(w,album['route']['default']['mode'],album['series'])
               and notes['account']==album['account'] and notes['format']=='narralens.reaction@1',
               'wrong album')
    keys=('media','from','to','decision','revoked','removed')
    choices=[{k:n.get(k) for k in keys} for n in notes['notes']]
    digest=hashlib.sha256(json.dumps(choices,sort_keys=True).encode()).hexdigest()
    key=album['session']
    affected=[]
    for path in w.glob('*.json'):
        if path.name in ('discovery.json','grant.json','prior.json'):
            continue
        try:
            cut=fc.read(path)
        except ValueError:
            continue
        if isinstance(cut,dict) and cut.get('reaction_session')==key and cut.get('reaction_digest')!=digest:
            affected.append(path.name)
    fc.write(w/('current-'+key+'.json'),dict(digest=digest,stale=affected))
    return dict(reaction_session=key,reaction_digest=digest)


def command(root, argv):
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['route','build','plan'])
    p.add_argument('--mode',choices=ROUTES,default='life')
    p.add_argument('--section',action='append',default=[])
    p.add_argument('--work',type=Path)
    p.add_argument('--album',default='album')
    p.add_argument('--picture-proposal',action='store_true')
    p.add_argument('--notes',type=Path)
    p.add_argument('--name',default='reaction-cut')
    a=p.parse_args(argv)
    if a.action=='route':
        return route(a.mode,dict(x.split('=',1) for x in a.section))
    w=a.work.resolve(strict=True)
    fc.require(w.is_relative_to(root.resolve()) and all(re.fullmatch('[a-z0-9_-]+',x)
               for x in [a.album,a.name]),'candidate directories only')
    d=w/a.album
    fc.require(not d.is_symlink(),'album symlink')
    if a.action=='build':
        return build(w,d,a.mode)
    album=fc.read(d/'album.json')
    fc.require(album['series']==a.album,'wrong series')
    notes=fc.read(a.notes)
    current=refresh(w,album,notes)
    edit=propose(w,album,notes)
    edit.update(current)
    out=w/(a.name+'.json')
    fc.save_new(out,edit)
    if a.picture_proposal:
        picture_proposal(w,out,w/a.name)
    return dict(file=str(out),shots=len(edit['shots']))
