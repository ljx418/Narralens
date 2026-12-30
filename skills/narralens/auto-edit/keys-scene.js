// A deterministic editorial paper theatre for the night editor story. No project code or URLs.
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var ART_BOTTOM = 852;

  // Cohesive documentary paper-cut palette aligned with door-scene.js.
  var P = Object.freeze({
    plinth: '#12211D',
    night: '#1A2F2A',
    nightDeep: '#12221E',
    slate: '#233B35',
    critique: '#2A2124',
    trainWall: '#1F3036',
    trainTrim: '#2D434B',
    paper: '#F2EBDC',
    paperWarm: '#EBE0C8',
    paperSage: '#E5ECE6',
    paperShade: '#D7CBB5',
    paperLine: '#C6BAA3',
    ink: '#162421',
    inkSoft: '#4E615B',
    terracotta: '#C84B31',
    terracottaDeep: '#98331F',
    amber: '#E6A454',
    amberSoft: '#F5CD8E',
    sage: '#58897A',
    sageLight: '#8CB5A7',
    steel: '#3D5C72',
    steelDeep: '#2A4152',
    wood: '#765037',
    woodLight: '#966A4B',
    woodDeep: '#563825',
    skin: '#E8C7A6',
    shadow: 'rgba(10,18,16,0.24)',
    shadowSoft: 'rgba(10,18,16,0.14)',
  });

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ease(x) { var t = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * t); }
  function merge(a, b) {
    if (b) { for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; } }
    return a;
  }

  function el(doc, name, attrs, parent) {
    var node = doc.createElementNS(SVG_NS, name);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function mountKeysScene(root, lines, durations) {
    if (!root) throw new Error('keys scene needs a root element');
    var doc = root.ownerDocument || globalScope.document;
    var cleanLines = Array.isArray(lines) ? lines.map(function (v) { return typeof v === 'string' ? v : ''; }) : [];
    if (!cleanLines.length) cleanLines = [''];
    var cleanDurations = cleanLines.map(function (_, i) {
      var d = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(d) && d > 0 ? d : 1;
    });
    var starts = [];
    var total = 0;
    for (var idx = 0; idx < cleanDurations.length; idx++) {
      starts.push(total);
      total += cleanDurations[idx];
    }

    var hasChapterMath = cleanLines.some(function (t) { return /以前.*一篇.*半小时/.test(t); }) &&
      cleanLines.some(function (t) { return /二十分钟.*三篇/.test(t); });
    var hasChapterThree = cleanLines.some(function (t) { return /二十分钟.*三篇/.test(t); });

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el(doc, 'svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH,
      height: HEIGHT,
      role: 'img',
      'aria-label': '编辑部夜话纸雕场景',
      'font-family': 'WenQuanYi Zen Hei',
      'data-keys-scene': 'v2',
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el(doc, 'defs', null, svg);
    var artClip = el(doc, 'clipPath', { id: 'keysArtClip' }, defs);
    el(doc, 'rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, artClip);
    var winClip = el(doc, 'clipPath', { id: 'keysTrainWinClip' }, defs);
    el(doc, 'rect', { x: 112, y: 146, width: 1696, height: 422, rx: 14 }, winClip);
    var expWinClip = el(doc, 'clipPath', { id: 'keysExpWinClip' }, defs);
    el(doc, 'rect', { x: 1060, y: 168, width: 520, height: 370 }, expWinClip);
    var nineWinClip = el(doc, 'clipPath', { id: 'keysNineWinClip' }, defs);
    el(doc, 'rect', { x: 108, y: 174, width: 210, height: 560 }, nineWinClip);
    var nightWinClip = el(doc, 'clipPath', { id: 'keysNightWinClip' }, defs);
    el(doc, 'rect', { x: 140, y: 152, width: 1640, height: 496 }, nightWinClip);
    var keysWinClip = el(doc, 'clipPath', { id: 'keysCloseWinClip' }, defs);
    el(doc, 'rect', { x: 108, y: 148, width: 1704, height: 640 }, keysWinClip);

    var stage = el(doc, 'g', { 'data-layer': 'art', 'clip-path': 'url(#keysArtClip)' }, svg);
    var header = el(doc, 'g', { 'data-layer': 'header' }, svg);
    var plinth = el(doc, 'rect', { x: 0, y: 852, width: WIDTH, height: HEIGHT - 852, fill: P.plinth }, svg);
    el(doc, 'line', { x1: 0, y1: 852, x2: WIDTH, y2: 852, stroke: P.paperShade, 'stroke-width': 1, opacity: 0.18 }, svg);
    // Keep caption strictly as svg.lastChild for test_keys_scene contract compatibility.
    var caption = el(doc, 'text', {
      x: 960,
      y: 984,
      fill: P.paper,
      'text-anchor': 'middle',
      'font-family': 'WenQuanYi Zen Hei',
      'font-weight': 'bold',
      'data-layer': 'caption',
    }, svg);

    // Primitives scoped to doc
    function grp(parent, transform, extra) {
      var attrs = transform ? { transform: transform } : {};
      return el(doc, 'g', merge(attrs, extra), parent);
    }
    function rect(parent, x, y, w, h, fill, extra) {
      return el(doc, 'rect', merge({ x: x, y: y, width: w, height: h, fill: fill }, extra), parent);
    }
    function circ(parent, cx, cy, r, fill, extra) {
      return el(doc, 'circle', merge({ cx: cx, cy: cy, r: r, fill: fill }, extra), parent);
    }
    function poly(parent, pts, fill, extra) {
      var s = pts.map(function (pt) { return pt[0].toFixed(2) + ',' + pt[1].toFixed(2); }).join(' ');
      return el(doc, 'polygon', merge({ points: s, fill: fill }, extra), parent);
    }
    function path(parent, d, fill, extra) {
      return el(doc, 'path', merge({ d: d, fill: fill }, extra), parent);
    }
    function line(parent, x1, y1, x2, y2, color, width, extra) {
      return el(doc, 'line', merge({
        x1: x1, y1: y1, x2: x2, y2: y2,
        stroke: color, 'stroke-width': width, 'stroke-linecap': 'round',
      }, extra), parent);
    }
    function txt(parent, x, y, content, fill, size, anchor, extra) {
      var node = el(doc, 'text', merge({
        x: x, y: y, fill: fill, 'font-size': size,
        'text-anchor': anchor || 'middle',
        'font-weight': 'bold',
      }, extra), parent);
      node.textContent = content;
      return node;
    }

    function paperBg(bg, lightMode) {
      rect(stage, 0, 0, WIDTH, ART_BOTTOM, bg);
      // Subtle editorial vertical paper grain / architectural wall ribs
      var ribCol = lightMode ? P.paperLine : P.nightDeep;
      var ribOp = lightMode ? 0.14 : 0.28;
      for (var x = 108; x < WIDTH - 40; x += 180) {
        rect(stage, x, 0, 2, ART_BOTTOM, ribCol, { opacity: ribOp });
      }
    }

    function drawHeader(tag, lightMode) {
      var fg = lightMode ? P.inkSoft : P.paperShade;
      var accent = lightMode ? P.terracotta : P.amber;
      txt(header, 108, 66, tag, fg, 28, 'start', { 'letter-spacing': '1.5' });
      rect(header, 108, 80, 68, 4, accent, { rx: 2 });
      line(header, 108, 104, WIDTH - 108, 104, fg, 1.5, { opacity: 0.22 });
    }

    function paperCard(parent, x, y, w, h, rot, fill, textStr, opts) {
      opts = opts || {};
      var g = grp(parent, 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      rect(g, -w / 2 + 8, -h / 2 + 10, w, h, P.shadow, { rx: 4 });
      rect(g, -w / 2, -h / 2, w, h, fill || P.paper, { rx: 4, stroke: opts.border || P.paperLine, 'stroke-width': opts.borderW || 2 });
      // Subtle top accent tab
      rect(g, -w / 2 + 22, -h / 2 + 20, Math.min(58, w * 0.22), 7, opts.tab || P.terracotta, { rx: 2 });
      // Subtle printed ruling lines
      var lineCol = opts.rule || P.paperShade;
      line(g, -w / 2 + 22, h / 2 - 34, w / 2 - 22, h / 2 - 34, lineCol, 3);
      if (opts.extraLines) {
        line(g, -w / 2 + 22, -h / 2 + 46, w / 2 - 42, -h / 2 + 46, lineCol, 3, { opacity: 0.65 });
      }
      if (textStr) {
        var fz = opts.fontSize || (textStr.length > 6 ? 30 : 40);
        txt(g, 0, opts.textDy !== undefined ? opts.textDy : 12, textStr, opts.textColor || P.ink, fz, 'middle');
      }
      return g;
    }

    function drawStopwatch(parent, cx, cy, r, handDeg, opts) {
      opts = opts || {};
      var g = grp(parent, 'translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ')');
      // Soft drop shadow
      circ(g, 10, 14, r + 4, P.shadow);
      // Top crown + side pusher
      var push = opts.pressed ? 8 : 0;
      rect(g, -r * 0.16, -r - 40 + push, r * 0.32, 34, P.ink, { rx: 6 });
      rect(g, -r * 0.10, -r - 14, r * 0.20, 20, P.inkSoft);
      var pusher = grp(g, 'rotate(38)');
      rect(pusher, -r * 0.08, -r - 24, r * 0.16, 20, P.terracotta, { rx: 4 });
      // Outer metallic bezel & dial face
      circ(g, 0, 0, r, P.ink);
      circ(g, 0, 0, r * 0.90, opts.face || P.paper);
      circ(g, 0, 0, r * 0.85, 'none', { stroke: P.paperShade, 'stroke-width': 2 });
      // Subtle sweep wedge if sweeping
      if (opts.sweepDeg && opts.sweepDeg > 2) {
        var rad = (opts.sweepDeg - 90) * Math.PI / 180;
        var sx = Math.cos(rad) * (r * 0.72);
        var sy = Math.sin(rad) * (r * 0.72);
        var large = opts.sweepDeg > 180 ? 1 : 0;
        path(g, 'M0 0 L0 ' + (-r * 0.72).toFixed(2) + ' A' + (r * 0.72).toFixed(2) + ' ' + (r * 0.72).toFixed(2) + ' 0 ' + large + ' 1 ' + sx.toFixed(2) + ' ' + sy.toFixed(2) + ' Z',
          opts.sweepColor || P.amberSoft, { opacity: 0.35 });
      }
      // 12 major ticks + 24 minor ticks
      for (var i = 0; i < 24; i++) {
        var major = i % 2 === 0;
        var tg = grp(g, 'rotate(' + (i * 15) + ')');
        rect(tg, major ? -3.5 : -1.5, -r * 0.82, major ? 7 : 3, major ? r * 0.12 : r * 0.06,
          major ? P.ink : P.inkSoft, { opacity: major ? 0.9 : 0.45 });
      }
      // Hand
      var hg = grp(g, 'rotate(' + handDeg.toFixed(2) + ')');
      rect(hg, -4.5, -r * 0.74, 9, r * 0.86, opts.handColor || P.terracotta, { rx: 4 });
      circ(g, 0, 0, r * 0.09, P.ink);
      circ(g, 0, 0, r * 0.04, P.amberSoft);
      return g;
    }

    function drawKeys(parent, x, y, angle, scale) {
      var g = grp(parent, 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' + scale.toFixed(3) + ')');
      // Brass ring
      circ(g, 0, -38, 76, 'none', { stroke: P.amberSoft, 'stroke-width': 15 });
      circ(g, 0, -38, 76, 'none', { stroke: P.woodDeep, 'stroke-width': 2, opacity: 0.4 });
      var teeth = 'M-20 34H20V198H62V234H22V264H54V306H-20Z';
      var k1 = grp(g, 'rotate(' + (angle + 22).toFixed(2) + ')');
      path(k1, teeth, P.shadow, { transform: 'translate(6 8)' });
      path(k1, teeth, P.terracotta);
      circ(k1, 0, 44, 52, P.terracotta);
      circ(k1, 0, 32, 17, P.nightDeep);

      var k2 = grp(g, 'rotate(' + (angle - 20).toFixed(2) + ')');
      path(k2, teeth, P.shadow, { transform: 'translate(6 8)' });
      path(k2, teeth, P.amber);
      circ(k2, 0, 44, 52, P.amber);
      circ(k2, 0, 32, 17, P.nightDeep);
      // Lower ring clasp overlap
      path(g, 'M-52 -10 Q0 52 52 -10', 'none', { stroke: P.amberSoft, 'stroke-width': 14, 'stroke-linecap': 'round' });
      return g;
    }

    function drawCity(parent, x0, y0, w, h, scroll, duskAmount) {
      var g = grp(parent);
      // Sky gradient bands (layered paper-cut dusk sky)
      rect(g, x0, y0, w, h, P.nightDeep);
      if (duskAmount > 0.02) {
        rect(g, x0, y0 + h * 0.46, w, h * 0.54, P.slate, { opacity: 0.45 * duskAmount });
        rect(g, x0, y0 + h * 0.68, w, h * 0.32, P.amber, { opacity: 0.24 * duskAmount });
      }
      // Crescent moon
      var mx = x0 + w * 0.80;
      var my = y0 + h * 0.24;
      circ(g, mx, my, 46, P.amberSoft, { opacity: 0.88 });
      circ(g, mx - 18, my - 10, 42, P.nightDeep);
      // Layered skyline silhouettes
      var count = Math.ceil(w / 140) + 3;
      for (var i = 0; i < count; i++) {
        var bh = h * (0.28 + ((i * 53) % 34) / 100);
        var bx = x0 + i * 145 - (scroll % 145);
        var by = y0 + h - bh;
        rect(g, bx, by, 132, bh + 20, i % 2 === 0 ? '#0E1B18' : '#152723');
        for (var r = 0; r < 3; r++) {
          for (var c = 0; c < 3; c++) {
            if ((i * 7 + r * 5 + c * 3) % 5 < 2) {
              rect(g, bx + 18 + c * 34, by + 22 + r * 36, 18, 12,
                (i + r + c) % 3 === 0 ? P.amber : P.sageLight, { opacity: 0.68, rx: 1 });
            }
          }
        }
      }
      return g;
    }

    function drawEditor(parent, x, y, scale, blink, headTilt, tired) {
      var g = grp(parent, 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' + scale.toFixed(3) + ')');
      // Shoulders / coat
      var slumpY = tired ? 16 : 0;
      path(g, 'M-175 310 L-138 ' + (120 + slumpY) + ' Q-85 ' + (54 + slumpY) + ' 46 ' + (76 + slumpY) + ' L132 ' + (132 + slumpY) + ' L215 310 Z', P.steel);
      // Collar highlight
      path(g, 'M-62 ' + (78 + slumpY) + ' L-10 ' + (148 + slumpY) + ' L48 ' + (84 + slumpY) + ' Z', P.steelDeep);
      // Head
      var head = grp(g, 'translate(0 ' + slumpY + ') rotate(' + headTilt.toFixed(2) + ')');
      // Neck
      rect(head, -28, 44, 56, 56, P.skin);
      // Face profile
      path(head, 'M-76 -84 Q12 -146 82 -78 L84 -6 L116 14 L84 28 Q78 106 -22 86 L-82 44 Z', P.skin);
      // Hair silhouette
      path(head, 'M-92 54 L-122 -64 L-76 -144 L-6 -126 L20 -158 L110 -114 L92 -60 L-2 -68 L-38 2 L-54 16 Z', P.ink);
      // Subtle cheek & glasses
      circ(head, -54, 14, 18, P.terracotta, { opacity: 0.25 });
      circ(head, 58, -12, 28, P.ink);
      circ(head, 58, -12, 22, P.paper, { opacity: 0.92 });
      line(head, -34, -18, 30, -16, P.ink, 6);
      rect(head, 60, -15, 9, blink ? 3 : 13, P.ink, { rx: 2 });
      line(head, 48, 48, 72, 48, P.ink, 4.5);
      return g;
    }

    // --------------------------------------------------------- SCENE A: 写作实验与秒表
    function renderExperiment(text, u, a, b, research) {
      var has = function (re) { return re.test(text); };
      // The study label and its result belong only to a neighbouring study line.
      var tag = research ? '职业写作实验   /   2023   ·   MIT News' : '夜班计时   /   情境演绎';
      var forward = forwardSaving(text);

      if (has(/四成/) && research && forward) {
        // Editorial paper-tape peel comparison optimized for small-screen readability (all labels >= 56px)
        paperBg(P.paper, true);
        // High-legibility study source header (>= 56px) scoped strictly to this chart shot
        txt(header, 140, 102, tag, P.ink, 56, 'start');
        rect(header, 140, 122, 128, 6, P.terracotta, { rx: 3 });
        line(header, 140, 148, 1780, 148, P.ink, 2, { opacity: 0.22 });

        var x0 = 140;
        var fullW = 1640;
        for (var t = 0; t <= 5; t++) {
          var tx = x0 + fullW * (t / 5);
          line(stage, tx, 184, tx, 672, P.paperLine, 2.5, { 'stroke-dasharray': '8 8', opacity: 0.72 });
        }
        // Control group row (stacked label above full-width tape)
        txt(stage, x0, 238, '对照组', P.ink, 58, 'start');
        rect(stage, x0 + 8, 262 + 10, fullW, 112, P.shadowSoft, { rx: 10 });
        rect(stage, x0, 262, fullW, 112, P.slate, { rx: 10 });
        line(stage, x0 + 32, 318, x0 + fullW - 32, 318, P.paperShade, 2.5, { opacity: 0.28, 'stroke-dasharray': '16 12' });

        // Tool group row + peeling 40% saved paper cutout
        var savedW = fullW * 0.40 * a;
        var keptW = fullW - savedW;
        txt(stage, x0, 466, '工具组', P.ink, 58, 'start');
        // Ghosted saved segment (dashed outline where 40% used to be)
        rect(stage, x0 + keptW + 10, 490, Math.max(10, fullW - keptW - 10), 118, P.terracotta, {
          rx: 10, opacity: 0.14, stroke: P.terracotta, 'stroke-width': 4, 'stroke-dasharray': '14 10',
        });
        // Active kept ribbon
        rect(stage, x0 + 8, 490 + 10, keptW, 118, P.shadowSoft, { rx: 10 });
        rect(stage, x0, 490, keptW, 118, P.sage, { rx: 10 });
        // Folded peel highlight at cut boundary
        poly(stage, [
          [x0 + keptW - 36, 490],
          [x0 + keptW, 490],
          [x0 + keptW, 526],
        ], P.paper, { opacity: 0.88 });

        // The figure fades in only once the peeled tape has reached its six-tenths mark,
        // then holds for the whole remaining shot.
        var callOp = ease(clamp((a - 0.9) / 0.1, 0, 1));
        var callX = x0 + fullW * 0.80;
        var badgeY = 490 - 6 * callOp;
        rect(stage, callX - 178 + 6, badgeY + 8, 356, 118, P.shadowSoft, {
          rx: 14, opacity: callOp.toFixed(3),
        });
        rect(stage, callX - 178, badgeY, 356, 118, P.terracotta, {
          rx: 14, stroke: P.terracottaDeep, 'stroke-width': 4, opacity: callOp.toFixed(3),
        });
        txt(stage, callX, badgeY + 90, '−40%', P.paper, 96, 'middle', { opacity: callOp.toFixed(3) });

        // Trace the measured interval back to its baseline, then leave both rows still.
        var span = ease((u - .51) / .24);
        if (span > 0) {
          var left = x0 + fullW * .60;
          var right = left + (fullW * .40) * span;
          path(stage, 'M' + left + ' 627 v32 H' + right + ' v-32', 'none',
            { stroke:P.terracottaDeep, 'stroke-width':8, opacity:span });
        }
        // High-legibility baseline caption (>= 56px, full ink contrast)
        txt(stage, 960, 768, '任务平均用时 · 以对照组为基准', P.ink, 56, 'middle');
        return;
      }

      if (has(/下班/)) {
        // Split-world composition: stopped stopwatch on left desk vs night falling outside closed door on right
        rect(stage, 0, 0, 960, ART_BOTTOM, P.paper);
        rect(stage, 960, 0, 960, ART_BOTTOM, P.night);
        // Subtle vertical split frame
        line(stage, 960, 120, 960, ART_BOTTOM, P.paperShade, 3, { opacity: 0.35 });

        // Left half: finished manuscript tray + stopped stopwatch
        rect(stage, 96, 610, 768, 22, P.wood);
        rect(stage, 96, 632, 768, 220, P.woodDeep, { opacity: 0.14 });
        paperCard(stage, 315, 488, 310, 210, -4, P.paperWarm, '已交稿', {
          tab: P.sage, fontSize: 38, border: P.sage, borderW: 3, extraLines: true,
        });
        // One click on the left, then the room changes while the watch stays still.
        var stop = ease(u / .26);
        drawStopwatch(stage, 690, 444, 152, 112 * stop, {
          pressed: u >= .26, sweepDeg: 112 * stop, sweepColor: P.sageLight, handColor: P.inkSoft,
        });
        var stopped = grp(stage, null, {opacity:ease((u - .26) / .10)});
        rect(stopped, 523, 650, 334, 96, P.paperWarm, { rx: 15, stroke: P.inkSoft, 'stroke-width': 3 });
        txt(stopped, 690, 718, '计时已停', P.ink, 56, 'middle');

        var night = ease((u - .30) / .48);
        var dusk = 1 - .88 * night;
        var expOut = grp(stage, null, { 'clip-path': 'url(#keysExpWinClip)' });
        drawCity(expOut, 1060, 168, 520, 370, 0, dusk);
        rect(expOut, 1060, 168, 520, 370, P.amberSoft, {opacity:.36 * (1-night)});
        // Crisp window frame & muntins
        rect(stage, 1060, 168, 520, 370, 'none', { stroke: P.wood, 'stroke-width': 16 });
        line(stage, 1320, 168, 1320, 538, P.wood, 8);
        line(stage, 1060, 353, 1580, 353, P.wood, 8);
        // Closed office door sliver on far right with untouched brass handle
        rect(stage, 1660, 168, 180, 620, P.woodDeep);
        rect(stage, 1676, 184, 164, 604, P.wood);
        circ(stage, 1712, 492, 15, P.amberSoft);
        circ(stage, 1712, 492, 6, P.woodDeep);
        // Quiet desk silhouette with glowing monitor reflection in foreground right
        rect(stage, 1020, 684, 580, 26, P.woodDeep);
        rect(stage, 1060, 710, 500, 142, P.nightDeep);
        // Faint warm desk lamp halo still on
        poly(stage, [[1180, 560], [1420, 560], [1500, 684], [1100, 684]], P.amberSoft, { opacity: 0.08 + 0.42 * night });
        // Still-open laptop silhouette on right desk
        path(stage, 'M1210 684 L1238 586 H1404 L1376 684 Z', P.slate);
        rect(stage, 1184, 678, 240, 10, P.paperShade, { opacity: 0.6 });

        drawHeader(tag, true);
        return;
      }

      if (has(/桌上/)) {
        // Desk view: stopwatch clicks done on left, new urgent folders slide in from right
        paperBg(P.paper, true);
        drawHeader(tag, true);
        rect(stage, 0, 676, WIDTH, 26, P.woodLight);
        rect(stage, 0, 702, WIDTH, 150, P.wood);
        drawStopwatch(stage, 440, 448, 168, 220 * a, { sweepDeg: 220 * a });
        // Finished card pushed gently left
        paperCard(stage, 960 - 60 * a, 518, 340, 215, -5, P.paperWarm, '下一份？', {
          tab: P.amber, fontSize: 40, extraLines: true,
        });
        // Urgent folder sliding in from right edge
        var urgX = 1690 - 250 * b;
        paperCard(stage, urgX, 492, 310, 210, 8 - 3 * b, P.paper, '加急', {
          tab: P.terracotta, border: P.terracotta, borderW: 3, fontSize: 44, textColor: P.terracotta,
        });
        return;
      }

      if (research && has(/职业写作|研究者|实验/) && !has(/先看.*秒表|只管一件|只管计/)) {
        // Beat A2: Overhead research drafting mat (visually distinct from giant stopwatch beat!)
        paperBg(P.paper, true);
        drawHeader(tag, true);
        // Dark slate drafting mat in center
        rect(stage, 196 + 10, 184 + 12, 1528, 594, P.shadowSoft, { rx: 14 });
        rect(stage, 196, 184, 1528, 594, P.slate, { rx: 14 });
        // Hairline mat grid
        for (var gx = 280; gx < 1680; gx += 120) {
          line(stage, gx, 206, gx, 756, P.paper, 1, { opacity: 0.08 });
        }
        // Subtle warm desk lamp cone from top-left
        poly(stage, [[220, 184], [960, 184], [1280, 778], [196, 778]], P.amberSoft, { opacity: 0.09 });

        // Left manuscript page: writing lines animating smoothly
        var leftPage = paperCard(stage, 620, 482, 520, 430, -2.5, P.paper, '', {
          tab: P.steel, border: P.paperShade,
        });
        txt(leftPage, -206, -130, '职业写作任务', P.ink, 36, 'start');
        for (var ln = 0; ln < 6; ln++) {
          var prog = ease(clamp(u * 2.2 - ln * 0.22, 0, 1));
          var lw = (ln % 3 === 2 ? 290 : 390) * prog;
          if (lw > 2) {
            rect(leftPage, -206, -78 + ln * 42, lw, 10, ln === 0 ? P.ink : P.inkSoft, { rx: 3, opacity: ln === 0 ? 0.85 : 0.45 });
          }
        }

        // Right secondary draft slip + small corner stopwatch (subordinate prop, not clone!)
        paperCard(stage, 1270, 528, 430, 270, 3.5 - 2 * a, P.paperWarm, '写作任务', {
          tab: P.amber, fontSize: 42, extraLines: true,
        });
        drawStopwatch(stage, 1480, 304, 86, 160 * a + 30, {
          sweepDeg: 160 * a + 30, sweepColor: P.amberSoft,
        });
        return;
      }

      // Beat A1: Iconic close-up editorial stopwatch (e.g. "先看一只秒表。它只管一件事。")
      paperBg(P.paper, true);
      drawHeader(tag, true);
      // Concentric subtle precision drafting rings behind stopwatch
      circ(stage, 720, 486, 308, 'none', { stroke: P.paperLine, 'stroke-width': 2, 'stroke-dasharray': '8 10' });
      circ(stage, 720, 486, 260, 'none', { stroke: P.paperLine, 'stroke-width': 1.5, opacity: 0.65 });
      drawStopwatch(stage, 720, 486, 214, 240 * a, {
        sweepDeg: 240 * a, pressed: u > 0.08,
      });
      // Single focused task slip clipped cleanly on the right
      var slip = paperCard(stage, 1340, 486, 440, 268, -2 + 2 * b, P.paperWarm, '写作任务', {
        tab: P.terracotta, fontSize: 46, extraLines: true,
      });
      // Small paper clip on top edge
      path(slip, 'M-18 -154 V-112 A18 18 0 0 0 18 -112 V-144 A10 10 0 0 0 -2 -144 V-116',
        'none', { stroke: P.inkSoft, 'stroke-width': 6, 'stroke-linecap': 'round' });
    }

    // --------------------------------------------------------- SCENE B: 标题挑选 / 三稿九条
    function renderTitles(text, u, a, b) {
      var has = function (re) { return re.test(text); };
      var critique = has(/失实|夸张|无聊|太闷/);
      var pick = has(/达标|花哨|后面会|拍板|惦记/);
      var n = has(/九条|九个|两版|数量/) ? 9 : (has(/生成一句|你猜(?!不出|不到|不透)/) ? 1 : 3);
      // Follow the spoken order. Never invent a title or verdict for an unnamed draft.
      var verdicts = text.match(/太闷|夸张|无聊|失实/g) || [];
      var step = Math.min(2, Math.floor(u * 3));
      var focus = verdicts.length === 3 ? step : -1;

      paperBg(critique ? P.critique : P.night, false);
      drawHeader('编辑部夜话   /   情境演绎', false);

      // Subtle desk-lamp spotlight across proof board
      poly(stage, [[420, 104], [1500, 104], [1760, ART_BOTTOM], [160, ART_BOTTOM]], P.amberSoft, { opacity: 0.05 });

      if (n === 1) {
        var c1 = paperCard(stage, 960, 468 - 220 * (1 - a), 680, 320, -1.5 * (1 - a), P.paper, '稿 1', {
          tab: P.amber, fontSize: 64, extraLines: true,
        });
        line(c1, -180, 62, -180 + 360 * b, 62, P.terracotta, 8);
        return;
      }

      if (n === 9) {
        // Sliver of dusk office window on far left to ground time passing as titles multiply
        var nineOut = grp(stage, null, { 'clip-path': 'url(#keysNineWinClip)' });
        drawCity(nineOut, 108, 174, 210, 560, 24 * u, 0.55 - 0.35 * u);
        rect(stage, 108, 174, 210, 560, 'none', { stroke: P.wood, 'stroke-width': 10 });
        line(stage, 108, 454, 318, 454, P.wood, 6);

        // Staggered 3x3 editorial proof spread on the right desk area
        for (var i = 0; i < 9; i++) {
          var col = i % 3;
          var row = Math.floor(i / 3);
          var show = ease((u - i * 0.045) * 3.1);
          var cx = 560 + col * 420 + (row % 2 ? 12 : -10);
          var cy = 260 + row * 204 - 160 * (1 - show);
          var rot = ((i % 3) - 1) * 2.4 + (row === 1 ? -1 : 1);
          var active = Math.floor(clamp(u * 8.99, 0, 8)) === i;
          var cardFill = active ? P.paperWarm : P.paper;
          var cardG = paperCard(stage, cx, cy, 340, 162, rot, cardFill, '稿 ' + (i + 1), {
            tab: active ? P.terracotta : P.sage,
            border: active ? P.terracotta : P.paperLine,
            borderW: active ? 4 : 2,
            fontSize: 38,
            textDy: 14,
          });
          cardG.setAttribute('opacity', show.toFixed(3));
        }

        // Clean editorial marginalia stamp for '× 3' (no collision with cards!)
        if (has(/两版/)) {
          var st = grp(stage, 'translate(1690 220) rotate(8) scale(' + (0.6 + 0.4 * b).toFixed(3) + ')');
          rect(st, -96, -54, 192, 108, P.nightDeep, { rx: 10, stroke: P.terracotta, 'stroke-width': 5 });
          txt(st, 0, 22, '× 3', P.terracotta, 64, 'middle');
        }
        return;
      }

      // n === 3 (Critique or Pick)
      var labels = pick ? ['准确', '更响亮', '更俏皮'] : ['稿 1', '稿 2', '稿 3'];
      var critiqueTags = verdicts;
      if (verdicts.length > 0 && focus < 0) {
        txt(stage, 960, 745, verdicts.join(' · '), P.paper, 54, 'middle');
      }
      for (var j = 0; j < 3; j++) {
        var show3 = ease((u - j * 0.06) * 2.8);
        var x3 = 440 + j * 520;
        var y3 = 456 - 240 * (1 - show3);
        var drop = 0;
        if (pick && j > 0) {
          drop = (has(/惦记|达标/) ? 430 : (has(/拍板/) ? -42 : 76)) * b;
        }
        var isFocus = j === focus;
        var isGood = pick && j === 0;
        var fill3 = isFocus ? P.paperWarm : (isGood ? P.paperSage : P.paper);
        var g3 = paperCard(stage, x3, y3 + drop - (isFocus ? 26 * b : 0),
          isFocus ? 430 : 390, isFocus ? 260 : 236,
          isFocus ? 0 : (j % 2 ? 3.5 : -3.5),
          fill3, labels[j], {
            tab: isFocus ? P.terracotta : (isGood ? P.sage : P.steel),
            border: isFocus ? P.terracotta : (isGood ? P.sage : P.paperLine),
            borderW: isFocus || isGood ? 5 : 2,
            fontSize: isFocus ? 52 : 44,
            textDy: isFocus ? 4 : 12,
            extraLines: true,
          });
        if (focus >= 0 && !isFocus) {
          g3.setAttribute('opacity', (0.48 * show3).toFixed(3));
        } else if (pick && j > 0 && has(/惦记|达标/)) {
          g3.setAttribute('opacity', (show3 * (1 - 0.92 * b)).toFixed(3));
        } else {
          g3.setAttribute('opacity', show3.toFixed(3));
        }
        // Critique rubber stamp cleanly positioned at lower-right corner (zero overlap with center title!)
        if (focus >= 0 && j <= focus) {
          var badge = grp(g3, 'translate(92 84) rotate(-8) scale(' + (0.4 + 0.6 * b).toFixed(3) + ')');
          rect(badge, -98, -32, 196, 64, P.paper, { rx: 6, stroke: P.terracotta, 'stroke-width': 4 });
          txt(badge, 0, 14, critiqueTags[j], P.terracotta, 36, 'middle');
        }
      }

      if (has(/拍板/)) {
        rect(stage, 620, 728, 680, 76, P.slate, { rx: 10, stroke: P.sageLight, 'stroke-width': 2.5 });
        txt(stage, 960, 779, '重要稿件 · 逐项核实', P.paper, 40, 'middle');
      } else if (has(/惦记/)) {
        paperCard(stage, 1340, 464, 420, 250, 3 * b, P.paperWarm, '收工', {
          tab: P.amber, border: P.amber, borderW: 4, fontSize: 54,
        });
      }
    }

    // --------------------------------------------------------- SCENE C: 错字与校对
    function renderTypo(text, u, a, b) {
      var has = function (re) { return re.test(text); };
      paperBg(P.paperSage, true);
      drawHeader('编辑部夜话   /   情境演绎', true);

      // Dark slate desk mat beneath proof galley
      rect(stage, 148, 160, 1624, 636, P.slate, { rx: 14 });
      var zoom = has(/只改/) ? 0.84 : 1.0;
      var sheetX = has(/只改/) ? 740 : (has(/放大/) ? 1050 : 960);
      var sheetG = grp(stage, 'translate(' + sheetX + ' 478) rotate(' + (has(/保存/) ? 1.5 : -1.5) + ') scale(' + zoom + ')');
      rect(sheetG, -520 + 10, -250 + 12, 1040, 500, P.shadow, { rx: 6 });
      rect(sheetG, -520, -250, 1040, 500, P.paper, { rx: 6, stroke: P.paperLine, 'stroke-width': 2 });
      rect(sheetG, -460, -206, 130, 12, P.steel, { rx: 3 });
      // Subtle galley proof lines above and below main sentence
      line(sheetG, -460, -142, 340, -142, P.paperShade, 8);
      line(sheetG, -460, -104, 210, -104, P.paperShade, 8);
      line(sheetG, -460, 136, 380, 136, P.paperShade, 8);
      line(sheetG, -460, 174, 160, 174, P.paperShade, 8);

      var save = has(/保存/) && !has(/(?:别|不|未|取消|暂缓|不要|不用|禁止|无需).{0,3}保存/);
      var fixed = save && b > 0.35;
      var proof = has(/圈出/) && !has(/不圈出/);
      var phrase = fixed ? '截至目前' : '截止目前';
      txt(sheetG, 0, 42, phrase, P.ink, 144, 'middle');

      if (has(/只改/)) {
        // Set the scope before identifying the error. The slip lands beside the galley.
        var land = ease((u - .06) / .39);
        var slip = paperCard(stage, 1490 + 180 * (1-land), 486 - 154 * (1-land), 340, 216, 11 - 9 * land, P.paperWarm, '只改错字', {tab:P.terracotta, border:P.terracotta, borderW:4, fontSize:50});
        var stroke = ease((u - .45) / .34);
        path(slip, 'M-114 54 Q-8 45 114 52', 'none', {
          stroke:P.terracotta, 'stroke-width':7, 'stroke-linecap':'round',
          pathLength:1, 'stroke-dasharray':'1 1', 'stroke-dashoffset':1-stroke, opacity:stroke>0?1:0
        });
      } else if (has(/放大/)) {
        rect(sheetG, -144, 72, 136 * ease(u / .68), 14, P.terracotta, { rx: 4 });
        // Refined editorial magnifying loupe on left — zero overlap with main proof phrase
        var lr = 132 + 18 * a;
        var lx = 430;
        var ly = 510;
        var loupe = grp(stage, 'translate(' + lx + ' ' + ly + ')');
        line(loupe, -lr * 0.72, lr * 0.72, -lr * 1.45, lr * 1.45, P.wood, 28);
        line(loupe, -lr * 0.72, lr * 0.72, -lr * 1.45, lr * 1.45, P.woodLight, 10);
        circ(loupe, 6, 10, lr + 14, P.shadow);
        circ(loupe, 0, 0, lr + 14, P.ink);
        circ(loupe, 0, 0, lr, P.paper);
        // Subtle optical arc glint
        path(loupe, 'M' + (-lr * 0.65).toFixed(1) + ' ' + (-lr * 0.45).toFixed(1) + ' A' + (lr * 0.78).toFixed(1) + ' ' + (lr * 0.78).toFixed(1) + ' 0 0 1 ' + (lr * 0.35).toFixed(1) + ' ' + (-lr * 0.68).toFixed(1),
          'none', { stroke: P.paperSage, 'stroke-width': 8, 'stroke-linecap': 'round', opacity: 0.7 });
        txt(loupe, 0, 52, '止', P.terracotta, 148, 'middle');
      } else {
        // The pencil tip follows the very same ellipse as the graphite mark.
        // All positions are sheet-local so reverse seeks reproduce the stroke.
        var phase = save ? 1 : ease((u - .12) / .54);
        var lift = save ? 1 : 1 - ease(u / .12) + ease((u - .66) / .21);
        var angle = phase * Math.PI * 2;
        var ink = fixed ? 0 : 1;
        if (proof || save) {
          el(doc, 'ellipse', {cx:-72, cy:-10, rx:71, ry:90, fill:'none', stroke:P.terracotta,
            'stroke-width':9, 'stroke-linecap':'round', pathLength:1, 'stroke-dasharray':'1 1',
            'stroke-dashoffset':1-phase, opacity:phase>0?ink:0}, sheetG);
        } else {
          rect(sheetG, -144, 72, 136 * phase, 14, P.terracotta, {rx:4});
        }
        if (save) {
          if (fixed) {
            var check = ease((u - .51) / .24);
            path(sheetG, 'M336 0 l34 36 75 -89', 'none', {stroke:P.ink, 'stroke-width':15,
              'stroke-linecap':'round', 'stroke-linejoin':'round', pathLength:1,
              'stroke-dasharray':'1 1', 'stroke-dashoffset':1-check, opacity:check>0?1:0});
          }
          return;
        }
        var px = (proof ? -72 + 71 * Math.cos(angle) : -144 + 136 * phase) + 300 * lift;
        var py = (proof ? -10 + 90 * Math.sin(angle) : 79) + 115 * lift;
        var pen = grp(sheetG, 'translate(' + px.toFixed(2) + ' ' + py.toFixed(2) + ') rotate(-58) translate(0 46)');
        path(pen, 'M-14 26 L0 -46 L14 26 Z', P.paperWarm);
        path(pen, 'M-5 -20 L0 -46 L5 -20 Z', P.terracotta);
        rect(pen, -14, 26, 28, 260, P.terracotta);
        rect(pen, -14, 240, 28, 22, P.amberSoft);
        rect(pen, -14, 262, 28, 24, P.ink, { rx: 3 });
      }
    }

    // --------------------------------------------------------- SCENE D: 任务叠加 / 车窗坐过站 / 小说
    function renderDurationOrCommute(text, u, a, b, s) {
      var has = function (re) { return re.test(text); };

      if (has(/小说/)) {
        // Quiet late-night reading scene with warm lamp and '下一章' bookmark
        paperBg(P.night, false);
        drawHeader('编辑部夜话   /   情境演绎', false);
        poly(stage, [[640, 104], [1280, 104], [1600, ART_BOTTOM], [320, ART_BOTTOM]], P.amberSoft, { opacity: 0.08 });
        txt(stage, 960, 232, '还想再读一页……', P.amberSoft, 46, 'middle');
        // Open book silhouette
        var book = grp(stage, 'translate(960 556)');
        rect(book, -440 + 8, -190 + 12, 880, 380, P.shadow, { rx: 8 });
        rect(book, -440, -190, 438, 380, P.paperWarm, { rx: 6, stroke: P.paperLine, 'stroke-width': 2 });
        rect(book, 2, -190, 438, 380, P.paper, { rx: 6, stroke: P.paperLine, 'stroke-width': 2 });
        line(book, 0, -190, 0, 190, P.inkSoft, 4, { opacity: 0.45 });
        for (var r = 0; r < 6; r++) {
          line(book, -380, -110 + r * 44, -60, -110 + r * 44, P.paperLine, 6);
          line(book, 60, -110 + r * 44, 380, -110 + r * 44, P.paperLine, 6);
        }
        // Clean '下一章' bookmark card resting neatly on right page
        paperCard(book, 220, 16 - 14 * b, 280, 150, -4 + 3 * b, P.terracotta, '下一章', {
          tab: P.amberSoft, textColor: P.paper, border: P.terracottaDeep, fontSize: 46, rule: P.terracottaDeep,
        });
        return;
      }

      if (has(/坐过/)) {
        // Layered nighttime commuter train: passing station outside, window frames BEHIND editor, zero blocking red card!
        paperBg(P.trainWall, false);
        drawHeader('编辑部夜话   /   情境演绎', false);

        // 1. Clipped exterior train window view (passing night city + illuminated station sign speeding past)
        var outside = grp(stage, null, { 'clip-path': 'url(#keysTrainWinClip)' });
        drawCity(outside, 112, 146, 1696, 422, 420 * u, 0.12);
        // Passing commuter station platform & lit station board streaking leftward
        var platX = 1480 - 1520 * u;
        rect(outside, platX - 280, 488, 920, 84, P.slate);
        rect(outside, platX - 280, 488, 920, 8, P.amber, { opacity: 0.85 });
        // Station awning poles & lit station nameplate
        rect(outside, platX + 80, 290, 14, 200, P.paperShade, { opacity: 0.75 });
        rect(outside, platX + 340, 290, 14, 200, P.paperShade, { opacity: 0.75 });
        rect(outside, platX + 56, 266, 320, 74, P.paper, { rx: 6, stroke: P.sage, 'stroke-width': 5 });
        rect(outside, platX + 80, 286, 272, 10, P.sage, { rx: 2 });
        rect(outside, platX + 110, 310, 212, 12, P.inkSoft, { rx: 2, opacity: 0.7 });
        // Overhead power catenary line
        line(outside, 112, 208, 1808, 208, P.paperShade, 2, { opacity: 0.22 });
        // Subtle window glass diagonal sheen
        poly(outside, [[280, 146], [420, 146], [240, 568], [100, 568]], P.paper, { opacity: 0.05 });
        poly(outside, [[1120, 146], [1220, 146], [1040, 568], [940, 568]], P.paper, { opacity: 0.04 });

        // 2. Train interior frame & window mullions (STRICTLY BEHIND editor!)
        rect(stage, 112, 146, 1696, 422, 'none', { stroke: P.trainTrim, 'stroke-width': 18, rx: 14 });
        // Mullions placed at x=660 and x=1260 — away from seated editor at x=470 and badge at x=1560!
        rect(stage, 650, 146, 24, 422, P.trainTrim);
        rect(stage, 1250, 146, 24, 422, P.trainTrim);
        // Interior lower wall & commuter bench
        rect(stage, 0, 568, WIDTH, 284, P.trainWall);
        rect(stage, 0, 568, WIDTH, 14, P.trainTrim);
        rect(stage, 140, 742, 1640, 110, P.steelDeep, { rx: 10 });
        rect(stage, 140, 742, 1640, 18, P.steel, { rx: 6 });

        // Gentle swaying hand-straps hanging from overhead rail (kept clear of upper-right badge)
        line(stage, 120, 134, 1800, 134, P.paperShade, 5, { opacity: 0.45 });
        var showTrainBadge = has(/整整一小时/) && hasChapterThree;
        var strapXs = showTrainBadge ? [300, 960] : [300, 960, 1460];
        for (var st = 0; st < strapXs.length; st++) {
          var sg = grp(stage, 'translate(' + strapXs[st] + ' 134) rotate(' + (6 * Math.sin(u * 8 + st)).toFixed(2) + ')');
          line(sg, 0, 0, 0, 82, P.paperShade, 4, { opacity: 0.65 });
          circ(sg, 0, 102, 22, 'none', { stroke: P.paperShade, 'stroke-width': 6, opacity: 0.65 });
        }

        // 3. Foreground tired editor seated cleanly left-of-mullion (x=430), face 100% unobstructed!
        drawEditor(stage, 430, 540, 0.96, u > 0.55 && u < 0.66, 7 + 3 * s, true);
        // Closed kraft work folder resting low in lap (y=750, well below chin!)
        var lapFolder = grp(stage, 'translate(495 758) rotate(-6)');
        rect(lapFolder, -125, -42, 250, 84, P.woodLight, { rx: 5, stroke: P.woodDeep, 'stroke-width': 3 });
        rect(lapFolder, -110, -24, 140, 8, P.paper, { opacity: 0.7 });

        // 4. Clean chapter-conditional time badge in upper-right pane (never overlapping person or mullions!)
        if (has(/整整一小时/) && hasChapterThree) {
          var badgeX = 1545 - 24 * b;
          paperCard(stage, badgeX, 272, 280, 134, -2, P.paperSage, '共 60 分钟', {
            tab: P.sage, border: P.sage, borderW: 4, fontSize: 38, textDy: 14,
          });
        }
        return;
      }

      if (hasChapterMath) {
        // Keep a common time scale across the hypothetical and the question.
        paperBg(P.paperWarm, true);
        txt(header, 132, 99, '假设场景  /  写稿用时', P.ink, 56, 'start');
        rect(header, 132, 121, 108, 6, P.terracotta);
        var first = has(/以前/);
        var quiz = has(/多久/);
        var railX = 344, unit20 = 450, unit30 = 675;
        var oldEnd = railX + unit30;
        var extent = first ? ease((u - .1) / .61) : 1;
        var pin = railX + unit30 * extent;
        var settled = first ? ease((u - .59) / .18) : 1;

        txt(stage, 270, 329, '以前', P.ink, 64, 'end');
        // Unroll the old deadline first. No premature hint about the new total.
        if (extent > 0) {
          rect(stage, railX + 6, 248, unit30 * extent, 128, P.shadowSoft);
          rect(stage, railX, 240, unit30 * extent, 128, P.slate);
          for (var tick = 1; tick < 30 * extent; tick++) {
            var x = railX + tick * unit30 / 30;
            line(stage, x, 241, x, tick % 5 ? 251 : 262, P.paperShade, 3);
          }
        }
        txt(stage, railX + unit30 / 2, 334, '一篇  ·  30 分钟', P.paper, 58, 'middle', {opacity:settled});
        line(stage, pin, 208, pin, 390 + 246 * settled, P.terracottaDeep, 5, {'stroke-dasharray':'10 11'});
        circ(stage, pin, 205, 13, P.terracottaDeep);
        txt(stage, oldEnd + 32, 218, '原用时线', P.terracottaDeep, 56, 'start', {opacity:settled});

        if (!first) {
          txt(stage, 270, 553, '现在', P.ink, 64, 'end');
          for (var k = 0; k < 3; k++) {
            var slide = quiz ? 1 : ease((u - [0,.41,.6][k]) / .22);
            var bx = railX + unit20 * k;
            var by = 468 + 146 * (1 - slide);
            var bg = grp(stage);
            bg.setAttribute('opacity', slide.toFixed(3));
            rect(bg, bx+6, by+9, unit20-8, 128, P.shadowSoft);
            rect(bg, bx, by, unit20-8, 128, k ? P.paper : P.paperSage,
              {stroke:k ? P.terracottaDeep : P.sage, 'stroke-width':4});
            txt(bg, bx+(unit20-8)/2, by+85, '20 分钟', P.ink, 62);
          }
          if (quiz) {
            var totalW = unit20 * 3 - 8;
            var progress = ease(u / .68);
            var endX = railX + totalW * progress;
            line(stage, railX, 637, endX, 637, P.terracottaDeep, 8);
            circ(stage, endX, 637, 13, P.terracottaDeep);
            var reveal = b > .5 && !cleanLines.some(function (line) { return /整整一小时/.test(line); });
            txt(stage, railX + totalW / 2, 760, reveal ? '合计 60 分钟' : '合起来 ？',
                P.terracottaDeep, 68, 'middle', {opacity:ease((u-.37)/.22)});
          }
        }
        return;
      }

      // Standalone duration question fallback (zero '60 分钟' leakage)
      paperBg(P.paperWarm, true);
      drawHeader('编辑部夜话   /   情境演绎', true);
      paperCard(stage, 960, 466, 520, 290, -2 + 2 * a, P.paper, '用时 ？', {
        tab: P.terracotta, fontSize: 64, extraLines: true,
      });
    }

    // --------------------------------------------------------- SCENE E: 夜景 / 钥匙 / 门口余光
    function renderNightOrKeys(text, u, a, b, s, swing) {
      var has = function (re) { return re.test(text); };
      paperBg(P.night, false);
      drawHeader('编辑部夜话   /   情境演绎', false);

      if (has(/省下的时间|省下来的.{0,4}时间|推开门|外面还有光|走出那扇门/)) {
        // Warm dusk doorway echoing door-scene.js + keys swaying gently on handle
        rect(stage, 0, 748, WIDTH, 104, P.slate);
        line(stage, 0, 748, WIDTH, 748, P.nightDeep, 8);
        // Doorframe & warm evening glow outside
        rect(stage, 718, 174, 484, 574, P.woodDeep);
        rect(stage, 742, 198, 436, 550, P.amberSoft);
        // Spilled floor light trapezoid
        poly(stage, [[742, 748], [1178, 748], [1390, ART_BOTTOM], [610, ART_BOTTOM]], P.amber, { opacity: 0.24 });
        // Slightly ajar door leaf
        path(stage, 'M742 198 L1042 256 V704 L742 748 Z', P.wood);
        circ(stage, 988, 502, 16, P.amberSoft);
        circ(stage, 988, 502, 6, P.woodDeep);
        drawKeys(stage, 1022, 514, swing * 0.85, 0.44);
        return;
      }

      if (has(/钥匙|下班。/)) {
        // Atmospheric night-window bokeh + foreground swinging brass/terracotta keys
        var keysOut = grp(stage, null, { 'clip-path': 'url(#keysCloseWinClip)' });
        drawCity(keysOut, 108, 148, 1704, 640, 32 * u, 0.25);
        rect(stage, 108, 148, 1704, 640, P.nightDeep, { opacity: 0.32 });
        rect(stage, 108, 148, 1704, 640, 'none', { stroke: P.woodDeep, 'stroke-width': 12 });
        // Soft acoustic motion arcs beside swinging keys
        for (var m = 0; m < 3; m++) {
          var ar = 150 + m * 46;
          path(stage, 'M' + (1050 + m * 24) + ' ' + (300 - m * 14) + ' Q' + (1095 + m * 36) + ' 390 ' + (1050 + m * 24) + ' ' + (480 + m * 14),
            'none', { stroke: P.amberSoft, 'stroke-width': 5, 'stroke-linecap': 'round', opacity: (0.48 - m * 0.12) * a });
        }
        drawKeys(stage, 920, 396 + 18 * s, swing, 1.18);
        return;
      }

      // A warm overhead handoff. Keep the night desk for fatigue and uncertainty.
      if (has(/交给.*痛快|交出去.*轻松/) && !has(/不痛快|不轻松|没那么/)) {
        rect(stage, 0, 0, WIDTH, ART_BOTTOM, P.woodLight);
        poly(stage, [[480,0],[1420,0],[1000,852],[60,852]], P.amberSoft, { opacity: 0.45 });
        rect(stage, 1100, 200, 550, 484, P.nightDeep, { rx: 12 });
        rect(stage, 1120, 220, 510, 444, P.sage);
        for (var sheet = 0; sheet < 3; sheet++) {
          var slide = ease((u - 0.12 * sheet) / 0.54);
          var lift = Math.sin(Math.PI * slide);
          paperCard(stage, 520 + 855 * slide, 432 - 108 * lift + (sheet-1) * (44-31*slide),
            382, 272, (sheet-1)*(11-9*slide) - 5*lift, P.paperWarm, sheet===2 ? '交出去' : '',
            { extraLines:true, fontSize:48, tab:P.terracotta });
        }
        rect(stage, 1100, 609, 550, 75, P.night, { rx: 8 });
        return;
      }

      // Default night editorial desk (grounded desk surface, warm lamp glow, editor + laptop + desk note)
      var leave = has(/背着包|又响|全关|合上/);
      // Framed night window behind desk
      var deskOut = grp(stage, null, { 'clip-path': 'url(#keysNightWinClip)' });
      drawCity(deskOut, 140, 152, 1640, 496, 26 * u, 0.20);
      rect(stage, 140, 152, 1640, 496, 'none', { stroke: P.woodDeep, 'stroke-width': 14 });
      line(stage, 960, 152, 960, 648, P.woodDeep, 8);
      // Warm desk lamp cone
      poly(stage, [[760, 152], [1480, 152], [1660, 742], [520, 742]], P.amberSoft, { opacity: leave ? 0.04 : 0.09 });
      // Editor seated at desk (sliding off cleanly on leave)
      drawEditor(stage, 640 - (leave ? 780 * b : 0), 468, 1.0, u > 0.42 && u < 0.49, 6 * s, false);
      // Wood desk surface
      rect(stage, 0, 738, WIDTH, 18, P.woodLight);
      rect(stage, 0, 756, WIDTH, 96, P.wood);
      // Laptop on desk (closing lid on leave)
      var lap = grp(stage, 'translate(1070 738)');
      var lid = grp(lap, 'rotate(' + (leave ? -76 * b : -6).toFixed(2) + ')');
      path(lid, 'M-46 0 L12 -272 H396 L338 0 Z', P.steel);
      circ(lid, 178, -136, 26, P.amberSoft, { opacity: 0.85 });
      rect(lap, -180, -10, 560, 18, P.paperShade, { rx: 4 });
      // Grounded desk slip (never floating randomly in sky!)
      if (!leave) {
        var slipLabel = has(/待办/) ? '待办 +1' : (has(/提交/) ? '已提交' : '再想想？');
        paperCard(stage, 1570, 668 - 22 * a, 280, 154, 4 - 2 * a, P.paperWarm, slipLabel, {
          tab: has(/提交/) ? P.sage : P.terracotta, fontSize: 38, textDy: 14,
        });
      }
    }

    function locate(seconds) {
      var raw = Number(seconds);
      var t = Number.isFinite(raw) ? clamp(raw, 0, total) : 0;
      var idx = cleanLines.length - 1;
      for (var i = 0; i < cleanLines.length; i++) {
        if (t < starts[i] + cleanDurations[i] || i === cleanLines.length - 1) {
          idx = i;
          break;
        }
      }
      var dur = cleanDurations[idx];
      var u = dur > 0 ? clamp((t - starts[idx]) / dur, 0, 1) : 1;
      return { t: t, idx: idx, u: u };
    }

    function renderBoundary(text, u) {
      var a = ease(u * 2);
      var b = ease(2 * u - 0.6);
      var s = Math.sin(u * 6);
      var has = function (re) { return re.test(text); };

      // Beat 5: 真正合上电脑，但「下一版？」仍悬在暗处
      if (has(/关掉电脑|合上电脑|电脑都关了|没有停下来|惦记.*下一版/)) {
        paperBg(P.night, false);
        drawHeader('编辑部夜话   /   情境演绎', false);

        // Framed night city window (reuses existing #keysNightWinClip)
        var deskOut = grp(stage, null, { 'clip-path': 'url(#keysNightWinClip)' });
        drawCity(deskOut, 140, 152, 1640, 496, 18 * u, 0.14);
        rect(stage, 140, 152, 1640, 496, 'none', { stroke: P.woodDeep, 'stroke-width': 14 });
        line(stage, 960, 152, 960, 648, P.woodDeep, 8);

        // Lid closes cleanly from 104 deg (open) to 0 deg (flat shut on base)
        var closeT = ease(clamp(u * 1.45, 0, 1));
        var lidDeg = 104 * (1 - closeT);
        var glowOp = (1 - closeT) * 0.14;

        // Fading screen/desk glow as the lid shuts
        if (glowOp > 0.005) {
          poly(stage, [[640, 360], [1080, 360], [1120, 738], [460, 738]], P.amberSoft, { opacity: glowOp });
        }

        // Tired editor leaning back slightly beside the closing laptop
        drawEditor(stage, 440 - 24 * closeT, 486, 0.96, u > 0.45 && u < 0.56, -4 * closeT + 2 * s, true);

        // Wood desk surface
        rect(stage, 0, 738, WIDTH, 18, P.woodLight);
        rect(stage, 0, 756, WIDTH, 96, P.wood);

        // Physically hinged laptop on desk (base x=700..1100, hinge at x=1092, y=724)
        rect(stage, 696, 724, 408, 16, P.paperShade, { rx: 4 });
        rect(stage, 712, 721, 376, 5, P.steelDeep, { rx: 2 });
        var hinge = grp(stage, 'translate(1092 724) rotate(' + lidDeg.toFixed(2) + ')');
        // Lid outer shell + thin dark inner screen bezel
        rect(hinge, -396, -15, 396, 15, P.steel, { rx: 4 });
        rect(hinge, -386, -4, 374, 4, closeT > 0.88 ? P.nightDeep : P.amberSoft, { opacity: closeT > 0.88 ? 0.6 : 0.75 });
        circ(hinge, -198, -8, 5, P.paperShade, { opacity: 0.55 });
        // Subtle "shut" seam highlight once lid is fully closed
        if (closeT > 0.92) {
          line(stage, 696, 723, 1104, 723, P.amberSoft, 2, { opacity: 0.35 * b });
        }

        // Lingering translucent thought-card "下一版 ？" drifting in dark air above the shut laptop (clear of moon)
        var hauntOp = ease(clamp((u - 0.32) * 1.8, 0, 1));
        if (hauntOp > 0.02) {
          var hx = 1210 + 16 * Math.sin(u * 4);
          var hy = 390 - 16 * hauntOp;
          var thought = grp(stage, 'translate(' + hx.toFixed(2) + ' ' + hy.toFixed(2) + ') rotate(' + (-4 + 2 * s).toFixed(2) + ')');
          thought.setAttribute('opacity', (0.86 * hauntOp).toFixed(3));
          // Subtle dotted tether back toward the shut laptop
          line(stage, 990, 712, hx - 90, hy + 96, P.amberSoft, 2.5, {
            'stroke-dasharray': '7 11', opacity: (0.42 * hauntOp).toFixed(3),
          });
          rect(thought, -180, -96, 360, 192, P.nightDeep, {
            rx: 8, opacity: 0.82, stroke: P.terracotta, 'stroke-width': 3.5, 'stroke-dasharray': '12 8',
          });
          rect(thought, -152, -72, 62, 7, P.terracotta, { rx: 2, opacity: 0.9 });
          line(thought, -152, 58, 152, 58, P.paperShade, 2.5, { opacity: 0.32 });
          txt(thought, 0, 14, '下一版 ？', P.amberSoft, 46, 'middle');
        }
        return;
      }

      // Beat 2: 明确终点（校对错字：有原稿、有规则、能逐项查）
      if (has(/原稿|规则|逐项|校对/)) {
        paperBg(P.paperSage, true);
        drawHeader('编辑部夜话   /   情境演绎', true);

        // Dark slate checklist board
        rect(stage, 180 + 10, 176 + 12, 1560, 600, P.shadowSoft, { rx: 14 });
        rect(stage, 180, 176, 1560, 600, P.slate, { rx: 14 });

        // Horizontal finite track leading to a solid sage finish wall
        var trackY = 476;
        var wallX = 1430;
        line(stage, 280, trackY, wallX, trackY, P.sageLight, 6, { opacity: 0.45 });
        line(stage, 280, trackY, 280 + (wallX - 280) * a, trackY, P.sage, 8);

        // Three finite check stations
        var items = ['有原稿', '有规则', '逐项核对'];
        for (var i = 0; i < 3; i++) {
          var cx = 420 + i * 360;
          var done = ease(clamp((u - i * 0.22) * 3.4, 0, 1));
          var card = paperCard(stage, cx, 366 - 12 * done, 276, 146, 0, done > 0.4 ? P.paper : P.paperWarm, items[i], {
            tab: done > 0.4 ? P.sage : P.inkSoft,
            border: done > 0.4 ? P.sage : P.paperLine,
            borderW: done > 0.4 ? 4 : 2,
            fontSize: 38,
            textDy: 12,
          });
          // Check circle on rail below each card
          circ(stage, cx, trackY, 26, done > 0.4 ? P.sage : P.nightDeep, { stroke: P.paper, 'stroke-width': 4 });
          if (done > 0.4) {
            path(stage, 'M' + (cx - 11) + ' ' + trackY + ' L' + (cx - 3) + ' ' + (trackY + 9) + ' L' + (cx + 13) + ' ' + (trackY - 9),
              'none', { stroke: P.paper, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
          }
          card.setAttribute('opacity', (0.55 + 0.45 * done).toFixed(3));
        }

        // Solid finish wall ("明确终点")
        rect(stage, wallX, 246, 16, 460, P.sage, { rx: 4 });
        txt(stage, wallX + 8, 226, '明确终点', P.sageLight, 26, 'middle');

        // Settled stamp badge snapping cleanly right of finish wall
        var doneBadge = grp(stage, 'translate(1585 476) scale(' + (0.65 + 0.35 * b).toFixed(3) + ')');
        doneBadge.setAttribute('opacity', (0.35 + 0.65 * b).toFixed(3));
        rect(doneBadge, -104, -56, 208, 112, P.paperSage, { rx: 10, stroke: P.sage, 'stroke-width': 4 });
        txt(doneBadge, 0, 16, '可停手', P.ink, 42, 'middle');
        return;
      }

      // Beat 3: 左右对照（左：有限终点 vs 右：无止境润色）
      if (has(/更好一点|标题.*更好|润色|再改/)) {
        rect(stage, 0, 0, 880, ART_BOTTOM, P.paperSage);
        rect(stage, 880, 0, WIDTH - 880, ART_BOTTOM, P.night);
        line(stage, 880, 116, 880, ART_BOTTOM, P.paperShade, 3, { opacity: 0.35 });
        drawHeader('编辑部夜话   /   情境演绎', true);

        // Left panel: bounded proof task hitting solid wall
        txt(stage, 440, 224, '有终点', P.sage, 34, 'middle');
        line(stage, 160, 486, 680, 486, P.sage, 8);
        for (var k = 0; k < 3; k++) {
          var lx = 240 + k * 170;
          circ(stage, lx, 486, 20, P.sage, { stroke: P.paper, 'stroke-width': 4 });
          path(stage, 'M' + (lx - 8) + ' 486 L' + (lx - 2) + ' 493 L' + (lx + 10) + ' 479',
            'none', { stroke: P.paper, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
        }
        rect(stage, 680, 320, 14, 330, P.sage, { rx: 4 });
        paperCard(stage, 440, 356, 300, 134, 0, P.paper, '查完即止', {
          tab: P.sage, border: P.sage, borderW: 3, fontSize: 38, textDy: 12,
        });

        // Right panel: unbounded polish track stretching off-frame with endless drafts
        txt(stage, 1400, 224, '无止境润色', P.amberSoft, 34, 'middle');
        line(stage, 960, 486, 1870, 486, P.terracotta, 5, { 'stroke-dasharray': '14 12', opacity: 0.8 });
        // Repeating arrows suggesting infinite continuation past right edge
        for (var ar = 0; ar < 4; ar++) {
          var ax = 1560 + ar * 82 + (u * 54) % 82;
          if (ax < 1880) {
            path(stage, 'M' + (ax - 12).toFixed(1) + ' 472 L' + ax.toFixed(1) + ' 486 L' + (ax - 12).toFixed(1) + ' 500',
              'none', { stroke: P.terracotta, 'stroke-width': 4.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.78 });
          }
        }
        // Endless draft slips drifting rightward across the open rail
        var drafts = ['稿 1', '稿 2', '稿 3', '下一版…'];
        for (var d = 0; d < 4; d++) {
          var showD = ease(clamp((u - d * 0.14) * 3.0, 0, 1));
          var dx = 1055 + d * 215 + 32 * u;
          var dy = 358 + (d % 2 ? 16 : -14);
          var isInf = d === 3;
          var dg = paperCard(stage, dx, dy, 186, 128, d % 2 ? 3 : -3,
            isInf ? P.nightDeep : P.paper, drafts[d], {
              tab: isInf ? P.terracotta : P.amber,
              border: isInf ? P.terracotta : P.paperLine,
              borderW: isInf ? 3.5 : 2,
              textColor: isInf ? P.amberSoft : P.ink,
              fontSize: isInf ? 30 : 34,
              textDy: 12,
            });
          dg.setAttribute('opacity', (showD * (isInf ? 0.9 : 0.95)).toFixed(3));
        }
        // Open question below infinite rail
        txt(stage, 1400, 628, '改到哪一版才算好？', P.paperShade, 34, 'middle', { opacity: 0.85 });
        return;
      }

      // Beat 4: 移动的达标线（好到什么程度算达标？）
      if (has(/什么程度|算达标|多好/)) {
        paperBg(P.paperWarm, true);
        drawHeader('编辑部夜话   /   情境演绎', true);

        var railL = 220;
        var railR = 1700;
        var railY = 536;

        // Editorial scale rail with evenly spaced ruler ticks
        line(stage, railL, railY, railR, railY, P.ink, 5);
        for (var tk = 0; tk <= 12; tk++) {
          var tx = railL + (railR - railL) * (tk / 12);
          var major = tk % 3 === 0;
          line(stage, tx, railY - (major ? 22 : 12), tx, railY + (major ? 22 : 12),
            major ? P.ink : P.inkSoft, major ? 3.5 : 2, { opacity: major ? 0.85 : 0.5 });
        }

        // Fixed "completed" anchor on the left
        var baseX = 466;
        rect(stage, baseX - 5, railY - 120, 10, 120, P.sage, { rx: 3 });
        paperCard(stage, baseX, 342, 260, 128, 0, P.paperSage, '已写完', {
          tab: P.sage, border: P.sage, borderW: 3, fontSize: 38, textDy: 12,
        });

        // Ghost outlines showing where the goalpost used to be before drifting further right
        var ghostXs = [780, 1040, 1290];
        for (var g = 0; g < ghostXs.length; g++) {
          var gShow = clamp((u - g * 0.22) * 3, 0, 1);
          if (gShow > 0.05) {
            line(stage, ghostXs[g], railY - 140, ghostXs[g], railY, P.terracotta, 2.5, {
              'stroke-dasharray': '8 8', opacity: (0.34 * gShow).toFixed(3),
            });
          }
        }

        // Active terracotta goalpost flag drifting steadily rightward ("达标 ？")
        var flagX = 820 + 680 * ease(u);
        line(stage, flagX, 244, flagX, railY, P.terracotta, 6);
        circ(stage, flagX, railY, 12, P.terracotta);
        var flagG = grp(stage, 'translate(' + flagX.toFixed(2) + ' 298)');
        rect(flagG, 0, -54, 210, 108, P.terracotta, { rx: 8 });
        txt(flagG, 105, 16, '达标 ？', P.paper, 42, 'middle');

        // Progress stretch showing the widening gap between "finished" and "good enough"
        rect(stage, baseX, railY - 8, Math.max(4, flagX - baseX), 16, P.terracotta, { opacity: 0.22, rx: 4 });
        txt(stage, (baseX + flagX) / 2, 636, '标准一再右移', P.terracottaDeep, 32, 'middle', { opacity: (0.35 + 0.65 * b).toFixed(3) });
        return;
      }

      // Beat 1 (default): 开问「想一想，你怎么知道一件事干完了？」
      paperBg(P.paper, true);
      drawHeader('编辑部夜话   /   情境演绎', true);

      var startX = 250;
      var endX = 1480;
      var y0 = 490;
      line(stage, startX, y0, endX, y0, P.paperLine, 6);
      line(stage, startX, y0, startX + (endX - startX) * a * 0.72, y0, P.slate, 6);

      // Settled task cards progressing along track
      for (var m = 0; m < 3; m++) {
        var sm = ease(clamp((u - m * 0.14) * 3.0, 0, 1));
        var mx = 420 + m * 310;
        var mc = paperCard(stage, mx, 376 - 20 * sm, 240, 138, (m - 1) * 2, P.paperWarm, '步骤 ' + (m + 1), {
          tab: P.slate, border: P.paperLine, fontSize: 36, textDy: 12,
        });
        mc.setAttribute('opacity', sm.toFixed(3));
        circ(stage, mx, y0, 14, P.slate);
      }

      // Dashed uncertain finish gate at right end ("终点 ？")
      line(stage, endX, 236, endX, 668, P.terracotta, 4, { 'stroke-dasharray': '12 10', opacity: 0.8 });
      var qCard = grp(stage, 'translate(' + endX + ' 376) scale(' + (0.75 + 0.25 * b).toFixed(3) + ')');
      rect(qCard, -138, -72, 276, 144, P.paper, { rx: 10, stroke: P.terracotta, 'stroke-width': 4, 'stroke-dasharray': '10 6' });
      txt(qCard, 0, 18, '终点 ？', P.terracotta, 48, 'middle');
    }

    function forwardSaving(text) {
      // Only a positive average saving may carry the figure.
      if (!/四成/.test(text) || /没有|并非|不是|并不|未能|并未|增加|多花|多用|上涨|翻倍|[?？]/.test(text)) return false;
      return /平均(?:省了四成时间|用时减少了四成)/.test(text);
    }

    function researchNear(index) {
      // MIT labels and the study result stay inside the spoken study passage.
      var from = Math.max(0, index - 2);
      var to = Math.min(cleanLines.length - 1, index + 2);
      for (var i = from; i <= to; i++) {
        if (/职业写作|工作中常见的写作任务/.test(cleanLines[i])) return true;
      }
      return false;
    }

    // Link the hypothetical saving to a choice. Never show an arrival as a fact.
    const example = cleanLines.join(' ');
    const ticket = /假如.*外套.*稿/.test(example) &&
      /动笔.*发出去.*半小时/.test(example) && /假设，?十八分钟就发完/.test(example) &&
      /省了十二分钟/.test(example) && /直达车/.test(example);
    function departure(text, u) {
      const ink = '#10283d', light = '#fff0ca', gold = '#ffcf79', coral = '#be482e';
      const a = ease(u * 1.65);
      paperBg(ink, false);
      for(let i=0;i<20;i++){
        const x = 102*i-60, h=180+(i*127)%410;
        rect(stage,x,850-h,98,h,'#1c4056');
        for(let j=1;j<h/45;j++) if((i+j)%3)
          rect(stage,x+16,850-45*j,46,17,(i*j)%7?'#2b5062':gold);
      }
      circ(stage,1600,180,92,gold);
      txt(stage,120,105,'情境假设',light,43,'start');
      if (/外套/.test(text)) {
        const page=grp(stage,'translate(950 136) rotate(6)');
        rect(page,0,0,530,620,light);
        txt(page,60,104,'最后一篇',ink,61,'start');
        for(let i=0;i<6;i++) rect(page,60,155+i*45,i===5?170:400,11,'#86928a');
        rect(page,60,470,410,98,coral);
        txt(page,265,538,'待发送',light,56);
        const arm=grp(stage,'translate('+(-140+140*a)+' '+(80-80*a)+')');
        path(arm,'M560 630 Q660 460 805 523 L1070 560 Q1110 585 1058 604 L913 598 L874 679 L783 712 L652 781Z','#f3b479');
        path(arm,'M0 400 L727 538 L600 880 H0Z',coral);
        path(arm,'M0 715 L640 755 L601 863 H0Z','#812f2c');
        line(arm,665,528,539,851,gold,9,{'stroke-dasharray':'15 10'});
        circ(arm,554,627,28,ink);
      } else if (/直达车|倒两趟车/.test(text)) {
        const last=/倒两趟车/.test(text);
        const phone=grp(stage,'translate(460 124) rotate(-3 510 315)');
        rect(phone,-24,-24,1068,678,'#071727',{rx:66});
        rect(phone,0,0,1020,630,light,{rx:48});
        txt(phone,85,122,'直达车',ink,71,'start');
        txt(phone,930,122,'赶得上吗？',coral,53,'end');
        line(phone,110,264,910,264,ink,13);
        line(phone,110,264,110+780*(last?1:a),264,coral,15);
        const alt=grp(phone,null,{opacity:last?1-.68*a:1});
        path(alt,'M110 264 L340 452 H687 L910 264','none',{stroke:'#417a76','stroke-width':12});
        for(const x of [340,687])circ(alt,x,452,22,light,{stroke:ink,'stroke-width':9});
        txt(alt,510,550,last?'换乘两次':'换乘路线',ink,47);
        for(const x of [110,910]) circ(phone,x,264,25,ink);
        if(last){
          const bag=grp(stage,'translate(1290 '+(690-72*a)+')');
          rect(bag,132,-61,140,102,'none',{stroke:gold,'stroke-width':21,rx:22});
          rect(bag,0,0,412,241,coral,{rx:22});
          line(bag,6,78,406,78,'#812f2c',10);
          rect(bag,179,53,54,57,gold);
        }
      } else {
        const saved=/省了/.test(text), assisted=saved||/十八分钟/.test(text);
        const strip=grp(stage,'translate(260 188)');
        rect(strip,0,0,1400,480,light);
        txt(strip,100,100,'动笔',ink,50,'start');
        txt(strip,1300,100,'发出',ink,50,'end');
        rect(strip,100,139,1200*(assisted?1:a),60,ink);
        txt(strip,700,115,'平常 30 分钟',ink,48);
        if(assisted){
          rect(strip,100,229,720*(saved?1:a),60,'#21706b');
          txt(strip,100,387,'有 AI   18 分钟',ink,65,'start');
        }
        if(saved){
          const stub=grp(strip,'translate('+(a*70)+' '+(a*72)+') rotate('+(a*5)+' 820 230)');
          rect(stub,820,229,480,251,coral);
          for(let i=0;i<9;i++)circ(stub,820,242+i*28,8,light);
          txt(stub,1060,384,'12 分钟',light,86);
        }
      }
    }

    function seek(seconds) {
      var at = locate(seconds);
      var text = cleanLines[at.idx];
      var u = at.u;
      var a = ease(u * 2);
      var b = ease(2 * u - 0.6);
      var s = Math.sin(u * 6);
      var swing = 32 * Math.sin(u * 10) * Math.exp(-1.7 * u);
      var has = function (re) { return re.test(text); };

      while (stage.firstChild) stage.removeChild(stage.firstChild);
      while (header.firstChild) header.removeChild(header.firstChild);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-time', at.t.toFixed(4));

      var research = researchNear(at.idx);
      var boundaryChapter = cleanLines.some(function (v) { return /停下来的条件/.test(v); }) &&
        has(/干完了|原稿|更好一点|达标|关掉电脑/);
      var boundarySpoken = has(/做到哪儿算完|算完|对着原稿|照着规则|一条条查|再改好一点|改好一点|什么程度才算好|才算好|电脑都关了|惦记.*下一版/);
      // A study result needs a neighbouring study line; a lone desk or experiment word must not claim it.
      var claim = has(/四成/) ? (research && forwardSaving(text)) : (has(/实验|职业写作/) && research);
      var studyShot = !has(/我编/) && (claim || has(/秒表/) ||
        (has(/桌上/) && !has(/标题|三稿|九条|九个|两版/)));
      var typoShot = has(/错字|原句|改成.*至|只改/) || (has(/圈出/) && has(/字|拿不准|错/));
      if (ticket && has(/外套|半小时|十八分钟|省了十二分钟|直达车|倒两趟车/)) {
        departure(text, u);
      } else if (boundaryChapter || boundarySpoken) {
        renderBoundary(text, u);
      } else if (studyShot) {
        renderExperiment(text, u, a, b, research);
      } else if (has(/标题|三稿|九条|九个|两版|成本很低|夸张|失实|无聊|太闷|达标|拍板|花哨|后面会|数量|你猜(?!不出|不到|不透)/) && !has(/全关/)) {
        renderTitles(text, u, a, b);
      } else if (typoShot) {
        renderTypo(text, u, a, b);
      } else if (has(/半小时|二十分钟|一小时|多久|问他|小说/) && !has(/同样/)) {
        renderDurationOrCommute(text, u, a, b, s);
      } else {
        renderNightOrKeys(text, u, a, b, s, swing);
      }

      caption.textContent = text;
      var charCount = Math.max(1, Array.from(text).length);
      caption.setAttribute('font-size', String(Math.min(66, Math.floor(1660 / charCount))));
    }

    seek(0);
    return { seek: seek };
  }

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountKeysScene = mountKeysScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountKeysScene: mountKeysScene };
  }
})(typeof window !== 'undefined' ? window : globalThis);
