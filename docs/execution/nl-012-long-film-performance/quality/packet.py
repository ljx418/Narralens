from pathlib import Path
from markdown_it import MarkdownIt
import re,sys
o=Path(sys.argv[1])
q=Path(__file__).resolve().parent
md=MarkdownIt('commonmark',{'html':False}).enable('table')
def href(m):
 f=(q/m[1]).resolve()
 if not f.is_file():return ''
 import os
 return 'href="'+os.path.relpath(f,o)+'"'
body='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>六章初验 · 决策与证据</title><style>body{background:#f9f8f3;color:#152e3b;font:17px/1.75 system-ui;margin:0 auto;padding:3vw;max-width:1180px;overflow-wrap:anywhere}h1,h2{line-height:1.3;margin-top:2em}nav{position:sticky;top:0;background:#0e323c;padding:14px}nav a{color:white;margin-right:2em}a{color:#006c67}table{border-collapse:collapse;width:100%;font-size:16px;background:white}th,td{padding:11px;border:1px solid #dae1dd;text-align:left;vertical-align:top}th{background:#dfefe9}tr:hover{background:#f0f7f5}code{color:#925022}details{margin-top:34px}summary{cursor:pointer;font-weight:bold}</style><nav><a href="集中审片.html">返回双片对照</a><a href="#decision">六项决策</a><a href="#gap">差距复核</a></nav>'''
for name in ['README.md','prd-gap.md']:
 s=re.sub('href="([^"]+)"',href,md.render((q/name).read_text()))
 body+=s.replace('<h2>集中决策','<h2 id="decision">集中决策').replace('<h1>六章片与','<h1 id="gap">六章片与')
(o/'验收说明.html').write_text(body+'</html>')
