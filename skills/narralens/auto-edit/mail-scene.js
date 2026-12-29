/**
 * Continuous single-workspace OpenFilm scene for email-drafting & AI-fatigue narratives.
 *
 * Contract:
 *   window.mountMailScene(root, lines, durations) -> { seek(seconds) }
 *
 * Design guarantees:
 *   - Pure deterministic seek(seconds): out-of-order / repeated / re-entrant calls
 *     always yield the exact same SVG DOM & pixels for the same timestamp.
 *   - Pure SVG DOM (createElementNS + textContent only; no raw HTML string parsing).
 *   - No wall-clock timers or CSS animations.
 *
 * OpenFilm host wiring example:
 *   const scene = window.mountMailScene(document.getElementById('stage'), lines, durations);
 *   window.film = {
 *     width: 1920,
 *     height: 1080,
 *     duration: durations.reduce((a, b) => a + b, 0),
 *     ready: document.fonts ? document.fonts.ready : Promise.resolve(),
 *     frame(t) { scene.seek(t); },
 *   };
 */
(function (globalScope) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const SUBTITLE_SAFE_TOP = 860; // Bottom 220px (860..1080) kept clean for subtitles.

  // Persistent composer frame geometry (never flips or resets across shots).
  const WIN = Object.freeze({
    x: 668,
    y: 132,
    w: 1156,
    h: 690,
    rx: 22,
    chromeH: 48,
    headerY: 180,
    footerY: 742,
    footerH: 80,
    sendX: 1612,
    sendY: 756,
    sendW: 176,
    sendH: 52,
  });

  const PALETTE = Object.freeze({
    paper: '#ECE7DD',
    paperGrain: '#E1DACD',
    ink: '#1B282A',
    inkSoft: '#4A595B',
    inkMuted: '#788486',
    hairline: '#CFC7B8',
    winBg: '#F6F3EC',
    winChrome: '#EAE4D8',
    winBorder: '#CCC4B4',
    sheet: '#FCFBF7',
    sheetBorder: '#D5CEC0',
    lineMuted: '#D7D1C5',
    lineBody: '#B8B1A4',
    vermilion: '#C84B31',
    vermilionWash: '#F4DDD5',
    vermilionBorder: '#DD826E',
    pine: '#2D6A5E',
    pineWash: '#DAE9E4',
    pineLight: '#498A7C',
    ochre: '#C68938',
    ochreWash: '#F5E7CE',
    slateDim: '#B9C0BE',
    spotlight: '#162426',
  });

  const FONT_FAMILY =
    '"Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Zen Hei", "Microsoft YaHei", "PingFang SC", sans-serif';

  const PUNCT_NO_HEAD = new Set('，。！？；：、）】》」』”’,.!?;:)');
  const PUNCT_NO_TAIL = new Set('（【《「『“‘(');
  const PUNCT_TRAIL = /[，。！？；：、,.!?;:]+$/u;
  const CLAUSE_BREAK = /[，。！？；：、]/u;

  let mountCounter = 0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    const x = clamp(t, 0, 1);
    return 1 - (1 - x) * (1 - x) * (1 - x);
  }

  function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key) && attrs[key] !== undefined && attrs[key] !== null) {
          node.setAttribute(key, String(attrs[key]));
        }
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  /**
   * Semantic router: chooses visual state strictly from copy semantics,
   * never from shot index.
   */
  function classifyLine(rawLine) {
    const text = String(rawLine || '').trim();
    const has = (patterns) => patterns.some((p) => text.indexOf(p) !== -1);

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

    if (has(['圈出', '圈改', '标出改动', '只标', '画圈', '高亮改动', '圈一下'])) {
      return 'circle_markup';
    }

    if (
      has(['改约', '改期', '改到', '日程', '日历', '改时间']) ||
      (has(['周五', '周一', '周二', '周三', '周四', '周六', '周日', '明天', '下周']) &&
        has(['会', '改', '约', '调']))
    ) {
      return 'calendar_reschedule';
    }

    if (has(['临时有事', '真想这么说', '这么说吗', '想这么说', '真的想', '违心', '尴尬'])) {
      return 'question_reason';
    }

    if (has(['解释多少', '向谁解释', '向谁', '解释', '分寸', '发给谁', '给谁看'])) {
      return 'audience_explain_load';
    }

    if (has(['客气', '客套', '补了个理由', '补了', '理由', '借口', '多写', '润色', '扩写'])) {
      return 'politeness_bloat';
    }

    if (has(['三份稿', '几份稿', '多份稿', '三版', '主编', '审稿', '挑一版', '比稿'])) {
      return 'three_drafts_editor';
    }

    if (has(['改一句话', '一句话', '改一句', '小改', '改个词', '只改'])) {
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
    const text = String(line || '');
    const re = /(?:下周|本周|这周|周)[一二三四五六日天]|明天|后天|今天/gu;
    const matches = text.match(re) || [];
    if (matches.length >= 2) {
      return [matches[0], matches[1]];
    }
    if (matches.length === 1) {
      return ['原定', matches[0]];
    }
    return ['原定', '改期'];
  }

  function extractQuotedLead(line) {
    const text = String(line || '').trim();
    const parts = text.split(/[。！？?!]/u).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts[0].length >= 2 && parts[0].length <= 8) {
      return parts[0];
    }
    return '';
  }

  function charWeight(ch) {
    if (!ch) return 0;
    if (/[A-Za-z0-9]/.test(ch)) return 0.56;
    if (/\s/.test(ch)) return 0.34;
    if (/[，。！？；：、（）【】《》「」『』“”]/.test(ch)) return 0.85;
    if (/[,.!?;:'"\-]/.test(ch)) return 0.42;
    return 1.0;
  }

  function textWeight(str) {
    let w = 0;
    for (const ch of String(str || '')) w += charWeight(ch);
    return w;
  }

  function wrapClauseAware(rawText, maxUnits) {
    const text = String(rawText || '').trim();
    if (!text) return [''];

    // Split into clause segments keeping punctuation attached to the clause end.
    const segments = [];
    let buf = '';
    for (const ch of text) {
      buf += ch;
      if (CLAUSE_BREAK.test(ch)) {
        segments.push(buf.trim());
        buf = '';
      }
    }
    if (buf.trim()) segments.push(buf.trim());

    const wrapped = [];
    for (const seg of segments) {
      if (textWeight(seg) <= maxUnits) {
        if (
          wrapped.length > 0 &&
          textWeight(wrapped[wrapped.length - 1]) + textWeight(seg) <= maxUnits * 0.96
        ) {
          wrapped[wrapped.length - 1] += seg;
        } else {
          wrapped.push(seg);
        }
        continue;
      }

      // Balanced wrap for long unpunctuated segments so two lines stay even and avoid awkward word splits.
      const chars = Array.from(seg);
      const totalW = textWeight(seg);
      const targetLines = Math.max(2, Math.ceil(totalW / maxUnits));
      const idealUnits = Math.min(maxUnits, (totalW / targetLines) * 1.08);
      let line = '';
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const nextLine = line + ch;
        const limit = wrapped.length < targetLines - 1 ? idealUnits : maxUnits;
        if (line && textWeight(nextLine) > limit) {
          if (PUNCT_NO_HEAD.has(ch)) {
            line = nextLine;
            continue;
          }
          if (line.length > 1 && PUNCT_NO_TAIL.has(line[line.length - 1])) {
            const tail = line[line.length - 1];
            wrapped.push(line.slice(0, -1).trim());
            line = tail + ch;
            continue;
          }
          wrapped.push(line.trim());
          line = ch.trim() ? ch : '';
        } else {
          line = nextLine;
        }
      }
      if (line.trim()) wrapped.push(line.trim());
    }

    // Anti-orphan balance if last line is <= 2 chars.
    if (wrapped.length >= 2) {
      const last = wrapped[wrapped.length - 1];
      const prev = wrapped[wrapped.length - 2];
      const lastCore = last.replace(PUNCT_TRAIL, '');
      if (lastCore.length <= 2 && prev.length >= 5 && !CLAUSE_BREAK.test(prev[prev.length - 1])) {
        const move = prev.slice(-2);
        wrapped[wrapped.length - 2] = prev.slice(0, -2);
        wrapped[wrapped.length - 1] = move + last;
      }
    }

    return wrapped;
  }

  function highlightSpan(text) {
    const clean = String(text || '').trim();
    const core = clean.replace(PUNCT_TRAIL, '');
    if (!core) return { start: 0, end: 0 };

    // Highlight the payoff clause after the last internal clause punctuation when available.
    const matches = [];
    const re = /[，。！？；：、]/gu;
    let m;
    while ((m = re.exec(core)) !== null) {
      matches.push(m.index);
    }
    if (matches.length > 0) {
      const lastBreak = matches[matches.length - 1];
      const tail = core.slice(lastBreak + 1).trim();
      if (tail.length >= 3) {
        const start = core.indexOf(tail, lastBreak + 1);
        return { start, end: start + tail.length };
      }
    }
    return { start: 0, end: core.length };
  }

  function accentForState(state) {
    switch (state) {
      case 'clean_date_sent':
      case 'circle_markup':
        return PALETTE.pine;
      case 'calendar_reschedule':
      case 'single_sentence':
        return PALETTE.ochre;
      default:
        return PALETTE.vermilion;
    }
  }

  function highlightWashForState(state) {
    switch (state) {
      case 'clean_date_sent':
      case 'circle_markup':
        return PALETTE.pineWash;
      case 'calendar_reschedule':
      case 'single_sentence':
        return PALETTE.ochreWash;
      default:
        return PALETTE.vermilionWash;
    }
  }

  /**
   * Draws a crisp minimal editorial pointer cursor at (x, y).
   */
  function drawCursor(parent, x, y, scale, pressed) {
    const g = svgEl('g', {
      transform: `translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${(scale || 1).toFixed(3)})`,
    });
    if (pressed) {
      g.appendChild(
        svgEl('circle', {
          cx: 0,
          cy: 0,
          r: 22,
          fill: 'none',
          stroke: PALETTE.pine,
          'stroke-width': 3,
          opacity: 0.45,
        })
      );
    }
    // Soft shadow
    g.appendChild(
      svgEl('path', {
        d: 'M 2 3 L 2 36 L 11 28 L 17 41 L 23 38 L 17 25 L 28 24 Z',
        fill: 'rgba(27,40,42,0.18)',
      })
    );
    // Crisp arrow
    g.appendChild(
      svgEl('path', {
        d: 'M 0 0 L 0 34 L 9.5 25.5 L 15.5 38.5 L 21.5 35.5 L 15.5 22.5 L 26.5 21.5 Z',
        fill: PALETTE.ink,
        stroke: PALETTE.sheet,
        'stroke-width': 2.5,
        'stroke-linejoin': 'round',
      })
    );
    parent.appendChild(g);
  }

  /**
   * Draws a clean paper-plane icon centered at (cx, cy).
   */
  function drawPaperPlane(parent, cx, cy, size, fill, angleDeg, opacity) {
    const s = size / 24;
    const g = svgEl('g', {
      transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${(angleDeg || 0).toFixed(1)}) scale(${s.toFixed(3)})`,
      opacity: opacity === undefined ? 1 : opacity,
    });
    g.appendChild(
      svgEl('path', {
        d: 'M -12 2 L 13 -10 L 5 11 L -1 4 L 6 -4 L -4 2 Z',
        fill,
        'stroke-linejoin': 'round',
      })
    );
    parent.appendChild(g);
  }

  /**
   * Draws subtle editorial email lines on a sheet card.
   */
  function drawSheetLines(parent, x, y, widths, gap, strokeColor, lineH) {
    const h = lineH || 10;
    for (let i = 0; i < widths.length; i++) {
      parent.appendChild(
        svgEl('rect', {
          x: x.toFixed(1),
          y: (y + i * gap).toFixed(1),
          width: widths[i].toFixed(1),
          height: h,
          rx: h / 2,
          fill: strokeColor,
        })
      );
    }
  }

  /**
   * Renders the fixed persistent email composer shell (window chrome, header,
   * body region, footer, and persistent Send button).
   */
  function renderWorkspace(stageGroup, clipId, state, prevState, u, lineText) {
    const intro = easeOutCubic(clamp(u / 0.34, 0, 1));
    const action = easeInOutCubic(clamp((u - 0.14) / 0.58, 0, 1));
    const settle = easeOutCubic(clamp((u - 0.52) / 0.36, 0, 1));

    // Outer soft drop shadow (stays well above y=860 subtitle safe zone)
    stageGroup.appendChild(
      svgEl('rect', {
        x: WIN.x + 8,
        y: WIN.y + 10,
        width: WIN.w,
        height: WIN.h,
        rx: WIN.rx,
        fill: 'rgba(27, 40, 42, 0.08)',
      })
    );

    // Main composer window frame
    stageGroup.appendChild(
      svgEl('rect', {
        x: WIN.x,
        y: WIN.y,
        width: WIN.w,
        height: WIN.h,
        rx: WIN.rx,
        fill: PALETTE.winBg,
        stroke: PALETTE.winBorder,
        'stroke-width': 2,
      })
    );

    // Clipped window interior so local transitions never bleed past the frame
    const inner = svgEl('g', { 'clip-path': `url(#${clipId})` });
    stageGroup.appendChild(inner);

    // Top chrome strip
    inner.appendChild(
      svgEl('rect', {
        x: WIN.x,
        y: WIN.y,
        width: WIN.w,
        height: WIN.chromeH,
        fill: PALETTE.winChrome,
      })
    );
    inner.appendChild(
      svgEl('line', {
        x1: WIN.x,
        y1: WIN.y + WIN.chromeH,
        x2: WIN.x + WIN.w,
        y2: WIN.y + WIN.chromeH,
        stroke: PALETTE.winBorder,
        'stroke-width': 1.5,
      })
    );

    // Three muted traffic dots
    const dotColors = [PALETTE.vermilionBorder, '#D7B27A', '#8AB0A5'];
    for (let i = 0; i < 3; i++) {
      inner.appendChild(
        svgEl('circle', {
          cx: WIN.x + 28 + i * 22,
          cy: WIN.y + WIN.chromeH / 2,
          r: 6,
          fill: dotColors[i],
          opacity: 0.78,
        })
      );
    }

    // Small persistent envelope emblem in top-right chrome
    const envX = WIN.x + WIN.w - 46;
    const envY = WIN.y + 15;
    inner.appendChild(
      svgEl('rect', {
        x: envX,
        y: envY,
        width: 24,
        height: 17,
        rx: 3,
        fill: 'none',
        stroke: PALETTE.inkMuted,
        'stroke-width': 1.8,
      })
    );
    inner.appendChild(
      svgEl('path', {
        d: `M ${envX + 2} ${envY + 2} L ${envX + 12} ${envY + 10} L ${envX + 22} ${envY + 2}`,
        fill: 'none',
        stroke: PALETTE.inkMuted,
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );

    // ------------------------------------------------------------------
    // Recipient Header Bar (y=180..244)
    // ------------------------------------------------------------------
    const headerH = 64;
    inner.appendChild(
      svgEl('rect', {
        x: WIN.x,
        y: WIN.headerY,
        width: WIN.w,
        height: headerH,
        fill: PALETTE.sheet,
      })
    );
    inner.appendChild(
      svgEl('line', {
        x1: WIN.x,
        y1: WIN.headerY + headerH,
        x2: WIN.x + WIN.w,
        y2: WIN.headerY + headerH,
        stroke: PALETTE.hairline,
        'stroke-width': 1.5,
      })
    );

    // Recipient label tag (minimal icon-like pill)
    inner.appendChild(
      svgEl(
        'text',
        {
          x: WIN.x + 36,
          y: WIN.headerY + 39,
          fill: PALETTE.inkMuted,
          'font-family': FONT_FAMILY,
          'font-size': 21,
          'font-weight': 600,
        },
        '收件人'
      )
    );

    // Recipient chips: normally 1 calm chip; splits into 3 audience chips in audience_explain_load
    const multiAmt =
      state === 'audience_explain_load'
        ? intro
        : prevState === 'audience_explain_load'
          ? 1 - intro
          : 0;

    const chipDefs = [
      { label: '对方', color: PALETTE.pine, bg: PALETTE.pineWash },
      { label: '抄送', color: PALETTE.ochre, bg: PALETTE.ochreWash },
      { label: '上级', color: PALETTE.vermilion, bg: PALETTE.vermilionWash },
    ];

    const chipBaseX = WIN.x + 120;
    const chipY = WIN.headerY + 15;
    for (let i = 0; i < chipDefs.length; i++) {
      const visible = i === 0 ? 1 : multiAmt;
      if (visible <= 0.02) continue;
      const cx = chipBaseX + i * 168 * multiAmt;
      const cg = svgEl('g', { opacity: visible.toFixed(3) });
      cg.appendChild(
        svgEl('rect', {
          x: cx.toFixed(1),
          y: chipY,
          width: 146,
          height: 34,
          rx: 17,
          fill: chipDefs[i].bg,
          stroke: chipDefs[i].color,
          'stroke-width': 1.4,
        })
      );
      cg.appendChild(
        svgEl('circle', {
          cx: (cx + 20).toFixed(1),
          cy: chipY + 17,
          r: 7,
          fill: chipDefs[i].color,
        })
      );
      cg.appendChild(
        svgEl('rect', {
          x: (cx + 38).toFixed(1),
          y: chipY + 13,
          width: 66 - i * 6,
          height: 8,
          rx: 4,
          fill: chipDefs[i].color,
          opacity: 0.45,
        })
      );
      inner.appendChild(cg);
    }

    // Subject hint line on right side of header
    inner.appendChild(
      svgEl('rect', {
        x: WIN.x + WIN.w - 252,
        y: WIN.headerY + 26,
        width: 214,
        height: 12,
        rx: 6,
        fill: PALETTE.lineMuted,
        opacity: 0.8,
      })
    );

    // ------------------------------------------------------------------
    // Collapsible Week Calendar Strip (smoothly expands in calendar_reschedule)
    // ------------------------------------------------------------------
    const calAmt =
      state === 'calendar_reschedule'
        ? intro
        : prevState === 'calendar_reschedule'
          ? 1 - intro
          : 0;
    const calH = 104 * calAmt;
    const bodyTop = WIN.headerY + headerH + calH;

    if (calH > 1) {
      const [fromDay, toDay] = extractDayPair(lineText);
      const calY = WIN.headerY + headerH;
      const calGroup = svgEl('g', { opacity: clamp(calAmt * 1.2, 0, 1).toFixed(3) });
      calGroup.appendChild(
        svgEl('rect', {
          x: WIN.x,
          y: calY,
          width: WIN.w,
          height: calH,
          fill: '#F1EDE4',
        })
      );
      calGroup.appendChild(
        svgEl('line', {
          x1: WIN.x,
          y1: calY + calH,
          x2: WIN.x + WIN.w,
          y2: calY + calH,
          stroke: PALETTE.hairline,
          'stroke-width': 1.5,
        })
      );

      // 6 calendar slots: Mon..Thu, [fromDay], [toDay]
      const slots = ['周一', '周二', '周三', '周四', fromDay, toDay];
      const cellW = 156;
      const cellGap = 20;
      const startX = WIN.x + 58;
      const cellY = calY + 14;
      const cellH = Math.max(0, calH - 28);

      for (let i = 0; i < slots.length; i++) {
        const sx = startX + i * (cellW + cellGap);
        const isSource = i === 4;
        const isTarget = i === 5;
        const fill = isTarget
          ? PALETTE.pineWash
          : isSource
            ? '#FAF6EF'
            : PALETTE.sheet;
        const stroke = isTarget
          ? PALETTE.pine
          : isSource
            ? PALETTE.ochre
            : PALETTE.sheetBorder;

        calGroup.appendChild(
          svgEl('rect', {
            x: sx,
            y: cellY,
            width: cellW,
            height: cellH,
            rx: 12,
            fill,
            stroke,
            'stroke-width': isTarget || isSource ? 2 : 1.2,
            'stroke-dasharray': isSource ? '6 5' : undefined,
          })
        );

        if (cellH > 32) {
          calGroup.appendChild(
            svgEl(
              'text',
              {
                x: sx + cellW / 2,
                y: cellY + 28,
                'text-anchor': 'middle',
                fill: isTarget ? PALETTE.pine : isSource ? PALETTE.ochre : PALETTE.inkMuted,
                'font-family': FONT_FAMILY,
                'font-size': 20,
                'font-weight': isTarget || isSource ? 700 : 500,
              },
              slots[i]
            )
          );
        }
      }

      // Moving meeting block token gliding from slot 4 -> slot 5 along a gentle arc
      const fromCx = startX + 4 * (cellW + cellGap) + cellW / 2;
      const toCx = startX + 5 * (cellW + cellGap) + cellW / 2;
      const moveT = state === 'calendar_reschedule' ? action : 1;
      const tokenCx = lerp(fromCx, toCx, moveT);
      const tokenCy = cellY + cellH - 20 - Math.sin(moveT * Math.PI) * 24;

      // Dashed trajectory arc
      calGroup.appendChild(
        svgEl('path', {
          d: `M ${fromCx} ${cellY + cellH - 20} Q ${(fromCx + toCx) / 2} ${cellY + cellH - 54} ${toCx} ${cellY + cellH - 20}`,
          fill: 'none',
          stroke: PALETTE.pine,
          'stroke-width': 2.2,
          'stroke-dasharray': '5 5',
          opacity: (0.65 * moveT).toFixed(3),
        })
      );

      // Ghost slot left at source
      calGroup.appendChild(
        svgEl('rect', {
          x: fromCx - 46,
          y: cellY + cellH - 30,
          width: 92,
          height: 20,
          rx: 10,
          fill: 'none',
          stroke: PALETTE.ochre,
          'stroke-width': 1.6,
          'stroke-dasharray': '4 4',
          opacity: (0.75 * moveT).toFixed(3),
        })
      );

      // Active moving meeting pill
      calGroup.appendChild(
        svgEl('rect', {
          x: (tokenCx - 48).toFixed(1),
          y: (tokenCy - 10).toFixed(1),
          width: 96,
          height: 20,
          rx: 10,
          fill: moveT > 0.5 ? PALETTE.pine : PALETTE.ochre,
        })
      );
      inner.appendChild(calGroup);
    }

    // ------------------------------------------------------------------
    // Email Composer Body Area (bodyTop .. WIN.footerY)
    // ------------------------------------------------------------------
    const bodyH = WIN.footerY - bodyTop;
    const bodyGroup = svgEl('g', { 'data-state': state });
    inner.appendChild(bodyGroup);

    const singleSheetX = WIN.x + 116;
    const singleSheetW = WIN.w - 232;
    const singleSheetY = bodyTop + 30;
    const singleSheetH = Math.max(240, bodyH - 56);

    // Helper: draw clean single-page email draft
    function drawBaseDraftSheet(opts) {
      const sx = opts.x !== undefined ? opts.x : singleSheetX;
      const sy = opts.y !== undefined ? opts.y : singleSheetY;
      const sw = opts.w !== undefined ? opts.w : singleSheetW;
      const sh = opts.h !== undefined ? opts.h : singleSheetH;

      bodyGroup.appendChild(
        svgEl('rect', {
          x: sx + 4,
          y: sy + 6,
          width: sw,
          height: sh,
          rx: 14,
          fill: 'rgba(27,40,42,0.06)',
        })
      );
      bodyGroup.appendChild(
        svgEl('rect', {
          x: sx,
          y: sy,
          width: sw,
          height: sh,
          rx: 14,
          fill: PALETTE.sheet,
          stroke: opts.border || PALETTE.sheetBorder,
          'stroke-width': 2,
        })
      );

      // Greeting line
      bodyGroup.appendChild(
        svgEl('rect', {
          x: sx + 46,
          y: sy + 40,
          width: 152,
          height: 12,
          rx: 6,
          fill: PALETTE.lineBody,
        })
      );

      // Line 1 (normal context)
      bodyGroup.appendChild(
        svgEl('rect', {
          x: sx + 46,
          y: sy + 82,
          width: sw * 0.72,
          height: 12,
          rx: 6,
          fill: PALETTE.lineMuted,
        })
      );

      // Line 2 (target sentence / date chip line)
      const targetY = sy + 124;
      if (opts.highlightSentence) {
        const hlW = sw * 0.64 * (opts.highlightProgress !== undefined ? opts.highlightProgress : 1);
        bodyGroup.appendChild(
          svgEl('rect', {
            x: sx + 38,
            y: targetY - 12,
            width: Math.max(12, hlW + 16),
            height: 36,
            rx: 8,
            fill: opts.highlightFill || PALETTE.ochreWash,
          })
        );
      }

      if (opts.dateChip) {
        // Prefix segment + highlighted date pill + suffix segment
        bodyGroup.appendChild(
          svgEl('rect', {
            x: sx + 46,
            y: targetY,
            width: 170,
            height: 12,
            rx: 6,
            fill: PALETTE.lineBody,
          })
        );
        const chipX = sx + 232;
        const chipW = 148;
        bodyGroup.appendChild(
          svgEl('rect', {
            x: chipX,
            y: targetY - 11,
            width: chipW,
            height: 34,
            rx: 10,
            fill: opts.dateChipBg || PALETTE.pineWash,
            stroke: opts.dateChipColor || PALETTE.pine,
            'stroke-width': 2,
          })
        );
        bodyGroup.appendChild(
          svgEl(
            'text',
            {
              x: chipX + chipW / 2,
              y: targetY + 13,
              'text-anchor': 'middle',
              fill: opts.dateChipColor || PALETTE.pine,
              'font-family': FONT_FAMILY,
              'font-size': 21,
              'font-weight': 700,
            },
            opts.dateChip
          )
        );
        bodyGroup.appendChild(
          svgEl('rect', {
            x: chipX + chipW + 18,
            y: targetY,
            width: 240,
            height: 12,
            rx: 6,
            fill: PALETTE.lineBody,
          })
        );
      } else {
        bodyGroup.appendChild(
          svgEl('rect', {
            x: sx + 46,
            y: targetY,
            width: sw * 0.64,
            height: 12,
            rx: 6,
            fill: opts.targetLineColor || PALETTE.inkSoft,
          })
        );
      }

      // Closing lines (pushed down if bloat is rendered)
      const tailY = opts.tailY !== undefined ? opts.tailY : sy + 174;
      if (tailY + 64 < sy + sh) {
        drawSheetLines(bodyGroup, sx + 46, tailY, [sw * 0.56, sw * 0.34], 38, PALETTE.lineMuted, 11);
      }

      // Minimal sign-off stroke
      bodyGroup.appendChild(
        svgEl('rect', {
          x: sx + 46,
          y: sy + sh - 46,
          width: 112,
          height: 10,
          rx: 5,
          fill: PALETTE.lineBody,
          opacity: 0.75,
        })
      );

      return { sx, sy, sw, sh, targetY };
    }

    // ------------------------------------------------------------------
    // State-Specific Local Mutations inside the Same Composer
    // ------------------------------------------------------------------
    let sendMode = 'ready'; // 'ready' | 'hover' | 'dim' | 'sent'
    let cursorPos = null; // { x, y, pressed }

    if (state === 'hover_send_tri') {
      // Three slightly fanned stacked drafts inside the composer
      const fan = lerp(0.55, 1.0, intro);
      const layers = [
        { dx: -54 * fan, dy: -18 * fan, rot: -3.2 * fan, tab: PALETTE.pine, tabX: 46, label: '稿 3', opacity: 0.9 },
        { dx: 54 * fan, dy: -12 * fan, rot: 2.8 * fan, tab: PALETTE.ochre, tabX: 492, label: '稿 2', opacity: 0.94 },
        { dx: 0, dy: 16, rot: 0, tab: PALETTE.vermilion, tabX: 282, label: '稿 1', opacity: 1.0 },
      ];
      const cardW = 670;
      const cardH = 342;
      const baseX = WIN.x + (WIN.w - cardW) / 2;
      const baseY = bodyTop + 72;

      for (let i = 0; i < layers.length; i++) {
        const L = layers[i];
        const cx = baseX + cardW / 2 + L.dx;
        const cy = baseY + cardH / 2 + L.dy;
        const g = svgEl('g', {
          transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${L.rot.toFixed(2)}) translate(${(-cardW / 2).toFixed(1)}, ${(-cardH / 2).toFixed(1)})`,
          opacity: L.opacity,
        });
        g.appendChild(
          svgEl('rect', {
            x: 5,
            y: 7,
            width: cardW,
            height: cardH,
            rx: 14,
            fill: 'rgba(27,40,42,0.08)',
          })
        );
        g.appendChild(
          svgEl('rect', {
            x: 0,
            y: 0,
            width: cardW,
            height: cardH,
            rx: 14,
            fill: PALETTE.sheet,
            stroke: i === 2 ? PALETTE.vermilionBorder : PALETTE.sheetBorder,
            'stroke-width': i === 2 ? 2.2 : 1.6,
          })
        );
        // Top tone tab (spaced cleanly across left / center / right with zero overlap)
        g.appendChild(
          svgEl('rect', {
            x: L.tabX,
            y: -15,
            width: 102,
            height: 30,
            rx: 15,
            fill: L.tab,
          })
        );
        g.appendChild(
          svgEl(
            'text',
            {
              x: L.tabX + 51,
              y: 6,
              'text-anchor': 'middle',
              fill: '#FFFFFF',
              'font-family': FONT_FAMILY,
              'font-size': 18,
              'font-weight': 700,
            },
            L.label
          )
        );
        // Distinct line rhythms per draft
        const widths = i === 0 ? [390, 510, 440, 290] : i === 1 ? [450, 560, 530, 480, 320] : [410, 540, 490, 360];
        drawSheetLines(g, 42, 56, widths, 44, i === 2 ? PALETTE.lineBody : PALETTE.lineMuted, 11);
        // Accent tone stripe on left margin
        g.appendChild(
          svgEl('rect', {
            x: 22,
            y: 52,
            width: 6,
            height: 168,
            rx: 3,
            fill: L.tab,
            opacity: 0.85,
          })
        );
        bodyGroup.appendChild(g);
      }

      sendMode = 'hover';
      // Poised hover just above the Send button edge (never clicks)
      const hoverBob = Math.sin(u * Math.PI * 2) * 5;
      cursorPos = {
        x: WIN.sendX + 64,
        y: WIN.sendY - 22 + hoverBob,
        pressed: false,
      };
    } else if (state === 'single_sentence') {
      const draft = drawBaseDraftSheet({
        highlightSentence: true,
        highlightProgress: intro,
        highlightFill: PALETTE.ochreWash,
        targetLineColor: PALETTE.ink,
      });

      // Deterministic editing caret at the end of the single highlighted sentence
      const caretX = draft.sx + 46 + draft.sw * 0.64 * intro + 8;
      bodyGroup.appendChild(
        svgEl('rect', {
          x: caretX.toFixed(1),
          y: draft.targetY - 7,
          width: 3.5,
          height: 26,
          rx: 2,
          fill: PALETTE.ochre,
        })
      );

      // Subtle edit focus bracket on left margin of line 2
      bodyGroup.appendChild(
        svgEl('rect', {
          x: draft.sx + 20,
          y: draft.targetY - 12,
          width: 6,
          height: 36,
          rx: 3,
          fill: PALETTE.ochre,
        })
      );

      sendMode = 'ready';
      cursorPos = {
        x: lerp(draft.sx + 320, draft.sx + 46 + draft.sw * 0.64 + 18, intro),
        y: draft.targetY + 18,
        pressed: false,
      };
    } else if (state === 'three_drafts_editor') {
      // Single draft fans out horizontally into 3 side-by-side draft cards
      const spread = prevState === 'three_drafts_editor' ? 1 : intro;
      const cardW = 330;
      const cardH = 386;
      const centerX = WIN.x + (WIN.w - cardW) / 2;
      const cardY = bodyTop + 52;
      const offsets = [-364, 0, 364];
      const configs = [
        {
          label: '稿 1 · 简短',
          accent: PALETTE.pine,
          widths: [220, 250, 190, 230, 140],
          markRow: 1,
        },
        {
          label: '稿 2 · 委婉',
          accent: PALETTE.ochre,
          widths: [240, 264, 258, 246, 224, 172],
          markRow: 2,
        },
        {
          label: '稿 3 · 详尽',
          accent: PALETTE.vermilion,
          widths: [252, 266, 260, 264, 248, 256, 210],
          markRow: 3,
        },
      ];

      for (let i = 0; i < 3; i++) {
        const cfg = configs[i];
        const x = centerX + offsets[i] * spread;
        const card = svgEl('g', {
          transform: `translate(${x.toFixed(1)}, ${cardY.toFixed(1)})`,
          opacity: (i === 1 ? 1 : clamp(spread * 1.3, 0.25, 1)).toFixed(3),
        });
        card.appendChild(
          svgEl('rect', {
            x: 4,
            y: 6,
            width: cardW,
            height: cardH,
            rx: 14,
            fill: 'rgba(27,40,42,0.07)',
          })
        );
        card.appendChild(
          svgEl('rect', {
            x: 0,
            y: 0,
            width: cardW,
            height: cardH,
            rx: 14,
            fill: PALETTE.sheet,
            stroke: i === 2 ? PALETTE.vermilionBorder : PALETTE.sheetBorder,
            'stroke-width': 2,
          })
        );
        // Colored top ribbon
        card.appendChild(
          svgEl('rect', {
            x: 0,
            y: 0,
            width: cardW,
            height: 44,
            rx: 14,
            fill: i === 0 ? PALETTE.pineWash : i === 1 ? PALETTE.ochreWash : PALETTE.vermilionWash,
          })
        );
        card.appendChild(
          svgEl('rect', {
            x: 0,
            y: 30,
            width: cardW,
            height: 14,
            fill: i === 0 ? PALETTE.pineWash : i === 1 ? PALETTE.ochreWash : PALETTE.vermilionWash,
          })
        );
        card.appendChild(
          svgEl(
            'text',
            {
              x: 24,
              y: 29,
              fill: cfg.accent,
              'font-family': FONT_FAMILY,
              'font-size': 20,
              'font-weight': 700,
            },
            cfg.label
          )
        );
        drawSheetLines(card, 28, 72, cfg.widths, 38, PALETTE.lineBody, 10);

        // Red-pencil editor review markings appearing progressively
        const markAlpha = clamp((action - i * 0.16) * 2.4, 0, 1);
        if (markAlpha > 0.02) {
          const my = 72 + cfg.markRow * 38;
          card.appendChild(
            svgEl('rect', {
              x: 24,
              y: my - 6,
              width: cfg.widths[cfg.markRow] + 8,
              height: 22,
              rx: 5,
              fill: PALETTE.vermilionWash,
              opacity: (0.85 * markAlpha).toFixed(3),
            })
          );
          card.appendChild(
            svgEl('line', {
              x1: 24,
              y1: my + 16,
              x2: 24 + cfg.widths[cfg.markRow],
              y2: my + 16,
              stroke: PALETTE.vermilion,
              'stroke-width': 2.6,
              opacity: markAlpha.toFixed(3),
            })
          );
        }
        bodyGroup.appendChild(card);
      }

      sendMode = 'dim';
      cursorPos = {
        x: lerp(WIN.x + 250, WIN.x + 900, action),
        y: cardY + 210 + Math.sin(action * Math.PI * 2) * 18,
        pressed: false,
      };
    } else if (state === 'circle_markup') {
      // Fold cleanly back to ONE calm sheet with hand-drawn vermilion circle around ONLY the changed phrase
      const draft = drawBaseDraftSheet({
        highlightSentence: false,
        targetLineColor: PALETTE.ink,
      });

      // Subtle clean diff tint inside circled span
      const cx = draft.sx + 286;
      const cy = draft.targetY + 6;
      const rx = 148;
      const ry = 31;

      bodyGroup.appendChild(
        svgEl('ellipse', {
          cx,
          cy,
          rx: rx - 8,
          ry: ry - 6,
          fill: PALETTE.vermilionWash,
          opacity: (0.65 * action).toFixed(3),
        })
      );

      // Organic hand-drawn circle path drawn smoothly via stroke-dashoffset
      const circlePath = `M ${cx - rx + 12} ${cy - 8} C ${cx - rx + 6} ${cy - ry - 8}, ${cx + rx - 14} ${cy - ry - 6}, ${cx + rx} ${cy - 2} C ${cx + rx + 8} ${cy + ry + 6}, ${cx - rx + 2} ${cy + ry + 8}, ${cx - rx - 4} ${cy + 2} C ${cx - rx - 8} ${cy - 12}, ${cx - rx + 36} ${cy - ry - 2}, ${cx - rx + 62} ${cy - ry + 1}`;
      const pathLen = 780;
      const dashOffset = pathLen * (1 - action);
      bodyGroup.appendChild(
        svgEl('path', {
          d: circlePath,
          fill: 'none',
          stroke: PALETTE.vermilion,
          'stroke-width': 4.5,
          'stroke-linecap': 'round',
          'stroke-dasharray': pathLen,
          'stroke-dashoffset': dashOffset.toFixed(1),
        })
      );

      // Small calm checkmark badge to the right of the circled edit
      if (settle > 0.05) {
        const bx = cx + rx + 26;
        bodyGroup.appendChild(
          svgEl('circle', {
            cx: bx,
            cy,
            r: 15,
            fill: PALETTE.pineWash,
            stroke: PALETTE.pine,
            'stroke-width': 2,
            opacity: settle.toFixed(3),
          })
        );
        bodyGroup.appendChild(
          svgEl('path', {
            d: `M ${bx - 6} ${cy} L ${bx - 1} ${cy + 5} L ${bx + 7} ${cy - 5}`,
            fill: 'none',
            stroke: PALETTE.pine,
            'stroke-width': 2.6,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            opacity: settle.toFixed(3),
          })
        );
      }

      sendMode = 'ready';
      cursorPos = {
        x: cx + Math.cos(action * Math.PI * 1.9 + Math.PI) * rx,
        y: cy + Math.sin(action * Math.PI * 1.9 + Math.PI) * ry,
        pressed: false,
      };
    } else if (state === 'calendar_reschedule') {
      const [fromDay, toDay] = extractDayPair(lineText);
      const activeDay = action < 0.45 ? fromDay : toDay;
      const activeColor = action < 0.45 ? PALETTE.ochre : PALETTE.pine;
      const activeBg = action < 0.45 ? PALETTE.ochreWash : PALETTE.pineWash;

      const draft = drawBaseDraftSheet({
        y: bodyTop + 20,
        h: Math.max(220, bodyH - 38),
        dateChip: activeDay,
        dateChipColor: activeColor,
        dateChipBg: activeBg,
      });

      // Subtle vertical connector from calendar bar to the inline date chip
      bodyGroup.appendChild(
        svgEl('line', {
          x1: draft.sx + 306,
          y1: bodyTop,
          x2: draft.sx + 306,
          y2: draft.targetY - 14,
          stroke: activeColor,
          'stroke-width': 2,
          'stroke-dasharray': '4 5',
          opacity: (0.65 * intro).toFixed(3),
        })
      );

      sendMode = 'ready';
    } else if (state === 'politeness_bloat') {
      // Polite fluff + prominent vermilion unrequested "reason block" expanding downward
      const [, toDay] = extractDayPair(lineText);
      const bloatH = 176 * action;
      const draft = drawBaseDraftSheet({
        y: bodyTop + 22,
        h: Math.max(300, bodyH - 42),
        dateChip: toDay === '改期' ? '下周一' : toDay,
        dateChipColor: PALETTE.pine,
        dateChipBg: PALETTE.pineWash,
        tailY: bodyTop + 22 + 168 + bloatH,
      });

      const expY = draft.targetY + 34;
      if (bloatH > 8) {
        const bloatG = svgEl('g', { opacity: clamp(action * 1.25, 0, 1).toFixed(3) });

        // Soft polite fluff strip (ochre wash)
        const politeH = Math.min(58, bloatH * 0.36);
        bloatG.appendChild(
          svgEl('rect', {
            x: draft.sx + 38,
            y: expY,
            width: draft.sw - 76,
            height: politeH,
            rx: 10,
            fill: PALETTE.ochreWash,
            opacity: 0.72,
          })
        );
        if (politeH > 32) {
          drawSheetLines(bloatG, draft.sx + 56, expY + 14, [draft.sw * 0.68, draft.sw * 0.52], 22, '#C89B5B', 9);
        }

        // Prominent unrequested vermilion "reason block"
        const reasonY = expY + politeH + 12;
        const reasonH = Math.max(0, bloatH - politeH - 16);
        if (reasonH > 16) {
          bloatG.appendChild(
            svgEl('rect', {
              x: draft.sx + 38,
              y: reasonY,
              width: draft.sw - 76,
              height: reasonH,
              rx: 12,
              fill: PALETTE.vermilionWash,
              stroke: PALETTE.vermilion,
              'stroke-width': 2.2,
              'stroke-dasharray': '7 5',
            })
          );
          // Tag badge on top-right of reason block
          if (reasonH > 36) {
            bloatG.appendChild(
              svgEl('rect', {
                x: draft.sx + draft.sw - 178,
                y: reasonY + 10,
                width: 126,
                height: 26,
                rx: 13,
                fill: PALETTE.vermilion,
              })
            );
            bloatG.appendChild(
              svgEl(
                'text',
                {
                  x: draft.sx + draft.sw - 115,
                  y: reasonY + 29,
                  'text-anchor': 'middle',
                  fill: '#FFFFFF',
                  'font-family': FONT_FAMILY,
                  'font-size': 16,
                  'font-weight': 700,
                },
                '补写的理由'
              )
            );
            drawSheetLines(
              bloatG,
              draft.sx + 56,
              reasonY + 22,
              [draft.sw * 0.58, draft.sw * 0.66, draft.sw * 0.44].slice(0, reasonH > 78 ? 3 : 2),
              26,
              PALETTE.vermilionBorder,
              10
            );
          }
        }
        bodyGroup.appendChild(bloatG);
      }

      sendMode = 'dim';
    } else if (state === 'question_reason') {
      // Same composer anchored in place; calm dark spotlight dims surrounding content while the reason card lifts forward
      const draft = drawBaseDraftSheet({
        y: bodyTop + 22,
        h: Math.max(300, bodyH - 42),
        tailY: bodyTop + 364,
      });

      // Local interior spotlight veil (never touches outer paper or bottom subtitle safe zone)
      bodyGroup.appendChild(
        svgEl('rect', {
          x: WIN.x,
          y: WIN.headerY,
          width: WIN.w,
          height: WIN.footerY - WIN.headerY,
          fill: PALETTE.spotlight,
          opacity: (0.76 * intro).toFixed(3),
        })
      );

      // Keep recipient label & chip subtly visible as ghost context through the veil
      bodyGroup.appendChild(
        svgEl(
          'text',
          {
            x: WIN.x + 36,
            y: WIN.headerY + 39,
            fill: 'rgba(252,251,247,0.46)',
            'font-family': FONT_FAMILY,
            'font-size': 21,
            'font-weight': 600,
          },
          '收件人'
        )
      );
      bodyGroup.appendChild(
        svgEl('rect', {
          x: WIN.x + 120,
          y: WIN.headerY + 15,
          width: 146,
          height: 34,
          rx: 17,
          fill: 'rgba(252,251,247,0.12)',
          stroke: 'rgba(252,251,247,0.34)',
          'stroke-width': 1.4,
        })
      );
      bodyGroup.appendChild(
        svgEl('circle', {
          cx: WIN.x + 140,
          cy: WIN.headerY + 32,
          r: 7,
          fill: '#8AB0A5',
          opacity: 0.78,
        })
      );

      // Spotlighted lifted reason card
      const liftY = lerp(0, -14, intro);
      const scale = lerp(1.0, 1.05, intro);
      const cardW = draft.sw - 64;
      const cardH = 196;
      const cardCx = draft.sx + draft.sw / 2;
      const cardCy = draft.targetY + 132 + liftY;

      const focusG = svgEl('g', {
        transform: `translate(${cardCx.toFixed(1)}, ${cardCy.toFixed(1)}) scale(${scale.toFixed(3)}) translate(${(-cardW / 2).toFixed(1)}, ${(-cardH / 2).toFixed(1)})`,
      });
      focusG.appendChild(
        svgEl('rect', {
          x: 0,
          y: 12,
          width: cardW,
          height: cardH,
          rx: 16,
          fill: 'rgba(0,0,0,0.32)',
        })
      );
      focusG.appendChild(
        svgEl('rect', {
          x: 0,
          y: 0,
          width: cardW,
          height: cardH,
          rx: 16,
          fill: PALETTE.sheet,
          stroke: PALETTE.vermilion,
          'stroke-width': 3,
        })
      );

      // Bold editorial quote marks + dynamic quoted phrase (strictly from copy if present)
      focusG.appendChild(
        svgEl(
          'text',
          {
            x: 34,
            y: 66,
            fill: PALETTE.vermilion,
            'font-family': FONT_FAMILY,
            'font-size': 56,
            'font-weight': 700,
            opacity: 0.88,
          },
          '“'
        )
      );

      const quoted = extractQuotedLead(lineText);
      if (quoted) {
        focusG.appendChild(
          svgEl(
            'text',
            {
              x: 92,
              y: 84,
              fill: PALETTE.ink,
              'font-family': FONT_FAMILY,
              'font-size': 42,
              'font-weight': 700,
            },
            quoted
          )
        );
        // Animated questioning vermilion underline beneath the quoted phrase
        const ulW = Math.min(cardW - 140, Math.max(180, quoted.length * 44)) * action;
        focusG.appendChild(
          svgEl('rect', {
            x: 92,
            y: 98,
            width: ulW.toFixed(1),
            height: 6,
            rx: 3,
            fill: PALETTE.vermilion,
          })
        );
        drawSheetLines(focusG, 92, 132, [cardW * 0.56, cardW * 0.36], 26, PALETTE.lineMuted, 9);
      } else {
        drawSheetLines(focusG, 92, 54, [cardW * 0.62, cardW * 0.54, cardW * 0.38], 34, PALETTE.vermilionBorder, 12);
        focusG.appendChild(
          svgEl('line', {
            x1: 92,
            y1: 158,
            x2: (92 + (cardW * 0.54) * action).toFixed(1),
            y2: 158,
            stroke: PALETTE.vermilion,
            'stroke-width': 4,
            'stroke-linecap': 'round',
          })
        );
      }

      // Question badge on top-right corner of the card
      focusG.appendChild(
        svgEl('circle', {
          cx: cardW - 44,
          cy: 44,
          r: 22,
          fill: PALETTE.vermilion,
        })
      );
      focusG.appendChild(
        svgEl(
          'text',
          {
            x: cardW - 44,
            y: 53,
            'text-anchor': 'middle',
            fill: '#FFFFFF',
            'font-family': FONT_FAMILY,
            'font-size': 28,
            'font-weight': 700,
          },
          '?'
        )
      );
      bodyGroup.appendChild(focusG);

      sendMode = 'dim';
    } else if (state === 'audience_explain_load') {
      // Multi-recipient branching connectors + 3-step explanation-depth trim scale beside the reason block
      const draft = drawBaseDraftSheet({
        y: bodyTop + 34,
        h: Math.max(292, bodyH - 54),
        tailY: bodyTop + 344,
      });

      // Decision hairlines connecting the 3 recipient chips down to the email draft
      for (let i = 0; i < 3; i++) {
        const rx = WIN.x + 193 + i * 168 * multiAmt;
        bodyGroup.appendChild(
          svgEl('path', {
            d: `M ${rx.toFixed(1)} ${WIN.headerY + 50} L ${rx.toFixed(1)} ${bodyTop + 14} L ${(draft.sx + 240 + i * 120).toFixed(1)} ${draft.sy}`,
            fill: 'none',
            stroke: chipDefs[i].color,
            'stroke-width': 1.8,
            'stroke-dasharray': '5 4',
            opacity: (0.72 * intro).toFixed(3),
          })
        );
      }

      // Reason block with 3-tier explanation slider/trim scale
      const boxX = draft.sx + 38;
      const boxY = draft.targetY + 34;
      const boxW = draft.sw - 252;
      const boxH = 136;

      bodyGroup.appendChild(
        svgEl('rect', {
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          rx: 12,
          fill: PALETTE.vermilionWash,
          stroke: PALETTE.vermilionBorder,
          'stroke-width': 2,
        })
      );

      // Dynamic length of lines inside the reason block pulsing across 3 depths
      const depth = 0.45 + 0.45 * Math.sin(action * Math.PI * 1.5);
      drawSheetLines(
        bodyGroup,
        boxX + 22,
        boxY + 26,
        [boxW * (0.42 + 0.44 * depth), boxW * (0.32 + 0.48 * depth), boxW * (0.24 + 0.36 * depth)],
        34,
        PALETTE.vermilionBorder,
        11
      );

      // Right-hand 3-level "解释多少" scale gauge
      const gaugeX = boxX + boxW + 24;
      const gaugeW = 152;
      bodyGroup.appendChild(
        svgEl('rect', {
          x: gaugeX,
          y: boxY,
          width: gaugeW,
          height: boxH,
          rx: 12,
          fill: '#F3EFE6',
          stroke: PALETTE.hairline,
          'stroke-width': 1.6,
        })
      );

      const tiers = ['少说', '居中', '细说'];
      const activeTier = Math.min(2, Math.floor(action * 3));
      for (let i = 0; i < 3; i++) {
        const ty = boxY + 20 + i * 36;
        const isOn = i === activeTier;
        bodyGroup.appendChild(
          svgEl('rect', {
            x: gaugeX + 14,
            y: ty,
            width: gaugeW - 28,
            height: 26,
            rx: 8,
            fill: isOn ? PALETTE.vermilion : PALETTE.sheet,
            stroke: isOn ? PALETTE.vermilion : PALETTE.hairline,
            'stroke-width': 1.2,
          })
        );
        bodyGroup.appendChild(
          svgEl(
            'text',
            {
              x: gaugeX + gaugeW / 2,
              y: ty + 19,
              'text-anchor': 'middle',
              fill: isOn ? '#FFFFFF' : PALETTE.inkSoft,
              'font-family': FONT_FAMILY,
              'font-size': 16,
              'font-weight': isOn ? 700 : 500,
            },
            tiers[i]
          )
        );
      }

      sendMode = 'dim';
      // Cursor hesitating back and forth near the Send button
      cursorPos = {
        x: WIN.sendX - 42 + Math.sin(action * Math.PI * 2) * 26,
        y: WIN.sendY + 14,
        pressed: false,
      };
    } else if (state === 'clean_date_sent') {
      // Bloated reason cleanly fades/retracts; minimal email with ONLY sage-circled date edit; cursor clicks Send!
      const [, toDay] = extractDayPair(lineText);
      const draft = drawBaseDraftSheet({
        dateChip: toDay === '改期' ? '下周一' : toDay,
        dateChipColor: PALETTE.pine,
        dateChipBg: PALETTE.pineWash,
      });

      // Fading ghost of the removed bloat disappearing smoothly at start of shot
      const retractAlpha = clamp(1 - intro * 1.4, 0, 1);
      if (retractAlpha > 0.02) {
        bodyGroup.appendChild(
          svgEl('rect', {
            x: draft.sx + 38,
            y: draft.targetY + 34,
            width: draft.sw - 76,
            height: (92 * retractAlpha).toFixed(1),
            rx: 10,
            fill: PALETTE.vermilionWash,
            opacity: (0.6 * retractAlpha).toFixed(3),
          })
        );
      }

      // Clean pine-sage oval around ONLY the date chip
      const dcx = draft.sx + 306;
      const dcy = draft.targetY + 6;
      const drx = 92;
      const dry = 29;
      const dPath = `M ${dcx - drx + 8} ${dcy - 6} C ${dcx - drx + 4} ${dcy - dry - 5}, ${dcx + drx - 10} ${dcy - dry - 5}, ${dcx + drx} ${dcy - 1} C ${dcx + drx + 5} ${dcy + dry + 4}, ${dcx - drx + 2} ${dcy + dry + 6}, ${dcx - drx - 2} ${dcy + 2} Z`;
      bodyGroup.appendChild(
        svgEl('path', {
          d: dPath,
          fill: 'none',
          stroke: PALETTE.pine,
          'stroke-width': 3.6,
          'stroke-linecap': 'round',
          opacity: intro.toFixed(3),
        })
      );

      // Send click choreography:
      // u in [0.18, 0.48]: cursor moves to Send button
      // u in [0.48, 0.60]: cursor presses down
      // u >= 0.56: Send button shifts to confirmed pine-sage '已发送' + paper-plane lifts cleanly
      const moveT = easeInOutCubic(clamp((u - 0.16) / 0.32, 0, 1));
      const isPressed = u >= 0.48 && u <= 0.60;
      const isSent = u >= 0.56;
      sendMode = isSent ? 'sent' : 'ready';

      cursorPos = {
        x: lerp(dcx + 120, WIN.sendX + 152, moveT),
        y: lerp(dcy + 40, WIN.sendY + 36 + (isPressed ? 4 : 0), moveT),
        pressed: isPressed,
      };

      // Light upward paper-plane glide after sending (stays safely inside the composer!)
      if (isSent) {
        const flyT = easeOutCubic(clamp((u - 0.56) / 0.34, 0, 1));
        const px = lerp(WIN.sendX + 46, WIN.sendX - 38, flyT);
        const py = lerp(WIN.sendY - 12, WIN.sendY - 118, flyT);
        // Graceful dotted flight trail
        bodyGroup.appendChild(
          svgEl('path', {
            d: `M ${WIN.sendX + 46} ${WIN.sendY - 12} Q ${WIN.sendX + 24} ${WIN.sendY - 72} ${px.toFixed(1)} ${py.toFixed(1)}`,
            fill: 'none',
            stroke: PALETTE.pine,
            'stroke-width': 2.5,
            'stroke-dasharray': '5 6',
            opacity: (0.7 * flyT).toFixed(3),
          })
        );
        drawPaperPlane(bodyGroup, px, py, 28, PALETTE.pine, -24, clamp(flyT * 1.4, 0, 1));
      }
    }

    // ------------------------------------------------------------------
    // Persistent Window Footer Bar + Locked Send Button (y=742..822)
    // ------------------------------------------------------------------
    inner.appendChild(
      svgEl('rect', {
        x: WIN.x,
        y: WIN.footerY,
        width: WIN.w,
        height: WIN.footerH,
        fill: PALETTE.sheet,
      })
    );
    inner.appendChild(
      svgEl('line', {
        x1: WIN.x,
        y1: WIN.footerY,
        x2: WIN.x + WIN.w,
        y2: WIN.footerY,
        stroke: PALETTE.hairline,
        'stroke-width': 1.5,
      })
    );

    // Subtle left-side composer footer lines (calm visual balance)
    for (let i = 0; i < 3; i++) {
      inner.appendChild(
        svgEl('rect', {
          x: WIN.x + 38 + i * 44,
          y: WIN.footerY + 32,
          width: 24,
          height: 16,
          rx: 4,
          fill: PALETTE.lineMuted,
          opacity: 0.72,
        })
      );
    }

    // Locked Send Button at bottom-right
    const sendFill =
      sendMode === 'sent'
        ? PALETTE.pine
        : sendMode === 'hover'
          ? PALETTE.vermilion
          : sendMode === 'dim'
            ? PALETTE.slateDim
            : PALETTE.ink;

    const pressScale = cursorPos && cursorPos.pressed ? 0.95 : 1.0;
    const sendCx = WIN.sendX + WIN.sendW / 2;
    const sendCy = WIN.sendY + WIN.sendH / 2;
    const sendG = svgEl('g', {
      transform: `translate(${sendCx}, ${sendCy}) scale(${pressScale}) translate(${-sendCx}, ${-sendCy})`,
      opacity: sendMode === 'dim' ? 0.56 : 1,
    });

    if (sendMode === 'hover') {
      // Soft poised halo around Send button when cursor hovers
      sendG.appendChild(
        svgEl('rect', {
          x: WIN.sendX - 6,
          y: WIN.sendY - 6,
          width: WIN.sendW + 12,
          height: WIN.sendH + 12,
          rx: 32,
          fill: 'none',
          stroke: PALETTE.vermilion,
          'stroke-width': 2.4,
          opacity: (0.4 + 0.25 * Math.sin(u * Math.PI * 2)).toFixed(3),
        })
      );
    }

    sendG.appendChild(
      svgEl('rect', {
        x: WIN.sendX,
        y: WIN.sendY,
        width: WIN.sendW,
        height: WIN.sendH,
        rx: 26,
        fill: sendFill,
      })
    );

    if (sendMode === 'sent') {
      // Checkmark + '已发送'
      sendG.appendChild(
        svgEl('path', {
          d: `M ${WIN.sendX + 34} ${WIN.sendY + 27} L ${WIN.sendX + 42} ${WIN.sendY + 35} L ${WIN.sendX + 56} ${WIN.sendY + 19}`,
          fill: 'none',
          stroke: '#FFFFFF',
          'stroke-width': 3.2,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );
      sendG.appendChild(
        svgEl(
          'text',
          {
            x: WIN.sendX + 108,
            y: WIN.sendY + 34,
            'text-anchor': 'middle',
            fill: '#FFFFFF',
            'font-family': FONT_FAMILY,
            'font-size': 22,
            'font-weight': 700,
          },
          '已发送'
        )
      );
    } else {
      drawPaperPlane(sendG, WIN.sendX + 44, WIN.sendY + 26, 20, '#FFFFFF', 0, 1);
      sendG.appendChild(
        svgEl(
          'text',
          {
            x: WIN.sendX + 104,
            y: WIN.sendY + 34,
            'text-anchor': 'middle',
            fill: '#FFFFFF',
            'font-family': FONT_FAMILY,
            'font-size': 22,
            'font-weight': 700,
          },
          '发送'
        )
      );
    }
    inner.appendChild(sendG);

    // Draw pointer cursor on top of composer when active
    if (cursorPos) {
      drawCursor(stageGroup, cursorPos.x, cursorPos.y, 1.05, cursorPos.pressed);
    }
  }

  /**
   * Renders the left editorial copy column & open top hairline.
   * Strictly keeps all elements above y=820 so y=860..1080 remains clean for subtitles.
   */
  function renderEditorialCopy(copyGroup, lineText, idx, total, state, u) {
    const accent = accentForState(state);
    const wash = highlightWashForState(state);

    // Top open editorial hairline
    copyGroup.appendChild(
      svgEl('line', {
        x1: 96,
        y1: 86,
        x2: 1824,
        y2: 86,
        stroke: PALETTE.hairline,
        'stroke-width': 1.5,
      })
    );

    // Minimal shot progress dots (top-left, zero invented numbers)
    const dotCount = Math.min(total, 16);
    const activeDot = total <= 16 ? idx : Math.floor((idx / Math.max(1, total - 1)) * (dotCount - 1));
    for (let i = 0; i < dotCount; i++) {
      copyGroup.appendChild(
        svgEl('circle', {
          cx: 104 + i * 22,
          cy: 62,
          r: i === activeDot ? 6 : 4.5,
          fill: i === activeDot ? accent : i < activeDot ? PALETTE.inkMuted : 'none',
          stroke: i === activeDot ? accent : PALETTE.inkMuted,
          'stroke-width': 1.6,
        })
      );
    }

    // Semantic accent bar above copy
    const barFade = easeOutCubic(clamp(u / 0.22, 0, 1));
    const copyYOffset = lerp(12, 0, barFade);
    const textGroup = svgEl('g', {
      transform: `translate(0, ${copyYOffset.toFixed(1)})`,
      opacity: clamp(0.35 + 0.65 * barFade, 0, 1).toFixed(3),
    });

    textGroup.appendChild(
      svgEl('rect', {
        x: 96,
        y: 256,
        width: 58,
        height: 6,
        rx: 3,
        fill: accent,
      })
    );

    // Smart clause-aware line wrap sized cleanly for left column (width ~520px)
    const wrapped = wrapClauseAware(lineText, 9.6);
    const fontSize = wrapped.length >= 4 ? 46 : 52;
    const lineStep = Math.round(fontSize * 1.48);
    const baseY = wrapped.length >= 4 ? 332 : 358;

    const span = highlightSpan(lineText);
    const flatFull = String(lineText || '').trim();
    let cursorOffset = 0;

    for (let i = 0; i < wrapped.length; i++) {
      const seg = wrapped[i];
      const segStart = flatFull.indexOf(seg, cursorOffset);
      const effectiveStart = segStart >= 0 ? segStart : cursorOffset;
      const effectiveEnd = effectiveStart + seg.length;
      cursorOffset = effectiveEnd;

      const ly = baseY + i * lineStep;

      // Subtle semantic highlight bar cleanly beneath the core payoff clause (no punctuation or whitespace tail)
      const hlStart = Math.max(effectiveStart, span.start);
      const hlEnd = Math.min(effectiveEnd, span.end);
      if (hlEnd > hlStart) {
        const beforeStr = seg.slice(0, hlStart - effectiveStart);
        const targetStr = seg.slice(hlStart - effectiveStart, hlEnd - effectiveStart).replace(PUNCT_TRAIL, '').trim();
        if (targetStr.length > 0) {
          const xStart = 96 + textWeight(beforeStr) * fontSize;
          const xWidth = textWeight(targetStr) * fontSize;
          textGroup.appendChild(
            svgEl('rect', {
              x: (xStart - 2).toFixed(1),
              y: (ly - fontSize * 0.14).toFixed(1),
              width: (xWidth + 4).toFixed(1),
              height: Math.round(fontSize * 0.24),
              rx: 5,
              fill: wash,
            })
          );
          textGroup.appendChild(
            svgEl('rect', {
              x: xStart.toFixed(1),
              y: (ly + fontSize * 0.08).toFixed(1),
              width: xWidth.toFixed(1),
              height: 4,
              rx: 2,
              fill: accent,
              opacity: 0.72,
            })
          );
        }
      }

      textGroup.appendChild(
        svgEl(
          'text',
          {
            x: 96,
            y: ly,
            fill: PALETTE.ink,
            stroke: PALETTE.ink,
            'stroke-width': 0.85,
            'paint-order': 'stroke fill',
            'font-family': FONT_FAMILY,
            'font-size': fontSize,
            'font-weight': 700,
          },
          seg
        )
      );
    }

    copyGroup.appendChild(textGroup);
  }

  /**
   * Public contract:
   *   window.mountMailScene(root, lines, durations) -> { seek(seconds) }
   */
  function mountMailScene(root, lines, durations) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new Error('mountMailScene requires a valid DOM root element');
    }

    const cleanLines = Array.isArray(lines) && lines.length > 0
      ? lines.map((s) => String(s == null ? '' : s).trim())
      : [''];

    const cleanDurations = cleanLines.map((_, i) => {
      const raw = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(raw) && raw > 0 ? raw : 3.5;
    });

    const states = cleanLines.map((line) => classifyLine(line));

    const starts = [];
    let totalDuration = 0;
    for (let i = 0; i < cleanDurations.length; i++) {
      starts.push(totalDuration);
      totalDuration += cleanDurations[i];
    }

    mountCounter += 1;
    const clipId = `nl-mail-win-clip-${mountCounter}`;

    // Cleanly mount fresh SVG (independent & re-entrant, pure DOM nodes only)
    while (root.firstChild) {
      root.removeChild(root.firstChild);
    }

    const svg = svgEl('svg', {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      width: WIDTH,
      height: HEIGHT,
      role: 'img',
      'aria-label': 'Mail workspace scene',
      'data-mail-scene': 'v1',
    });
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    // Static background + reusable clipPath
    const defs = svgEl('defs');
    const clip = svgEl('clipPath', { id: clipId });
    clip.appendChild(
      svgEl('rect', {
        x: WIN.x,
        y: WIN.y,
        width: WIN.w,
        height: WIN.h,
        rx: WIN.rx,
      })
    );
    defs.appendChild(clip);
    svg.appendChild(defs);

    // Uniform warm print paper ground (keeps bottom 220px subtitle safe zone calm & readable)
    const bgGroup = svgEl('g', { 'data-layer': 'backdrop' });
    bgGroup.appendChild(
      svgEl('rect', {
        x: 0,
        y: 0,
        width: WIDTH,
        height: HEIGHT,
        fill: PALETTE.paper,
      })
    );
    // Subtle paper grain strictly above subtitle safe zone (y < 840)
    for (let y = 112; y < SUBTITLE_SAFE_TOP - 24; y += 28) {
      bgGroup.appendChild(
        svgEl('line', {
          x1: 0,
          y1: y,
          x2: WIDTH,
          y2: y,
          stroke: PALETTE.paperGrain,
          'stroke-width': 1,
          opacity: 0.34,
        })
      );
    }
    svg.appendChild(bgGroup);

    const dynamicRoot = svgEl('g', { 'data-layer': 'scene' });
    svg.appendChild(dynamicRoot);
    root.appendChild(svg);

    function locate(seconds) {
      const raw = Number(seconds);
      const t = Number.isFinite(raw) ? clamp(raw, 0, totalDuration) : 0;
      let idx = cleanLines.length - 1;
      for (let i = 0; i < cleanLines.length; i++) {
        if (t < starts[i] + cleanDurations[i] || i === cleanLines.length - 1) {
          idx = i;
          break;
        }
      }
      const dur = cleanDurations[idx];
      const u = dur > 0 ? clamp((t - starts[idx]) / dur, 0, 1) : 1;
      return { t, idx, u };
    }

    function seek(seconds) {
      const { t, idx, u } = locate(seconds);
      const state = states[idx];
      const prevState = idx > 0 ? states[idx - 1] : null;
      const lineText = cleanLines[idx];

      // Clear & deterministically rebuild dynamic layer from pure (t, idx, u)
      while (dynamicRoot.firstChild) {
        dynamicRoot.removeChild(dynamicRoot.firstChild);
      }

      svg.setAttribute('data-shot-index', String(idx));
      svg.setAttribute('data-shot-state', state);
      svg.setAttribute('data-time', t.toFixed(4));

      const copyGroup = svgEl('g', { 'data-layer': 'copy' });
      const stageGroup = svgEl('g', { 'data-layer': 'workspace' });
      dynamicRoot.appendChild(copyGroup);
      dynamicRoot.appendChild(stageGroup);

      renderEditorialCopy(copyGroup, lineText, idx, cleanLines.length, state, u);
      renderWorkspace(stageGroup, clipId, state, prevState, u, lineText);
    }

    // Initialize cleanly at t = 0
    seek(0);

    return { seek };
  }

  mountMailScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountMailScene = mountMailScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountMailScene, classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
