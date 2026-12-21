"""Mix only an authorized local file; copy picture packets, never rewrite the base."""
from pathlib import Path
import sys,subprocess
import numpy as np
from style_cut import read,write,sha
from lead_mix import mix

def pcm(path,seconds,start=0,filters='anull'):
    raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(start),'-i',str(path),'-map','0:a:0','-t',str(seconds),'-af',filters,'-ac','2','-ar','48000','-f','f32le','-'])
    return np.frombuffer(raw,'<f4').reshape(-1,2)[:round(seconds*48000)].copy()

def export(movie,output,samples,report):
    subprocess.run(['ffmpeg','-v','error','-n','-i',str(movie),'-f','f32le','-ac','2','-ar','48000','-i','-','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',str(output)],input=samples.astype('<f4').tobytes(),check=True)
    write(output.with_suffix('.json'),report)

def song(folder,path,digest):
    if not np.isfinite(float(read(folder/'edit.json')['start'])):raise ValueError('invalid start')
    if sha(path)!=digest:raise ValueError('song changed')
    edit=read(folder/'edit.json')
    seconds=sum(s['frames'] for s in edit['shots'])/30
    sys.path.insert(0,str(Path('vendor/OpenMontage').resolve()))
    from tools.audio.audio_mixer import AudioMixer
    filters=','.join(AudioMixer()._track_filters({'fade_in_seconds':.14}))
    samples=pcm(path,seconds,edit['start'],filters+f',afade=out:st={seconds-1.35}:d=1.35')
    samples*=min(.84/max(np.max(abs(samples)),1e-6),.13/max(np.std(samples),1e-6),1.)
    if abs(len(samples)-round(seconds*48000))>48:raise ValueError('song duration')
    export(folder/'openfilm/export.mp4',folder/'music.mp4',samples,dict(lead='music',start=edit['start'],duration=seconds,sha=digest,filter=filters,ambient='muted: no transcript or verified event'))

def city(root,output,gap):
    sys.path.insert(0,str(Path('../Draqiva').resolve()))
    from tools.narralens_instrumental.render import deliver
    meta,data=deliver()
    movie=root/'main/openfilm/export.mp4'
    seconds=sum(s['frames'] for s in read(root/'main/edit.json')['shots'])/30
    real=pcm(movie,seconds)
    bed=np.zeros_like(real)
    sound=subprocess.check_output(['ffmpeg','-v','error','-i','-','-af','atrim=end=31,afade=in:st=5:d=1.5,afade=out:st=24:d=7','-ar','48000','-ac','2','-f','f32le','-'],input=data)
    bed[:len(sound)//8]=np.frombuffer(sound,'<f4').reshape(-1,2)
    ref=slice(8*48000,23*48000)
    boost=float(np.clip(np.std(real[ref])*.9/max(np.std(bed[ref]),1e-6),.5,2))
    bed*=boost
    segs=[dict(start=a,end=b,lead=l,gap=g) for a,b,l,g in [(0,6,'real',8),(6,24,'music',gap),(24,seconds,'real',10)]]
    out,report=mix(real,bed,segs)
    report.update(receipt=meta,boost=boost,plan=segs)
    export(movie,output,out,report)

if __name__=='__main__':
    if sys.argv[1]=='city':city(Path(sys.argv[2]),Path(sys.argv[3]),float(sys.argv[4]))
    else:song(Path(sys.argv[1]),Path(sys.argv[2]),sys.argv[3])
