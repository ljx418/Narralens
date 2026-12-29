"""Refresh the embedded architecture view from checked-in sources."""
import argparse
from html import escape
import json
import re
from pathlib import Path
from xml.etree import ElementTree

BASE = Path(__file__).resolve().parent
REPO = BASE.parents[2]
PROCESS = REPO / "docs/process"
PAGE = BASE / "development-overview.html"

# Each row records the intended change surface, including historical deliveries.
CHANGES = [
    ("C01 C02", "聊天包的生成与交接"),
    ("C02 C03", "Brief 导入、校验及幂等读回"),
    ("C03 C06 C07 C08 C09 C10 C11", "制作任务、正式采用及双题出片"),
    ("C02 C04 C05 C06", "文案、解说图、声音与配方"),
    ("C04 C05 C06 C10 C11", "六章验证片与混合素材"),
    ("C08 C10 C11 C12", "工作台观察、局改、重开与导出"),
    ("C02 C03 C10 C12", "第二真实主题的个人工作流"),
    ("C03 C09 C12", "工作流版本、方案比较及复用"),
    ("C01 C03 C09 C12", "多驱动接力、状态读回与恢复"),
    ("C01 C04 C07 C08 C11 C12", "服务能力、素材与交付包装"),
    ("C01 C03 C07 C09 C11", "R6 限定验证，恢复已在隔离环境实测"),
    ("C03 C04 C05 C06 C07 C08 C09 C10 C11 C12", "修订 4 · 六章 126 镜、14 图解与恢复导出"),
    ("C03 C04 C05 C06 C07 C08 C09 C10 C11 C12", "矩阵门及后续风格、局改和反馈"),
    ("C11 C12", "整片证据汇总及集中验收"),
]

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def generate(page):
    topology = read(BASE / "architecture-creative.json")
    parts = read(BASE / "architecture-components.json")
    plan = read(PROCESS / "project-plan.json")
    checkpoint = read(PROCESS / "00_CURRENT_STATE.json")
    raw_svg = re.search(r"<svg\b.*?</svg>", (BASE / "architecture-creative.html").read_text(encoding="utf-8"), re.S).group()
    baseline = read(BASE / "architecture-overview.json")
    if {c["id"]:(c["pos"],c["size"]) for c in baseline["components"]} != {c["id"]:(c["pos"],c["size"]) for c in topology["components"]}:
        raise ValueError("创作视图节点与系统基线不一致")
    original_topology = read(BASE / "architecture.json")
    def relationships(spec):
        return {(edge["id"], edge["from"], edge["to"], edge.get("variant")) for edge in spec["connections"]}
    if relationships(topology) != relationships(original_topology):
        raise ValueError("总览与 Archify 系统底图的依赖不一致")
    context = {node["id"]: node for node in topology["components"]}
    modules = {node["id"]: node for node in parts["components"]}
    expected = {element.attrib["data-node-id"] for element in ElementTree.fromstring(raw_svg).iter()
                if "data-node-id" in element.attrib}
    if expected != context.keys() or set(modules) != {f"C{i:02}" for i in range(1, 13)}:
        raise ValueError("架构图节点与数据源不一致")
    for cells in (line.strip("| ").split("|") for line in (BASE / "09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md").read_text(encoding="utf-8").splitlines()):
        key = cells[0].strip().split(" ", 1)[0]
        if key in modules and len(cells) >= 5:
            modules[key]["io"] = cells[2].strip()
    if any("io" not in part for part in modules.values()):
        raise ValueError("部件缺少输入输出映射")
    tasks = {t["id"]: t for t in plan["tasks"]}
    stages = [{"id": key, "status": tasks[key]["status"], "anchors": ids.split(), "change": change}
              for number, (ids, change) in enumerate(CHANGES, 1) for key in [f"NL-{number:03}"]]
    extra = [t for t in tasks.values() if t["version"] in ("V4","V5")]
    if list(tasks) != [f"NL-{i:03}" for i in range(1, plan["task_count"]+1)] or len(stages)+len(extra)!=len(tasks):
        raise ValueError("路线阶段编号或映射不完整")
    if tasks["NL-015"]["dependencies"] != ["NL-014"] or plan["current_release"] not in ("V4","V5") or not plan["current_stage"].startswith(plan["current_release"]+"_") or (plan["current_release"]=="V5" and tasks["NL-021"]["status"]!="NL021_USER_ENGINEERING_ACCEPTED") or checkpoint["current_stage"] != plan["current_stage"]:
        raise ValueError("切换阶段前请核对 NL-014 的实际签收与页面阶段说明")
    if len(plan["chapter_review"]) != 6 or len(plan["impact_rows"]) != 5:
        raise ValueError("六章或架构影响缺项")
    def region(page, name, body):
        left, right = f"<!-- {name}:START -->", f"<!-- {name}:END -->"
        if page.count(left)!=1 or page.count(right)!=1:
            raise ValueError(name)
        return page.split(left)[0]+left+body+right+page.split(right)[1]
    overview = checkpoint["overview_delivery"]
    from datetime import datetime
    stage = overview["scope"]
    event = overview["event"]
    observed = datetime.fromisoformat(overview["checked_at"])
    if (event not in ("启动前","停止前") or observed.tzinfo is None
            or stage not in tasks or tasks[stage]["version"] != plan["current_release"]
            or any(plan[key] != checkpoint[key] for key in ("current_release","current_work_package","current_task","current_review","next_gate"))
            or any(observed < datetime.fromisoformat(obj["updated_at"]) for obj in (plan,checkpoint))):
        raise ValueError("启停记录、主计划与执行快照未同步")
    stamp = observed.strftime("%Y-%m-%d %H:%M:%S %z")
    seats = overview["roles"]
    if not seats or any(not r["anchors"] or not set(r["anchors"]) <= modules.keys() for r in seats):
        raise ValueError("工位缺少部件映射")
    def stage_link(code):
        return f'<a href="#map?stage={code}">{code} ↗</a>'
    page = region(page,"ASIDE_TIME",stamp)
    page = region(page,"STRIP",f'<strong>{stage}</strong>　{event}核对')
    page = region(page,"FOOT",f'叙镜 · {stage} · {event}核对 {stamp} · 本页只读，工程权限以正式合同为准。')
    links = [
        ("LVW 主干","media-ref / v2-library","选集未激活 → 本地筛选","providers","C04","024"),
        ("Navia 主干","normalize_srt · 相对毫秒","合成用例通过 → 不猜对白","providers","C04","023"),
        ("Draqiva 主干","deliver() · WAV + 摘要","器乐已试混 · 知识实读待验","providers","C04","027"),
        ("ComfyUI 所有者","白名单工作流 → 资产","H3 历史镜头已用 · 本题待复验","providers","C04","026"),
        ("OpenMontage · MAIN","verify_scene_pacing / scoring","仅节奏诊断 · 上游全链未验","creative","C03","024"),
        ("D3 · MAIN","shape / path → SVG","八图示例换数 · 正片另用单位图","skilllib","C05","025")]
    ports = ''.join(f'<a style="padding:12px;border:1px solid #9cbbb9;border-radius:10px;background:white;overflow-wrap:anywhere" href="#map?module={domain}&amp;part={part}&amp;stage=NL-{n}"><strong>{owner} · {part} ↗</strong><br>{contract}<br><small>NL-{n} · {result}</small></a>' for owner,contract,result,domain,part,n in links)
    page = region(page,"NOW",f"""
<p><strong>{stage_link(stage)}　{event}核对</strong>　{stamp}　<a href="#agents">工位与分工</a>　<a href="#blockers">限制与解阻</a></p>
<p>{escape(plan['current_task'])} {escape(overview['reason'])}</p>
<p><a href="01_PRD.md">从我的观点出发</a> · <a href="05_IMPLEMENTATION_ROADMAP.md">六包实施顺序</a> · <a href="director-preview.html">两条目标交互预演</a> · <a href="06_ACCEPTANCE_PLAN.md">十八片验收条件</a></p>
<p><strong>日常创作</strong>　桌面 Narralens → 打开作品文件夹或从观点开始 → @ 引用 → 确认导出 → 看片修订。<a href="../../../skills/narralens/auto-edit/operating-manual.md#studio">操作与恢复</a> · <a href="../../../var/main-transfer/NL-029/desk-trial-r2/REPORT.md">中断重试、证据改稿和同位回看</a></p>
<p><strong>实拍共创</strong>　<a href="../../../var/main-transfer/NL-029/local-voice-r1/acceptance.html">本机识别与获准入片 · 脱敏工程样段</a>　<a href="../../../var/main-transfer/NL-029/album-r1/acceptance.html">回看手记 · 脱敏相册与提案对照</a>　<a href="../../../skills/narralens/auto-edit/reaction.md#album">操作手册</a></p>
<p><strong>个人创作风格</strong>　<a href="../../../var/main-transfer/NL-029/style-evolution-r1/acceptance.html">大阪，先不赶路 · 79 秒与烧烤 25 秒</a> · <a href="../../../var/main-transfer/NL-029/style-evolution-r1/report.html">同声双剪与局改记录</a> · 　<a href="../../../var/main-transfer/NL-029/styles-r1/acceptance.html">同一把伞，五种讲法</a> · 　<a href="../../../var/main-transfer/NL-029/quality-r1/acceptance.html">这张照片，删吗？ · 01′50″</a>　<a href="../../../var/main-transfer/NL-029/quality-r1/report.md">十四项内评与取舍</a>　<a href="../../../skills/narralens/auto-edit/quality-direction.md">复用视觉配方</a></p>
<p><strong>历史工程 · 暂缓流程验收</strong>　<a href="../../../skills/narralens/auto-edit/operating-manual.md#solo">本机导演台</a>　<a href="../../../var/main-transfer/NL-029/viewpoint-r2/acceptance.html">大阪与烧烤同位审片</a>　<a href="../../../var/main-transfer/NL-029/viewpoint-r2/details.html">封面、来源与恢复</a>。工位表仅指开发人员。新选段沿用两组授权根。<a href="../../../var/main-transfer/NL-029/viewpoint-r1/acceptance.html">上一版</a>。</p>
<p><a href="../../../skills/narralens/auto-edit/chat-summary.md">对话研究与 HTML 交接</a> → 大纲脚本 → 授权素材、幽默与栏目形象 → 粗剪 → 精修或补拍 → 封面与整片复核 → 归档再创作</p>
<p><a href="V5_ART_REVIEW.md">视觉复盘与开源复用</a> · <a href="../../../var/main-transfer/NL-029/atlas.html">旧图表对照（画风已退回）</a> · <a href="../../process/06_NEXT_GOAL.md">下一轮提示词</a> · <a href="../../../var/main-transfer/NL-029/acceptance.html">三题材工程候选</a> · <a href="../../../var/main-transfer/NL-029/flow-r1/acceptance.html">大阪 5–31 秒同位试听</a></p>
<p>{escape(overview['pending'])}</p>
<details><summary>历史演唱与 MV 对照 · 暂停制作</summary>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-007/review.html">Draqiva · 007 声线与自然度 · 甲乙盲听与 006 对照 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-006/review.html">Draqiva · 006 完整歌曲与快句同位试听 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-005/review.html">Draqiva · 005 词谱控制三窗复验 · 未放行全曲 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-004/review.html">Draqiva · 004 中文版同曲重填全曲与后期对照 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-003/review.html">Draqiva · R25 留白与换词对照 · 电音查源 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/draqiva-11-relyric-002/review.html">Draqiva · YingMusic 002 与 R25 整曲同位听评 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r25/acceptance.html">NL-029 · R25 猫咪全曲 MV · 高清与轻量版 ↗</a></p>
<p><a href="../../../../Draqiva/experiments/nl029-cat-full-r25/review.html">NL-029 · R25 整曲候选与 R24 同位听评 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r24/review.html">NL-029 · R24 九句补唱 · SoulX 同窗短测 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r23/review.html">NL-029 · R23 用户新词 · 整曲与局改对照 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r22/review.html">NL-029 · R22 猫咪挑主人 · 中文导唱新词 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r21/review.html">NL-029 · R21 整曲与演唱诊断 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r20/review.html">NL-029 · R20 原词律动与局部补唱 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r19/review.html">NL-029 · R19 三段逐句时码对照 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r18/review.html">NL-029 · R18 逐句时码与局部补唱对照 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r17/review.html">NL-029 · R17 主歌四版等响试听 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r16/review.html">NL-029 · R16 双语对照重填词与完整歌曲 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r15/review.html">NL-029 · R15 重新填词与整曲试听 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r14/listen.html">NL-029 · R14 招募通告整曲与快句复听 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r12/review.html">NL-029 · R12 快句局部重唱与同位对照 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r11/review.html">NL-029 · R11 中文导唱与快段对照 ↗</a> · <a href="../../../var/main-transfer/NL-029/script-cat-r10/review.html">R10 原唱引导 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r9/review.html">NL-029 · R9 中文整曲与快句补唱试听 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r8/acceptance.html">NL-029 · 中文演唱与独立首帧 R8 试映 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r7/acceptance.html">NL-029 · 音质对标与高细节画面对照 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r6/acceptance.html">NL-029 · 原伴奏与猫咪主唱 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r5/acceptance.html">NL-029 · 高清重剪与中文盲听 ↗</a></p>
<p><a href="../../../var/main-transfer/NL-029/script-cat-r4/acceptance.html">NL-029 · 原伴奏中文再唱与快剪 ↗</a></p><p><a href="../../../var/main-transfer/NL-029/script-cat-r3/acceptance.html">NL-029 · 写实剧情样片 76 秒 ↗</a></p><p><a href="../../../var/main-transfer/NL-029/script-cat-r2/acceptance.html">NL-029 · 中文整曲与单镜试唱 ↗</a></p></details><p><a href="SCRIPT_DIRECTED.md">脚本驱动短片 · 分镜与本机生成边界</a></p><p><a href="../../../var/main-transfer/NL-029/osaka-yue-r1/acceptance.html">大阪原唱 · 720p 与 480p 对照 ↗</a></p><p><a href="../../../var/main-transfer/NL-029/osaka-song-r1/acceptance.html">大阪歌曲混剪 · 本机试听与旧版对照 ↗</a></p><p><a href="../../../var/main-transfer/NL-029/pet-r1/acceptance.html">音乐驱动剪辑 · 打开本机审片室 ↗</a>　自动初剪、同曲两版与大阪交接。美食缺可用配乐，仅有校准对照。</p><p><a href="../../../var/main-transfer/NL-029/flow-r1/acceptance.html">首轮共创 · 打开完整片与同位试听 ↗</a>　器乐窗口 5–31 秒，体验待评。</p><p><a href="../../../var/main-transfer/NL-029/acceptance.html">打开三题材审片室 ↗</a>　<a href="V5_DELIVERY.md">工程证据</a>　<a href="#services-v5">项目群协同 ↓</a></p>
<div id="services-v5"><h3>项目群 · 点击接口进入部件图</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:10px">{ports}</div>
<p style="padding:12px;background:#143945;color:white;border-radius:9px;text-align:center">↓ 提供方证据与本机输入　·　Narralens MAIN 选材与编导　→　OpenFilm 候选　→　审片与反馈</p>
<p>工位状态见<a href="#agents">回执</a>。连接含未联调路径，服务合同与降级见各节点。正式写入隔离。</p></div>
<p><a href="#intake">NL-022 工程记录 ↓</a>　<a href="../../../var/main-transfer/NL-022/review.html">本机选材页</a>　<a href="../../../var/main-transfer/NL-022/photo-test/export.mp4">早期试剪 · 5 秒</a>　<a href="../../../var/main-transfer/NL-022/acceptance.html">回看 NL-022 四片</a>　<a href="../../../var/main-transfer/NL-022/production.html">创作方案与证据</a>　<a href="../../../var/main-transfer/NL-019/director.html">已验十八片</a></p>""")
    page = region(page,"STATUS",f"""<h2>{stage} · {event}核对</h2>
<p>{escape(plan['current_review'])} {escape(overview['pending'])}</p>
<p>{escape(overview['constraint'])}</p>
<p><a href="../../process/project-plan.json">主计划</a> · <a href="../../process/00_CURRENT_STATE.json">执行快照</a> · <a href="../../process/06_NEXT_GOAL.md">续接计划</a> · {stamp}</p>""")
    desk = checkpoint["nl022_intake"]
    rows = []
    for row in plan["intake_delivery"]:
        ids = row["components"].split()
        if not set(ids) <= set(tasks["NL-022"]["components"].split()):
            raise ValueError("NL-022 工作未映射")
        links = " ".join(f'<a href="#map?module={row["domain"]}&amp;part={i}&amp;stage=NL-022">{i}</a>' for i in ids)
        rows.append(f'<tr><td><b>{escape(row["title"])}</b><br>{links}</td><td>{escape(row["actual"])}</td><td>{escape(row["next"])}</td><td>{escape(row["owner"])}</td></tr>')
    page = region(page,"INTAKE",f"""<section class="section" id="chapter-intent"><h2>NL-023　文案、旁白与章节</h2>
<p>{escape(tasks["NL-023"]["deliverable"])}</p><p>{escape(next(w["progress"] for w in plan["remaining_work_packages"] if "NL-023" in w["stages"]))}</p>
<p>本机文字草案　<a href="../../../var/main-transfer/NL-023/travel-full-r1/voice-intent.json">大阪</a> · <a href="../../../var/main-transfer/NL-023/food-table-r1/voice-intent.json">烧烤</a> · <a href="06_ACCEPTANCE_PLAN.md">V5 后体验验收</a></p></section>
<section class="section" id="intake"><h2>NL-022　工程已验 · 体验待验</h2>
<p>本机分层抽样，14 条内部覆盖不完整。点击组件编号查看它在架构图中的位置。</p>
<div class="four">
<article class="panel">视频可选<h3>{desk['video_pass']} / {desk['video_inputs']}</h3>其中 {desk['video_trim_suggestions']} 条建议裁尾</article>
<article class="panel">照片可选<h3>{desk['photo_pass']} / {desk['photo_inputs']}</h3>{desk['photo_same_stem_review']} 张同名待核</article>
<article class="panel">人工改选<h3>{desk['manual_changes']} 条</h3>隔离测试不计入用户意见</article>
<article class="panel">四条候选<h3>{desk['candidate_frames']} 帧</h3>全片解码 · 保留底声</article></div>
<div class="tablewrap"><table><thead><tr><th>任务与架构</th><th>已核实</th><th>下一步与验收</th><th>分工</th></tr></thead><tbody>{''.join(rows)}</tbody></table></div>
<p>{escape(desk['tests'])} <a href="../../../skills/narralens/auto-edit/conversation.md">操作说明</a> · <a href="#agents">派发状态</a></p>
<p>{escape(overview['pending'])}</p></section>""")
    roster = ''.join(f'<p><b>{escape(r["name"])} · {escape(r["state"])}</b>　{escape(r["text"])}<br><small>{" · ".join(r["anchors"])}</small></p>' for r in seats)
    page = region(page,"ROSTER",f'<details class="section map-reference" id="agents"><summary>Agent 分工与回执 · {event}</summary>{roster}<a href="../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md#overview-sync">启停检查与工位规则</a></details>')
    blocks = []
    for item in sorted(plan["current_blocker_register"],key=lambda r:r['id'],reverse=True):
        if not set(item["anchors"]) <= modules.keys():
            raise ValueError("未定位阻塞项")
        info = ''.join(f'<p><b>{label}</b>　{escape(item[k])}</p>' for k,label in
            [('observed','观察'),('gap','缺口'),('impact','影响'),('owner','责任方'),('unblock','解除条件'),('expected_answer','需要的回执'),('independent_work','可独立推进')] if item.get(k))
        blocks.append(f'<details><summary>{escape(item["id"]+" · "+item["title"])}</summary><p>{escape(item["observed_at"])} · {" / ".join(item["anchors"])} · <a href="../../../{escape(item["evidence"])}">证据</a></p>{info}</details>')
    page = region(page,"BLOCKS",'<details class="section map-reference" id="blockers"><summary>受限路径与历史未验项</summary><p>'+escape(overview["constraint"])+'</p>'+''.join(blocks)+'</details>')
    chapters = []
    for i, row in enumerate(plan["chapter_review"],1):
        title, times, script, visual = map(escape,row)
        chapters.append(f'<tr><td><b>0{i}　{title}</b><br><a href="#visual-lab">{times}</a></td><td>{script}</td><td>{visual}</td></tr>')
    page=region(page,"CHAPTERS","\n".join(chapters))
    impacts=[]
    for ids, title, now, later, n, domain, part in plan["impact_rows"]:
        if domain not in context or part not in modules or "NL-"+n not in tasks:
            raise ValueError(part)
        link = f'#map?module={domain}&amp;part={part}&amp;stage=NL-'
        active = "014" if part=="C01" else "013"
        impacts.append(f'<tr><td><b>{escape(title)}</b><br>{ids}</td><td><a href="{link}{active}">{escape(now)} ↗</a></td><td><a href="{link}{n}">{escape(later)} ↗</a></td></tr>')
    page=region(page,"IMPACTS","\n".join(impacts))
    page=region(page,"EXIT",escape(plan["next_gate"]))
    cards = []
    labels = {
        "NL019_DIRECTION_PENDING": "编导待开发",
        "NL020_MODES_PENDING": "换镜已验 · 模式待开发",
        "NL021_PARITY_PENDING": "待同条件对标",
        "NL019_LOCAL_CANDIDATES": "十八片已交付",
        "NL020_LOCAL_RETAKE": "候选换镜已验",
        "NL021_USER_ENGINEERING_ACCEPTED": "十八片工程验收通过",
        "NL022_ENGINEERING_ACCEPTED": "工程通过 · 体验待验",
        "NL021_REVIEW_PENDING": "待集中审片",
        "NL015_IMPLEMENTED_MAIN_ACCEPTED": "上游适配已验",
        "NL016_IMPLEMENTED_MAIN_ACCEPTED": "索引已验",
        "NL017_IMPLEMENTED_MAIN_ACCEPTED": "选段已验",
        "NL018_SOURCE_LEVEL_VERIFIED_FORMAL_WRITE_BLOCKED": "候选已验 · 正式写入受阻",
        "BLOCKED_PENDING_REAL_MATERIAL": "待授权实片",
        "MATERIAL_PREFLIGHT_PENDING": "待本地预检",
        "NL020_READONLY_SKILL_AND_PREFLIGHT_ACCEPTED_E2E_NOT_RUN": "只读已验 · 接续未跑",
        "PLANNED": "规划中", "IN_PROGRESS": "进行中", "DEFERRED_UNTIL_NL014": "待 NL-014 签收",
    }
    for item in extra:
        key = item["id"]
        anchors = item["components"].split()
        linked = [w for w in plan["remaining_work_packages"] if key in w["stages"]]
        if not linked or not set(anchors) <= modules.keys() or linked[0]["components"] != item["components"]:
            raise ValueError(key + " 部件或执行包不匹配")
        state = item["status"]
        label = labels.get(state, state)
        stages.append(dict(id=key,status=label,anchors=anchors,change=item["title"]))
        color = "green" if state.endswith("_MAIN_ACCEPTED") or state=="NL021_USER_ENGINEERING_ACCEPTED" else "gold" if state != "PLANNED" else ""
        status = f'<span class="flag {color}">{escape(label)}</span>'
        cards.append(f'<tr data-version="{item["version"]}"><td><a href="#map?stage={key}">{key}</a><br>{item["version"]}</td><td>{escape(item["title"])}</td><td>{status}</td><td>{escape(item["gate"])}</td></tr>')
    page = page.split("<!-- V4:START -->")[0]+"<!-- V4:START -->"+"\n".join(cards)+"<!-- V4:END -->"+page.split("<!-- V4:END -->")[1]
    # Fixed summaries of these gate receipts must be reconciled before publishing new gate states.
    gate_status = {11:"NL011_R6_H5_LIMITED_SERVICE_RECOVERY_PENDING",13:"R2_CANDIDATE_NOT_PASS_MAIN_AUDITED",14:"ACCEPTED_WITH_NOTES_FUNCTIONAL_ONLY"}
    for number, status in gate_status.items():
        if status not in stages[number-1]["status"]:
            raise ValueError(f"NL-{number:03} 已变化，请核对图上的阻塞和 Agent 回执")
    start, end = "<!-- ITERATION:START -->", "<!-- ITERATION:END -->"
    if page.count(start) != 1 or page.count(end) != 1:
        raise ValueError("实施计划生成区域缺失或重复")
    rows = []
    for work in plan["remaining_work_packages"]:
        if set(work["stages"]) - tasks.keys() or set(work["components"].split()) - modules.keys():
            raise ValueError("工作包阶段或组件不存在 " + work["name"])
        work = {**work, "name": work["wave"] + " · " + work["name"] + " · " + " / ".join(work["stages"])}
        work["scope"] = work["progress"] + " " + work["scope"]
        cells = "".join(f"<td>{escape(work[key])}</td>" for key in ("name", "components", "scope", "owner", "exit"))
        version = work["wave"][:2]
        rows.append(f'<tr data-wave="{version}"'+(' hidden' if version!=plan["current_release"] else '')+'>'+cells+'</tr>')
    page = page.split(start)[0] + start + "\n".join(rows) + end + page.split(end)[1]
    scenes = read(REPO / "docs/execution/nl-012-long-film-performance/quality/receipt.json")["scenes"]
    # The external owner is a boundary of C04, not an additional local service.
    voice = checkpoint["voice_dispatch"]
    gaps = plan["quality_dependencies"]
    if voice["component"] not in modules or any(not set(g["anchors"]) <= modules.keys() for g in gaps):
        raise ValueError("联调任务须定位至现有部件")
    data = json.dumps({"overview":overview,"release":plan["current_release"],"voice":voice,"gaps":gaps,"scenes":scenes,"context":context,"modules":modules,"stages":stages,
                       "work":plan["remaining_work_packages"],
                       "blockers":plan.get("current_blocker_register",[]),
                       "stamp":checkpoint["updated_at"] + " · 计划 " + plan["updated_at"]}, ensure_ascii=False).replace("<", "\\u003c")
    payload = "\n" + '<div id="map-base">' + raw_svg + '</div>\n'
    payload += '<script type="application/json">' + data + '</script>\n'
    payload += "<script>document.addEventListener('DOMContentLoaded', () => {\n" + (BASE / "overview-map.js").read_text(encoding="utf-8") + "});</script>\n"

    return re.sub(r"(?<=<!-- MAP:START -->).*?(?=<!-- MAP:END -->)", lambda _: payload, page, count=1, flags=re.S)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    original = PAGE.read_text(encoding="utf-8")
    if "<!-- MAP:START -->" not in original or "<!-- MAP:END -->" not in original:
        raise SystemExit("总览缺少生成区域")
    result = generate(original)
    if args.check:
        if original != result:
            raise SystemExit("总览快照需要更新")
    else:
        temporary = PAGE.with_suffix(".html.tmp")
        temporary.write_text(result, encoding="utf-8")
        temporary.replace(PAGE)
