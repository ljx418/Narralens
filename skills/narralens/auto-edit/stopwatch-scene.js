/**
 * 两只秒表评论片 · 深蓝晒图纸 / 象牙机械秒表 / 琥珀指针 / 朱红信封
 *
 * Contract:
 *   window.mountStopwatchScene(root, lines, durations, captions = true) -> { seek(seconds) }
 *
 * Guarantees:
 *   - 纯确定性 seek(seconds)：乱序、重复、重入调用对同一时间戳产出完全相同的 SVG DOM 与像素；
 *     每一镜都从空画布重建，任何一镜都可以单独跳转得到，不依赖前一帧。
 *   - 纯 SVG DOM（createElementNS + textContent），不解析原始 HTML，无计时器、无随机数、无外链。
 *   - 1920x1080；所有画面严格收在 y=852 以上；底部 220px 是全幅字幕带。
 *   - captions 为 false 时底部保持纯净，交给宿主叠字幕。
 *   - 每一帧都标明性质：句面自述设想标「演绎」，引述年报内容或年报口径人数标「资料」，
 *     其余叙述者自己的判断标「评论」；性质只看句面与设想段状态，不看镜头。
 *   - 数据对照增加组名和量纲，其余画面上的词只取文案里真实出现的词；句中没有那个词就一个标注都不画，绝不替文案补字。
 *   - 同一帧不重复落同一个词（无叠字）；画面里不出现任何阿拉伯数字，也不画任何指控性图案。
 *   - 按文案语义路由到 29 个叙事有别的镜头，绝不按固定序号硬编码；
 *     相邻两镜绝不重复；撞车时换成近看镜头，但主信息词照旧落在画面上。
 *   - 首尾呼应：末句回到两只秒表（未命中任何路由，或句面在问客户是否收到），
 *     指针已走远、信封已寄出。
 */
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var ART_BOTTOM = 852;
  var BAND_TOP = 860;
  var CAPTION_MAX_W = 1800;
  var CAPTION_SIZE = 74;
  var CAPTION_MIN = 30;
  var MARK_SIZE = 48;
  var DEFAULT = 'two_watches';
  var FONT = '"Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Zen Hei","Microsoft YaHei","PingFang SC",sans-serif';

  var PALETTE = Object.freeze({
    blueprint: '#0E2748',
    blueprintDeep: '#081A33',
    grid: '#1E4674',
    gridFine: '#17395F',
    ivory: '#F1E9D6',
    ivoryShade: '#D9CFB8',
    ivoryDeep: '#BFB294',
    steel: '#8FA3B8',
    steelDeep: '#5C7289',
    amber: '#E8A33D',
    amberDeep: '#B8772A',
    vermilion: '#C8372D',
    vermilionDeep: '#8E231C',
    ink: '#0B1626',
    shadow: 'rgba(6,12,20,0.38)',
  });

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ease(x) { var t = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * t); }
  function merge(a, b) {
    if (b) { for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; } }
    return a;
  }

  function el(name, attrs, parent) {
    var node = globalScope.document.createElementNS(SVG_NS, name);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, String(attrs[k]));
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }
  function group(g, transform) { return el('g', transform ? { transform: transform } : null, g); }
  function rect(g, x, y, w, h, fill, extra) {
    return el('rect', merge({ x: x, y: y, width: w, height: h, fill: fill }, extra), g);
  }
  function circle(g, cx, cy, r, fill, extra) {
    return el('circle', merge({ cx: cx, cy: cy, r: r, fill: fill }, extra), g);
  }
  function ring(g, cx, cy, r, color, width, extra) {
    return el('circle', merge({ cx: cx, cy: cy, r: r, fill: 'none', stroke: color, 'stroke-width': width }, extra), g);
  }
  function stroke(g, x1, y1, x2, y2, color, width, extra) {
    return el('line', merge({
      x1: x1, y1: y1, x2: x2, y2: y2, stroke: color,
      'stroke-width': width, 'stroke-linecap': 'round',
    }, extra), g);
  }
  function along(pts, u) {
    var segs = [];
    var total = 0;
    for (var i = 1; i < pts.length; i++) {
      var d = Math.sqrt(Math.pow(pts[i][0] - pts[i - 1][0], 2) + Math.pow(pts[i][1] - pts[i - 1][1], 2));
      segs.push(d);
      total += d;
    }
    var target = clamp(u, 0, 1) * total;
    for (var j = 0; j < segs.length; j++) {
      if (target <= segs[j] || j === segs.length - 1) {
        var f = segs[j] > 0 ? clamp(target / segs[j], 0, 1) : 0;
        return {
          x: pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f,
          y: pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f,
          rot: Math.atan2(pts[j + 1][1] - pts[j][1], pts[j + 1][0] - pts[j][0]) * 180 / Math.PI,
        };
      }
      target -= segs[j];
    }
    return { x: pts[0][0], y: pts[0][1], rot: 0 };
  }

  // ---------------------------------------------------------------- 文案语义路由
  var ROUTES = [
    ['echo_close', /回到两只秒表|回到秒表|回到开头|首尾呼应|呼应|多问一句|收到了吗/],
    ['no_ranking', /排名|严重程度|不足以|排不出|格外严重|严重吗|排队/],
    ['review_slows_saves', /变慢|也可能减少|减少返工/],
    ['three_stages', /资料齐备|齐备|资料齐|齐了|三个阶段|客户获知|获知|按下第一只/],
    ['compare_axes', /同类业务|时期|条款风险/],
    ['headcount_left', /华为[^，。]*[零一二三四五六七八九十百千万两]+[零一二三四五六七八九十百千万两]*人/],
    ['headcount_right', /爱立信[^，。]*[零一二三四五六七八九十百千万两]+[零一二三四五六七八九十百千万两]*人/],
    ['headcount_not_measure', /员工|人员|人数|规模|万人|衡量|工牌|数数/],
    ['authorize_supervise', /授权|监管/],
    ['chain_shorten', /缩短|砍掉|审核人/],
    ['rep_office_close', /代表处|审结|决策链/],
    ['report_page', /年报|印刷页|翻到|这一页/],
    ['same_risk_compare', /同风险|同样的风险|风险比较/],
    ['review_gate', /复核|把关|审一遍|看一眼/],
    ['rework_loop', /返工|返了工|重来|退回/],
    ['chaser_noise', /催单|催办|催|噪音|回声/],
    ['outbox_stuck', /发件箱|卡住|堵住|发不出去/],
    ['contract_same_day', /同一天|同日|同时送到|一起送来|送来|续约|到期|哪一份/],
    ['terms_changed', /赔偿条款|改了|修改|核对/],
    ['notice_wait', /等通知|通知|客户|提醒|经办人/],
    ['done_claim', /办完/],
    ['signed_sheet', /字也签了|签了字|签完|签字/],
    ['decision_wait', /等决定|决定|拍板|多出来|算谁的/],
    ['two_watches', /两只秒表|两块表|秒表|等待/],
    ['blueprint_open', /公开材料|只用公开|合同|风险|回到|设想/],
  ];

  function matchLine(text) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < ROUTES.length; i++) {
      if (ROUTES[i][1].test(s)) return ROUTES[i][0];
    }
    return null;
  }

  function classifyLine(text) { return matchLine(text) || DEFAULT; }

  // 每个镜头的标注词表：第一项是主信息词，其后是补充词。
  // 近看镜头没有自己的词表，整份沿用它所顶替的那一镜，主信息因此不会被近看盖掉。
  var LABEL_WORDS = {
    two_watches: [['两只秒表', '秒表'], ['合同', '等待', '风险']],
    echo_close: [['秒表', '通知', '客户'], ['收到', '寄出']],
    blueprint_open: [['公开材料', '合同'], ['风险', '等待', '设想', '回到']],
    contract_same_day: [['同一天', '同日', '送来'], ['续约', '合同', '一份', '到期']],
    terms_changed: [['赔偿条款', '条款'], ['续约', '普通']],
    signed_sheet: [['字也签了', '签了', '签字'], ['合同', '左边', '这份']],
    decision_wait: [['等决定', '决定', '拍板', '时间', '多出来']],
    notice_wait: [['等通知', '通知', '客户', '提醒', '经办人']],
    outbox_stuck: [['发件箱'], ['卡住', '发不出去']],
    done_claim: [['办完', '办完了'], ['签字', '负责', '下回']],
    chaser_noise: [['催单', '催办', '催', '噪音']],
    review_gate: [['复核', '看一眼'], ['返工', '通过']],
    rework_loop: [['返工', '返了工', '重来']],
    same_risk_compare: [['同风险', '风险'], ['比较', '同类']],
    rep_office_close: [['代表处', '审结'], ['决策链', '审结']],
    chain_shorten: [['决策链', '审核人'], ['缩短', '砍掉', '快多少']],
    authorize_supervise: [['授权'], ['监管']],
    report_page: [['年报', '后面', '半句'], ['一句话', '翻到', '挺有意思']],
    headcount_not_measure: [['员工', '人员规模', '规模', '工牌', '人数'], ['衡量', '等候', '等待']],
    headcount_left: [['华为'], ['年底', '人']],
    headcount_right: [['爱立信'], ['人']],
    compare_axes: [['同类业务', '比较'], ['时期', '条款风险']],
    three_stages: [['第一只', '三个阶段', '阶段', '资料齐备', '齐备', '资料齐'], ['资料齐备', '齐备', '资料齐'], ['拍板'], ['获知', '客户']],
    review_slows_saves: [['复核', '变慢'], ['返工', '减少']],
    no_ranking: [['排名', '排不出', '严重', '排队'], ['严重程度', '材料']],
  };

  // 性质只看句面与段落状态，不看镜头：句面自述设想标演绎；引述年报内容或年报口径的人数标资料；
  // 其余是叙述者自己的判断，标评论。设想段从「想象 / 设想」那句起，到「回到…」或第一句年报引述为止。
  var NATURE_THOUGHT = /演绎|思想实验|设想|想象|假如|要是/;
  var NATURE_THOUGHT_OPEN = /想象|设想|思想实验/;
  var NATURE_THOUGHT_CLOSE = /回到|到此为止|不是设想/;
  var NATURE_SOURCE = /年报里|年报中|年报提到|年报说|年报显示|印刷页|公开材料|代表处|审结|决策链|授权|监管|员工|万人/;
  var NATURE_FIGURE = /约[零一二三四五六七八九十百千万两]+[零一二三四五六七八九十百千万两]*人/;

  function planNatures(lines) {
    var out = [];
    var inThought = false;
    var n = Array.isArray(lines) ? lines.length : 0;
    for (var i = 0; i < n; i++) {
      var s = typeof lines[i] === 'string' ? lines[i] : '';
      var kind;
      if (NATURE_THOUGHT.test(s)) {
        kind = '演绎';
        if (NATURE_THOUGHT_OPEN.test(s)) inThought = true;
      } else if (NATURE_SOURCE.test(s) || NATURE_FIGURE.test(s)) {
        kind = '资料';
        inThought = false;
      } else if (inThought) {
        kind = '演绎';
      } else {
        kind = '评论';
      }
      if (NATURE_THOUGHT_CLOSE.test(s)) inThought = false;
      out.push(kind);
    }
    return out;
  }

  // 相邻两镜撞车时换成的近看镜头：表盘、表冠、擒纵齿轮、信封封口。
  var CLOSEUP = {
    two_watches: 'closeup_dial', blueprint_open: 'closeup_dial',
    contract_same_day: 'closeup_envelope', terms_changed: 'closeup_envelope',
    decision_wait: 'closeup_dial', notice_wait: 'closeup_envelope',
    outbox_stuck: 'closeup_gear', chaser_noise: 'closeup_envelope',
    review_gate: 'closeup_gear', rework_loop: 'closeup_gear',
    same_risk_compare: 'closeup_dial', rep_office_close: 'closeup_gear',
    authorize_supervise: 'closeup_gear', headcount_not_measure: 'closeup_crown',
    compare_axes: 'closeup_dial', three_stages: 'closeup_crown',
    review_slows_saves: 'closeup_gear', no_ranking: 'closeup_crown',
    signed_sheet: 'closeup_envelope', done_claim: 'closeup_gear',
    report_page: 'closeup_crown', chain_shorten: 'closeup_gear',
    headcount_left: 'closeup_crown', headcount_right: 'closeup_dial',
    echo_close: 'closeup_dial',
    closeup_dial: 'closeup_crown', closeup_crown: 'closeup_gear',
    closeup_gear: 'closeup_envelope', closeup_envelope: 'closeup_dial',
  };
  var ROTATION = ['closeup_dial', 'closeup_crown', 'closeup_gear', 'closeup_envelope'];

  function nextClose(m) {
    for (var i = 0; i < ROTATION.length; i++) {
      if (ROTATION[i] === m) return ROTATION[(i + 1) % ROTATION.length];
    }
    return ROTATION[0];
  }

  // 逐句路由后按前后语境回退，保证相邻两镜绝不重复，并记下每一镜替谁说话。
  function planShots(lines) {
    var raw = (Array.isArray(lines) ? lines : []).map(function (t) { return matchLine(t); });
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var prev = out.length ? out[out.length - 1].motif : null;
      var m = raw[i];
      var origin = m;
      var last = i === raw.length - 1;
      if (!m) {
        var next = null;
        for (var j = i + 1; j < raw.length; j++) { if (raw[j]) { next = raw[j]; break; } }
        origin = next || (out.length ? out[out.length - 1].origin : null) || DEFAULT;
        // 末句未命中：回到开场的两只秒表，首尾呼应。
        if (last && raw.length > 1 && prev !== 'echo_close') {
          m = 'echo_close';
        } else {
          m = CLOSEUP[origin] || DEFAULT;
        }
      }
      if (prev && m === prev) {
        var sub = CLOSEUP[m] || DEFAULT;
        m = (sub === prev) ? nextClose(sub) : sub;
      }
      out.push({ motif: m, origin: origin, matched: !!raw[i] });
    }
    return out;
  }

  function planMotifs(lines) {
    return planShots(lines).map(function (s) { return s.motif; });
  }

  // 镜头里第 i 处标注统一取词表第 i 槽，词表因此是唯一词源，近看也就能把主镜头的词整份带上。
  function slot(c, i) {
    var spec = LABEL_WORDS[c.motif] || LABEL_WORDS[c.origin] || LABEL_WORDS[DEFAULT];
    return spec[i] || [];
  }

  // 只取文案里真实出现的词；一个都没有就返回 null，画面上就一个标注都不画。
  function pick(text, words) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < words.length; i++) {
      if (s.indexOf(words[i]) >= 0) return words[i];
    }
    return null;
  }

  // ---------------------------------------------------------------- 共用构件
  function blueprintField(st, u) {
    rect(st, 0, 0, WIDTH, ART_BOTTOM, PALETTE.blueprint);
    var shift = (u * 46) % 46;
    for (var x = shift; x < WIDTH; x += 46) {
      stroke(st, x, 0, x, ART_BOTTOM, PALETTE.gridFine, 1.2, { opacity: 0.55 });
    }
    for (var y = 0; y < ART_BOTTOM; y += 46) {
      stroke(st, 0, y, WIDTH, y, PALETTE.gridFine, 1.2, { opacity: 0.55 });
    }
    for (var gx = 0; gx < WIDTH; gx += 230) {
      stroke(st, gx, 0, gx, ART_BOTTOM, PALETTE.grid, 2, { opacity: 0.5 });
    }
    for (var gy = 0; gy < ART_BOTTOM; gy += 230) {
      stroke(st, 0, gy, WIDTH, gy, PALETTE.grid, 2, { opacity: 0.5 });
    }
  }

  function hand(s, cx, cy, len, deg, color, w) {
    var a = (deg - 90) * Math.PI / 180;
    stroke(s, cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, color, w);
  }

  // 象牙机械秒表：钢壳、象牙盘、六十格刻度、小秒盘、琥珀指针。盘上不写任何数字。
  function watch(g, cx, cy, r, u, o) {
    o = o || {};
    var s = group(g, 'translate(' + cx + ' ' + cy + ')');
    rect(s, -r * 0.11, -r * 1.32, r * 0.22, r * 0.16, PALETTE.steel);
    rect(s, -r * 0.16, -r * 1.42, r * 0.32, r * 0.12, PALETTE.steelDeep);
    rect(s, r * 0.86, -r * 1.05, r * 0.16, r * 0.12, PALETTE.steel);
    circle(s, 0, 0, r * 1.12, PALETTE.steelDeep);
    circle(s, 0, 0, r * 1.05, PALETTE.steel);
    circle(s, 0, 0, r * 0.98, PALETTE.ivoryDeep);
    circle(s, 0, 0, r * 0.94, PALETTE.ivory);
    ring(s, 0, 0, r * 0.90, PALETTE.ivoryShade, r * 0.03);
    for (var i = 0; i < 60; i++) {
      var a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      var long = i % 5 === 0;
      var r0 = r * (long ? 0.72 : 0.80);
      var r1 = r * 0.88;
      stroke(s, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1,
        long ? PALETTE.ink : PALETTE.ivoryDeep, long ? r * 0.035 : r * 0.018);
    }
    circle(s, 0, r * 0.42, r * 0.22, PALETTE.ivoryShade);
    ring(s, 0, r * 0.42, r * 0.22, PALETTE.ivoryDeep, r * 0.02);
    for (var k = 0; k < 12; k++) {
      var b = (k / 12) * Math.PI * 2 - Math.PI / 2;
      stroke(s, Math.cos(b) * r * 0.15, r * 0.42 + Math.sin(b) * r * 0.15,
        Math.cos(b) * r * 0.20, r * 0.42 + Math.sin(b) * r * 0.20, PALETTE.ivoryDeep, r * 0.014);
    }
    var sub0 = o.sub0 === undefined ? 0 : o.sub0;
    var sub1 = o.sub1 === undefined ? 360 : o.sub1;
    hand(s, 0, r * 0.42, r * 0.18, sub0 + (sub1 - sub0) * u, PALETTE.amberDeep, r * 0.02);
    var a0 = o.from === undefined ? 0 : o.from;
    var a1 = o.to === undefined ? 360 : o.to;
    hand(s, 0, 0, r * 0.78, a0 + (a1 - a0) * u, PALETTE.amber, r * 0.035);
    circle(s, 0, 0, r * 0.07, PALETTE.amberDeep);
    circle(s, 0, 0, r * 0.035, PALETTE.ink);
    return s;
  }

  // 朱红信封：封口三角随 open 抬起，火漆跟着走。
  function envelope(g, cx, cy, w, h, rot, open) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    var lift = (open || 0) * h * 0.5;
    rect(s, -w / 2 + 8, -h / 2 + 10, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.vermilion);
    rect(s, -w / 2, -h / 2, w, 8, PALETTE.vermilionDeep);
    var flap = group(s, 'translate(0 ' + (-h / 2) + ')');
    el('path', {
      d: 'M ' + (-w / 2) + ' 0 L 0 ' + (h * 0.52 - lift).toFixed(2) + ' L ' + (w / 2) + ' 0 Z',
      fill: PALETTE.vermilionDeep,
    }, flap);
    var seal = Math.min(w, h) * 0.11;
    circle(s, 0, h * 0.06 - lift * 0.5, seal, PALETTE.amber);
    circle(s, 0, h * 0.06 - lift * 0.5, seal * 0.55, PALETTE.amberDeep);
    return s;
  }

  // 合同纸：象牙纸面上一行行墨线随 u 长出来；amber 为真时末行改用琥珀笔迹。
  function sheet(g, cx, cy, w, h, rot, u, amber) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    rect(s, -w / 2 + 6, -h / 2 + 8, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.ivory);
    rect(s, -w / 2, -h / 2, w, 8, PALETTE.ivoryShade);
    var n = 6;
    for (var i = 0; i < n; i++) {
      var y = -h / 2 + 26 + i * ((h - 46) / n);
      var grow = ease(clamp(u * 1.6 - i * 0.12, 0, 1));
      if (grow <= 0) continue;
      stroke(s, -w / 2 + 14, y, -w / 2 + 14 + (w - 28) * grow, y, PALETTE.ivoryDeep, 3, { opacity: 0.85 });
    }
    if (amber) {
      var g2 = ease(clamp(u * 1.4 - 0.3, 0, 1));
      if (g2 > 0) stroke(s, -w / 2 + 14, h / 2 - 34, -w / 2 + 14 + (w - 28) * g2, h / 2 - 34, PALETTE.amber, 5);
    }
    return s;
  }

  // 晒图线稿：一圈矩形随 grow 画出来。
  function outlineRect(g, x, y, w, h, grow, color, sw) {
    var p = clamp(grow, 0, 1);
    if (p <= 0) return;
    stroke(g, x, y, x + w * p, y, color, sw);
    if (p > 0.25) stroke(g, x + w, y, x + w, y + h * clamp((p - 0.25) / 0.25, 0, 1), color, sw);
    if (p > 0.5) stroke(g, x + w, y + h, x + w - w * clamp((p - 0.5) / 0.25, 0, 1), y + h, color, sw);
    if (p > 0.75) stroke(g, x, y + h, x, y + h - h * clamp((p - 0.75) / 0.25, 0, 1), color, sw);
  }

  // 齿轮：外圈带齿，随 rot 转动。
  function gear(g, cx, cy, r, teeth, rot, color) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + rot.toFixed(2) + ')');
    var d = '';
    for (var i = 0; i < teeth; i++) {
      var a0 = (i / teeth) * Math.PI * 2;
      var a1 = ((i + 0.5) / teeth) * Math.PI * 2;
      d += (i === 0 ? 'M ' : ' L ') + (Math.cos(a0) * r * 1.18).toFixed(2) + ' ' + (Math.sin(a0) * r * 1.18).toFixed(2);
      d += ' L ' + (Math.cos(a1) * r * 0.92).toFixed(2) + ' ' + (Math.sin(a1) * r * 0.92).toFixed(2);
    }
    el('path', { d: d + ' Z', fill: color }, s);
    circle(s, 0, 0, r * 0.55, PALETTE.blueprint);
    circle(s, 0, 0, r * 0.18, color);
    return s;
  }

  // 文案里真实出现的词；同一帧不重复落同一个词，避免叠字。
  function label(c, g, x, y, text, size, fill) {
    if (!text || c.used[text]) return null;
    c.used[text] = true;
    var node = el('text', {
      x: x, y: y, 'text-anchor': 'middle', 'font-size': size || 52,
      'font-family': FONT, fill: fill || PALETTE.ivory,
    }, g);
    node.textContent = text;
    return node;
  }

  // 近看镜头：把所替镜头的那份词表整份叠在左侧留白处，一个词都不丢。
  function drawStacked(c, g, origin) {
    var spec = LABEL_WORDS[origin] || LABEL_WORDS[DEFAULT];
    for (var i = 0; i < spec.length; i++) {
      var count = c.text.match(/约[零一二三四五六七八九十百千万]+人/);
      var head = origin === 'headcount_left' || origin === 'headcount_right';
      label(c, g, 300, 200 + i * 80, head && count && i === 1 ? count[0] : pick(c.text, spec[i]), 48, PALETTE.ivory);
    }
  }

  function mark(g, kind) {
    var t = el('text', {
      x: WIDTH - 72, y: 82, 'text-anchor': 'end', 'font-size': MARK_SIZE,
      'font-family': FONT, fill: PALETTE.ivory, opacity: 0.95,
    }, g);
    t.textContent = kind;
    rect(g, WIDTH - 72 - 96, 103, 96, 5, PALETTE.amber);
  }

  // 工牌簇：一排排小人影，lit 决定这一簇是否点亮。
  function badgeCluster(g, cx, cy, cols, rows, u, lit) {
    for (var r = 0; r < rows; r++) {
      for (var i = 0; i < cols; i++) {
        var appear = ease(clamp(u * 1.6 - (r * cols + i) * 0.02, 0, 1));
        if (appear <= 0) continue;
        var x = cx - (cols - 1) * 33 + i * 66;
        var y = cy - (rows - 1) * 39 + r * 78;
        circle(g, x, y, 14 * appear, PALETTE.ivory, { opacity: lit });
        rect(g, x - 14 * appear, y + 18, 28 * appear, 40 * appear, PALETTE.ivory, { opacity: 0.85 * lit });
      }
    }
  }

  // 天平：左盘密、右盘疏，句面点名哪一侧，哪一侧就沉下去；不落任何数字，也不暗示精确比例。
  function balanceShot(st, g, u, c, side) {
    blueprintField(st, u);
    var tilt = (side === 0 ? -1 : 1) * 8 * ease(u);
    stroke(g, 960, 300, 960, 640, PALETTE.steel, 8);
    rect(g, 860, 640, 200, 14, PALETTE.steel);
    var beam = group(g, 'translate(960 300) rotate(' + tilt.toFixed(2) + ')');
    stroke(beam, -520, 0, 520, 0, PALETTE.ivory, 6);
    stroke(beam, -520, 0, -520, 130, PALETTE.ivory, 4, { opacity: 0.7 });
    stroke(beam, 520, 0, 520, 130, PALETTE.ivory, 4, { opacity: 0.7 });
    rect(beam, -720, 130, 400, 10, PALETTE.steel);
    rect(beam, 320, 130, 400, 10, PALETTE.steel);
    badgeCluster(beam, -520, 20, 6, 2, u, side === 0 ? 1 : 0.32);
    badgeCluster(beam, 520, 20, 3, 2, u, side === 1 ? 1 : 0.32);
    label(c, g, side === 0 ? 440 : 1480, 790, pick(c.text, c.words), 48, PALETTE.ivory);
    label(c, g, 960, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
  }

  // ---------------------------------------------------------------- 29 个镜头
  var MOTIFS = {
    // 开场与呼应：两只秒表夹着一份合同，指针一快一慢
    two_watches: function (st, g, u, c) {
      blueprintField(st, u);
      var far = c.echo ? 0.72 : 0.16;
      var far2 = c.echo ? 0.46 : 0.10;
      watch(g, 620, 440, 230, u, { from: 0, to: 360 * far, sub0: 0, sub1: 360 * (c.echo ? 3 : 1) });
      watch(g, 1300, 440, 230, u, { from: 0, to: 360 * far2, sub0: 0, sub1: 360 * (c.echo ? 2 : 1) });
      sheet(g, 960, 440, 150, 230, 0, u, false);
      label(c, g, 620, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1300, 790, pick(c.text, ['合同', '等待', '风险']), 48, PALETTE.ivory);
    },
    // 末镜呼应：同一构图，指针已走远，合同换成了寄出的朱红信封
    echo_close: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 620, 440, 230, u, { from: 0, to: 360 * 0.72, sub0: 0, sub1: 360 * 3 });
      watch(g, 1300, 440, 230, u, { from: 0, to: 360 * 0.46, sub0: 0, sub1: 360 * 2 });
      envelope(g, 960 + ease(u) * 90, 440, 200, 130, -4, ease(u));
      label(c, g, 620, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 晒图线稿：一份合同与两只秒表的轮廓随 u 画出来
    blueprint_open: function (st, g, u, c) {
      blueprintField(st, u);
      var grow = ease(u);
      outlineRect(g, 860, 250, 200, 320, grow, PALETTE.ivory, 3);
      for (var i = 0; i < 5; i++) {
        var y = 300 + i * 52;
        var seg = ease(clamp(grow * 1.5 - i * 0.12, 0, 1));
        if (seg > 0) stroke(g, 886, y, 886 + 148 * seg, y, PALETTE.ivory, 3, { opacity: 0.75 });
      }
      ring(g, 560, 440, 210, PALETTE.ivory, 3, { opacity: 0.25 + 0.6 * grow });
      ring(g, 1360, 440, 210, PALETTE.ivory, 3, { opacity: 0.25 + 0.6 * grow });
      stroke(g, 770, 440, 770 + 380 * grow, 440, PALETTE.amber, 4, { opacity: 0.9 });
      label(c, g, 560, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1360, 760, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 同一天送到：一条竖线，两只朱红信封从两侧同时滑到线上
    contract_same_day: function (st, g, u, c) {
      blueprintField(st, u);
      var arrive = ease(clamp(u * 1.4, 0, 1));
      stroke(g, 960, 150, 960, 720, PALETTE.amber, 3, { opacity: 0.55 });
      envelope(g, 960 - 520 * (1 - arrive), 380, 300, 200, -6, clamp(u * 1.6 - 0.5, 0, 1));
      envelope(g, 960 + 520 * (1 - arrive), 560, 300, 200, 5, clamp(u * 1.6 - 0.5, 0, 1));
      label(c, g, 480, 780, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1440, 780, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 改了赔偿条款：一份干净，一份有一行被划掉又重写
    terms_changed: function (st, g, u, c) {
      blueprintField(st, u);
      sheet(g, 620, 430, 380, 500, -3, u, false);
      sheet(g, 1300, 430, 380, 500, 3, u, true);
      var strike = ease(clamp(u * 1.5, 0, 1));
      if (strike > 0) stroke(g, 1150, 300, 1150 + 300 * strike, 300, PALETTE.vermilion, 5);
      var rewrite = ease(clamp(u * 1.5 - 0.4, 0, 1));
      if (rewrite > 0) stroke(g, 1150, 340, 1150 + 300 * rewrite, 340, PALETTE.amber, 6);
      label(c, g, 620, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1300, 760, pick(c.text, ['续约', '普通']), 48, PALETTE.ivory);
    },
    // 等决定：左表放大，指针一圈圈走；合同摊开不动
    decision_wait: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 700, 440, 300, u, { from: 0, to: 360 * 0.55, sub0: 0, sub1: 360 * 2 });
      sheet(g, 1420, 430, 340, 460, 2, u, false);
      label(c, g, 1420, 760, pick(c.text, c.words), 48, PALETTE.ivory);
    },
    // 等通知：右表放大，朱红信封在出口排着队往前挪
    notice_wait: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 1220, 440, 300, u, { from: 0, to: 360 * 0.4, sub0: 0, sub1: 360 * 2 });
      for (var i = 0; i < 3; i++) {
        var p = ease(clamp(u * 1.3 - i * 0.2, 0, 1));
        envelope(g, 260 + i * 130 + 60 * p, 430 - i * 30, 200, 130, -4 + i * 3, p * 0.6);
      }
      label(c, g, 420, 760, pick(c.text, c.words), 48, PALETTE.ivory);
    },
    // 发件箱卡住：信封卡在出口，齿轮只抖不转，另一只表照走
    outbox_stuck: function (st, g, u, c) {
      blueprintField(st, u);
      outlineRect(g, 420, 250, 460, 360, 1, PALETTE.ivory, 4);
      stroke(g, 420, 430, 880, 430, PALETTE.ivory, 2, { opacity: 0.4 });
      var shake = Math.sin(u * 40) * 6;
      envelope(g, 900 + shake, 430, 220, 150, -8, 0.15);
      gear(g, 1180, 250, 80, 12, Math.sin(u * 30) * 5, PALETTE.ivoryDeep);
      gear(g, 1330, 250, 62, 10, -Math.sin(u * 30) * 6, PALETTE.steel);
      watch(g, 1500, 620, 160, u, { from: 0, to: 360 * 0.5, sub0: 0, sub1: 360 });
      label(c, g, 650, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1180, 760, pick(c.text, ['卡住', '发不出去']), 48, PALETTE.ivory);
    },
    // 催单噪音：一圈小信封绕着表盘转
    chaser_noise: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 960, 440, 260, u, { from: 0, to: 360 * 0.5, sub0: 0, sub1: 360 * 2 });
      for (var i = 0; i < 8; i++) {
        var a = (i / 8) * Math.PI * 2 + u * Math.PI * 2;
        envelope(g, 960 + Math.cos(a) * 400, 440 + Math.sin(a) * 220, 110, 72, a * 180 / Math.PI * 0.3, 0.2);
      }
      label(c, g, 960, 800, pick(c.text, c.words), 48, PALETTE.ivory);
    },
    // 复核：一道闸线，一份稿子被拦回，一份通过
    review_gate: function (st, g, u, c) {
      blueprintField(st, u);
      stroke(g, 1100, 160, 1100, 700, PALETTE.amber, 5);
      var a = ease(clamp(u * 1.5, 0, 1));
      var back = ease(clamp(u * 1.5 - 0.55, 0, 1));
      sheet(g, 520 + 460 * a - 240 * back, 360, 260, 340, -3, u, false);
      var b = ease(clamp(u * 1.5 - 0.2, 0, 1));
      sheet(g, 700 + 700 * b, 560, 260, 340, 3, u, false);
      label(c, g, 520, 780, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1420, 780, pick(c.text, ['返工', '通过']), 48, PALETTE.ivory);
    },
    // 返工：一份稿子绕一圈回到原处
    rework_loop: function (st, g, u, c) {
      blueprintField(st, u);
      var pts = [[420, 430], [760, 230], [1180, 230], [1500, 430], [1180, 600], [760, 600], [420, 430]];
      for (var i = 0; i < pts.length - 1; i++) {
        stroke(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], PALETTE.ivory, 3, { opacity: 0.45 });
      }
      var at = along(pts, u);
      sheet(g, at.x, at.y, 200, 260, at.rot * 0.2, u, false);
      label(c, g, 960, 820, pick(c.text, c.words), 48, PALETTE.ivory);
    },
    // 同风险比较：两列条款行，同一行被圈出来对齐
    same_risk_compare: function (st, g, u, c) {
      blueprintField(st, u);
      for (var col = 0; col < 2; col++) {
        var x0 = 520 + col * 620;
        for (var i = 0; i < 6; i++) {
          var y = 230 + i * 78;
          var grow = ease(clamp(u * 1.4 - i * 0.1, 0, 1));
          if (grow <= 0) continue;
          stroke(g, x0, y, x0 + 320 * grow, y, PALETTE.ivory, 4, { opacity: 0.8 });
        }
      }
      var ringGrow = ease(clamp(u * 1.6 - 0.4, 0, 1));
      if (ringGrow > 0) {
        ring(g, 680, 464, 60 + 40 * ringGrow, PALETTE.amber, 5, { opacity: ringGrow });
        ring(g, 1300, 464, 60 + 40 * ringGrow, PALETTE.amber, 5, { opacity: ringGrow });
      }
      label(c, g, 680, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1300, 760, pick(c.text, ['比较', '同类']), 48, PALETTE.ivory);
    },
    // 代表处审结：一环扣一环的决策链，最后一环在代表处收束
    rep_office_close: function (st, g, u, c) {
      blueprintField(st, u);
      var n = 5;
      for (var i = 0; i < n; i++) {
        var x = 380 + i * 290;
        var grow = ease(clamp(u * 1.5 - i * 0.15, 0, 1));
        if (grow <= 0) continue;
        ring(g, x, 430, 70, PALETTE.ivory, 10, { opacity: 0.55 + 0.45 * grow });
        if (i < n - 1) stroke(g, x + 70, 430, x + 70 + 150 * grow, 430, PALETTE.ivory, 9, { opacity: 0.92 });
      }
      var close = ease(clamp(u * 1.5 - 0.6, 0, 1));
      if (close > 0) circle(g, 380 + (n - 1) * 290, 430, 46 * close, PALETTE.amber);
      label(c, g, 960, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1540, 760, pick(c.text, ['决策链', '审结']), 48, PALETTE.ivory);
    },
    // 向前方授权同时加强监管：一支箭头伸出去，同时被一圈监管线框住
    authorize_supervise: function (st, g, u, c) {
      blueprintField(st, u);
      var reach = ease(u);
      stroke(g, 420, 430, 420 + 900 * reach, 430, PALETTE.amber, 6);
      if (reach > 0.1) {
        var hx = 420 + 900 * reach;
        stroke(g, hx, 430, hx - 40, 400, PALETTE.amber, 6);
        stroke(g, hx, 430, hx - 40, 460, PALETTE.amber, 6);
      }
      var guard = ease(clamp(u * 1.4 - 0.2, 0, 1));
      ring(g, 1320, 430, 190, PALETTE.ivory, 4, { opacity: 0.3 + 0.6 * guard });
      ring(g, 1320, 430, 230, PALETTE.ivory, 3, { opacity: 0.2 + 0.5 * guard });
      label(c, g, 620, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1320, 760, pick(c.text, ['监管']), 48, PALETTE.ivory);
    },
    // 人员规模不能衡量等候：一排排人影，秒表不因人影多少而变
    headcount_not_measure: function (st, g, u, c) {
      blueprintField(st, u);
      for (var r = 0; r < 4; r++) {
        for (var i = 0; i < 12; i++) {
          var appear = ease(clamp(u * 1.6 - (r * 12 + i) * 0.02, 0, 1));
          if (appear <= 0) continue;
          var x = 260 + i * 62;
          var y = 250 + r * 110;
          circle(g, x, y, 16 * appear, PALETTE.ivory);
          rect(g, x - 16 * appear, y + 20, 32 * appear, 46 * appear, PALETTE.ivory, { opacity: 0.85 });
        }
      }
      watch(g, 1500, 440, 220, u, { from: 0, to: 360 * 0.5, sub0: 0, sub1: 360 });
      label(c, g, 600, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1500, 790, pick(c.text, ['衡量', '等候', '等待']), 48, PALETTE.ivory);
    },
    // 比较同类业务、条款风险与时期：三条轴各自推进
    compare_axes: function (st, g, u, c) {
      blueprintField(st, u);
      var ys = [300, 440, 580];
      for (var i = 0; i < 3; i++) {
        var y = ys[i];
        var grow = ease(clamp(u * 1.4 - i * 0.15, 0, 1));
        if (grow <= 0) continue;
        stroke(g, 420, y, 420 + 1080 * grow, y, PALETTE.ivory, 3, { opacity: 0.7 });
        var mx = 420 + 1080 * ease(clamp(u * 1.6 - i * 0.2, 0, 1)) * (0.35 + 0.2 * i);
        circle(g, mx, y, 14, PALETTE.amber);
      }
      label(c, g, 960, 760, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1500, 760, pick(c.text, ['时期', '条款风险']), 48, PALETTE.ivory);
    },
    // 测从资料齐备到拍板，再到客户获知：三个节点依次点亮
    three_stages: function (st, g, u, c) {
      blueprintField(st, u);
      stroke(g, 380, 430, 1540, 430, PALETTE.ivory, 4, { opacity: 0.6 });
      var xs = [520, 960, 1400];
      for (var i = 0; i < 3; i++) {
        var lit = ease(clamp(u * 1.5 - i * 0.3, 0, 1));
        circle(g, xs[i], 430, 26, PALETTE.blueprint);
        ring(g, xs[i], 430, 26, PALETTE.ivory, 4);
        if (lit > 0) circle(g, xs[i], 430, 26 * lit, PALETTE.amber);
      }
      label(c, g, 520, 620, pick(c.text, slot(c, 1)), 44, PALETTE.ivory);
      label(c, g, 960, 620, pick(c.text, ['拍板']), 44, PALETTE.ivory);
      label(c, g, 1400, 620, pick(c.text, ['获知', '客户']), 44, PALETTE.ivory);
      label(c, g, 960, 780, pick(c.text, c.words), 48, PALETTE.ivory);
    },
    // 复核变慢也可能减少返工：表慢了一点，返工的折线被压平
    review_slows_saves: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 520, 430, 250, u, { from: 0, to: 360 * 0.28, sub0: 0, sub1: 360 });
      var flat = ease(u);
      var pts = [];
      for (var i = 0; i <= 8; i++) {
        var amp = 150 * (1 - flat * 0.8);
        pts.push([900 + i * 105, 430 + (i % 2 === 0 ? -amp : amp)]);
      }
      for (var j = 0; j < pts.length - 1; j++) {
        stroke(g, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1], PALETTE.vermilion, 5, { opacity: 0.85 });
      }
      label(c, g, 520, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1300, 790, pick(c.text, ['返工', '减少']), 48, PALETTE.ivory);
    },
    // 材料不足以按严重程度排名：三个台座空着，刻度不落位
    no_ranking: function (st, g, u, c) {
      blueprintField(st, u);
      var xs = [560, 960, 1360];
      var hs = [200, 300, 150];
      for (var i = 0; i < 3; i++) {
        var grow = ease(clamp(u * 1.4 - i * 0.15, 0, 1));
        if (grow <= 0) continue;
        rect(g, xs[i] - 110, 640 - hs[i] * grow, 220, hs[i] * grow, PALETTE.ivory, { opacity: 0.18 });
        outlineRect(g, xs[i] - 110, 640 - hs[i] * grow, 220, hs[i] * grow, 1, PALETTE.ivory, 3);
      }
      stroke(g, 380, 640, 1540, 640, PALETTE.ivory, 3, { opacity: 0.6 });
      var wander = 380 + 1160 * (0.5 + 0.5 * Math.sin(u * Math.PI * 2));
      stroke(g, wander, 660, wander, 700, PALETTE.amber, 5);
      label(c, g, 560, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1360, 790, pick(c.text, ['严重程度', '材料']), 48, PALETTE.ivory);
    },
    // 签字：一份合同摊开，末行签出琥珀笔迹，旁边一只表照走
    signed_sheet: function (st, g, u, c) {
      blueprintField(st, u);
      sheet(g, 720, 420, 440, 540, -2, u, false);
      var sign = ease(clamp(u * 1.5 - 0.3, 0, 1));
      if (sign > 0) {
        var prev = null;
        for (var i = 0; i <= 14; i++) {
          var p = i / 14;
          if (p > sign) break;
          var x = 560 + 300 * p;
          var y = 640 + Math.sin(p * Math.PI * 3) * 18;
          if (prev) stroke(g, prev[0], prev[1], x, y, PALETTE.amber, 5);
          prev = [x, y];
        }
      }
      watch(g, 1420, 420, 210, u, { from: 0, to: 360 * 0.45, sub0: 0, sub1: 360 * 2 });
      label(c, g, 720, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1420, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 办完：一份合同盖上琥珀印，旁边一只表照走
    done_claim: function (st, g, u, c) {
      blueprintField(st, u);
      sheet(g, 600, 420, 400, 520, -3, u, false);
      var stamp = ease(clamp(u * 1.6 - 0.3, 0, 1));
      ring(g, 1180, 400, 130, PALETTE.amber, 8, { opacity: 0.3 + 0.65 * stamp });
      if (stamp > 0) ring(g, 1180, 400, 130 * (1.3 - 0.3 * stamp), PALETTE.amber, 4, { opacity: stamp });
      watch(g, 1580, 560, 150, u, { from: 0, to: 360 * 0.5, sub0: 0, sub1: 360 });
      label(c, g, 600, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1180, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 年报印刷页：一页纸上的句子随 u 一行行长出来，右上角一只小表
    report_page: function (st, g, u, c) {
      blueprintField(st, u);
      var pg = group(g, 'translate(820 430) rotate(-1)');
      rect(pg, -330 + 8, -300 + 10, 660, 600, PALETTE.shadow);
      rect(pg, -330, -300, 660, 600, PALETTE.ivory);
      rect(pg, -330, -300, 660, 10, PALETTE.ivoryShade);
      for (var i = 0; i < 9; i++) {
        var y = -246 + i * 58;
        var grow = ease(clamp(u * 1.7 - i * 0.09, 0, 1));
        if (grow <= 0) continue;
        var w = i % 4 === 3 ? 320 : 560;
        stroke(pg, -280, y, -280 + w * grow, y, PALETTE.ivoryDeep, 4, { opacity: 0.85 });
      }
      var hl = ease(clamp(u * 1.6 - 0.5, 0, 1));
      if (hl > 0) stroke(pg, -280, -246 + 3 * 58, -280 + 560 * hl, -246 + 3 * 58, PALETTE.amber, 6);
      watch(g, 1520, 420, 170, u, { from: 0, to: 360 * 0.5, sub0: 0, sub1: 360 });
      label(c, g, 620, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1520, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 缩短决策链：五个环节里中间一环被划掉，两端向中间靠拢
    chain_shorten: function (st, g, u, c) {
      blueprintField(st, u);
      var cut = ease(clamp(u * 1.5, 0, 1));
      var shift = 140 * cut;
      var xs = [400, 680, 960, 1240 - shift, 1520 - shift];
      for (var i = 0; i < 5; i++) {
        var x = xs[i];
        var gone = i === 2 ? cut : 0;
        if (gone > 0.98) continue;
        var show = ease(clamp(u * 1.6 - i * 0.1, 0, 1));
        ring(g, x, 430, 70, PALETTE.ivory, 10, { opacity: (0.55 + 0.45 * show) * (1 - gone) });
        if (i < 4) stroke(g, x + 70, 430, x + 210, 430, PALETTE.ivory, 9, { opacity: 0.92 * (1 - gone) });
      }
      if (cut > 0.02) {
        stroke(g, 900, 370, 900 + 120 * cut, 490, PALETTE.vermilion, 16, { opacity: cut });
        stroke(g, 1020, 370, 1020 - 120 * cut, 490, PALETTE.vermilion, 16, { opacity: cut });
      }
      label(c, g, 540, 790, pick(c.text, c.words), 48, PALETTE.ivory);
      label(c, g, 1270, 790, pick(c.text, slot(c, 1)), 48, PALETTE.ivory);
    },
    // 华为的人数：天平左盘点亮并下沉
    headcount_left: function (st, g, u, c) { balanceShot(st, g, u, c, 0); },
    // 爱立信的人数：天平右盘点亮并下沉
    headcount_right: function (st, g, u, c) { balanceShot(st, g, u, c, 1); },
    // 近看表盘：刻度与琥珀指针
    closeup_dial: function (st, g, u, c) {
      blueprintField(st, u);
      watch(g, 960, 460, 320, u, { from: 0, to: 360 * 0.6, sub0: 0, sub1: 360 * 2 });
      drawStacked(c, g, c.origin);
    },
    // 近看表冠：按钮被按下去又弹回来
    closeup_crown: function (st, g, u, c) {
      blueprintField(st, u);
      var press = 0.5 - 0.5 * Math.cos(u * Math.PI * 4);
      rect(g, 830, 96 + 46 * press, 260, 60, PALETTE.steel);
      rect(g, 790, 140 + 46 * press, 340, 90, PALETTE.steelDeep);
      rect(g, 880, 230, 160, 60, PALETTE.steelDeep);
      circle(g, 960, 590, 260, PALETTE.steelDeep);
      circle(g, 960, 590, 244, PALETTE.steel);
      circle(g, 960, 590, 230, PALETTE.ivory);
      for (var i = 0; i < 60; i++) {
        var a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        var long = i % 5 === 0;
        var r0 = long ? 172 : 190;
        var r1 = 208;
        stroke(g, 960 + Math.cos(a) * r0, 590 + Math.sin(a) * r0,
          960 + Math.cos(a) * r1, 590 + Math.sin(a) * r1,
          long ? PALETTE.ink : PALETTE.ivoryDeep, long ? 8 : 4);
      }
      hand(g, 960, 590, 180, 360 * 0.4 * u, PALETTE.amber, 10);
      circle(g, 960, 590, 16, PALETTE.amberDeep);
      drawStacked(c, g, c.origin);
    },
    // 近看擒纵齿轮：三只齿轮咬合转动
    closeup_gear: function (st, g, u, c) {
      blueprintField(st, u);
      var rot = u * 360;
      gear(g, 700, 440, 180, 16, rot, PALETTE.ivoryDeep);
      gear(g, 1150, 440, 130, 12, -rot * 1.4, PALETTE.steel);
      gear(g, 1420, 620, 90, 9, rot * 2, PALETTE.amber);
      drawStacked(c, g, c.origin);
    },
    // 近看信封封口：封口抬起，火漆跟着走
    closeup_envelope: function (st, g, u, c) {
      blueprintField(st, u);
      envelope(g, 960, 470, 900, 560, -2, ease(u));
      drawStacked(c, g, c.origin);
    },
  };

  // A handoff is one event seen on two clocks. The dial angles are illustrative.
  function contractDetail(st,g,text,u) {
    var pair=/两份合同|先翻哪一份|照旧续约|刚才是个设想/.test(text);
    var row=/摆一排/.test(text);
    var rank=/排不出|格外严重|拿人数排队/.test(text);
    var count=text.match(/(华为|爱立信)约([零一二三四五六七八九十百千万]+人)/);
    if (!(pair||row||rank||count||/哪份合同返了工/.test(text))) return false;
    blueprintField(st,u);
    var k=ease(u), c={used:{}};
    if (count) {
      var x=count[1]==='华为'?570:1350;
      rect(g,x-265,190,530,488,PALETTE.ivory);
      rect(g,x-63,161,126,52,PALETTE.amber);
      circle(g,x,329,62,PALETTE.steelDeep);
      rect(g,x-103,406,206,55,PALETTE.steelDeep);
      label(c,g,x,570,count[1],74,PALETTE.ink);
      stroke(g,x-180,620,x-180+360*k,620,PALETTE.vermilion,10);
      label(c,g,1920-x,468,'约'+count[2],78);
    } else if(rank){
      if (/排不出/.test(text)) sheet(g,526,422,332,440,-7,u,true);
      else if (/人数/.test(text)) badgeCluster(g,520,422,7,4,u,1);
      else watch(g,520,440,222,u);
      var x0=1280;
      ring(g,x0,413,197,PALETTE.steel,7);
      stroke(g,x0-130,413,x0+130,413,PALETTE.ivory,11);
      stroke(g,x0-170,583,x0-170+340*k,583-340*k,PALETTE.vermilion,24);
      label(c,g,x0,772,pick(text,['排不出','严重','排队']),58);
    } else if(row){
      for(var j=0;j<4;j++)sheet(g,405+370*j,436+75*(1-ease(u*2-j*.24)),254,344,0,u,/赔偿/.test(text));
      label(c,g,960,751,pick(text,['续约','赔偿条款']),58);
    } else if(pair){
      var slide=/设想/.test(text)?360*k:40*(1-k);
      label(c,g,960,790,pick(text,['同一天','续约','合同','一份','设想']),52);
      sheet(g,590-slide,420,362,467,-5,u,false);
      sheet(g,1330+slide,420,362,467,5,u,true);
      if (/续约|先翻/.test(text)) {
        var xp=/续约/.test(text)?590:590+740*ease(clamp((u-.38)*3,0,1));
        stroke(g,xp-170,720,xp+170,720,PALETTE.amber,16);
      }
    } else {
      label(c,g,960,780,'返了工',52);
      sheet(g,866,416,413,514,-5,u,true);
      el('path',{d:'M1160 208 C1590 217 1580 671 1160 660 L1230 588 M1160 660 L1234 736',fill:'none',stroke:PALETTE.vermilion,'stroke-width':24,'stroke-dasharray':'1270','stroke-dashoffset':1270*(1-ease(1.32*u))},g);
    }
    return true;
  }

  function handoff(g, text, u) {
    var phase = /换第二只/.test(text) ? 1 : /这只才停/.test(text) ? 2 : 0;
    var left = phase === 0 ? u * .66 : phase === 1 ? .66 + .15 * Math.min(1,u/.4) : .81;
    var right = phase === 0 ? 0 : phase === 1 ? .46 * clamp((u-.4)/.6,0,1) : .46 + .29 * Math.min(1,u/.65);
    var a = watch(g, 495, 445, 228, left);
    var b = watch(g, 1425, 445, 228, right);
    var t = phase === 0 ? 0 : phase === 1 ? ease(clamp((u-.4)/.45,0,1)) : 1;
    a.setAttribute('opacity',1-.54*t);
    b.setAttribute('opacity',.46+.54*t);
    stroke(g,767,445,1153,445,PALETTE.steel,6);
    circle(g,767+386*t,445,17,PALETTE.amber);
    if (phase===1 || phase===2) envelope(g,802+316*t,368,112,72,-5,.5*t);
    if (phase===2 && u>.65) {
      var k=ease((u-.65)/.35);
      stroke(g,976,554,1027,605,PALETTE.amber,13);
      stroke(g,1027,605,1027+122*k,605-142*k,PALETTE.amber,13);
    }
    var c={used:{}};
    if (phase===0) label(c,g,495,785,'第一只',58);
    if (phase===1) {
      label(c,g,495,785,'拍板',58);
      label(c,g,1425,785,'第二只',58);
    }
    if (phase===2) label(c,g,1425,785,'客户收到通知',58);
  }

  // The measured interval ends at submission. The walk is illustrative only.
  function journey(st,g,text,u) {
    const phase = /秒表/.test(text)?'dial':/公交车/.test(text)?'choice':
      /计到交稿/.test(text)?'stop':/交稿以后/.test(text)?'walk':
      /重过|重来/.test(text)?'rewind':/隔壁桌/.test(text)?'desk':null;
    if(!phase)return false;
    const c={used:{}}, p=PALETTE, k=ease(u);
    g.setAttribute('data-journey',phase);
    blueprintField(st,u);
    if(phase==='dial'){
      watch(g,960,458,218+60*k,u);
      return true;
    }
    if(phase==='desk'){
      const x=1350+450*ease(u*1.55-.28);
      rect(g,0,630,1920,222,p.ivoryShade);
      rect(g,320,260,665,368,p.steelDeep,{rx:24});
      rect(g,340,280,625,328,p.ink,{rx:10});
      envelope(g,650,448,210,132,-4,k);
      rect(g,267,625,784,31,p.ivory,{rx:14});
      const head=group(g,'translate('+x+' '+(400+115*k)+') rotate(-14)');
      circle(head,0,0,146,p.amber);
      rect(head,-143,-86,295,75,p.ink,{rx:37});
      for(const eye of [-97,12]){
        circle(head,eye,12,44,p.ivory);
        circle(head,eye-14,12,15,p.ink);
      }
      rect(g,1550,130,370,722,p.steelDeep);
      rect(g,1550,130,20,722,p.steel);
      return true;
    }
    const back=phase==='rewind', stop=phase==='stop';
    const v=back?1-k:phase==='walk'?k:0;
    const fade=stop ? .18 : phase==='choice' ? .25+.75*k : 1;
    stroke(g,375,623,1530,623,p.steelDeep,8);
    stroke(g,375,623,375+1155*v,623,p.amber,12);
    circle(g,375,623,18,p.amber);
    circle(g,1530,623,18,p.steel);
    envelope(g,375,438,286,180,-4,k);
    label(c,g,375,744,'交稿',62);
    const bus=group(g,'translate('+(1290+85*(1-fade))+' 320)');
    bus.setAttribute('opacity',fade);
    rect(bus,0,0,480,215,p.ivory,{rx:34});
    rect(bus,0,137,480,30,p.vermilion);
    for(let i=0;i<5;i++)rect(bus,20+i*92,24,76,92,p.grid,{rx:10});
    for(const x of [96,392]){
      circle(bus,x,213,42,p.ink);circle(bus,x,213,21,p.steel);
    }
    label(c,g,1530,744,'上车',62).setAttribute('opacity',fade);
    const pos=stop?ease(2*u):v;
    watch(g,stop?960:375+1155*v,stop?401:182,stop?178:88,pos,{to:225});
    if(phase==='walk'||back){
      const person=group(g,'translate('+(645+550*v)+' 605)');
      const stride=Math.sin(v*10*Math.PI)*37;
      circle(person,0,-199,31,p.amber);
      stroke(person,0,-149,0,-87,p.amber,48);
      for(const sign of [-1,1]){
        stroke(person,0,-86,sign*stride,0,p.ivory,19);
        stroke(person,0,-146,-sign*stride,-79,p.amber,15);
      }
    }
    return true;
  }

  function mountStopwatchScene(root, lines, durations, captions) {
    if (!root) throw new Error('stopwatch scene needs a root element');
    var showCaptions = captions === undefined ? true : !!captions;
    var cleanLines = Array.isArray(lines) ? lines.map(function (v) { return typeof v === 'string' ? v : ''; }) : [];
    if (!cleanLines.length) cleanLines = [''];
    var cleanDurations = cleanLines.map(function (_, i) {
      var d = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(d) && d > 0 ? d : 1;
    });
    var starts = [];
    var total = 0;
    for (var i = 0; i < cleanDurations.length; i++) { starts.push(total); total += cleanDurations[i]; }

    var shots = planShots(cleanLines);
    var natures = planNatures(cleanLines);

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el('svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH, height: HEIGHT, role: 'img',
      'aria-label': '两只秒表评论片 · 演绎与资料与评论',
      'data-stopwatch-scene': 'v1',
      'data-captions': String(showCaptions),
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el('defs', null, svg);
    var clip = el('clipPath', { id: 'stopwatchArtClip' }, defs);
    el('rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, clip);

    var base = el('g', { 'data-layer': 'backdrop' }, svg);
    rect(base, 0, 0, WIDTH, HEIGHT, PALETTE.blueprint);

    var art = el('g', { 'data-layer': 'art', 'clip-path': 'url(#stopwatchArtClip)' }, svg);
    var stage = el('g', { 'data-layer': 'stage' }, art);
    var props = el('g', { 'data-layer': 'props' }, art);
    var marks = el('g', { 'data-layer': 'mark' }, art);

    var band = el('g', { 'data-layer': 'caption' }, svg);
    rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.blueprintDeep);

    function locate(seconds) {
      var raw = Number(seconds);
      var t = Number.isFinite(raw) ? clamp(raw, 0, total) : 0;
      var idx = cleanLines.length - 1;
      for (var i = 0; i < cleanLines.length; i++) {
        if (t < starts[i] + cleanDurations[i] || i === cleanLines.length - 1) { idx = i; break; }
      }
      var dur = cleanDurations[idx];
      var u = dur > 0 ? clamp((t - starts[idx]) / dur, 0, 1) : 1;
      return { t: t, idx: idx, u: u };
    }

    function drawCaption(text) {
      var node = el('text', {
        x: WIDTH / 2, y: 992, 'text-anchor': 'middle',
        'font-size': CAPTION_SIZE, 'font-family': FONT, fill: PALETTE.ivory,
      }, band);
      // Keep the experimental premise and the result on separate lines.
      const chars=Array.from(text);
      const cuts=chars.map((c,i)=>i+1).filter(i=>i>=chars.length*.3 && i<=chars.length*.7 &&
        /[，。！？；：]/.test(chars[i-1]));
      const middle=chars.length/2;
      let cut=cuts.sort((a,b)=>Math.abs(a-middle)-Math.abs(b-middle))[0] || Math.ceil(middle);
      if(/[，、。！？；：”）]/.test(chars[cut]))cut++;
      const rows=chars.length>21?[chars.slice(0,cut),chars.slice(cut)]:[chars];
      const size=Math.max(CAPTION_MIN,Math.min(CAPTION_SIZE,
        Math.floor(CAPTION_MAX_W/Math.max(...rows.map(r=>r.length)))));
      node.setAttribute('font-size',size);
      node.setAttribute('font-weight',500);
      rows.forEach((row,i)=>{
        const span=el('tspan',{x:WIDTH/2,y:rows.length===1?990:942+i*90},node);
        span.textContent=row.join('');
        if(span.getComputedTextLength && span.getComputedTextLength()>CAPTION_MAX_W){
          span.setAttribute('textLength',CAPTION_MAX_W);
          span.setAttribute('lengthAdjust','spacingAndGlyphs');
        }
      });
    }

    const commute = cleanLines.some(v=>/计到交稿/.test(v)) &&
      cleanLines.some(v=>/公交车/.test(v)) && cleanLines.some(v=>/秒表/.test(v));
    function seek(seconds) {
      var at = locate(seconds);
      var shot = shots[at.idx];
      var motif = shot.motif;
      var text = cleanLines[at.idx];
      var kind = natures[at.idx] || '评论';
      if ((/左边/.test(cleanLines[0]) && cleanLines.some(v=>/发件箱/.test(v))) || (/赔偿条款/.test(cleanLines[0]) && cleanLines.some(v=>/设想/.test(v)))) kind='演绎';
      if (/年报|内控那一页|向前方授权/.test(text) && !/排不出/.test(text)) kind='资料';

      if (/举的例子|要是交完/.test(text)) kind='演绎';
      const comparison = text.match(/^([^，。]{1,12}组)，完成任务平均少花了([一二三四五六七八九])成时间。$/);
      if (comparison || /参加了.{0,4}写作实验。$/.test(text)) kind='资料';

      while (stage.firstChild) stage.removeChild(stage.firstChild);
      while (props.firstChild) props.removeChild(props.firstChild);
      while (marks.firstChild) marks.removeChild(marks.firstChild);
      while (band.firstChild) band.removeChild(band.firstChild);
      rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.blueprintDeep);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-shot-origin', shot.origin);
      svg.setAttribute('data-shot-kind', kind);
      svg.setAttribute('data-time', at.t.toFixed(4));

      props.removeAttribute('data-journey');
      if (commute && journey(stage,props,text,at.u)) {
        kind='演绎';
        svg.setAttribute('data-shot-kind',kind);
      } else if (/举的例子/.test(text) && /实验/.test(text) && /表/.test(text)) {
        // Carry the previous chapter's amber sunset into the stopwatch dial.
        blueprintField(stage, at.u);
        const reveal = ease(clamp((at.u - .1) / .57, 0, 1));
        const sky = el('g', {opacity:1-reveal}, props);
        rect(sky,0,0,WIDTH,ART_BOTTOM,'#d79875');
        for (let i=0;i<19;i++) {
          const top = 410 + 50 * Math.sin(i*2.7) + 70 * Math.cos(i*4);
          rect(sky,i*105,top,106,ART_BOTTOM-top,'#674e58');
          for(let y=top+25;y<ART_BOTTOM-20;y+=45)
            rect(sky,i*105+22,y,12,19,'#ffcf79');
        }
        const x=1270-310*reveal, y=335+115*reveal, radius=164+102*reveal;
        circle(sky,x,y,radius,'#ffecae');
        const dial=el('g',{opacity:reveal},props);
        watch(dial,x,y,radius,at.u,{to:345});
      } else if (/专业人士参加了.{0,4}写作实验。$/.test(text)) {
        blueprintField(stage,at.u);
        const c={used:{}},u=at.u;
        for(let i=0;i<3;i++){
          const v=ease(u*3.4-i*.47), x=475+485*i;
          const page=group(props,'translate('+x+' '+(475+360*(1-v))+')');
          page.setAttribute('opacity',v);
          sheet(page,0,0,375,518,(i-1)*6,ease(2*u-.35),i===1);
          const tag=group(page,'translate(0 -222)');
          circle(tag,0,0,76,PALETTE.blueprintDeep);
          circle(tag,0,-17,24,PALETTE.amber);
          rect(tag,-39,14,78,35,PALETTE.amber,{rx:17});
        }
        label(c,props,960,103,'写作实验',66);
      } else if (/交稿，停表/.test(text) && /工位/.test(text)) {
        blueprintField(stage,at.u);
        const k=ease(at.u*2.1-.57), c={used:{}};
        watch(props,485,439,219,Math.min(1,at.u*3.35),{to:232});
        label(c,props,485,786,'交稿',68);
        const desk=group(props,'translate(0 '+(86*(1-k))+')');
        desk.setAttribute('opacity',k);
        rect(desk,1060,208,616,366,PALETTE.steel,{rx:22});
        rect(desk,1080,228,576,326,PALETTE.ink,{rx:10});
        envelope(desk,1368,392,215,132,-4,k);
        rect(desk,996,574,744,27,PALETTE.ivory,{rx:12});
        for(let i=0;i<3;i++)circle(desk,1328+40*i,650,10+4*Math.sin(at.u*23-i),PALETTE.amber);
        label(c,desk,1368,786,'还在工位',68);
      } else if (/要是交完就能走/.test(text) && /直达车/.test(text)) {
        const u=at.u, p=PALETTE;
        rect(stage,0,0,WIDTH,ART_BOTTOM,'#dc986e');
        circle(stage,1290,305,170,'#ffecae');
        for(let i=0;i<19;i++){
          const y=456+88*Math.cos(i*4);
          rect(stage,i*105,y,105,ART_BOTTOM-y,'#674e58');
        }
        const train=group(props,'translate('+(1950-1730*ease((u-.08)/.78))+' 382)');
        rect(train,0,0,2200,373,p.ivory,{rx:82});
        rect(train,0,233,2200,54,p.vermilion);
        for(let i=0;i<10;i++)rect(train,60+220*i,38,182,148,p.blueprintDeep,{rx:22});
        for(let i=0;i<2;i++)circle(train,162+218*i,346,42,p.ink);
        rect(props,0,777,WIDTH,ART_BOTTOM-777,p.ink);
        stroke(props,0,790,WIDTH,790,p.amber,8);
        const door=group(props,'translate(310 202)');
        rect(door,-116,-113,232,92,p.blueprintDeep,{rx:10});
        label({used:{}},door,0,-45,'直达车',56);
        stroke(door,0,-21,0,575,p.blueprintDeep,18);
      } else if (comparison) {
        blueprintField(stage, at.u);
        const remaining = 10 - '零一二三四五六七八九'.indexOf(comparison[2]);
        const progress = ease(clamp((at.u-.4)/.36, 0, 1));
        const label=(x,y,value,size,fill)=> {
          el('text',{x,y,fill,'font-size':size,'font-weight':600,'font-family':FONT},props).textContent=value;
        };
        label(132,122,'完成任务的平均用时',68,PALETTE.ivory);
        watch(props,344,505,192,progress,{to:remaining*36});
        for (let i=0; i<10; i++) {
          rect(props,660+i*112,295,98,105,PALETTE.ivory);
          rect(props,660+i*112,580,98,105,PALETTE.grid);
          const weight = clamp(remaining+(10-remaining)*(1-progress)-i,0,1);
          rect(props,660+i*112,580,98*weight,105,PALETTE.amber);
        }
        label(660,258,'对照组',62,PALETTE.ivory);
        label(660,544,comparison[1],62,PALETTE.ivory);
        if(progress===1) label(660+remaining*112+(remaining>7?-280:0),780,
          '少花'+comparison[2]+'成',68,PALETTE.amber);
      } else
      if (!motif.startsWith('closeup_') && contractDetail(stage,props,text,at.u)) {} else if (!motif.startsWith('closeup_') && /按下第一只|换第二只|这只才停/.test(text)) {
        blueprintField(stage, at.u);
        handoff(props,text,at.u);
      } else (MOTIFS[motif] || MOTIFS[DEFAULT])(stage, props, at.u, {
        text: text,
        used: {},
        motif: motif,
        origin: shot.origin,
        words: (LABEL_WORDS[motif] || LABEL_WORDS[shot.origin] || LABEL_WORDS[DEFAULT])[0],
        idx: at.idx,
        count: cleanLines.length,
        echo: at.idx === cleanLines.length - 1 && cleanLines.length > 1,
      });
      mark(marks, kind);
      if (showCaptions) drawCaption(text);
    }

    seek(0);
    return { seek: seek };
  }

  mountStopwatchScene.labelWords = LABEL_WORDS;
  mountStopwatchScene.planNatures = planNatures;
  mountStopwatchScene.classifyLine = classifyLine;
  mountStopwatchScene.planMotifs = planMotifs;
  mountStopwatchScene.planShots = planShots;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountStopwatchScene = mountStopwatchScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      mountStopwatchScene: mountStopwatchScene,
      planNatures: planNatures,
      classifyLine: classifyLine,
      planMotifs: planMotifs,
      planShots: planShots,
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
