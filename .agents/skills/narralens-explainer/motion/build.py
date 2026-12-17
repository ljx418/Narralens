"""Build standalone, editable OpenFilm candidates. Never modify a managed project."""
import json, sys, math, shutil, hashlib
from pathlib import Path
here=Path(__file__).resolve().parent
recipes=['race','morph','unit','bubble','stream','rose','swarm','line']
def validate(d):
    def amount(n):return type(n) in (int,float) and math.isfinite(n) and 0<=n<=999
    def label(s,n):return isinstance(s,str) and 0<len(s.strip())<=n
    if not label(d['source'],24):raise ValueError('source')
    if len(d['months'])!=12 or len(set(d['months']))!=12 or not all(label(m,4) for m in d['months']):raise ValueError('periods')
    if len(d['brands'])!=4 or len(set(d['brands']))!=4 or not all(label(x,4) for x in d['brands']):raise ValueError('brands')
    if len(d['sales'])!=12 or not all(len(r)==4 and all(map(amount,r)) and sum(r)>0 for r in d['sales']):raise ValueError('sales')
    y=d['years']
    if not 2<=len(y)<=12 or not all(type(i)==int and 1000<=i<=9999 for i in y) or sorted(set(y))!=y or len(d['bubble'])!=len(y):raise ValueError('years')
    if any(len(r)!=4 or any(len(t)!=3 or not all(map(amount,t)) for t in r) for r in d['bubble']) or not all(max(t[i] for r in d['bubble'] for t in r)>0 for i in range(3)):raise ValueError('bubble')
    if len(d['channels'])!=3 or not all(label(s,4) and type(n)==type(k)==int and 0<=k<=n<=40 and n>0 for s,n,k in d['channels']):raise ValueError('channels')
    if not 1<=len(d['orders'])<=60 or not all(map(amount,d['orders'])) or not max(d['orders']):raise ValueError('orders')
    if type(d['event']['index'])!=int or not 0<=d['event']['index']<12 or not label(d['event']['label'],8):raise ValueError('event')
if __name__=='__main__':
    source,out=map(Path,sys.argv[1:])
    raw=source.read_bytes()
    d=json.loads(raw)
    validate(d)
    out.mkdir(exist_ok=False)
    shutil.copytree(here/'lib',out/'lib')
    shutil.copy(here/'motion.js',out)
    (out/'dataset.json').write_bytes(raw)
    (out/'source.sha256').write_text(hashlib.sha256(raw).hexdigest()+'  dataset.json\n')
    meta='<meta charset="utf-8"><meta name="viewport" content="width=1280, height=720">'
    for key in recipes:
        (out/(key+'.html')).write_text(f'''<!doctype html>{meta}<style>body{{margin:0;background:#0d202b;color:white;font-family:"Microsoft YaHei","WenQuanYi Zen Hei",sans-serif}}svg{{display:block}}</style>
<svg width="1280" height="720"></svg><script src="lib/d3-path.min.js"></script><script src="lib/d3-shape.min.js"></script><script src="motion.js"></script>
<script>install("{key}",{json.dumps(d,ensure_ascii=False).replace('<',chr(92)+'u003c')})</script>''')
    clips=''.join(f'<iframe src="{k}.html#t=0,6" at="{i*6}"></iframe>' for i,k in enumerate(recipes))
    (out/'film.html').write_text(f'<!doctype html><html><head>{meta}</head><body><section>{clips}</section></body></html>')
