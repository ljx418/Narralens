"""Offline folder adapter. Reuse selection, timing, source-range and OpenFilm tools."""
import argparse
import inspect
from collections import Counter
from fractions import Fraction
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess as sp
import sys
import time

import cv2
import numpy as np
from PIL import Image, ImageOps
from screen_media import read, write, fingerprint, measure, ROOT
from style_cut import sha
from range_filter import decide, _kind

HERE = Path(__file__).resolve().parent
VIDEO = {'.mp4','.mov','.mkv','.webm','.m4v','.avi'}
PHOTO = {'.jpg','.jpeg','.png','.webp','.mpo'}
AUDIO = {'.mp3','.flac','.wav','.m4a','.aac','.ogg'}


def require(ok, why):
    if not ok:
        raise ValueError(why)


def album_session(w, mode, series):
    identity = sha(w/'grant.json') + sha(w/'discovery.json')
    return hashlib.sha256((identity+'/'+mode+'/'+series).encode()).hexdigest()


def grant(w):
    g = read(w/'grant.json')
    require(g.get('scope') == 'local-preview' and g.get('evidence','').strip()
            and re.fullmatch('[a-z][a-z0-9_]{0,39}',g['account'])
            and type(g['audio']) is bool, 'scope, account, audio or evidence')
    if 'reaction_parent' in g:
        link=g['reaction_parent']
        parent=w.parent.parent
        key=link['session']
        require(re.fullmatch('[a-f0-9]{64}',key) and re.fullmatch('[a-z0-9_-]+',link['series']),
                'bad parent')
        series=link['series']
        mode=read(parent/series/'album.json')['route']['default']['mode']
        require(album_session(parent,mode,series)==key and sha(w.parent/'receipt.json')==g['evidence']
                and read(parent/('voice-'+key+'.json'))['digest']==link['digest'],
                'recording approval expired')
    if 'owner' in g:
        from studio_sources import roots
        return g,roots(w,g)[0].parent
    root = Path(g['root']).resolve(strict=True)
    require(root.is_dir() and not w.is_relative_to(root), 'use a separate source directory')
    return g,root


def probe(path,kind):
    if kind == 'photo':
        with Image.open(path) as im:
            require(im.width*im.height <= 60000000,'photo too large')
            im.thumbnail((640,640))
            point = measure(cv2.cvtColor(np.array(ImageOps.exif_transpose(im).convert('RGB')),cv2.COLOR_RGB2BGR),0)
        return dict(status='review' if _kind(point['mean'],point['std'],point['sharp']) else 'keep',
                    sound=False, points=[point])
    meta=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',path],timeout=35))
    streams=meta['streams']
    audio=any(s['codec_type']=='audio' for s in streams)
    if kind=='audio':
        require(audio,'no audio')
        # Decimal ffprobe format duration loses fractional microseconds. For PCM WAV,
        # use exact stream samples so e.g. 1324/30 seconds is not rejected as short.
        stream=next(s for s in streams if s['codec_type']=='audio')
        ticks=stream.get('duration_ts')
        if (meta['format'].get('format_name')=='wav' and stream.get('codec_name')=='pcm_s16le'
            and type(ticks) is int and stream.get('time_base')=='1/48000'):
            return dict(sound=True,status='keep',start=0,end=ticks/48000)
        return dict(sound=True,status='keep',start=0,end=float(meta['format']['duration']))
    v=next(s for s in streams if s['codec_type']=='video' and not s['disposition'].get('attached_pic'))
    length=float(v.get('duration') or meta['format']['duration'])
    times=sorted(set([0,length*.1,length*.5,length*.9,max(0,length-.2)]))
    points=[]
    for t in times:
        raw=sp.check_output(['ffmpeg','-v','error','-nostdin','-threads','2','-ss',str(t),'-i',path,
            '-map','0:V:0','-frames:v','1','-vf','scale=320:180','-pix_fmt','bgr24','-f','rawvideo','-'],timeout=25)
        if raw:
            points.append(measure(np.frombuffer(raw,np.uint8).reshape(180,320,3),t))
    return dict(decide(length,points),points=points,sound=audio,duration=length)


def scan(w):
    g,root=grant(w)
    prev=read(w/'prior.json') if (w/'prior.json').exists() else {}
    cache=w/'discovery.json'
    old=read(cache) if cache.exists() else {}
    key=sha(w/'grant.json')+(sha(w/'prior.json') if (w/"prior.json").exists() else '')
    saved=old.get('items',{}) if old.get('key')==key else {}
    rows={};hits=0
    if 'reaction_parent' in g:
        approved={i['file']:i['sha256'] for i in read(w.parent/'receipt.json')['origins']}
    for path in sorted(root.rglob('*')):
        ext=path.suffix.lower()
        if ext not in VIDEO|PHOTO|AUDIO or path.is_symlink() or not path.resolve().is_relative_to(root) or not path.is_file():
            continue
        rel=str(path.relative_to(root))
        if 'reaction_parent' in g:
            require(approved.get(rel)==sha(path),'unapproved recording')
        ref=hashlib.sha256(rel.encode()).hexdigest()[:20]
        stamp=[path.stat().st_size,path.stat().st_mtime_ns]
        if saved.get(ref,{}).get('stamp')==stamp:
            rows[ref]=saved[ref];hits+=1
            continue
        kind='video' if ext in VIDEO else 'photo' if ext in PHOTO else 'audio'
        sig=fingerprint(path)
        if rel in prev:
            x=prev[rel]
            if x.get('sample')!=sig or x.get('bytes')!=stamp[0]:
                x=dict(status='review',reasons=['changed'])
        else:
            try:
                x=probe(path,kind)
            except (ValueError,OSError,sp.SubprocessError,KeyError,StopIteration):
                x=dict(status='review',reasons=['probe'])
        if x.get('status')=='keep' and (not x.get('end',1)>x.get('start',0) or not math.isfinite(x.get('end',1))):
            x=dict(status='review',reasons=['timebase'])
        rows[ref]=dict(x,rel=rel,kind=kind,sample=sig,stamp=stamp)
    result=dict(key=key,items=rows)
    if old.get('rules'):
        require(saved and all(ref in rows and rows[ref]==saved[ref] for ref in old['rules']),
                'changed selection, preserve this workspace and review in a new one')
        result['rules']=old['rules']
    write(cache,result)
    return dict(total=len(rows),cached=hits,summary=dict(Counter(x['kind']+'-'+x['status'] for x in rows.values())))


def catalog(w):
    g,root=grant(w)
    cache=read(w/'discovery.json')
    require(cache['key']==sha(w/'grant.json')+(sha(w/'prior.json') if (w/'prior.json').exists() else ''),'rescan required')
    if g.get('progressive'):
        from progressive import enrich
        enrich(w,cache['items'])
    for ref,rule in cache.get('rules',{}).items():
        row=cache['items'][ref]
        row.update(rule)
        if rule.get('exclude'):row['status']='exclude'
    return g,root,cache['items']


def choose(w,changes):
    """Resolve overrides against screened rows. A restore removes only local overrides."""
    cache=read(w/'discovery.json')
    _,_,rows=catalog(w)
    rules=dict(cache.get('rules',{}))
    for ref,op in changes.items():
        row=cache['items'][ref]
        if op is None:
            rules.pop(ref,None)
            continue
        require(row['status']=='keep' and op.get('reason','').strip(),'only screened inputs with a reason')
        require(set(op)<=set('start end mute required exclude tags reason'.split()),'unsupported override')
        previous=rules.get(ref,{})
        rule={**previous,**op}
        require(all(type(rule.get(k,False)) is bool for k in ('required','exclude','mute')),'bad flag')
        require(not rule.get('required') or (row['kind']!='audio' and not rule.get('exclude')),'required conflict')
        require(not row.get('required') or (not rule.get('exclude') and rule.get('required',True)),'prior required')
        require(not row.get('mute') or rule.get('mute',True),'prior mute')
        if 'start' in rule or 'end' in rule:
            require(row['kind']!='photo' and row['start']<=rule.get('start',row['start'])<
                    rule.get('end',row['end'])<=row['end'],'trim outside screened range')
        tags=rule.get('tags',[])
        require(isinstance(tags,list) and all(isinstance(t,str) for t in tags),'tags')
        rules[ref]=rule
    history=w/'selection-history'
    history.mkdir(exist_ok=True)
    save_new(history/(str(time.time_ns())+'.json'),dict(before=cache.get('rules',{}),after=rules,
              discovery=sha(w/'discovery.json')))
    cache['rules']=rules
    if not rules: del cache['rules']
    tmp=history/(str(time.time_ns())+'.json')
    write(tmp,cache)
    tmp.replace(w/'discovery.json')


def allowed(row,start,n):
    if row['status']!='keep' or type(n)!=int or n<=0 or type(start)!=int or start<0:
        return False
    if row['kind']=='photo':
        return start==0
    a,b=start/30,(start+n)/30
    return (a>=row['start'] and b<=row['end'] and
            not any(a<hi and b>lo for lo,hi in row.get('avoid',[])))


def propose(w,brief,topic,sections,omit=()):
    g,_,rows=catalog(w)
    require(re.fullmatch('[a-z][a-z0-9_]{0,39}',topic),'collection')
    used=set();shots=[]
    for section in sections:
        for length in section['seconds']:
            n=round(length*30)
            options=[]
            for ref,r in rows.items():
                if (ref in omit or r['sample'] in used or r['kind']!=section.get('kind','video')
                    or r['status']!='keep' or (shots and ref==shots[-1]['ref'])):
                    continue
                labels=section.get('keywords',[])
                hints=r.get('hints',[])
                middle=(r.get('start',0)+r.get('end',0))/2
                for at,tags in hints+[[middle,r.get('tags',[])]]:
                    start=0 if r['kind']=='photo' else max(math.ceil(r['start']*30),min(
                        math.floor(r['end']*30)-n,round(at*30-n/2)))
                    if not allowed(r,start,n):
                        # A blocked midpoint does not disqualify the whole video.
                        # Keep semantic hint tags local to their original window.
                        if r['kind']!='video' or at!=middle or tags!=r.get('tags',[]):
                            continue
                        from selection_scope import retained_windows
                        bounds=dict(first=math.ceil(r['start']*30),last=math.floor(r['end']*30))
                        candidates=[max(lo,min(start,hi-n)) for lo,hi in retained_windows(bounds,r)
                                    if hi-lo>=n]
                        if not candidates:continue
                        start=min(candidates,key=lambda t:(abs(t-start),t))
                        if not allowed(r,start,n):continue
                    score=10*len(set(labels)&set(tags))+int(r.get('sound',False))+int(not r.get('previous'))*3
                    if r.get('required'):score+=100
                    options.append((-score,ref,start))
            require(options,'no eligible shot, shorten or review selection')
            _,ref,start=min(options)
            r=rows[ref];used.add(r['sample'])
            shots.append(dict(ref=ref,offset=start,frames=n,reason=section['purpose'],
                              chapter=section.get('chapter'),mute=bool(r.get('mute') or not g['audio'])))
    return dict(collection=topic,account=g['account'],grant=sha(w/'grant.json'),
                discovery=sha(w/'discovery.json'),intent=brief,shots=shots)


def recording_track(w,track):
    name=track['recording']
    require(re.fullmatch('[a-z0-9_-]+',name),'recording folder')
    folder=(w/name/'candidate').resolve(strict=True)
    require(folder.parent.parent==w.resolve(),'foreign recording')
    g,root,rows=catalog(folder)
    require(g.get('reaction_parent') and g['account']==grant(w)[0]['account']
            and g['audio'] and grant(w)[0]['audio'],'voice approval')
    row=rows[track['ref']]
    require(row['kind']=='audio' and not row.get('mute') and row['status']=='keep','inactive voice')
    return g,root,rows


def resolve_source(w,g,root,row):
    if 'owner' in g:
        from studio_sources import source
        return source(w,g,row)
    path=(root/row['rel']).resolve(strict=True)
    require(path.is_relative_to(root),'outside source')
    return path


def check(w,edit):
    if 'reaction_session' in edit:
        key=edit['reaction_session']
        require(re.fullmatch('[a-f0-9]{64}',key),'album identity')
        require(read(w/('current-'+key+'.json'))['digest']==edit['reaction_digest'],
                'superseded reaction, review the current selection')
    g,root,rows=catalog(w)
    require(edit['grant']==sha(w/'grant.json') and edit['discovery']==sha(w/'discovery.json')
            and g['account']==edit['account'],'stale selection or account')
    require(re.fullmatch('[a-z][a-z0-9_]{0,39}',edit['collection']) and edit['shots'],'collection or empty')
    if 'recording' in edit.get('soundtrack',{}):
        recording_track(w,edit['soundtrack'])
    used={};paths={}
    for s in edit['shots']:
        ref=s['ref'];r=rows[ref];first=s['offset'];n=s['frames']
        require(isinstance(s.get('reason'),str) and s['reason'].strip(),'shot purpose')
        require(r['kind'] in ('video','photo') and allowed(r,first,n),'excluded or out of range')
        require(type(s['mute']) is bool and (s['mute'] or (not r.get('mute') and g['audio'])),'protected audio')
        require(not any(first<y and first+n>x for x,y in used.get(r['sample'],[])),'duplicate interval')
        used.setdefault(r['sample'],[]).append((first,first+n))
        # One full digest per reference per validation. Never cache across revisions.
        if ref not in paths:
            p=resolve_source(w,g,root,r)
            require(fingerprint(p)==r['sample'],'changed media')
            paths[ref]=p
        stat=paths[ref].stat()
        require([stat.st_size,stat.st_mtime_ns]==r['stamp'],'changed media')
    require(all(k in paths for k,x in rows.items() if x.get('required')),'required missing')
    return rows,paths


def proxy(path,row,shot,dest):
    n=shot['frames']
    args=['ffmpeg','-nostdin','-v','error','-n','-threads','3','-filter_threads','3']
    if row['kind']=='photo':
        with Image.open(path) as im:
            im=ImageOps.exif_transpose(im).convert('RGBA')
            im.thumbnail((1920,1080))
            im.save(dest.with_suffix('.png'),exif=b'')
        args+=['-framerate','30','-i',dest.with_suffix('.png')]
    else:
        args+=['-ss',str(shot['offset']/30),'-i',path]
    silent=not row['sound'] or shot['mute']
    if silent:args+=['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']
    filters='fps=30,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p'
    if row['kind']=='photo':
        # Decode a still once. Looping a PNG demuxer repeatedly reads the same mounted file.
        filters='tpad=stop_mode=clone:stop_duration='+str(n/30)+','+filters
    args+=['-map','0:V:0','-map','1:a' if silent else '0:a:0','-vf',filters,'-af',
           f'aresample=48000:async=1:first_pts=0,apad,afade=t=in:d=0.055,afade=t=out:st={max(0,n/30-.12)}:d=0.12',
           '-t',str(n/30),'-ac','2','-c:a','aac','-b:a','192k','-map_metadata','-1',
           '-video_track_timescale','90000','-bf','0']
    encoder=['-c:v','h264_nvenc','-cq','18','-b:v','0'] if Path('/dev/dxg').exists() else ['-c:v','libx264','-preset','veryfast','-threads','3','-crf','18']
    try:
        sp.run(args+encoder+[dest],check=True,timeout=240)
    except sp.CalledProcessError:
        if 'h264_nvenc' not in encoder:raise
        # Only the private temporary output of this call may be retried.
        dest.unlink(missing_ok=True)
        sp.run(args+['-c:v','libx264','-preset','veryfast','-threads','3','-crf','18',dest],
               check=True,timeout=240)
    frames=int(sp.check_output(['ffprobe','-v','error','-select_streams','V:0','-show_entries','stream=nb_frames','-of','csv=p=0',dest]))
    require(frames==n,'incomplete proxy')


PROXY_VERSION=hashlib.sha256(inspect.getsource(proxy).encode()).hexdigest()


def limit_field_peaks(shots,source,destination):
    """Oversample and limit selected field sound only. Keep original video packets."""
    require(shots and any(s.get('limitPeak') for s in shots),'empty')
    # 192 kHz at 30 fps gives exact frame boundaries. Split in samples to
    # avoid leaking the limited signal into the following shot.
    graph='[0:a:0]aresample=192000,asplit='+str(len(shots))+''.join(
        f'[a{i}]' for i in range(len(shots)))+';'
    offset=0
    for i,shot in enumerate(shots):
        end=offset+shot['frames']*6400
        graph+=f'[a{i}]atrim=start_sample={offset}:end_sample={end},asetpts=PTS-STARTPTS'
        if shot.get('limitPeak'):
            require(not shot['mute'] and shot['limitPeak'] is True,'protected audio')
            graph+=',alimiter=limit=0.74:attack=5:release=90:level=false:latency=true'
        graph+=f'[s{i}];'
        offset=end
    graph+=''.join(f'[s{i}]' for i in range(len(shots)))
    graph+=f'concat=n={len(shots)}:v=0:a=1,aresample=48000[a]'
    sp.run(['ffmpeg','-nostdin','-v','error','-n','-i',source,'-filter_complex',graph,
            '-map','0:v:0','-map','[a]','-c:v','copy','-c:a','aac','-b:a','256k',
            '-map_metadata','-1','-movflags','+faststart',destination],check=True,timeout=240)


def run(w,edit,d,*,cache_only=False,previous=None):
    start=time.monotonic()
    rows,paths=check(w,edit)
    d.mkdir();write(d/'edit.json',edit)
    clips=[];total=0
    assets=d/'sources';assets.mkdir()
    cache=w/'cache';cache.mkdir(exist_ok=True)
    from picture_reuse import still_proxies, restore_still
    knowledge=w.name=='work' and w.parent.parent.name=='.narralens' and edit.get('collection')=='knowledge'
    prior=still_proxies(w.parent.parent,previous,PROXY_VERSION) if knowledge and previous else {}
    animated={}
    if any('sceneCopy' in s for s in edit['shots']):
        from illustrated_chapter import prepare
        animated=prepare(d,edit,cache_only=cache_only)
    report_at=0
    for i,s in enumerate(edit['shots']):
        ref=s['ref'];row=rows[ref];first=s['offset'];n=s['frames']
        key=hashlib.sha256(json.dumps([ref,row['stamp'],row['sample'],first,n,s['mute'],PROXY_VERSION]).encode()).hexdigest()
        if i in animated:
            movie,offset=animated[i]
            key=hashlib.sha256(f'{key}:{sha(movie)}:{offset}'.encode()).hexdigest()
        poster=sha(paths[ref]) if knowledge and row['kind']=='photo' and s['mute'] and i not in animated else None
        restored=False
        cached=cache/(key+'.mp4')
        receipt=cached.with_suffix('.json')
        if not receipt.exists() or not cached.exists():
            import tempfile
            with tempfile.TemporaryDirectory(dir=cache) as temp:
                tmp=Path(temp)/'shot.mp4'
                if i in animated:
                    proxy(movie,dict(kind='video',sound=False),dict(s,offset=offset),tmp)
                elif poster and restore_still(prior,poster,n,tmp):
                    restored=True
                else:
                    proxy(paths[ref],row,s,tmp)
                tmp.replace(cached)
            write(receipt,dict(sha=sha(cached)))
        h=sha(cached);require(h==read(receipt)['sha'],'changed proxy')
        path=assets/(h+'.mp4')
        require(not path.exists(),'identical shots')
        import shutil
        shutil.copyfile(cached,path)
        clips.append(dict(id=ref,source=str(paths[ref]),path=str(path),sha256=h,frames=n,output_frame=total,
                          start=first/30,end=(first+n)/30,base=first,mute=s['mute'],
                          still=row['kind']=='photo' and i not in animated,reason=s['reason']))
        if poster:
            clips[-1].update(posterDigest=poster,encoderVersion=PROXY_VERSION,reusedStill=restored)
        if row['kind']=='photo' and s['mute']:
            clips[-1]['silentSource']=True
        if i in animated:
            clips[-1].update(silentSource=True,poster=str(paths[ref]),source=str(movie),base=offset,
                             start=offset/30,end=(offset+n)/30,scene=s['scene'])
        total+=n
        if time.monotonic()>=report_at or len(clips)==len(edit['shots']):
            try:
                write(d/'shot-progress.json',dict(prepared=len(clips)))
            except OSError:
                pass  # Display only. Never abort production on a missed update.
            report_at=time.monotonic()+1
    write(d/'manifest.json',dict(clips=clips))
    payload=dict(shots=[dict(id=f'S{i}',duration=c['frames']/30) for i,c in enumerate(clips)],target_duration=total/30)
    write(d/'pacing.json',json.loads(sp.check_output([sys.executable,'-B',HERE/'om-pacing.py'],input=json.dumps(payload).encode())))
    validate_export(w,d,clips,previous=previous)
    if edit.get('soundtrack'):
        local_audio(w,edit,d/'openfilm/export.mp4',d/'mix.mp4')
    elif any(s.get('limitPeak') for s in edit['shots']):
        limit_field_peaks(edit['shots'],d/'openfilm/export.mp4',d/'mix.mp4')
    write(d/'cost.json',dict(seconds=time.monotonic()-start,frames=total,tokens=None))


def picture_ranges(source, ticks):
    """Check every contiguous indexed span without splitting the rendered shot."""
    cursor=0
    ranges=[]
    for segment in sorted(source['segments'],key=lambda v:v['start_pts']):
        a,b=segment['start_pts'],segment['end_pts']
        require(type(a) is int and type(b) is int and 0<=a<b,'invalid picture index')
        if b<=cursor:continue
        require(a<=cursor,'picture index gap')
        end=min(b,ticks)
        ranges.append(dict(source_id=source['source_id'],time_base=source['probe']['time_base'],
                           start_pts=cursor,end_pts=end))
        cursor=end
        if cursor==ticks:break
    require(cursor==ticks and ranges,'picture index gap')
    return ranges


def validate_export(w,d,clips,*,previous=None):
    ts=['node_modules/.bin/tsx',HERE/'beat-index.ts',d]
    # Use the existing music_scan picture-only scope. No transcript/semantic audio claim.
    pictures=d/'picture'
    pictures.mkdir()
    for i,c in enumerate(clips):
        dest=pictures/f'{i:03}.mp4'
        sp.run(['ffmpeg','-nostdin','-v','error','-n','-i',c['path'],'-map','0:V:0',
                '-c:v','copy','-an',dest],check=True)
        c['picture_digest']=sha(dest)
    if previous and w.name=='work' and w.parent.parent.name=='.narralens':
        from picture_reuse import seed
        seed(w.parent.parent,previous,d,{c['picture_digest'] for c in clips})
    sp.run(ts+['proxy',pictures],check=True)
    index=read(d/'proxy-index/segment-index.json')
    sources={s['sha256']:s for s in index['sources']}
    auth=[];ranges=[]
    for c in clips:
        s=sources[c['picture_digest']]
        tb=s['probe']['time_base']
        ticks=Fraction(c['frames'],30)/Fraction(tb)
        require(ticks.denominator==1,'clock')
        ranges.extend(picture_ranges(s,int(ticks)))
        auth.append(dict(source_id=s['source_id'],sha256=s['sha256'],scope='edit-selection',
                         granted_by='creator',evidence_path=str(w/'grant.json'),evidence_sha256=sha(w/'grant.json'),
                         note='local only',allows_non_real_material=False))
    write(d/'ranges.json',dict(scope='picture only; original sound untranscribed',authorizations=auth,ranges=ranges))
    sp.run(ts+['check',d/'ranges.json'],check=True)
    sp.run(['node_modules/.bin/tsx',HERE/'export-candidate.ts',d/'manifest.json',d/'openfilm'],check=True)


def research(w,pack,mapping=None):
    import research_pack
    from bind_research import digest
    b=research_pack.validate_brief(read(pack/'narralens-brief.json'))
    p=read(pack/'production.json')
    research_pack.validate_production(p,b,[])
    g,root,rows=catalog(w)
    require(g['account']==p['account']['id'],'wrong account')
    local=mapping or {}
    if mapping is not None:
        require(local.get('account')==g['account'] and local.get('digest')==digest([b,p]),
                'stale research mapping')
        require(set(local['shots'])=={i['id'] for i in p['shots']},'map every shot')
    shots=[]
    assets={a['id']:a for a in p['assets']}
    for spec in p['shots']:
        if mapping is not None:
            # Replace a research lead with a local source. Never take rights from HTML.
            choice=local['shots'][spec['id']]
            ref=choice['ref']
            require(ref in rows and choice['reason'].strip(),'unreviewed local replacement')
            a,z=choice['source_seconds']
        else:
            ref,=spec['asset_ids']
            asset=assets[ref]
            require(asset.get('platform')=='local' and not asset.get('url') and
                    asset.get('rights')=='本机试剪' and ref in rows,'require reviewed local binding')
            a,z=asset['source_seconds']
        require(0<=a<z and math.isfinite(z),'source window')
        n=round(spec['seconds']*30)
        require(math.ceil(a*30-1e-6)+n<=z*30+1e-6,'outside local window')
        shots.append(dict(ref=ref,offset=math.ceil(a*30-1e-6),frames=n,reason=spec['picture'],
                          chapter=spec['chapter'],research=spec['id'],materials=spec['materials'],
                          mute=bool(rows[ref].get('mute') or not g['audio'])))
    e=dict(collection=g['account'],account=g['account'],grant=sha(w/'grant.json'),
           discovery=sha(w/'discovery.json'),intent=b['intent'],chapters=b['draft']['outline'],
           research_digest=digest([b,p]),shots=shots)
    if mapping is not None:e['local_replacements']=mapping
    check(w,e)
    return e


def query(w,terms):
    _,_,rows=catalog(w)
    matches=[]
    for ref,r in rows.items():
        if r['status']!='keep':
            continue
        tags=set(r.get('tags',[]))
        for _,labels in r.get('hints',[]):
            tags.update(labels)
        if terms and not set(terms)&tags:
            continue
        matches.append(dict(ref=ref,kind=r['kind'],tags=sorted(tags),start=r.get('start'),end=r.get('end'),
                            required=r.get('required',False),mute=r.get('mute',False)))
    return matches


def local_audio(w,edit,source,destination):
    try:
        return _mix_track(w,edit,source,destination)
    except (OSError,KeyError,sp.SubprocessError) as exc:
        raise ValueError('audio unavailable') from exc


def _voice_gain(loud, peak, previous=None):
    # Preserve a small trim across retakes. A hotter replacement must
    # still meet the current loudness and true peak ceilings.
    gain = min(0., -16-loud, -2-peak)
    if (type(previous) in (int, float) and math.isfinite(previous)
            and gain-1 <= previous <= gain):
        return previous
    return gain


def _mix_track(w,edit,source,destination):
    from lead_mix import mix
    track=edit['soundtrack']
    g,root,rows=recording_track(w,track) if 'recording' in track else catalog(w)
    row=rows[track['ref']]
    require(g['audio'] and row['kind']=='audio' and not row.get('mute'),'audio permission')
    path=(root/row['rel']).resolve(strict=True)
    require(path.is_relative_to(root) and sha(path)==track['sha256'] and fingerprint(path)==row['sample']
            and track['purpose'].strip(),'audio changed')
    total=sum(s['frames'] for s in edit['shots'])
    require(allowed(row,track['offset'],total),'soundtrack range')
    # A single approved narration over fully muted pictures needs no second PCM bus.
    if (track.get('purpose') in ('local approved narration','local preset narration')
            and edit['collection']=='knowledge'
            and all(s['mute'] for s in edit['shots']) and track['offset']==0
            and len(track['segments'])==1 and track['segments'][0].get('lead')=='voice'):
        segment=track['segments'][0]
        gap=segment.get('gap')
        require(segment.get('start')==0 and segment.get('end')==total/30 and
                type(gap) in (int,float) and math.isfinite(gap) and gap>=0,'voice range')
        import wave
        try:
            with wave.open(str(path),'rb') as src:
                require((src.getframerate(),src.getnchannels(),src.getsampwidth(),src.getnframes())
                        ==(48000,2,2,total*1600),'narration clock')
                # Our full-length narration is one PCM RIFF with no trailing streams.
                with path.open('rb') as raw:
                    raw.seek(4)
                    require(int.from_bytes(raw.read(4),'little')+8==path.stat().st_size,'short track')
                src.setpos(total*1600-1)
                require(len(src.readframes(1))==4,'short track')
        except (EOFError,wave.Error,RuntimeError) as exc:
            raise ValueError('narration format') from exc
        # Fixed attenuation only. No automatic gain on quiet passages.
        # EBU R128 needs a 400 ms block. Zero-pad only the meter.
        measure='apad=whole_len=19200,ebur128=peak=true'
        meter=sp.run(['ffmpeg','-v','info','-nostdin','-nostats','-xerror','-protocol_whitelist','file','-i',path,
                      '-af',measure,'-f','null','-'],timeout=max(120,total/5),check=True,stderr=sp.PIPE,text=True)
        summary=meter.stderr.split('Summary:')[-1]
        levels=re.search(r'I:\s+(-?\d+(?:\.\d+)?) LUFS.*?Peak:\s+(-?\d+(?:\.\d+)?) dBFS',summary,re.S)
        require(levels,'narration levels')
        loud,peak=map(float,levels.groups())
        require(loud>-70,'silent narration')
        gain=_voice_gain(loud,peak,track.get('previousGainDB'))
        sp.run(['ffmpeg','-nostdin','-v','error','-n','-i',source,'-protocol_whitelist','file','-i',path,
                '-map','0:v:0','-map','1:a:0','-c:v','copy','-af',f'volume={gain:.1f}dB',
                '-c:a','aac','-b:a','192k','-movflags','+faststart',destination],timeout=max(120,total/5),check=True)
        write(destination.with_suffix('.json'),dict(roles={'voice':track['purpose']},
              requested=track['segments'],inputLUFS=loud,inputPeak=peak,gainDB=round(gain,1)))
        return
    def pcm(p,offset):
        data=sp.check_output(['ffmpeg','-nostdin','-v','error','-ss',str(offset/30),'-i',p,
            '-vn','-t',str(total/30),'-ar','48000','-ac','2','-f','f32le','-'],timeout=max(120,total/5))
        return np.frombuffer(data,dtype='<f4').reshape(-1,2)[:total*1600]
    bed=pcm(path,track['offset'])
    require(len(bed)==total*1600,'short track')
    voice='recording' in track or 'reaction_parent' in g or track.get('purpose') in ('local preset narration','local approved narration')
    segments=track['segments']
    if voice:
        # Historical two-slot mixes called the secondary input music.
        require(all(s['lead'] in ('voice','real','music') for s in segments),'choose voice or real')
        segments=[dict(s,lead='music' if s['lead']=='voice' else s['lead']) for s in segments]
    if voice and any(s['lead']=='music' for s in segments):
        require(np.any(bed),'silent narration')
    real=pcm(source,0)
    require(len(real)==len(bed),'short track')
    result,report=mix(real,bed,segments)
    if voice:
        report['roles']={'music':'authorized reaction voice','real':'location'}
        report['requested']=track['segments']
    sp.run(['ffmpeg','-v','error','-n','-i',source,'-f','f32le','-ar','48000','-ac','2','-i','pipe:0',
            '-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',destination],
           input=(result*.87).astype('<f4').tobytes(),timeout=max(120,total/5),check=True)
    write(destination.with_suffix('.json'),report)


def plan_from_request(w,request):
    spec=read(request)
    g,_,rows=catalog(w)
    require(spec['account']==g['account'],'account mismatch')
    edit=propose(w,spec['intent'],spec['collection'],spec['sections'],spec.get('omit',[]))
    check(w,edit)
    return edit


def save_new(dest,obj):
    with dest.open('x') as file:
        json.dump(obj,file,ensure_ascii=False,indent=2)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workspace',type=Path)
    actions=parser.add_subparsers(dest='action',required=True)
    actions.add_parser('scan')
    actions.add_parser('choose').add_argument('input',type=Path)
    actions.add_parser('query').add_argument('tags',nargs='*')
    for k in ('plan','research','check','run'):
        sub=actions.add_parser(k)
        sub.add_argument('input',type=Path)
        if k=='research':sub.add_argument('--mapping',type=Path)
        if k!='check':
            sub.add_argument('name')
    a=parser.parse_args()
    w=a.workspace.resolve(strict=True)
    require(w.is_relative_to((ROOT/'NL-029').resolve()),'local workspace')
    if a.action=='scan':
        print(scan(w))
    elif a.action=='choose':
        choose(w,read(a.input))
    elif a.action=='query':
        print(json.dumps(query(w,a.tags),ensure_ascii=False))
    elif a.action=='check':
        check(w,read(a.input))
        print('ok')
    else:
        require(re.fullmatch('[a-z0-9-]+',a.name),'new output name')
        if a.action=='run':
            run(w,read(a.input),w/a.name)
        else:
            edit=(research(w,a.input,read(a.mapping) if a.mapping else None)
                  if a.action=='research' else plan_from_request(w,a.input))
            save_new(w/(a.name+'.json'),edit)


if __name__=='__main__':
    main()
