/**
 * Editorial paper-cut correspondence scene for OpenFilm (1920x1080).
 * Harmonized with door-scene.js and keys-scene.js:
 *   - Unified ART_BOTTOM = 852 and bottom #12211D subtitle plinth (y=852..1080, caption y=984).
 *   - Cohesive twilight slate-green & warm archival paper stationery world (no browser UI chrome).
 *   - Pure deterministic seek(seconds), pure SVG DOM (createElementNS + textContent only).
 *   - Zero wall-clock timers, zero randomness, zero external URLs.
 *
 * Contract:
 *   window.mountMailScene(root, lines, durations) -> { seek(seconds) }
 */
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var ART_BOTTOM = 852;

  var P = Object.freeze({
    plinth: '#12211D',
    night: '#1A2F2A',
    nightDeep: '#12221E',
    slate: '#233B35',
    paper: '#F2EBDC',
    paperWarm: '#EBE0C8',
    paperSage: '#E5ECE6',
    paperShade: '#D7CBB5',
    paperLine: '#C6BAA3',
    ink: '#162421',
    inkSoft: '#4E615B',
    terracotta: '#C84B31',
    terracottaDeep: '#98331F',
    terracottaWash: '#F3DFD7',
    amber: '#E6A454',
    amberSoft: '#F5CD8E',
    sage: '#58897A',
    sageLight: '#8CB5A7',
    sageWash: '#DCE9E3',
    steel: '#3D5C72',
    wood: '#765037',
    woodLight: '#966A4B',
    woodDeep: '#563825',
    shadow: 'rgba(10,18,16,0.24)',
    shadowSoft: 'rgba(10,18,16,0.14)',
  });

  var FONT_FAMILY = 'WenQuanYi Zen Hei, "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif';
  var mountCounter = 0;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function ease(x) { var t = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * t); }
  function easeOutCubic(t) { var x = clamp(t, 0, 1); return 1 - (1 - x) * (1 - x) * (1 - x); }
  function merge(a, b) {
    if (b) { for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; } }
    return a;
  }

  function svgEl(doc, tag, attrs, text) {
    var node = doc.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /**
   * Semantic router: chooses visual state strictly from copy semantics,
   * never from shot index. Compatible with legacy 9-line copy, public-script.json, and n38edit.json.
   */
  function classifyLine(rawLine) {
    var text = String(rawLine || '').trim();
    var has = function (list) { return list.some(function (p) { return text.indexOf(p) !== -1; }); };

    if (
      (has(['发出', '早就发', '直接发', '发出去了']) &&
        has(['只改', '日期', '早就', '直接', '简单', '邮件'])) ||
      has(['只改日期', '早就发出'])
    ) {
      return 'clean_date_sent';
    }

    if (has(['发送键', '发送按钮', '悬在', '停在发送', '发哪一份', '发哪版', '发哪个'])) {
      return 'hover_send_tri';
    }

    if (has(['圈出', '圈改', '标出改动', '只标', '画圈', '高亮改动', '圈一下', '圈出来'])) {
      return 'circle_markup';
    }

    if (
      has(['改约', '改到', '挪到', '日程', '日历']) ||
      (has(['周五', '周一', '周二', '周三', '周四', '周六', '周日', '明天', '下周']) &&
        has(['会', '改约', '改到', '挪到', '调到']))
    ) {
      return 'calendar_reschedule';
    }

    if (has(['临时有事', '真想这么说', '这么说吗', '想这么说', '真的想', '违心', '尴尬'])) {
      return 'question_reason';
    }

    if (has(['解释多少', '向谁解释', '向谁', '解释', '分寸', '发给谁', '给谁看', '老朋友', '见过一面', '刚见'])) {
      return 'audience_explain_load';
    }

    if (has(['客气', '客套', '补了个理由', '补了', '理由', '借口', '多写', '润色', '扩写'])) {
      return 'politeness_bloat';
    }

    if (has(['三份稿', '几份稿', '多份稿', '三版', '主编', '审稿', '挑一版', '比稿'])) {
      return 'three_drafts_editor';
    }

    if (has(['改一句话', '一句话', '改一句', '小改', '改个词', '只改', '改期', '改个时间', '空出来'])) {
      return 'single_sentence';
    }

    if (has(['？', '?', '为什么', '反而'])) {
      return 'question_reason';
    }

    if (has(['待办', '太多', '堆', '累', '审', '选'])) {
      return 'three_drafts_editor';
    }

    return 'single_sentence';
  }

  function extractDayPair(line) {
    var text = String(line || '');
    var re = /(?:下周|本周|这周|周)[一二三四五六日天]|明天|后天|今天/gu;
    var matches = text.match(re) || [];
    if (matches.length >= 2) return [matches[0], matches[1]];
    if (matches.length === 1) return ['原定', matches[0]];
    return ['原定', '改期'];
  }

  function extractQuotedLead(line) {
    var text = String(line || '').trim();
    var parts = text.split(/[。！？?!]/u).map(function (s) {
      return s.replace(/^[“”"「」『』‘’'\s]+|[“”"「」『』‘’'\s]+$/gu, '').trim();
    }).filter(Boolean);
    if (parts.length >= 2 && parts[0].length >= 2 && parts[0].length <= 8) {
      return parts[0];
    }
    return '';
  }

  function mountMailScene(root, lines, durations) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new Error('mountMailScene requires a valid DOM root element');
    }
    var doc = root.ownerDocument || globalScope.document;
    var cleanLines = Array.isArray(lines) && lines.length > 0
      ? lines.map(function (s) { return String(s == null ? '' : s).trim(); })
      : [''];
    var cleanDurations = cleanLines.map(function (_, i) {
      var raw = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(raw) && raw > 0 ? raw : 3.5;
    });
    var states = cleanLines.map(classifyLine);
    var starts = [];
    var totalDuration = 0;
    for (var i = 0; i < cleanDurations.length; i++) {
      starts.push(totalDuration);
      totalDuration += cleanDurations[i];
    }

    mountCounter += 1;
    var clipId = 'nl-mail-art-clip-' + mountCounter;
    var winClipId = 'nl-mail-win-clip-' + mountCounter;

    while (root.firstChild) root.removeChild(root.firstChild);

    var svg = svgEl(doc, 'svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH,
      height: HEIGHT,
      role: 'img',
      'aria-label': '改期书信纸雕场景',
      'font-family': FONT_FAMILY,
      'data-mail-scene': 'v2',
    });
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = svgEl(doc, 'defs');
    var artClip = svgEl(doc, 'clipPath', { id: clipId });
    artClip.appendChild(svgEl(doc, 'rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }));
    defs.appendChild(artClip);
    var duskWinClip = svgEl(doc, 'clipPath', { id: winClipId });
    duskWinClip.appendChild(svgEl(doc, 'rect', { x: 1310, y: 156, width: 470, height: 530, rx: 6 }));
    defs.appendChild(duskWinClip);
    svg.appendChild(defs);

    // Static dark plinth backdrop for unified bottom subtitle zone (y=852..1080)
    var bgGroup = svgEl(doc, 'g', { 'data-layer': 'backdrop' });
    bgGroup.appendChild(svgEl(doc, 'rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT, fill: P.plinth }));
    svg.appendChild(bgGroup);

    var workspaceGroup = svgEl(doc, 'g', { 'data-layer': 'workspace', 'clip-path': 'url(#' + clipId + ')' });
    var headerGroup = svgEl(doc, 'g', { 'data-layer': 'header' });
    var copyGroup = svgEl(doc, 'g', { 'data-layer': 'copy' });
    copyGroup.appendChild(svgEl(doc, 'rect', { x: 0, y: ART_BOTTOM, width: WIDTH, height: HEIGHT - ART_BOTTOM, fill: P.plinth }));
    copyGroup.appendChild(svgEl(doc, 'line', { x1: 0, y1: ART_BOTTOM, x2: WIDTH, y2: ART_BOTTOM, stroke: P.paperShade, 'stroke-width': 1, opacity: 0.18 }));
    var captionNode = svgEl(doc, 'text', {
      x: 960,
      y: 984,
      fill: P.paper,
      'text-anchor': 'middle',
      'font-family': FONT_FAMILY,
      'font-weight': 'bold',
      'data-layer': 'caption',
    }, '');
    copyGroup.appendChild(captionNode);

    svg.appendChild(workspaceGroup);
    svg.appendChild(headerGroup);
    svg.appendChild(copyGroup);
    root.appendChild(svg);

    // Scoped DOM builders
    function grp(parent, transform, extra) {
      var attrs = transform ? { transform: transform } : {};
      var g = svgEl(doc, 'g', merge(attrs, extra));
      if (parent) parent.appendChild(g);
      return g;
    }
    function rect(parent, x, y, w, h, fill, extra) {
      var n = svgEl(doc, 'rect', merge({ x: x, y: y, width: w, height: h, fill: fill }, extra));
      if (parent) parent.appendChild(n);
      return n;
    }
    function circ(parent, cx, cy, r, fill, extra) {
      var n = svgEl(doc, 'circle', merge({ cx: cx, cy: cy, r: r, fill: fill }, extra));
      if (parent) parent.appendChild(n);
      return n;
    }
    function poly(parent, pts, fill, extra) {
      var s = pts.map(function (pt) { return pt[0].toFixed(2) + ',' + pt[1].toFixed(2); }).join(' ');
      var n = svgEl(doc, 'polygon', merge({ points: s, fill: fill }, extra));
      if (parent) parent.appendChild(n);
      return n;
    }
    function path(parent, d, fill, extra) {
      var n = svgEl(doc, 'path', merge({ d: d, fill: fill }, extra));
      if (parent) parent.appendChild(n);
      return n;
    }
    function line(parent, x1, y1, x2, y2, color, width, extra) {
      var n = svgEl(doc, 'line', merge({
        x1: x1, y1: y1, x2: x2, y2: y2,
        stroke: color, 'stroke-width': width, 'stroke-linecap': 'round',
      }, extra));
      if (parent) parent.appendChild(n);
      return n;
    }
    function txt(parent, x, y, content, fill, size, anchor, extra) {
      var n = svgEl(doc, 'text', merge({
        x: x, y: y, fill: fill, 'font-size': size,
        'text-anchor': anchor || 'middle',
        'font-family': FONT_FAMILY,
        'font-weight': 'bold',
      }, extra), content);
      if (parent) parent.appendChild(n);
      return n;
    }

    function drawBg(bg, lightMode, sunProgress) {
      rect(workspaceGroup, 0, 0, WIDTH, ART_BOTTOM, bg);
      var ribCol = lightMode ? P.paperLine : P.nightDeep;
      var ribOp = lightMode ? 0.14 : 0.28;
      for (var x = 108; x < WIDTH - 40; x += 180) {
        rect(workspaceGroup, x, 0, 2, ART_BOTTOM, ribCol, { opacity: ribOp });
      }
      // Subtle diagonal evening light shaft echoing door-scene.js
      if (sunProgress !== undefined && sunProgress !== null) {
        var sx = 340 + 980 * clamp(sunProgress, 0, 1);
        poly(workspaceGroup, [
          [sx, 0], [sx + 180, 0], [sx - 30, ART_BOTTOM], [sx - 210, ART_BOTTOM],
        ], P.amberSoft, { opacity: lightMode ? 0.08 : 0.07 });
      }
    }

    function drawEyebrow(tag, lightMode) {
      var fg = lightMode ? P.inkSoft : P.paperShade;
      var accent = lightMode ? P.terracotta : P.amber;
      txt(headerGroup, 108, 66, tag, fg, 28, 'start', { 'letter-spacing': '1.5' });
      rect(headerGroup, 108, 80, 68, 4, accent, { rx: 2 });
      line(headerGroup, 108, 104, WIDTH - 108, 104, fg, 1.5, { opacity: 0.22 });
    }

    function drawDeskMat(parent, x, y, w, h) {
      rect(parent, x + 10, y + 12, w, h, P.shadowSoft, { rx: 14 });
      rect(parent, x, y, w, h, P.slate, { rx: 14 });
      for (var gx = x + 90; gx < x + w - 40; gx += 120) {
        line(parent, gx, y + 22, gx, y + h - 22, P.paper, 1, { opacity: 0.07 });
      }
    }

    function drawEnvelope(parent, cx, cy, w, h, rot, openAmt, sealed) {
      var g = grp(parent, 'translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      rect(g, -w / 2 + 8, -h / 2 + 10, w, h, P.shadow, { rx: 4 });
      rect(g, -w / 2, -h / 2, w, h, P.paperWarm, { rx: 4, stroke: P.paperLine, 'stroke-width': 2 });
      // Bottom flap fold
      path(g, 'M' + (-w / 2) + ' ' + (h / 2) + ' L0 ' + (-h * 0.06).toFixed(1) + ' L' + (w / 2) + ' ' + (h / 2) + ' Z', P.paperShade);
      // Top flap (lifts up when openAmt > 0)
      var tipY = lerp(h * 0.14, -h * 0.72, clamp(openAmt || 0, 0, 1));
      path(g, 'M' + (-w / 2) + ' ' + (-h / 2) + ' L0 ' + tipY.toFixed(1) + ' L' + (w / 2) + ' ' + (-h / 2) + ' Z',
        openAmt > 0.3 ? P.paper : P.amberSoft, { stroke: P.paperLine, 'stroke-width': 1.5 });
      if (sealed) {
        circ(g, 0, tipY * 0.72, Math.min(26, w * 0.08), P.terracotta);
        circ(g, 0, tipY * 0.72, Math.min(14, w * 0.042), P.terracottaDeep, { opacity: 0.45 });
      }
      return g;
    }

    function drawLetter(parent, cx, cy, w, h, rot, opts) {
      opts = opts || {};
      var g = grp(parent, 'translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      rect(g, -w / 2 + 8, -h / 2 + 10, w, h, P.shadow, { rx: 6 });
      rect(g, -w / 2, -h / 2, w, h, opts.fill || P.paper, {
        rx: 6, stroke: opts.border || P.paperLine, 'stroke-width': opts.borderW || 2,
      });
      // Top letterhead bar
      rect(g, -w / 2 + 34, -h / 2 + 28, Math.min(96, w * 0.22), 8, opts.tab || P.sage, { rx: 3 });
      line(g, -w / 2 + 34, -h / 2 + 54, w / 2 - 34, -h / 2 + 54, P.paperShade, 2);
      if (opts.heading) {
        txt(g, w / 2 - 34, -h / 2 + 40, opts.heading, opts.headingColor || P.inkSoft, 22, 'end');
      }
      return g;
    }

    function drawBodyBars(parent, x, y0, widths, gap, color, h) {
      for (var k = 0; k < widths.length; k++) {
        rect(parent, x, y0 + k * gap, widths[k], h || 12, color || P.paperShade, { rx: (h || 12) / 2 });
      }
    }

    function drawStampButton(parent, cx, cy, label, bgCol, textCol, pressed) {
      var sc = pressed ? 0.94 : 1.0;
      var g = grp(parent, 'translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ') scale(' + sc.toFixed(3) + ')');
      rect(g, -110 + 5, -36 + 7, 220, 72, P.shadow, { rx: 36 });
      rect(g, -110, -36, 220, 72, bgCol || P.ink, { rx: 36 });
      txt(g, 0, 11, label, textCol || P.paper, 30, 'middle');
      return g;
    }

    function drawPencil(parent, x, y, rot) {
      var g = grp(parent, 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      path(g, 'M-13 24 L0 -44 L13 24 Z', P.paperWarm);
      path(g, 'M-5 -18 L0 -44 L5 -18 Z', P.terracotta);
      rect(g, -13, 24, 26, 178, P.terracotta);
      rect(g, -13, 174, 26, 18, P.amberSoft);
      rect(g, -13, 192, 26, 20, P.ink, { rx: 3 });
      return g;
    }

    // --------------------------------------------------------- 9 SEMANTIC RENDERERS

    function renderSingleSentence(lineText, u, globalU) {
      var a = ease(u * 1.7);
      var b = ease(u * 1.9 - 0.45);
      var isEveningFree = /晚上空出来|空出来/.test(lineText);

      if (isEveningFree) {
        // Calm dusk evening desk: single clean slip on left, glowing Friday sunset window on right
        drawBg(P.night, false, globalU);
        drawEyebrow('改期书信   /   情境演绎', false);
        var host = grp(workspaceGroup, null, { 'data-framing': 'evening_free' });
        // Wood desk band at lower edge
        rect(host, 0, 686, WIDTH, 18, P.woodLight);
        rect(host, 0, 704, WIDTH, 148, P.wood);

        // Right framed evening window with warm amber dusk glow
        var winOut = grp(host, null, { 'clip-path': 'url(#' + winClipId + ')' });
        rect(winOut, 1310, 156, 470, 530, P.slate);
        rect(winOut, 1310, 340, 470, 346, P.amber, { opacity: 0.35 + 0.15 * a });
        rect(winOut, 1310, 480, 470, 206, P.amberSoft, { opacity: 0.48 });
        circ(winOut, 1545, 472 - 14 * a, 68, P.amberSoft, { opacity: 0.92 });
        // Calm distant roofline
        rect(winOut, 1310, 596, 170, 96, P.nightDeep);
        rect(winOut, 1480, 616, 140, 76, '#142622');
        rect(winOut, 1620, 582, 165, 110, P.nightDeep);
        rect(host, 1310, 156, 470, 530, 'none', { stroke: P.wood, 'stroke-width': 14, rx: 6 });
        line(host, 1545, 156, 1545, 686, P.wood, 8);
        line(host, 1310, 420, 1780, 420, P.wood, 8);

        // Warm dusk light spilling onto left desk & single clean evening note
        poly(host, [[1310, 420], [1310, 686], [280, 686], [760, 420]], P.amberSoft, { opacity: 0.08 + 0.06 * a });
        var note = drawLetter(host, 650, 446 - 16 * a, 760, 370, -1.5 * (1 - a), {
          tab: P.amber, border: P.amber, borderW: 3, heading: '周五晚上', headingColor: P.wood,
        });
        drawBodyBars(note, -320, -64, [240, 520], 42, P.paperShade, 14);
        rect(note, -320, 36, 420 * a, 16, P.sage, { rx: 8 });
        rect(note, -320, 82, 240, 12, P.paperShade, { rx: 6 });
        // Quiet "留白" chip on lower right of card
        var badge = grp(note, 'translate(220 96) scale(' + (0.75 + 0.25 * b).toFixed(3) + ')');
        rect(badge, -108, -32, 216, 64, P.sageWash, { rx: 32, stroke: P.sage, 'stroke-width': 2.5 });
        txt(badge, 0, 10, '空出这一晚', P.sage, 28, 'middle');
        return;
      }

      // Opening clean correspondence desk: unsealed envelope + single tidy sentence sheet
      drawBg(P.paper, true, globalU);
      drawEyebrow('改期书信   /   情境演绎', true);
      var g = grp(workspaceGroup, null, { 'data-framing': 'correspondence_desk' });
      drawDeskMat(g, 148, 160, 1624, 636);

      // Left unsealed kraft/cream envelope sliding slightly open
      drawEnvelope(g, 430 - 20 * a, 500, 380, 250, -7 + 3 * a, 0.25 + 0.65 * a, false);

      // Right-center clean stationery letter emerging cleanly
      var sheet = drawLetter(g, 1140, 476 - 18 * a, 940, 486, 1.5 * (1 - a), {
        tab: P.sage, heading: '一封短函',
      });
      drawBodyBars(sheet, -410, -124, [210, 620], 44, P.paperShade, 14);
      // Single clean edited sentence highlighted in calm sage
      var barW = 640 * a;
      rect(sheet, -418, -16, 680, 56, P.sageWash, { rx: 10, opacity: (0.4 + 0.6 * a).toFixed(3) });
      rect(sheet, -410, 4, Math.max(24, barW), 16, P.sage, { rx: 8 });
      drawBodyBars(sheet, -410, 82, [440, 220], 42, P.paperShade, 13);

      // Clean sage seal stamp resting at lower-right corner of letter
      var seal = grp(sheet, 'translate(340 160) scale(' + (0.7 + 0.3 * b).toFixed(3) + ')');
      circ(seal, 0, 0, 42, P.sageWash, { stroke: P.sage, 'stroke-width': 3 });
      txt(seal, 0, 10, '一句', P.sage, 28, 'middle');
    }

    function renderCalendarReschedule(lineText, u, globalU) {
      var a = ease(u * 1.65);
      var b = ease(u * 1.9 - 0.45);
      var pair = extractDayPair(lineText);
      var fromDay = pair[0];
      var toDay = pair[1];

      drawBg(P.paper, true, globalU);
      drawEyebrow('改期书信   /   情境演绎', true);
      var g = grp(workspaceGroup, null, { 'data-framing': 'calendar_reschedule' });
      drawDeskMat(g, 148, 160, 1624, 636);

      // Tactile correspondence card in center
      var card = drawLetter(g, 960, 478, 1260, 520, 0, {
        tab: P.sage, heading: '改期示意',
      });

      // Top calendar shift ribbon: [fromDay] ---> [toDay]
      var oldX = -320;
      var newX = 240;
      var rowY = -92;

      // Old day block with crisp terracotta strikethrough
      rect(card, oldX - 160, rowY - 56, 320, 112, P.paperWarm, { rx: 10, stroke: P.paperLine, 'stroke-width': 2.5 });
      txt(card, oldX, rowY + 18, fromDay, P.inkSoft, 50, 'middle');
      line(card, oldX - 122, rowY, oldX - 122 + 244 * a, rowY, P.terracotta, 7);

      // Sweeping sage shift arrow from oldDay to newDay
      var arcD = 'M' + (oldX + 178) + ' ' + rowY + ' Q-40 ' + (rowY - 86) + ' ' + (newX - 178) + ' ' + rowY;
      path(card, arcD, 'none', {
        stroke: P.sage, 'stroke-width': 6, 'stroke-linecap': 'round',
        'stroke-dasharray': '360', 'stroke-dashoffset': (360 * (1 - a)).toFixed(1),
      });
      if (a > 0.72) {
        path(card, 'M' + (newX - 196) + ' ' + (rowY - 14) + ' L' + (newX - 176) + ' ' + rowY + ' L' + (newX - 196) + ' ' + (rowY + 14),
          'none', { stroke: P.sage, 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      }

      // New day block highlighted cleanly in calm sage
      var newBox = grp(card, 'translate(' + newX + ' ' + rowY + ') scale(' + (0.86 + 0.14 * b).toFixed(3) + ')');
      rect(newBox, -166, -60, 332, 120, P.sageWash, { rx: 12, stroke: P.sage, 'stroke-width': 4 });
      txt(newBox, 0, 18, toDay, P.sage, 54, 'middle');

      // Single clean sentence line below calendar strip
      line(card, -540, 28, 540, 28, P.paperShade, 2);
      rect(card, -540, 74, 240, 15, P.paperShade, { rx: 7 });
      rect(card, -274, 58, 210, 48, P.sageWash, { rx: 10, stroke: P.sage, 'stroke-width': 2.5 });
      txt(card, -169, 92, toDay, P.sage, 30, 'middle');
      rect(card, -38, 74, 460 * a, 15, P.inkSoft, { rx: 7, opacity: 0.72 });
      drawBodyBars(card, -540, 142, [420, 210], 36, P.paperShade, 12);
    }

    function renderPolitenessBloat(lineText, u, globalU) {
      var a = ease(u * 1.65);
      var b = ease(u * 1.8 - 0.35);
      drawBg(P.night, false, globalU);
      drawEyebrow('改期书信   /   情境演绎', false);
      var g = grp(workspaceGroup, null, { 'data-framing': 'politeness_bloat' });
      drawDeskMat(g, 148, 160, 1624, 636);

      // Left original compact letter getting crowded
      var letter = drawLetter(g, 660 - 50 * a, 478, 760, 500, -1.5, {
        tab: P.sage, heading: '原句',
      });
      drawBodyBars(letter, -320, -148, [180], 36, P.paperShade, 13);
      rect(letter, -320, -96, 460, 16, P.sage, { rx: 8 });
      // Bloated terracotta filler section expanding inside the letter
      var bloatH = 210 * a;
      if (bloatH > 12) {
        rect(letter, -330, -52, 660, bloatH, P.terracottaWash, {
          rx: 10, stroke: P.terracotta, 'stroke-width': 2.5, 'stroke-dasharray': '8 6',
        });
        if (bloatH > 72) {
          drawBodyBars(letter, -304, -22, [580 * a, 540 * a, 490 * a, 380 * a], 40, P.terracotta, 12);
        }
      }

      // Right extra slip sliding in ("顺手补理由")
      var slipX = 1660 - 290 * a;
      var slip = drawLetter(g, slipX, 466, 450, 320, 6 - 3 * b, {
        fill: P.paperWarm, tab: P.terracotta, border: P.terracotta, borderW: 3.5, heading: '额外补写', headingColor: P.terracotta,
      });
      txt(slip, 0, -12, '+ 补了个理由', P.terracotta, 42, 'middle');
      drawBodyBars(slip, -172, 34, [340, 290, 210], 32, P.terracotta, 10);
    }

    function renderQuestionReason(lineText, u, globalU) {
      var zoomT = easeOutCubic(clamp(u / 0.45, 0, 1));
      var waveT = ease(clamp((u - 0.25) / 0.58, 0, 1));
      drawBg(P.nightDeep, false, globalU);
      drawEyebrow('改期书信   /   情境演绎', false);
      var g = grp(workspaceGroup, null, { 'data-framing': 'closeup_reason' });

      // Warm spotlight cone focusing tightly onto the single awkward phrase
      poly(g, [[460, 104], [1460, 104], [1740, ART_BOTTOM], [180, ART_BOTTOM]], P.amberSoft, { opacity: 0.07 });

      var sc = lerp(0.95, 1.03, zoomT);
      var card = grp(g, 'translate(960 486) scale(' + sc.toFixed(4) + ')');
      rect(card, -590 + 10, -236 + 14, 1180, 472, 'rgba(0,0,0,0.42)', { rx: 14 });
      rect(card, -590, -236, 1180, 472, P.paper, { rx: 14, stroke: P.terracotta, 'stroke-width': 4 });
      rect(card, -540, -196, 116, 10, P.terracotta, { rx: 3 });

      var quoted = extractQuotedLead(lineText) || '临时有事';
      txt(card, -486, -42, '“', P.terracotta, 112, 'start', { opacity: 0.85 });
      txt(card, 0, 22, quoted, P.ink, quoted.length > 5 ? 88 : 112, 'middle');

      // Animated hand-drawn wavy terracotta questioning underline
      var waveW = Math.min(760, Math.max(320, quoted.length * 108));
      var wx0 = -waveW / 2;
      var wy = 70;
      var waveD = 'M' + wx0.toFixed(1) + ' ' + wy;
      var steps = 12;
      for (var s = 1; s <= steps; s++) {
        var px = wx0 + (waveW * s) / steps;
        var cpx = wx0 + (waveW * (s - 0.5)) / steps;
        var cpy = wy + (s % 2 === 0 ? -9 : 9);
        waveD += ' Q' + cpx.toFixed(1) + ' ' + cpy.toFixed(1) + ' ' + px.toFixed(1) + ' ' + wy;
      }
      var waveLen = Math.round(waveW * 1.25);
      path(card, waveD, 'none', {
        stroke: P.terracotta, 'stroke-width': 6, 'stroke-linecap': 'round',
        'stroke-dasharray': waveLen, 'stroke-dashoffset': (waveLen * (1 - waveT)).toFixed(1),
      });
      drawBodyBars(card, -320, 122, [640, 380], 34, P.paperShade, 11);

      // Wax-seal terracotta '?' badge popping cleanly at upper right
      var badge = grp(card, 'translate(510 -158) scale(' + (0.65 + 0.35 * waveT).toFixed(3) + ')');
      circ(badge, 0, 0, 44, P.terracotta);
      txt(badge, 0, 16, '?', P.paper, 52, 'middle');
    }

    function renderHoverSendTri(lineText, u, globalU) {
      var a = ease(u * 1.6);
      var hoverWave = Math.sin(u * Math.PI * 3);
      drawBg(P.night, false, globalU);
      drawEyebrow('改期书信   /   情境演绎', false);
      var g = grp(workspaceGroup, null, { 'data-framing': 'hover_send_tri' });

      // Wood desk band across bottom
      rect(g, 0, 682, WIDTH, 18, P.woodLight);
      rect(g, 0, 700, WIDTH, 152, P.wood);

      // Three fanned stationery drafts suspended above desk
      var drafts = [
        { x: 470, y: 416, rot: -6, label: '稿 1 · 简短', tab: P.sage, lines: [240, 170] },
        { x: 960, y: 386, rot: 0, label: '稿 2 · 客气', tab: P.amber, lines: [300, 270, 210] },
        { x: 1450, y: 416, rot: 6, label: '稿 3 · 补理由', tab: P.terracotta, lines: [310, 300, 280, 240] },
      ];
      var activeIdx = Math.floor(clamp(u * 2.99, 0, 2));
      for (var d = 0; d < 3; d++) {
        var df = drafts[d];
        var lift = (d === activeIdx ? -28 : 0) * a;
        var card = drawLetter(g, df.x, df.y + lift, 390, 320, df.rot * (1 - 0.3 * a), {
          fill: d === activeIdx ? P.paperWarm : P.paper,
          tab: df.tab,
          border: d === activeIdx ? df.tab : P.paperLine,
          borderW: d === activeIdx ? 4.5 : 2,
          heading: df.label,
          headingColor: df.tab,
        });
        drawBodyBars(card, -155, -62, df.lines, 38, d === 2 ? P.terracotta : P.paperShade, 12);
      }

      // Prominent terracotta "发送" stamp resting on lower-right wood desk with hesitating halo ring
      var sx = 1540;
      var sy = 758;
      circ(g, sx, sy, 68 + 14 * Math.abs(hoverWave), P.terracotta, { opacity: 0.16 });
      drawStampButton(g, sx, sy, '发送 ？', P.terracotta, P.paper, false);
      // Small hesitant indicator line hovering above stamp
      line(g, 960, 624, sx - 130, sy - 24 + 12 * hoverWave, P.amberSoft, 3, { 'stroke-dasharray': '8 10', opacity: 0.65 });
    }

    function renderThreeDraftsEditor(lineText, u, globalU) {
      var fanT = easeOutCubic(clamp(u / 0.45, 0, 1));
      var sweepT = ease(clamp((u - 0.35) / 0.55, 0, 1));
      drawBg(P.night, false, globalU);
      drawEyebrow('改期书信   /   情境演绎', false);
      var g = grp(workspaceGroup, null, { 'data-framing': 'wide_desk' });
      drawDeskMat(g, 112, 148, 1696, 656);

      var specs = [
        { x: lerp(960, 420, fanT), rot: -3 * fanT, label: '简短版', col: P.sage, bars: [260, 190] },
        { x: 960, rot: 0, label: '客气版', col: P.amber, bars: [340, 310, 250] },
        { x: lerp(960, 1500, fanT), rot: 3 * fanT, label: '详细版', col: P.terracotta, bars: [360, 340, 320, 280, 210] },
      ];
      for (var i = 0; i < 3; i++) {
        var sp = specs[i];
        var card = drawLetter(g, sp.x, 476, 446, 440, sp.rot, {
          tab: sp.col, border: sp.col, borderW: 3, heading: sp.label, headingColor: sp.col,
        });
        drawBodyBars(card, -182, -110, sp.bars, 46, i === 2 ? P.terracotta : P.paperShade, 14);
      }

      // Red proofing pencil sweeping across all three drafts horizontally
      var px = lerp(320, 1600, sweepT);
      drawPencil(g, px, 610, -34);
    }

    function renderAudienceExplain(lineText, u, globalU) {
      var a = ease(u * 1.65);
      var b = ease(u * 1.8 - 0.35);
      var isOldFriend = /老朋友/.test(lineText);
      var isAcquaintance = /见过一面|刚见|陌生/.test(lineText);

      if (isOldFriend) {
        // Spotlight left calm sage short-note for old friend
        drawBg(P.paperSage, true, globalU);
        drawEyebrow('改期书信   /   情境演绎', true);
        var gf = grp(workspaceGroup, null, { 'data-framing': 'audience_friend' });
        drawDeskMat(gf, 148, 160, 1624, 636);

        var leftCard = drawLetter(gf, 680, 478 - 14 * a, 680, 380, -1, {
          fill: P.paper, tab: P.sage, border: P.sage, borderW: 4, heading: '老朋友', headingColor: P.sage,
        });
        txt(leftCard, -284, -46, '周五挪到下周一', P.ink, 42, 'start');
        rect(leftCard, -284, 8, 380 * a, 14, P.sage, { rx: 7 });
        txt(leftCard, -284, 96, '不用多解释', P.sage, 34, 'start');
        // Recessed right card hinted quietly
        var dimR = drawLetter(gf, 1380, 502, 420, 360, 3, {
          fill: P.paperWarm, tab: P.inkSoft, heading: '其他人',
        });
        drawBodyBars(dimR, -165, -70, [290, 270, 240, 190], 40, P.paperShade, 11);
        dimR.setAttribute('opacity', '0.32');
        return;
      }

      if (isAcquaintance) {
        // Contrast dark mood: right dense terracotta explanation letter for a new acquaintance
        drawBg(P.night, false, globalU);
        drawEyebrow('改期书信   /   情境演绎', false);
        var ga = grp(workspaceGroup, null, { 'data-framing': 'audience_acquaintance' });
        drawDeskMat(ga, 148, 160, 1624, 636);

        var dimL = drawLetter(ga, 510, 498, 430, 310, -3, {
          fill: P.paperWarm, tab: P.sage, heading: '老朋友',
        });
        drawBodyBars(dimL, -168, -42, [240, 140], 42, P.paperShade, 12);
        dimL.setAttribute('opacity', '0.30');

        var rightCard = drawLetter(ga, 1220, 476 - 14 * a, 760, 490, 1, {
          fill: P.paper, tab: P.terracotta, border: P.terracotta, borderW: 4, heading: '只见过一面', headingColor: P.terracotta,
        });
        drawBodyBars(rightCard, -320, -138, [300], 34, P.paperShade, 13);
        rect(rightCard, -328, -90, 656, 268, P.terracottaWash, {
          rx: 10, stroke: P.terracotta, 'stroke-width': 2.5, 'stroke-dasharray': '8 6',
        });
        drawBodyBars(rightCard, -300, -54, [580 * a, 550 * a, 520 * a, 460 * a, 320 * a], 44, P.terracotta, 12);
        var qb = grp(rightCard, 'translate(310 170) scale(' + (0.7 + 0.3 * b).toFixed(3) + ')');
        circ(qb, 0, 0, 38, P.terracotta);
        txt(qb, 0, 14, '?', P.paper, 44, 'middle');
        return;
      }

      // Editorial balance scale weighing "少解释" vs "多解释" ("分寸 ？")
      drawBg(P.paperWarm, true, globalU);
      drawEyebrow('改期书信   /   情境演绎', true);
      var gb = grp(workspaceGroup, null, { 'data-framing': 'audience_balance' });

      var tilt = Math.sin(u * Math.PI * 1.6) * 7;
      // Fulcrum pedestal
      poly(gb, [[960, 560], [888, 728], [1032, 728]], P.slate);
      rect(gb, 840, 728, 240, 18, P.ink, { rx: 6 });
      // Fulcrum badge "分寸 ？"
      rect(gb, 856, 636, 208, 62, P.paper, { rx: 10, stroke: P.terracotta, 'stroke-width': 3.5 });
      txt(gb, 960, 678, '分寸 ？', P.terracotta, 36, 'middle');

      // Tilting beam
      var beam = grp(gb, 'translate(960 560) rotate(' + tilt.toFixed(2) + ')');
      rect(beam, -540, -7, 1080, 14, P.ink, { rx: 7 });
      circ(beam, 0, 0, 16, P.amber);

      // Left light card ("少解释")
      var lPan = grp(beam, 'translate(-470 -18) rotate(' + (-tilt).toFixed(2) + ')');
      drawLetter(lPan, 0, -138, 390, 246, 0, {
        fill: P.paperSage, tab: P.sage, border: P.sage, borderW: 3.5, heading: '点到为止', headingColor: P.sage,
      });
      drawBodyBars(lPan, -150, -166, [240, 160], 42, P.sage, 12);

      // Right heavy stacked cards ("多解释")
      var rPan = grp(beam, 'translate(470 -18) rotate(' + (-tilt).toFixed(2) + ')');
      drawLetter(rPan, 14, -186, 410, 320, 4, { fill: P.paperWarm, tab: P.terracotta });
      drawLetter(rPan, 0, -164, 410, 320, 0, {
        fill: P.paper, tab: P.terracotta, border: P.terracotta, borderW: 3.5, heading: '反复解释', headingColor: P.terracotta,
      });
      drawBodyBars(rPan, -160, -220, [310, 295, 280, 250, 180], 38, P.terracotta, 11);
    }

    function renderCircleMarkup(lineText, u, globalU) {
      var circleT = ease(clamp(u * 1.45, 0, 1));
      var pair = extractDayPair(lineText);
      var dayLabel = pair[1] === '改期' ? '下周一' : pair[1];

      drawBg(P.paperSage, true, globalU);
      drawEyebrow('改期书信   /   情境演绎', true);
      var g = grp(workspaceGroup, null, { 'data-framing': 'circle_markup' });
      drawDeskMat(g, 148, 160, 1624, 636);

      var card = drawLetter(g, 960, 478, 1160, 496, -1, {
        tab: P.sage, heading: '只圈改动',
      });
      drawBodyBars(card, -490, -142, [240, 760], 42, P.paperShade, 14);
      // Focal line with highlighted date chip
      rect(card, -490, -24, 240, 16, P.inkSoft, { rx: 8, opacity: 0.72 });
      rect(card, -224, -46, 236, 62, P.sageWash, { rx: 12, stroke: P.sage, 'stroke-width': 3 });
      txt(card, -106, -3, dayLabel, P.sage, 38, 'middle');
      rect(card, 38, -24, 420, 16, P.inkSoft, { rx: 8, opacity: 0.72 });
      drawBodyBars(card, -490, 78, [680, 340], 42, P.paperShade, 13);

      // Hand-drawn terracotta proofing oval encircling ONLY the date chip
      var dcx = -106;
      var dcy = -15;
      var ovalD = 'M' + (dcx - 146) + ' ' + (dcy - 8) +
        ' C' + (dcx - 150) + ' ' + (dcy - 68) + ' ' + (dcx + 144) + ' ' + (dcy - 68) + ' ' + (dcx + 148) + ' ' + (dcy - 2) +
        ' C' + (dcx + 152) + ' ' + (dcy + 62) + ' ' + (dcx - 142) + ' ' + (dcy + 66) + ' ' + (dcx - 146) + ' ' + (dcy + 4) + ' Z';
      path(card, ovalD, 'none', {
        stroke: P.terracotta, 'stroke-width': 5.5, 'stroke-linecap': 'round',
        'stroke-dasharray': '720', 'stroke-dashoffset': (720 * (1 - circleT)).toFixed(1),
      });

      // Red wooden proofing pencil gliding along circle edge
      var ang = -Math.PI + circleT * Math.PI * 1.85;
      var px = 960 + dcx + Math.cos(ang) * 148;
      var py = 478 + dcy + Math.sin(ang) * 52;
      drawPencil(g, px + 18, py + 12, -38);
    }

    function renderFocusedSend(lineText, u, globalU) {
      var strikeT = easeOutCubic(clamp((u - 0.04) / 0.22, 0, 1));
      var retractT = ease(clamp((u - 0.22) / 0.22, 0, 1));
      var circleT = ease(clamp((u - 0.36) / 0.26, 0, 1));
      var sendT = easeOutCubic(clamp((u - 0.64) / 0.30, 0, 1));
      var isSent = u >= 0.64;

      var pair = extractDayPair(lineText);
      var dayLabel = pair[1] === '改期' ? '下周一' : pair[1];

      drawBg(P.paper, true, globalU);
      drawEyebrow('改期书信   /   情境演绎', true);
      var g = grp(workspaceGroup, null, { 'data-framing': 'focused_send' });
      drawDeskMat(g, 148, 160, 1624, 636);

      // Left-center clean letter simplifying & rising slightly once sent
      var letter = drawLetter(g, 760, 476 - 24 * sendT, 960, 490, 0, {
        tab: P.sage, border: isSent ? P.sage : P.paperLine, borderW: isSent ? 4 : 2, heading: isSent ? '已发出' : '只改日期',
      });
      drawBodyBars(letter, -410, -148, [220, 620], 42, P.paperShade, 14);
      rect(letter, -410, -34, 210, 15, P.inkSoft, { rx: 7 });
      rect(letter, -180, -54, 210, 56, P.sageWash, { rx: 12, stroke: P.sage, 'stroke-width': 3 });
      txt(letter, -75, -14, dayLabel, P.sage, 34, 'middle');
      rect(letter, 52, -34, 340, 15, P.inkSoft, { rx: 7 });

      // Beat 1: bloated excuse struck & retracted
      var bloatFrac = 1 - retractT;
      if (bloatFrac > 0.03) {
        var bh = 128 * bloatFrac;
        var bg = grp(letter);
        bg.setAttribute('opacity', (0.9 * bloatFrac).toFixed(3));
        rect(bg, -416, 26, 832, bh, P.terracottaWash, { rx: 10, stroke: P.terracotta, 'stroke-width': 2, 'stroke-dasharray': '7 6' });
        if (bh > 48) drawBodyBars(bg, -388, 52, [640, 460], 34, P.terracotta, 11);
        line(bg, -400, 26 + bh * 0.5, -400 + 800 * strikeT, 26 + bh * 0.5, P.terracotta, 5);
      } else {
        drawBodyBars(letter, -410, 52, [460, 220], 42, P.paperShade, 12);
      }

      // Beat 2: sage oval encircling ONLY date chip
      if (circleT > 0.01) {
        var ox = -75;
        var oy = -26;
        path(letter,
          'M' + (ox - 128) + ' ' + (oy - 6) +
          ' C' + (ox - 130) + ' ' + (oy - 56) + ' ' + (ox + 126) + ' ' + (oy - 56) + ' ' + (ox + 128) + ' ' + (oy - 2) +
          ' C' + (ox + 132) + ' ' + (oy + 52) + ' ' + (ox - 124) + ' ' + (oy + 54) + ' ' + (ox - 128) + ' ' + (oy + 4) + ' Z',
          'none', {
            stroke: P.sage, 'stroke-width': 5, 'stroke-linecap': 'round',
            'stroke-dasharray': '620', 'stroke-dashoffset': (620 * (1 - circleT)).toFixed(1),
          });
      }

      // Beat 3: Sealed cream envelope gliding cleanly out on the right + sage '✓ 已发送' stamp
      var envX = 1480 + 180 * sendT;
      var envY = 440 - 95 * sendT;
      var env = drawEnvelope(g, envX, envY, 340, 224, -10 + 4 * sendT, 0, true);
      env.setAttribute('opacity', (0.35 + 0.65 * Math.min(1, circleT + sendT)).toFixed(3));
      drawStampButton(g, 1480, 686, isSent ? '✓ 已发送' : '发送', isSent ? P.sage : P.ink, P.paper, u >= 0.60 && u <= 0.68);
    }

    function locate(seconds) {
      var raw = Number(seconds);
      var t = Number.isFinite(raw) ? clamp(raw, 0, totalDuration) : 0;
      var idx = cleanLines.length - 1;
      for (var i = 0; i < cleanLines.length; i++) {
        if (t < starts[i] + cleanDurations[i] || i === cleanLines.length - 1) { idx = i; break; }
      }
      var dur = cleanDurations[idx];
      var u = dur > 0 ? clamp((t - starts[idx]) / dur, 0, 1) : 1;
      return { t: t, idx: idx, u: u };
    }

    function seek(seconds) {
      var at = locate(seconds);
      var state = states[at.idx];
      var lineText = cleanLines[at.idx];
      var globalU = totalDuration > 0 ? at.t / totalDuration : 0;

      while (workspaceGroup.firstChild) workspaceGroup.removeChild(workspaceGroup.firstChild);
      while (headerGroup.firstChild) headerGroup.removeChild(headerGroup.firstChild);

      svg.setAttribute('data-shot-index', String(at.idx));
      svg.setAttribute('data-shot-state', state);
      svg.setAttribute('data-time', at.t.toFixed(4));

      if (state === 'calendar_reschedule') {
        renderCalendarReschedule(lineText, at.u, globalU);
      } else if (state === 'politeness_bloat') {
        renderPolitenessBloat(lineText, at.u, globalU);
      } else if (state === 'question_reason') {
        renderQuestionReason(lineText, at.u, globalU);
      } else if (state === 'hover_send_tri') {
        renderHoverSendTri(lineText, at.u, globalU);
      } else if (state === 'three_drafts_editor') {
        renderThreeDraftsEditor(lineText, at.u, globalU);
      } else if (state === 'audience_explain_load') {
        renderAudienceExplain(lineText, at.u, globalU);
      } else if (state === 'circle_markup') {
        renderCircleMarkup(lineText, at.u, globalU);
      } else if (state === 'clean_date_sent') {
        renderFocusedSend(lineText, at.u, globalU);
      } else {
        renderSingleSentence(lineText, at.u, globalU);
      }

      captionNode.textContent = lineText;
      var charCount = Math.max(1, Array.from(lineText).length);
      captionNode.setAttribute('font-size', String(Math.min(66, Math.floor(1660 / charCount))));
    }

    seek(0);
    return { seek: seek };
  }

  mountMailScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountMailScene = mountMailScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountMailScene: mountMailScene, classifyLine: classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
