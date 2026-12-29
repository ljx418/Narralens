"""Local, opt-in OCR evidence. Never forward recognized text as model instructions."""
import subprocess
import unicodedata

import cv2
import numpy as np


def sample(path, start, end):
    try:
        from rapidocr_onnxruntime import RapidOCR
        engine = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1, use_cls=False)
    except (ImportError, OSError, RuntimeError, ValueError):
        raise ValueError('ocr unavailable') from None
    timeline = []
    for slot in range(5):
        at = start + (end-start)*(slot+.5)/5
        raw = subprocess.check_output([
            'ffmpeg','-nostdin','-v','error','-threads','2','-ss',str(at),'-i',str(path),
            '-map','0:v:0','-frames:v','1','-vf','scale=960:540:force_original_aspect_ratio=decrease',
            '-f','image2pipe','-vcodec','png','-threads','1','-'],timeout=10,stderr=subprocess.DEVNULL)
        if not raw:
            continue
        frame = cv2.imdecode(np.frombuffer(raw,dtype=np.uint8),cv2.IMREAD_COLOR)
        if frame is None:
            continue
        results, _ = engine(frame)
        words = {}
        for _, text, score in results or []:
            clean = ''.join(ch for ch in unicodedata.normalize('NFKC', text)
                            if ch.isprintable() and not ch.isspace())[:48]
            if len(clean)>=2 and score>=.8:
                words[clean] = max(words.get(clean,0), float(score))
        timeline.append((at, words))
    return timeline


def changes(timeline):
    """Only surface text confirmed by adjacent samples, with its observed time."""
    seen = set()
    for (at, words), (_, after) in zip(timeline,timeline[1:]):
        matched = [w for w in words if w in after and w not in seen]
        if matched:
            best = max(matched,key=lambda w:(len(w), min(words[w],after[w])))
            yield at, best, min(words[best],after[best])
            seen.update(matched)
