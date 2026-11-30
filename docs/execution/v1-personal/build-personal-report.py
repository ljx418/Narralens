"""Local Chinese report over retained evidence. Does not produce media or approvals."""
from pathlib import Path
import json, html, hashlib, subprocess, datetime
B=Path(__file__).resolve().parent
W=Path('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration')
def load(name):
 p=B/name
 return json.loads(p.read_text()) if p.exists() else None
def esc(v):return html.escape(str(v))
def local(path):
 import os
 return esc(os.path.relpath(str(path),str(B)))
films=[]
for name,label in [('real-delivery-success-003.json','首片：大纲先行'),('real-delivery-success-013.json','同工程修改后再次导出'),('real-topic-delivery-success-002.json','第二主题：从太空看地球'),('real-swap-delivery-success-001.json','第二主题：只替换一个实拍镜头后再次导出')]:
 d=load(name)
 if d:
  p=Path(d['output']);ok=p.is_file() and p.stat().st_size==d['bytes']
  films.append({'label':label,'captured':True,'exists':ok,'evidence':name,'record':d})
 else:films.append({'label':label,'captured':False,'exists':False,'evidence':name})
ready=load('human-entry-ready.json')
head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=W,text=True).strip()
state='V1_READY_FOR_HUMAN_REVIEW' if ready and ready.get('source_sha')==head and ready.get('state')=='V1_READY_FOR_HUMAN_REVIEW' and all(f['exists'] for f in films) else 'IMPLEMENTING_NOT_V1_READY'
data={'generated_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source_sha':head,'state':state,'human':'NOT_RUN','films':films}
(B/'report-facts.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
items=[]
for f in films:
 if not f['exists']:
  items.append('<article><h3>'+esc(f['label'])+'</h3><p class="pending">待真实交付及校验；本页不计通过。</p></article>');continue
 d=f['record'];m=d['manifest'];p=Path(d['output']); facts=m.get('media_facts',m.get('video',{}))
 items.append('<article><h3>'+esc(f['label'])+'</h3><video controls playsinline muted preload="metadata" src="'+local(p)+'"></video><p>本地成片，初始静音；请自行开启声音完整审听。</p><dl><dt>工程</dt><dd>'+esc(d['project_id'])+'</dd><dt>Snapshot</dt><dd>'+esc(d['snapshot_id'])+'</dd><dt>SHA256</dt><dd>'+esc(d['sha256'])+'</dd><dt>大小</dt><dd>'+esc(d['bytes'])+' bytes</dd></dl><a href="'+esc(f['evidence'])+'">实际交付与技术检查记录</a></article>')
checks=['通过启动图标进入原工作台，能找到两个真实工程','完整观看首片：旁白意思清楚，中文正确，声音连续且可听清','字幕能读完且排版清楚，AI概念素材有标识，实拍来源可辨','第二主题内容、旁白及画面与第一主题不同，时长为60–180秒','请Agent在同一工程修改一处概念文字或字幕，在工作台看真实候选后确认','概念/字幕修改与单镜素材替换均各只前进一次revision；旁白保留，原工程版本及旧成片可核对','载入已保存版本后能选中独立镜头，界面展示的版本与新Snapshot一致','关闭再启动后工程、已保存内容与交付仍存在','工作流展示真实待批/生成/采用/导出状态，系统面板状态与实际相符']
checkboxes=''.join('<label class="check"><input type="checkbox" data-check="'+str(i)+'">'+esc(s)+'</label>'for i,s in enumerate(checks))
outlines=[]
for name in ['acceptance-outline-001.json','acceptance-outline-002.json']:
 d=load(name)
 if d:
  outlines.append('<details><summary>'+esc(d['topic'])+' · 大纲与旁白</summary>'+''.join('<h3>'+esc(t['heading'])+'</h3><p>'+esc(t['narration'])+'</p>' for t in d['sections'])+'</details>')
screens=[]
for path,label in [('real-workbench-ui-011/02-native-film.png','原工程真实原生时间轴（修改前开发演练）'),('real-swap-ui-001/05b-fullscreen-preview.png','第二主题完整候选在原工作台全屏审片（开发演练）'),('real-workbench-ui-023/03-edited-native-loaded.png','同工程修改后真实原生界面；最终修复后ACK与版本见023 observed.json'),('real-workbench-ui-025/03-edited-native-loaded.png','第二主题保存重开：真实独立镜头与当前版本'),('concept-before-37s.png','首片旧成片37秒：概念卡修改前'),('concept-after-37s.png','首片改片37秒：概念卡修改后的真实画面'),('swap-before-2s.png','第二主题旧成片2秒：换镜前'),('swap-after-2s.png','第二主题新成片2秒：只换一个实拍镜头后'),('real-workbench-ui-025/04-system-panel.png','真实系统控制面板：服务状态与原剪辑区共存')]:
 if (B/path).exists():screens.append('<figure><img loading="lazy" src="'+esc(path)+'"><figcaption>'+esc(label)+'</figcaption></figure>')
body='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Narralens · 个人V1验收</title><style>
:root{font-family:"Microsoft YaHei",system-ui,sans-serif;color:#183a3b;background:#f5f5ef;line-height:1.7}*{box-sizing:border-box}body{margin:0}header,main,footer{max-width:1120px;margin:auto;padding:32px}header{padding-top:54px}h1{font-size:36px;line-height:1.3}h2{margin-top:42px}h3{margin-top:0}.tag{display:inline-block;padding:4px 12px;border-radius:20px;background:#e4ebde;color:#294b35}.status{padding:20px;border-left:5px solid #bd7f31;background:#fff1d9}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:20px}article{padding:24px;background:white;border:1px solid #dce1d9;border-radius:14px}video,img{width:100%;max-height:520px;object-fit:contain;background:#152a2c;border-radius:8px}a{color:#1b665b}dl{font-size:12px}dd{margin:0 0 8px;overflow-wrap:anywhere}.pending{color:#986523}.flow{display:flex;gap:10px;flex-wrap:wrap}.flow span{background:#e3eae2;border-radius:8px;padding:10px 14px}.check{display:flex;gap:12px;padding:14px;border-bottom:1px solid #dee3da}.check input{width:20px;height:20px;flex:none;margin-top:5px}textarea{width:100%;min-height:120px;font:inherit;padding:12px;border:1px solid #b6c6bd;border-radius:8px}button{font:inherit;color:white;background:#235e51;border:0;border-radius:8px;padding:11px 20px;margin-top:12px;cursor:pointer}small{color:#647771}figure{margin:24px 0}figcaption{color:#647771;font-size:14px}.limits{border:1px solid #d7c49c;background:#fff9ec;padding:20px;border-radius:10px}footer{font-size:12px;overflow-wrap:anywhere}@media(max-width:600px){header,main,footer{padding:20px}h1{font-size:28px}}
</style><header><span class="tag">大纲驱动 · 中文旁白 · 混合素材</span><h1>先做出一条能看、能改的短片</h1><p>Agent负责内容与制作驱动，Narralens保存原生剪辑工程、显示真实过程，并提供审片、采用和导出。</p><div class="status"><b>__STATE__</b><br>本页汇总自动开发证据；声音、内容与创作质量由你实际审看。当前人验：NOT_RUN。</div></header><main>
<section><h2>这次V1要体验什么</h2><div class="flow"><span>与Agent确认大纲</span><span>实测配音 + 下载/Comfy素材</span><span>工作台授权制作</span><span>完整粗剪审片</span><span>采用并载入新版</span><span>正式导出 / 局部修改 / 重开</span></div><p>首轮目标是60–180秒中文观点或知识短片的完整审片粗剪。实拍为主，少量有标签的AI概念图/视频与可编辑说明卡；字幕采用实测章节时长；工程保留原字幕文本，固定渲染器按自身规则排版，不声称逐字对齐或手动断行逐字保真。</p></section>
<section><h2>本轮实际大纲与旁白</h2>__OUTLINES__</section><section><h2>真实成片与证据</h2><div class="grid">__FILMS__</div></section>
<section><h2>最小体验路径</h2><ol><li>双击桌面“ Narralens-个人V1 ”图标。它负责启动本地服务并打开原工作台；已有的“Narralens”旧图标保留。</li><li>在首页打开原工程或第二主题。顶部查看工作流，右侧查看审片与交付；点击具体镜头可核对原生载入状态。</li><li>先播放已有成片，再对Agent说“把原工程的概念卡改成……，其余素材与旁白保留；给我完整候选再采用”。</li><li>在工作台播放新候选并作决定。采用后点击“载入已保存版本”，核对新版本，再等待正式导出。</li><li>完整审听、下载成片，关闭并重开工作台，确认保存内容与旧成片都在。</li></ol><p>全新选题可对Agent说：“使用Narralens入口Skill，做一条60–180秒中文旁白知识粗剪；先确认大纲，再准备素材与配音，在工作台让我审看真实候选，确认后导出。”首次素材登记需核对来源及用途。</p></section>
<section><h2>当前架构：同一工程、同一提交链</h2><div class="flow"><span>Skill / MCP / 固定素材准备命令</span><span>CreationApplication + FixedWorkflow</span><span>原持久Job / PreviewWorker</span><span>工作台原决定 → Coordinator采用</span><span>提交Snapshot → Render → QC → Delivery</span></div><p>工作台沿用OpenFilm原生时间轴。独立镜头、旁白与字幕保留在原生工程；MP4只是交付产物。已发行的旧只读工作副本在发布pending时保持会话；新打开、源证明、ACK与写入各自执行严格检查。提交成功和原生新版已载入分别核验。</p></section>
<section><h2>实际界面证据</h2>__SCREENS__</section>
<section class="limits"><h2>本轮范围与限制</h2><p>个人本机非商业开发演练；启动图标负责本机Narralens Host；本轮验证了Host冷启动，未声称整机重启后的全部Comfy模型自动加载。配音使用已安装的Microsoft Huihui，图/视频来自保留的本地Comfy生成链，实际镜头来自NASA Johnson。技术QC与全解码不代表你认可内容或配音。原生缩略图/波形及隐式封面预热暂不提供；原生视频、旁白和完整成片可以读取。显式重开会更换原生会话，旧窗口需重新进入。当前同owner最多64个未过期工作台UI delegate，属现有限制，不承诺无限次入口压测。局部内容/声音质量仍需你审片；局部修改通过Agent更新分镜/字幕并受控采用，不承诺开放任意原生写入口。</p><p>旧未接受cache producer的pin门失败、通用PROC0、产品化适配、V2/V3均未在本轮改签通过。失败捕获保留。没有使用J盘、付费服务、新模型下载或外传用户内容；自动验证采用headless静音。</p></section>
<section><h2>自动验证与未完成项</h2><p>最终相关回归、构建、实际延时热读、两主题交付与独立复审见<a href="V1_EXIT_CHECKLIST.md">逐场景清单</a>、<a href="checks-final.json">最终检查</a>及<a href="independent-review-final.md">独立审查</a>。没有重新签旧的全产品门；人验尚未进行。</p><p>字幕热读取故障的失败、根因、最小修复与旧版负向对照见<a href="NATIVE_READ_CLOSURE.md">根因记录</a>，历史失败均保留。</p></section><section><h2>人工核验记录</h2><p>勾选用于汇总本地验收意见；创作决定请在工作台记录。最终结论由你给出。</p>__CHECKS__<label>意见与发现的问题<textarea id="notes" placeholder="例如：哪一秒字幕太密、哪一段声音不自然、希望修改什么"></textarea></label><button id="download">保存本次核验意见</button></section>
</main><footer>源候选：__SHA__<br>生成时间：__TIME__<br>事实镜像：<a href="report-facts.json">report-facts.json</a> · <a href="NEXT.md">开发接续记录</a></footer><script>
document.getElementById('download').onclick=()=>{const checks=Array.from(document.querySelectorAll('[data-check]')).map(e=>({step:Number(e.dataset.check)+1,label:e.parentElement.textContent.trim(),confirmed:e.checked}));const value={format:'narralens.personal-human-review@1',recorded_at:new Date().toISOString(),source_sha:'__SHA__',checks,notes:document.getElementById('notes').value,conclusion:'USER_TO_DECIDE'};const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='Narralens-个人V1-核验意见.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
</script></html>'''
body=body.replace('__STATE__',esc(('个人V1自动验证完成，等待人工审片 · ' if state=='V1_READY_FOR_HUMAN_REVIEW' else '')+state)).replace('__FILMS__',''.join(items)).replace('__OUTLINES__',''.join(outlines)).replace('__SCREENS__',''.join(screens) or '<p class="pending">待汇总截图。</p>').replace('__CHECKS__',checkboxes).replace('__SHA__',esc(head)).replace('__TIME__',esc(data['generated_at']))
(B/'index.html').write_text(body)
print(json.dumps({'state':state,'films_with_collected_bytes':sum(f['exists']for f in films),'html':str(B/'index.html')},ensure_ascii=False))
