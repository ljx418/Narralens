import sys,json,tempfile,pathlib,shutil
from trial_scope import scope
p=pathlib.Path(sys.argv[1])
report=scope(p)
assert len(report['rows'])==46 and not report['human_acceptance']
with tempfile.TemporaryDirectory() as tmp:
 d=pathlib.Path(tmp)
 for name in [*report['sha256'],*(str(f.relative_to(p)) for f in (p/'OpenFilm/scenes').glob('*.html'))]:
  (d/name).parent.mkdir(exist_ok=True,parents=True)
  shutil.copyfile(p/name,d/name)
 assert scope(d)==report
 for file in ['undo.jsonl','layout.json','OpenFilm/draft-plan.json','seek-check.json','comparison.json','OpenFilm/scenes/003.html']:
  path=d/file
  old=path.read_bytes()
  if file=='undo.jsonl':path.write_bytes(old.splitlines()[0]+b'\n')
  elif file.endswith('.html'):path.write_bytes(old+b'x')
  else:
   j=json.loads(old)
   if file=='layout.json':j[0]['lines']=2
   if file.startswith('OpenFilm'):j['fps']['num']=60
   if file=='seek-check.json':j[0]['seek_delta']=[1]
   if file=='comparison.json':j['timeline'][0]['new']='00:01:00'
   path.write_text(json.dumps(j))
  try:scope(d)
  except ValueError as e:print('rejected',file,e)
  else:raise AssertionError(file)
  path.write_bytes(old)
