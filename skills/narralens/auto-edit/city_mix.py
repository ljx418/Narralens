"""Optional local comparison only. Consume the verified Draqiva bytes, not a mutable path."""
import hashlib, json, subprocess, sys, time
from pathlib import Path
from v5_cut import REVIEW

def mix(flow=None):
    from tools.narralens_instrumental.render import deliver
    start=time.monotonic()
    receipt,data=deliver()
    if not data or hashlib.sha256(data).hexdigest()!=receipt['sha256']:
        raise ValueError('retain original audio')
    base=REVIEW/'travel-v5/openfilm/export.mp4'
    target=REVIEW/'city-v2.mp4'
    # Protect the five-second opening. Restore location audio as the cue resolves.
    graph=("[0:a]aresample=48000,volume='1-0.60*clip((t-5)/1.5,0,1)+0.60*clip((t-55)/5,0,1)':eval=frame[real];"
           "[1:a]aresample=48000,afade=in:st=5:d=0.45,volume=1.12[bed];"
           "[real][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.91:level=false:latency=true[out]")
    if flow:
        base=flow/'main/openfilm/export.mp4'
        target=flow/'main/stroll.mp4'
        graph=("[0:a]aresample=48000,volume='1-0.19*clip((t-5)/2,0,1)+0.19*clip((t-27)/4,0,1)':eval=frame[real];"
               "[1:a]aresample=48000,atrim=end=31,afade=in:st=5:d=2,afade=out:st=27:d=4,volume=0.54[bed];"
               "[real][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.91:level=false:latency=true[out]")
    subprocess.run(['ffmpeg','-n','-v','error','-i',str(base),'-i','pipe:0','-filter_complex',graph,
                    '-map','0:v:0','-map','[out]','-c:v','copy','-c:a','aac','-b:a','192k',
                    '-movflags','+faststart',str(target)],input=data,check=True)
    target.with_suffix('.json').write_text(json.dumps(dict(receipt=receipt,filter=graph,seconds=time.monotonic()-start)))
if __name__=='__main__':
    sys.path.insert(0,str(Path('../Draqiva').resolve(strict=True)))
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--flow',type=Path)
    mix(parser.parse_args().flow)
