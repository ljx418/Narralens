"""Offline review index for ONE source-checked candidate, never a formal delivery receipt."""
from pathlib import Path
import json,sys,html,hashlib,shutil
from chapters import build
from collections import defaultdict
root,dest=map(Path,sys.argv[1:3])
if (dest/'SHA256SUMS').exists():sys.exit('冻结包 SHA256SUMS 已存在，拒绝写入')
def read(name):return json.loads((dest/name).read_text())
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def timecode(t):return f'{t//1800:02}:{t//30%60:02}'
def jump(t,name):return f'<button data-frame="{t}"><time>{timecode(t)}</time>{html.escape(name)}</button>'
draft=json.loads((root/'draft.json').read_text())
j=read('comparison.json')
recut=read('changes.json')['swaps'].get('66')==43
assert j['digest']==draft['plan_digest']==read('changes.json')['candidate']
for f in draft['files']:assert sha(dest/'OpenFilm'/f['relative_path'])==f['sha256']
original=read('原版交付.json')
source=dest.parent/'Narralens-Quality-1216/六章图解.mp4'
if source.exists():assert sha(source)==original['artifact_ref']['sha256']
out=root/'full'
ready=(out/'video.sha256').exists()
if ready:
 digest=(out/'video.sha256').read_text().split()[0]
 assert sha(out/'review.mp4')==digest
 film=dest/'六章精修试排.mp4'
 if not film.exists():
  temp=film.with_suffix('.partial')
  shutil.copyfile(out/'review.mp4',temp)
  assert sha(temp)==digest
  temp.rename(film)
 assert sha(film)==digest
else:
 assert not (dest/'六章精修试排.mp4').exists()
show_chapters=any((dest/f).exists() for f in ('reveals.json','seek-check.json','章节核对.html')) or j['digest'].startswith(('50240f97','e9c12fef'))
if show_chapters:build(dest)
anchors=[]
total_frames=0
for shot in read('OpenFilm/draft-plan.json')['storyboard']['shots']:
 anchors.append([total_frames,shot['shot_id']])
 total_frames+=shot['duration_frames']
assert total_frames==j['frame_count']
chapters=json.loads(Path('docs/process/project-plan.json').read_text())['chapter_review']
holds=read('figures.json')['holds']
names=['全球制造业增加值','出货量与技术','交付与维护','总工时与产出','四国年龄结构','老年抚养比','生产率情景','效率与工资','装备的长期支出','历史比较','资源退出','纠错渠道','冲击幅度','风险联动']
times=[0]+j['transitions']+[j['frame_count']]
assert len(holds)==len(names)==14 and len(chapters)==6
footage=j['digest'].startswith('e9c12fef')
notes={
 11884:'公路车流只能引出人口问题，不能代表人口趋势',
 12903:'街景引入年龄结构，不能凭行人推断年龄',
 14273:'人群切到包装箱，核对与抚养比的衔接',
 17412:'纸箱与表格算例的联系偏弱',
 17526:'设备运行能否解释技术扩散',
 19154:'先进工厂转向收入分配',
 19429:'机床特写是否停留过久',
 19519:'商品货架只说明消费场景，未呈现就业与养老',
 31006:'从内部调整转向外部贸易',
 33039:'航道与装卸作业仅示意运输，不是冲突现场',
 33574:'机械臂不能定位边境事件，注意是否误读',
 34457:'港口远景与贸易冲击的关系',
 34901:'运输转设备，核对人员流动是否缺画面',
 35343:'机床特写能否承接风险联动图',
 36488:'工业能力与维护成本能否区分',
 38196:'人群回扣家庭，不代表具体国家'
}
body=''
prior=defaultdict(list)
for i,(title,_,focus,visual) in enumerate(chapters):
 a,b=times[i:i+2]
 slices=[u for u in j['usage'] if a<=u['start']<b]
 low=[u for u in slices if u['height']<1080]
 total=sum(u['length'] for u in low)
 body+=f'<section><h2>{jump(a,title)}</h2><p>{html.escape(focus+visual)}</p>'
 if show_chapters:body+=f'<a href="章节核对.html#c{i+1}" target="_blank" rel="noopener">逐句来源与用镜 ↗</a>'
 if i==1 and j['digest'].startswith(('50240f97','e9c12fef')):
  body+=jump(5910,'03:20 · 分段首帧回跳复核（前 3 秒）')
 if i:body+=jump(a-90,'从章间过渡前 3 秒播放')
 for frame,issue in ([(19778,"老年人与就业"),(24633,"通勤与工人"),(30192,"历史会场衔接")] if recut else [(19856,"教室镜头与就业养老关联较弱"),(24816,"蔬菜特写短间隔重复"),(30302,"会场镜头短间隔重复")]):
  if a<=frame<b:body+=jump(frame-180,("从换镜前 6 秒看 · " if recut else "从问题前 6 秒看 · ")+issue)
 if footage:
  links=[jump(f,n) for f,n in notes.items() if a<=f<b]
  if links:body+='<details><summary>相对上次试排的换镜 · '+str(len(links))+' 处</summary>'+''.join(links)+'</details>'
 for label,h in zip(names,holds):
  if a<=h['start']<b:body+=jump(h['start'],f"{label} · 终态 {h['hold_frames']/30:.1f} 秒")
 repeats=[];short=0
 for u in slices:
  key=(u['source'],u['offset'])
  if prior[key]:repeats.append(jump(u['start'],f"同源同入点 · 上次 {timecode(prior[key][-1])}"))
  if prior[key] and u['start']-prior[key][-1]<900:short+=1
  prior[key].append(u['start'])
 body+=f'<details><summary>低清背景 {total/30:.1f} 秒 · 全程复用 {len(repeats)} 次，其中 30 秒内 {short} 次</summary>'
 for u in low:body+=jump(u['start'],f"{u['uid']} · 有效高度 {u['height']:.0f} · {u['length']/30:.1f} 秒")
 body+=''.join(repeats)+'</details></section>'
page="""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>叙镜 · 六章同码对照</title><style>
*{box-sizing:border-box}body{background:#101c25;color:#eff4ed;font:16px/1.65 system-ui;margin:0;padding:3vw}main{display:grid;grid-template-columns:2fr minmax(320px,1fr);gap:3vw}article{align-self:start;position:sticky;top:2vh}video{display:block;width:100%;aspect-ratio:16/9;background:black}h1{font-size:clamp(22px,2vw,38px);margin:6px 0 18px}small,time,a{color:#86ddc4}p{color:#bdd1dd;margin:.5rem 0}section{padding:12px 0 22px;border-top:1px solid #395160}button{font:inherit;text-align:left;background:#1d3242;color:inherit;border:1px solid transparent;padding:7px 12px;margin:3px 3px 3px 0;border-radius:5px;cursor:pointer}button:hover,button:focus-visible,button[aria-pressed=true]{border-color:#86ddc4}button:disabled{opacity:.48;cursor:default}time{font-variant-numeric:tabular-nums;margin-right:12px}summary{cursor:pointer;color:#ffcf8b;margin-top:12px}h2{margin:0}h2 button{background:none;padding:0}a{margin-right:15px}#note{color:#ffcf8b}@media(max-width:800px){main{display:block}article{position:static}section{scroll-margin-top:10px}}
</style><main><article><small>NARRALENS　/　V3　·　本地审片</small><h1>中美长期国力竞争</h1>
<video id="player" controls playsinline preload="metadata" src="SRC"></video>
<button id="base" aria-pressed="BASEPRESSED" NOOLD>修订 4</button><button id="cut" aria-pressed="CUTPRESSED" DISABLED>同码切换至精修试排</button>
<p id="note">STATUS</p><p>原声试排，补录稿尚未入片。画面已烧录字幕，外置 VTT 只供核对。低清统计包含被遮住的背景，重复按原片摘要和入点计算。</p>
<a href="六章对照.md">原稿与补录稿</a><a href="proof.jpg">14 张图解</a><a href="OpenFilm/rights.json">素材权利</a><a href="核对字幕.vtt">字幕</a>
<details><summary>在当前帧记意见 · 仅本地下载</summary>
<button id="mark">暂停并定位</button><output id="where"></output>
<textarea aria-label="审片意见" style="width:100%;font:inherit" rows="2" placeholder="希望保留什么，哪里需要调整？"></textarea>
<button id="save" disabled>加入记录</button><button id="export" disabled>下载意见</button><small id="count">刷新或离开前请下载。意见不代表验收。</small></details>
<p><small>候选 ID · IDENTITY　/　仅供本人本地非商业核对</small></p></article><aside>BODY</aside></main>
<script>
const video=document.querySelector('video'),old=document.querySelector('#base'),cut=document.querySelector('#cut'),note=document.querySelector('#note');
const meta=REVIEWMETA, notes=[], field=document.querySelector('textarea'), save=document.querySelector('#save'), download=document.querySelector('#export');
let anchor=null;
document.querySelector('#mark').onclick=()=>{
 if(video.readyState<1 || video.error)return;
 video.pause();
 const frame=Math.min(meta.frames-1,Math.floor(video.currentTime*30+0.00001));
 const chapter=meta.starts.filter(f=>f<=frame).length;
 const shot=meta.anchors.filter(([f])=>f<=frame).pop()[1];
 const version=cut.getAttribute('aria-pressed')==='true'?'candidate':'original';
 const tc=[Math.floor(frame/1800),Math.floor(frame/30)%60,frame%30].map(x=>String(x).padStart(2,'0')).join(':');
 anchor={version,sha256:meta[version],frame,tc,chapter,shot};
 document.querySelector('#where').textContent=(version==='candidate'?'试排':'修订 4')+' · '+tc+' · '+shot;
 save.disabled=false;field.focus();
};
save.onclick=()=>{
 if(!anchor || !field.value.trim())return;
 notes.push({...anchor,comment:field.value.trim()});
 field.value='';save.disabled=true;download.disabled=false;
 document.querySelector('#count').textContent=notes.length+' 条，离开前请下载。意见不代表验收。';
};
download.onclick=()=>{
 const payload={scope:'local_review_comments_only',candidate_plan:meta.plan,fps:30,notes};
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
 a.download='六章意见-'+meta.plan.slice(0,8)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
let wanted=0;
function seek(t,play){
 wanted=t;
 if(video.readyState<1)return;
 video.currentTime=t;
 if(play)video.play().catch(()=>{note.textContent='请点播放器继续。'});
}
function swap(candidate){
 const t=video.readyState?video.currentTime:wanted,playing=!video.paused;
 wanted=t;
 video.onloadedmetadata=()=>{video.currentTime=t;if(playing)video.play().catch(()=>{note.textContent='请点播放器继续。'});};
 video.pause();video.src=candidate?'六章精修试排.mp4':'../Narralens-Quality-1216/六章图解.mp4';
 old.setAttribute('aria-pressed',!candidate);cut.setAttribute('aria-pressed',candidate);
 note.textContent=candidate?'正在查看精修候选 · 未签收':'正在查看修订 4';
}
old.onclick=()=>{if(old.disabled){note.textContent='原版文件缺失，无法切换。';return}swap(false)};cut.onclick=()=>swap(true);
video.onerror=()=>note.textContent='无法播放，请检查媒体文件及浏览器 H.264 支持。';
video.onloadedmetadata=()=>seek(wanted,false);
document.querySelectorAll('[data-frame]').forEach(btn=>btn.onclick=()=>{seek(Number(btn.dataset.frame)/30,true);if(innerWidth<=800)video.scrollIntoView()});
</script></html>"""
status='当前为精修候选（默认），切换时保留播放位置与暂停状态。' if ready else '当前为修订 4。精修片待全片校验，右侧可按同一时间码定位原片。'
if ready and j['digest'].startswith(('50240f97','e9c12fef')) and (dest/'首导异常.md').is_file():
 check=read('续跑边界.json') if (dest/'续跑边界.json').is_file() else {}
 fixed=check.get('candidate')==j['digest'] and any(r['frame']==6000 and r['status']=='NO_RESET_DETECTED' and r['source_frame']==123 for r in check.get('rows',[]))
 status=('03:20 续跑分段首帧已复核，请对照整片。' if fixed else '首导已发现 03:20 单帧回跳，局部修复待核。')+status
if not source.exists():status='原版文件缺失，已禁用原版切换。'+status
meta=dict(frames=j['frame_count'],anchors=anchors,starts=times[:-1],plan=j['digest'],candidate=digest if ready else None,original=original['artifact_ref']['sha256'])
page=page.replace('REVIEWMETA',json.dumps(meta).replace('<',r'\u003c'))
page=page.replace('NOOLD','' if source.exists() else 'disabled title="原版文件缺失"').replace('BASEPRESSED','false' if ready else 'true').replace('CUTPRESSED','true' if ready else 'false').replace('SRC','六章精修试排.mp4' if ready else '../Narralens-Quality-1216/六章图解.mp4').replace('DISABLED','' if ready else 'disabled').replace('STATUS',status).replace('IDENTITY',j['digest'][:12]).replace('BODY',body)
if (dest/'SHA256SUMS').exists():sys.exit('冻结包 SHA256SUMS 已存在，拒绝写入')
if j['digest'].startswith(('50240f97','e9c12fef')):
 from trial_scope import scope
 page=page.replace('<a href="六章对照.md">','<a href="原范围核对.json">需求与缺项</a><a href="六章对照.md">')
if (dest/'低清与复用.md').is_file():
 page=page.replace('<a href="六章对照.md">','<a href="低清与复用.md">低清与复用</a><a href="六章对照.md">')
if (dest/'成本说明.md').is_file():
 page=page.replace('<a href="六章对照.md">','<a href="成本说明.md">成本与用量</a><a href="六章对照.md">')
if (dest/'分段复核.md').is_file():
 page=page.replace('<a href="六章对照.md">','<a href="分段复核.md">分段复核</a><a href="六章对照.md">')
if (dest/'来源复核.md').is_file():
 page=page.replace('<a href="六章对照.md">','<a href="来源复核.md">来源复核</a><a href="六章对照.md">')
for filename,label in [('整片复核.md','整片复核'),('图解停留.jpg','图解停留'),('遮挡边界.jpg','分段边界'),('离线重导.txt','重导记录')]:
 if (dest/filename).is_file():
  page=page.replace('<a href="六章对照.md">',f'<a href="{filename}">{label}</a><a href="六章对照.md">')
(dest/'六章审片.html').write_text(page)
if j['digest'].startswith(('50240f97','e9c12fef')):
 (dest/'原范围核对.json').write_text(json.dumps(scope(dest),ensure_ascii=False,indent=2))
print('ready',ready,'positions',body.count('data-frame='),'repeated',sum(len(v)-1 for v in prior.values()))
