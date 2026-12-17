"""Verify the local revision-4 PCM and check gap energy. No transcription or network."""
import wave,json,hashlib,sys,array,math
from pathlib import Path
p=Path(sys.argv[1])
wav,=(p/'OpenFilm/assets/vo').glob('*.wav')
with wav.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
if sha!='dff10b5782c27619f0c9a221c1543c7b0eb053c77cb4c7161b0456480841787c':raise ValueError('unexpected audio revision')
c=json.loads((p/'OpenFilm/draft-plan.json').read_bytes())['storyboard']['subtitle_cues']
if len(c)!=454 or c[0]['start_frame']!=0 or c[-1]['end_frame']!=39095:
 raise ValueError('unexpected cue coverage')
last=0
for cue in c:
 if not last<=cue['start_frame']<cue['end_frame']<=39095:
  raise ValueError(cue['cue_id'])
 last=cue['end_frame']
levels=[]
with wave.open(str(wav)) as w:
 if w.getparams()[:4]!=(1,2,24000,31276000):raise ValueError('audio format or length')
 for i in range(39095):
  samples=array.array('h',w.readframes(800))
  if sys.byteorder!='little':samples.byteswap()
  levels.append(round(10*math.log10(max(1,sum(x*x for x in samples))/800/32768**2),2))
def intervals(threshold):
 rows=[]
 for prev,nxt in zip(c,c[1:]):
  a,b=prev['end_frame'],nxt['start_frame']
  if a<b:
   hits=[i for i in range(a,b) if levels[i]>=threshold]
   rows.append(dict(after=prev['cue_id'],before=nxt['cue_id'],start=a,end=b,above=len(hits),max_dbfs=max(levels[a:b])))
 quiet=[x['cue_id'] for x in c if max(levels[x['start_frame']:x['end_frame']])<threshold]
 return dict(gaps=rows,above_frames=sum(r['above'] for r in rows),quiet_cues=quiet)
d=dict(wav=sha,frames=len(levels),fps=30,uncovered=39095-sum(x['end_frame']-x['start_frame'] for x in c),first=c[0]['start_frame'],last=c[-1]['end_frame'],thresholds={str(k):intervals(k) for k in [-45,-40,-35]},note='逐帧 RMS，仅查无字幕区间能量。静音无法证明读字正确。')
print(json.dumps(d,ensure_ascii=False,indent=1))
