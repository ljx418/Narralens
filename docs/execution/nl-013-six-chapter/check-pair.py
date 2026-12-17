from pathlib import Path
import json,sys,hashlib
p,t=map(Path,sys.argv[1:])
assert hashlib.sha256((p/'SHA256SUMS').read_bytes()).hexdigest()=='0038814898f79163649622efda4166dcffe2b1e98f2c057777f21c5ec9815af4'
a,b=[json.loads((r/'draft-plan.json').read_text()) for r in [p/'OpenFilm',t/'source']]
assert a=={**b,'storyboard':a['storyboard']}
sa,sb=[z['storyboard']['explainer_scenes'] for z in [a,b]]
changed=[i for i,(x,y) in enumerate(zip(sa,sb)) if x!=y];assert changed==[1,11]
for i in changed:
 for k in ['layers','reveal_steps']:sa[i][k]=sb[i][k]
assert a==b
diffs=[]
manifest={line[68:]:line[:64] for line in (p/'SHA256SUMS').read_text().splitlines() if line[68:].startswith('OpenFilm/')}
draft=json.loads((t/'draft.json').read_text())
assert set(manifest)=={'OpenFilm/'+f['relative_path'] for f in draft['files']}
def sha(file):
 with file.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

for f in json.loads((t/'draft.json').read_text())['files']:
 k=f['relative_path']
 assert sha(p/'OpenFilm'/k)==manifest['OpenFilm/'+k]
 assert sha(t/'source'/k)==f['sha256']
 if manifest['OpenFilm/'+k]!=f['sha256']:diffs.append(k)
print(diffs)
assert set(diffs)=={'draft-plan.json','scenes/explainer-sources.json','scenes/030.html','scenes/094.html'}
