"""Local comparison using approved source windows. No Host writes."""
import argparse
from pathlib import Path
import subprocess
import hashlib
import sys
from style_cut import BASE, SRC, OUT, read, write, build, validate

def shots(topic, spec):
    base=read(SRC/BASE[topic]/'manifest.json')['clips']
    out=[]
    for slot,n in spec:
        offset=42 if topic=='travel' and slot==7 else 0
        frames=n or base[slot-1]['frames']-offset
        out.append(dict(slot=slot,offset=offset,frames=frames,mute=False))
    return dict(collection=topic,origin='可逆试剪，未确认',shots=out)

def preview(folder,name):
    # Both cuts use the same six base shots. The faster pass splits longer
    # shots into non-overlapping halves to contrast re-entry vs continuous holds.
    cut=shots('travel',[(2,120),(3,165),(5,135),(6,150),(7,90),(8,150)])
    if name=='pulse':
        arr=cut['shots']
        cut['shots']=[]
        for a,b in zip(arr[::2],arr[1::2]):
            for part in [0,1]:
                for s in (a,b):
                    left=s['frames']//2
                    cut['shots'].append(dict(s,offset=s['offset']+part*left,frames=s['frames']-left if part else left))
    elif name!='walk':raise ValueError(name)
    validate(cut,read(OUT/'selection.json'))
    path=folder/name
    build(cut,path)
    sys.path.insert(0,str(Path('../Draqiva').resolve(strict=True)))
    from tools.narralens_instrumental.render import deliver
    meta,data=deliver()
    if not data or meta['sha256']!=hashlib.sha256(data).hexdigest():raise ValueError('music unavailable')
    write(path/'sound.json',dict(receipt=meta,start=8,end=35,mode='picture comparison only'))
    subprocess.run(['ffmpeg','-nostdin','-n','-v','error','-i',str(path/'openfilm/export.mp4'),'-i','pipe:0',
        '-map','0:v','-map','1:a','-af','atrim=start=8:end=35,asetpts=PTS-STARTPTS,afade=in:d=0.3,afade=out:st=26:d=1',
        '-c:v','copy','-c:a','aac','-ar','48000','-b:a','192k','-movflags','+faststart',str(path/'compare.mp4')],input=data,check=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder',type=Path)
    parser.add_argument('name',choices=['walk','pulse'])
    args=parser.parse_args()
    preview(args.folder,args.name)
