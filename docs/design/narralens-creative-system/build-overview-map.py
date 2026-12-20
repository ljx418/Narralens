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
    if tasks["NL-015"]["dependencies"] != ["NL-014"] or plan["current_release"] != "V4" or not plan["current_stage"].startswith("V4_") or checkpoint["current_stage"] != plan["current_stage"]:
        raise ValueError("切换阶段前请核对 NL-014 的实际签收与页面阶段说明")
    if len(plan["chapter_review"]) != 6 or len(plan["impact_rows"]) != 5:
        raise ValueError("六章或架构影响缺项")
    def region(page, name, body):
        left, right = f"<!-- {name}:START -->", f"<!-- {name}:END -->"
        if page.count(left)!=1 or page.count(right)!=1:
            raise ValueError(name)
        return page.split(left)[0]+left+body+right+page.split(right)[1]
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
        "NL019_LOCAL_CANDIDATES": "两片待审",
        "NL020_LOCAL_RETAKE": "候选换镜已验",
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
        color = "green" if state.endswith("_MAIN_ACCEPTED") else "gold" if state != "PLANNED" else ""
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
        rows.append(f'<tr data-wave="{version}"'+(' hidden' if version!="V4" else '')+'>'+cells+'</tr>')
    page = page.split(start)[0] + start + "\n".join(rows) + end + page.split(end)[1]
    scenes = read(REPO / "docs/execution/nl-012-long-film-performance/quality/receipt.json")["scenes"]
    # The external owner is a boundary of C04, not an additional local service.
    voice = checkpoint["voice_dispatch"]
    gaps = plan["quality_dependencies"]
    if voice["component"] not in modules or any(not set(g["anchors"]) <= modules.keys() for g in gaps):
        raise ValueError("联调任务须定位至现有部件")
    data = json.dumps({"voice":voice,"gaps":gaps,"scenes":scenes,"context":context,"modules":modules,"stages":stages,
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
