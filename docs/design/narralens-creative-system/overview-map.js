const root = document.querySelector('#architecture');
const {voice, gaps, scenes, context, modules, stages, blockers, work, stamp} = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
const svg = root.querySelector('#map-base svg');
const view = root.querySelector('#map-local');
const detail = root.querySelector('#map-detail');
const select = root.querySelector('#map-stage');
const trail = root.querySelector('#map-trail');
const ns = 'http://www.w3.org/2000/svg';

const scope = {creator:['C02','C12'],entry:['C01','C02'],host:['C03','C07','C08'],creative:['C02','C03','C06'],providers:['C04'],skilllib:['C05','C06'],compiler:['C05','C06','C07'],coordinator:['C07','C08','C09','C10'],stores:['C03','C09'],openfilm:['C08','C10'],renderer:['C09','C10','C11'],workbench:['C03','C11','C12']};
const dependencies = [
  ['C03','C02','片段证据与拟议编导约束',true],['C02','C06','V4 已选源区间与声音意图',true],['C01','C02','工具请求 / Brief',true],['C02','C03','校验后的 Brief',true],
  ['C03','C04','素材与读法',true],['C03','C05','解释意图',true],['C04','C06','候选素材',true],
  ['C04','C09','合成回执',true],['C05','C06','视觉配方',true],['C06','C07','候选工程',true],['C07','C08','采用检查'],
  ['C08','C09','修订 / 快照'],['C08','C10','受控工程写入',true],['C10','C11','已提交快照',true],
  ['C11','C12','媒体 / 交付证据',true],['C09','C12','工作台读回',true]
];
const packages = work.map(item => ({...item, anchors:item.components.split(' ')}));
for (const stage of stages) {
  const planned = packages.filter(item => item.stages.includes(stage.id));
  stage.anchors = [...new Set([...stage.anchors, ...planned.flatMap(item => item.anchors)])];
}
const assignments = name => [...new Set(packages.filter(item => item.owner.split(' / ').includes(name)).flatMap(item => item.anchors))];
document.querySelector('#voice-status').textContent = voice.owner+' · '+voice.status;
const roles = [
  {name:'MAIN',anchors:Object.keys(modules),state:'Codex 总控',text:'维护架构和计划，复核同时间码的画面、冻结候选及集成。'},
  {name:'Draqiva',anchors:[voice.component],state:voice.status,text:'服务侧试读、测量与兼容性验证。'},
  {name:'A',anchors:assignments('A'),state:'M4 · 本轮未派发',text:'连续复现、修复与回归，按工作包限定写入。'},
  {name:'UX',anchors:['C01','C11','C12'],state:'Antigravity · 对话设计已交',text:'审查原料入口、预检反馈、换镜与审片交互。'},
  {name:'独审',anchors:assignments('独审'),state:'上轮换镜完成 · 新对标未派发',text:'未参与实施者核对交付、反例与未运行项。'},
  {name:'创作者',anchors:['C02','C12'],state:'集中签收待对标',text:'提供新题材及关键授权，集中验收。'}
];
let domain = '';
let component = '';
let selected = '';
let lastComponent = '';
let lastDomain = '';

const deltas = {
 creator:['reuse','保留用户原话和未决问题','六章功能已签收，美食与旅行素材已指定'],
 entry:['reuse','Brief 导入与工具发现','Codex CLI 临时只读 MCP 已测，正式作业未验。'],
 host:['reuse','沿用 Host 任务与回执','追踪 OpenMontage 原生生产调用和替代差异'],
 creative:['upgrade','单源选段已核，完整导演链待验','拟增多案去重、意图与锁定大纲，沿用 EditProposal。'],
 providers:['fix','候选低清曝光 6.89%，分段读法尚未接通','指定目录直读，LVW 选集待联调，按分辨率、权利与内容贴合度换源'],
 skilllib:['upgrade','六章 14 处已初验，八类动效为独立候选','拟将自定义、案例与上游风格配置合并，按段落映射至剪辑动作'],
 compiler:['upgrade','已按原声时间编译至独立工程修订 4','五手法组合已有样例，逐项控制待验。正式采用受 B-NL018 限制。'],
 coordinator:['reuse','正式采用由 ProjectCoordinator 负责','保持锁与修订检查，受限风格写入仍需矩阵复核'],
 stores:['reuse','复用修订记录与隔离恢复证据','核对同版本成本和恢复，禁止重放 R6'],
 openfilm:['reuse','OpenFilm 保存唯一工程时间线','保留图解源与图层，验改色、撤销、冷重开'],
 renderer:['fix','全片 OpenFilm 快拼，原生 90 帧双样通过','正式 NativeRenderer 全片仍待验证'],
 workbench:['upgrade','看片器为可选辅助，设计已交','同位切换与打点已验，真实意见回写待验']
};
const legend = svg.querySelector('[data-legend]');
legend.replaceChildren();
for(const [i,[name,fill]] of [['优先整改','#ce6b2e'],['待增强','#138575'],['复用底座','#7894af']].entries()){
  svgElement('rect',{x:38+i*134,y:584,width:15,height:15,rx:4,fill},legend);
  svgElement('text',{x:62+i*134,y:597,'font-size':14,fill:'#34495e'},legend,name);
}
let route = [];
function focusRoute(value){
  route = value ? value.split(',') : [];
  for(const el of root.querySelectorAll('[data-route]')) el.setAttribute('aria-pressed',String(el.dataset.route===value));
  for(const node of svg.querySelectorAll('[data-node-id]')){
    const id=node.dataset.nodeId;
    node.dataset.level=deltas[id][0];
    node.classList.toggle('route-dim',route.length>0 && !route.includes(id));
  }
}
focusRoute('');
for(const el of root.querySelectorAll('[data-route]')) el.onclick=()=>{
  select.value=el.dataset.stage || '';
  navigate('');
  focusRoute(el.dataset.route);
  if(route.length && !el.dataset.stage) svg.querySelector('[data-node-id="'+route[0]+'"]').onclick();
};

function html(tag, value, parent) {
  const element = document.createElement(tag);
  element.textContent = value;
  parent.append(element);
  return element;
}

function button(label, parent, action) {
  const element = html('button', label, parent);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function svgElement(tag, attrs, parent, value) {
  const element = document.createElementNS(ns, tag);
  for (const [key, item] of Object.entries(attrs)) element.setAttribute(key, item);
  if (value) element.textContent = value;
  parent.append(element);
  return element;
}

function matching(items, ids) {
  return items.filter(item => item.anchors.some(id => ids.includes(id)));
}

function badges(group, x, y, ids, overview = false) {
  const blocked = matching(blockers, ids).filter(item => item.status !== 'TRIAL_BOUND / R6_SCOPE_ONLY');
  const owners = matching(roles, ids).filter(role => role.name !== 'MAIN');
  const pending=matching(gaps,ids).filter(g=>g.name.startsWith('NL-0') ? select.value>='NL-015' : select.value<'NL-015');
  const activeStage = stages.find(stage => stage.id === select.value);
  const changes = matching(activeStage ? [activeStage] : stages, ids);
  const entries = [
    [blocked.length ? [...new Set(blocked.map(item => item.id.replace(/^B-NL/,'')))].join('/') + ' 待核' : pending.length ? '联调待核' : '无登记阻塞', 'block'],
    [activeStage ? (changes.length ? activeStage.id + ' 涉及' : '阶段无变更') : changes.length + ' 阶段涉及', 'stage'],
    [['MAIN', ...owners.map(role => role.name)].join(' / '), 'role']
  ];
  if (overview && !blocked.length && !pending.length) entries.shift();
  const overlay = svgElement('g', {'class':'map-badges','aria-hidden':'true'}, group);
  entries.forEach(([label, kind], index) => {
    const bx = x + (overview ? (kind === 'stage' && (blocked.length || pending.length) ? 100 : 0) : index % 2 * 76);
    const by = y + (overview ? (kind === 'role' ? 20 : 0) : Math.floor(index / 2) * 17);
    const width = overview ? (kind === 'role' ? 196 : kind === 'stage' ? 99 : 94) : index === 2 ? 149 : 74;
    svgElement('rect', {x:bx,y:by,width,height:15,rx:4,class:'badge-' + kind}, overlay);
    const caption = svgElement('text', {x:bx+5,y:by+11}, overlay, label);
    if (caption.getComputedTextLength()>width-9) {
      caption.setAttribute('textLength',width-9);
      caption.setAttribute('lengthAdjust','spacingAndGlyphs');
    }
  });
}

function inspect(label, ids, current) {
  detail.replaceChildren();
  detail.scrollTop = 0;
  html('p', '节点详情', detail).className = 'map-kicker';
  html('h3', label, detail);
  if (!current) html('p', '单击查看详情，双击节点进入下一层。键盘使用 Enter，触屏可使用下方按钮。', detail);
  if (!domain && current) button('打开模块 →', detail, () => navigate(current));
  if (domain && !component && current) button('展开部件 →', detail, () => {
    const parent = scope[domain].includes(current) ? domain : Object.keys(scope).find(key => scope[key].includes(current));
    navigate(parent,current);
  });
  if (select.value === 'NL-013' || select.value === 'NL-014') {
    html('h4',select.value==='NL-013'?'V3 · 精修当前六章':'V3 · 功能有意见通过',detail);
    html('a','逐章时间码与验收重点',detail).href='#chapters';
  }
  if (select.value >= 'NL-022') { html('h4','V5 · 作品质量迭代',detail); html('a','分项对照与验收',detail).href='05_IMPLEMENTATION_ROADMAP.md'; } else if (select.value >= 'NL-015') {
    const stage=stages.find(t=>t.id===select.value);
    html('h4','V4 · 管线',detail);
    if(select.value>='NL-019')html('a','五项剪辑手法与分期 ↓',detail).href='#craft';
    if(select.value>='NL-019')html('a','多方案与对标门槛 ↓',detail).href='#direction';
    html('p','V4 目标 · '+stage.status+' · '+stage.anchors.join(' / '),detail);
    html('a','OpenMontage 上游与组件合同',detail).href='OPENMONTAGE.md';
  }
  if (ids.includes(voice.component)) {
    html('h4','C04 · Draqiva 主干',detail);
    html('p',voice.status+' · '+voice.message,detail);
    html('p','预计回交文件 · '+voice.handoff,detail);
    html('a','查看试读与回交规格',detail).href='DRAQIVA-VOICE-HANDOFF.md';
  }
  for (const gap of matching(gaps,ids)) {
    if (gap.name.startsWith('NL-0') ? !gap.name.includes(select.value) : select.value >= 'NL-015') continue;
    html('h4',gap.name+' · '+gap.anchors.join(' / '),detail);
    html('p',gap.gap,detail);
    html('p',gap.action,detail).className='delta';
  }
  if (component) {
    const item = modules[component];
    html('p', item.sublabel + ' ｜ ' + item.tag, detail);
    html('p', item.io, detail);
    for (const source of item.sources || []) {
      const row = html('div','',detail);
      const link = html('a',source.path,row);
      link.href = '../../../' + source.path;
    }
    const neighbours = dependencies.filter(([from,to]) => from === component || to === component);
    for (const [from,to,contract,target] of neighbours) {
      html('p', from + ' → ' + to + ' · ' + contract + (target ? '（目标关系）' : '（现有边界）'), detail);
    }
  }
  if (!domain) {
    const focus = current ? [current] : ['renderer','providers','skilllib'];
    for (const key of focus) {
      const [,actual,target] = deltas[key];
      html('h4',context[key].label,detail);
      html('p','现状 · '+actual,detail);
      html('p','目标 · '+target,detail).className='delta';
    }
    const demo=html('a','对照四类图解设计 ↓',detail);
    demo.href='#visual-lab';
  }
  html('h4',select.value ? '计划与出门条件' : '当前阶段 · V4',detail);
  const related = matching(packages,ids).filter(item => select.value ? item.stages.includes(select.value) : item.wave.startsWith('V4'));
  if (!related.length) html('p','此筛选下无计划改动。',detail);
  for (const item of related) {
    const row = html('details','',detail);
    if(select.value) row.open=true;
    html('summary',item.name + ' · ' + item.owner,row);
    html('p',item.stages.join(' / ') + ' ｜ ' + item.components,row);
    html('p',item.wave+' · '+item.progress,row);
    html('p',item.scope,row);
    html('p','验收 · ' + item.exit,row);
  }
  html('h4','阻塞位置与使用限制',detail);
  const affected = matching(blockers,ids);
  if (!affected.length) html('p','本节点无额外阶段阻塞。',detail);
  for (const item of affected) {
    const line = html('p','',detail);
    const link = html('a',item.id + ' · ' + item.title,line);
    link.href = '../../../' + item.evidence;
    html('p','状态：' + item.status + ' ｜ 观察：' + item.observed_at,detail);
    html('p','已观察：' + item.observed,detail);
    html('p','精确缺口：' + item.gap,detail);
    html('p','影响：' + item.impact,detail);
    html('p','责任/裁决：' + item.owner + ' ｜ 解阻事件：' + item.unblock,detail);
    html('p','期望回执：' + item.expected_answer,detail);
    if (item.independent_work) html('p','可独立继续：' + item.independent_work,detail);
  }
  html('h4','Agent 责任与会话',detail);
  for (const role of matching(roles,ids)) {
    const anchors = role.name === 'MAIN' ? '本节点计划与公共合同' : role.anchors.filter(id => ids.includes(id)).join(' / ');
    html('p',role.name + ' · ' + role.state + ' ｜ ' + anchors + ' ｜ ' + role.text,detail);
  }
  if (matching(roles,ids).some(role => role.name === 'A')) {
    const receipt = html('a','查看分工与窗口规则',detail);
    receipt.href = '../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md';
  }
  html('h4','涉及的阶段',detail);
  const filtered = matching(stages,ids).filter(stage => !select.value || select.value === stage.id);
  if (!filtered.length) html('p','当前筛选没有涉及此节点。',detail);
  for (const stage of filtered) {
    html('p',stage.id + ' · ' + stage.change + ' ｜ ' + stage.anchors.filter(id => ids.includes(id)).join(' / '),detail);
    html('p',stage.status,detail).className = 'map-status';

  }
}

function wire(node, id, label, ids, enter) {
  node.setAttribute('aria-label',label + '，Enter 进入下一层');
  node.onclick = () => {
    selected = id;
    for (const entry of root.querySelectorAll('.map-selected')) entry.classList.remove('map-selected');
    node.classList.add('map-selected');
    inspect(label,ids,id);
  };
  node.ondblclick = enter;
  node.onkeydown = event => {
    if (event.target === node && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      enter();
    }
  };
}

function localGraph() {
  view.replaceChildren();
  const ids = scope[domain];
  const graph = svgElement('svg',{viewBox:'0 0 760 350',role:'group','aria-label':'部件与依赖'},view);
  const defs = svgElement('defs',{},graph);
  const marker = svgElement('marker',{id:'local-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto'},defs);
  svgElement('path',{d:'M0 0 L10 5 L0 10 Z',fill:'#576e7e'},marker);
  const upstream = [], downstream = [];
  const focused = component ? [component] : ids;
  const stage = stages.find(item => item.id === select.value);
  const links = dependencies.filter(([from,to]) => focused.includes(from) || focused.includes(to));
  for (const [from,to] of links) {
    if (!focused.includes(from) && !upstream.includes(from)) upstream.push(from);
    if (!focused.includes(to) && !downstream.includes(to)) downstream.push(to);
  }
  const points = new Map();
  const columns = [upstream,focused,downstream.filter(id => !upstream.includes(id))];
  columns.forEach((group,col) => {
    const x = 20 + col*248;
    svgElement('text',{x,y:24,class:'map-column'},graph,['上游依赖','本层部件','下游消费者'][col]);
    group.forEach((id,row) => points.set(id,[x,46+row*67]));
  });
  graph.setAttribute('viewBox','0 0 760 ' + Math.max(310,76 + Math.max(...columns.map(col => col.length))*67));
  for (const [from,to,label,target] of links) {
    const [x,y] = points.get(from), [tx,ty] = points.get(to);
    const same = x === tx;
    const d = same ? `M ${x+219} ${y+16} H ${x+232} V ${ty+16} H ${tx+219}` :
      `M ${x+(x<tx?219:0)} ${y+16} L ${tx+(x<tx?0:219)} ${ty+16}`;
    const path = svgElement('path',{d,class:target?'map-edge planned':'map-edge','marker-end':'url(#local-arrow)'},graph);
    if (stage && !stage.anchors.includes(from) && !stage.anchors.includes(to)) path.classList.add('map-muted');
    svgElement('title',{},path,label);
  }
  for (const [id,[x,y]] of points) {
    const item = modules[id];
    const group = svgElement('g',{class:'local-node',role:'button',tabindex:0,'data-component':id},graph);
    svgElement('rect',{x,y,width:219,height:31,rx:6},group);
    svgElement('text',{x:x+9,y:y+20},group,item.label);
    badges(group,x,y+34,[id]);
    svgElement('rect',{x,y,width:219,height:66,style:'fill:transparent;stroke:none!important;pointer-events:all'},group);
    group.classList.toggle('map-muted',Boolean(stage && !stage.anchors.includes(id)));
    wire(group,id,item.label,[id],() => {
      const parent = ids.includes(id) ? domain : Object.keys(scope).find(key => scope[key].includes(id));
      navigate(parent,id);
    });
    group.onclick = () => {
      if (!component || id === component) { selected=id; inspect(item.label,[id],id); }
      else if (id !== component) navigate(Object.keys(scope).find(key => scope[key].includes(id)),id);
    };
  }
}

function render() {
  const onMain = !domain;
  root.querySelector('#map-base').hidden = !onMain;
  view.hidden = onMain;
  trail.replaceChildren();
  button('L0 项目全景',trail,() => navigate(''));
  if (domain) button('L1 ' + context[domain].label,trail,() => navigate(domain));
  if (component) html('span','L2 ' + modules[component].label,trail);
  for (const node of svg.querySelectorAll('[data-node-id]')) {
    const id = node.dataset.nodeId;
    const ids = scope[id];
    node.querySelector('.map-badges')?.remove();
    const {pos:[x,y], size:[,height]} = context[id];
    badges(node,x+12,y+height+8,ids,true);
    const stage = stages.find(item => item.id === select.value);
    node.classList.toggle('map-muted',Boolean(stage && !matching([stage],ids).length));
    node.classList.toggle('map-selected',id === selected);

    wire(node,id,context[id].label,ids,() => navigate(id));
  }
  const activeStage = stages.find(item => item.id === select.value);
  for (const edge of svg.querySelectorAll('[data-edge-from]')) {
    const ids = [...(scope[edge.dataset.edgeFrom] || []), ...(scope[edge.dataset.edgeTo] || [])];
    edge.classList.toggle('map-muted',Boolean(activeStage && !matching([activeStage],ids).length));
  }
  if (domain) localGraph();
  const current = component || selected || domain;
  const stage = stages.find(item => item.id === select.value);
  const ids = current ? (scope[current] || [current]) : (stage?.anchors || Object.keys(modules));
  const label = current ? (context[current] || modules[current]).label : stage ? stage.id + ' · ' + stage.change : '项目全景';
  inspect(label,ids,current);
}

function navigate(key,id='') {
  focusRoute('');
  lastComponent = component;
  lastDomain = domain;
  domain = key;
  component = id;
  selected = '';
  const params = new URLSearchParams();
  if (domain) params.set('module',domain);
  if (component) params.set('part',component);
  if (select.value) params.set('stage',select.value);
  const hash = '#' + (params.toString() ? 'map?' + params : 'architecture');
  if (location.hash !== hash) history.pushState(null,'',hash);
  render();
  if (domain && !component && lastComponent) view.querySelector('[data-component="' + lastComponent + '"]')?.focus();
  else if (!domain && lastDomain) svg.querySelector('[data-node-id="' + lastDomain + '"]').focus({preventScroll:true});
  else if (component) view.querySelector('[data-component="' + component + '"]').focus({preventScroll:true});
  else trail.querySelector('button:last-of-type')?.focus({preventScroll:true});
}

function restore() {
  focusRoute('');
  const params = new URLSearchParams(location.hash.startsWith('#map?') ? location.hash.slice(5) : '');
  domain = Object.hasOwn(scope,params.get('module')) ? params.get('module') : '';
  component = domain && scope[domain].includes(params.get('part')) ? params.get('part') : '';
  select.value = stages.some(stage => stage.id === params.get('stage')) ? params.get('stage') : '';
  selected = '';
  render();
  if (location.hash.startsWith('#map?')) root.scrollIntoView();
  const anchor=document.getElementById(location.hash.slice(1));
  if(anchor?.tagName==='DETAILS') anchor.open=true;
}

for (const filter of document.querySelectorAll('[data-package]')) filter.onclick=()=>{
  for(const b of document.querySelectorAll('[data-package]')) b.setAttribute('aria-pressed',String(b===filter));
  for(const row of document.querySelectorAll('[data-wave]')) row.hidden=row.dataset.wave!==filter.dataset.package;
};
for (const stage of stages) html('option' ,stage.id + ' · ' + stage.change,select).value = stage.id;
select.addEventListener('change',() => navigate(domain,component));
window.addEventListener('popstate',restore);
window.addEventListener('hashchange',restore);
root.querySelector('#map-stamp').textContent = '总览更新 ' + stamp.slice(0,16).replace('T',' ') + ' · 只读快照';

svg.setAttribute('role','group');
restore();

// Offline design comparison. Local media is never uploaded or adopted.
const lab = document.querySelector('#lab-svg'), media = document.querySelector('#lab-video');
const samples = [
 ['数据比较',42.8,'00:42.8','全球制造业增加值，谁占得更多？','百分之三十二，美国约百分之十五。','试片口径为 2024 年 UNIDO 估计，分母是全球制造业增加值。沿用原片数值，未在本页独立核验。','C05 → C06','compiler','C06','先给同一刻度，再突出约 17 个百分点的差距。'],
 ['因果机制',550.867,'09:10.9','工时少了，总产出就会下降吗？','同时每小时产出提高，结果会怎样？','把总工时与每小时产出分开。两者相乘决定总产出，方向取决于变化幅度。','C03 → C05','skilllib','C05','先揭示两个反向变化，再给出判断条件。'],
 ['概念示意',954.4,'15:54.4','坏消息，能被听见吗？','坏消息能不能被听见。','用信号中断表现反馈受阻。这是组织情景的视觉比喻，不是实测数据。','C04 → C06','providers','C04','用矢量示意方向。尚未调用 AI 生图或写入工程。'],
 ['素材展示',1143.3,'19:03.3','同样叫风险，影响路径一样吗？','不能因为两处都叫“风险”，','第六章补图设想。将运输受阻和成本变化分开呈现，画面是原创分镜占位。','C03 → C04','creative','C03','先对照两组素材，再说明差异。实际选段需附来源和时间码。']
];
let pendingMark=null, activeSample=0, localURL='';
const mint='#65dfbf', cream='#f6cb82', dim='#adc4d0';
function drawSample(n){
  activeSample=n;
  document.querySelectorAll('#film-marks button').forEach(b=>b.setAttribute('aria-pressed','false'));
  const [name,time,clock,title,cue,note,path,key,part,goal]=samples[n];
  media.pause(); media.hidden=true; lab.style.display='block';
  lab.replaceChildren(); lab.setAttribute('aria-label',title);
  const notes=document.querySelector('#lab-notes');
  notes.replaceChildren();
  for(const [tag,body] of [['试片定位 · '+clock,cue],['画面表达',note],['目标变化',goal]]){
    html('b',tag,notes);html('p',body,notes);
  }
  const jump=html('a',path+' · 查看部件与计划 ↑',notes);
  jump.href='#map?module='+key+'&part='+part;
  jump.onclick=e=>{e.preventDefault(); navigate(key,part);root.scrollIntoView();};
  const group=i=>svgElement('g',{'data-step':i},lab);
  const textAt=(g,x,y,t,size=23,fill='#f4f6f2',weight=500)=>svgElement('text',{x,y,style:'font-size:'+size+'px;font-weight:'+weight+';fill:'+fill},g,t);
  const box=(g,x,y,width,height,fill,rx=9)=>svgElement('rect',{x,y,width,height,fill,rx},g);
  const line=(g,d,stroke,width=4)=>svgElement('path',{d,stroke,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'},g);
  const a=group(1),b=group(2),c=group(3);
  textAt(a,54,58,'0'+(n+1)+'   /   '+name+'     ·     设计预览',19,mint);
  textAt(a,810,58,clock,19,dim);
  textAt(a,54,118,title,36,'white',700);
  if(n===0){
    textAt(a,56,171,'2024 年估计     /     占全球制造业增加值',20,dim);
    for(const [i,v] of [32,15].entries()){
      const g=i?b:a,y=207+i*93;
      textAt(g,56,y+36,i?'美国':'中国',27);
      box(g,157,y,640,52,'#304957');
      box(g,157,y,v*20,52,i?'#94adbc':mint);
      textAt(g,175+v*20,y+37,'约 '+v+'%',29,i?'white':mint,700);
    }
    line(c,'M457 365v15h340v-15',cream,2);
    textAt(c,522,419,'相差约 17 个百分点',24,cream,650);
  } else if(n===1){
    for(const [i,t] of ['总工时','每小时产出','总产出'].entries()){
      const g=[a,b,c][i],x=56+i*308;
      box(g,x,187,222,152,'#284754');
      textAt(g,x+28,235,t,25);
      textAt(g,x+28,305,['↓ 减少','↑ 提高','？ 待判断'][i],32,[cream,mint,'white'][i],700);
      if(i) textAt(g,x-58,276,i===1?'×':'=',36,dim);
    }
    textAt(c,56,407,'看效率提升能否抵消总工时的减少',26,mint);
  } else if(n===2){
    for(let i=0;i<3;i++){
      const x=108+i*35;
      line(a,'M'+x+' '+(287-i*30)+'v'+(46+i*30),mint,19);
    }
    line(a,'M90 214l48 43 54 -66',mint);
    line(b,'M233 267h72l16 -32 22 64 17 -32h74',cream,5);
    box(b,453,177,48,185,'#835648');
    for(let y=196;y<345;y+=24) line(b,'M462 '+y+'l20 11',cream,3);
    line(c,'M530 267h139',dim,2).setAttribute('stroke-dasharray','5 12');
    svgElement('circle',{cx:762,cy:267,r:74,fill:'#294756',stroke:dim},c);
    textAt(c,744,289,'?',63,cream);
    textAt(a,87,414,'一线反馈',25);textAt(b,425,414,'传递受阻',25,cream);textAt(c,695,414,'决策层',25);
  } else {
    for(let i=0;i<2;i++){
      const g=i?b:a,x=54+i*444;
      box(g,x,158,408,198,'#2a4855');
      textAt(g,x+20,196,i?'成本变化':'运输受阻',22);
      if(!i){
        line(g,'M110 282h284l-38 42H146Z',mint,5);
        for(let j=0;j<4;j++) box(g,152+j*52,246,45,30,j===2?cream:mint,3);
        line(g,'M90 337q22 -13 44 0t44 0t44 0t44 0t44 0t44 0t44 0',dim,3);
      }else{
        for(let j=0;j<3;j++)for(let k=0;k<=j;k++)svgElement('ellipse',{cx:603+j*93,cy:317-26*k,rx:36,ry:12,fill:j===2?cream:dim,stroke:'#193542'},g);
        line(g,'M568 259l100 -22 125 -22 -24 -7 M793 215l-17 16',cream,3);
      }
    }
    textAt(c,55,413,'分别追问：哪一段受影响，谁承担成本？',26,mint);
  }
  line(a,'M54 452H906','#48616b',1);
  textAt(a,54,499,cue,26,'white',600);
  const controls=document.querySelector('#lab-steps');
  controls.replaceChildren();
  const show=i=>{
    media.pause();media.hidden=true;lab.style.display='block';
    for(const g of lab.children)g.classList.toggle('later',Number(g.dataset.step)>i);
    [...controls.children].forEach((el,k)=>el.setAttribute('aria-pressed',String(k===i-1)));
  };
  ['① 建立问题','② 揭示关系','③ 完整画面'].forEach((t,i)=>button(t,controls,()=>show(i+1)));
  if(localURL)button('定位所选影片',controls,()=>{
    media.currentTime=time;media.hidden=false;lab.style.display='none';
    [...controls.children].forEach((el,k)=>el.setAttribute('aria-pressed',String(k===3)));
  });
  show(3);
  [...document.querySelector('#lab-types').children].forEach((el,i)=>el.setAttribute('aria-pressed',String(i===n)));
}
samples.forEach(([name],i)=>button(name,document.querySelector('#lab-types'),()=>drawSample(i)));
document.querySelector('#lab-file').onchange=e=>{
  const file=e.target.files[0];if(!file)return;
  if(localURL) URL.revokeObjectURL(localURL);
  localURL=URL.createObjectURL(file);
  const msg=document.querySelector('#lab-message');
  media.onloadedmetadata=()=>{
    msg.textContent='已载入，按试片时间码定位。';
    drawSample(activeSample);
    (pendingMark || document.querySelector('#lab-steps button:last-child')).click();pendingMark=null;
  };
  media.onerror=()=>{msg.textContent='浏览器无法解码，请用本地播放器按时间码对照。';};
  media.src=localURL;
};
drawSample(0);

const sceneNames=['制造份额','出货量','工业追赶','产出拆解','年龄切面','抚养比','条件曲线','工资传导','家庭负担','历史路径','反馈受阻','调整决策','风险比较','多重冲击'];
scenes.forEach(({start},i)=>{
  const time=Math.floor(start/30);
  const clock=[Math.floor(time/60),time%60].map(x=>String(x).padStart(2,'0')).join(':');
  const row=document.querySelector('#film-marks');
  const mark=button(clock+' '+sceneNames[i],row,()=>{
    if(!localURL){ pendingMark=mark; document.querySelector('#lab-file').click(); return; }
    media.pause();
    lab.style.display='none';
    media.hidden=false;
    media.currentTime=start/30;
    [...row.children].forEach(b=>b.setAttribute('aria-pressed',String(b===mark)));
    document.querySelectorAll('#lab-steps button').forEach(b=>b.setAttribute('aria-pressed','false'));
    document.querySelector('#lab-message').textContent='第 '+start+' 帧 · '+sceneNames[i]+'，按播放查看揭示';
  });
  mark.dataset.start=start;
});
