/**
 * 云端历史片《一封请示投到哪里》· 深靛蓝木版套色纸雕场景（v2）
 *
 * Contract:
 *   window.mountDispatchScene(root, lines, durations, captions = true) -> { seek(seconds) }
 *
 * Guarantees:
 *   - 纯确定性 seek(seconds)：乱序、重复、重入调用对同一时间戳产出完全相同的 SVG DOM 与像素。
 *   - 纯 SVG DOM（createElementNS + textContent），不解析原始 HTML，无计时器、无随机数、无外链。
 *   - 1920x1080；所有纸雕严格收在 y=852 以上；底部 220px 只放一行可控字幕。
 *   - captions 为 false 时底部保持纯净，交给宿主叠字幕。
 *   - 每一帧虚构画面都带小字「演绎」；机制示意不画疆域，不出现固定层级数。
 *   - 层级标注只取文案里真实出现的词：句中没有那个词就一个标注都不画，绝不替文案补字。
 *   - 按文案语义路由到 10 个叙事有别的镜头，绝不按固定序号硬编码。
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
  var BIRD_SCALE = 1.7;
  var FONT = '"Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Zen Hei","Microsoft YaHei","PingFang SC",sans-serif';

  var PALETTE = Object.freeze({
    indigo: '#1B2A4A',
    indigoDeep: '#121C33',
    indigoPrint: '#3A579B',
    indigoLight: '#5578BF',
    rice: '#EFE6D2',
    riceDeep: '#D9CDB2',
    paper: '#F7F2E6',
    paperShade: '#E4DAC4',
    cinnabar: '#C0392B',
    cinnabarDeep: '#93281D',
    cinnabarLight: '#DA5B4C',
    ink: '#101624',
    desk: '#33261A',
    deskLight: '#4A3826',
    shadow: 'rgba(8,12,22,0.34)',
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
  function poly(g, pts, fill, extra) {
    var s = pts.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(2); }).join(' ');
    return el('polygon', merge({ points: s, fill: fill }, extra), g);
  }
  function stroke(g, x1, y1, x2, y2, color, width, extra) {
    return el('line', merge({
      x1: x1, y1: y1, x2: x2, y2: y2, stroke: color,
      'stroke-width': width, 'stroke-linecap': 'round',
    }, extra), g);
  }
  function dashes(g, x1, y1, x2, y2, color, width, dash) {
    var len = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
    if (len <= 0) return;
    var n = Math.max(1, Math.floor(len / (dash * 2)));
    for (var i = 0; i < n; i++) {
      var a = (i * 2 * dash) / len;
      var b = (i * 2 * dash + dash) / len;
      stroke(g, x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b, color, width);
    }
  }
  function pathLine(g, pts, color, width) {
    for (var i = 1; i < pts.length; i++) {
      stroke(g, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], color, width);
    }
  }
  // 沿折痕折线上的一点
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
  // 桌面近景两条放在最前：只要文案明说拆开或折起，就先给桌面动作，不再画机制线框。
  var ROUTES = [
    ['later', /唐.*州.*道|宋.*路.*元.*省/],
    ['levels', /州管郡.*郡再管县|州直接管县|郡下面有县/],
    ['dual_track', /一边是郡.*一边是王国/],
    ['address', /收件人|哪一朝|照抄.*两千年|照抄.*地址|写请示/],
    ['flight', /飞.*扑|纸鸟落在|当邮路|到了汉初|秦朝的关键|秦朝究竟|送回你手|看人怎么办事/],
    ['desk_unfold', /拆开|拆封|展开|铺开|摊开|抽出|打开/],
    ['desk_fold', /折起|折好|收起|合上|叠好|封好|装回|揣进/],
    ['sui_abolish_commandery', /废郡|撤郡|隋文帝|隋代|隋朝|开皇/],
    ['tang_jimi_exception', /羁縻|世袭|边疆|首领|例外|特殊/],
    ['kingdom_has_counties', /封国|王国|诸侯|国内有县|王国内|封地/],
    ['dual_track', /郡国并行|并行|并存|两套|双轨/],
    ['zhou_from_inspection', /监察|巡查|刺史|州|行政|实权|层级/],
    ['county_names_endure', /县名|县制(?!推向)|基层|延续|至今|名字|不变/],
    ['commandery_rollout', /郡县|推广|废分封|统属|收归|中枢|中央|任命/],
  ];

  function classifyLine(text) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < ROUTES.length; i++) {
      if (ROUTES[i][1].test(s)) return ROUTES[i][0];
    }
    return 'seal_and_fold';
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
  function carve(st, y0, y1, step, alpha) {
    for (var y = y0; y < y1; y += step) {
      stroke(st, 0, y, WIDTH, y, PALETTE.rice, 1.6, { opacity: alpha });
    }
  }

  // 桌面近景台面：深木色，替掉通篇的刻线背景
  function deskSurface(st) {
    rect(st, 0, 0, WIDTH, ART_BOTTOM, PALETTE.desk);
    for (var y = 96; y < ART_BOTTOM; y += 152) rect(st, 0, y, WIDTH, 6, PALETTE.deskLight);
    for (var x = 160; x < WIDTH; x += 400) {
      stroke(st, x, 0, x - 46, ART_BOTTOM, PALETTE.deskLight, 3, { opacity: 0.5 });
    }
    rect(st, 0, 0, WIDTH, 150, PALETTE.indigoDeep, { opacity: 0.42 });
  }

  // 机制图的浅色纸面底：把深蓝块从深蓝背景里托出来，同时少画线框
  function paperGround(g, x, y, w, h) {
    rect(g, x + 10, y + 12, w, h, PALETTE.shadow);
    rect(g, x, y, w, h, PALETTE.rice);
    rect(g, x + 14, y + 14, w - 28, h - 28, PALETTE.paper);
    stroke(g, x + 14, y + h / 2, x + w - 14, y + h / 2, PALETTE.riceDeep, 2);
    return g;
  }

  // 文案里真实出现的层级词；没有就不画
  function label(g, x, y, text, size, fill) {
    if (!text) return null;
    var node = el('text', {
      x: x, y: y, 'text-anchor': 'middle', 'font-size': size || 44,
      'font-family': FONT, fill: fill || PALETTE.ink,
    }, g);
    node.textContent = text;
    return node;
  }

  // 被撤掉的那一档：浅纸签托底 + 墨字，保证折平淡出后这个词仍然读得出来
  function struckLabel(g, x, y, text, size) {
    if (!text) return null;
    rect(g, x - 75 + 5, y - 31 + 6, 150, 62, PALETTE.shadow);
    rect(g, x - 75, y - 31, 150, 62, PALETTE.paper);
    rect(g, x - 75, y - 31, 150, 8, PALETTE.cinnabar);
    return label(g, x, y + 16, text, size, PALETTE.ink);
  }

  // 折好的请示：纸面 + 套色错位 + 折痕
  function sheet(g, x, y, w, h, rot) {
    var s = group(g, 'translate(' + x + ' ' + y + ') rotate(' + rot + ')');
    rect(s, -w / 2 + 10, -h / 2 + 12, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, PALETTE.paper);
    rect(s, -w / 2 + 8, -h / 2 + 8, w - 16, h - 16, PALETTE.rice, { opacity: 0.55 });
    stroke(s, -w / 2, -h / 6, w / 2, -h / 6, PALETTE.riceDeep, 3);
    stroke(s, -w / 2, h / 6, w / 2, h / 6, PALETTE.riceDeep, 3);
    stroke(s, -w / 6, -h / 2, -w / 6, h / 2, PALETTE.riceDeep, 2);
    return s;
  }

  // 朱砂纸封：只有几何刻线，没有任何文字
  function seal(g, x, y, s, rot) {
    var q = group(g, 'translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + s + ')');
    rect(q, -46 + 5, -46 + 6, 92, 92, PALETTE.shadow);
    rect(q, -46, -46, 92, 92, PALETTE.cinnabar);
    rect(q, -36, -36, 72, 72, PALETTE.cinnabarDeep);
    rect(q, -28, -28, 56, 56, PALETTE.cinnabar);
    rect(q, -28, -3, 56, 6, PALETTE.cinnabarLight);
    return q;
  }

  // 纸鸟信使：放大并加墨线轮廓，压在浅纸与深台上都读得清
  function bird(g, x, y, s, rot, flap) {
    var b = group(g, 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + rot.toFixed(2) + ') scale(' + (s * BIRD_SCALE) + ')');
    var edge = { stroke: PALETTE.ink, 'stroke-width': 2.6, 'stroke-linejoin': 'round' };
    poly(b, [[-60, 0], [40, -34], [52, 6]], PALETTE.paper, edge);
    poly(b, [[-10, -6], [-52, -52 - 26 * flap], [26, -24]], PALETTE.rice, edge);
    poly(b, [[-60, 0], [-104, 18], [-56, 14]], PALETTE.riceDeep, edge);
    poly(b, [[52, 6], [82, 2], [54, -8]], PALETTE.cinnabar, edge);
    circle(b, 34, -8, 4, PALETTE.ink);
    return b;
  }

  // 县治小纸签：靛蓝块 + 浅米横条，抽象几何，不写任何地名
  function tab(g, x, y, s) {
    var t = group(g, 'translate(' + x + ' ' + y + ') scale(' + (s * 1.5) + ')');
    rect(t, -30 + 4, -22 + 5, 60, 44, PALETTE.shadow);
    rect(t, -30, -22, 60, 44, PALETTE.indigoPrint);
    rect(t, -30, -22, 60, 10, PALETTE.cinnabar);
    rect(t, -18, -2, 36, 6, PALETTE.rice);
    return t;
  }

  // 层级横档
  function rung(g, x, y, w, h, fill) {
    var hh = h * 1.25;
    rect(g, x - w / 2 + 6, y - hh / 2 + 7, w, hh, PALETTE.shadow);
    rect(g, x - w / 2, y - hh / 2, w, hh, fill);
  }

  function dots(g, x, y, color) {
    for (var i = 0; i < 3; i++) circle(g, x + i * 22, y, 5, color);
  }

  // 折页：dir 为 -1 向左展开、+1 向右展开；f 为展开程度
  function foldPanel(g, hingeX, y, w, h, dir, f) {
    var k = Math.max(0.03, f);
    var s = group(g, 'translate(' + hingeX + ' ' + y + ') scale(' + (dir * k) + ' 1)');
    rect(s, 0, 0, w, h, PALETTE.paper);
    rect(s, 14, 14, w - 28, h - 28, PALETTE.rice, { opacity: 0.6 });
    for (var i = 1; i < 6; i++) stroke(s, 30, (h / 6) * i, w - 30, (h / 6) * i, PALETTE.riceDeep, 3);
    rect(s, 0, 0, w, h, PALETTE.ink, { opacity: 0.42 * (1 - f) });
    return s;
  }

  function mark(g) {
    var t = el('text', {
      x: WIDTH - 72, y: 82, 'text-anchor': 'end', 'font-size': MARK_SIZE,
      'font-family': FONT, fill: PALETTE.rice, opacity: 0.95,
    }, g);
    t.textContent = '演绎';
    rect(g, WIDTH - 72 - 76, 96, 76, 5, PALETTE.cinnabar);
  }

  // ---------------------------------------------------------------- 10 个镜头
  var MOTIFS = {
    address: function(st,g,u,c){
      deskSurface(st);
      var t=ease(u);
      var close=/收件人/.test(c.text);
      var note=group(g,'translate('+(close?1120:960)+' 440) rotate('+(-4+4*t)+') scale('+(close?1.25:1)+')');
      sheet(note,0,0,1340,580,0);
      var word=pick(c.text,['收件人','落款','地址','哪一朝','请示','两千年','秦朝']);
      label(note,-416,24,word,82,PALETTE.ink);
      stroke(note,-196,42,502,42,PALETTE.ink,5);
      if(/哪一朝|两千年|地址/.test(c.text)){
        label(note,134,6,'？',170,PALETTE.cinnabar);
      }else{
        var pen=group(note,'translate('+(-200+t*510)+' 33) rotate(34)');
        rect(pen,-16,-263,32,202,PALETTE.indigo);
        poly(pen,[[0,0],[-16,-62],[16,-62]],PALETTE.ink);
      }
      seal(note,490,175,.92,6);
    },
    flight: function(st,g,u,c){
      var t=ease(u);
      carve(st,104,ART_BOTTOM,38,.12);
      circle(st,1370,362,218,PALETTE.cinnabar);
      for(var k=0;k<3;k++){
        var h=830-k*65;
        var x=250+k*486-120*t;
        poly(st,[[x-410,850],[x,h-190],[x+450,850]],k===1?PALETTE.indigoLight:PALETTE.indigoPrint);
      }
      var a=pick(c.text,['汉初','秦朝','郡']);
      label(g,282,255,a,102,PALETTE.rice);
      var back=/送回|扑了个空/.test(c.text);
      var route=back?group(g,'translate(1920 0) scale(-1 1)'):g;
      bird(route,460+880*t,451-134*Math.sin(t*Math.PI),1.65,-9,Math.sin(13*u));
    },
    levels: function(st,g,u,c){
      var t=ease(u);
      paperGround(st,148,104,1624,712);
      var names=c.text.match(/[州郡县]/g).filter((s,i,a)=>a.indexOf(s)===i);
      names.forEach(function(name,i){
        var x=443+457*i,y=242+204*i;
        if(i)stroke(st,x-457,y-151,x,y-48,PALETTE.cinnabar,7);
        rung(g,x,y,307,96,PALETTE.indigoPrint);
        label(g,x,y+28,name,76,PALETTE.rice);
      });
      bird(g,699+457*t*(names.length-1),214+204*t*(names.length-1),.91,26,Math.sin(10*u));
    },
    later: function(st,g,u,c){
      var t=ease(u);
      var rows=[['唐','道'],['宋','路'],['元','省']].filter(pair=>pair.every(s=>c.text.includes(s))).slice(0,2);
      carve(st,80,ART_BOTTOM,34,.15);
      rows.forEach(function(pair,i){
        var x=960+(i-(rows.length-1)/2)*738;
        var paper=group(g,'translate('+x+' '+(461+126*(1-t))+')');
        sheet(paper,0,0,570,540,0);
        label(paper,0,-114,pair[0],86,PALETTE.ink);
        stroke(paper,-164,-59,164,-59,PALETTE.cinnabar,6);
        label(paper,0,165,pair[1],222,PALETTE.indigoPrint);
      });
      bird(g,350+1050*t,205,1,-9,Math.sin(10*u));
    },

    // 默认：请示折好、盖上朱砂纸封，纸鸟沿折痕起飞
    seal_and_fold: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 34, 0.14);
      sheet(g, 860, 470, 760, 460, -5);
      seal(g, 1150, 470, 1.3, -5);
      var pts = [[420, 240], [600, 300], [760, 236]];
      pathLine(g, pts, PALETTE.riceDeep, 4);
      var at = along(pts, ease(u));
      bird(g, at.x, at.y, 1.0, at.rot, Math.sin(u * 6.283));
    },
    // 桌面近景 · 拆开：朱砂封条先揭开，三折页向两侧摊平
    desk_unfold: function (st, g, u, c) {
      deskSurface(st);
      var f = ease(u);
      var peel = clamp(1 - f * 2.2, 0, 1);
      var top = 200;
      var h = 460;
      rect(g, 790 - 320 * f + 12, top + 14, 340 + 640 * f, h, PALETTE.shadow);
      foldPanel(g, 790, top, 320, h, -1, f);
      foldPanel(g, 1130, top, 320, h, 1, f);
      rect(g, 790, top, 340, h, PALETTE.paper);
      rect(g, 804, top + 14, 312, h - 28, PALETTE.rice, { opacity: 0.6 });
      for (var i = 1; i < 6; i++) stroke(g, 820, top + (h / 6) * i, 1100, top + (h / 6) * i, PALETTE.riceDeep, 3);
      stroke(g, 790, top, 790, top + h, PALETTE.riceDeep, 4);
      stroke(g, 1130, top, 1130, top + h, PALETTE.riceDeep, 4);
      if (peel > 0.01) {
        var band = group(g, 'translate(960 ' + (430 - 70 * peel).toFixed(2) + ') rotate(' + (-10 * peel).toFixed(2) + ')');
        band.setAttribute('opacity', peel.toFixed(3));
        rect(band, -34, -240, 68, 480, PALETTE.cinnabar);
        rect(band, -22, -228, 44, 456, PALETTE.cinnabarDeep);
        rect(band, -6, -228, 12, 456, PALETTE.cinnabarLight);
      }
      bird(g, 1620, 620, 0.9, -6, Math.sin(u * 6.283));
    },
    // 桌面近景 · 折起：一页翻过去盖住另一页，再压上朱砂纸封，纸鸟落回纸面
    desk_fold: function (st, g, u, c) {
      deskSurface(st);
      var f = ease(clamp(u / 0.7, 0, 1));
      var press = ease(clamp((u - 0.65) / 0.35, 0, 1));
      var top = 240;
      var h = 400;
      var cv = Math.cos(f * Math.PI);
      var k = (cv < 0 ? -1 : 1) * Math.max(0.03, Math.abs(cv));
      rect(g, 960 + 12, top + 14, 430, h, PALETTE.shadow);
      rect(g, 960, top, 430, h, PALETTE.paper);
      rect(g, 974, top + 14, 402, h - 28, PALETTE.rice, { opacity: 0.6 });
      for (var i = 1; i < 6; i++) stroke(g, 990, top + (h / 6) * i, 1360, top + (h / 6) * i, PALETTE.riceDeep, 3);
      var flap = group(g, 'translate(960 ' + top + ') scale(' + k.toFixed(4) + ' 1)');
      rect(flap, -430, 0, 430, h, PALETTE.paper);
      rect(flap, -416, 14, 402, h - 28, PALETTE.rice, { opacity: 0.6 });
      for (var j = 1; j < 6; j++) stroke(flap, -400, (h / 6) * j, -30, (h / 6) * j, PALETTE.riceDeep, 3);
      rect(flap, -430, 0, 430, h, PALETTE.ink, { opacity: (0.4 * Math.abs(Math.sin(f * Math.PI))).toFixed(3) });
      stroke(g, 960, top, 960, top + h, PALETTE.riceDeep, 4);
      if (press > 0.01) {
        var q = group(g, 'translate(1175 440)');
        q.setAttribute('opacity', press.toFixed(3));
        seal(q, 0, 0, 1.15 * (1 + 0.45 * (1 - press)), 0);
      }
      var pts = [[300, 180], [660, 140], [1175, 205]];
      var at = along(pts, ease(u));
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 郡县推广：从中枢沿折痕一级级落到县治，档数用虚线留白
    commandery_rollout: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 40, 0.12);
      paperGround(st, 150, 110, 1620, 700);
      rect(st, 240, 170, 340, 130, PALETTE.indigoPrint);
      rect(st, 240, 170, 340, 16, PALETTE.cinnabar);
      var pts = [[410, 320], [560, 430], [800, 550], [1060, 640], [1300, 690]];
      pathLine(g, pts, PALETTE.indigo, 6);
      tab(g, 1080, 690, 1.0);
      tab(g, 1240, 690, 1.0);
      tab(g, 1400, 690, 1.0);
      dashes(g, 1480, 690, 1690, 690, PALETTE.indigo, 5, 16);
      dots(g, 1722, 690, PALETTE.indigo);
      label(g, 410, 262, pick(c.text, ['中枢', '中央'].concat(/郡县关系|推向全国/.test(c.text)?['郡']:[])), 44, PALETTE.rice);
      label(g, 1240, 790, pick(c.text, ['县']), 44, PALETTE.ink);
      var at = along(pts, ease(u));
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 汉初郡国并行：两条并行的折痕轨道，各自落到县治
    dual_track: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 30, 0.13);
      paperGround(st, 150, 110, 1620, 700);
      var upper = [[300, 320], [750, 320], [1200, 320]];
      var lower = [[300, 560], [750, 560], [1200, 560]];
      pathLine(g, upper, PALETTE.indigo, 6);
      pathLine(g, lower, PALETTE.indigo, 6);
      pathLine(g, [[300, 320], [300, 560]], PALETTE.indigo, 4);
      tab(g, 1380, 320, 0.9);
      tab(g, 1380, 560, 0.9);
      dashes(g, 1460, 320, 1690, 320, PALETTE.indigo, 5, 16);
      dashes(g, 1460, 560, 1690, 560, PALETTE.indigo, 5, 16);
      dots(g, 1722, 320, PALETTE.indigo);
      dots(g, 1722, 560, PALETTE.indigo);
      label(g, 520, 400, pick(c.text, ['郡']), 44, PALETTE.ink);
      label(g, 520, 640, pick(c.text, ['王国', '封国', '诸侯国', '国']), 44, PALETTE.ink);
      // Follow the other branch when the narration singles out the kingdom.
      var second = /一边.*王国/.test(c.text);
      var at = along(second ? lower : upper, ease(u));
      stroke(g, 300, at.y, at.x, at.y, PALETTE.cinnabar, 10);
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 封国内有县：封国是一只大纸袋，里面照样装着县治
    kingdom_has_counties: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 44, 0.11);
      paperGround(st, 150, 110, 1620, 700);
      rect(st, 1008, 202, 712, 488, PALETTE.shadow);
      rect(st, 1000, 190, 712, 488, PALETTE.indigoPrint);
      poly(st, [[1000, 190], [1356, 340], [1712, 190]], PALETTE.indigoLight);
      // Reveal the county slips on the second beat; a seal is not a map.
      if (/县/.test(c.text)) {
        for (var k=0; k<3; k++) {
          var rise=ease(clamp((u-k*.13)*2.3,0,1));
          var slip=group(g,'translate('+(1140+210*k)+' '+(567-rise*107)+')');
          rect(slip,-74,-64,148,142,PALETTE.rice);
          rect(slip,-74,-64,148,12,PALETTE.cinnabar);
          stroke(slip,-46,-18,46,-18,PALETTE.indigoPrint,6);
          stroke(slip,-46,14,16,14,PALETTE.indigoPrint,6);
        }
      }
      var track = [[280, 400], [620, 400], [960, 480]];
      pathLine(g, track, PALETTE.indigo, 6);
      dashes(g, 280, 620, 700, 620, PALETTE.indigo, 5, 16);
      dots(g, 740, 620, PALETTE.indigo);
      label(g, 1356, 300, pick(c.text, ['封国', '王国', '诸侯国', '国']), 44, PALETTE.rice);
      label(g, 1350, 648, pick(c.text, ['县']), 68, PALETTE.rice);
      var at = along(track, ease(u));
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 州从监察到行政：一条巡查的虚线慢慢被压成实线
    zhou_from_inspection: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 36, 0.12);
      paperGround(st, 150, 110, 1620, 700);
      var arc = [[320, 640], [560, 360], [960, 240], [1360, 360], [1600, 640]];
      var solid = ease(u);
      for (var i = 1; i < arc.length; i++) {
        var a = arc[i - 1];
        var b = arc[i];
        if (i / arc.length <= solid + 0.2) stroke(st, a[0], a[1], b[0], b[1], PALETTE.indigo, 7);
        else dashes(st, a[0], a[1], b[0], b[1], PALETTE.indigoPrint, 5, 14);
      }
      rung(st, 960, 470, 420, 44, PALETTE.indigoPrint);
      dashes(st, 700, 640, 1180, 640, PALETTE.indigo, 5, 16);
      dots(st, 1220, 640, PALETTE.indigo);
      var from = pick(c.text, ['监察']);
      var to = pick(c.text, ['行政']);
      label(g, 960, 486, pick(c.text, ['州']), 44, PALETTE.rice);
      label(g, 400, 740, from, 44, PALETTE.ink);
      label(g, 1520, 740, to, 44, PALETTE.ink);
      if (from && to) {
        stroke(g, 620, 728, 1290, 728, PALETTE.cinnabar, 6);
        poly(g, [[1290, 712], [1330, 728], [1290, 744]], PALETTE.cinnabar);
      }
      var at = along(arc, solid);
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 隋文帝废郡：中间一档被折平、淡出并划掉，纸鸟直接落到下面
    sui_abolish_commandery: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 32, 0.12);
      paperGround(st, 150, 110, 1620, 700);
      var fold = ease(u);
      rung(st, 960, 220, 460, 46, PALETTE.indigoPrint);
      var mid = 430;
      rect(st, 960 - 230, mid - 23 * (1 - fold), 460, 46 * (1 - fold) + 2, PALETTE.indigoLight, { opacity: 1 - 0.85 * fold });
      rung(st, 960, 640, 460, 46, PALETTE.indigoPrint);
      dashes(st, 1240, 430, 1560, 430, PALETTE.indigo, 5, 16);
      dots(st, 1600, 430, PALETTE.indigo);
      var pts = [[700, 200], [900, 300], [1000, 560], [1140, 640]];
      pathLine(g, pts, PALETTE.indigo, 5);
      label(g, 960, 236, pick(c.text, ['州']), 44, PALETTE.rice);
      var gone = struckLabel(g, 960, mid, pick(c.text, ['郡']), 44);
      if (gone) stroke(g, 868, mid + 30, 1052, mid - 30, PALETTE.cinnabar, 7, { opacity: fold.toFixed(3) });
      label(g, 960, 656, pick(c.text, ['县']), 44, PALETTE.rice);
      var at = along(pts, fold);
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 唐羁縻例外：主路之外折出一只角，纸鸟在角上绕一个本地回环
    tang_jimi_exception: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 38, 0.12);
      paperGround(st, 150, 110, 1620, 700);
      var main = [[300, 250], [900, 250], [1500, 250]];
      pathLine(g, main, PALETTE.indigo, 6);
      tab(g, 1560, 250, 0.9);
      dashes(g, 900, 250, 1200, 250, PALETTE.paper, 5, 16);
      poly(st, [[260, 400], [820, 400], [760, 720], [200, 720]], PALETTE.indigoPrint);
      poly(st, [[260, 400], [820, 400], [780, 450], [240, 450]], PALETTE.indigoLight);
      var loop = [[420, 520], [700, 520], [700, 650], [420, 650], [420, 520]];
      pathLine(g, loop, PALETTE.rice, 4);
      label(g, 480, 790, pick(c.text, ['羁縻', '世袭', '首领', '边疆']), 44, PALETTE.ink);
      var at = along(loop, ease(u));
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
    // 县名延续：县治那张纸签始终不动，上面的档位反复改折
    county_names_endure: function (st, g, u, c) {
      carve(st, 70, ART_BOTTOM, 30, 0.13);
      paperGround(st, 150, 110, 1620, 700);
      var shift = ease(u);
      rung(st, 960 - 260 * shift, 220, 420, 44, PALETTE.indigoPrint);
      rung(st, 960 + 220 * shift, 380, 420, 44, PALETTE.indigoLight);
      rung(st, 960 - 120 * shift, 540, 420, 44, PALETTE.indigoPrint);
      tab(st, 960, 700, 1.25);
      dashes(st, 1300, 380, 1620, 380, PALETTE.indigo, 5, 16);
      dots(st, 1660, 380, PALETTE.indigo);
      var pts = [[640, 200], [820, 330], [760, 500], [900, 660]];
      pathLine(g, pts, PALETTE.indigo, 5);
      label(g, 960 - 260 * shift, 236, pick(c.text, ['州']), 44, PALETTE.rice);
      label(g, 960 + 220 * shift, 396, pick(c.text, ['郡']), 44, PALETTE.rice);
      label(g, 960, 790, pick(c.text, ['县']), 44, PALETTE.ink);
      var at = along(pts, shift);
      bird(g, at.x, at.y, 0.9, at.rot, Math.sin(u * 6.283));
    },
  };

  function mountDispatchScene(root, lines, durations, captions) {
    if (!root) throw new Error('dispatch scene needs a root element');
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

    var motifs = cleanLines.map(classifyLine);

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el('svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH, height: HEIGHT, role: 'img',
      'aria-label': '一封请示投到哪里 · 机制示意',
      'data-dispatch-scene': 'v2',
      'data-captions': String(showCaptions),
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el('defs', null, svg);
    var clip = el('clipPath', { id: 'dispatchArtClip' }, defs);
    el('rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, clip);

    var base = el('g', { 'data-layer': 'backdrop' }, svg);
    rect(base, 0, 0, WIDTH, HEIGHT, PALETTE.indigo);

    var art = el('g', { 'data-layer': 'art', 'clip-path': 'url(#dispatchArtClip)' }, svg);
    var stage = el('g', { 'data-layer': 'stage' }, art);
    var props = el('g', { 'data-layer': 'props' }, art);
    var marks = el('g', { 'data-layer': 'mark' }, art);

    var band = el('g', { 'data-layer': 'caption' }, svg);
    rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.indigoDeep);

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
        'font-size': CAPTION_SIZE, 'font-family': FONT, fill: PALETTE.rice,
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
      rect(band, 0, BAND_TOP, WIDTH, HEIGHT - BAND_TOP, PALETTE.indigoDeep);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-time', at.t.toFixed(4));

      (MOTIFS[motif] || MOTIFS.seal_and_fold)(stage, props, at.u, { text: cleanLines[at.idx] });
      mark(marks);
      if (showCaptions) drawCaption(cleanLines[at.idx]);
    }

    seek(0);
    return { seek: seek };
  }

  mountDispatchScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountDispatchScene = mountDispatchScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountDispatchScene: mountDispatchScene, classifyLine: classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
