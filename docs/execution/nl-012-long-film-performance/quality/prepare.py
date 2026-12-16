"""Rebuild only changed NL-012 shot backgrounds in a separate cache."""
from pathlib import Path
import hashlib,json,runpy,sys

root=Path(sys.argv[1]).resolve()
baseline=json.loads((root/'summary.json').read_text())
plan=root/'plan.json'
assert hashlib.sha256(plan.read_bytes()).hexdigest()==baseline['candidate_sha256']
assert hashlib.sha256((root/'credits.json').read_bytes()).hexdigest()==baseline['credits_sha256']
changed=set(baseline['changed_shots'])
assert changed and changed <= {i['paragraph_id'] for i in json.loads(plan.read_text())['paragraphs']}
pipeline=Path(__file__).resolve().parents[2]/'nl-005-full-film-continuation/prepare-background-assets.py'
runpy.run_path(str(pipeline))['main'](plan_path=plan,cache=root/'media',receipt_path=root/'backgrounds.json',quality=True,shots=changed)
