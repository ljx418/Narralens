"""Cold-open a verified Windows source in a new native staging root."""
from pathlib import Path
import json,sys,shutil,hashlib
old,package,new=map(Path,sys.argv[1:])
def sha(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
draft=json.loads((old/'draft.json').read_text())
assert draft['plan_digest']==json.loads((package/'comparison.json').read_text())['digest']
new.mkdir(mode=0o700)
src=new.resolve()/'source'
for f in draft['files']:
 rel=Path(f['relative_path'])
 assert not rel.is_absolute() and '..' not in rel.parts
 p=src/rel
 p.parent.mkdir(parents=True,exist_ok=True)
 shutil.copyfile(package/'OpenFilm'/rel,p)
 assert sha(p)==f['sha256']
draft['root']=str(src)
(new/'draft.json').write_text(json.dumps(draft))
shutil.copyfile(old/'changes.json',new/'changes.json')
print(len(draft['files']),draft['plan_digest'])
