"""Read the two native drafts and reconstruct actual usage including trimmed donor tails."""
from pathlib import Path
import json,sys,hashlib
root=Path(sys.argv[1])
def load(p):return json.loads(p.read_text())
changes=load(root/'changes.json')
src=root/'source'
d=load(src/'draft-plan.json')
base=load(root.parent/'baseline.json')
source=next((Path.home()/'.local/state/narralens-quality-1216/host/snapshots').glob('*/1e6ecae4*/source'))
old=load(source/'draft-plan.json')
def stamp(n):return f'{n//1800:02}:{n//30%60:02}:{n%30:02}'
assert d['script']==old['script'] and d['narration_asset_id']==old['narration_asset_id']
b=d['storyboard']
assert ''.join(c['text'] for c in b['subtitle_cues'])==''.join(c['text'] for c in old['storyboard']['subtitle_cues'])
assert not any('\n' in c['text'] for c in b['subtitle_cues'])
for f in load(root/'draft.json')['files']:
 with (src/f['relative_path']).open('rb') as stream:
  assert hashlib.file_digest(stream,'sha256').hexdigest()==f['sha256']
shots=old['storyboard']['shots']
t=0;usage=[];timeline=[];cuts=[]
for i,shot in enumerate(b['shots'],1):
 donor=shots[changes['swaps'].get(str(i),i)-1]
 assert donor['asset_id']==shot['asset_id']
 assert shot['duration_frames']==shots[i-1]['duration_frames']
 if i>1 and shot['paragraph_id'][:3]!=shots[i-2]['paragraph_id'][:3]:cuts.append(t)
 left=shot['duration_frames']
 timeline.append(dict(old=stamp(t),new=stamp(t),shot=shot['shot_id'],from_shot=donor['shot_id'],asset=donor['asset_id']))
 for row in base['rows']:
  if left and row['shot']==donor['shot_id']:
   used=min(left,row['length'])
   usage.append(dict(**{**row,'length':used,'start':t},target=shot['shot_id']))
   left-=used;t+=used
 assert not left
assert t==39095 and len(cuts)==5
summary=dict(digest=changes['candidate'],swaps=len(changes['swaps']),frame_count=t,transitions=cuts,scenes=[s['timing_binding']['shot_start_frame'] for s in b['explainer_scenes']],exposure={n:sum(c['length'] for c in usage if c['height']<n) for n in [1080,541]},cues=len(b['subtitle_cues']))
print(summary)
(root/'comparison.json').write_text(json.dumps(dict(**summary,timeline=timeline,usage=usage),indent=2,ensure_ascii=False))
