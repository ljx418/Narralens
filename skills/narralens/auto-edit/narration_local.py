"""Offline preset synthesis and mixing of validated local narration. No reference audio input."""
import hashlib
import json
import math
import os
import re
import stat
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

ROOT=Path(__file__).resolve().parents[3]/'var/runtime/kokoro'
FILES={'model_quantized.onnx':'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
       'zf_xiaobei.bin':'5dde6e1c9c4f12c8b327bc29c0cee361a23b52b952c04636858ba637ec66e640',
       'vocab.json':'5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f'}


def phonemes(phone,text):
    # Preserve the exact storyboard and captions, normalize only for this preset.
    import re
    text=text.replace('〇','零')
    text=re.sub(r'(?<![A-Za-z])AI(?![A-Za-z])','人工智能',text)
    return ' ʧæt ʤiː piː tiː '.join(
        phone(part)[0] for part in re.split(r'(?<![A-Za-z])ChatGPT(?![A-Za-z])',text,flags=re.I)
    ).strip()


def worker(lines):
    import numpy as np
    import onnxruntime as ort
    from scipy.signal import resample_poly
    for name,digest in FILES.items():
        if hashlib.sha256((ROOT/name).read_bytes()).hexdigest()!=digest:
            raise ValueError('narration')
    sys.path.insert(0,str(ROOT/'python'))
    from misaki.zh import ZHG2P
    phone=ZHG2P()
    vocab=json.loads((ROOT/'vocab.json').read_text())['vocab']
    styles=np.fromfile(ROOT/'zf_xiaobei.bin',np.float32).reshape(-1,256)
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=2
    session=ort.InferenceSession(str(ROOT/'model_quantized.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
    batches=[[vocab[c] for c in phonemes(phone,text)] for text in lines]
    for ids in batches:
        if not 1<=len(ids)<=min(508,len(styles)-1):raise ValueError('text')
        y=session.run(None,dict(input_ids=np.array([[0,*ids,0]],np.int64),
            style=styles[[len(ids)]],speed=np.array([1.04],np.float32)))[0].flatten()
        y=resample_poly(y,2,1)
        if not np.isfinite(y).all() or not 4800<=len(y)<=1400000 or abs(y).max()<.01:raise ValueError('speech')
        y*=min(.83/abs(y).max(),.105/np.sqrt(np.mean(y*y)))
        raw=(y*32767).astype('<i2').tobytes()
        sys.stdout.buffer.write(len(raw).to_bytes(4,'little')+raw)


# Only accept text-to-audio bindings witnessed by this process. Never trust a
# project-supplied index to assert what a recording says.
from collections import OrderedDict
from threading import Lock
_RECENT=OrderedDict()
_MUTEX=Lock()

def _key(p,line):
    return (p.resolve(),tuple(FILES.values()),hashlib.sha256(line.encode()).digest())

LEDGER=ROOT.parent/'narration'/'bindings.json'
_LEDGER_FORMAT='narralens.preset@2'
_LEDGER_MAX=512
_LEDGER_MAX_BYTES=262144


def _entry(p,text):
    """One binding key, scoped to the work it was synthesized for."""
    return hashlib.sha256(('%s\0%s'%(Path(p).resolve(),text)).encode()).hexdigest()


def _recent(p,text):
    with _MUTEX:
        cached=_RECENT.get(_key(p,text))
    return cached[0] if cached else None


def _ledger_path(p):
    """Where this tool keeps its own bindings, or None when it may not.

    The ledger never lives inside a project, so a project cannot assert what a
    recording says. Anything else is refused before it is read or written.
    """
    path=LEDGER
    try:
        if (path.is_symlink() or path.parent.is_symlink()
                or path.resolve().is_relative_to(Path(p).resolve())):
            return None
    except OSError:
        return None
    return path


def _own_file(path):
    """True for this user's own regular file, or for nothing there yet.

    Mode bits are not consulted: the runtime directory can sit on a mount that
    reports every file as world writable, and the ledger is trusted for living
    outside every project, not for its permission bits.
    """
    try:
        info=path.lstat()
    except FileNotFoundError:
        return True
    except OSError:
        return False
    if not stat.S_ISREG(info.st_mode) or info.st_nlink!=1:
        return False
    return info.st_uid==getattr(os,'getuid',lambda:info.st_uid)()


def _ledger(p):
    """Text digest to PCM digest, for bindings this tool wrote itself."""
    path=_ledger_path(p)
    if path is None or not _own_file(path):
        return {}
    try:
        # Refuse an oversized ledger before a single byte of it is read.
        if path.stat().st_size>_LEDGER_MAX_BYTES:
            return {}
        with path.open('rb') as stream:
            raw=stream.read(_LEDGER_MAX_BYTES+1)
    except OSError:
        return {}
    if len(raw)>_LEDGER_MAX_BYTES:
        return {}
    try:
        data=json.loads(raw)
    except (ValueError,RecursionError):
        return {}
    if (not isinstance(data,dict) or data.get('format')!=_LEDGER_FORMAT
            or data.get('model')!=list(FILES.values())
            or not isinstance(data.get('bindings'),dict)):
        return {}
    return {k:v for k,v in data['bindings'].items()
            if isinstance(k,str) and isinstance(v,str)
            and re.fullmatch('[a-f0-9]{64}',k) and re.fullmatch('[a-f0-9]{64}',v)}


def _remember(p,shots):
    """Record what this process synthesized, so a restart can reuse it."""
    path=_ledger_path(p)
    if not shots or path is None or not _own_file(path):
        return
    with _MUTEX:
        data=_ledger(p)
        for shot in shots:
            data[_entry(p,shot['label'])]=shot['speech']
        while len(data)>_LEDGER_MAX:
            data.pop(next(iter(data)))
        payload=json.dumps(dict(format=_LEDGER_FORMAT,model=list(FILES.values()),
                                bindings=data),ensure_ascii=False,sort_keys=True).encode()
        try:
            path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
            # An exclusive scratch file of our own: never a predictable name and
            # never an existing link.
            fd,name=tempfile.mkstemp(dir=str(path.parent),prefix=path.name+'.',suffix='.tmp')
        except OSError:
            return
        try:
            with os.fdopen(fd,'wb') as f:
                f.write(payload)
                f.flush()
                os.fsync(f.fileno())
            os.replace(name,path)
        except OSError:
            # Only the file this call created is removed.
            try:
                os.unlink(name)
            except OSError:
                pass


def prepare(p,plan):
    if not 1<=len(plan)<=6:raise ValueError('draft lines')
    _prepare_batch(p,plan)


def _prepare_batch(p,plan):
    todo=[]
    ledger=_ledger(p)
    for shot in plan:
        text=shot['label']
        if not 0<len(text)<=48:raise ValueError('draft lines')
        # This process first, then the ledger this tool wrote. Never the row.
        digest=_recent(p,text) or ledger.get(_entry(p,text))
        if digest:
            path=p/('speech-'+digest+'.pcm')
            try:
                size=path.stat().st_size
                bound=(not path.is_symlink() and path.is_file()
                       and 9600<=size<=2800000 and size%2==0
                       and hashlib.sha256(path.read_bytes()).hexdigest()==digest)
            except OSError:
                bound=False
            if bound:
                need=math.ceil(size/3200)+9
                shot.update(speech=digest,spoken=text,voiceFrames=need,foley=False,
                            end=max(shot['end'],shot['start']+need/30))
                with _MUTEX:
                    _RECENT[_key(p,text)]=(digest,need)
                continue
        todo.append(shot)
    if todo:
        _generate(p,todo)
        with _MUTEX:
            for shot in todo:
                _RECENT[_key(p,shot['label'])]=(shot['speech'],shot['voiceFrames'])
        _remember(p,todo)
    with _MUTEX:
        while len(_RECENT)>512:_RECENT.popitem(last=False)


_LONG_BATCH=24


def prepare_long(p,plan):
    """Bound the inference process lifetime without changing the short request API."""
    if not isinstance(plan,list) or not plan:raise ValueError('draft lines')
    for shot in plan:
        if (not isinstance(shot,dict) or not isinstance(shot.get('label'),str)
                or not 0<len(shot['label'])<=48
                or 'start' not in shot or 'end' not in shot):
            raise ValueError('draft lines')
    for at in range(0,len(plan),_LONG_BATCH):
        batch=plan[at:at+_LONG_BATCH]
        try:
            _prepare_batch(p,batch)
        except (ValueError,OSError) as exc:
            raise ValueError(f'narration {at+1}-{at+len(batch)}') from exc


def _generate(p,plan):
    lines=[shot['label'] for shot in plan]
    if not 1<=len(lines)<=_LONG_BATCH or not all(0<len(t)<=48 for t in lines):raise ValueError('draft lines')
    try:
        data=subprocess.check_output([sys.executable,'-B',__file__],input=json.dumps(lines).encode(),
                                     stderr=subprocess.DEVNULL,timeout=max(150,len(lines)*12))
        for shot in plan:
            size=int.from_bytes(data[:4],'little')
            if not 9600<=size<=2800000 or size%2 or len(data)<size+4:raise ValueError('narration')
            raw,data=data[4:size+4],data[size+4:]
            digest=hashlib.sha256(raw).hexdigest()
            path=p/('speech-'+digest+'.pcm')
            if not path.exists():
                with path.open('xb') as f:f.write(raw)
            if path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest()!=digest:raise ValueError('narration')
            need=math.ceil(size/3200)+9
            shot.update(speech=digest,spoken=shot['label'],voiceFrames=need,foley=False,
                        end=max(shot['end'],shot['start']+need/30))
        if data:raise ValueError('narration')
    except (OSError,subprocess.SubprocessError) as e:
        raise ValueError('narration') from e


def _groups(plan):
    """Join only adjacent slices of one authorized take inside a chapter."""
    start=0
    for i in range(1,len(plan)):
        left,right=plan[i-1:i+1]
        a,b=(row.get('narrationImport') or {} for row in (left,right))
        x,y=a.get('source',{}),b.get('source',{})
        if (x and y and a['authorization']==b['authorization']
                and left.get('chapter')==right.get('chapter')
                and x['sha256']==y['sha256'] and x['file']==y['file']
                and round(x['end']*48000)==round(y['start']*48000)):
            continue
        yield start,i
        start=i
    if plan:yield start,len(plan)


def _lengths(rows):
    # Quantize cumulative time once. Pad only the outer edges of a take.
    elapsed=3*3200
    prev=0
    for i,row in enumerate(rows):
        elapsed+=row['narrationImport']['bytes']
        boundary=(math.ceil(elapsed/3200)+6 if i==len(rows)-1 else round(elapsed/3200))
        yield boundary-prev
        prev=boundary


def align_takes(plan):
    for a,b in _groups(plan):
        if b-a<2:continue
        rows=plan[a:b]
        for row,n in zip(rows,_lengths(rows)):
            row.pop('voiceBaseEnd',None)
            row.update(continuousVoice=True,voiceFrames=n,end=row['start']+n/30)
    return plan


def verify_slice(p,row,decoded=None):
    """The cached take includes the standalone padding budget, not the group cut."""
    import narration_import
    if row.get('continuousVoice'):
        n=row['narrationImport']['frames']
        row=dict(row,voiceFrames=n,end=row['start']+n/30)
        row.pop('continuousVoice')
    return narration_import.verify(p,row,_decoded=decoded)


def validate_timing(plan):
    for a,b in _groups(plan):
        rows=plan[a:b]
        if not any('continuousVoice' in row for row in rows):continue
        if len(rows)<2:raise ValueError('incomplete take')
        for row,n in zip(rows,_lengths(rows)):
            if (row.get('continuousVoice') is not True or row['voiceFrames']!=n or
                    round((row['end']-row['start'])*30)!=n):
                raise ValueError('changed take')


def write(p,path,plan,lengths):
    import numpy as np
    if len(plan)!=len(lengths):raise ValueError('narration')
    validate_timing(plan)
    with wave.open(str(path),'wb') as out:
        out.setparams((2,2,48000,0,'NONE','not compressed'))
        for a,b in _groups(plan):
            rows=plan[a:b]
            if 'narrationImport' in rows[0]:
                decoded={}
                parts=[verify_slice(p,row,decoded) for row in rows]
                if rows[0].get('continuousVoice'):
                    if lengths[a:b]!=[r['voiceFrames'] for r in rows]:raise ValueError('changed take')
                    _write_take(out,rows,parts,lengths[a:b])
                    continue
                counts=lengths[a:b]
            else:
                parts=[_preset_bytes(p,rows[0],lengths[a])]
                counts=[lengths[a]]
            for j,(raw,n) in enumerate(zip(parts,counts,strict=True)):
                if not isinstance(raw,bytes) or not raw or len(raw)%2 or len(raw)>3200*(n-9):
                    raise ValueError('narration')
                pcm=np.zeros(n*1600,dtype='<i2')
                pcm[4800:4800+len(raw)//2]=np.frombuffer(raw,dtype='<i2')
                stereo=pcm.repeat(2)
                group=rows if len(counts)==1 else [rows[j]]
                if any(row.get('paperAccent') for row in group):
                    import paper_foley
                    start=0
                    for row in group:
                        if row.get('paperAccent'):
                            if 'narrationImport' not in row:raise ValueError('narration')
                            end=start+round((row['end']-row['start'])*30)*3200
                            paper_foley.accent(stereo[start:end].reshape(-1,2))
                        start+=row['voiceFrames']*3200
                out.writeframes(stereo.tobytes())


def _write_take(out,rows,parts,counts):
    """Stream one continuous take row by row.

    Byte-identical to padding the joined take into one buffer, without holding
    the joined bytes, the whole-take PCM or its stereo copy at once.
    """
    import numpy as np
    if (len(rows)!=len(parts) or len(rows)!=len(counts)
            or any(not isinstance(raw,bytes) or not raw or len(raw)%2 for raw in parts)
            or sum(len(raw) for raw in parts)>3200*(sum(counts)-9)):
        raise ValueError('narration')
    # Where each slice lands in the take, which starts three frames in. A slice
    # may cross a row boundary, so every row window is filled from each slice
    # that reaches it, not only from its own.
    starts=[]
    at=4800
    for raw in parts:
        starts.append(at)
        at+=len(raw)//2
    first=0
    offset=0          # samples already written for this take
    for row,n in zip(rows,counts,strict=True):
        pcm=np.zeros(n*1600,dtype='<i2')
        lo,hi=offset,offset+n*1600
        while first<len(parts) and starts[first]+len(parts[first])//2<=lo:
            first+=1
        j=first
        while j<len(parts) and starts[j]<hi:
            raw=parts[j]
            a,b=max(starts[j],lo),min(starts[j]+len(raw)//2,hi)
            if b>a:
                pcm[a-lo:b-lo]=np.frombuffer(raw[(a-starts[j])*2:(b-starts[j])*2],dtype='<i2')
            j+=1
        stereo=pcm.repeat(2)
        if row.get('paperAccent'):
            if 'narrationImport' not in row:raise ValueError('narration')
            import paper_foley
            paper_foley.accent(stereo[0:round((row['end']-row['start'])*30)*3200].reshape(-1,2))
        out.writeframes(stereo.tobytes())
        offset=hi


def _preset_bytes(p,shot,n):
    import re
    digest=shot.get('speech','')
    if not re.fullmatch('[a-f0-9]{64}',digest) or shot.get('spoken')!=shot['label']:raise ValueError('narration')
    file=p/('speech-'+digest+'.pcm')
    if file.is_symlink() or not file.is_file():raise ValueError('narration')
    raw=file.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=digest or len(raw)>3200*(n-9):raise ValueError('narration')
    return raw


if __name__=='__main__':
    worker(json.load(sys.stdin))
