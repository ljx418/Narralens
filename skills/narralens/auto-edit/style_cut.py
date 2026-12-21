"""NL-022 local candidate edits over the accepted NL-019 clips. No Host writes."""
import argparse, csv, hashlib, json, re, subprocess, sys, time
from pathlib import Path
from PIL import Image, ImageOps
from screen_media import SRC, OUT, read, write, fingerprint

STUDIO=OUT/'studio'
BASE={'food':'food-r2','travel':'travel-director'}
def sha(file):
    with open(file,'rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def plan(name):
    key=name.split('-')[0]
    # Source ordinals in the signed-off candidate, not raw file numbers.
    if name=='travel-walk':
        slots=list(range(1,14)); images={7:(3,'full')}
    elif name=='travel-memory':
        slots=[1,2,3,4,5,6,7,8,9,10,11,12,13];images={6:(1,'push'),8:(5,'pip')}
    elif name=='travel-full':
        slots=list(range(1,34));images={6:(1,'push'),8:(5,'pip'),21:(13,'full'),29:(35,'push'),31:(47,'full')}
    elif name=='food-table':
        slots=list(range(1,13));images={8:(6,'pip'),11:(0,'push')}
    else: raise ValueError('unknown plan')
    clips=read(SRC/BASE[key]/'manifest.json')['clips']
    shots=[]
    for i in slots:
        c=clips[i-1]; f=c['frames']
        if name=='travel-memory' and not c['caption']:
            f={2:78,3:96,5:105,6:156,7:84,8:144,11:72,12:78,13:159}[i]
        if name=='food-table' and i==11:f=177
        # Local frame audit: the first 1.4s of travel slot 7 include an occlusion.
        offset=42 if key=='travel' and i==7 else 0
        f=min(f,c['frames']-offset)
        s=dict(slot=i,frames=f,offset=offset,mute=False)
        if i in images:
            n,style=images[i]
            s['photo']=dict(ref=key+'-'+str(n),style=style,at=18 if style=='pip' else (14 if i==7 else 30),
                            frames=min(f-29 if style=='pip' else f-31,78 if style=='push' else 60),
                            purpose={'pip':'补充细节','full':'场景停顿','push':'记忆定格'}[style])
        shots.append(s)
    return dict(collection=key,origin='可撤销默认试剪',shots=shots)

def validate(cut,selection):
    key=cut['collection']
    if key not in BASE:raise ValueError('unknown collection')
    rows=read(SRC/(key+'.json'))
    base=read(SRC/BASE[key]/'manifest.json')['clips']
    root=Path(read(SRC/'metadata-sample.json')[key]['root']).resolve(strict=True)
    sound=read(SRC/(key+'-director')/'manifest.json')['clips']
    used=set()
    def allow(ref,image):
        if not re.fullmatch(key+r'-\d+',ref):raise ValueError('source id')
        x=selection[ref]; r=rows[int(ref.split('-')[1])]
        p=Path(r['path']).resolve(strict=True)
        if (x['status']!='keep' or x['image'] is not image or not p.is_relative_to(root)
            or x['sample']!=r['sample'] or p.stat().st_size!=r['size'] or fingerprint(p)!=r['sample']):
            raise ValueError('excluded or changed '+ref)
        used.add(ref)
        return x,p
    if not cut['shots']:raise ValueError('empty')
    for shot in cut['shots']:
        if type(shot['mute'])!=bool:raise ValueError('mute switch')
        slot=shot['slot'];offset=shot['offset'];n=shot['frames']
        if not all(type(i)==int for i in (slot,offset,n)) or not 1<=slot<=len(base):raise ValueError('slot')
        c=base[slot-1]
        if n<=0 or offset<0 or n+offset>c['frames']:raise ValueError('proxy range')
        ref=key+'-'+str(c['id']);x,p=allow(ref,False)
        t=round(c['start']+offset/30,6)
        if p!=Path(c['source']).resolve() or t<x['start'] or round(t+n/30,6)>x['end']:raise ValueError('trim '+ref)
        if not shot['mute'] and c.get('audio_origin'):
            origin=sound[slot-1]
            source=origin['start']+offset/30
            if (origin['id']!=c['id'] or source<x['start'] or round(source+n/30,6)>x['end']
                or Path(c['audio_origin']).resolve()!=Path(origin['path']).resolve()):
                raise ValueError('audio outside approved range')
        if x.get('mute') and not shot['mute']:raise ValueError('mute '+ref)
        if shot.get('photo'):
            photo=shot['photo'];sel,_=allow(photo['ref'],True)
            if sel.get('purpose') and sel['purpose']!=photo['purpose']:raise ValueError('purpose conflict')
            if sel.get('style') and sel['style']!=photo['style']:raise ValueError('style conflict')
            if (any(type(photo[k])!=int for k in ('at','frames')) or photo['style'] not in ('pip','full','push') or not photo['purpose'] or
                not 0<=photo['at']<photo['at']+photo['frames']<=n or c['caption']):raise ValueError('overlay')
        if not Path(c['path']).resolve().is_relative_to(SRC) or sha(c['path'])!=c['sha256']:raise ValueError('proxy hash')
    missing=[r for r,x in selection.items() if r.startswith(key+'-') and x.get('required') and r not in used]
    if missing:raise ValueError('required '+str(missing))
    return base,rows

def preslice(c,s,dest,rows):
    n=s['frames']; photo=s.get('photo')
    if not photo and n==c['frames'] and not s['offset']:
        if not s['mute']:return Path(c['path'])
        # Audio-only changes must not re-encode or trim the video packets.
        subprocess.run(['ffmpeg','-nostdin','-n','-v','error','-i',c['path'],
                        '-map','0:v:0','-map','0:a:0','-c:v','copy','-af','volume=0',
                        '-c:a','aac','-b:a','192k','-map_metadata','-1','-write_tmcd','0',str(dest)],
                       check=True,timeout=100)
        return dest
    cmd=['ffmpeg','-nostdin','-v','error','-filter_complex_threads','1','-threads','2','-ss',str(s['offset']/30),'-i',c['path']]
    if photo:
        imfile=Path(rows[int(photo['ref'].split('-')[1])]['path'])
        with Image.open(imfile) as orig:
            im=ImageOps.exif_transpose(orig).convert('RGBA')
            im.thumbnail((2560,2560))
            proxy=dest.with_suffix('.png')
            im.save(proxy,exif=b'')
        cmd+=['-i',str(proxy)]
        mode=photo['style']; count=photo['frames']; at=photo['at']
        w,h=(590,332) if mode=='pip' else (1920,1080)
        # Keep the complete frame for vertical photos. The base track stays audible.
        scale=f'scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=0x11191d'
        if mode=='push':
            scale+=f",scale=3840:2160,zoompan=z='1+0.055*on/{count}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d={count}:s=1920x1080:fps=30,setpts=PTS+{at}/30/TB"
        if mode=='pip':scale+=',drawbox=x=0:y=0:w=iw:h=ih:t=4:color=white'
        xy='1260:62' if mode=='pip' else '0:0'
        filters=f"[1:v]{scale}[still];[0:v][still]overlay={xy}:enable='between(n,{at+1},{at+count})',format=yuv420p[v]"
        cmd+=['-filter_complex',filters,'-map','[v]']
    else:cmd+=['-map','0:v:0']
    cmd+=['-map','0:a:0','-t',str(n/30),'-c:v','h264_nvenc','-preset','p4','-cq','18','-b:v','0','-pix_fmt','yuv420p']
    if s['mute'] or n<c['frames']:
        cmd+=['-af','volume=0' if s['mute'] else f'afade=in:d=0.06,afade=out:st={n/30-.12}:d=0.12','-c:a','aac','-b:a','192k']
    else:cmd+=['-c:a','copy']
    subprocess.run(cmd+['-map_metadata','-1','-write_tmcd','0',str(dest)],check=True,timeout=100)
    return dest

def build(cut,folder):
    start=time.monotonic();selection=read(OUT/'selection.json')
    base,rows=validate(cut,selection)
    folder.mkdir();write(folder/'edit.json',cut);write(folder/'selection.json',selection)
    clips=[]; at=0
    for i,s in enumerate(cut['shots']):
        c=base[s['slot']-1];p=preslice(c,s,folder/f'{i+1:02d}.mp4',rows)
        t=round(c['start']+s['offset']/30,6)
        clips.append(dict(c,path=str(p),sha256=sha(p),frames=s['frames'],start=t,end=round(t+s['frames']/30,6),
                          output_frame=at,base=c['output_frame']+s['offset'],photo=s.get('photo'),mute=s['mute'],bridge=s.get('bridge')))
        at+=s['frames']
    write(folder/'manifest.json',dict(clips=clips))
    payload=dict(shots=[dict(id=f'S{i}',duration=c['frames']/30) for i,c in enumerate(clips)],target_duration=at/30)
    with (folder/'pacing.json').open('w') as dst:
        subprocess.run([sys.executable,'-B',str(Path(__file__).with_name('om-pacing.py'))],input=json.dumps(payload),text=True,stdout=dst,check=True)
    subprocess.run(['node_modules/.bin/tsx',str(Path(__file__).with_name('export-candidate.ts')),str(folder/'manifest.json'),str(folder/'openfilm')],check=True)
    write(folder/'cost.json',dict(seconds=round(time.monotonic()-start,3),tokens=None,frames=at))
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('name');parser.add_argument('--edit',type=Path)
    args=parser.parse_args()
    if not re.fullmatch('[a-z0-9-]+',args.name):raise ValueError('new folder name')
    build(read(args.edit) if args.edit else plan(args.name),STUDIO/args.name)
