/**
 * 里耶古井简牍片 · 青黑井水 / 浅竹黄 / 石绿拓印 纸雕场景
 *
 * Contract:
 *   window.mountBambooScene(root, lines, durations, captions = true) -> { seek(seconds) }
 *
 * Guarantees:
 *   - 纯确定性 seek(seconds)：乱序、重复、重入调用对同一时间戳产出完全相同的 SVG DOM 与像素；
 *     每一镜都从空画布重建，任何一镜都可以单独跳转得到，不依赖前一帧。
 *   - 纯 SVG DOM（createElementNS + textContent），不解析原始 HTML，无计时器、无随机数、无外链。
 *   - 1920x1080；所有画面严格收在 y=852 以上；底部 220px 只放一行可控字幕。
 *   - captions 为 false 时底部保持纯净，交给宿主叠字幕。
 *   - 每一帧都标明性质：考古演绎标「演绎」，机制示意标「示意」。
 *   - 画面上的词只取文案里真实出现的词；句中没有那个词就一个标注都不画，绝不替文案补字。
 *   - 同一帧不重复落同一个词（无叠字）；画面里不出现任何阿拉伯数字，乘号用墨线画出。
 *   - 按文案语义选择不同镜头，绝不按固定序号硬编码；
 *     没有命中任何路由的句子按前后语境回退到邻近镜头的近看，且相邻两镜绝不重复。
 */
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var ART_BOTTOM = 852;
  var BAND_TOP = 860;
  var CAPTION_MAX_W = 1680;
  var CAPTION_SIZE = 46;
  var CAPTION_MIN = 30;
  var MARK_SIZE = 34;
  var DEFAULT = 'well_lookdown';
  var FONT = '"Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Zen Hei","Microsoft YaHei","PingFang SC",sans-serif';

  var PALETTE = Object.freeze({
    water: '#12201F',
    waterDeep: '#0B1616',
    ripple: '#2E5554',
    stone: '#33474A',
    stoneLight: '#47605F',
    bamboo: '#E8D9A8',
    bambooDeep: '#CDB87C',
    bambooDark: '#A8905A',
    green: '#4F8A6E',
    greenDeep: '#2F5E4C',
    greenLight: '#7FB39A',
    ink: '#14181A',
    cord: '#8A6A3C',
    cordDeep: '#5E4524',
    shadow: 'rgba(6,12,12,0.38)',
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
    ['back_to_well', /回到井口|回到井|回到里耶|井口/],
    ['seven_times_eight', /七八|七×八|心算|五十六|手心|攥/],
    ['well_arithmetic', /算术题|井底/],
    ['tax_guess', /算税|算账|证明不了|可证明不了|推法/],
    ['seal_diagram', /封检|迁陵|洞庭/],
    ['tax', /赋税|田租|算赋|这笔账/],
    ['jiujiu_table', /九九|乘法表|口诀/],
    ['household', /户籍|户口/],
    ['post', /邮驿|驿站|邮费|公文怎么送/],
    ['justice', /司法|刑狱|律令|案件|审案|断案/],
    ['time_axis', /时间点|时间就对不上|算错的时间/],
    ['commandery_rollout', /郡县|推广|推向.*全国|秦统一|郡县制/],
    ['dual_track', /郡国并行|并行|并存|两套|双轨/],
    ['county_guess', /往上猜|两个选项|单给你一个县|猜/],
    ['kingdom_counties', /王国|封国|诸侯/],
    ['zhou_to_admin', /监察|刺史|巡查|行政|实权|办得怎么样/],
    ['zhou_eye', /看走眼|容易看错/],
    ['sui_abolish', /废郡|撤郡|隋文帝|隋代|隋朝|开皇|撤掉了郡/],
    ['way_and_road', /道和路|职责也有差别|换块牌子/],
    ['tang_song', /唐.{0,6}道|宋.{0,6}路|唐代|宋代/],
    ['county_unpacked', /拆成了一件件小事|县字留得久|规矩未必|这个大字/],
    ['look_aside', /目光|挪一点|先忍住/],
    ['well_lookdown', /里耶|古井|井|水面|简牍|出土/],
  ];

  function matchLine(text) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < ROUTES.length; i++) {
      if (ROUTES[i][1].test(s)) return ROUTES[i][0];
    }
    return null;
  }

  function classifyLine(text) { return matchLine(text) || DEFAULT; }

  // 相邻两镜撞车时换成的近看镜头：竹木纹、系绳、墨迹、石绿拓印。
  var CLOSEUP = {
    well_lookdown: 'closeup_rubbing', well_arithmetic: 'closeup_ink',
    seven_times_eight: 'closeup_ink', jiujiu_table: 'closeup_ink',
    household: 'closeup_ink', tax: 'closeup_grain', post: 'closeup_cord',
    justice: 'closeup_rubbing', seal_diagram: 'closeup_cord', tax_guess: 'closeup_ink',
    time_axis: 'closeup_cord', commandery_rollout: 'closeup_grain',
    dual_track: 'closeup_grain', county_guess: 'closeup_grain',
    kingdom_counties: 'closeup_cord', zhou_to_admin: 'closeup_cord',
    zhou_eye: 'closeup_rubbing', sui_abolish: 'closeup_cord',
    tang_song: 'closeup_grain', way_and_road: 'closeup_grain',
    county_unpacked: 'closeup_ink', look_aside: 'closeup_rubbing',
    back_to_well: 'closeup_rubbing',
    closeup_grain: 'closeup_cord', closeup_cord: 'closeup_ink',
    closeup_ink: 'closeup_rubbing', closeup_rubbing: 'closeup_grain',
  };
  var ROTATION = ['closeup_grain', 'closeup_cord', 'closeup_ink', 'closeup_rubbing'];

  function nextClose(m) {
    for (var i = 0; i < ROTATION.length; i++) {
      if (ROTATION[i] === m) return ROTATION[(i + 1) % ROTATION.length];
    }
    return ROTATION[0];
  }

  // 逐句路由后按前后语境回退，并保证相邻两镜绝不重复。
  function planMotifs(lines) {
    var raw = (Array.isArray(lines) ? lines : []).map(function (t) { return matchLine(t); });
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var prev = out.length ? out[out.length - 1] : null;
      var m = raw[i];
      var sentence = lines[i];
      if (m === 'seal_diagram' && /迁陵县/.test(sentence) && /洞庭郡/.test(sentence) && /寄出/.test(sentence)) m='address_route';
      if (m === 'county_guess' && /郡/.test(sentence) && /王国/.test(sentence)) m='county_answer';
      if (m === 'tang_song' && /宋代/.test(sentence) && /路/.test(sentence) && !/唐/.test(sentence)) m='song_road';
      if (!m) {
        // 没有命中任何路由：取后一句（没有就取前一句）那一镜的近看，语境跟着前后走。
        var next = null;
        for (var j = i + 1; j < raw.length; j++) { if (raw[j]) { next = raw[j]; break; } }
        m = CLOSEUP[next || prev || DEFAULT] || DEFAULT;
      }
      if (prev && m === prev) {
        m = CLOSEUP[m] || DEFAULT;
        if (m === prev) m = nextClose(m);
      }
      if(m==='closeup_grain' && i>0 && lines[i-1]!==sentence && /推广|推向.*全国/.test(sentence)) m='rollout_detail';
      out.push(m);
    }
    return out;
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
  function waterField(st) {
    rect(st, 0, 0, WIDTH, ART_BOTTOM, PALETTE.water);
    for (var y = 40; y < ART_BOTTOM; y += 46) {
      stroke(st, 0, y, WIDTH, y, PALETTE.ripple, 2, { opacity: 0.2 });
    }
  }

  // 俯视井口：石圈 + 青黑水面 + 一圈圈水纹
  function well(st, cx, cy, r) {
    circle(st, cx, cy, r + 60, PALETTE.stone);
    circle(st, cx, cy, r + 34, PALETTE.stoneLight);
    circle(st, cx, cy, r, PALETTE.waterDeep);
    for (var i = 1; i <= 4; i++) {
      ring(st, cx, cy, r - i * (r / 5), PALETTE.ripple, 3, { opacity: 0.5 - i * 0.08 });
    }
  }

  // 石绿拓印块：斑驳的绿底，给近看一层拓印质感
  function rubbing(g, x, y, w, h) {
    rect(g, x, y, w, h, PALETTE.greenDeep);
    rect(g, x + 10, y + 10, w - 20, h - 20, PALETTE.green);
    for (var r = 0; r < 6; r++) {
      for (var q = 0; q < 4; q++) {
        rect(g, x + 26 + q * ((w - 52) / 4), y + 26 + r * ((h - 52) / 6),
          (w - 52) / 4 - 14, (h - 52) / 6 - 16, PALETTE.greenLight,
          { opacity: (r + q) % 2 ? 0.35 : 0.2 });
      }
    }
    rect(g, x, y, w, h, PALETTE.ink, { opacity: 0.08 });
  }

  // 竹简：浅竹黄底、端头色深、细竖竹纹与一道竹节
  function slip(g, cx, cy, w, h, rot) {
    var s = group(g, 'translate(' + cx + ' ' + cy + ') rotate(' + (rot || 0) + ')');
    rect(s, -w / 2 + 6, -h / 2 + 8, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.bamboo);
    rect(s, -w / 2, -h / 2, w, 10, PALETTE.bambooDeep);
    rect(s, -w / 2, h / 2 - 8, w, 8, PALETTE.bambooDark);
    var n = Math.max(2, Math.floor(w / 14));
    for (var i = 1; i < n; i++) {
      var gx = -w / 2 + (w / n) * i;
      stroke(s, gx, -h / 2 + 12, gx, h / 2 - 10, PALETTE.bambooDeep, 1.4, { opacity: 0.55 });
    }
    stroke(s, -w / 2, -h / 2 + h * 0.32, w / 2, -h / 2 + h * 0.32, PALETTE.bambooDark, 2, { opacity: 0.6 });
    return s;
  }

  // 墨迹：一列短竖笔，只是笔画，不是任何文字
  function inkColumn(s, x, y0, y1, n, phase) {
    for (var i = 0; i < n; i++) {
      var span = (y1 - y0) / n;
      var a = y0 + span * i;
      var dx = ((i + phase) % 3 - 1) * 2;
      stroke(s, x + dx, a, x + dx, a + span * 0.6, PALETTE.ink, 5, { opacity: 0.85 });
    }
  }

  // 系绳：麻绳加绳结
  function cord(g, x1, y1, x2, y2, knots) {
    stroke(g, x1, y1, x2, y2, PALETTE.cordDeep, 9);
    stroke(g, x1, y1, x2, y2, PALETTE.cord, 5);
    for (var i = 0; i < knots; i++) {
      var t = knots === 1 ? 0.5 : i / (knots - 1);
      circle(g, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 10, PALETTE.cordDeep);
      circle(g, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 5, PALETTE.cord);
    }
  }

  // 文案里真实出现的词；同一帧不重复落同一个词，避免叠字。
  function label(c, g, x, y, text, size, fill) {
    if (!text || c.used[text]) return null;
    c.used[text] = true;
    var node = el('text', {
      x: x, y: y, 'text-anchor': 'middle', 'font-size': size || 52,
      'font-family': FONT, fill: fill || PALETTE.bamboo,
    }, g);
    node.textContent = text;
    return node;
  }

  function mark(g, kind) {
    var t = el('text', {
      x: WIDTH - 72, y: 82, 'text-anchor': 'end', 'font-size': MARK_SIZE,
      'font-family': FONT, fill: PALETTE.bamboo, opacity: 0.95,
    }, g);
    t.textContent = kind;
    rect(g, WIDTH - 72 - 76, 96, 76, 5, PALETTE.green);
  }

  // ---------------------------------------------------------------- 27 个镜头
  var MOTIFS = {
    // Keep the named relationships visible even when the preceding shot uses the same motif.
    address_route: function (st, g, u, c) {
      waterField(st);
      var t = ease(u);
      cord(g, 484, 463, 1436, 463, 5);
      slip(g, 395, 463, 340, 184, -3);
      slip(g, 1525, 463, 340, 184, 3);
      label(c, g, 395, 486, pick(c.text, ['迁陵县', '迁陵']), 70, PALETTE.ink);
      label(c, g, 1525, 486, pick(c.text, ['洞庭郡', '洞庭']), 70, PALETTE.ink);
      var packet = slip(g, 408 + 1104*t, 330-175*Math.sin(Math.PI*t), 208, 98, 8-16*t);
      cord(packet, 0, -50, 0, 50, 1);
      stroke(g, 1220, 430, 1275, 463, PALETTE.bamboo, 10);
      stroke(g, 1220, 496, 1275, 463, PALETTE.bamboo, 10);
    },
    county_answer: function (st, g, u, c) {
      var groupNode = group(g, 'translate(0 0)');
      MOTIFS.county_guess(st, groupNode, u, c);
      var side = ease(u);
      ring(g, 520, 230, 158, PALETTE.greenLight, 8, {opacity: 1-side*.65});
      ring(g, 1400, 230, 158, PALETTE.greenLight, 8, {opacity: side});
    },
    song_road: function (st, g, u, c) {
      waterField(st);
      var y = 175 + 90*ease(u);
      for(var i=0; i<5; i++) {
        var x=530+215*i;
        var sx=slip(g,x,410,150,544,(i-2)*2);
        if(i!==2) inkColumn(sx, 0,-210,210,8,i);
      }
      cord(g, 365, y, 1555, y, 3);
      label(c,g,960,452,pick(c.text,['路']),110,PALETTE.ink);
      label(c,g,286,428,pick(c.text,['宋代','宋']),66,PALETTE.bamboo);
    },

    // 井口俯视：水面一圈圈荡开，简牍一层层露出
    well_lookdown: function (st, g, u, c) {
      waterField(st);
      well(st, 960, 430, 300);
      var spots = [[880, 340, -6], [1040, 360, 5], [900, 500, 4], [1020, 510, -4]];
      for (var i = 0; i < spots.length; i++) {
        var p = ease(clamp((u + 0.25 - i * 0.2) / 0.4, 0, 1));
        if (p <= 0) continue;
        var w = group(g, 'translate(' + spots[i][0] + ' ' + spots[i][1] + ') scale(' + (0.6 + 0.4 * p).toFixed(3) + ')');
        w.setAttribute('opacity', p.toFixed(3));
        inkColumn(slip(w, 0, 0, 64, 220, spots[i][2]), 0, -80, 80, 5, i);
      }
      label(c, g, 300, 700, pick(c.text, ['里耶', '古井', '井']), 52, PALETTE.bamboo);
    },
    // 井底那道算术题：只画水面波纹，不画井圈，简面上落一个乘号记号
    well_arithmetic: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 4; i++) {
        ring(st, 960, 470, 130 + i * 75, PALETTE.ripple, 3, { opacity: 0.34 - i * 0.06 });
      }
      var a = slip(g, 760, 430, 150, 400, -4);
      var b = slip(g, 1160, 430, 150, 400, 4);
      stroke(a, -40, -30, 40, 50, PALETTE.ink, 10);
      stroke(a, 40, -30, -40, 50, PALETTE.ink, 10);
      var grow = ease(u);
      stroke(b, -40, -30, -40 + 80 * grow, -30 + 80 * grow, PALETTE.ink, 10, { opacity: grow.toFixed(3) });
      label(c, g, 300, 700, pick(c.text, ['算术题', '井底']), 52, PALETTE.bamboo);
    },
    // 心算：先只摆出七与八和乘号，答案那一简还缠着绳；句里出现五十六才解开
    seven_times_eight: function (st, g, u, c) {
      waterField(st);
      var t = c.text;
      var pair = t.indexOf('七八') >= 0 || t.indexOf('七×八') >= 0;
      var answer = pick(t, ['五十六']);
      slip(g, 560, 430, 170, 420, -3);
      slip(g, 1040, 430, 170, 420, 3);
      slip(g, 1420, 430, 300, 420, 0);
      // 乘号画在青黑水面上，用浅竹黄才看得清
      stroke(g, 762, 392, 838, 468, PALETTE.bamboo, 12);
      stroke(g, 838, 392, 762, 468, PALETTE.bamboo, 12);
      var open = answer ? ease(u) : 1-ease(u);
      cord(g, 1270, 330 - 80 * open, 1570, 330 - 80 * open, 2);
      cord(g, 1270, 530 + 80 * open, 1570, 530 + 80 * open, 2);
      label(c, g, 960, 150, pick(t, ['心算']), 52, PALETTE.bamboo);
      if (pair) {
        label(c, g, 560, 470, '七', 120, PALETTE.ink);
        label(c, g, 1040, 470, '八', 120, PALETTE.ink);
      }
      var result = label(c, g, 1420, 470, answer, 84, PALETTE.ink);
      if (result) result.setAttribute('opacity', ease(clamp((u-.46)*3,0,1)));
    },
    // 九九表：一行行排开的简，只给形制，不替文案补任何算式
    jiujiu_table: function (st, g, u, c) {
      waterField(st);
      var x0 = 960 - (9 * 46) / 2;
      for (var k = 1; k <= 9; k++) {
        var appear = ease(clamp((u + 0.25 - (k - 1) * 0.1) / 0.3, 0, 1));
        if (appear <= 0) continue;
        var row = group(g, 'translate(0 ' + (100 + (k - 1) * 84) + ')');
        row.setAttribute('opacity', appear.toFixed(3));
        for (var i = 0; i < k; i++) {
          inkColumn(slip(row, x0 + i * 46 + 23, 0, 36, 70, 0), 0, -22, 22, 2, k + i);
        }
      }
      label(c, g, 300, 300, pick(c.text, ['九九', '九九表']), 52, PALETTE.bamboo);
    },
    // 户籍：一册册简并排，绳越收越紧
    household: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 6; i++) {
        var p = ease(clamp((u + 0.3 - i * 0.12) / 0.3, 0, 1));
        if (p <= 0) continue;
        var s = slip(g, 700 + i * 78, 420, 70, 460, 0);
        s.setAttribute('opacity', p.toFixed(3));
        inkColumn(s, 0, -190, 190, 9, i);
      }
      var tighten = ease(u);
      cord(g, 660, 250 + 20 * tighten, 1140, 250 + 20 * tighten, 3);
      cord(g, 660, 590 - 20 * tighten, 1140, 590 - 20 * tighten, 3);
      label(c, g, 300, 300, pick(c.text, ['户籍', '户口']), 52, PALETTE.bamboo);
    },
    // 赋税：三束简各自扎紧，下面一条长简逐笔记账
    tax: function (st, g, u, c) {
      waterField(st);
      var xs = [520, 960, 1400];
      for (var b = 0; b < 3; b++) {
        var p = ease(clamp((u + 0.3 - b * 0.15) / 0.3, 0, 1));
        if (p <= 0) continue;
        for (var i = 0; i < 3; i++) {
          var s = slip(g, xs[b] - 70 + i * 70, 380, 60, 380, 0);
          s.setAttribute('opacity', p.toFixed(3));
          inkColumn(s, 0, -150, 150, 7, b + i);
        }
        cord(g, xs[b] - 100, 380, xs[b] + 100, 380, 2);
      }
      var tally = slip(g, 960, 700, 900, 90, 0);
      for (var k = 0; k < 9; k++) {
        var tp = ease(clamp((u + 0.2 - k * 0.08) / 0.25, 0, 1));
        if (tp <= 0) continue;
        stroke(tally, -400 + k * 100, -24, -400 + k * 100, 24, PALETTE.ink, 6, { opacity: tp.toFixed(3) });
      }
      label(c, g, 300, 200, pick(c.text, ['赋税', '田租', '算赋']), 52, PALETTE.bamboo);
    },
    // 邮驿：一根长绳串起几处绳结，一枚简沿着绳一站站传过去
    post: function (st, g, u, c) {
      waterField(st);
      cord(g, 200, 430, 1720, 430, 0);
      var knots = [320, 640, 960, 1280, 1600];
      for (var i = 0; i < knots.length; i++) {
        circle(g, knots[i], 430, 14, PALETTE.cordDeep);
        inkColumn(slip(g, knots[i], 560, 44, 120, 0), 0, -40, 40, 3, i);
      }
      var at = along([[320, 330], [640, 320], [960, 330], [1280, 320], [1600, 330]], ease(u));
      inkColumn(slip(g, at.x, at.y, 70, 200, at.rot * 0.15), 0, -70, 70, 4, 2);
      label(c, g, 300, 200, pick(c.text, ['邮驿', '驿站']), 52, PALETTE.bamboo);
    },
    // 司法：一册简里单抽出一枚，墨圈圈住，旁边压着封检
    justice: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 3; i++) {
        inkColumn(slip(g, 600 + i * 80, 430, 64, 440, 0), 0, -180, 180, 8, i);
      }
      cord(g, 560, 300, 800, 300, 2);
      cord(g, 560, 560, 800, 560, 2);
      inkColumn(slip(g, 1100, 430, 64, 440, 0), 0, -180, 180, 8, 5);
      var grow = ease(u);
      ring(g, 1100, 430, 60 + 60 * grow, PALETTE.bamboo, 8, { opacity: grow.toFixed(3) });
      rect(g, 1298, 348, 180, 180, PALETTE.shadow);
      rect(g, 1290, 340, 180, 180, PALETTE.green);
      rect(g, 1306, 356, 148, 148, PALETTE.greenDeep);
      rect(g, 1320, 370, 120, 120, PALETTE.greenLight);
      cord(g, 1290, 430, 1470, 430, 2);
      label(c, g, 300, 200, pick(c.text, ['司法']), 52, PALETTE.bamboo);
    },
    // 封检图解：封检压在上面，两枚简由绳系在一起
    seal_diagram: function (st, g, u, c) {
      waterField(st);
      // 先看到墨迹，再看到封检。内容被遮住，不能凭收件地推断公文写了什么。
      if (/里面写|光看封检/.test(c.text)) {
        for (var j = 0; j < 6; j++) {
          inkColumn(slip(g, 745 + j * 86, 454, 80, 448, 0), 0, -180, 180, 8, j);
        }
        cord(g, 690, 315, 1230, 315, 2);
        cord(g, 690, 586, 1230, 586, 2);
        var coverX = 330 + 630 * ease(Math.min(1, u * 1.55));
        var lid = group(g, 'translate(' + coverX + ',454)');
        slip(lid, 0, 0, 526, 470, 0);
        cord(lid, -270, -139, 270, -139, 3);
        cord(lid, -270, 132, 270, 132, 3);
        rect(lid, -112, -62, 224, 124, PALETTE.greenDeep);
        label(c, g, coverX, 474, pick(c.text, ['封检']), 56, PALETTE.bamboo);
        var tail = ease(Math.max(0, (u - .58) / .42));
        ring(g, 960, 315, 15 + 52 * tail, PALETTE.greenDeep, 7, {opacity:1-tail});
        return;
      }
      var cordX = 850+220*ease(u);
      circle(g, cordX, 580, 18, PALETTE.greenDeep);
      ring(g, cordX, 580, 25, PALETTE.greenLight, 6);
      rect(st, 838, 210, 260, 200, PALETTE.shadow);
      rect(st, 830, 200, 260, 200, PALETTE.green);
      rect(st, 846, 216, 228, 168, PALETTE.greenDeep);
      rect(st, 862, 232, 196, 136, PALETTE.greenLight);
      slip(g, 700, 580, 300, 150, -2);
      slip(g, 1220, 580, 300, 150, 2);
      cord(g, 960, 400, 700, 505, 1);
      cord(g, 960, 400, 1220, 505, 1);
      cord(g, 850, 580, 1070, 580, 2);
      label(c, g, 960, 320, pick(c.text, ['封检']), 56, PALETTE.ink);
      label(c, g, 700, 600, pick(c.text, ['迁陵县', '迁陵']), 56, PALETTE.ink);
      label(c, g, 1220, 600, pick(c.text, ['洞庭郡', '洞庭']), 56, PALETTE.ink);
    },
    // 算税猜想：一册简用虚绳牵向一枚还没落墨的简，笔画越写越淡
    tax_guess: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 3; i++) inkColumn(slip(g, 420 + i * 78, 430, 70, 440, 0), 0, -180, 180, 8, i);
      cord(g, 380, 300, 620, 300, 2);
      cord(g, 380, 560, 620, 560, 2);
      for (var k = 0; k < 8; k++) stroke(g, 700 + k * 90, 430, 760 + k * 90, 430, PALETTE.cord, 6, { opacity: 0.7 });
      var guess = slip(g, 1500, 430, 150, 440, 0);
      var grow = ease(u);
      stroke(guess, 0, -150, 0, -150 + 300 * grow, PALETTE.ink, 8, { opacity: (1 - 0.6 * grow).toFixed(3) });
      label(c, g, 300, 200, pick(c.text, ['算税', '算账', '推法', '证明不了']), 52, PALETTE.bamboo);
    },
    // 时间点：一根长绳上几处绳结，被放错位置的一枚简挪到正确的结上
    time_axis: function (st, g, u, c) {
      waterField(st);
      cord(g, 240, 520, 1680, 520, 4);
      var knots = [420, 760, 1100, 1440];
      for (var i = 0; i < knots.length; i++) circle(g, knots[i], 520, 13, PALETTE.cordDeep);
      inkColumn(slip(g, 420, 330, 80, 300, 0), 0, -110, 110, 5, 1);
      inkColumn(slip(g, 1440, 330, 80, 300, 0), 0, -110, 110, 5, 2);
      var mx = 760 + (1100 - 760) * ease(u);
      inkColumn(slip(g, mx, 330, 80, 300, 0), 0, -110, 110, 5, 3);
      label(c, g, 960, 700, pick(c.text, ['时间点', '时间', '推广', '发明']), 52, PALETTE.bamboo);
    },
    // 郡县推广：一枚枚简沿长绳一路排开
    commandery_rollout: function (st, g, u, c) {
      waterField(st);
      cord(g, 220, 430, 1700, 430, 5);
      for (var i = 0; i < 6; i++) {
        var p = ease(clamp((u + 0.3 - i * 0.12) / 0.3, 0, 1));
        if (p <= 0) continue;
        var s = slip(g, 320 + i * 240, 430, 80, 300, 0);
        s.setAttribute('opacity', p.toFixed(3));
        inkColumn(s, 0, -110, 110, 5, i);
      }
      label(c, g, 320, 700, pick(c.text, ['郡县', '郡']), 56, PALETTE.bamboo);
      label(c, g, 1520, 700, pick(c.text, ['县']), 56, PALETTE.bamboo);
    },
    // 郡国并行：两行长简各自系着绳并行推进，不画层级框
    dual_track: function (st, g, u, c) {
      waterField(st);
      var rows = [300, 560];
      var shift = ease(u) * 120;
      for (var r = 0; r < 2; r++) {
        slip(g, 960, rows[r], 1100, 110, 0);
        for (var i = 0; i < 4; i++) {
          var x = 560 + i * 240 + (r === 0 ? shift : -shift);
          inkColumn(slip(g, x, rows[r] - 60, 60, 170, 0), 0, -60, 60, 4, i + r);
        }
        cord(g, 420, rows[r], 1500, rows[r], 3);
      }
      label(c, g, 300, 320, pick(c.text, ['郡']), 56, PALETTE.bamboo);
      label(c, g, 300, 580, pick(c.text, ['王国', '封国', '诸侯国', '国']), 56, PALETTE.bamboo);
    },
    // 王国里仍有县：一枚大简上照样系着几枚小简
    kingdom_counties: function (st, g, u, c) {
      waterField(st);
      slip(g, 960, 430, 900, 300, 0);
      stroke(g,550,596,550+820*ease(u),596,PALETTE.greenLight,9);
      for (var i = 0; i < 3; i++) {
        inkColumn(slip(g, 700 + i * 260, 430, 80, 240, 0), 0, -90, 90, 4, i);
      }
      cord(g, 560, 330, 1360, 330, 3);
      label(c, g, 590, 480, pick(c.text, ['王国', '封国', '诸侯国']), 56, PALETTE.ink);
      label(c, g, 960, 640, pick(c.text, ['县']), 56, PALETTE.bamboo);
    },
    // 单给一个县字往上猜：一枚简在下面，两根绳通向两个空位
    county_guess: function (st, g, u, c) {
      waterField(st);
      slip(g, 960, 640, 200, 160, 0);
      cord(g, 900, 560, 900-380*ease(u), 560-260*ease(u), 1);
      cord(g, 1020, 560, 1020+380*ease(u), 560-260*ease(u), 1);
      slip(g, 520, 230, 200, 160, 0);
      slip(g, 1400, 230, 200, 160, 0);
      label(c, g, 960, 660, pick(c.text, ['县']), 56, PALETTE.ink);
      label(c, g, 520, 250, pick(c.text, ['郡']), 56, PALETTE.ink);
      label(c, g, 1400, 250, pick(c.text, ['王国', '封国', '国']), 56, PALETTE.ink);
    },
    // 州容易看走眼：两枚简并排，一枚被圈出来
    zhou_eye: function (st, g, u, c) {
      waterField(st);
      inkColumn(slip(g, 760, 430, 120, 440, -3), 0, -180, 180, 8, 1);
      inkColumn(slip(g, 1160, 430, 120, 440, 3), 0, -180, 180, 8, 2);
      var grow = ease(u);
      ring(g, 1160, 430, 100 + 40 * grow, PALETTE.bamboo, 6, { opacity: (0.3 + 0.7 * grow).toFixed(3) });
      label(c, g, 300, 200, pick(c.text, ['州', '看走眼']), 52, PALETTE.bamboo);
    },
    // 州从监察到行政：墨点沿长简巡查，走过的地方被压成一道实线
    zhou_to_admin: function (st, g, u, c) {
      waterField(st);
      var s = slip(g, 960, 430, 1300, 150, 0);
      var x0 = 360;
      var x1 = 1560;
      var xm = x0 + (x1 - x0) * ease(u);
      if (xm > x0) stroke(s, x0 - 960, 0, xm - 960, 0, PALETTE.ink, 12);
      for (var x = xm; x < x1; x += 60) {
        stroke(s, x - 960, 0, x - 960 + 22, 0, PALETTE.ink, 5, { opacity: 0.35 });
      }
      circle(s, xm - 960, 0, 14, PALETTE.ink);
      cord(g, 300, 355, 300, 505, 1);
      cord(g, 1620, 355, 1620, 505, 1);
      label(c, g, 500, 640, pick(c.text, ['监察']), 56, PALETTE.bamboo);
      label(c, g, 1420, 640, pick(c.text, ['行政']), 56, PALETTE.bamboo);
    },
    // 隋废郡：三枚简里中间那一枚被抽出来、淡出，绳还系着剩下两枚
    sui_abolish: function (st, g, u, c) {
      waterField(st);
      var out = ease(u);
      inkColumn(slip(g, 760, 430, 80, 460, 0), 0, -190, 190, 8, 1);
      inkColumn(slip(g, 960, 430, 80, 460, 0), 0, -190, 190, 8, 2);
      var wrap = group(g, 'translate(' + (860 + 440 * out).toFixed(2) + ' ' + (430 + 90 * out).toFixed(2) + ') rotate(' + (12 * out).toFixed(2) + ')');
      wrap.setAttribute('opacity', (1 - 0.75 * out).toFixed(3));
      inkColumn(slip(wrap, 0, 0, 80, 460, 0), 0, -190, 190, 8, 3);
      label(c, wrap, 0, 20, pick(c.text, ['郡']), 72, PALETTE.ink);
      cord(g, 700, 250, 1020, 250, 2);
      cord(g, 700, 610, 1020, 610, 2);
    },
    // 唐道宋路：一束简散开重新系成宽排
    tang_song: function (st, g, u, c) {
      waterField(st);
      var spread = ease(u);
      for (var i = 0; i < 6; i++) {
        var x = 960 + (i - 2.5) * (18 + 150 * spread);
        inkColumn(slip(g, x, 430, 76, 460, 0), 0, -190, 190, 8, i);
      }
      cord(g, 960 - 130 - 300 * spread, 260, 960 + 130 + 300 * spread, 260, 3);
      cord(g, 960 - 130 - 300 * spread, 600, 960 + 130 + 300 * spread, 600, 3);
      label(c, g, 700, 770, pick(c.text, ['道']), 56, PALETTE.bamboo);
      label(c, g, 1220, 770, pick(c.text, ['路']), 56, PALETTE.bamboo);
    },
    // 道与路：两枚简并排，绳一样系着，墨迹疏密不同
    way_and_road: function (st, g, u, c) {
      waterField(st);
      var a = slip(g, 700, 430, 260, 420, -2);
      ring(g, 700+520*ease(u), 430, 208, PALETTE.greenLight, 8);
      var b = slip(g, 1220, 430, 260, 420, 2);
      inkColumn(a, -70, -170, 170, 7, 1);
      inkColumn(a, 70, -170, 170, 7, 2);
      inkColumn(b, 0, -170, 170, 7, 3);
      cord(g, 570, 250, 830, 250, 2);
      cord(g, 1090, 250, 1350, 250, 2);
      cord(g, 570, 610, 830, 610, 2);
      cord(g, 1090, 610, 1350, 610, 2);
      label(c, g, 700, 700, pick(c.text, ['道']), 56, PALETTE.bamboo);
      label(c, g, 1220, 700, pick(c.text, ['路']), 56, PALETTE.bamboo);
    },
    // 把县拆成一件件小事：一枚大简散成四枚小简
    county_unpacked: function (st, g, u, c) {
      waterField(st);
      var spread = ease(u);
      slip(g, 420, 430, 260, 420, 0);
      for (var i = 0; i < 4; i++) {
        var s = slip(g, 820 + i * 260 * spread, 430, 90, 300, 0);
        s.setAttribute('opacity', ease(clamp(spread * 1.4 - i * 0.1, 0, 1)).toFixed(3));
        inkColumn(s, 0, -110, 110, 5, i);
      }
      label(c, g, 420, 470, pick(c.text, ['县']), 72, PALETTE.ink);
    },
    // 目光挪开：井圈往一边让，简牍从另一边进画
    look_aside: function (st, g, u, c) {
      waterField(st);
      var shift = ease(u);
      well(st, 1500 - 120 * shift, 430, 220);
      for (var i = 0; i < 3; i++) {
        inkColumn(slip(g, 240 + i * 130 + 220 * shift, 430, 90, 420, 0), 0, -170, 170, 7, i);
      }
      cord(g, 200 + 220 * shift, 300, 600 + 220 * shift, 300, 2);
      cord(g, 200 + 220 * shift, 560, 600 + 220 * shift, 560, 2);
      label(c, g, 300, 700, pick(c.text, ['目光', '挪']), 52, PALETTE.bamboo);
    },
    // 回到井口：简牍沉回水里，水面合拢
    back_to_well: function (st, g, u, c) {
      waterField(st);
      rubbing(st, 180, 200, 420, 460);
      well(st, 1180, 440, 280);
      var spots = [[1100, 350, -5], [1260, 380, 4], [1120, 520, 3], [1250, 530, -3]];
      for (var i = 0; i < spots.length; i++) {
        var p = 1 - ease(clamp((u - i * 0.15) / 0.55, 0, 1));
        if (p <= 0) continue;
        var w = group(g, 'translate(' + spots[i][0] + ' ' + spots[i][1] + ') scale(' + (0.6 + 0.4 * p).toFixed(3) + ')');
        w.setAttribute('opacity', p.toFixed(3));
        inkColumn(slip(w, 0, 0, 64, 220, spots[i][2]), 0, -80, 80, 5, i + 2);
      }
      label(c, g, 390, 740, pick(c.text, ['井口', '井']), 56, PALETTE.bamboo);
    },
    rollout_detail: function (st,g,u,c) {
      waterField(st);
      for(var i=0;i<3;i++) {
        var s=slip(g,480+i*480,430,420,700,0);
        for (var j=0;j<4;j++) {
          var amount = ease(clamp((u*1.6-i*.25-j*.06),0,1));
          inkColumn(s,-126+j*84,-226,-226+434*amount,7,i+j);
        }
        if(i===0) label(c,s,0,305,pick(c.text,['郡县']),56,PALETTE.ink);
        if(i===2) label(c,s,0,305,pick(c.text,['县']),56,PALETTE.ink);
      }
    },
    // 近看竹木纹
    closeup_grain: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 3; i++) {
        var s = slip(g, 480 + i * 480, 430, 420, 700, 0);
        for (var k = 0; k < 12; k++) {
          stroke(s, -190 + k * 34, -330, -190 + k * 34, 330, PALETTE.bambooDark, 2, { opacity: 0.5 });
        }
      }
    },
    // 近看系绳
    closeup_cord: function (st, g, u, c) {
      waterField(st);
      slip(g, 960, 430, 1500, 620, 0);
      cord(g, 300, 300, 1620, 300, 4);
      cord(g, 300, 560, 1620, 560, 4);
      for (var i = 0; i < 3; i++) {
        var xpos = 520+i*440;
        ring(g, xpos,430,34+55*ease(u),PALETTE.cordDeep,6,{opacity:clamp(1-Math.abs(2*u-i),0,1)});
        circle(g, 520 + i * 440, 430, 26, PALETTE.cordDeep);
        circle(g, 520 + i * 440, 430, 12, PALETTE.cord);
      }
    },
    // 近看墨迹
    closeup_ink: function (st, g, u, c) {
      waterField(st);
      for (var i = 0; i < 4; i++) {
        var s = slip(g, 390 + i * 380, 430, 300, 700, 0);
        inkColumn(s, -90, -300, 300, 12, i);
        inkColumn(s, 0, -300, -300+600*ease(u), 12, i + 1);
        inkColumn(s, 90, -300, 300, 12, i + 2);
      }
    },
    // 近看石绿拓印
    closeup_rubbing: function (st, g, u, c) {
      waterField(st);
      rubbing(st, 300, 130, 1320, 620);
      for (var i = 0; i < 4; i++) {
        inkColumn(slip(g, 520 + i * 290, 430, 150, 480, 0), 0, -190, 190, 8, i);
      }
    },
  };

  // 每个镜头的性质：考古演绎标演绎，机制示意标示意。
  var KIND = {
    rollout_detail:'示意',address_route:'示意', county_answer:'示意', song_road:'示意',
    well_lookdown: '演绎', well_arithmetic: '演绎', seven_times_eight: '演绎',
    jiujiu_table: '演绎', household: '演绎', tax: '演绎', post: '演绎',
    justice: '演绎', look_aside: '演绎', back_to_well: '演绎',
    closeup_grain: '演绎', closeup_cord: '演绎', closeup_ink: '演绎', closeup_rubbing: '演绎',
    seal_diagram: '示意', tax_guess: '示意', time_axis: '示意', commandery_rollout: '示意',
    dual_track: '示意', kingdom_counties: '示意', county_guess: '示意',
    zhou_eye: '示意', zhou_to_admin: '示意', sui_abolish: '示意',
    tang_song: '示意', way_and_road: '示意', county_unpacked: '示意',
  };

  function mountBambooScene(root, lines, durations, captions) {
    if (!root) throw new Error('bamboo scene needs a root element');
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

    var motifs = planMotifs(cleanLines);

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el('svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH, height: HEIGHT, role: 'img',
      'aria-label': '里耶古井简牍 · 演绎与示意',
      'data-bamboo-scene': 'v2',
      'data-captions': String(showCaptions),
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el('defs', null, svg);
    var clip = el('clipPath', { id: 'bambooArtClip' }, defs);
    el('rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, clip);

    var base = el('g', { 'data-layer': 'backdrop' }, svg);
    rect(base, 0, 0, WIDTH, HEIGHT, PALETTE.water);

    var art = el('g', { 'data-layer': 'art', 'clip-path': 'url(#bambooArtClip)' }, svg);
    var stage = el('g', { 'data-layer': 'stage' }, art);
    var props = el('g', { 'data-layer': 'props' }, art);
    var marks = el('g', { 'data-layer': 'mark' }, art);

    var band = el('g', { 'data-layer': 'caption' }, svg);
    rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.waterDeep);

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
        'font-size': CAPTION_SIZE, 'font-family': FONT, fill: PALETTE.bamboo,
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
      var motif = motifs[at.idx];

      while (stage.firstChild) stage.removeChild(stage.firstChild);
      while (props.firstChild) props.removeChild(props.firstChild);
      while (marks.firstChild) marks.removeChild(marks.firstChild);
      while (band.firstChild) band.removeChild(band.firstChild);
      rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.waterDeep);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-shot-kind', KIND[motif] || '演绎');
      svg.setAttribute('data-time', at.t.toFixed(4));

      (MOTIFS[motif] || MOTIFS[DEFAULT])(stage, props, at.u, { text: cleanLines[at.idx], used: {} });
      mark(marks, KIND[motif] || '演绎');
      if (showCaptions) drawCaption(cleanLines[at.idx]);
    }

    seek(0);
    return { seek: seek };
  }

  mountBambooScene.classifyLine = classifyLine;
  mountBambooScene.planMotifs = planMotifs;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountBambooScene = mountBambooScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountBambooScene: mountBambooScene, classifyLine: classifyLine, planMotifs: planMotifs };
  }
})(typeof window !== 'undefined' ? window : globalThis);
