"""Local, aggregate-only knowledge short. Freeze a fresh selection before reuse."""
import json,shutil,sys,hashlib
from collections import Counter
from pathlib import Path

def create(source,out):
    raw=source.read_bytes()
    counts=Counter((r['image'],r['status']) for r in json.loads(raw).values())
    if not counts or any(type(k)!=bool or s not in ('keep','review') for k,s in counts):
        raise ValueError('review the classification before writing a new script')
    a,b,c,d=[counts[key] for key in [(False,'keep'),(False,'review'),(True,'keep'),(True,'review')]]
    if not min(a,b,c,d):raise ValueError('empty group needs a different script')
    pages=[
        ('剪片之前，先数什么？',('视频',a+b),('照片',c+d),'一张照片，也可能补上视频没拍到的一瞬间。'),
        ('哪些视频先放一放？',('可选视频',a),('待看视频',b),'先回看有疑问的几条，别急着整段删掉。'),
        ('换成照片，情况就变了',('可选照片',c),('待看照片',d),'如果照片和视频同名，先把两幅画面对一对。'),
        ('回看时，先从哪里开始？',('待看视频',b),('待看照片',d),'找找照片里有没有值得停下来看的细节。'),
        ('初筛给了我们什么？',('可以开始选镜',a+c),('留给人来判断',b+d),'先用可选素材搭起故事，缺什么，再回头找。')]
    out.mkdir()
    shutil.copy('.agents/skills/narralens-explainer/motion/motion.js',out)
    frames=''
    for i,(title,x,y,caption) in enumerate(pages,1):
        data=dict(title=title,groups=[x,y],caption=caption,page=i,source='本地双题材初筛  /  NL-022')
        (out/f'p{i}.html').write_text(f'''<!doctype html><meta charset="utf-8"><style>body{{margin:0;background:#0d202b;font-family:"Microsoft YaHei","WenQuanYi Zen Hei",sans-serif}}</style><svg width="1280" height="720"></svg><script src="motion.js"></script><script>install("selection",{json.dumps(data)})</script>''')
        frames+=f'<iframe src="p{i}.html#t=0,6" at="{6*(i-1)}"></iframe>'
    (out/'film.html').write_text(f'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=1280, height=720"></head><body><section>{frames}</section></body></html>')
    (out/'story.json').write_text(json.dumps(dict(source_sha256=hashlib.sha256(raw).hexdigest(),pages=pages),ensure_ascii=False,indent=2))

if __name__=='__main__':create(*map(Path,sys.argv[1:]))
