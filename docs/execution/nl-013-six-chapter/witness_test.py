import subprocess,json,tempfile,sys,pathlib
with tempfile.TemporaryDirectory() as tmp:
 for name in ['valid','missing','duplicated','forged','changednode','missing_rev','bad_rev','wrong_stop','bogus','wrong_status','missing_slot']:
  j=json.load(open(sys.argv[2]));c=j['counterexamples']
  if name=='missing':c.pop()
  elif name=='duplicated':c.append(c[0])
  elif name=='forged':c[-1]['witness'][0]['value']='tampered'
  elif name=='changednode':c[0]['node_id']='P-06'
  elif name=='missing_rev':j.pop('revision')
  elif name=='bad_rev':j['revision']='0'*64
  elif name=='wrong_stop':c[0]['proposed_stop']='PE-01'
  elif name=='bogus':c[0]['ghost']='x'
  elif name=='wrong_status':j['status']='PASS'
  elif name=='missing_slot':c[0]['witness'][0].pop('slot')
  path=pathlib.Path(tmp)/name
  path.write_text(json.dumps(j))
  r=subprocess.run(['python3','-B',sys.argv[1],str(path)],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=8)
  assert r.returncode == int(name!='valid') and b'Traceback' not in r.stderr, name
  print(name, 'OK')
