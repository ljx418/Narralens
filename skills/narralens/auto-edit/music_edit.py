"""Map measured motion to actual beats. All input, review and recovery data stay local."""
import argparse,math
from pathlib import Path
from fractions import Fraction
import numpy as np
from style_cut import read,write,sha
from music_scan import run
from range_filter import _kind

HERE=Path(__file__).parent

def candidates(row,frames,offset):
    m=row['metrics']
    v=row['selection']
    if v['status']!='keep':return []
    a=max(6,math.ceil(v['start']*30))
    b=min(len(m)-6,math.floor(v['end']*30))
    if b-a<frames:return []
    flow=np.array([x['motion'] for x in m])
    pan=np.array([x['pan'] for x in m])
    local=np.convolve(flow/(1+pan),[.25,.5,.25],'same')
    valid=np.array([not _kind(x['mean'],x['std'],x['sharp']) and x['std']>5 for x in m])
    score=local/(np.percentile(local,75)+.15)
    out=[]
    for k in range(a+offset,b-frames+offset+1):
        s=k-offset
        if local[k]<max(local[k-5:k+6]) or not valid[s:s+frames].all():continue
        merit=score[k]/(1+pan[s:s+frames].mean())
        out.append((merit,row['id'],s,k,local[k],pan[k]))
    return out

def plan(d,kind,avoid,phrase,reserve=()):
    music=read(d/'audiomap.json')
    rows=read(d/'scan.json')['videos']
    beats=music['grid']['beats_sec']
    phrases=music['phrases']
    if phrase<0 or phrase+(4 if kind=='full' else 2)>=len(phrases):raise ValueError('not enough phrases')
    start=phrases[phrase]['start']
    seq=[x for x in beats if x>=start-.01]
    last=phrases[phrase+(4 if kind=='full' else 2)]['start']
    # Keep the resolution of the closing phrase when it runs into the tail.
    bars={'action':[0,4,8,12,16,20,24,28,32],'hold':[0,8,16,24,32],
          'full':[0,8,16,20,24,28,32,40,44,48,56,64]}[kind]
    if len(seq)<bars[-1] or abs(seq[bars[-1]-1]-last)>1:raise ValueError('select complete phrases')
    used=list(reserve);shots=[];previous=None
    for j,(i,z) in enumerate(zip(bars,bars[1:])):
        target=seq[i+(z-i)//2]
        nearby=[e for e in music['events'] if abs(e['t']-target)<.09]
        event=max(nearby,key=lambda x:x['energy']) if nearby else None
        hit=event['t'] if event else target
        at=round((seq[i]-start)*30)
        n=round(((seq[z] if z!=bars[-1] else last)-start)*30)-at
        offset=round((hit-start)*30)-at
        if avoid and str(j) not in avoid:
            shots.append(None)
            continue
        pool=[]
        for r in rows:
            for merit,idx,s,k,m,p in candidates(r,n,offset):
                if idx==avoid.get(str(j)):continue
                if any(y==idx and s<e+6 and s+n>b-6 for y,b,e in used):continue
                count=sum(y==idx for y,b,e in used)
                weight=merit if kind!='hold' else 1/(.3+p+abs(m-.7))
                pool.append((weight/(1+count*2.5)/(10 if idx==previous else 1),idx,s,k,m,p))
        if not pool:raise ValueError(f'no safe cut {j}')
        _,idx,s,k,m,p=max(pool)
        r=next(x for x in rows if x['id']==idx)
        pts=np.array(r['pts'])-r['pts'][0]
        native=int(abs(pts-k/30).argmin())
        used.append((idx,s,s+n));previous=idx
        shots.append(dict(id=idx,start=s,frames=n,output_frame=at,peak=k,source_frame=native,
             source_sec=float(pts[native]),beat=target,hit=hit,peak_out=at+offset,
             error_ms=round(((at+offset)/30+start-hit)*1000,2),proxy_error_ms=round((pts[native]-k/30)*1000,2),
             confidence='medium' if m>p and event else 'low',motion=m,camera=p,observed=bool(event),
             reason='乐句长停留' if kind=='hold' else '局部运动峰对瞬态' if event else '瞬态不强，跟随拍网'))
    if not avoid and any(r['selection'].get('required') and r['id'] not in [x['id'] for x in shots] for r in rows):raise ValueError('missing required')
    return dict(kind=kind,start=start,end=last,shots=shots)

def render(d,name,edit,grant):
    folder=d/name
    folder.mkdir()
    write(folder/'edit.json',edit)
    rows=read(d/'scan.json')['videos']
    sources=read(d/'proxy-index/segment-index.json')['sources']
    clips=[];auth=[];ranges=[];total=0
    for s in edit['shots']:
        idx=s['id']; n=s['frames']; first=s['start']
        r=next(v for v in rows if v['id']==idx)
        sel=r['selection']
        if not isinstance(n,int) or n<=0 or not isinstance(first,int) or first<0:raise ValueError('invalid frames')
        if sel['status']!='keep' or first<math.ceil(sel['start']*30) or first+n>math.floor(sel['end']*30) or total!=s['output_frame']:raise ValueError('range')
        path=d/'picture'/f'{idx:02}.mp4'
        source=next(x for x in sources if x['sha256']==read(d/'picture.json')[path.name])
        if sha(path)!=read(d/'picture.json')[path.name]:raise ValueError('changed')
        tb=source['probe']['time_base'];unit=1/Fraction(tb)/30
        if unit.denominator!=1:raise ValueError('clock')
        ranges.append(dict(source_id=source['source_id'],time_base=tb,start_pts=int(first*unit),end_pts=int((first+n)*unit)))
        if not any(x['source_id']==source['source_id'] for x in auth):
            auth.append(dict(source_id=source['source_id'],sha256=source['sha256'],scope='edit-selection',granted_by='creator',evidence_path=str(grant.resolve()),evidence_sha256=sha(grant),note='local only',allows_non_real_material=False))
        total+=n
    for r in rows:
        selected=[(x['start'],x['start']+x['frames']) for x in edit['shots'] if x['id']==r['id']]
        if not selected and r['selection'].get('required'):raise ValueError('required')
        selected.sort()
        if any(b>c for (_,b),(c,_) in zip(selected,selected[1:])):raise ValueError('overlap')
    write(folder/'ranges.json',dict(authorizations=auth,ranges=ranges))
    run('node_modules/.bin/tsx',str(HERE/'beat-index.ts'),str(d),'check',str(folder/'ranges.json'))
    for s in edit['shots']:
        first=s['start'];n=s['frames'];mute=True
        path=d/'picture'/f"{s['id']:02}.mp4"
        dest=d/'cuts' /f"{read(d/'picture.json')[path.name]}-{first}-{n}-{int(mute)}.mp4"
        dest.parent.mkdir(exist_ok=True)
        if not dest.exists():
            tmp=dest.with_suffix('.tmp.mp4')
            run('ffmpeg','-v','error','-y','-threads','2','-ss',str(first/30),'-i',str(d/'picture'/f"{s['id']:02}.mp4"),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t',str(n/30),'-af','volume=0','-c:v','libx264','-crf','16','-preset','veryfast','-threads','3','-bf','0','-video_track_timescale','90000','-c:a','aac','-b:a','192k',str(tmp))
            tmp.rename(dest)
        clips.append(dict(s,path=str(dest),sha256=sha(dest),mute=mute,base=first))
    write(folder/'manifest.json',dict(clips=clips,width=720,height=1280))
    run('node_modules/.bin/tsx',str(HERE/'export-candidate.ts'),str(folder/'manifest.json'),str(folder/'openfilm'))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('folder',type=Path);p.add_argument('name');p.add_argument('grant',type=Path)
    p.add_argument('--kind',choices=['action','hold','full'],default='full')
    p.add_argument('--phrase',type=int,default=13)
    p.add_argument('--edit',type=Path)
    p.add_argument('--replace',type=int,help='one-based shot to replace')
    a=p.parse_args()
    if not a.grant.is_file() or not a.grant.stat().st_size or not a.name.isidentifier():p.error('grant/name')
    edit=read(a.edit) if a.edit else plan(a.folder,a.kind,{},a.phrase)
    if a.replace:
        j=a.replace-1
        if j<0 or j>=len(edit['shots']):p.error('shot')
        reserve=[(s['id'],s['start'],s['start']+s['frames']) for i,s in enumerate(edit['shots']) if i!=j]
        alt=plan(a.folder,edit['kind'],{str(j):edit['shots'][j]['id']},a.phrase,reserve)
        if alt['start']!=edit['start']:p.error('wrong phrase')
        edit['shots'][j]=alt['shots'][j]
    render(a.folder,a.name,edit,a.grant)
