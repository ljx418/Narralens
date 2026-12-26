"""Materialize explicitly granted recording ranges for the existing folder candidate."""
import hashlib
import tempfile
import subprocess as sp
from pathlib import Path

import folder_cut as fc
from reaction import recording



def extract(n, use, first, end, dest):
    fc.require(not n.get('removed') and not n.get('revoked') and use in n['uses']
               and use in ('录音','录屏画面','录屏声音'),'recording not granted')
    fc.require(type(first)==type(end)==int and 0<=first<end,'recording range')
    fmt,data=recording(n['voice'] if use=='录音' else n['screen'])
    with tempfile.TemporaryDirectory() as tmp:
        src=Path(tmp)/'source'
        src.write_bytes(data)
        args=['ffmpeg','-v','error','-nostdin','-n','-protocol_whitelist','file','-f',fmt,'-i',src,
              '-ss',str(first/1000),'-t',str((end-first)/1000),'-map_metadata','-1']
        if use=='录屏画面':
            args+=['-map','0:V:0','-an','-c:v','libx264','-threads','2','-pix_fmt','yuv420p']
        else:
            args+=['-map','0:a:0','-vn','-ar','48000','-ac','2']
        sp.run(args+[dest],check=True,timeout=300)
        duration=float(sp.check_output(['ffprobe','-v','error','-show_entries','format=duration',
                                        '-of','csv=p=0',dest]))
        fc.require(abs(duration-(end-first)/1000)<0.05,'incomplete recording')
    return hashlib.sha256(data).hexdigest()


def adopt(w,series,doc,raw,out,receipt):
    digest=hashlib.sha256(raw).hexdigest()
    g,_=fc.grant(w)
    fc.require(receipt['format']=='narralens.use@1' and receipt['package']==digest
               and receipt['purpose'].strip() and receipt['evidence'].strip()
               and receipt['scope']=='local-preview' and receipt['items'],'invalid approval')
    out.mkdir(mode=0o700)
    root=out/'media'
    root.mkdir()
    dest=out/'candidate'
    dest.mkdir()
    origins=[]
    for i,r in enumerate(receipt['items']):
        idx=r['note']
        fc.require(type(idx)==int and 1<=idx<=len(doc['notes']),'unknown recording')
        video=r['use']=='录屏画面'
        fc.require(video or g['audio'],'audio not granted')
        item=root/(f'clip{i:03}'+('.mp4' if video else '.wav'))
        source=extract(doc['notes'][idx-1],r['use'],r['start'],r['end'],item)
        origins.append(dict(note=idx,use=r['use'],start=r['start'],end=r['end'],
                            recording_sha256=source,file=item.name,sha256=fc.sha(item)))
    fc.write(out/'receipt.json',dict(receipt,origins=origins))
    fc.write(dest/'grant.json',dict(account=g['account'],root=str(root),scope='local-preview',
              evidence=fc.sha(out/'receipt.json'),audio=g['audio'],fixture=g.get('fixture',False),
              reaction_parent=dict(series=series,session=doc['session'],digest=digest)))
    return dict(folder=str(dest),sources=len(origins))
