"""Generate local side-by-side review directly from verified deliveries."""
from pathlib import Path
import json, sys, os, html
from urllib.parse import quote
root, old, out = map(Path,sys.argv[1:])
load=lambda p:json.loads(p.read_text())
board=load(root/'evidence/chapters-storyboard.json')
d=load(out/'delivery.json')
assert d['qc']=='passed' and d['project_id']==load(out/'shot-summary.json')['project_id']
assert (old/'subtitles.vtt').read_bytes()==(out/'subtitles.vtt').read_bytes()
assert [x['duration_frames'] for x in load(old/'shot-summary.json')['shots']]==[x['duration_frames'] for x in board['shots']]
source=quote(os.path.relpath(old/'六章改色.mp4',out))
names=['全球制造业份额','出货量与技术','长期保障','工时与产出','四国逐岁年龄','老年抚养比','生产率情景','效率与工资','长期支出','历史类比','信息反馈','纠错机制','贸易与投入','风险交叠']
starts=[(s['timing_binding']['shot_start_frame'],name) for s,name in zip(board['explainer_scenes'],names,strict=True)]
def buttons(markers):
    return ''.join(f'<button data-f="{t}">{t//1800:02}:{t//30%60:02}　{html.escape(n)}</button>' for t,n in markers)
chapters=[(c['start_frame'],c['title']) for c in load(root/'plan.json')['chapters']]
fixes=[(s['film_start']+10,'采访条换镜' if s['slice']==220 else '裁切复查') for s in load(root/'summary.json')['changed_slices'] if s['slice'] in (128,130,220,231,239,289)]
page=f"""<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>叙镜 · 六章集中审片</title><style>
body{{font:16px/1.65 system-ui;margin:3% auto;width:94%;max-width:1450px;background:#0a1c24;color:#edf3ed}}
a,small,summary{{color:#7ee8cf}}h1{{font-size:clamp(23px,3vw,40px);margin:.25em 0}}h2{{font-size:21px}}
section{{display:grid;grid-template-columns:1fr 1fr;gap:12px;position:sticky;top:0;background:#0a1c24;padding-bottom:10px}}
video{{display:block;width:100%;max-height:44vh;background:black}}button,textarea{{font:inherit;background:#14313e;color:inherit;border:1px solid #365460;border-radius:6px;padding:.35em .7em;margin:3px;cursor:pointer}}
button:hover,button[aria-pressed=true]{{border-color:#79dfc1;color:#79dfc1}}textarea{{width:95%;cursor:text}}article{{border-top:1px solid #385360;padding:1em 0}}
@media(max-width:720px){{section{{grid-template-columns:1fr;position:static}}}}</style>
<small>NARRALENS　 /　NL-012　 /　仅本机非商业核对</small>
<h1>中美长期国力竞争　·　六章对照</h1>
<a href="验收说明.html">验收步骤、差距与集中决策</a>　<a href="图解抽帧.jpg">14 处图解抽帧</a>
<a href="单层审片.html">进入新版单片播放 →</a>　21:43 · 1080p · 30 fps　<a href="subtitles.vtt">字幕</a>　<a href="credits.json">逐镜来源</a>　<a href="options.json">选材备选</a>　<a href="delivery.json">交付记录</a>
<section><div>旧版　/　5 个图解场景<video muted controls preload="metadata" src="{source}"></video></div>
<div>新版　/　14 个图解场景<video controls preload="metadata" src="六章图解.mp4"></video></div></section>
<button id="both">同步播放 / 暂停</button> <span id="time"></span>　只听右侧。若旧片已移走，请用上方单片入口。
<h2>按图解定位</h2>{buttons(starts)}
<h2>核对硬字幕与采访条</h2>{buttons(fixes)}
<details><summary>六章起点</summary>{buttons(chapters)}</details>
<article><b>先静音看图，再带声播放。</b> 查图解能否独立说清问题、关键数字与揭示是否对齐。重点看年龄图小字、采访条替换、贸易示意。字幕为烧录单行，请勿手动叠加外挂。配音与旧版相同。</article>
<article><b>重开工程</b>　双击 Start.cmd，进入“NL-012六章画质与图解候选”，核对 21:43:05、首句和第三章。仅在副本修改。关闭编辑页后运行 Stop.cmd。勿对外发布。</article>
<label>集中意见　/　仅下载到本机<textarea rows="5" placeholder="通过 / 有意见通过 / 退回。请记录时间码、问题、预期和是否必须修复。"></textarea></label><button id="save">下载核对意见</button>
<script>
const [old,v]=document.querySelectorAll('video'), time=document.querySelector('#time');
function sync(){{if(old.readyState)old.currentTime=v.currentTime}}
document.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{{old.pause();v.pause();v.currentTime=b.dataset.f/30;sync();document.querySelectorAll('[data-f]').forEach(x=>x.setAttribute('aria-pressed',x===b))}});
v.onseeked=sync;v.ontimeupdate=()=>{{time.textContent='新版 '+v.currentTime.toFixed(2)+' 秒';if(!v.paused&&!old.paused&&Math.abs(old.currentTime-v.currentTime)>.25)sync()}};
document.querySelector('#both').onclick=()=>{{if(!v.paused){{old.pause();v.pause()}}else{{sync();v.play();if(old.readyState)old.play()}}}};
document.querySelector('#save').onclick=()=>{{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({{sha256:'{d['artifact_ref']['sha256']}',seconds:v.currentTime,feedback:document.querySelector('textarea').value}},null,2)]));a.download='Narralens-六章核对.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}};
</script></html>"""
(out/'集中审片.html').write_text(page,encoding='utf8')
