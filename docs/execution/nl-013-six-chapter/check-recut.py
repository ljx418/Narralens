"""Verify locked media and cuts against the frozen offline comparison."""
from pathlib import Path
import json,sys,hashlib
from html.parser import HTMLParser
old,new=map(Path,sys.argv[1:3])
def digest(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
assert digest(old/'SHA256SUMS')=='da65df4939b40843a5d8d36825aa0b1190084a70b12104270b581f3fbb92b4c2'
def load(p):return json.loads(p.read_text())
before,after=[load(p/'comparison.json') for p in [old,new]]
assert before['digest'].startswith('70e07279')
for k in ['transitions','scenes','frame_count','cues']:assert before[k]==after[k]
class Clips(HTMLParser):
 def __init__(self,root):
  super().__init__();self.root=root;self.rows=[]
  self.feed((root/'film.html').read_text())
 def handle_starttag(self,tag,attrs):
  if tag not in ['video','audio','iframe']:return
  a=dict(attrs);path,_,span=a.pop('src').partition('#')
  self.rows.append((tag,a,span,digest(self.root/path)))
a,b=Clips(old/'OpenFilm').rows,Clips(new/'source').rows
assert len(a)==len(b)==141
changed=[]
for l,r in zip(a,b):
 assert l[:3]==r[:3]
 if l!=r:changed.append(r[1]['id'])
assert changed==['shot-shot-c03-p08-3','shot-shot-c04-p06-0','shot-shot-c04-p06-1','shot-shot-c05-p06-0'],changed
assert digest(old/'核对字幕.vtt')==digest(new/'source'/load(new/'draft.json')['subtitles'][0]['path'])
def count(j):
 seen={};gaps=[]
 for u in j['usage']:
  k=u['source'],u['offset']
  if k in seen:gaps.append(u['start']-seen[k])
  seen[k]=u['start']
 return dict(total=len(gaps),within30=sum(g<900 for g in gaps),nearest=min(gaps))
pre,post=count(before),count(after)
assert post['nearest']>=300 and post['within30']<pre['within30']
assert after['exposure']['1080']<7304
report=dict(baseline=before['digest'],candidate=after['digest'],changed=changed,before=pre,after=post)
print(report)
(new/'recut-report.json').write_text(json.dumps(report,indent=2))
