"""Summarize final decoded local candidates without printing any private media."""
import json,subprocess,sys
from pathlib import Path
import numpy as np
from style_cut import read,write
from music_audio import pcm

def packets(f,track='v'):
    return subprocess.check_output(['ffmpeg','-v','error','-i',str(f),'-map','0:'+track+':0','-c','copy','-f','hash','-']).decode().strip()

def inspect(f):
    meta=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(f)]))
    v,a=meta['streams'][:2]
    n=0;black=[];freeze=longest=0;prev=None
    proc=subprocess.Popen(['ffmpeg','-nostdin','-xerror','-v','error','-threads','3','-filter_threads','1','-i',str(f),'-vf','scale=96:96','-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','-'],stdout=subprocess.PIPE)
    while True:
        buf=proc.stdout.read(96*96)
        if not buf:break
        g=np.frombuffer(buf,np.uint8).astype(float)
        if g.mean()<8 and g.std()<12:black.append(n)
        freeze=freeze+1 if prev is not None and abs(g-prev).mean()<.4 else 0
        prev=g;n+=1;longest=max(longest,freeze)
    assert proc.wait()==0 and n==int(v['nb_frames'])
    y=pcm(f,float(a['duration']))
    skew=float(v['start_time'])-float(a['start_time'])
    drift=skew+float(v['duration'])-float(a['duration'])
    assert max(abs(skew),abs(drift))<1/30
    return dict(n=n,peak=float(abs(y).max()),clips=int((abs(y)>=1).sum()),start_ms=round(skew*1000,3),end_ms=round(drift*1000,3),black=black,freeze=longest)

def check(d,song):
    from scipy.signal import correlate
    result={}
    for k in ('action','hold','full','swap','undo','osaka','alternate','restore','food'):
        f=d/k/'music.mp4' if k in ('action','hold','full','swap','undo') else d/(k+'.mp4')
        if not f.exists():continue
        q=inspect(f)
        if f.name=='music.mp4':
            e=read(f.parent/'edit.json')
            assert q['n']==sum(x['frames'] for x in e['shots'])
            y=pcm(f,q['n']/30).mean(axis=1)
            z=pcm(song,q['n']/30,e['start']).mean(axis=1)
            lag=[]
            for start in (1,len(y)//48000-3):
                a=start*48000
                lag.append(int(correlate(y[a-4800:a+52800],z[a:a+48000],mode='valid',method='fft').argmax())-4800)
            q['lag_samples']=lag
            q['peak_ms']=[round(x['error_ms']+q['start_ms']-lag[0]/48,2) for x in e['shots']]
            q['picture_copy']=packets(f)==packets(f.parent/'openfilm/export.mp4')
        elif k!='food':
            q['picture_copy']=packets(f)==packets(d.parent/'flow-r1/main/openfilm/export.mp4')
        result[k]=q
        write(d/'qc.json',result)
        print(k,q,flush=True)
    assert packets(d/'action/music.mp4','a')==packets(d/'hold/music.mp4','a')
    if 'restore' in result:
        assert packets(d/'restore.mp4','a')==packets(d/'osaka.mp4','a')!=packets(d/'alternate.mp4','a')
    result['same_trial_sound']=True
    write(d/'qc.json',result)
if __name__=='__main__':check(Path(sys.argv[1]),sys.argv[2])
