"""Count linked source notices separately from actual on-screen exposure."""
import json,sys
from pathlib import Path
root=Path(sys.argv[1])
def read(path):return json.loads(path.read_text())
summary=read(Path(__file__).resolve().parents[1]/'nl-012-long-film-performance/quality-materials/summary.json')
notices={s[0]:s[5] for s in summary['shots'] if s[5]}
assert sorted(notices)==sorted(summary['notices'])
timeline=read(root/'comparison.json')['timeline']
shots=read(root/'source/draft-plan.json')['storyboard']['shots']
rights={a['asset_id']:a['license'] for a in read(root/'source/rights.json')['assets']}
markers={'7':'13083756734','14':'50700620896','Leichtern':'https://creativecommons.org/licenses/by-sa/3.0/'}
rows=[]
for cut,shot in zip(timeline,shots,strict=True):
    assert shot['shot_id']==cut['shot'] and shot['asset_id']==cut['asset']
    license=rights[cut['asset']]
    assert license['commercial_use'] is False
    refs=notices.get(cut['from_shot'],[])
    assert sorted(refs)==sorted(k for k,v in markers.items() if v in license['label']),cut
    if refs:rows.append({**cut,'notice':refs})
base=Path(__file__).resolve().parents[1]/'nl-012-long-film-performance'
ports=read(base/'V2_PORT_REPLACEMENTS.json')
windows=[(w['uid'],w['sha256'],w['offset'],w['span'][1]-w['span'][0],str(w['page_index']))
         for w in read(base/'V2_WINDOW_PROVENANCE.json')['windows']]
windows.extend((w['uid'],ports['sources'][w['source']]['sha256'],w['offset_seconds'],w['frames'],w['source'])
               for w in ports['windows'])
windows.extend((w['uid'],w['source_sha256'],w['seconds'],w['frames'],str(w['page']))
               for w in read(base/'V2_TRIAL_TAKES.json')['windows'])
active=[]
for c in read(root/'comparison.json')['usage']:
    keys=[k for uid,h,t,n,k in windows if (uid,h)==(c['uid'],c['source'])
          and -1e-5 <= (c['offset']-t)*30 <= n-c['length']+1e-5]
    assert len(keys)==1, c['uid']
    if keys[0] in markers:
        assert any(r['shot']==c['target'] and keys[0] in r['notice'] for r in rows)
        active.append(dict(shot=c['target'],key=keys[0],start=c['start'],frames=c['length']))
print(json.dumps(dict(scope='Donor notices and actual trimmed windows. Local review only.',baseline=len(notices),
                      linked=len(rows),used=len(set(a['shot'] for a in active)),frames=sum(a['frames'] for a in active),
                      markers=markers,rows=rows,windows=active),indent=2))
