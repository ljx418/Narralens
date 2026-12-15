const root = document.querySelector('#architecture');
const {context, modules, stages, blockers, stamp} = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
const svg = root.querySelector('#map-base svg');
const view = root.querySelector('#map-local');
const detail = root.querySelector('#map-detail');
const select = root.querySelector('#map-stage');
const trail = root.querySelector('#map-trail');
const ns = 'http://www.w3.org/2000/svg';

const scope = {creator:['C02','C12'],entry:['C01','C02'],host:['C03','C07','C08'],creative:['C02','C03','C06'],providers:['C04'],skilllib:['C05','C06'],compiler:['C05','C06','C07'],coordinator:['C07','C08','C09','C10'],stores:['C03','C09'],openfilm:['C08','C10'],renderer:['C09','C10','C11'],workbench:['C03','C11','C12']};
const dependencies = [
  ['C01','C02','工具请求 / Brief',true],['C02','C03','校验后的 Brief',true],
  ['C03','C04','素材任务',true],['C03','C05','解释意图',true],['C04','C06','候选素材',true],
  ['C05','C06','视觉配方',true],['C06','C07','候选工程',true],['C07','C08','采用检查'],
  ['C08','C09','修订 / 快照'],['C08','C10','受控工程写入',true],['C10','C11','已提交快照',true],
  ['C11','C12','媒体 / 交付证据',true],['C09','C12','工作台读回',true]
];
const roles = [
  {name:'MAIN',anchors:Object.keys(modules),state:'常驻职责',text:'4891af02 对照复用、工作台和封面四份回执，27 项文件摘要匹配。重试与再导出的快照不同，仍缺同片交付。'},
  {name:'A',anchors:['C01','C03','C06','C07','C08','C09','C10','C11','C12'],state:'ClaudeCode · 编码试验已撤回，实施席已结束',text:'同工程复用两版路线、改色、重建 Host 读回旧片及同快照新任务再导出均通过隔离实测。四态同轮实测通过。模拟网关定位零授权，确认一次，拒绝无重发。长片候选待独审。'},
  {name:'B',anchors:['C03','C04','C11'],state:'ClaudeCode · 登记与三阶段绑定已交接',text:'合并三组近似画面并补三窗，累计 118 窗。MAIN 核对 39 文件、300 切片首中尾、六章旁白及 448 条字幕。182 段复用不计新镜，59 对同源相邻待复查。115 个候选编号，相近机位暂扣 12 镜，按 103/103 估算，独审 f200cfa2 仅认可离线装配。已核验 126 份背景与六章音轨，103 组候选机位加 23 个过渡镜头。独审复现 0cde86dd，允许隔离登记准备。已补四段同源切点及六组对照。独审复现容量与三阶段输入。29da91c2 修复来源地址，129 项已复算。独审 a4a917ff 已返回。隔离工作台登记 126 段视频、3 份旁白，三页读回 129/129 匹配。六份脚本与分镜回执已核对。六章修订 4 已技术采用。样片、首章、全片分别完整解码 1703、5237、39095 帧，448 条单行字幕及三份旁白匹配。960×540 预览可看。C11 原生 1080p 导出两次超过 2048 MiB 进程树上限，峰值 2055.5、2059.2 MiB。第二次缩短编码预读仍失败，试改已撤回。两次无残留进程，Host 已停。129 项离线分三页 64/64/1，三份本人旁白历史回执已匹配，登记测试 24/24 退出 0。126 镜对应 26 个来源。研究片上限已改为 131，短片仍限 64。三阶段 126 视频与 3 音轨共 129 项离线核对通过，19 镜保留来源提示。六章修订 4 已技术采用。样片、首章、全片分别完整解码 1703、5237、39095 帧，448 条单行字幕及三份旁白匹配。960×540 预览可看。C11 原生 1080p 导出两次超过 2048 MiB 进程树上限，峰值 2055.5、2059.2 MiB。第二次缩短编码预读仍失败，试改已撤回。两次无残留进程，Host 已停。已用六份来源的九段画面替换 Cork，21 镜重新预处理，105 镜复用。两条 USDA 源涉及 16 镜，已留 Flickr 原页标记，Commons 仍待核。未正式采用。43 段共 39,095 帧，首用 16,193 帧、复用 22,902 帧，性能候选保留五处完整图解，复用中 3,033 帧有图解，19,869 帧无图解。'},
  {name:'独审',anchors:['C01','C03','C07','C08','C11','C12'],state:'已独审 a4a917ff，运行结果待复核',text:'仅审冻结候选；当前 NL-013 R2 不满足全门 PASS 前置，原 G-02 已通过，第四窗口环境修订附条件通过。'},
  {name:'创作者',anchors:['C02','C12'],state:'V2 初验与最终验收均未开始',text:'决定关键内容与授权，验收完整产物及局部改动。'}
];
let domain = '';
let component = '';
let selected = '';
let lastComponent = '';
let lastDomain = '';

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
  const blocked = matching(blockers, ids);
  const owners = matching(roles, ids).filter(role => role.name !== 'MAIN');
  const activeStage = stages.find(stage => stage.id === select.value);
  const changes = activeStage ? matching([activeStage], ids) : matching(stages, ids);
  const entries = [
    [blocked.length ? [...new Set(blocked.map(item => item.id.replace(/^B-/,'')))].join('/') + ' 阻塞' : '无登记阻塞', 'block'],
    [activeStage ? (changes.length ? activeStage.id + ' 涉及' : '阶段无变更') : changes.length + ' 阶段涉及', 'stage'],
    [['MAIN', ...owners.map(role => role.name)].join(' / '), 'role']
  ];
  if (overview && !blocked.length) entries.shift();
  const overlay = svgElement('g', {'class':'map-badges','aria-hidden':'true'}, group);
  entries.forEach(([label, kind], index) => {
    const bx = x + (overview ? (kind === 'stage' && blocked.length ? 100 : 0) : index % 2 * 76);
    const by = y + (overview ? (kind === 'role' ? 20 : 0) : Math.floor(index / 2) * 17);
    const width = overview ? (kind === 'role' ? 196 : kind === 'stage' ? 99 : 94) : index === 2 ? 149 : 74;
    svgElement('rect', {x:bx,y:by,width,height:15,rx:4,class:'badge-' + kind}, overlay);
    svgElement('text', {x:bx+5,y:by+11}, overlay, label);
  });
}

function inspect(label, ids, current) {
  detail.replaceChildren();
  html('p', '节点详情', detail).className = 'map-kicker';
  html('h3', label, detail);
  if (!current) html('p', '单击查看详情，双击节点进入下一层。键盘使用 Enter，触屏可使用下方按钮。', detail);
  if (!domain && current) button('打开模块 →', detail, () => navigate(current));
  if (domain && !component && current) button('展开部件 →', detail, () => {
    const parent = scope[domain].includes(current) ? domain : Object.keys(scope).find(key => scope[key].includes(current));
    navigate(parent,current);
  });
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
  html('h4','阻塞位置',detail);
  const affected = matching(blockers,ids);
  if (!affected.length) html('p','本节点没有登记中的阻塞。',detail);
  for (const item of affected) {
    const line = html('p','',detail);
    const link = html('a',item.id + ' · ' + item.title,line);
    link.href = '../../' + item.evidence.replace(/^docs\//,'');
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
  const params = new URLSearchParams(location.hash.startsWith('#map?') ? location.hash.slice(5) : '');
  domain = Object.hasOwn(scope,params.get('module')) ? params.get('module') : '';
  component = domain && scope[domain].includes(params.get('part')) ? params.get('part') : '';
  select.value = stages.some(stage => stage.id === params.get('stage')) ? params.get('stage') : '';
  selected = '';
  render();
}

for (const stage of stages) html('option',stage.id + ' · ' + stage.change,select).value = stage.id;
select.addEventListener('change',() => navigate(domain,component));
window.addEventListener('popstate',restore);
window.addEventListener('hashchange',restore);
root.querySelector('#map-stamp').textContent = stamp;

svg.setAttribute('role','group');
restore();
