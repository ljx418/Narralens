#!/usr/bin/env python3
"""Bounded static explainer pilot. No model, browser or network execution."""
import html
import json
import math
from pathlib import Path
import sys

def render(d):
    if d.get('format') != 'narralens.explainer-pilot@1' or d.get('kind') not in ('flow','comparison'):
        raise ValueError('Unsupported format/kind')
    nodes=d.get('nodes',[])
    if not 2 <= len(nodes) <= 5: raise ValueError('Need 2..5 elements')
    ids=[n['id'] for n in nodes]
    if len(set(ids)) != len(ids): raise ValueError('Duplicate element id')
    evidence=d.get('evidence',{})
    if evidence.get('status') not in ('concept','illustrative','verified') or not evidence.get('source'):
        raise ValueError('Evidence status and source required; verified means author assertion, not automatic source audit')
    for n in nodes:
        if not isinstance(n.get('label'),str) or not 1 <= len(n['label']) <= 18: raise ValueError('Label too long/missing')
        if len(n.get('detail','')) > 24: raise ValueError('Detail too long')
    for e in d.get('edges',[]):
        if e['from'] not in ids or e['to'] not in ids or e['from']==e['to']:raise ValueError('Invalid relation')
    esc=lambda t:html.escape(str(t),quote=True)
    parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 760" role="img"><title>'+esc(d['title'])+'</title>',
           '<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8" fill="#65d8cb"/></marker></defs>',
           '<rect width="1600" height="760" fill="#101b2a"/><g font-family="Microsoft YaHei,Noto Sans CJK SC,sans-serif" fill="#f3f2ea">',
           '<text x="80" y="100" font-size="42" font-weight="700">'+esc(d['title'])+'</text>',
           '<text x="80" y="149" font-size="22" fill="#a7bbc4">设计试用 · '+esc(evidence['status'])+' · 非已接入成片</text>']
    positions={id:160+i*1280/(len(nodes)-1) for i,id in enumerate(ids)}
    if d['kind']=='flow':
        for e in d.get('edges',[]):
            a,b=positions[e['from']],positions[e['to']];direction=1 if b>a else -1
            parts.append(f'<g data-step="{ids.index(e["to"])+1}"><path d="M{a+64*direction} 345H{b-72*direction}" stroke="#65d8cb" fill="none" stroke-width="5" marker-end="url(#arrow)"/><text x="{(a+b)/2}" y="294" text-anchor="middle" font-size="23">{esc(e.get("label",""))}</text></g>')
        for i,n in enumerate(nodes):
            x=positions[n['id']];parts.append(f'<g data-step="{i+1}"><circle cx="{x}" cy="345" r="57" stroke="#65d8cb" stroke-width="4" fill="#163544"/><text x="{x}" y="357" text-anchor="middle" font-size="34">{i+1}</text><text x="{x}" y="452" text-anchor="middle" font-size="31" font-weight="700">{esc(n["label"])}</text><text x="{x}" y="497" text-anchor="middle" font-size="23" fill="#a7bbc4">{esc(n.get("detail",""))}</text></g>')
    else:
        if not d.get('unit') or evidence['status']=='concept':raise ValueError('Comparison requires unit and verified/illustrative numeric evidence')
        vals=[n.get('value') for n in nodes]
        if any(type(v) not in (int,float) or not math.isfinite(v) or v<0 for v in vals):raise ValueError('Finite nonnegative numeric values required')
        maximum=max(vals) or 1
        for i,n in enumerate(nodes):
            y=250+i*80;w=n['value']/maximum*900
            parts.append(f'<g data-step="{i+1}"><text x="80" y="{y+27}" font-size="28">{esc(n["label"])}</text><rect x="390" y="{y}" width="{w}" height="37" rx="4" fill="#65d8cb"/><text x="{min(1320,410+w)}" y="{y+28}" font-size="25">{esc(n["value"])} {esc(d["unit"])}</text></g>')
    parts.append('<text x="80" y="685" font-size="19" fill="#a7bbc4">'+esc(evidence['source'])+'</text></g></svg>')
    return ''.join(parts)

def main():
    if len(sys.argv)!=3:raise ValueError('Usage: render.py input.json output-prefix')
    d=json.loads(Path(sys.argv[1]).read_text());svg=render(d);out=Path(sys.argv[2]);out.parent.mkdir(parents=True,exist_ok=True)
    out.with_suffix('.svg').write_text(svg)
    count=len(d['nodes'])
    page='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+html.escape(d['title'])+'</title><style>body{background:#101b2a;color:#eee;margin:24px;font:18px sans-serif}svg{width:100%;max-height:80vh}button,input{font:inherit} [data-step]{transition:opacity .3s}</style>'+svg+f'<p>结构化SVG试用：点击下一步或拖动滑杆。不是视频播放。</p><button id="next">下一步</button> <input id="step" type="range" min="0" max="{count}" value="{count}" aria-label="揭示阶段"><output id="state"></output><script>const s=document.getElementById("step");function show(){{document.querySelectorAll("[data-step]").forEach(e=>e.style.opacity=Number(e.dataset.step)<=Number(s.value)?1:.07);document.getElementById("state").textContent=s.value+" / "+s.max}}s.addEventListener("input",show);document.getElementById("next").onclick=()=>{{s.value=(Number(s.value)+1)%(Number(s.max)+1);show()}};show();</script></html>'
    out.with_suffix('.html').write_text(page)
    print(json.dumps({'ok':True,'svg':str(out.with_suffix('.svg')),'html':str(out.with_suffix('.html'))},ensure_ascii=False))

if __name__=='__main__':
    try:main()
    except (ValueError,KeyError,TypeError) as e:print('INVALID_SCENE: '+str(e),file=sys.stderr);sys.exit(2)
