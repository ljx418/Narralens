"""Original non-musical desk effects for explicitly selected paper storyboards."""
import wave

import numpy as np
from scipy.signal import butter, sosfilt

RATE=48000


def write(path, durations):
    if not durations or any(type(n)!=int or not 30<=n<=900 for n in durations):
        raise ValueError('range')
    with wave.open(path if hasattr(path,'write') else str(path),'wb') as out:
        out.setparams((2,2,RATE,0,'NONE','not compressed'))
        for i,frames in enumerate(durations):
            rng=np.random.default_rng(420+i)
            n=frames*1600
            t=np.arange(n)/RATE
            def noise(lo,hi):
                return sosfilt(butter(2,[lo,hi],fs=RATE,btype='bandpass',output='sos'),rng.standard_normal(n))
            room=noise(55,380)*.013
            # Paper drag, creases and a short desk impact. Last page settles quietly.
            final=i==len(durations)-1
            length=.69 if final else .34
            sweep=np.sin(np.pi*np.clip((t-.09)/length,0,1))**2
            texture=noise(900,6500)*(.55+.45*np.abs(noise(20,135)))
            sheet=sweep*texture*(.064 if final else .11)
            for j in range(1 if final else min(i+1,3)):
                time=t-(.12+length+j*.145)
                sheet+=noise(105,840)*np.where(time>=0,np.exp(-np.maximum(time,0)*45),0)*.48
            fade=np.minimum(1,np.minimum(t,t[::-1])*40)
            pan=.2*np.sin(i*2.2)
            stereo=np.column_stack([room+sheet*(1-pan),room+sheet*(1+pan)])
            out.writeframes((np.clip(stereo*fade[:,None],-.88,.88)*32767).astype('<i2').tobytes())


def accent(stereo):
    """Place a short paper gesture under a single approved 48 kHz take."""
    import io
    buf=io.BytesIO()
    write(buf,[30])
    buf.seek(0)
    n=min(len(stereo),RATE)
    with wave.open(buf,'rb') as src:
        fx=np.frombuffer(src.readframes(n),dtype='<i2').reshape(-1,2)
    voice=stereo[:n].astype(float)
    # 20 ms RMS, interpolated across blocks. Keep dialogue and the take clock intact.
    block=RATE//50
    power=np.mean(voice**2,axis=1)
    energy=np.sqrt(np.mean(np.pad(power,(0,-n%block)).reshape(-1,block),axis=1))
    env=np.interp(np.arange(n),np.arange(len(energy))*block+block/2,energy)
    fade=np.clip((n-1-np.arange(n))/(RATE*.04),0,1)
    gain=.48*fade/(1+env/1250)
    headroom=32767-np.abs(voice)
    change=np.sign(fx)*np.minimum(np.maximum(headroom,0),np.abs(fx.astype(float))*gain[:,None])
    stereo[:n]=np.rint(voice+change).astype('<i2')
