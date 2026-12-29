"""Optional local frontal-face presence only. Never persist frames, boxes or identities."""
from pathlib import Path
import subprocess

import numpy as np


def sample(path, start, end):
    try:
        import skimage
        from skimage.feature import Cascade
        # Only use the installed package data. No data fetcher or external weights.
        model = Path(skimage.__file__).parent / 'data/lbpcascade_frontalface_opencv.xml'
        if not model.is_file():
            raise ValueError
        detector = Cascade(str(model))
    except (ImportError, OSError, ValueError, RuntimeError):
        raise ValueError('presence unavailable') from None
    duration = end-start
    count = max(2, min(30, int(duration*2)))
    side = 384
    buf = subprocess.check_output([
        'ffmpeg','-v','error','-nostdin','-threads','2','-ss',str(start),'-t',str(duration),
        '-i',str(path),'-map','0:V:0','-filter_threads','1','-vf',
        f'fps={count/duration:.9f},scale={side}:{side}:force_original_aspect_ratio=decrease,'
        f'pad={side}:{side}:(ow-iw)/2:(oh-ih)/2','-frames:v',str(count),
        '-threads','1','-f','rawvideo','-pix_fmt','rgb24','-'],stderr=subprocess.DEVNULL,timeout=20)
    timeline = []
    for i,frame in enumerate(np.frombuffer(buf,np.uint8).reshape(-1,side,side,3)):
        boxes = detector.detect_multi_scale(frame.copy(),1.12,1,min_size=(40,40),
                                             max_size=(320,320),min_neighbor_number=9)
        timeline.append((start+(i+.5)*duration/count, bool(boxes)))
    return timeline


def spans(timeline):
    """Group consecutive detections, without asserting who or how many people."""
    from itertools import groupby
    for present, group in groupby(timeline, key=lambda pair: pair[1]):
        rows = list(group)
        if present and len(rows)>=2:
            yield rows[0][0],rows[-1][0],len(rows)
