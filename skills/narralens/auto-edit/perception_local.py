"""Local multi-frame event evidence. Measurements are actions, interpretations are speculation.

Nothing here leaves the machine: no network, no model inference, no audio, no writes. Only a
bounded window of a local file is decoded, at a fixed cadence, into small frames. Every entry
in actions is a measured number; every entry in speculation is a threshold-derived
interpretation that names the measurements it rests on and never claims to have seen more.
"""
import argparse
import json
import math
import subprocess as sp
import tempfile
from pathlib import Path

import numpy as np

MAX_FRAMES = 240
DEFAULT_EVERY = 0.5
DEFAULT_BOX = (320, 180)
CONFIDENCE = ('low', 'medium')


def _probe(path):
    try:
        raw = sp.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                               'stream=width,height:format=duration', '-of', 'json', str(path)],
                              timeout=30, stderr=sp.DEVNULL)
        info = json.loads(raw)
    except (OSError, sp.SubprocessError, ValueError):
        # An unreadable or non-video source is refused, never guessed at.
        raise ValueError('source cannot be probed as video') from None
    streams = info.get('streams') or []
    if not streams:
        raise ValueError('no video stream')
    stream = streams[0]
    return dict(duration=float((info.get('format') or {}).get('duration') or 0),
                width=int(stream.get('width') or 0), height=int(stream.get('height') or 0))


def _number(name, value, lowest, highest=None):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(name + ' must be a finite number')
    if value < lowest or (highest is not None and value > highest):
        raise ValueError(name + ' is out of range')
    return float(value)


def sample(path, *, start=0.0, seconds=None, every=DEFAULT_EVERY, budget=48, box=DEFAULT_BOX):
    """Decode one local window at a fixed cadence and measure every sampled frame."""
    path = Path(path)
    if not path.is_file():
        raise ValueError('source is not a file')
    start = _number('start', start, 0)
    every = _number('every', every, 0.001)
    if isinstance(budget, bool) or not isinstance(budget, int) or not 1 <= budget <= MAX_FRAMES:
        raise ValueError('budget must be an integer between 1 and ' + str(MAX_FRAMES))
    width, height = box
    if (isinstance(width, bool) or isinstance(height, bool) or not isinstance(width, int)
            or not isinstance(height, int) or not 16 <= width <= 1920 or not 16 <= height <= 1920):
        raise ValueError('box must be two integers between 16 and 1920')
    info = _probe(path)
    duration = info['duration']
    if seconds is None:
        if duration <= 0:
            raise ValueError('source duration is unknown, give seconds')
        seconds = duration - start
    seconds = _number('seconds', seconds, 0.001)
    if duration > 0 and start >= duration:
        raise ValueError('start is outside the source')
    if duration > 0:
        seconds = min(seconds, duration - start)
    effective = every
    if math.ceil(seconds / every) > budget:
        effective = seconds / budget
    rate = 1.0 / effective
    size = width * height * 3
    cmd = ['ffmpeg', '-v', 'error', '-nostdin', '-ss', '%f' % start, '-t', '%f' % seconds,
           '-i', str(path), '-map', '0:V:0', '-vf', 'fps=%f,scale=%d:%d' % (rate, width, height),
           '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-']
    frames = []
    previous = None
    with tempfile.TemporaryFile() as err:
        proc = sp.Popen(cmd, stdout=sp.PIPE, stderr=err)
        try:
            while len(frames) < budget:
                buf = proc.stdout.read(size)
                if len(buf) < size:
                    break
                arr = np.frombuffer(buf, np.uint8).reshape(height, width, 3).astype(np.float32)
                luma = 0.0722 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.2126 * arr[..., 2]
                motion = 0.0 if previous is None else float(np.abs(arr - previous).mean())
                frames.append(dict(index=len(frames), t=round(start + len(frames) * effective, 6),
                                   mean=round(float(luma.mean()), 4),
                                   std=round(float(luma.std()), 4),
                                   motion=round(motion, 4)))
                previous = arr
        finally:
            proc.stdout.close()
            code = proc.wait()
        if code and not frames:
            err.seek(0)
            raise ValueError('frame sampling failed: '
                             + err.read().decode('utf-8', 'replace').strip()[-400:])
    if not frames:
        raise ValueError('no frame could be sampled')
    return dict(source=dict(path=str(path), duration=duration, width=info['width'],
                            height=info['height']),
                sampling=dict(start=start, seconds=round(seconds, 6), requestedEvery=every,
                              effectiveEvery=round(effective, 6), budget=budget,
                              frames=len(frames), box=[width, height]),
                frames=frames)


def evidence(doc, *, motion_threshold=4.0, jump_threshold=12.0, still_threshold=0.6,
             still_run=3):
    """Split measured change from interpretation. Actions carry numbers, claims carry basis."""
    frames = doc['frames']
    actions = []
    speculation = []
    still_from = None
    run = []
    for i in range(1, len(frames)):
        now, before = frames[i], frames[i - 1]
        delta = round(abs(now['mean'] - before['mean']), 4)
        if delta >= jump_threshold:
            actions.append(dict(kind='action', type='brightness_change', t=now['t'],
                                values=dict(mean_before=before['mean'], mean_after=now['mean'],
                                            delta=delta)))
            speculation.append(dict(kind='speculation', t=now['t'],
                                    claim='画面可能发生镜头切换或光照突变',
                                    basis=[dict(t=before['t'], metric='mean', value=before['mean']),
                                           dict(t=now['t'], metric='mean', value=now['mean'])],
                                    confidence='low'))
        if now['motion'] >= motion_threshold:
            actions.append(dict(kind='action', type='motion', t=now['t'],
                                values=dict(motion=now['motion'], mean=now['mean'])))
            run.append(now)
            if len(run) == 2:
                speculation.append(dict(kind='speculation', t=run[0]['t'],
                                        claim='画面中可能有主体或镜头运动',
                                        basis=[dict(t=f['t'], metric='motion', value=f['motion'])
                                               for f in run],
                                        confidence='medium'))
        else:
            run = []
        if now['motion'] <= still_threshold:
            if still_from is None:
                still_from = before['t']
            if i == len(frames) - 1 or frames[i + 1]['motion'] > still_threshold:
                window = [f for f in frames if still_from <= f['t'] <= now['t']]
                actions.append(dict(kind='action', type='still', t=now['t'],
                                    values=dict(motion_max=max(f['motion'] for f in window),
                                                span=[still_from, now['t']])))
                if len(window) >= still_run:
                    speculation.append(dict(kind='speculation', t=still_from,
                                            claim='该时段可能为固定机位或静止画面',
                                            basis=[dict(t=still_from, metric='motion', value=0.0),
                                                   dict(t=now['t'], metric='motion', value=0.0)],
                                            confidence='low'))
                still_from = None
    limits = ['只解码本机窗口内的抽样帧，未读取音频、未做模型推理、未识别文字或人脸',
              '时间戳按采样节奏推算，不等同于容器时间码',
              '抽样间隔 %.3f 秒，共 %d 帧，低于全帧率' % (doc['sampling']['effectiveEvery'],
                                                 doc['sampling']['frames']),
              '推测条目仅为阈值派生解释，不构成事实']
    return dict(source=doc['source'], sampling=doc['sampling'], actions=actions,
                speculation=speculation, limits=limits)


def analyse(path, **kw):
    """One call: sample a local window and return separated actions and speculation."""
    thresholds = {k: kw.pop(k) for k in ('motion_threshold', 'jump_threshold',
                                         'still_threshold', 'still_run') if k in kw}
    return evidence(sample(path, **kw), **thresholds)


def main(argv=None):
    p = argparse.ArgumentParser(description='Local multi-frame event evidence')
    p.add_argument('video')
    p.add_argument('--start', type=float, default=0.0)
    p.add_argument('--seconds', type=float)
    p.add_argument('--every', type=float, default=DEFAULT_EVERY)
    p.add_argument('--budget', type=int, default=48)
    a = p.parse_args(argv)
    print(json.dumps(analyse(a.video, start=a.start, seconds=a.seconds, every=a.every,
                             budget=a.budget), ensure_ascii=False, sort_keys=True))
    return 0


def local_peaks(path,a,b):
    """Reject isolated cuts. Estimate sustained residual motion at 6 samples/s."""
    from music_scan import motion_pair
    if not .5<=b-a<=30.001:raise ValueError('range')
    buf=sp.check_output(['ffmpeg','-v','error','-nostdin','-threads','2','-ss',str(a),'-t',str(b-a),
        '-i',str(path),'-map','0:V:0','-filter_threads','1','-vf',
        'fps=6,scale=192:192:force_original_aspect_ratio=decrease,pad=192:192:(ow-iw)/2:(oh-ih)/2',
        '-frames:v','180','-threads','1','-f','rawvideo','-pix_fmt','gray','-'],
        stderr=sp.DEVNULL,timeout=25)
    frames=np.frombuffer(buf,np.uint8).reshape(-1,192,192)
    signals=[motion_pair(x,y) for x,y in zip(frames,frames[1:])]
    peaks=[]
    for i,((pan,motion),(other,next_motion)) in enumerate(zip(signals,signals[1:])):
        value=min(motion,next_motion)
        if value>=max(1.2,1.5*max(pan,other)):
            peaks.append((a+(i+1.5)/6,round(value,2)))
    chosen=[]
    for at,value in sorted(peaks,key=lambda pair:-pair[1]):
        if all(abs(at-t)>=2 for t,_ in chosen):chosen.append((at,value))
        if len(chosen)==5:break
    return len(frames),sorted(chosen)


if __name__ == '__main__':
    raise SystemExit(main())
