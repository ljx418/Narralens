set -eu
umask 077
root=$1
out="$root/$2"
test -s "$out/render.json"
python3 "$(dirname "$0")/compare.py" "$root"
ffprobe -v error -show_streams -of json "$out/review.mp4" > "$out/probe.json"
python3 - "$out" <<'PY'
from pathlib import Path
import json,sys
d=Path(sys.argv[1]);streams=json.loads((d/'probe.json').read_text())['streams']
v,a=sorted(streams,key=lambda s:s['codec_type'],reverse=True)
assert (v['codec_name'],v['width'],v['height'],v['nb_frames'])==('h264',1920,1080,'39095')
assert a['codec_name']=='aac' and abs(float(a['duration'])-39095/30)<.1
r=json.loads((d.parent/'comparison.json').read_text())
frames=sorted([x+k for x in r['transitions'] for k in [-15,15]]+[x+100 for x in r['scenes']])
(d/'frames.json').write_text(json.dumps(frames))
(d/'vf').write_text("select='"+'+'.join('eq(n,'+str(f)+')' for f in frames)+"',scale=480:270,tile=3x8")
PY
ffmpeg -nostdin -v error -xerror -threads 1 -i "$out/review.mp4" -filter_threads 1 -vf "$(cat "$out/vf")" -fps_mode passthrough "$out/check-%02d.jpg" -map 0:a -f null -
test -s "$out/check-01.jpg"
sha256sum "$out/review.mp4" > "$out/video.sha256"
