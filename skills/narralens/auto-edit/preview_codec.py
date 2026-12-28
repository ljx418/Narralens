"""Hardware-first preview proxy. One call, one atomic mp4, the source is never written.

make(src, dest, start, seconds, sound, progress, cancel) picks the cheapest plan that
keeps the requested range, its aspect ratio and its audio: stream copy when the whole
compatible source is asked for, NVDEC + scale_cuda + NVENC when this host really exposes
them, software x264 otherwise, and a real tone-mapping chain for HDR. Rotated sources go
through FFmpeg auto-rotation on the software plan. HDR without tone mapping is refused.
"""
import json
import os
import secrets
import subprocess as sp
import tempfile
from pathlib import Path

BOX_W, BOX_H = 960, 540
BOX = f'{BOX_W}:{BOX_H}'
NVENC = 'h264_nvenc'
NVENC_PRESET = 'p2'
SLACK = 0.25
SHORT_RATIO = 0.2
_READY = None
_TONEMAP = None


def _probe(path):
    raw = sp.check_output(['ffprobe','-v','error','-print_format','json','-show_format',
                           '-show_streams',str(path)],timeout=30,stderr=sp.DEVNULL)
    return json.loads(raw)


def _video(info):
    for stream in info.get('streams') or []:
        if stream.get('codec_type')=='video' and not (stream.get('disposition') or {}).get('attached_pic'):
            return stream
    return None


def _audio(info):
    for stream in info.get('streams') or []:
        if stream.get('codec_type')=='audio':
            return stream
    return None


def _rotation(stream):
    for side in stream.get('side_data_list') or []:
        if 'rotation' in side:
            try:
                return int(side['rotation'])
            except (TypeError,ValueError):
                return 0
    try:
        return int((stream.get('tags') or {}).get('rotate',0))
    except (TypeError,ValueError):
        return 0


def _hdr(stream):
    return stream.get('color_transfer') in ('smpte2084','arib-std-b67') \
        or stream.get('color_primaries')=='bt2020'


def _filter_names():
    out=sp.check_output(['ffmpeg','-hide_banner','-filters'],stderr=sp.DEVNULL,timeout=20)
    return {parts[1] for parts in (line.split() for line in out.decode('utf-8','replace').splitlines())
            if len(parts)>=2}


def _detect_hardware():
    """True only when this build and this host expose NVDEC, scale_cuda and NVENC."""
    if not Path('/dev/dxg').exists():
        return False
    try:
        encoders=sp.check_output(['ffmpeg','-hide_banner','-encoders'],stderr=sp.DEVNULL,timeout=20).decode('utf-8','replace')
        accel=sp.check_output(['ffmpeg','-hide_banner','-hwaccels'],stderr=sp.DEVNULL,timeout=20).decode('utf-8','replace')
        filters=_filter_names()
    except (OSError,sp.SubprocessError):
        return False
    return NVENC in encoders and 'scale_cuda' in filters and 'cuda' in accel


def _hardware_ready():
    global _READY
    if _READY is None:
        _READY=_detect_hardware()
    return _READY


def _tonemap_ready():
    """A real HDR preview needs both zscale and tonemap; anything less is refused."""
    global _TONEMAP
    if _TONEMAP is None:
        try:
            names=_filter_names()
        except (OSError,sp.SubprocessError):
            _TONEMAP=False
        else:
            _TONEMAP={'zscale','tonemap'}<=names
    return _TONEMAP


def _fit():
    return f'scale={BOX}:force_original_aspect_ratio=decrease:force_divisible_by=2'


def _pad():
    return f'pad={BOX}:(ow-iw)/2:(oh-ih)/2,setsar=1'


def _hdr_filter(video):
    tin=video.get('color_transfer')
    if tin not in ('smpte2084','arib-std-b67'):
        tin='smpte2084'
    return (f'zscale=tin={tin}:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,'
            'tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p')


def _plans(info,whole,sound):
    """Ordered candidates, never recursive."""
    video=_video(info)
    audio=_audio(info)
    rotated=bool(_rotation(video))
    if _hdr(video):
        yield 'hdr'
        return
    copyable=(video.get('codec_name')=='h264' and video.get('pix_fmt')=='yuv420p' and not rotated
              and (not sound or (audio is not None and audio.get('codec_name') in ('aac','mp3'))))
    if whole and copyable:
        yield 'remux'
    if not rotated and _hardware_ready():
        yield 'nvenc'
    yield 'software'


def _command(plan,src,out,start,seconds,sound,video=None):
    video=video or {}
    base=['ffmpeg','-v','error','-nostdin','-n','-threads','2','-filter_threads','2',
          '-progress','pipe:1','-nostats']
    seek=['-ss',f'{start:.6f}','-i',str(src),'-t',f'{seconds:.6f}','-map','0:V:0']
    tail=['-map_metadata','-1','-movflags','+faststart',str(out)]
    if plan=='remux':
        return base+seek+(['-map','0:a:0'] if sound else [])+['-c','copy']+tail
    audio=['-map','0:a:0','-c:a','aac'] if sound else ['-an']
    if plan=='nvenc':
        head=base+['-hwaccel','cuda','-hwaccel_output_format','cuda']+seek+audio
        # Verified on 4K HEVC 10-bit: scale_cuda lands the frames on the GPU as nv12, and
        # -pix_fmt must stay out or an auto_scale tries to take CUDA frames and fails.
        return head+['-vf',f'scale_cuda={BOX}:force_original_aspect_ratio=decrease:'
                     'force_divisible_by=2:format=nv12',
                     '-c:v',NVENC,'-preset',NVENC_PRESET]+tail
    chain=_hdr_filter(video) if plan=='hdr' else ''
    vf=_fit()+(','+chain if chain else '')+','+_pad()
    return (base+seek+audio+
            ['-vf',vf,'-pix_fmt','yuv420p','-c:v','libx264','-preset','ultrafast']+tail)


def _run(cmd,seconds,progress,cancel):
    if cancel is not None and cancel():
        raise InterruptedError('cancelled')
    with tempfile.TemporaryFile() as err:
        proc=sp.Popen(cmd,stdout=sp.PIPE,stderr=err,text=True)
        try:
            for line in proc.stdout:
                if cancel is not None and cancel():
                    proc.kill()
                    proc.wait()
                    raise InterruptedError('cancelled')
                key,_,value=line.partition('=')
                if key!='out_time_us' or progress is None or seconds<=0:
                    continue
                try:
                    clock=int(value)
                except ValueError:
                    continue
                if clock>=0:
                    progress(min(100,int(clock/(seconds*1e6)*100)))
        finally:
            if proc.stdout is not None and not proc.stdout.closed:
                proc.stdout.close()
            code=proc.wait()
        if code:
            err.seek(0)
            raise ValueError('preview encode failed: '+err.read().decode('utf-8','replace').strip()[-400:])


def _verify(out,seconds,sound,had_audio):
    """ffprobe the candidate: in range, not significantly short, audio exactly as authorised."""
    info=_probe(out)
    if _video(info) is None:
        raise ValueError('preview has no video')
    duration=float((info.get('format') or {}).get('duration') or 0)
    if duration<=0 or duration>seconds+max(SLACK,seconds*0.05):
        raise ValueError('preview exceeds the requested range')
    if duration<seconds-max(SLACK,seconds*SHORT_RATIO):
        raise ValueError('preview is significantly shorter than requested')
    if sound and had_audio and _audio(info) is None:
        raise ValueError('preview lost its audio')
    if not sound and _audio(info) is not None:
        raise ValueError('preview carries unauthorized audio')


def make(src,dest,start,seconds,sound,progress=None,cancel=None):
    """Write one preview mp4 atomically and return the plan name that produced it."""
    src=Path(src);dest=Path(dest)
    if not src.is_file():
        raise ValueError('source is not a file')
    if dest.suffix.lower()!='.mp4':
        raise ValueError('dest must be an mp4 path')
    if src.resolve()==dest.resolve():
        raise ValueError('dest must differ from the source')
    if isinstance(start,bool) or not isinstance(start,(int,float)) or start<0:
        raise ValueError('start must be a non-negative number')
    if isinstance(seconds,bool) or not isinstance(seconds,(int,float)) or seconds<=0:
        raise ValueError('seconds must be a positive number')
    info=_probe(src)
    video=_video(info)
    if video is None:
        raise ValueError('source has no video')
    if _hdr(video) and not _tonemap_ready():
        raise ValueError('HDR source needs tone mapping')
    duration=float((info.get('format') or {}).get('duration') or 0)
    if duration<=0:
        raise ValueError('source duration is unknown')
    start=float(start)
    if start>=duration:
        raise ValueError('start is outside the source')
    seconds=float(min(seconds,duration-start))
    whole=start<=0 and seconds>=duration-1e-3
    had_audio=_audio(info) is not None
    sound=bool(sound) and had_audio
    dest.parent.mkdir(parents=True,exist_ok=True)
    temp=dest.parent/f'.{dest.stem}.{secrets.token_hex(4)}.mp4'
    failures=[]
    try:
        for plan in _plans(info,whole,sound):
            if cancel is not None and cancel():
                raise InterruptedError('cancelled')
            try:
                _run(_command(plan,src,temp,start,seconds,sound,video),seconds,progress,cancel)
                _verify(temp,seconds,sound,had_audio)
            except InterruptedError:
                raise
            except (ValueError,OSError,sp.SubprocessError) as exc:
                failures.append(f'{plan}: {exc}')
                temp.unlink(missing_ok=True)
                continue
            os.replace(temp,dest)
            if progress is not None:
                progress(100)
            return plan
        raise ValueError('no preview plan succeeded: '+'; '.join(failures))
    finally:
        temp.unlink(missing_ok=True)
