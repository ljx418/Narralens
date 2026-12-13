const root = document.querySelector('#architecture');
const {context, modules, stages, stamp} = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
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
const blockers = [
  {id:'NL-011',title:'旧库兼容与执行资格',anchors:['C01','C03','C07','C09','C11'],owner:'ClaudeCode · 修复旧库兼容；MAIN · 复核集成及资格',impact:'真实复制与共享源码摘要修复已交付。三根预期 83/56/66，离线独审通过。新版 N-GATE 用例 9/9，正式账本集成 2/4；ClaudeCode 额度 429，实际入口未切换。旧库真实读回、H5 与 Route B 未运行。',file:'V2_NL011_RUNTIME_WIRING_INDEPENDENT_REVIEW_R1.md'},
  {id:'NL-013',title:'矩阵 R2 未通过',anchors:['C03','C07','C08'],owner:'MAIN · 来源修订或裁决。有冻结票后才由 Writer 重建候选',impact:'等待 S-02…S-05 权威来源修订或裁决。新候选须通过 S-01…S-09 及冻结复核；后继功能票、T-A2 和 Host 写入暂停。',file:'NL013_MATRIX_FULL_REBUILD_MAIN_AUDIT_R2.md'},
  {id:'NL-014',title:'集中验收包过期',anchors:['C11','C12'],owner:'MAIN · 刷新验收包，独审通过后交创作者',impact:'等待 NL-011 与 NL-013 稳定，核对媒体、VTT、权利、工程和 Windows 路径。人工验收尚未完成。',file:'00_CURRENT_STATE.json'}
];
const roles = [
  {name:'MAIN',anchors:Object.keys(modules),state:'常驻职责',text:'维护架构、公共合同、阶段计划及状态。集中集成与放行。'},
  {name:'Writer',anchors:['C01','C03','C07'],state:'判据 R2 已交付',text:'ctx_900f725300d0 已交付判据。ctx_118e66dbee7c 已交付代理身份，M3 243 项通过。ctx_dfc05c591557 已签代理独审通过。ctx_3ca65607ae24 签多任务预览选择通过。'},
  {name:'独审',anchors:['C01','C03','C07','C08','C11','C12'],state:'R2 判据独审通过',text:'ctx_22061f283dd7 核定判据与 driver 类型。真运行身份仍待验证。'},
  {name:'执行入口改接',anchors:['C03','C07','C09','C11'],state:'独审已派发',text:'ClaudeCode ctx_1c8735670813 因额度 429 停在正式账本集成复测。'},
  {name:'素材选窗',anchors:['C03','C04'],state:'NL-012 选窗已交付',text:'四个缺段的 25 条候选可改善画面。B1/B5 已补来源，待逐帧核验。独立镜头 47/103，性能矩阵未运行。'},
  {name:'创作者',anchors:['C02','C12'],state:'集中验收待就绪',text:'决定关键内容与授权，验收完整产物及局部改动。'}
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
    [blocked.length ? [...new Set(blocked.map(item => item.id.slice(3)))].join('/') + ' 阻塞' : '无登记阻塞', 'block'],
    [activeStage ? (changes.length ? activeStage.id + ' 涉及' : '阶段无变更') : changes.length + ' 阶段涉及', 'stage'],
    [['MAIN', ...owners.map(role => role.name === 'Writer' ? 'Writer 已交付' : role.name)].join(' / '), 'role']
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
    link.href = '../../process/' + item.file;
    html('p',item.anchors.join(' / ') + ' ｜ ' + item.impact,detail);
    html('p',item.owner,detail);
  }
  html('h4','Agent 责任与会话',detail);
  for (const role of matching(roles,ids)) {
    const anchors = role.name === 'MAIN' ? '本节点计划与公共合同' : role.anchors.filter(id => ids.includes(id)).join(' / ');
    html('p',role.name + ' · ' + role.state + ' ｜ ' + anchors + ' ｜ ' + role.text,detail);
  }
  if (matching(roles,ids).some(role => role.name === 'Writer')) {
    const receipt = html('a','查看本轮派发证据',detail);
    receipt.href = '../../process/V2_EXECUTION_CHECKPOINT_R1.md';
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
