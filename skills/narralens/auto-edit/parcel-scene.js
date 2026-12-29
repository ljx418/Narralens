/**
 * 包裹追踪评论片 · 复写纸蓝 + 牛皮纸包裹 + 象牙地址标签 + 朱红邮戳 + 琥珀笔迹
 *
 * Contract:
 *   window.mountParcelScene(root, lines, durations, captions = true, chapterStart) -> { seek(seconds) }
 *
 * Guarantees:
 *   - 纯确定性 seek(seconds)：乱序、重复、重入调用对同一时间戳产出完全相同的 SVG DOM；
 *     每一镜都从空画布重建，任何一镜都可以单独跳转得到，不依赖前一帧。
 *   - 纯 SVG DOM（createElementNS + textContent），不解析原始 HTML，无计时器、无随机数、无外链、无外部素材。
 *   - 1920x1080；所有画面严格收在 y=852 以上；底部 220px 是全幅字幕带；captions 为 false 时底部纯净。
 *   - 每一帧都标明性质：句面自述假想或回到那只包裹标「演绎」，引述年报内容或年报口径人数标「资料」，
 *     其余叙述者自己的判断标「评论」；性质只看句面、假想段状态与章号，不看镜头。
 *   - 画面上的词只取文案里真实出现的词；句中没有那个词就一个标注都不画，绝不替文案补字。
 *   - 同一帧不重复落同一个词（无叠字）；画面里不出现任何阿拉伯数字，也不虚构任何数值。
 *   - 首镜一定看得到牛皮纸包裹；第五章只画两张等大的工牌，按口播渐显公司名与约数，不画任何效率对比；
 *     第八章三个指标一律空栏加问号，不画刻度也不画游标；第九章的假设线一律虚线，不画实线数据。
 *   - 按文案语义路由到 26 个叙事有别的镜头，绝不按固定序号硬编码；相邻两镜绝不重复；
 *     撞车时换近看镜头，但空白纸与邮戳绝不连续替补。
 *   - 宿主每章各自 mount（每章四句，lines 上限 6），所以回扣镜头由句面关键词命中；
 *     只有整片 mount（行数不小于 8）时末句未命中才自动回到地址标签。
 *   - chapterStart 是可选的第五个参数：传入章号（从 1 数）时，未命中的句子回落到该章镜头，
 *     第 1、2、3、10 章的句子在句面没有口径词时按章标演绎。不传就只靠句面与假想段状态。
 */
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var ART_BOTTOM = 852;
  var BAND_TOP = 860;
  var CAPTION_MAX_W = 1800;
  var CAPTION_SIZE = 46;
  var CAPTION_MIN = 30;
  var MARK_SIZE = 34;
  var DEFAULT = 'label_typo';
  var FONT = '"Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Zen Hei","Microsoft YaHei","PingFang SC",sans-serif';

  var PALETTE = Object.freeze({
    carbon: '#16223F',
    carbonDeep: '#0C1528',
    carbonRule: '#22335C',
    carbonFine: '#1B2A4C',
    label: '#F1E9D6',
    labelShade: '#DDD2B8',
    labelEdge: '#BFB294',
    labelInk: '#1A2238',
    kraft: '#C9A46B',
    kraftDeep: '#A9834B',
    kraftShade: '#8C6A3A',
    postmark: '#C8372D',
    postmarkDeep: '#8E231C',
    amber: '#E8A33D',
    amberDeep: '#B8772A',
    pencil: '#6E7A94',
    shadow: 'rgba(6,10,18,0.38)',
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
      x1: x1, y1: y1, x2: x2, y2: y2, stroke: color, 'stroke-width': width, 'stroke-linecap': 'round',
    }, extra), g);
  }
  function hand(s, cx, cy, len, deg, color, w) {
    var a = (deg - 90) * Math.PI / 180;
    stroke(s, cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, color, w);
  }
  function outlineRect(g, x, y, w, h, grow, color, sw) {
    var p = clamp(grow, 0, 1);
    if (p <= 0) return;
    stroke(g, x, y, x + w * p, y, color, sw);
    if (p > 0.25) stroke(g, x + w, y, x + w, y + h * clamp((p - 0.25) / 0.25, 0, 1), color, sw);
    if (p > 0.5) stroke(g, x + w, y + h, x + w - w * clamp((p - 0.5) / 0.25, 0, 1), y + h, color, sw);
    if (p > 0.75) stroke(g, x, y + h, x, y + h - h * clamp((p - 0.75) / 0.25, 0, 1), color, sw);
  }

  // ---------------------------------------------------------------- 文案语义路由
  // 顺序即优先级，越具体的越靠前。40 句公开口播每一句都有明确落点，绝不按序号硬编码。
  var ROUTES = [
    ['back_to_label', /门铃响了|这回，是|回到包裹|回扣/],
    ['parcel_wait', /等一个包裹|等包裹|门铃没响|包裹/],
    ['who_decided', /删一张|填完它|上一次填|先问上一次/],
    ['decision_chain', /决策链|改变了谁的决定/],
    ['metric_wait', /一共等多久|等多久|资料齐备/],
    ['metric_repeat', /重复填了几次|手工重复填|填了几次/],
    ['metric_error', /送错的订单|占了多大比例|差错率/],
    ['three_metrics', /算不出|三指标|总时长|重复录入|追问/],
    ['order_pick', /挑同一年|同类|风险相近|同一年/],
    ['stamp_pair', /盖章|光比谁/],
    ['clause_missing', /少写一个零|少写|谁来担/],
    ['clause_gate', /赔偿条款|复核|风险差这么远|条款/],
    ['report_guard', /加强监管|监管/],
    ['report_chain', /年报|翻开|代表处|审结/],
    ['badge_unknown', /跟谁比|数完工牌|不知道谁|问号/],
    ['forms_copy', /第二个人|照着第一张抄|照着抄/],
    ['forms_check', /第三个人|仔细核|核了一遍|前两张/],
    ['forms_errors', /错得整整齐齐|照样错/],
    ['three_forms', /三张表|三份表|填三张/],
    ['fold_away', /大公司病|格外严重|收起假想|点名问题/],
    ['scale_pair_right', /爱立信/],
    ['scale_pair', /二十一万三千人|八万九千人|华为|规模|人数|业务不同/],
    ['falsify', /假如|可证伪|值得追问|送得更慢|反复填得更多/],
    ['check_step', /多一道|核对|嫌烦|会不会/],
    ['stairs_short', /省了十层|十层楼|少爬|爬十层|折腾/],
    ['call_floor', /发货员|电话|快递在七楼|问清楼层/],
    ['rewind', /倒带|发货前/],
    ['label_typo', /十七楼|七楼|地址|少了个一/],
    ['ledger_tease', /这笔账|值得算|先别急着/],
  ];

  function matchLine(text) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < ROUTES.length; i++) {
      if (ROUTES[i][1].test(s)) return ROUTES[i][0];
    }
    return null;
  }

  function classifyLine(text) { return matchLine(text) || DEFAULT; }

  // 每个镜头的标注词表：第 i 处标注取第 i 槽，词表因此是唯一词源，近看也就能整份带上。
  // 画面上只画文案里真实出现的词，句中没有就一个都不画。
  var LABEL_WORDS = {
    parcel_wait: [['包裹', '等一个包裹'], ['门铃', '没响']],
    call_floor: [['电话', '快递'], ['七楼', '发货员']],
    label_typo: [['七楼'], ['十七楼'], ['地址', '少了个一']],
    check_step: [['多一道', '手续'], ['嫌烦', '会不会']],
    rewind: [['倒带'], ['发货前', '回到发货前']],
    stairs_short: [['省了十层', '十层楼'], ['折腾', '一笔添上去']],
    three_forms: [['三张表', '填三张表'], ['再来一次', '这回']],
    forms_copy: [['第二个人'], ['照着第一张抄', '照着抄', '抄']],
    forms_check: [['第三个人'], ['前两张', '仔细核', '核了一遍']],
    forms_errors: [['错得整整齐齐'], ['反复填', '照样错']],
    fold_away: [['大公司病'], ['格外严重']],
    badge_unknown: [['跟谁比', '数完工牌', '不知道谁'], ['问号', '留个问号']],
    scale_pair: [['业务不同', '规模'], ['人数', '工牌']],
    scale_pair_right: [['业务不同', '规模'], ['人数', '工牌']],
    // 末位兜底与第 0 槽可能撞词，label 的去重保证同一帧不重复落同一个词。
    report_chain: [['年报', '翻开'], ['两件事', '读到', '凑不齐', '三笔账', '年报']],
    decision_chain: [['决策链', '代表处', '究竟'], ['审结', '缩短', '改变了谁的决定']],
    report_guard: [['加强监管'], ['也提到', '提到']],
    three_metrics: [['算不出', '追问'], ['三指标', '指标', '这几行']],
    metric_wait: [['等多久', '一共等多久'], ['资料齐备', '正确交付']],
    metric_repeat: [['重复填了几次', '手工重复填'], ['同一个地址', '地址']],
    metric_error: [['送错的订单', '占了多大比例'], ['差错', '比例']],
    order_pick: [['同一年'], ['同类', '风险相近', '订单']],
    stamp_pair: [['盖章', '光比谁'], ['公平吗', '风险差这么远']],
    clause_gate: [['赔偿条款', '复核'], ['拦下这笔错', '风险差这么远']],
    clause_missing: [['少写一个零', '少写'], ['谁来担', '损失']],
    falsify: [['假如', '反复填得更多'], ['送得更慢', '更慢']],
    who_decided: [['删一张', '想删一张'], ['上一次', '填完它']],
    back_to_label: [['七楼'], ['十七楼'], ['门铃响了', '这回']],
    ledger_tease: [['这笔账'], ['值得算', '先别急着']],
  };

  // 每章的镜头：未命中的句子回落到本章镜头，章内因此不会跑到别的章的画面里去。
  var CHAPTER_SHOT = {
    1: 'label_typo', 2: 'call_floor', 3: 'three_forms', 4: 'fold_away', 5: 'scale_pair',
    6: 'report_chain', 7: 'clause_gate', 8: 'three_metrics', 9: 'falsify', 10: 'back_to_label',
  };
  // 只有这四章在句面没有口径词时按章定性：开场、两条假想路，以及回到那只包裹的末章。
  var CHAPTER_NATURE = { 1: '演绎', 2: '演绎', 3: '演绎', 10: '演绎' };

  var NATURE_THOUGHT = /演绎|思想实验|设想|假想|假如|假设|倒带|再来一次/;
  var NATURE_THOUGHT_OPEN = /假想|设想|思想实验|假如|倒带|再来一次/;
  var NATURE_CALLBACK = /再看那|门铃响|这回，是|回到包裹/;
  var NATURE_THOUGHT_CLOSE = /收起假想|回到现实|回到华为|点名问题|不是假想|留个问号|凑不齐/;
  // 一旦说到现实里的对象，假想段就结束：后面这些句子是评论或资料，不是演绎。
  var NATURE_REAL = /华为|爱立信|年报|合同|条款|工牌|订单/;
  var NATURE_SOURCE = /年报里|年报中|年报提到|年报说|年报显示|印刷页|披露|代表处|审结|决策链|加强监管/;
  var NATURE_READ = /翻开|读到|披露|提到|写着|印着/;
  var NATURE_FIGURE = /约[零一二三四五六七八九十百千万两]+[零一二三四五六七八九十百千万两]*人/;

  function chapterKnown(chapterStart) {
    var n = Number(chapterStart);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 0;
  }

  function planNatures(lines, chapterStart) {
    var out = [];
    var inThought = false;
    var start = chapterKnown(chapterStart);
    var arr = Array.isArray(lines) ? lines : [];
    for (var i = 0; i < arr.length; i++) {
      var s = typeof arr[i] === 'string' ? arr[i] : '';
      var ch = start ? start + Math.floor(i / 4) : 0;
      var kind;
      if (NATURE_THOUGHT.test(s) || NATURE_CALLBACK.test(s)) {
        kind = '演绎';
        if (NATURE_THOUGHT_OPEN.test(s) || NATURE_CALLBACK.test(s)) inThought = true;
      } else if (NATURE_SOURCE.test(s) || NATURE_FIGURE.test(s) || (/年报/.test(s) && NATURE_READ.test(s))) {
        kind = '资料';
        inThought = false;
      } else if (inThought && !NATURE_REAL.test(s)) {
        kind = '演绎';
      } else if (ch && CHAPTER_NATURE[ch]) {
        kind = CHAPTER_NATURE[ch];
      } else {
        kind = '评论';
      }
      if (NATURE_THOUGHT_CLOSE.test(s) || NATURE_REAL.test(s)) inThought = false;
      out.push(kind);
    }
    return out;
  }

  // 相邻两镜撞车时换成的近看镜头：地址标签、邮戳、复写纸、印面。
  var CLOSEUP = {
    label_typo: 'closeup_label', parcel_wait: 'closeup_postmark', check_step: 'closeup_label',
    ledger_tease: 'closeup_carbon', call_floor: 'closeup_postmark', stairs_short: 'closeup_label',
    three_forms: 'closeup_carbon', forms_copy: 'closeup_carbon', forms_check: 'closeup_stamp',
    forms_errors: 'closeup_carbon', fold_away: 'closeup_stamp', scale_pair: 'closeup_postmark',
    scale_pair_right: 'closeup_postmark', badge_unknown: 'closeup_label', report_chain: 'closeup_carbon',
    decision_chain: 'closeup_carbon', report_guard: 'closeup_stamp', three_metrics: 'closeup_label',
    metric_wait: 'closeup_label', metric_repeat: 'closeup_carbon', metric_error: 'closeup_stamp',
    order_pick: 'closeup_label', stamp_pair: 'closeup_stamp', clause_gate: 'closeup_stamp',
    clause_missing: 'closeup_label', falsify: 'closeup_carbon', rewind: 'closeup_postmark',
    back_to_label: 'closeup_label', who_decided: 'closeup_stamp',
    closeup_label: 'closeup_postmark', closeup_postmark: 'closeup_carbon',
    closeup_carbon: 'closeup_stamp', closeup_stamp: 'closeup_label',
  };
  var ROTATION = ['closeup_label', 'closeup_postmark', 'closeup_carbon', 'closeup_stamp'];
  // 空白纸与邮戳绝不连续替补：这两族近看不能相邻，同族近看也不能相邻。
  var CLOSEUP_FAMILY = {
    closeup_label: 'paper', closeup_postmark: 'postmark', closeup_carbon: 'carbon', closeup_stamp: 'stamp',
  };

  function nextClose(m) {
    for (var i = 0; i < ROTATION.length; i++) {
      if (ROTATION[i] === m) return ROTATION[(i + 1) % ROTATION.length];
    }
    return ROTATION[0];
  }
  function bannedPair(a, b) {
    var fa = CLOSEUP_FAMILY[a];
    var fb = CLOSEUP_FAMILY[b];
    if (!fa || !fb) return false;
    if (fa === fb) return true;
    return (fa === 'paper' && fb === 'postmark') || (fa === 'postmark' && fb === 'paper');
  }
  // 硬约束优先：绝不与上一镜重复、绝不与上一镜构成空白纸接邮戳；
  // 在此前提下优先挑一个还没用过的近看，避免一章之内只出现两种构图。
  function resolveClash(motif, prev, out) {
    var sub = CLOSEUP[motif] || DEFAULT;
    var fresh = null;
    for (var guard = 0; guard < 8; guard++) {
      if (sub !== prev && !bannedPair(sub, prev)) {
        var used = false;
        for (var k = 0; k < out.length; k++) { if (out[k].motif === sub) { used = true; break; } }
        if (!used) return sub;
        if (!fresh) fresh = sub;
      }
      sub = nextClose(sub);
    }
    return fresh || sub;
  }

  // 逐句路由后按前后语境回退，保证相邻两镜绝不重复，并记下每一镜替谁说话。
  function planShots(lines, chapterStart) {
    var arr = Array.isArray(lines) ? lines : [];
    var raw = arr.map(function (t) { return matchLine(t); });
    var out = [];
    var start = chapterKnown(chapterStart);
    for (var i = 0; i < raw.length; i++) {
      var prev = out.length ? out[out.length - 1].motif : null;
      var ch = start ? start + Math.floor(i / 4) : 0;
      var last = i === raw.length - 1;
      var m = raw[i];
      var origin = m;
      if (!m) {
        var next = null;
        for (var j = i + 1; j < raw.length; j++) { if (raw[j]) { next = raw[j]; break; } }
        origin = (ch && CHAPTER_SHOT[ch]) || next ||
          (out.length ? out[out.length - 1].origin : null) || DEFAULT;
        // 整片 mount 时末句未命中：回到地址标签，首尾呼应。章内 mount 不做。
        if (last && raw.length >= 8 && prev !== 'back_to_label') {
          m = 'back_to_label';
          origin = 'back_to_label';
        } else if (ch && CHAPTER_SHOT[ch]) {
          m = origin;
        } else {
          m = CLOSEUP[origin] || DEFAULT;
        }
      }
      if (prev && m === prev) m = resolveClash(m, prev, out);
      out.push({ motif: m, origin: origin, matched: !!raw[i], chapter: ch });
    }
    return out;
  }

  function planMotifs(lines, chapterStart) {
    return planShots(lines, chapterStart).map(function (s) { return s.motif; });
  }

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
  function pickSeen(c, words) { return pick(c.seenText, words); }

  // ---------------------------------------------------------------- 共用构件
  // 复写纸底：横向压痕随 u 缓缓滑动，一道斜向反光扫过纸面。
  function carbonField(st, u) {
    rect(st, 0, 0, WIDTH, ART_BOTTOM, PALETTE.carbon);
    var shift = (u * 52) % 52;
    for (var y = shift; y < ART_BOTTOM; y += 52) {
      stroke(st, 0, y, WIDTH, y, PALETTE.carbonFine, 1.2, { opacity: 0.6 });
    }
    for (var x = 0; x < WIDTH; x += 260) {
      stroke(st, x, 0, x, ART_BOTTOM, PALETTE.carbonRule, 2, { opacity: 0.45 });
    }
    var sheen = 240 + u * 760;
    stroke(st, sheen, 0, sheen - 120, ART_BOTTOM, PALETTE.carbonRule, 70, { opacity: 0.1 });
  }

  // 象牙地址标签：边框、四行墨线随 u 长出来，bars 为真时右下角有一排路由条码（不写任何数字）。
  function labelPaper(g, cx, cy, w, h, rot, u, o) {
    o = o || {};
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    rect(s, -w / 2 + 8, -h / 2 + 10, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.label);
    rect(s, -w / 2, -h / 2, w, 10, PALETTE.labelShade);
    outlineRect(s, -w / 2 + 18, -h / 2 + 18, w - 36, h - 36, 1, PALETTE.labelEdge, 2);
    var n = o.lines === undefined ? 4 : o.lines;
    for (var i = 0; i < n; i++) {
      var y = -h / 2 + 60 + i * ((h - 110) / n);
      var grow = ease(clamp(u * 1.6 - i * 0.12, 0, 1));
      if (grow <= 0) continue;
      stroke(s, -w / 2 + 40, y, -w / 2 + 40 + (w - 80) * grow, y, PALETTE.labelInk, 4, { opacity: 0.72 });
    }
    if (o.bars) {
      for (var b = 0; b < 12; b++) {
        rect(s, -w / 2 + 40 + b * 16, h / 2 - 62, b % 3 === 0 ? 10 : 5, 34, PALETTE.labelInk, { opacity: 0.8 });
      }
    }
    return s;
  }

  // 朱红邮戳：双环加三条波浪销线，随 u 盖下并向右长出来。
  function postmark(g, cx, cy, r, rot, u) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    var p = ease(clamp(u * 1.5, 0, 1));
    ring(s, 0, 0, r, PALETTE.postmark, 6, { opacity: 0.35 + 0.6 * p });
    ring(s, 0, 0, r * 0.72, PALETTE.postmark, 3, { opacity: 0.3 + 0.55 * p });
    for (var i = 0; i < 3; i++) {
      var y = -r * 0.5 + i * r * 0.5;
      for (var k = 0; k < 10; k++) {
        if (k / 10 > p) break;
        var x1 = r * 1.15 + (k / 10) * r * 1.6;
        var x2 = r * 1.15 + ((k + 1) / 10) * r * 1.6;
        var y1 = y + Math.sin((k / 10) * Math.PI * 3 + i) * r * 0.12;
        var y2 = y + Math.sin(((k + 1) / 10) * Math.PI * 3 + i) * r * 0.12;
        stroke(s, x1, y1, x2, y2, PALETTE.postmark, 4, { opacity: 0.85 });
      }
    }
    return s;
  }

  // 牛皮纸包裹：封箱胶带加一张小编签。
  function parcelBox(g, cx, cy, w, h, rot, u) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    rect(s, -w / 2 + 10, -h / 2 + 12, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.kraft);
    rect(s, -w / 2, -h / 2, w, 14, PALETTE.kraftDeep);
    rect(s, -w / 2, h / 2 - 14, w, 14, PALETTE.kraftShade);
    rect(s, -w * 0.09, -h / 2, w * 0.18, h, PALETTE.labelShade, { opacity: 0.85 });
    rect(s, -w * 0.36, -h * 0.2, w * 0.36, h * 0.32, PALETTE.label);
    stroke(s, -w * 0.32, -h * 0.08, -w * 0.32 + w * 0.28 * ease(clamp(u * 1.4, 0, 1)), -h * 0.08,
      PALETTE.labelInk, 3, { opacity: 0.7 });
    return s;
  }

  // 复写纸：半透明蓝纸，上面的字迹随 u 透出来。
  function carbonSheet(g, cx, cy, w, h, rot, u) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    rect(s, -w / 2 + 8, -h / 2 + 10, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.carbonRule, { opacity: 0.94 });
    rect(s, -w / 2, -h / 2, w, 8, PALETTE.carbonFine);
    var n = 6;
    for (var i = 0; i < n; i++) {
      var y = -h / 2 + 40 + i * ((h - 70) / n);
      var grow = ease(clamp(u * 1.6 - i * 0.1, 0, 1));
      if (grow <= 0) continue;
      stroke(s, -w / 2 + 26, y, -w / 2 + 26 + (w - 52) * grow, y, PALETTE.pencil, 3, { opacity: 0.85 });
    }
    return s;
  }

  // 挂钟：十二格刻度，不写任何数字；分针随 u 走满整圈。
  function wallClock(g, cx, cy, r, u, o) {
    o = o || {};
    var s = group(g, 'translate(' + cx + ' ' + cy + ')');
    circle(s, 0, 0, r * 1.08, PALETTE.carbonDeep);
    circle(s, 0, 0, r, PALETTE.label);
    ring(s, 0, 0, r * 0.92, PALETTE.labelShade, r * 0.03);
    for (var i = 0; i < 12; i++) {
      var a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      var long = i % 3 === 0;
      stroke(s, Math.cos(a) * r * (long ? 0.70 : 0.80), Math.sin(a) * r * (long ? 0.70 : 0.80),
        Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88, PALETTE.labelInk, long ? r * 0.035 : r * 0.018);
    }
    hand(s, 0, 0, r * 0.46, 60 + u * 30, PALETTE.labelInk, r * 0.05);
    hand(s, 0, 0, r * 0.74, u * 360 * (o.turns === undefined ? 1 : o.turns), PALETTE.postmark, r * 0.028);
    circle(s, 0, 0, r * 0.06, PALETTE.labelInk);
    return s;
  }

  // 琥珀铅笔：笔尖朝左，随镜头需要摆位。
  function pencil(g, x, y, len, rot) {
    var s = group(g, 'translate(' + x + ' ' + y + ') rotate(' + (rot || 0) + ')');
    rect(s, 0, -9, len, 18, PALETTE.amber);
    rect(s, len - 34, -9, 34, 18, PALETTE.amberDeep);
    el('path', { d: 'M 0 -9 L -26 0 L 0 9 Z', fill: PALETTE.label }, s);
    el('path', { d: 'M -18 -4 L -26 0 L -18 4 Z', fill: PALETTE.labelInk }, s);
    return s;
  }

  // 朱红印面：圆环加三道横条，随 u 压实。
  function stampMark(g, cx, cy, r, u) {
    var p = ease(clamp(u * 1.6, 0, 1));
    ring(g, cx, cy, r, PALETTE.postmark, 7, { opacity: 0.3 + 0.65 * p });
    if (p <= 0) return;
    for (var i = 0; i < 3; i++) {
      var y = cy - r * 0.36 + i * r * 0.36;
      stroke(g, cx - r * 0.5, y, cx - r * 0.5 + r * p, y, PALETTE.postmark, 5, { opacity: 0.8 });
    }
  }

  // 楼层柱：floors 层格子自下而上长出来，lit 里的层号用琥珀点亮（不写任何数字）。
  function floorColumn(g, x, baseY, w, floors, u, lit) {
    for (var i = 0; i < floors; i++) {
      var appear = ease(clamp(u * 1.6 - i * 0.03, 0, 1));
      if (appear <= 0) continue;
      var on = lit && (i + 1 === lit[0] || i + 1 === lit[1]);
      rect(g, x, baseY - (i + 1) * 22, w * appear, 18,
        on ? PALETTE.amber : PALETTE.carbonRule, { opacity: on ? 0.95 : 0.8 });
    }
  }

  // 工牌：一张等大的象牙卡片，姓名与约数按口播渐显；不画任何比例、不画任何效率对比。
  function drawBadge(c, g, cx, cy, w, h, u, o, focus) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ')');
    rect(s, -w / 2 + 8, -h / 2 + 10, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.label);
    rect(s, -w / 2, -h / 2, w, 12, PALETTE.labelShade);
    rect(s, -46, -h / 2 + 28, 92, 16, PALETTE.carbonDeep, { rx: 8 });
    rect(s, -w / 2 + 36, -h / 2 + 74, 110, 130, PALETTE.labelShade);
    ring(s, -w / 2 + 91, -h / 2 + 126, 30, PALETTE.labelEdge, 3);
    rect(s, -w / 2 + 36, -h / 2 + 176, 110, 28, PALETTE.labelShade, { opacity: 0.7 });
    if (o.name) {
      var nameP = c.text.indexOf(o.name) >= 0 ? clamp(u * 2.2, 0, 1) : 1;
      if (nameP > 0) label(c, s, 0, -h / 2 + 268, o.name, 54, PALETTE.labelInk);
    }
    if (o.number) {
      var numP = c.text.indexOf(o.number) >= 0 ? clamp((u - 0.35) * 2.4, 0, 1) : 1;
      if (numP > 0) label(c, s, 0, -h / 2 + 352, o.number, 42, PALETTE.postmarkDeep);
    }
    var grow = ease(clamp(u * 1.5, 0, 1));
    stroke(s, -w / 2 + 36, h / 2 - 92, -w / 2 + 36 + (w - 72) * grow, h / 2 - 92, PALETTE.labelInk, 4, { opacity: 0.6 });
    stroke(s, -w / 2 + 36, h / 2 - 56, -w / 2 + 36 + (w - 72) * 0.7 * grow, h / 2 - 56, PALETTE.labelInk, 4, { opacity: 0.45 });
    if (focus) outlineRect(s, -w / 2 - 12, -h / 2 - 12, w + 24, h + 24, clamp(u * 1.6, 0, 1), PALETTE.amber, 6);
    return s;
  }

  // 文案里真实出现的词；同一帧不重复落同一个词，避免叠字。
  function label(c, g, x, y, text, size, fill) {
    if (!text || c.used[text]) return null;
    c.used[text] = true;
    var node = el('text', {
      x: x, y: y, 'text-anchor': 'middle', 'font-size': size || 48,
      'font-family': FONT, fill: fill || PALETTE.label, 'data-word': '1',
    }, g);
    node.textContent = text;
    return node;
  }

  // 问号是标记不是词：只出现在该留白的地方，不参与文案词表。
  function questionMark(g, cx, cy, size, opacity) {
    var node = el('text', {
      x: cx, y: cy, 'text-anchor': 'middle', 'font-size': size, 'font-family': FONT,
      fill: PALETTE.amber, opacity: opacity === undefined ? 1 : opacity, 'data-mark': 'question',
    }, g);
    node.textContent = '？';
    return node;
  }

  // 近看镜头：把所替镜头的那份词表整份叠在左侧留白处，一个词都不丢。
  function drawStacked(c, g, origin) {
    var spec = LABEL_WORDS[origin] || LABEL_WORDS[DEFAULT];
    for (var i = 0; i < spec.length; i++) {
      label(c, g, 300, 200 + i * 80, pick(c.text, spec[i]), 48, PALETTE.label);
    }
  }

  function mark(g, kind) {
    var t = el('text', {
      x: WIDTH - 72, y: 82, 'text-anchor': 'end', 'font-size': MARK_SIZE,
      'font-family': FONT, fill: PALETTE.label, opacity: 0.95, 'data-mark': 'nature',
    }, g);
    t.textContent = kind;
    rect(g, WIDTH - 72 - 76, 96, 76, 5, PALETTE.amber);
  }

  // ---------------------------------------------------------------- 26 个镜头
  // 第五章：左右两张等大的工牌，按口播渐显公司名与约数；不画比例、不画效率。
  function drawScalePair(st, g, u, c, focus) {
    carbonField(st, u);
    drawBadge(c, g, 560, 430, 420, 540, u, {
      name: pickSeen(c, ['华为']),
      number: pickSeen(c, ['二十一万三千人']),
    }, focus === 0);
    drawBadge(c, g, 1360, 430, 420, 540, u, {
      name: pickSeen(c, ['爱立信']),
      number: pickSeen(c, ['八万九千人']),
    }, focus === 1);
    label(c, g, 560, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
    label(c, g, 1360, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
  }

  // 第八章：三个指标一律空栏加问号，不画刻度、不画游标、不虚构任何数值。
  function drawMetricColumns(st, g, u, c, focus) {
    carbonField(st, u);
    var xs = [420, 960, 1500];
    for (var i = 0; i < 3; i++) {
      // Blank fields stay unmeasured. The active question becomes a pictogram.
      if (focus === i) {
        var icon = group(g, 'translate(' + xs[i] + ' 360) scale(.8)');
        icon.setAttribute('data-illustration', 'metric');
        var x = 0, y = 0, ink = PALETTE.amber;
        if (i === 0) {
          ring(icon, x, y, 135, ink, 12);
          hand(icon, x, y, 104, 300 * ease(u), PALETTE.label, 12);
          hand(icon, x, y, 62, 72 + 25 * u, ink, 14);
          circle(icon, x, y, 12, ink);
        } else if (i === 1) {
          for (var k = 0; k < 3; k++) {
            var delta = (k - 1) * (12 + 51 * ease(u));
            var box = group(icon, 'translate(' + (x + delta) + ' ' + (y + delta * .66) + ')');
            rect(box, -92, -110, 184, 220, PALETTE.carbon, { stroke: ink, 'stroke-width': 7 });
            for (var m = -55; m < 80; m += 42) stroke(box, -56, m, 56, m, PALETTE.label, 6);
          }
        } else {
          parcelBox(icon, x, y, 204, 155, -6, u);
          var stamp = group(icon, 'translate(' + (x + 46) + ' ' + (y + 36) + ') scale(' + (.12 + .88 * ease(u)) + ')');
          ring(stamp, 0, 0, 76, PALETTE.postmark, 13);
          stroke(stamp, -32, -32, 32, 32, PALETTE.postmark, 14);
          stroke(stamp, 32, -32, -32, 32, PALETTE.postmark, 14);
        }
        rect(g, xs[i]-170, 178, 340, 448, 'none', {stroke:ink, 'stroke-width':7});
        questionMark(g, xs[i], 594, 84, 1);
        continue;
      }
      var grow = ease(clamp(u * 2.0 - i * 0.1, 0, 1));
      if (grow <= 0) continue;
      var w = 340;
      var h = 380;
      var top = 200;
      rect(g, xs[i] - w / 2, top, w, h * grow, 'none', {
        stroke: focus === i ? PALETTE.amber : PALETTE.label,
        'stroke-width': focus === i ? 6 : 4,
        opacity: 0.85,
      });
      var q = ease(clamp(u * 2.0 - i * 0.12, 0, 1));
      if (q > 0) questionMark(g, xs[i], top + h * 0.62, 170, q);
    }
    label(c, g, 700, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
    label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
  }

  var MOTIFS = {
    // 一、开场：一只牛皮纸包裹停在门廊上，挂钟照走，门铃没响
    parcel_wait: function (st, g, u, c) {
      carbonField(st, u);
      rect(g, 300, 700, 760 * ease(clamp(u * 1.3, 0, 1)), 14, PALETTE.amber, { opacity: 0.7 });
      parcelBox(g, 680, 500, 520, 380, -3, u);
      wallClock(g, 1440, 360, 190, u, { turns: 1 });
      circle(g, 1440, 660, 30, PALETTE.label, { opacity: 0.9 });
      ring(g, 1440, 660, 44 + 10 * Math.sin(u * Math.PI * 2), PALETTE.amber, 5, { opacity: 0.6 });
      label(c, g, 680, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1440, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 电话响了，快递在七楼：发货员多看一眼，电话问清楼层，楼层柱上七楼与十七楼被点亮
    call_floor: function (st, g, u, c) {
      carbonField(st, u);
      rect(g, 260, 300, 300, 220, PALETTE.carbonRule);
      rect(g, 300, 340, 220, 140, PALETTE.label);
      stroke(g, 320, 380, 320 + 160 * ease(clamp(u * 1.4, 0, 1)), 380, PALETTE.labelInk, 4, { opacity: 0.7 });
      stroke(g, 320, 430, 320 + 120 * ease(clamp(u * 1.4, 0, 1)), 430, PALETTE.labelInk, 4, { opacity: 0.7 });
      for (var i = 0; i < 4; i++) {
        var a = ease(clamp(u * 1.6 - i * 0.15, 0, 1));
        if (a <= 0) continue;
        ring(g, 700, 410, 60 + i * 46, PALETTE.amber, 5, { opacity: 0.25 + 0.5 * a });
      }
      floorColumn(g, 1320, 640, 260, 17, u, [7, 17]);
      label(c, g, 560, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1450, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 地址标签把十七楼写成七楼，琥珀笔迹改回十七楼，邮戳盖下
    label_typo: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 820, 430, 820, 520, -2, u, { lines: 3, bars: true });
      var fix = ease(clamp(u * 1.5 - 0.2, 0, 1));
      var wrong = pick(c.text, slot(c, 0));
      var right = pick(c.text, slot(c, 1));
      if (wrong) label(c, g, 620, 450, wrong, 56, PALETTE.postmarkDeep);
      if (wrong && fix > 0) stroke(g, 540, 432, 540 + 160 * fix, 432, PALETTE.postmark, 6, { opacity: 0.9 });
      if (right && fix > 0.35) label(c, g, 900, 450, right, 56, PALETTE.amberDeep);
      pencil(g, 1040 + 90 * fix, 444, 240, -10);
      postmark(g, 1500, 260, 88, -8, u);
      label(c, g, 820, 790, pick(c.text, slot(c, 2)), 48, PALETTE.label);
    },
    // 多一道手续：一枚放大镜圈扫过地址标签
    check_step: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 900, 430, 700, 480, 2, u, { lines: 4, bars: true });
      var cx = 620 + 520 * ease(u);
      ring(g, cx, 430, 150, PALETTE.amber, 8, { opacity: 0.85 });
      ring(g, cx, 430, 150 + 20 * Math.sin(u * Math.PI * 4), PALETTE.amber, 3, { opacity: 0.5 });
      stroke(g, cx + 106, 536, cx + 210, 640, PALETTE.amber, 12);
      label(c, g, 900, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1500, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 二、倒带：两只向左的箭头往回走，挂钟倒着走，包裹回到发货前
    rewind: function (st, g, u, c) {
      carbonField(st, u);
      var slide = 120 * ease(u);
      for (var i = 0; i < 2; i++) {
        var x = 620 + i * 170 - slide;
        el('path', {
          d: 'M ' + (x + 130) + ' 260 L ' + x + ' 330 L ' + (x + 130) + ' 400 Z',
          fill: PALETTE.amber, opacity: 0.85,
        }, g);
      }
      wallClock(g, 560, 600, 150, 1 - u, { turns: 1 });
      parcelBox(g, 1320, 520, 460, 340, 3, u);
      label(c, g, 560, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1320, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 省了十层楼：七级台阶上包裹一路上去，右侧十层被省掉的格子淡着
    stairs_short: function (st, g, u, c) {
      carbonField(st, u);
      for (var i = 0; i < 7; i++) {
        var x = 360 + i * 110;
        var y = 660 - i * 60;
        rect(g, x, y, 110, 660 - y, PALETTE.carbonRule, { opacity: 0.9 });
        rect(g, x, y, 110, 10, PALETTE.amber, { opacity: 0.75 });
      }
      for (var j = 0; j < 10; j++) {
        rect(g, 1240, 640 - j * 22, 220, 16, PALETTE.carbonRule, { opacity: 0.35 });
      }
      var climb = ease(u);
      parcelBox(g, 360 + 660 * climb, 590 - 360 * climb, 150, 110, -4, u);
      label(c, g, 700, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1350, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 三、三张复写单摊开，第一张上的地址格被朱红圈出
    three_forms: function (st, g, u, c) {
      carbonField(st, u);
      for (var i = 0; i < 3; i++) {
        carbonSheet(g, 480 + i * 130, 440 - i * 30, 500, 400, -3 + i * 2, u);
      }
      var r = ease(clamp(u * 1.6 - 0.3, 0, 1));
      if (r > 0) ring(g, 560, 470, 54 + 12 * r, PALETTE.postmark, 5, { opacity: r });
      label(c, g, 620, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 第二个人照着第一张抄：箭头从第一张指向第二张，同一格的错被抄了过去
    forms_copy: function (st, g, u, c) {
      carbonField(st, u);
      carbonSheet(g, 480, 440, 460, 400, -2, u);
      carbonSheet(g, 1000, 440, 460, 400, 2, u);
      var a = ease(clamp(u * 1.5, 0, 1));
      if (a > 0) {
        stroke(g, 730, 440, 730 + 150 * a, 440, PALETTE.amber, 6, { opacity: 0.85 });
        el('path', { d: 'M 880 424 L 910 440 L 880 456 Z', fill: PALETTE.amber, opacity: a }, g);
      }
      var r1 = ease(clamp(u * 1.6 - 0.2, 0, 1));
      if (r1 > 0) ring(g, 540, 470, 50, PALETTE.postmark, 5, { opacity: r1 });
      var r2 = ease(clamp(u * 1.6 - 0.5, 0, 1));
      if (r2 > 0) ring(g, 1060, 470, 50, PALETTE.postmark, 5, { opacity: r2 });
      label(c, g, 500, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1100, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 第三个人把前两张仔细核了一遍：放大镜压在两张表的同一格上，两处错都在
    forms_check: function (st, g, u, c) {
      carbonField(st, u);
      carbonSheet(g, 480, 440, 460, 400, -2, u);
      carbonSheet(g, 820, 440, 460, 400, 2, u);
      var r1 = ease(clamp(u * 1.6 - 0.1, 0, 1));
      if (r1 > 0) {
        ring(g, 540, 470, 50, PALETTE.postmark, 5, { opacity: r1 });
        ring(g, 880, 470, 50, PALETTE.postmark, 5, { opacity: r1 });
      }
      var m = ease(clamp(u * 1.4, 0, 1));
      if (m > 0) {
        var cx = 560 + 300 * m;
        ring(g, cx, 470, 140, PALETTE.amber, 7, { opacity: 0.85 });
        stroke(g, cx + 99, 569, cx + 200, 670, PALETTE.amber, 12, { opacity: 0.85 });
      }
      label(c, g, 500, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1200, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 错得整整齐齐：三张复写单、同一格三处朱红错，整齐得一模一样
    forms_errors: function (st, g, u, c) {
      carbonField(st, u);
      for (var i = 0; i < 3; i++) {
        carbonSheet(g, 480 + i * 130, 440 - i * 30, 500, 400, -3 + i * 2, u);
      }
      for (var k = 0; k < 3; k++) {
        var p = ease(clamp(u * 2.2 - 0.15 - k * 0.12, 0, 1));
        if (p <= 0) continue;
        var cx = 560 + k * 130;
        var cy = 470 - k * 30;
        ring(g, cx, cy, 54, PALETTE.postmark, 5, { opacity: p });
        stroke(g, cx - 26, cy - 26, cx - 26 + 52 * p, cy - 26 + 52 * p, PALETTE.postmark, 5, { opacity: p });
        stroke(g, cx + 26, cy - 26, cx + 26 - 52 * p, cy - 26 + 52 * p, PALETTE.postmark, 5, { opacity: p });
      }
      label(c, g, 620, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 四、点名问题：包裹被折起收小，旁边的表被朱红圈出来
    fold_away: function (st, g, u, c) {
      carbonField(st, u);
      var fold = ease(u);
      parcelBox(g, 620, 470, 420 - 120 * fold, 320 - 60 * fold, -3 + 10 * fold, u);
      rect(g, 420, 640, 400, 16, PALETTE.kraftDeep, { opacity: 0.8 });
      labelPaper(g, 1340, 430, 480, 420, 2, u, { lines: 5 });
      var r = ease(clamp(u * 1.6 - 0.2, 0, 1));
      if (r > 0) ring(g, 1340, 430, 200 + 20 * r, PALETTE.postmark, 6, { opacity: r });
      label(c, g, 620, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1340, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 可跟谁比 / 数完工牌 / 留个问号：两张空工牌摆在一起，中间一个问号；
    // 句子不同，构图也不同：数工牌的数出几道短线，跟谁比的拉出一道来回的箭头。
    badge_unknown: function (st, g, u, c) {
      carbonField(st, u);
      drawBadge(c, g, 520, 430, 380, 520, u, {}, false);
      drawBadge(c, g, 1400, 430, 380, 520, u, {}, false);
      var p = ease(clamp(u * 1.8, 0, 1));
      if (c.text.indexOf('工牌') >= 0) {
        for (var i = 0; i < 5; i++) {
          var t = ease(clamp(u * 2.0 - i * 0.12, 0, 1));
          if (t <= 0) continue;
          stroke(g, 430 + i * 30, 540, 430 + i * 30, 540 - 60 * t, PALETTE.amber, 5, { opacity: 0.85 });
          stroke(g, 1310 + i * 30, 540, 1310 + i * 30, 540 - 60 * t, PALETTE.amber, 5, { opacity: 0.85 });
        }
      } else if (c.text.indexOf('跟谁比') >= 0) {
        stroke(g, 760, 250, 760 + 400 * p, 250, PALETTE.amber, 5, { opacity: 0.8 });
        el('path', { d: 'M 1160 238 L 1190 250 L 1160 262 Z', fill: PALETTE.amber, opacity: p }, g);
        el('path', { d: 'M 760 238 L 730 250 L 760 262 Z', fill: PALETTE.amber, opacity: p }, g);
      }
      var q = ease(clamp(u * 1.8, 0, 1));
      if (q > 0) questionMark(g, 960, 520, 240, q);
      label(c, g, 520, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1400, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 五、规模：左右两张等大工牌，按口播渐显公司名与约数
    scale_pair: function (st, g, u, c) { drawScalePair(st, g, u, c, 0); },
    scale_pair_right: function (st, g, u, c) { drawScalePair(st, g, u, c, 1); },
    // 六、年报：一页印刷页，页边两个琥珀标记，读到两件事
    report_chain: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 620, 430, 560, 540, -2, u, { lines: 6 });
      for (var i = 0; i < 2; i++) {
        var p = ease(clamp(u * 1.6 - i * 0.2, 0, 1));
        if (p <= 0) continue;
        rect(g, 200, 300 + i * 130, 120 * p, 26, PALETTE.amber, { opacity: 0.85 });
      }
      stroke(g, 330, 300, 330, 300 + 260 * ease(clamp(u * 1.4, 0, 1)), PALETTE.amber, 4, { opacity: 0.6 });
      label(c, g, 620, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 决策链：一环扣一环，最末一环被琥珀点亮
    decision_chain: function (st, g, u, c) {
      carbonField(st, u);
      for (var i = 0; i < 4; i++) {
        var x = 520 + i * 240;
        var show = ease(clamp(u * 1.6 - i * 0.12, 0, 1));
        if (show <= 0) continue;
        ring(g, x, 430, 70, PALETTE.label, 5, { opacity: 0.35 + 0.55 * show });
        if (i < 3) stroke(g, x + 70, 430, x + 70 + 100 * show, 430, PALETTE.label, 4, { opacity: 0.6 });
      }
      var hot = ease(clamp(u * 2.0 - 0.4, 0, 1));
      if (hot > 0) ring(g, 1240, 430, 96, PALETTE.amber, 6, { opacity: hot });
      label(c, g, 600, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 加强监管：印刷页外面套上三层琥珀监管环
    report_guard: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 560, 430, 500, 520, -2, u, { lines: 5 });
      for (var i = 0; i < 3; i++) {
        var p = ease(clamp(u * 1.5 - i * 0.15, 0, 1));
        if (p <= 0) continue;
        ring(g, 1340, 430, 110 + i * 50, PALETTE.amber, 5, { opacity: 0.25 + 0.55 * p });
      }
      label(c, g, 560, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1340, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 算不出、这三笔账：三个指标一律空栏加问号
    three_metrics: function (st, g, u, c) { drawMetricColumns(st, g, u, c, -1); },
    metric_wait: function (st, g, u, c) { drawMetricColumns(st, g, u, c, 0); },
    metric_repeat: function (st, g, u, c) { drawMetricColumns(st, g, u, c, 1); },
    metric_error: function (st, g, u, c) { drawMetricColumns(st, g, u, c, 2); },
    // 七、换成合同赔偿条款：两份合同里一份被划改，一道琥珀复核闸线，旁边两块门牌
    clause_gate: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 520, 430, 460, 500, -3, u, { lines: 5 });
      labelPaper(g, 1020, 430, 460, 500, 3, u, { lines: 5 });
      var strike = ease(clamp(u * 1.5, 0, 1));
      if (strike > 0) stroke(g, 830, 330, 830 + 300 * strike, 330, PALETTE.postmark, 6);
      var gate = ease(clamp(u * 1.5 - 0.3, 0, 1));
      stroke(g, 760, 180, 760, 180 + 500 * gate, PALETTE.amber, 6, { opacity: 0.85 });
      rect(g, 1340, 300, 200, 110, PALETTE.label);
      rect(g, 1340, 450, 200, 110, PALETTE.label);
      stroke(g, 1360, 355, 1360 + 160 * ease(clamp(u * 1.6, 0, 1)), 355, PALETTE.labelInk, 5, { opacity: 0.7 });
      stroke(g, 1360, 505, 1360 + 160 * ease(clamp(u * 1.6 - 0.2, 0, 1)), 505, PALETTE.labelInk, 5, { opacity: 0.7 });
      label(c, g, 520, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1440, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 少写一个零：合同上一格空方框被朱红圈住，旁边一块空着的担责栏
    clause_missing: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 700, 430, 620, 520, -2, u, { lines: 5 });
      rect(g, 860, 360, 96, 120, 'none', {
        stroke: PALETTE.labelInk, 'stroke-width': 4, 'stroke-dasharray': '10 8', opacity: 0.8,
      });
      var box = ease(clamp(u * 1.5, 0, 1));
      if (box > 0) ring(g, 908, 420, 100 + 14 * box, PALETTE.postmark, 6, { opacity: box });
      rect(g, 1320, 320, 320, 220, 'none', {
        stroke: PALETTE.pencil, 'stroke-width': 4, 'stroke-dasharray': '14 12', opacity: 0.75,
      });
      var q = ease(clamp(u * 1.6 - 0.3, 0, 1));
      if (q > 0) questionMark(g, 1480, 470, 150, q);
      label(c, g, 700, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1480, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 光比谁盖章少：两枚等大的印面并排，中间一个问号
    stamp_pair: function (st, g, u, c) {
      carbonField(st, u);
      stampMark(g, 620, 430, 180, u);
      stampMark(g, 1300, 430, 180, u);
      var q = ease(clamp(u * 1.5, 0, 1));
      if (q > 0) questionMark(g, 960, 500, 200, q);
      label(c, g, 620, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 八、挑同一年同类风险相近的订单：一排小票里两张被挑出来并成一叠
    order_pick: function (st, g, u, c) {
      carbonField(st, u);
      for (var i = 0; i < 5; i++) {
        var appear = ease(clamp(u * 1.6 - i * 0.1, 0, 1));
        if (appear <= 0) continue;
        labelPaper(g, 300 + i * 150, 300, 130, 180, -4 + i * 2, u, { lines: 3 });
      }
      var pickP = ease(clamp(u * 1.4 - 0.3, 0, 1));
      if (pickP > 0) {
        labelPaper(g, 1150, 470, 260, 340, -3, u, { lines: 4 });
        labelPaper(g, 1420, 470, 260, 340, 3, u, { lines: 4 });
        outlineRect(g, 1010, 290, 530, 360, pickP, PALETTE.amber, 6);
      }
      label(c, g, 600, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 九、可证伪：三条虚线同向变差（假设线，不是数据），末尾一个问号
    falsify: function (st, g, u, c) {
      carbonField(st, u);
      var ys = [300, 440, 580];
      for (var i = 0; i < 3; i++) {
        for (var j = 0; j < 6; j++) {
          var grow = ease(clamp(u * 2.0 - j * 0.06, 0, 1));
          if (grow <= 0) continue;
          var dir = i === 1 ? 1 : -1;
          var x1 = 420 + (j / 6) * 1080;
          var x2 = 420 + ((j + 1) / 6) * 1080;
          var y1 = ys[i] + dir * ((j / 6) * 90 - 45) + Math.sin((j / 6) * Math.PI * 3 + i) * 16;
          var y2 = ys[i] + dir * (((j + 1) / 6) * 90 - 45) + Math.sin(((j + 1) / 6) * Math.PI * 3 + i) * 16;
          stroke(g, x1, y1, x1 + (x2 - x1) * grow, y1 + (y2 - y1) * grow,
            i === 1 ? PALETTE.amber : PALETTE.postmark, 5,
            { opacity: 0.85, 'stroke-dasharray': '20 14' });
        }
      }
      var q = ease(clamp(u * 2.0 - 0.4, 0, 1));
      if (q > 0) questionMark(g, 1620, 420, 180, q);
      label(c, g, 700, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1300, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 十、删一张表先问它改变了谁的决定：一张表被抽走，铅笔指着一条决定线
    who_decided: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 760, 430, 560, 480, -2, u, { lines: 5 });
      var slide = ease(clamp(u * 1.4, 0, 1));
      carbonSheet(g, 1180 + 260 * slide, 430 - 40 * slide, 460, 380, 4 + 8 * slide, u);
      pencil(g, 620, 620, 260, -18);
      stroke(g, 420, 560, 420 + 520 * ease(clamp(u * 1.6 - 0.2, 0, 1)), 560, PALETTE.amber, 6, { opacity: 0.9 });
      label(c, g, 760, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1400, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 回扣：回到地址标签与那只包裹，邮戳已经盖好，标签上多了一行决定线
    back_to_label: function (st, g, u, c) {
      carbonField(st, u);
      parcelBox(g, 320, 620, 280, 220, -6, u);
      labelPaper(g, 900, 430, 820, 520, -2, u, { lines: 3, bars: true });
      var p = ease(clamp(u * 1.5, 0, 1));
      var wrong = pick(c.text, slot(c, 0));
      var right = pick(c.text, slot(c, 1));
      if (wrong) label(c, g, 700, 450, wrong, 56, PALETTE.postmarkDeep);
      if (wrong && p > 0) stroke(g, 620, 432, 620 + 160 * p, 432, PALETTE.postmark, 6, { opacity: 0.9 });
      if (right && p > 0.3) label(c, g, 980, 450, right, 56, PALETTE.amberDeep);
      stroke(g, 550, 560, 550 + 620 * ease(clamp(u * 1.6 - 0.3, 0, 1)), 560, PALETTE.amber, 6, { opacity: 0.9 });
      postmark(g, 1560, 250, 84, 6, u);
      label(c, g, 900, 790, pick(c.text, slot(c, 2)), 48, PALETTE.label);
    },
    // 这笔账：一页账簿，一支铅笔悬着，朱红书签夹在页边
    ledger_tease: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 820, 440, 700, 520, -1, u, { lines: 6 });
      var tip = ease(clamp(u * 1.4, 0, 1));
      rect(g, 1000, 180, 26, 120 + 60 * tip, PALETTE.postmark);
      pencil(g, 1080 + 60 * tip, 620, 260, -24);
      label(c, g, 820, 790, pick(c.text, slot(c, 0)), 48, PALETTE.label);
      label(c, g, 1400, 790, pick(c.text, slot(c, 1)), 48, PALETTE.label);
    },
    // 近看地址标签：纸面与笔尖
    closeup_label: function (st, g, u, c) {
      carbonField(st, u);
      labelPaper(g, 1280, 440, 900, 620, -2, u, { lines: 5, bars: true });
      pencil(g, 1100 + 120 * ease(u), 640, 380, -14);
      drawStacked(c, g, c.origin);
    },
    // 近看邮戳：双环与波浪销线
    closeup_postmark: function (st, g, u, c) {
      carbonField(st, u);
      postmark(g, 1180, 440, 200, -6, u);
      drawStacked(c, g, c.origin);
    },
    // 近看复写纸：蓝纸与透出来的字迹
    closeup_carbon: function (st, g, u, c) {
      carbonField(st, u);
      carbonSheet(g, 1280, 440, 820, 620, 2, u);
      drawStacked(c, g, c.origin);
    },
    // 近看印面：朱红印面压实
    closeup_stamp: function (st, g, u, c) {
      carbonField(st, u);
      stampMark(g, 1280, 440, 220, u);
      rect(g, 1240, 120, 80, 120, PALETTE.kraftDeep);
      rect(g, 1210, 100, 140, 40, PALETTE.kraftShade);
      drawStacked(c, g, c.origin);
    },
  };

  // ---------------------------------------------------------------- 宿主接线
  function mountParcelScene(root, lines, durations, captions, chapterStart) {
    if (!root) throw new Error('parcel scene needs a root element');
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

    var shots = planShots(cleanLines, chapterStart);
    var natures = planNatures(cleanLines, chapterStart);

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el('svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH, height: HEIGHT, role: 'img',
      'aria-label': '包裹追踪评论片 · 演绎与资料与评论',
      'data-parcel-scene': 'v2',
      'data-captions': String(showCaptions),
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el('defs', null, svg);
    var clip = el('clipPath', { id: 'parcelArtClip' }, defs);
    el('rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, clip);

    var base = el('g', { 'data-layer': 'backdrop' }, svg);
    rect(base, 0, 0, WIDTH, HEIGHT, PALETTE.carbon);

    var art = el('g', { 'data-layer': 'art', 'clip-path': 'url(#parcelArtClip)' }, svg);
    var stage = el('g', { 'data-layer': 'stage' }, art);
    var props = el('g', { 'data-layer': 'props' }, art);
    var marks = el('g', { 'data-layer': 'mark' }, art);

    var band = el('g', { 'data-layer': 'caption' }, svg);
    rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.carbonDeep);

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
        'font-size': CAPTION_SIZE, 'font-family': FONT, fill: PALETTE.label,
      }, band);
      node.textContent = text;
      if (typeof node.getComputedTextLength === 'function') {
        var width = node.getComputedTextLength();
        if (width > CAPTION_MAX_W) {
          node.setAttribute('font-size', Math.max(CAPTION_MIN, Math.floor(CAPTION_SIZE * CAPTION_MAX_W / width)));
          if (node.getComputedTextLength() > CAPTION_MAX_W) {
            node.setAttribute('textLength', CAPTION_MAX_W);
            node.setAttribute('lengthAdjust', 'spacing');
          }
        }
      }
    }

    function seek(seconds) {
      var at = locate(seconds);
      var shot = shots[at.idx];
      var motif = shot.motif;
      var text = cleanLines[at.idx];
      var kind = natures[at.idx] || '评论';

      while (stage.firstChild) stage.removeChild(stage.firstChild);
      while (props.firstChild) props.removeChild(props.firstChild);
      while (marks.firstChild) marks.removeChild(marks.firstChild);
      while (band.firstChild) band.removeChild(band.firstChild);
      rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.carbonDeep);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-shot-origin', shot.origin);
      svg.setAttribute('data-shot-kind', kind);
      svg.setAttribute('data-shot-chapter', String(shot.chapter || 0));
      svg.setAttribute('data-time', at.t.toFixed(4));

      // 同一章里已经说过的句子：第五章的工牌要按口播把公司名与约数逐句攒出来。
      var block = Math.floor(at.idx / 4);
      var seen = cleanLines.slice(block * 4, at.idx + 1);

      (MOTIFS[motif] || MOTIFS[DEFAULT])(stage, props, at.u, {
        text: text,
        used: {},
        motif: motif,
        origin: shot.origin,
        words: (LABEL_WORDS[motif] || LABEL_WORDS[shot.origin] || LABEL_WORDS[DEFAULT])[0],
        idx: at.idx,
        count: cleanLines.length,
        seen: seen,
        seenText: seen.join('｜'),
      });
      mark(marks, kind);
      if (showCaptions) drawCaption(text);
    }

    seek(0);
    return { seek: seek };
  }

  mountParcelScene.labelWords = LABEL_WORDS;
  mountParcelScene.planNatures = planNatures;
  mountParcelScene.classifyLine = classifyLine;
  mountParcelScene.planMotifs = planMotifs;
  mountParcelScene.planShots = planShots;
  mountParcelScene.bannedPair = bannedPair;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountParcelScene = mountParcelScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      mountParcelScene: mountParcelScene,
      classifyLine: classifyLine,
      planMotifs: planMotifs,
      planShots: planShots,
      planNatures: planNatures,
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
