"""Rebind cleared sources for a separate local, noncommercial review only."""
import json, runpy, shutil, sys
from pathlib import Path

original, root = map(Path, sys.argv[1:])
evidence = root/'evidence'
def read(path):
    return json.loads(path.read_text())

project = read(evidence/'bootstrap-job-terminal.json')['project_id']
previous = read(original/'evidence/local-review-129.json')
assert previous['project_id'] != project
items = previous['declarations']
credits = read(root/'credits.json')
known = {s for d in items if d['license']['status']=='cleared' and d['key'] in credits
         for s in d['source']['label'].split(' | ')}
paths = {}
for d in items:
    key = d['key']
    if key in credits:
        c = credits[key]
        assert d['sha256']==c['old_sha256']
        if c['changed']:
            assert set(c['source']['label'].split(' | ')) <= known, key
            assert d['license']['status']=='cleared' and c['license']['commercial_use'] is False
            assert 'status' not in c['license']
            path = root/'media/backgrounds'/(key+'.mp4')
            receipt = read(path.with_suffix('.json'))
            assert Path(receipt['path'])==path
            d.update(path=str(path),sha256=receipt['sha256'],source=c['source'])
            d['license'].update(c['license'])
    paths[key] = d['path']
build = runpy.run_path(str(Path(__file__).resolve().parents[1]/'prepare-registration-batch.py'))['build']
batch = build(items, [], project, [])
print(batch['counts'])
assert len(items)==129 and not batch['collisions'] and batch['counts']['staged']==129 and not batch['counts']['rights_unresolved'], batch['gaps']
facts = []
for s in batch['staged']:
    key = s['declaration_key']
    path = root/'inputs'/s['flat_name']
    with open(paths[key],'rb') as source, path.open('xb') as output:
        shutil.copyfileobj(source,output)
    facts.append(dict(key=key,path=str(path),sha256=s['sha256'],bytes=s['bytes']))
for name,data in [('local-review',dict(project_id=project,declarations=items)),('batch',batch),
                  ('review',dict(project_id=project,approved_keys=facts))]:
    with (evidence/(name+'-129.json')).open('x') as f:
        json.dump(data,f,ensure_ascii=False,indent=2)
