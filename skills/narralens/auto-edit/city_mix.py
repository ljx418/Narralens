"""Optional local comparison only. Consume the verified Draqiva bytes, not a mutable path."""
import hashlib, json, subprocess, sys, time
from pathlib import Path
from v5_cut import REVIEW

def mix():
    from tools.narralens_instrumental.render import deliver
    start=time.monotonic()
    receipt,data=deliver()
    if not data or hashlib.sha256(data).hexdigest()!=receipt['sha256']:
        raise ValueError('retain original audio')
    base=REVIEW/'travel-v5/openfilm/export.mp4'
    target=REVIEW/'city.mp4'
    graph=('[0:a]asplit[real][key];[1:a]aresample=48000,volume=0.32[bed];'
           '[bed][key]sidechaincompress=threshold=0.04:ratio=6:attack=15:release=450[duck];'
           '[real][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.91:level=false:latency=true[out]')
    subprocess.run(['ffmpeg','-n','-v','error','-i',str(base),'-i','pipe:0','-filter_complex',graph,
                    '-map','0:v:0','-map','[out]','-c:v','copy','-c:a','aac','-b:a','192k',
                    '-movflags','+faststart',str(target)],input=data,check=True)
    (REVIEW/'city.json').write_text(json.dumps(dict(receipt=receipt,filter=graph,seconds=time.monotonic()-start)))
if __name__=='__main__':
    sys.path.insert(0,str(Path('../Draqiva').resolve(strict=True)))
    mix()
