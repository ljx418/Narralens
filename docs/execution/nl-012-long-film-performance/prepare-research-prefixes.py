"""Recover the two approved PCM prefixes in the isolated NL-012 cache."""
import hashlib
import io
import json
from pathlib import Path
import wave

root = Path(__file__).resolve().parent
cache = Path.home()/'.cache/narralens-nl012-v2-shots'
history = root.parent/'nl-005-full-film-continuation/formal/media-declarations.json'
voices = {x['key']: x for x in json.loads(history.read_text())['items']}
master = cache/'full-narration.wav'
if hashlib.sha256(master.read_bytes()).hexdigest() != voices['voice-chapters']['sha256']:
    raise ValueError('Master differs from the approved recording')
for stage in ('sample', 'first_chapter'):
    original = voices['voice-'+stage]
    buf = io.BytesIO()
    with wave.open(str(master), 'rb') as src, wave.open(buf, 'wb') as dest:
        dest.setparams(src.getparams())
        dest.writeframes(src.readframes(original['duration_frames']*800))
    data = buf.getvalue()
    digest = hashlib.sha256(data).hexdigest()
    if digest != original['sha256']:
        raise ValueError(f'{stage} prefix differs from prior audio')
    path = cache/(stage+'.wav')
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f'Unrecognized prior {stage} output')
    else:
        with path.open('xb') as output:
            output.write(data)
    print(stage, original['duration_frames'], digest)
