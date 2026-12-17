import sys,json,tempfile,pathlib,shutil
from trial_scope import VERSIONS, scope
p=pathlib.Path(sys.argv[1])
report=scope(p)
assert len(report['rows'])==46 and not report['human_acceptance']
with tempfile.TemporaryDirectory() as tmp:
 d=pathlib.Path(tmp)
 for name in [*report['sha256'],*(str(f.relative_to(p)) for f in (p/'OpenFilm/scenes').glob('*.html'))]:
  (d/name).parent.mkdir(exist_ok=True,parents=True)
  shutil.copyfile(p/name,d/name)
 assert scope(d)==report
 if 'clock.json' in report['sha256']:
  entry=d/'OpenFilm/film.html'
  original=entry.read_bytes()
  entry.write_bytes(original+b' ')
  try:scope(d)
  except ValueError as e:assert str(e)=='时钟入口'
  else:raise AssertionError('wrong clock')
  entry.write_bytes(original)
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
 spec=VERSIONS[report['candidate']]
 notes={r['id']:r['trial_note'] for r in report['rows']}
 assert notes['P0-05'].startswith(f"{spec['swaps']} 镜换源")
 assert f"裁切后 {spec['used']} 镜共 {spec['frames']} 帧" in notes['P0-08']
 assert f"低清背景 {spec['low']} 帧" in notes['P0-13']
 # 错版数字：把另一版的四项绑定数字套到本版包上，必须拒绝
 other=next(v for k,v in VERSIONS.items() if k!=report['candidate'])
 def reject(file,mutate):
  path=d/file
  old=path.read_bytes()
  j=json.loads(old)
  mutate(j)
  path.write_text(json.dumps(j))
  try:scope(d)
  except ValueError as e:print('rejected',file,e)
  else:raise AssertionError(file)
  path.write_bytes(old)
 def renotice(j):j['linked'],j['used'],j['frames']=other['linked'],other['used'],other['frames']
 def reswap(j):
  target=other['swaps']
  for i in range(1,127):
   if len(j['swaps'])>=target:break
   if str(i) not in j['swaps']:j['swaps'][str(i)]=i
  while len(j['swaps'])>target:j['swaps'].pop(next(iter(j['swaps'])))
 def relow(j):
  rows=j['usage']
  gap=sum(u['length'] for u in rows if u['height']<1080)-other['low']
  pool=[u for u in rows if (u['height']<1080)==(gap>0)]
  best={0:[]}
  for i,u in enumerate(pool):
   for s,picked in list(best.items()):
    t=s+u['length']
    if t<=abs(gap) and t not in best:best[t]=picked+[i]
  for i in ([0] if gap==0 else best.get(abs(gap),[0])):pool[i]['height']=1080 if gap>0 else 540
 reject('notices.json',renotice)
 reject('changes.json',reswap)
 reject('comparison.json',relow)
