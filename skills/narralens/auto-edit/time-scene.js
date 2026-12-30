/**
 * Layered hand-drawn editorial OpenFilm scene for time-ledger, street-corner shopfront,
 * observation-horizon, walk, crosswalk-blank, and closing-laptop chapters.
 *
 * Contract:
 *   window.mountTimeScene(root, lines, durations) -> { seek(seconds) }
 *
 * Guarantees:
 *   - Pure deterministic seek(seconds): out-of-order / repeated / re-entrant calls
 *     always yield identical SVG DOM & pixels for the same timestamp.
 *   - Pure SVG DOM (createElementNS + textContent only; no raw HTML parsing, no external URLs).
 *   - No wall-clock timers or CSS animations; direct OpenFilm window.film.frame(t) compatibility.
 *   - Default 1920x1080 stage; clean unobstructed bottom 220px subtitle safe zone (y = 860..1080).
 *   - Semantic keyword routing strictly from copy text (never hardcoded shot index).
 *   - Varied shot scales and 4 distinct typographic layouts (avoids monotonous left-text/right-art
 *     and avoids file piles).
 */
(function (globalScope) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const SUBTITLE_SAFE_TOP = 860; // Bottom 220px (860..1080) reserved spotless for subtitles.

  const PALETTE = Object.freeze({
    paper: '#ECE7DD',
    paperDeep: '#E3DCCF',
    paperGrain: '#DDD5C6',
    cream: '#FAF8F2',
    ink: '#1B282A',
    inkSoft: '#49585A',
    inkMuted: '#788486',
    hairline: '#CFC7B8',
    pine: '#2D6A5E',
    pineDark: '#1E463F',
    pineWash: '#D8E8E2',
    pinePale: '#E5EFEA',
    vermilion: '#C84B31',
    vermilionDark: '#9D3722',
    vermilionWash: '#F4DCD4',
    vermilionLight: '#DE8572',
    ochre: '#C68938',
    ochreLight: '#E8B86B',
    ochreWash: '#F5E7CE',
    twilight: '#1F3136',
    twilightMid: '#2D4349',
    duskWarm: '#E6C395',
    shadow: 'rgba(27, 40, 42, 0.09)',
  });

  const FONT_FAMILY =
    '"Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Zen Hei", "Microsoft YaHei", "PingFang SC", sans-serif';

  const PUNCT_NO_HEAD = new Set('，。！？；：、）】》」』”’,.!?;:)');
  const PUNCT_NO_TAIL = new Set('（【《「『“‘(');
  const PUNCT_TRAIL = /[，。！？；：、,.!?;:]+$/u;
  const CLAUSE_BREAK = /[，。！？；：、]/u;

  let mountSeq = 0;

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

  function easeOutBack(t) {
    const x = clamp(t, 0, 1);
    const c1 = 1.4;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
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

  // ---------------------------------------------------------------------------
  // Hand-drawn editorial geometry primitives (100% deterministic, zero randomness)
  // ---------------------------------------------------------------------------
  function wobble(seed, amp) {
    return Math.sin(seed * 12.9898) * amp;
  }

  function handRectPath(x, y, w, h, seed) {
    const s = seed || 1;
    const w1 = wobble(s + 1, 2.0);
    const w2 = wobble(s + 2, 2.0);
    const w3 = wobble(s + 3, 2.0);
    const w4 = wobble(s + 4, 2.0);
    const mx = x + w * 0.5;
    const my = y + h * 0.5;
    return (
      `M ${(x + w1).toFixed(1)} ${(y + w2).toFixed(1)} ` +
      `Q ${mx.toFixed(1)} ${(y - w3).toFixed(1)} ${(x + w + w4).toFixed(1)} ${(y + w1).toFixed(1)} ` +
      `Q ${(x + w + w2).toFixed(1)} ${my.toFixed(1)} ${(x + w - w1).toFixed(1)} ${(y + h + w3).toFixed(1)} ` +
      `Q ${mx.toFixed(1)} ${(y + h + w4).toFixed(1)} ${(x - w2).toFixed(1)} ${(y + h - w1).toFixed(1)} ` +
      `Q ${(x - w3).toFixed(1)} ${my.toFixed(1)} ${(x + w1).toFixed(1)} ${(y + w2).toFixed(1)} Z`
    );
  }

  function handLinePath(x1, y1, x2, y2, bow) {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 + (bow || 0);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  function drawHatch(parent, x, y, w, h, step, stroke, opacity) {
    const g = svgEl('g', { opacity: opacity === undefined ? 0.24 : opacity });
    const s = step || 14;
    for (let d = -h; d < w + h; d += s) {
      const x1 = clamp(x + d, x, x + w);
      const y1 = y + Math.max(0, -d);
      const x2 = clamp(x + d - h, x, x + w);
      const y2 = y + Math.min(h, w - d + h);
      if (x1 === x2 && y1 === y2) continue;
      g.appendChild(
        svgEl('line', {
          x1: x1.toFixed(1),
          y1: y1.toFixed(1),
          x2: x2.toFixed(1),
          y2: y2.toFixed(1),
          stroke: stroke || PALETTE.inkSoft,
          'stroke-width': 1.2,
        })
      );
    }
    parent.appendChild(g);
  }

  function drawHandBox(parent, x, y, w, h, opts) {
    const o = opts || {};
    if (o.shadow !== false) {
      parent.appendChild(
        svgEl('path', {
          d: handRectPath(x + (o.shadowDx || 7), y + (o.shadowDy || 8), w, h, (o.seed || 1) + 9),
          fill: o.shadowColor || PALETTE.shadow,
        })
      );
    }
    parent.appendChild(
      svgEl('path', {
        d: handRectPath(x, y, w, h, o.seed || 1),
        fill: o.fill || PALETTE.cream,
        stroke: o.stroke || PALETTE.ink,
        'stroke-width': o.strokeWidth || 2.4,
        'stroke-linejoin': 'round',
        'stroke-dasharray': o.dash,
      })
    );
  }

  function drawHandCircleLoop(parent, cx, cy, rx, ry, color, progress, strokeWidth) {
    const p = clamp(progress, 0, 1);
    const d =
      `M ${(cx - rx + 10).toFixed(1)} ${(cy - 8).toFixed(1)} ` +
      `C ${(cx - rx + 4).toFixed(1)} ${(cy - ry - 10).toFixed(1)}, ${(cx + rx - 14).toFixed(1)} ${(cy - ry - 7).toFixed(1)}, ${(cx + rx + 2).toFixed(1)} ${(cy - 2).toFixed(1)} ` +
      `C ${(cx + rx + 9).toFixed(1)} ${(cy + ry + 8).toFixed(1)}, ${(cx - rx + 4).toFixed(1)} ${(cy + ry + 10).toFixed(1)}, ${(cx - rx - 5).toFixed(1)} ${(cy + 3).toFixed(1)} ` +
      `C ${(cx - rx - 8).toFixed(1)} ${(cy - 14).toFixed(1)}, ${(cx - rx + 36).toFixed(1)} ${(cy - ry - 3).toFixed(1)}, ${(cx - rx + 68).toFixed(1)} ${(cy - ry + 2).toFixed(1)}`;
    const approxLen = Math.round(Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))) * 1.15);
    parent.appendChild(
      svgEl('path', {
        d,
        fill: 'none',
        stroke: color || PALETTE.vermilion,
        'stroke-width': strokeWidth || 5,
        'stroke-linecap': 'round',
        'stroke-dasharray': approxLen,
        'stroke-dashoffset': (approxLen * (1 - p)).toFixed(1),
      })
    );
  }

  // ---------------------------------------------------------------------------
  // Semantic Keyword Router (strictly copy-driven, never hardcoded shot index)
  // ---------------------------------------------------------------------------
  function classifyLine(rawLine) {
    const text = String(rawLine || '').trim();
    const has = (list) => list.some((k) => text.indexOf(k) !== -1);

    // 1. Long-horizon observation / stretching time (explicitly NOT stopwatch_40!)
    if (
      has(['观察时间拉长', '拉长', '多开一会儿', '开了八个月', '八个月', '时间拉长']) ||
      (has(['观察']) && has(['拉长', '更长', '长期', '结果又不一样']))
    ) {
      return 'horizon_stretch';
    }

    // 2. Corner shop lit ending ("路过拐角，替我看看，那块招牌亮了没有")
    if (
      (has(['亮了没有', '亮没亮', '路过拐角', '看看那块招牌']) ||
        (has(['路过', '替我看看']) && has(['拐角', '招牌', '亮'])))
    ) {
      return 'corner_lit_ending';
    }

    // 3. Day vs night glowing shop signboard ("白天看一眼，等天黑了，再看看亮灯的样子")
    if (has(['白天', '天黑', '亮灯的样子', '夜里看', '傍晚亮灯'])) {
      return 'day_to_night_sign';
    }

    // 4. Crosswalk blank breathing space
    if (has(['路口', '空白', '留白', '斑马线', '等灯', '红绿灯', '发呆', '喘口气'])) {
      return 'crosswalk_blank';
    }

    // 5. Evening walk / strolling outside (including "早一点合上电脑，就去街上走走")
    if (has(['散步', '街上走走', '去街上', '走走', '步行', '晚风', '回家路上', '走一走'])) {
      return 'evening_walk';
    }

    // 6. Close laptop / quiet dusk desk
    if (has(['关电脑', '合上电脑', '合盖', '关机', '熄屏', '收工', '明天再说'])) {
      return 'close_laptop';
    }

    // 7. Mini mail send callback ("只改日期。核对完，按发送")
    if (has(['只改日期', '按发送', '核对完'])) {
      return 'mini_mail_send';
    }

    // 8. Pen before opening tool ("打开工具之前，先写下你要改的那一句")
    if (has(['打开工具之前', '先写下', '写下你要改', '先定一句'])) {
      return 'pen_before_screen';
    }

    // 9. Boundary stop line ("谁有权说，做到这儿就够了")
    if (has(['就够了', '谁有权说', '做到这儿', '停下来', '画条线', '边界'])) {
      return 'boundary_stop_line';
    }

    // 10. Morning deadline crush ("每一版，明早都得交")
    if (has(['明早', '都得交', '截稿', 'ddl', '期限', '交稿'])) {
      return 'morning_deadline_crush';
    }

    // 11. Unhurried picking ("省下找人反复改图的工夫，刚好够我慢慢挑")
    if (has(['慢慢挑', '改图的工夫', '反复改图', '刚好够我'])) {
      return 'unhurried_pick';
    }

    // 12. Time-ledger & workload bloat ("塞得满", "工作量膨胀", "时间账", "填满")
    if (
      has(['塞得满', '塞满', '填满', '膨胀', '工作量', '时间账', '账本', '更忙', '同时发生', '超载'])
    ) {
      return 'time_ledger_bloat';
    }

    // 13. Stopwatch stop / experiment cut-off ("秒表一停，实验里的任务就结束了")
    if (has(['秒表一停', '任务就结束', '停下秒表', '实验就结束'])) {
      return 'stopwatch_stop_cut';
    }

    // 14. Unmeasured fatigue gap ("接几件活，下班有多累，秒表都没量")
    if (has(['秒表都没量', '都没量', '没量', '有多累', '接几件活'])) {
      return 'unmeasured_fatigue_gap';
    }

    // 15. Stopwatch -40% ONLY when explicitly stating 平均用时少百分之四十 / 40% and NOT a question/negation
    const has40 = has(['百分之四十', '40%']);
    const isQuestionOrNegation = has(['？', '?', '吗', '难道', '并非', '并没有', '不是', '没有少', '没少', '未必', '不一定']);
    if (
      has40 &&
      !isQuestionOrNegation &&
      has(['平均用时', '用时']) &&
      has(['少', '省', '降', '减', '缩短'])
    ) {
      return 'stopwatch_40';
    }
    if (has(['秒表', '平均用时', '用时少'])) {
      return 'stopwatch_generic';
    }

    // 16. Writing study desk setup ("诺伊和张做过一个职业写作实验")
    if (has(['写作实验', '诺伊', '职业写作', '实验'])) {
      return 'writing_study_desk';
    }

    // 17. Workday horizon ("你的工作日呢")
    if (has(['工作日', '一整天', '全天'])) {
      return 'workday_horizon';
    }

    // 18a. Shop trying different hanging signboards ("多试几块招牌" — distinct from judge_signs!)
    if (has(['多试几块招牌', '试几块招牌', '几块招牌', '换几块招牌']) && !has(['评委'])) {
      return 'shop_try_signs';
    }

    // 18b. Judge picking signboards ("评委", "挑招牌", "挑出", "胜出", "选招牌")
    if (has(['评委', '挑招牌', '挑出', '胜出', '选招牌'])) {
      return 'judge_signs';
    }

    // 19. Style cascade ("再来一页。再换个风格")
    if (has(['再来一页', '换个风格', '多来几版', '再来几版', '几套方案'])) {
      return 'style_cascade';
    }

    // 20. Extra sketch spark ("可再想一版，反正也就顺手的事")
    if (has(['顺手', '再想一版', '再来一版'])) {
      return 'extra_sketch_spark';
    }

    // 21. Single corner signboard ("原本交一版，你已经想好了，叫拐角")
    if (has(['叫拐角', '想好了', '原本交一版']) && !has(['回到'])) {
      return 'corner_sign_one';
    }

    // 22. Street corner shopfront ("拐角", "新店起个名字", "拐角小店", "街角")
    if (has(['拐角', '新店', '起个名字', '店名', '小店', '街角', '门头', '街景'])) {
      return 'corner_shop';
    }

    // 23. Scope reach expansion ("手伸得也更远，开始接以前不碰的活")
    if (has(['手伸得', '不碰的活', '接以前', '越界', '揽活', '多接'])) {
      return 'scope_reach_expand';
    }

    // 24. Rhythm acceleration ("干活的节奏快了")
    if (has(['节奏快', '变快了', '节奏', '提速', '更快'])) {
      return 'rhythm_accelerate';
    }

    // 25. Sample scope restraint ("一家公司的观察，没法替所有人喊累")
    if (has(['一家公司', '替所有人', '没法替', '样本', '不代表'])) {
      return 'sample_scope_boundary';
    }

    // 26. Field observation building ("伯克利", "科技公司", "研究者")
    if (has(['伯克利', '研究者', '科技公司', '观察了一家', '调研'])) {
      return 'field_observation_building';
    }

    // 27. Weighing options ("多试几版，就一定是坏事吗")
    if (has(['坏事吗', '一定是', '好事', '两面', '权衡'])) {
      return 'scale_weigh_options';
    }

    // 28. Fast pen gain ("写得快，确实能省时间")
    if (has(['写得快', '省时间', '省下时间', '省时'])) {
      return 'fast_pen_gain';
    }

    // Calm fallback
    return has(['？', '?']) ? 'scale_weigh_options' : 'fast_pen_gain';
  }

  function extractShopName(line) {
    const text = String(line || '');
    const m = text.match(/叫[「“]?([\u4e00-\u9fa5]{2,4})[」”]?/u);
    if (m) return m[1];
    if (text.indexOf('拐角') !== -1) return '拐角';
    return '拐角';
  }

  function extractDurationTag(line) {
    const text = String(line || '');
    const m = text.match(/[一二两三四五六七八九十0-9]+(?:个月|周|天|年)/u);
    return m ? m[0] : '';
  }

  // ---------------------------------------------------------------------------
  // Typography helpers (max 30 chars, clean clause wrap, zero bottom-zone bleed)
  // ---------------------------------------------------------------------------
  function charWeight(ch) {
    if (!ch) return 0;
    if (/[A-Za-z0-9]/.test(ch)) return 0.56;
    if (/\s/.test(ch)) return 0.32;
    if (/[，。！？；：、（）【】《》「」『』“”]/.test(ch)) return 0.85;
    if (/[,.!?;:'"\-%]/.test(ch)) return 0.45;
    return 1.0;
  }

  function textWeight(str) {
    let w = 0;
    for (const ch of String(str || '')) w += charWeight(ch);
    return w;
  }

  function wrapLines(rawText, maxUnits) {
    const text = String(rawText || '').trim();
    if (!text) return [''];
    if (textWeight(text) <= maxUnits) return [text];

    // Split by clause punctuation first
    const clauses = [];
    let buf = '';
    for (const ch of text) {
      buf += ch;
      if (CLAUSE_BREAK.test(ch)) {
        clauses.push(buf.trim());
        buf = '';
      }
    }
    if (buf.trim()) clauses.push(buf.trim());

    const out = [];
    for (const seg of clauses) {
      if (textWeight(seg) <= maxUnits) {
        if (out.length > 0 && textWeight(out[out.length - 1]) + textWeight(seg) <= maxUnits * 0.96) {
          out[out.length - 1] += seg;
        } else {
          out.push(seg);
        }
        continue;
      }
      const chars = Array.from(seg);
      const totalW = textWeight(seg);
      const targetN = Math.max(2, Math.ceil(totalW / maxUnits));
      const ideal = Math.min(maxUnits, (totalW / targetN) * 1.08);
      let cur = '';
      for (const ch of chars) {
        const next = cur + ch;
        const lim = out.length < targetN - 1 ? ideal : maxUnits;
        if (cur && textWeight(next) > lim) {
          if (PUNCT_NO_HEAD.has(ch)) {
            cur = next;
            continue;
          }
          if (cur.length > 1 && PUNCT_NO_TAIL.has(cur[cur.length - 1])) {
            const tail = cur[cur.length - 1];
            out.push(cur.slice(0, -1));
            cur = tail + ch;
            continue;
          }
          out.push(cur);
          cur = ch;
        } else {
          cur = next;
        }
      }
      if (cur) out.push(cur);
    }

    if (out.length >= 2) {
      const last = out[out.length - 1];
      const prev = out[out.length - 2];
      if (last.replace(PUNCT_TRAIL, '').length <= 2 && prev.length >= 5 && !CLAUSE_BREAK.test(prev[prev.length - 1])) {
        out[out.length - 2] = prev.slice(0, -2);
        out[out.length - 1] = prev.slice(-2) + last;
      }
    }
    return out;
  }

  // Layout presets per motif so consecutive shots vary framing & shot scale naturally
  const MOTIF_META = Object.freeze({
    fast_pen_gain: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    writing_study_desk: { layout: 'top_center', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    stopwatch_40: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    stopwatch_generic: { layout: 'top_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    stopwatch_stop_cut: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    workday_horizon: { layout: 'top_center', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    unmeasured_fatigue_gap: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    horizon_stretch: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    corner_shop: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    corner_sign_one: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    extra_sketch_spark: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    style_cascade: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    shop_try_signs: { layout: 'top_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    judge_signs: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    field_observation_building: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    rhythm_accelerate: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    scope_reach_expand: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    sample_scope_boundary: { layout: 'sparse_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    time_ledger_bloat: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    scale_weigh_options: { layout: 'top_center', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    day_to_night_sign: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    unhurried_pick: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    morning_deadline_crush: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    boundary_stop_line: { layout: 'sparse_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    pen_before_screen: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    mini_mail_send: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    evening_walk: { layout: 'top_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    crosswalk_blank: { layout: 'sparse_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    close_laptop: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    corner_lit_ending: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
  });

  function renderCopy(group, text, idx, total, motif, u) {
    const meta = MOTIF_META[motif] || { layout: 'top_center', accent: PALETTE.pine, wash: PALETTE.pineWash };
    const intro = easeOutCubic(clamp(u / 0.24, 0, 1));
    const dy = lerp(10, 0, intro);

    // Subtle top editorial hairline + minimal progress dots (zero invented numbers)
    group.appendChild(
      svgEl('line', {
        x1: 96,
        y1: 72,
        x2: 1824,
        y2: 72,
        stroke: PALETTE.hairline,
        'stroke-width': 1.4,
      })
    );
    const dotCount = Math.min(total, 12);
    const activeDot = total <= 12 ? idx : Math.floor((idx / Math.max(1, total - 1)) * (dotCount - 1));
    for (let i = 0; i < dotCount; i++) {
      group.appendChild(
        svgEl('circle', {
          cx: 104 + i * 22,
          cy: 50,
          r: i === activeDot ? 5.5 : 4,
          fill: i === activeDot ? meta.accent : i < activeDot ? PALETTE.inkMuted : 'none',
          stroke: i === activeDot ? meta.accent : PALETTE.inkMuted,
          'stroke-width': 1.5,
        })
      );
    }

    const tg = svgEl('g', {
      'data-layout': meta.layout,
      transform: `translate(0, ${dy.toFixed(1)})`,
      opacity: clamp(0.35 + 0.65 * intro, 0, 1).toFixed(3),
    });

    let anchor = 'start';
    let x = 96;
    let baseY = 148;
    let maxUnits = 24;
    let fontSize = 46;
    let barX = 96;
    let barY = 98;

    if (meta.layout === 'top_center') {
      anchor = 'middle';
      x = 960;
      baseY = 158;
      maxUnits = 26;
      fontSize = 46;
      barX = 960 - 30;
      barY = 90;
    } else if (meta.layout === 'top_left') {
      anchor = 'start';
      x = 96;
      baseY = 160;
      maxUnits = 22;
      fontSize = 46;
      barX = 96;
      barY = 92;
    } else if (meta.layout === 'top_right') {
      anchor = 'start';
      x = 1136;
      baseY = 198;
      maxUnits = 13.5;
      fontSize = 46;
      barX = 1136;
      barY = 128;
    } else if (meta.layout === 'sparse_left') {
      anchor = 'start';
      x = 112;
      baseY = 278;
      maxUnits = 12.2;
      fontSize = 48;
      barX = 112;
      barY = 212;
    } else if (meta.layout === 'sparse_right') {
      anchor = 'start';
      x = 1128;
      baseY = 278;
      maxUnits = 12.8;
      fontSize = 48;
      barX = 1128;
      barY = 212;
    }

    const lines = wrapLines(text, maxUnits);
    if (lines.length >= 3 && (meta.layout === 'top_center' || meta.layout === 'top_left')) {
      fontSize = 40;
    }

    tg.appendChild(
      svgEl('rect', {
        x: barX,
        y: barY,
        width: 60,
        height: 5,
        rx: 2.5,
        fill: meta.accent,
      })
    );

    const step = Math.round(fontSize * 1.38);
    for (let i = 0; i < lines.length; i++) {
      const ly = baseY + i * step;
      const lineStr = lines[i];
      const core = lineStr.replace(PUNCT_TRAIL, '').trim();
      if (i === lines.length - 1 && core.length > 0) {
        const w = textWeight(core) * fontSize;
        const hx = anchor === 'middle' ? x - w / 2 : x;
        tg.appendChild(
          svgEl('rect', {
            x: (hx - 3).toFixed(1),
            y: (ly - fontSize * 0.14).toFixed(1),
            width: (w + 6).toFixed(1),
            height: Math.round(fontSize * 0.24),
            rx: 4,
            fill: meta.wash,
          })
        );
      }
      tg.appendChild(
        svgEl(
          'text',
          {
            x,
            y: ly,
            'text-anchor': anchor,
            fill: PALETTE.ink,
            stroke: PALETTE.ink,
            'stroke-width': 0.75,
            'paint-order': 'stroke fill',
            'font-family': FONT_FAMILY,
            'font-size': fontSize,
            'font-weight': 700,
          },
          lineStr
        )
      );
    }

    group.appendChild(tg);
  }

  // ---------------------------------------------------------------------------
  // Shared layered architectural / scenic building blocks
  // ---------------------------------------------------------------------------
  function drawCornerShopfront(parent, ox, oy, scale, opts) {
    const o = opts || {};
    const nightAmt = clamp(o.nightAmt || 0, 0, 1);
    const lampOn = clamp(o.lampOn || 0, 0, 1);
    const swingDeg = o.swingDeg || 0;
    const signText = o.signText || '';

    const g = svgEl('g', {
      transform: `translate(${ox.toFixed(1)}, ${oy.toFixed(1)}) scale(${scale.toFixed(3)})`,
    });

    // Layer 1 (far): Distant quiet cityscape silhouettes
    const farColor = nightAmt > 0.5 ? '#2B4046' : '#DDD6C8';
    g.appendChild(svgEl('path', { d: 'M 40 460 L 40 210 L 180 210 L 180 155 L 330 155 L 330 245 L 440 245 L 440 460 Z', fill: farColor }));
    g.appendChild(svgEl('path', { d: 'M 1020 460 L 1020 190 L 1190 190 L 1190 138 L 1380 138 L 1380 235 L 1540 235 L 1540 460 Z', fill: farColor }));

    // Ground sidewalk perspective plane
    g.appendChild(
      svgEl('path', {
        d: 'M 20 460 L 1580 460 L 1580 516 L 20 516 Z',
        fill: nightAmt > 0.5 ? '#26383D' : '#E2DACB',
      })
    );
    g.appendChild(
      svgEl('path', {
        d: handLinePath(20, 460, 1580, 460, -2),
        fill: 'none',
        stroke: nightAmt > 0.5 ? '#466066' : PALETTE.inkSoft,
        'stroke-width': 2.2,
      })
    );

    // Layer 2 (mid): Corner 2-facade building
    const wallLeft = nightAmt > 0.5 ? '#24373B' : '#F4EFE4';
    const wallRight = nightAmt > 0.5 ? '#1C2C30' : '#E7E0D1';
    const lineCol = nightAmt > 0.5 ? '#7D999E' : PALETTE.ink;

    // Soft shadow under building
    g.appendChild(svgEl('polygon', { points: '355,462 1175,462 1205,478 335,478', fill: 'rgba(27,40,42,0.12)' }));
    // Left facade (front street)
    g.appendChild(svgEl('path', { d: 'M 360 112 L 850 86 L 850 460 L 360 460 Z', fill: wallLeft, stroke: lineCol, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    // Right facade (side alley corner)
    g.appendChild(svgEl('path', { d: 'M 850 86 L 1150 132 L 1150 460 L 850 460 Z', fill: wallRight, stroke: lineCol, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    drawHatch(g, 855, 138, 288, 316, 18, lineCol, nightAmt > 0.5 ? 0.14 : 0.12);

    // Upper floor warm windows
    const winFill = nightAmt > 0.5 ? '#E6B868' : '#E8E2D4';
    for (let i = 0; i < 3; i++) {
      drawHandBox(g, 412 + i * 138, 148 - i * 4, 86, 86, {
        fill: winFill,
        stroke: lineCol,
        strokeWidth: 2,
        shadow: false,
        seed: i + 11,
      });
    }

    // Striped hand-drawn awning across the corner shopfront
    const awningY = 266;
    for (let i = 0; i < 8; i++) {
      const ax = 348 + i * 64;
      g.appendChild(
        svgEl('path', {
          d: `M ${ax} ${awningY} L ${ax + 64} ${awningY - 2} L ${ax + 58} ${awningY + 56} Q ${ax + 29} ${awningY + 70} ${ax - 6} ${awningY + 56} Z`,
          fill: i % 2 === 0 ? PALETTE.pine : PALETTE.cream,
          stroke: lineCol,
          'stroke-width': 1.8,
          'stroke-linejoin': 'round',
        })
      );
    }

    // Warm shop display window & door below awning
    const glowFill = lampOn > 0.1 ? PALETTE.ochreLight : '#F3E7CE';
    drawHandBox(g, 404, 342, 232, 118, { fill: glowFill, stroke: lineCol, strokeWidth: 2.2, shadow: false, seed: 22 });
    drawHandBox(g, 672, 340, 126, 120, { fill: nightAmt > 0.5 ? '#2E4A47' : PALETTE.pineWash, stroke: lineCol, strokeWidth: 2.2, shadow: false, seed: 23 });
    // Warm light spill onto sidewalk when lamp is lit
    if (lampOn > 0.05) {
      g.appendChild(
        svgEl('polygon', {
          points: '404,460 636,460 692,514 342,514',
          fill: PALETTE.ochreLight,
          opacity: (0.28 * lampOn).toFixed(3),
        })
      );
    }

    // Side alley glowing streetlamp on right
    const lampX = 1280;
    g.appendChild(
      svgEl('path', {
        d: `M ${lampX} 460 L ${lampX} 188 Q ${lampX} 152 ${lampX - 48} 152`,
        fill: 'none',
        stroke: lineCol,
        'stroke-width': 5,
        'stroke-linecap': 'round',
      })
    );
    if (lampOn > 0.05) {
      g.appendChild(
        svgEl('circle', {
          cx: lampX - 52,
          cy: 168,
          r: 72 * (0.6 + 0.4 * lampOn),
          fill: PALETTE.ochreLight,
          opacity: (0.26 * lampOn).toFixed(3),
        })
      );
    }
    g.appendChild(
      svgEl('circle', {
        cx: lampX - 52,
        cy: 168,
        r: 16,
        fill: lampOn > 0.2 ? '#FCE4A8' : PALETTE.cream,
        stroke: lineCol,
        'stroke-width': 2.2,
      })
    );

    // Layer 3 (near): Corner hanging signboard bracket + swaying wooden plaque
    const pivotX = 958;
    const pivotY = 236;
    // Wrought-iron bracket jutting out from the corner edge
    g.appendChild(
      svgEl('path', {
        d: `M 850 236 L 1068 236 M 850 286 L 916 236`,
        fill: 'none',
        stroke: lineCol,
        'stroke-width': 4.5,
        'stroke-linecap': 'round',
      })
    );

    const plaqueG = svgEl('g', {
      transform: `translate(${pivotX}, ${pivotY}) rotate(${swingDeg.toFixed(2)})`,
    });
    // Hanging chains
    plaqueG.appendChild(svgEl('line', { x1: -62, y1: 0, x2: -62, y2: 32, stroke: lineCol, 'stroke-width': 2.4 }));
    plaqueG.appendChild(svgEl('line', { x1: 62, y1: 0, x2: 62, y2: 32, stroke: lineCol, 'stroke-width': 2.4 }));

    if (lampOn > 0.15) {
      plaqueG.appendChild(
        svgEl('rect', {
          x: -112,
          y: 22,
          width: 224,
          height: 118,
          rx: 20,
          fill: PALETTE.ochreLight,
          opacity: (0.34 * lampOn).toFixed(3),
        })
      );
    }

    drawHandBox(plaqueG, -94, 32, 188, 96, {
      fill: lampOn > 0.3 ? '#FFF4D4' : PALETTE.cream,
      stroke: lampOn > 0.3 ? PALETTE.ochre : PALETTE.ink,
      strokeWidth: 3,
      shadowColor: 'rgba(27,40,42,0.16)',
      seed: 31,
    });
    if (signText) {
      plaqueG.appendChild(
        svgEl(
          'text',
          {
            x: 0,
            y: 94,
            'text-anchor': 'middle',
            fill: PALETTE.ink,
            'font-family': FONT_FAMILY,
            'font-size': 42,
            'font-weight': 700,
          },
          signText
        )
      );
    } else {
      // Blank awaiting name: dashed inner guide box
      plaqueG.appendChild(
        svgEl('rect', {
          x: -66,
          y: 52,
          width: 132,
          height: 54,
          rx: 8,
          fill: 'none',
          stroke: PALETTE.ochre,
          'stroke-width': 2,
          'stroke-dasharray': '7 5',
        })
      );
    }
    g.appendChild(plaqueG);

    // Subtle wutong / street-tree foliage silhouette framing far-left edge
    g.appendChild(
      svgEl('path', {
        d: 'M 40 245 Q 112 188 188 228 Q 246 196 276 254 Q 214 294 148 286 Q 88 308 40 278 Z',
        fill: nightAmt > 0.5 ? '#203F3A' : '#B9CFC7',
        opacity: 0.72,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 142 460 L 146 270',
        fill: 'none',
        stroke: nightAmt > 0.5 ? '#35504B' : '#7D968E',
        'stroke-width': 7,
        'stroke-linecap': 'round',
      })
    );

    parent.appendChild(g);
  }

  // ---------------------------------------------------------------------------
  // 28 Distinct Semantic Motifs (all strictly constrained to y <= 838)
  // ---------------------------------------------------------------------------
  function renderMotif(stage, motif, u, lineText, clipPrefix) {
    const intro = easeOutCubic(clamp(u / 0.30, 0, 1));
    const peak = easeInOutCubic(clamp((u - 0.14) / 0.56, 0, 1));
    const settle = easeOutCubic(clamp((u - 0.55) / 0.34, 0, 1));

    if (motif === 'fast_pen_gain') {
      // Diagonal close-up: crisp writing sheet + fountain pen gliding smoothly with pine speed trail
      drawHandBox(stage, 148, 224, 864, 520, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.6, seed: 3 });
      drawHatch(stage, 166, 240, 26, 488, 16, PALETTE.pine, 0.18);
      for (let i = 0; i < 5; i++) {
        const ly = 308 + i * 74;
        const fullW = i === 2 ? 640 : i === 4 ? 460 : 690;
        const w = i < 3 ? fullW : fullW * clamp(peak * 1.4 - (i - 3) * 0.35, 0, 1);
        stage.appendChild(
          svgEl('rect', {
            x: 238,
            y: ly,
            width: Math.max(0, w).toFixed(1),
            height: 14,
            rx: 7,
            fill: i >= 3 ? PALETTE.pine : PALETTE.hairline,
          })
        );
      }
      // Pen gliding along line 4
      const penX = lerp(310, 796, peak);
      const penY = 532 - Math.sin(peak * Math.PI) * 14;
      const penG = svgEl('g', { transform: `translate(${penX.toFixed(1)}, ${penY.toFixed(1)}) rotate(-32)` });
      penG.appendChild(svgEl('path', { d: 'M 0 0 L 28 -14 L 220 -18 L 226 14 L 28 12 Z', fill: PALETTE.pineDark, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      penG.appendChild(svgEl('polygon', { points: '0,0 32,-12 32,12', fill: PALETTE.ochreLight, stroke: PALETTE.ink, 'stroke-width': 2 }));
      stage.appendChild(penG);

      // Right lower concise time-saved pill
      drawHandBox(stage, 1136, 486, 610, 206, { fill: PALETTE.pinePale, stroke: PALETTE.pine, strokeWidth: 2.5, seed: 6 });
      stage.appendChild(svgEl('rect', { x: 1184, y: 544, width: 510, height: 22, rx: 11, fill: PALETTE.hairline }));
      stage.appendChild(svgEl('rect', { x: 1184, y: 544, width: lerp(510, 310, peak).toFixed(1), height: 22, rx: 11, fill: PALETTE.pine }));
      stage.appendChild(
        svgEl('text', { x: 1184, y: 636, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '单次写作更快')
      );
    } else if (motif === 'writing_study_desk') {
      // Overhead editorial shot: two side-by-side desks (Control vs Tool-assisted)
      const desks = [
        { x: 186, title: '常规写作组', accent: PALETTE.inkSoft, wash: PALETTE.paperDeep, progress: 0.56 },
        { x: 1034, title: '聊天工具组', accent: PALETTE.pine, wash: PALETTE.pineWash, progress: 0.94 },
      ];
      for (let i = 0; i < 2; i++) {
        const d = desks[i];
        const dy = lerp(24, 0, clamp(intro * 1.2 - i * 0.15, 0, 1));
        const g = svgEl('g', { transform: `translate(0, ${dy.toFixed(1)})` });
        drawHandBox(g, d.x, 236, 700, 560, { fill: PALETTE.cream, stroke: d.accent, strokeWidth: 2.8, seed: 10 + i });
        // Header pill
        g.appendChild(svgEl('rect', { x: d.x + 36, y: 266, width: 224, height: 48, rx: 24, fill: d.wash, stroke: d.accent, 'stroke-width': 2 }));
        g.appendChild(
          svgEl('text', { x: d.x + 148, y: 298, 'text-anchor': 'middle', fill: d.accent, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, d.title)
        );
        // Overhead notebook sheet
        drawHandBox(g, d.x + 74, 356, 552, 344, { fill: '#FFFFFF', stroke: PALETTE.hairline, strokeWidth: 2, shadow: false, seed: 14 + i });
        const lineCount = i === 0 ? 4 : 6;
        for (let r = 0; r < lineCount; r++) {
          const fillRatio = clamp(peak * 1.3 - r * 0.12, 0, 1);
          g.appendChild(
            svgEl('rect', {
              x: d.x + 112,
              y: 400 + r * 44,
              width: (440 * (0.65 + (r % 2) * 0.28) * fillRatio).toFixed(1),
              height: 12,
              rx: 6,
              fill: i === 1 ? PALETTE.pine : PALETTE.inkMuted,
              opacity: i === 1 ? 0.85 : 0.65,
            })
          );
        }
        // Small coffee cup silhouette on desk corner
        g.appendChild(svgEl('circle', { cx: d.x + 622, cy: 292, r: 24, fill: PALETTE.ochreWash, stroke: PALETTE.ochre, 'stroke-width': 2 }));
        stage.appendChild(g);
      }
      // Subtle center VS divider
      stage.appendChild(svgEl('line', { x1: 960, y1: 274, x2: 960, y2: 758, stroke: PALETTE.hairline, 'stroke-width': 2, 'stroke-dasharray': '8 8' }));
    } else if (motif === 'stopwatch_40') {
      // Angled close-up of hand-drawn vintage stopwatch + task-time bar (-40%, NEVER fatigue!)
      const cx = 560;
      const cy = 492;
      const r = 258;

      // Top crown + click plunger (presses down at peak)
      const pressDy = peak > 0.15 && peak < 0.45 ? 14 : 0;
      stage.appendChild(svgEl('rect', { x: cx - 22, y: cy - r - 66 + pressDy, width: 44, height: 34, rx: 8, fill: PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
      stage.appendChild(svgEl('rect', { x: cx - 34, y: cy - r - 76 + pressDy, width: 68, height: 18, rx: 9, fill: PALETTE.ink }));
      // Side lap button
      stage.appendChild(svgEl('rect', { x: cx + 162, y: cy - r + 18, width: 32, height: 22, rx: 6, fill: PALETTE.pine, stroke: PALETTE.ink, 'stroke-width': 2.2, transform: `rotate(38 ${cx + 178} ${cy - r + 29})` }));

      // Outer shadow + bezel
      stage.appendChild(svgEl('circle', { cx: cx + 10, cy: cy + 12, r: r + 16, fill: PALETTE.shadow }));
      stage.appendChild(svgEl('circle', { cx, cy, r: r + 16, fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 3.2 }));
      stage.appendChild(svgEl('circle', { cx, cy, r, fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2.4 }));

      // 40% saved sector (144 deg sweeping counter-clockwise from top 12 o'clock)
      const sweepDeg = 144 * peak;
      if (sweepDeg > 1) {
        const startRad = -Math.PI / 2;
        const endRad = startRad + (sweepDeg * Math.PI) / 180;
        const x1 = cx + Math.cos(startRad) * (r - 22);
        const y1 = cy + Math.sin(startRad) * (r - 22);
        const x2 = cx + Math.cos(endRad) * (r - 22);
        const y2 = cy + Math.sin(endRad) * (r - 22);
        stage.appendChild(
          svgEl('path', {
            d: `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r - 22} ${r - 22} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`,
            fill: PALETTE.pineWash,
            stroke: PALETTE.pine,
            'stroke-width': 2.2,
          })
        );
      }

      // Dial tick marks
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2 - Math.PI / 2;
        const major = i % 6 === 0;
        const r1 = r - (major ? 26 : 14);
        const r2 = r - 6;
        stage.appendChild(
          svgEl('line', {
            x1: (cx + Math.cos(ang) * r1).toFixed(1),
            y1: (cy + Math.sin(ang) * r1).toFixed(1),
            x2: (cx + Math.cos(ang) * r2).toFixed(1),
            y2: (cy + Math.sin(ang) * r2).toFixed(1),
            stroke: PALETTE.ink,
            'stroke-width': major ? 3.2 : 1.6,
          })
        );
      }

      // Sweeping stopwatch hand
      const handAng = -Math.PI / 2 + (sweepDeg * Math.PI) / 180;
      stage.appendChild(
        svgEl('line', {
          x1: cx,
          y1: cy,
          x2: (cx + Math.cos(handAng) * (r - 44)).toFixed(1),
          y2: (cy + Math.sin(handAng) * (r - 44)).toFixed(1),
          stroke: PALETTE.vermilion,
          'stroke-width': 5,
          'stroke-linecap': 'round',
        })
      );
      stage.appendChild(svgEl('circle', { cx, cy, r: 12, fill: PALETTE.ink }));

      // Crisp '-40%' badge sitting cleanly inside the pine 40% wedge (zero needle overlap)
      stage.appendChild(
        svgEl('text', { x: cx + 108, y: cy - 22, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 44, 'font-weight': 700, opacity: settle.toFixed(3) }, '-40%')
      );

      // Right-lower dual bar: Baseline vs Tool-assisted average time (clearly showing empty saved slot)
      drawHandBox(stage, 1136, 434, 676, 324, { fill: PALETTE.cream, stroke: PALETTE.inkSoft, strokeWidth: 2.2, seed: 41 });
      stage.appendChild(svgEl('text', { x: 1178, y: 492, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, '实验平均用时'));
      // Bar 1: Baseline 100%
      stage.appendChild(svgEl('rect', { x: 1178, y: 520, width: 580, height: 34, rx: 10, fill: PALETTE.paperDeep, stroke: PALETTE.inkMuted, 'stroke-width': 1.6 }));
      // Bar 2: Compressed to 60% + dashed 40% saved slot
      const w60 = lerp(580, 348, peak);
      stage.appendChild(svgEl('rect', { x: 1178, y: 594, width: w60.toFixed(1), height: 38, rx: 10, fill: PALETTE.pine }));
      stage.appendChild(
        svgEl('rect', {
          x: (1178 + w60 + 8).toFixed(1),
          y: 594,
          width: Math.max(0, 580 - w60 - 8).toFixed(1),
          height: 38,
          rx: 10,
          fill: PALETTE.pinePale,
          stroke: PALETTE.pine,
          'stroke-width': 2,
          'stroke-dasharray': '7 5',
          opacity: peak.toFixed(3),
        })
      );
      stage.appendChild(svgEl('text', { x: 1178, y: 696, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '平均用时少 40%（省出空槽）'));
    } else if (motif === 'stopwatch_generic') {
      // Non-numeric stopwatch framing (never prints a fixed 40% when copy doesn't assert it or negates/questions it)
      const cx = 560;
      const cy = 492;
      const r = 248;
      stage.appendChild(svgEl('rect', { x: cx - 22, y: cy - r - 60, width: 44, height: 30, rx: 8, fill: PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
      stage.appendChild(svgEl('rect', { x: cx - 34, y: cy - r - 70, width: 68, height: 16, rx: 8, fill: PALETTE.ink }));
      stage.appendChild(svgEl('circle', { cx: cx + 10, cy: cy + 12, r: r + 14, fill: PALETTE.shadow }));
      stage.appendChild(svgEl('circle', { cx, cy, r: r + 14, fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 3 }));
      stage.appendChild(svgEl('circle', { cx, cy, r, fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
        stage.appendChild(
          svgEl('line', {
            x1: (cx + Math.cos(ang) * (r - 22)).toFixed(1),
            y1: (cy + Math.sin(ang) * (r - 22)).toFixed(1),
            x2: (cx + Math.cos(ang) * (r - 6)).toFixed(1),
            y2: (cy + Math.sin(ang) * (r - 6)).toFixed(1),
            stroke: PALETTE.ink,
            'stroke-width': i % 3 === 0 ? 3 : 1.6,
          })
        );
      }
      const handAng = -Math.PI / 2 + lerp(0.4, 2.2, peak);
      stage.appendChild(
        svgEl('line', {
          x1: cx,
          y1: cy,
          x2: (cx + Math.cos(handAng) * (r - 48)).toFixed(1),
          y2: (cy + Math.sin(handAng) * (r - 48)).toFixed(1),
          stroke: PALETTE.ochre,
          'stroke-width': 5,
          'stroke-linecap': 'round',
        })
      );
      stage.appendChild(svgEl('circle', { cx, cy, r: 11, fill: PALETTE.ink }));

      drawHandBox(stage, 1136, 466, 650, 260, { fill: PALETTE.cream, stroke: PALETTE.inkSoft, strokeWidth: 2.2, seed: 47 });
      stage.appendChild(svgEl('text', { x: 1178, y: 526, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, '计时观察（示意）'));
      stage.appendChild(svgEl('rect', { x: 1178, y: 562, width: 556, height: 28, rx: 10, fill: PALETTE.paperDeep }));
      stage.appendChild(svgEl('rect', { x: 1178, y: 616, width: lerp(520, 390, peak).toFixed(1), height: 28, rx: 10, fill: PALETTE.ochreWash, stroke: PALETTE.ochre, 'stroke-width': 2 }));
    } else if (motif === 'stopwatch_stop_cut') {
      // Close-up cut: stopwatch halts on the left behind a sharp vermilion vertical cut-line; right remains blank
      const cutX = 874;
      // Left bounded lab box
      drawHandBox(stage, 160, 294, cutX - 204, 480, { fill: PALETTE.pinePale, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 51 });
      // Compact stopped stopwatch inside left box
      const cx = 492;
      const cy = 530;
      stage.appendChild(svgEl('circle', { cx, cy, r: 152, fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 3 }));
      stage.appendChild(svgEl('rect', { x: cx - 26, y: cy - 188 + 14 * peak, width: 52, height: 22, rx: 8, fill: PALETTE.vermilion, stroke: PALETTE.ink, 'stroke-width': 2 }));
      stage.appendChild(svgEl('line', { x1: cx, y1: cy, x2: cx + 92, y2: cy - 42, stroke: PALETTE.vermilion, 'stroke-width': 5, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('circle', { cx, cy, r: 10, fill: PALETTE.ink }));
      stage.appendChild(svgEl('text', { x: cx, y: 734, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '实验止于秒表按下'));

      // Sharp vermilion vertical cut-line slicing down over peak
      const cutH = 540 * peak;
      stage.appendChild(
        svgEl('line', {
          x1: cutX,
          y1: 262,
          x2: cutX,
          y2: (262 + cutH).toFixed(1),
          stroke: PALETTE.vermilion,
          'stroke-width': 6,
          'stroke-linecap': 'round',
        })
      );

      // Right unmeasured void with dashed horizon line
      drawHandBox(stage, cutX + 46, 294, 836, 480, { fill: PALETTE.paper, stroke: PALETTE.inkMuted, strokeWidth: 2, dash: '10 8', shadow: false, seed: 55 });
      stage.appendChild(
        svgEl('line', {
          x1: cutX + 98,
          y1: 530,
          x2: 1712,
          y2: 530,
          stroke: PALETTE.hairline,
          'stroke-width': 3,
          'stroke-dasharray': '8 10',
        })
      );
      stage.appendChild(
        svgEl('text', { x: cutX + 464, y: 506, 'text-anchor': 'middle', fill: PALETTE.inkMuted, 'font-family': FONT_FAMILY, 'font-size': 32, 'font-weight': 700, opacity: settle.toFixed(3) }, '实验之外：一片空白')
      );
    } else if (motif === 'workday_horizon') {
      // Full-width morning-to-late-night arc dwarfing the tiny lab slice on the left
      const yBase = 690;
      // Warm dusk sky band inside upper-middle canvas
      stage.appendChild(svgEl('path', { d: 'M 140 690 Q 960 220 1780 690 Z', fill: PALETTE.ochreWash, opacity: 0.45 }));
      // Sweeping day arc
      stage.appendChild(
        svgEl('path', {
          d: `M 140 ${yBase} Q 960 218 1780 ${yBase}`,
          fill: 'none',
          stroke: PALETTE.inkSoft,
          'stroke-width': 3,
          'stroke-dasharray': '10 8',
        })
      );
      // Moving sun -> dusk lamp orb along the arc
      const tOrb = lerp(0.15, 0.86, peak);
      const orbX = (1 - tOrb) * (1 - tOrb) * 140 + 2 * (1 - tOrb) * tOrb * 960 + tOrb * tOrb * 1780;
      const orbY = (1 - tOrb) * (1 - tOrb) * yBase + 2 * (1 - tOrb) * tOrb * 218 + tOrb * tOrb * yBase;
      stage.appendChild(svgEl('circle', { cx: orbX.toFixed(1), cy: orbY.toFixed(1), r: 34, fill: tOrb > 0.65 ? PALETTE.vermilion : PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.5 }));

      // Base timeline bar
      stage.appendChild(svgEl('line', { x1: 140, y1: yBase, x2: 1780, y2: yBase, stroke: PALETTE.ink, 'stroke-width': 4 }));

      // Tiny highlighted single-task slice on far left vs sprawling rest of workday
      stage.appendChild(svgEl('rect', { x: 180, y: yBase - 32, width: 148, height: 32, rx: 6, fill: PALETTE.pine }));
      stage.appendChild(svgEl('text', { x: 254, y: yBase + 46, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '一次实验'));

      // Remaining workday slots stretching rightward
      for (let i = 0; i < 6; i++) {
        const bx = 376 + i * 224;
        const vis = clamp(peak * 1.4 - i * 0.14, 0, 1);
        stage.appendChild(
          svgEl('rect', {
            x: bx,
            y: yBase - 32 * vis,
            width: 184,
            height: Math.max(2, 32 * vis).toFixed(1),
            rx: 6,
            fill: i >= 4 ? PALETTE.vermilionWash : PALETTE.cream,
            stroke: i >= 4 ? PALETTE.vermilion : PALETTE.inkSoft,
            'stroke-width': 2,
          })
        );
      }
      stage.appendChild(svgEl('text', { x: 1120, y: yBase + 46, 'text-anchor': 'middle', fill: PALETTE.vermilion, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '其余一整天的工作日 →'));
    } else if (motif === 'unmeasured_fatigue_gap') {
      // Clear 2-column overhead contrast: Measured (small left) vs Unmeasured (wide dashed vermilion right)
      drawHandBox(stage, 146, 266, 480, 514, { fill: PALETTE.pinePale, stroke: PALETTE.pine, strokeWidth: 2.8, seed: 61 });
      stage.appendChild(svgEl('text', { x: 386, y: 332, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '秒表量了'));
      stage.appendChild(svgEl('circle', { cx: 386, cy: 500, r: 94, fill: PALETTE.cream, stroke: PALETTE.pine, 'stroke-width': 3 }));
      stage.appendChild(svgEl('line', { x1: 386, y1: 500, x2: 444, y2: 454, stroke: PALETTE.pine, 'stroke-width': 5, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('text', { x: 386, y: 696, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 600 }, '单次写作耗时'));

      // Wide unmeasured right box
      drawHandBox(stage, 692, 266, 1084, 514, { fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, strokeWidth: 3, dash: '10 7', seed: 64 });
      stage.appendChild(svgEl('text', { x: 1234, y: 332, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '秒表没量'));

      // Two crisp sub-cards inside unmeasured zone: Extra jobs accepted + End-of-day exhaustion
      const cards = [
        { x: 754, title: '今天多接几件活', sub: '任务数持续叠加', sym: 'blocks' },
        { x: 1258, title: '下班时有多累', sub: '余累未进秒表', sym: 'drain' },
      ];
      for (let i = 0; i < 2; i++) {
        const c = cards[i];
        const a = clamp(peak * 1.4 - i * 0.24, 0, 1);
        const cg = svgEl('g', { opacity: a.toFixed(3), transform: `translate(0, ${lerp(18, 0, a).toFixed(1)})` });
        drawHandBox(cg, c.x, 386, 456, 336, { fill: PALETTE.cream, stroke: PALETTE.vermilion, strokeWidth: 2.2, seed: 66 + i });
        if (c.sym === 'blocks') {
          for (let k = 0; k < 4; k++) {
            cg.appendChild(svgEl('rect', { x: c.x + 68 + k * 82, y: 468 - k * 14, width: 64, height: 78 + k * 14, rx: 8, fill: k === 3 ? PALETTE.vermilion : PALETTE.ochreWash, stroke: PALETTE.ink, 'stroke-width': 2 }));
          }
        } else {
          // Low-energy outline meter (clearly distinct from task-time bar)
          cg.appendChild(svgEl('rect', { x: c.x + 92, y: 468, width: 256, height: 84, rx: 14, fill: PALETTE.paper, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
          cg.appendChild(svgEl('rect', { x: c.x + 348, y: 492, width: 18, height: 36, rx: 5, fill: PALETTE.ink }));
          cg.appendChild(svgEl('rect', { x: c.x + 104, y: 480, width: lerp(180, 44, peak).toFixed(1), height: 60, rx: 8, fill: PALETTE.vermilion }));
        }
        cg.appendChild(svgEl('text', { x: c.x + 228, y: 632, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, c.title));
        cg.appendChild(svgEl('text', { x: c.x + 228, y: 678, 'text-anchor': 'middle', fill: PALETTE.vermilion, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 600 }, c.sub));
        stage.appendChild(cg);
      }
    } else if (motif === 'horizon_stretch') {
      // Wide unrolling long-horizon timeline (explicitly NOT a stopwatch!)
      const tag =
        extractDurationTag(lineText) ||
        (lineText.indexOf('多开') !== -1 ? '往后延展' : '拉长观察');
      const yLine = 540;
      const startX = 160;
      const maxSpan = 1600;
      const curSpan = lerp(240, maxSpan, peak);

      // Soft horizon backdrop ribbon
      drawHandBox(stage, 124, 272, 1672, 514, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 71 });
      drawHatch(stage, 140, 686, 1640, 84, 20, PALETTE.pine, 0.1);

      // Main stretching timeline rail
      stage.appendChild(svgEl('line', { x1: startX, y1: yLine, x2: (startX + curSpan).toFixed(1), y2: yLine, stroke: PALETTE.pine, 'stroke-width': 6, 'stroke-linecap': 'round' }));

      // Short initial slice vs long-horizon undulating curve
      stage.appendChild(svgEl('rect', { x: startX, y: yLine - 34, width: 120, height: 34, rx: 6, fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 2 }));
      stage.appendChild(svgEl('text', { x: startX + 60, y: yLine + 50, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 600 }, '单次切面'));

      // Month/period ticks appearing as the horizon unrolls
      const ticks = 8;
      for (let i = 1; i <= ticks; i++) {
        const tx = startX + (maxSpan * i) / ticks;
        if (tx > startX + curSpan) break;
        const isLast = i === ticks;
        stage.appendChild(svgEl('line', { x1: tx.toFixed(1), y1: yLine - 18, x2: tx.toFixed(1), y2: yLine + 18, stroke: isLast ? PALETTE.vermilion : PALETTE.pine, 'stroke-width': isLast ? 4 : 2.2 }));
        // Rising workload ripples along the stretched horizon
        const h = 26 + i * 16;
        stage.appendChild(
          svgEl('rect', {
            x: (tx - 54).toFixed(1),
            y: (yLine - h - 18).toFixed(1),
            width: 38,
            height: h,
            rx: 6,
            fill: i >= 6 ? PALETTE.vermilionWash : PALETTE.ochreWash,
            stroke: i >= 6 ? PALETTE.vermilion : PALETTE.ochre,
            'stroke-width': 1.8,
          })
        );
      }

      // Dynamic observation-window badge gliding along the leading edge
      const badgeX = clamp(startX + curSpan - 110, startX + 180, 1520);
      drawHandBox(stage, badgeX, 326, 232, 68, { fill: PALETTE.vermilion, stroke: PALETTE.ink, strokeWidth: 2.2, shadow: false, seed: 76 });
      stage.appendChild(
        svgEl('text', { x: badgeX + 116, y: 370, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, tag)
      );
    } else if (motif === 'corner_shop') {
      // Mid-wide establishing street-corner shopfront (key scenic highlight)
      const swing = Math.sin(peak * Math.PI * 2) * 4.5 * (1 - settle * 0.6);
      drawCornerShopfront(stage, 160, 266, 1.0, {
        nightAmt: 0,
        lampOn: 0.25 + 0.55 * peak,
        swingDeg: swing,
        signText: lineText.indexOf('回到') !== -1 ? extractShopName(lineText) : '',
      });
    } else if (motif === 'corner_sign_one') {
      // Close-up of the single crafted wooden signboard '拐角'
      const shopName = extractShopName(lineText);
      const swing = Math.sin((1 - peak) * Math.PI) * 3.5;
      // Overhead iron bracket + awning edge
      stage.appendChild(svgEl('rect', { x: 112, y: 180, width: 880, height: 34, rx: 6, fill: PALETTE.pineDark }));
      stage.appendChild(svgEl('line', { x1: 356, y1: 214, x2: 356, y2: 312, stroke: PALETTE.ink, 'stroke-width': 5 }));
      stage.appendChild(svgEl('line', { x1: 756, y1: 214, x2: 756, y2: 312, stroke: PALETTE.ink, 'stroke-width': 5 }));

      const g = svgEl('g', { transform: `translate(556, 214) rotate(${swing.toFixed(2)}) translate(-556, -214)` });
      drawHandBox(g, 240, 312, 632, 344, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 4, seed: 81 });
      drawHandBox(g, 268, 340, 576, 288, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2, shadow: false, seed: 82 });
      g.appendChild(
        svgEl('text', { x: 556, y: 518, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 124, 'font-weight': 700 }, shopName)
      );
      // Satisfied pine seal dot
      if (settle > 0.05) {
        g.appendChild(svgEl('circle', { cx: 794, cy: 582, r: 28, fill: PALETTE.pine, opacity: settle.toFixed(3) }));
        g.appendChild(svgEl('path', { d: 'M 782 582 L 791 592 L 808 572', fill: 'none', stroke: '#FFFFFF', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: settle.toFixed(3) }));
      }
      stage.appendChild(g);
    } else if (motif === 'extra_sketch_spark') {
      // Overhead desk close-up: original '拐角' card calmly on left, second '顺手' ochre card sliding out
      drawHandBox(stage, 218, 294, 588, 466, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 3, seed: 91 });
      stage.appendChild(svgEl('text', { x: 512, y: 544, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 92, 'font-weight': 700 }, '拐角'));

      // Sliding second card
      const slideX = lerp(420, 954, easeOutBack(peak));
      const rot = lerp(0, 3.2, peak);
      const g2 = svgEl('g', { transform: `translate(${slideX.toFixed(1)}, 316) rotate(${rot.toFixed(2)})` });
      drawHandBox(g2, 0, 0, 588, 444, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 3, seed: 94 });
      g2.appendChild(svgEl('rect', { x: 46, y: 42, width: 152, height: 38, rx: 19, fill: PALETTE.ochre }));
      g2.appendChild(svgEl('text', { x: 122, y: 69, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '顺手再一版'));
      drawHandBox(g2, 84, 146, 420, 184, { fill: PALETTE.cream, stroke: PALETTE.ochre, strokeWidth: 2, dash: '8 6', shadow: false, seed: 95 });
      g2.appendChild(svgEl('text', { x: 294, y: 262, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 62, 'font-weight': 700 }, '转角 · 隅'));
      stage.appendChild(g2);
    } else if (motif === 'style_cascade') {
      // Horizontal gallery rail of 4 distinct handcrafted shop-sign forms multiplying across frame
      stage.appendChild(svgEl('line', { x1: 126, y1: 274, x2: 1794, y2: 274, stroke: PALETTE.ink, 'stroke-width': 5 }));
      const styles = [
        { x: 164, label: '木牌', shape: 'rect', fill: PALETTE.cream, stroke: PALETTE.pine },
        { x: 564, label: '圆灯', shape: 'circle', fill: PALETTE.ochreWash, stroke: PALETTE.ochre },
        { x: 964, label: '竖旗', shape: 'tall', fill: PALETTE.pinePale, stroke: PALETTE.pineDark },
        { x: 1364, label: '拱牌', shape: 'arch', fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion },
      ];
      for (let i = 0; i < styles.length; i++) {
        const s = styles[i];
        const a = easeOutCubic(clamp(peak * 1.45 - i * 0.2, 0, 1));
        const g = svgEl('g', { opacity: a.toFixed(3), transform: `translate(0, ${lerp(36, 0, a).toFixed(1)})` });
        g.appendChild(svgEl('line', { x1: s.x + 172, y1: 274, x2: s.x + 172, y2: 332, stroke: PALETTE.ink, 'stroke-width': 3 }));
        if (s.shape === 'rect') {
          drawHandBox(g, s.x + 18, 332, 308, 224, { fill: s.fill, stroke: s.stroke, strokeWidth: 3, seed: 101 });
        } else if (s.shape === 'circle') {
          g.appendChild(svgEl('circle', { cx: s.x + 172, cy: 468, r: 136, fill: s.fill, stroke: s.stroke, 'stroke-width': 3.2 }));
          g.appendChild(svgEl('circle', { cx: s.x + 172, cy: 468, r: 112, fill: 'none', stroke: s.stroke, 'stroke-width': 1.6, 'stroke-dasharray': '6 5' }));
        } else if (s.shape === 'tall') {
          drawHandBox(g, s.x + 74, 332, 196, 382, { fill: s.fill, stroke: s.stroke, strokeWidth: 3, seed: 103 });
        } else {
          g.appendChild(
            svgEl('path', {
              d: `M ${s.x + 28} 608 L ${s.x + 28} 430 A 144 106 0 0 1 ${s.x + 316} 430 L ${s.x + 316} 608 Z`,
              fill: s.fill,
              stroke: s.stroke,
              'stroke-width': 3.2,
            })
          );
        }
        g.appendChild(
          svgEl('text', { x: s.x + 172, y: 478, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 42, 'font-weight': 700 }, s.label)
        );
        stage.appendChild(g);
      }
    } else if (motif === 'shop_try_signs') {
      // Distinct close-medium shopfront framing: the corner store itself tries hanging different signboards on its awning hook
      // Left-anchored corner shop facade + striped awning + wrought-iron hook
      drawHandBox(stage, 128, 182, 540, 616, { fill: '#F4EFE4', stroke: PALETTE.ink, strokeWidth: 2.8, seed: 105 });
      drawHatch(stage, 146, 200, 50, 580, 18, PALETTE.inkSoft, 0.12);
      // Striped shop awning jutting right
      for (let i = 0; i < 6; i++) {
        const ax = 112 + i * 94;
        stage.appendChild(
          svgEl('path', {
            d: `M ${ax} 312 L ${ax + 94} 312 L ${ax + 86} 388 Q ${ax + 44} 408 ${ax - 8} 388 Z`,
            fill: i % 2 === 0 ? PALETTE.pine : PALETTE.cream,
            stroke: PALETTE.ink,
            'stroke-width': 2,
          })
        );
      }
      // Warm display window below awning
      drawHandBox(stage, 212, 464, 380, 334, { fill: PALETTE.ochreWash, stroke: PALETTE.ink, strokeWidth: 2.4, shadow: false, seed: 106 });

      // Wrought-iron corner bracket sticking out to the right into open street air
      stage.appendChild(svgEl('path', { d: 'M 668 292 L 1030 292 M 668 378 L 764 292', fill: 'none', stroke: PALETTE.ink, 'stroke-width': 6, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('circle', { cx: 886, cy: 292, r: 9, fill: PALETTE.ochre }));

      // Active tried-on hanging signboard swapping smoothly across peak (0..0.48: 木牌 -> 0.48..1.0: 圆灯牌)
      const secondSign = peak >= 0.48;
      const localT = secondSign ? easeOutBack((peak - 0.48) / 0.52) : easeOutCubic(peak / 0.48);
      const swing = Math.sin((1 - clamp(localT, 0, 1)) * Math.PI) * 5;
      const hangG = svgEl('g', {
        transform: `translate(886, 292) rotate(${swing.toFixed(2)}) translate(-886, -292)`,
      });
      hangG.appendChild(svgEl('line', { x1: 822, y1: 292, x2: 822, y2: 356, stroke: PALETTE.ink, 'stroke-width': 3 }));
      hangG.appendChild(svgEl('line', { x1: 950, y1: 292, x2: 950, y2: 356, stroke: PALETTE.ink, 'stroke-width': 3 }));
      if (!secondSign) {
        drawHandBox(hangG, 756, 356, 260, 162, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 3.4, seed: 107 });
        hangG.appendChild(svgEl('text', { x: 886, y: 454, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 56, 'font-weight': 700 }, '拐角'));
      } else {
        hangG.appendChild(svgEl('circle', { cx: 886, cy: 454, r: 108, fill: PALETTE.ochreWash, stroke: PALETTE.ochre, 'stroke-width': 4 }));
        hangG.appendChild(svgEl('circle', { cx: 886, cy: 454, r: 88, fill: 'none', stroke: PALETTE.ochre, 'stroke-width': 1.8, 'stroke-dasharray': '6 5' }));
        hangG.appendChild(svgEl('text', { x: 886, y: 474, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 56, 'font-weight': 700 }, '拐角'));
      }
      stage.appendChild(hangG);

      // Right-lower sidewalk bench resting 2 extra alternate signboards waiting to be hung
      stage.appendChild(svgEl('line', { x1: 1126, y1: 786, x2: 1790, y2: 786, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      const benchSigns = [
        { x: 1170, y: 586, w: 230, h: 196, label: '竖旗款', fill: PALETTE.pinePale, stroke: PALETTE.pine, rot: -5 },
        { x: 1456, y: 604, w: 250, h: 178, label: '木牌款', fill: PALETTE.cream, stroke: PALETTE.ochre, rot: 4 },
      ];
      for (let i = 0; i < benchSigns.length; i++) {
        const bs = benchSigns[i];
        const bg = svgEl('g', { transform: `translate(${bs.x + bs.w / 2}, ${bs.y + bs.h / 2}) rotate(${bs.rot}) translate(${-bs.w / 2}, ${-bs.h / 2})` });
        drawHandBox(bg, 0, 0, bs.w, bs.h, { fill: bs.fill, stroke: bs.stroke, strokeWidth: 2.6, seed: 108 + i });
        bg.appendChild(svgEl('text', { x: bs.w / 2, y: bs.h / 2 + 12, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 32, 'font-weight': 700 }, bs.label));
        stage.appendChild(bg);
      }
      // Curved swap arrow between bench and corner hook
      stage.appendChild(
        svgEl('path', {
          d: 'M 1180 564 Q 1086 490 1018 468',
          fill: 'none',
          stroke: PALETTE.ochre,
          'stroke-width': 3,
          'stroke-dasharray': '7 6',
          opacity: clamp(peak * 1.4, 0.25, 0.9).toFixed(3),
        })
      );
    } else if (motif === 'judge_signs') {
      // Key mid-section scene: 3 suspended shop signs under eaves + judge's vermilion pencil circling the winner
      // Overhead shop eave beam
      stage.appendChild(svgEl('rect', { x: 140, y: 242, width: 1640, height: 24, rx: 6, fill: PALETTE.pineDark }));
      const signs = [
        { cx: 430, title: '木檐', sub: '质朴', dim: true },
        { cx: 960, title: '拐角', sub: '一眼记住', dim: false },
        { cx: 1490, title: '半盏', sub: '文艺', dim: true },
      ];
      for (let i = 0; i < signs.length; i++) {
        const s = signs[i];
        const fade = s.dim ? lerp(1.0, 0.36, peak) : 1.0;
        const lift = s.dim ? lerp(0, -14, peak) : lerp(0, 10, peak);
        const g = svgEl('g', { opacity: fade.toFixed(3), transform: `translate(0, ${lift.toFixed(1)})` });
        g.appendChild(svgEl('line', { x1: s.cx - 110, y1: 266, x2: s.cx - 110, y2: 344, stroke: PALETTE.ink, 'stroke-width': 3 }));
        g.appendChild(svgEl('line', { x1: s.cx + 110, y1: 266, x2: s.cx + 110, y2: 344, stroke: PALETTE.ink, 'stroke-width': 3 }));
        drawHandBox(g, s.cx - 196, 344, 392, 266, {
          fill: s.dim ? PALETTE.cream : PALETTE.ochreWash,
          stroke: s.dim ? PALETTE.inkSoft : PALETTE.ink,
          strokeWidth: s.dim ? 2.4 : 3.4,
          seed: 111 + i,
        });
        g.appendChild(svgEl('text', { x: s.cx, y: 484, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 72, 'font-weight': 700 }, s.title));
        g.appendChild(svgEl('text', { x: s.cx, y: 562, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 600 }, s.sub));
        stage.appendChild(g);
      }

      // Motion peak: Judge's hand-drawn vermilion loop encircling the winning middle signboard
      drawHandCircleLoop(stage, 960, 486, 238, 168, PALETTE.vermilion, peak, 6);
      // Pencil tip tracing the loop edge
      const ang = -Math.PI + peak * Math.PI * 2;
      const px = 960 + Math.cos(ang) * 238;
      const py = 486 + Math.sin(ang) * 168;
      const pencil = svgEl('g', { transform: `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(-38)` });
      pencil.appendChild(svgEl('polygon', { points: '0,0 26,-11 26,11', fill: PALETTE.ochreLight, stroke: PALETTE.ink, 'stroke-width': 2 }));
      pencil.appendChild(svgEl('rect', { x: 26, y: -11, width: 132, height: 22, rx: 4, fill: PALETTE.vermilion, stroke: PALETTE.ink, 'stroke-width': 2 }));
      stage.appendChild(pencil);
    } else if (motif === 'field_observation_building') {
      // Documentary editorial office facade with glowing windows + foreground observer sketchbook lens
      drawHandBox(stage, 146, 176, 862, 622, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 121 });
      // Roofline
      stage.appendChild(svgEl('rect', { x: 184, y: 146, width: 320, height: 30, rx: 6, fill: PALETTE.pineDark }));
      // 4 floors x 5 window bays illuminating progressively
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 5; col++) {
          const lit = ((row * 3 + col * 2) % 3 === 0) || (row === 1 && col === 2);
          const wx = 204 + col * 154;
          const wy = 236 + row * 124;
          const glow = lit ? clamp(peak * 1.4 - row * 0.14, 0.2, 1) : 0;
          stage.appendChild(
            svgEl('rect', {
              x: wx,
              y: wy,
              width: 112,
              height: 82,
              rx: 8,
              fill: lit ? PALETTE.ochreWash : PALETTE.paperDeep,
              stroke: lit ? PALETTE.ochre : PALETTE.inkSoft,
              'stroke-width': 2,
              opacity: lit ? (0.45 + 0.55 * glow).toFixed(3) : 0.78,
            })
          );
        }
      }
      // Foreground observer lens / sketchbook notes card on right lower
      drawHandBox(stage, 1136, 446, 634, 326, { fill: PALETTE.pinePale, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 128 });
      stage.appendChild(svgEl('circle', { cx: 1256, cy: 598, r: 74, fill: PALETTE.cream, stroke: PALETTE.pine, 'stroke-width': 3.5 }));
      stage.appendChild(svgEl('line', { x1: 1308, y1: 650, x2: 1354, y2: 696, stroke: PALETTE.pineDark, 'stroke-width': 8, 'stroke-linecap': 'round' }));
      for (let i = 0; i < 3; i++) {
        stage.appendChild(svgEl('rect', { x: 1384, y: 534 + i * 52, width: 290 * clamp(peak * 1.3 - i * 0.15, 0.2, 1), height: 14, rx: 7, fill: PALETTE.pine }));
      }
    } else if (motif === 'rhythm_accelerate') {
      // Horizontal staff with spaced pine beats accelerating into tight vermilion beats rightward
      const yMid = 528;
      stage.appendChild(svgEl('line', { x1: 124, y1: yMid, x2: 1796, y2: yMid, stroke: PALETTE.inkSoft, 'stroke-width': 2.5 }));
      const xs = [200, 440, 660, 850, 1012, 1152, 1270, 1372, 1460, 1536, 1602, 1660, 1712, 1756];
      for (let i = 0; i < xs.length; i++) {
        const reveal = clamp(peak * 1.35 - i * 0.055, 0, 1);
        if (reveal <= 0.02) continue;
        const h = (84 + i * 14) * reveal;
        const fast = i >= 7;
        stage.appendChild(
          svgEl('rect', {
            x: xs[i] - 12,
            y: (yMid - h / 2).toFixed(1),
            width: fast ? 20 : 26,
            height: h.toFixed(1),
            rx: 10,
            fill: fast ? PALETTE.vermilion : i >= 4 ? PALETTE.ochre : PALETTE.pine,
            opacity: (0.4 + 0.6 * reveal).toFixed(3),
          })
        );
      }
      stage.appendChild(svgEl('text', { x: 200, y: 744, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '原本节奏'));
      stage.appendChild(svgEl('text', { x: 1756, y: 744, 'text-anchor': 'end', fill: PALETTE.vermilion, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '越推越密 →'));
    } else if (motif === 'scope_reach_expand') {
      // Overhead concentric boundary expanding outward to pull in previously untouched task spheres
      const cx = 960;
      const cy = 540;
      const outerR = lerp(136, 286, peak);
      // Expanding dashed reach ring
      stage.appendChild(svgEl('circle', { cx, cy, r: outerR.toFixed(1), fill: PALETTE.vermilionWash, opacity: (0.45 * peak).toFixed(3) }));
      stage.appendChild(svgEl('circle', { cx, cy, r: outerR.toFixed(1), fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': 3.2, 'stroke-dasharray': '10 7' }));
      // Original calm personal boundary
      stage.appendChild(svgEl('circle', { cx, cy, r: 122, fill: PALETTE.pinePale, stroke: PALETTE.pine, 'stroke-width': 3.2 }));
      stage.appendChild(svgEl('text', { x: cx, y: cy + 10, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '原本分内'));

      // 3 neighboring untouched domains pulled inward by dotted reach lines
      const nodes = [
        { x: 430, y: 420, label: '跨组改稿' },
        { x: 1490, y: 396, label: '临时方案' },
        { x: 1430, y: 716, label: '顺手多接' },
      ];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pull = clamp(peak * 1.3 - i * 0.15, 0, 1);
        const nx = lerp(n.x, cx + (n.x - cx) * 0.68, pull);
        const ny = lerp(n.y, cy + (n.y - cy) * 0.68, pull);
        stage.appendChild(svgEl('line', { x1: cx, y1: cy, x2: nx.toFixed(1), y2: ny.toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 2.5, 'stroke-dasharray': '6 6', opacity: pull.toFixed(3) }));
        drawHandBox(stage, nx - 110, ny - 44, 220, 88, { fill: PALETTE.cream, stroke: PALETTE.vermilion, strokeWidth: 2.4, seed: 141 + i });
        stage.appendChild(svgEl('text', { x: nx.toFixed(1), y: (ny + 10).toFixed(1), 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, n.label));
      }
    } else if (motif === 'sample_scope_boundary') {
      // Sparse calm framing: 1 highlighted case inside a neat circle amidst a quiet field of unshaded people/orgs
      const gridX = 160;
      const gridY = 232;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 5; c++) {
          const isCase = r === 1 && c === 1;
          const x = gridX + c * 170;
          const y = gridY + r * 144;
          if (isCase) {
            stage.appendChild(svgEl('circle', { cx: x + 46, cy: y + 46, r: lerp(42, 68, peak).toFixed(1), fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 3.2 }));
            drawHandBox(stage, x + 12, y + 14, 68, 64, { fill: PALETTE.pine, stroke: PALETTE.ink, strokeWidth: 2.2, shadow: false, seed: 151 });
          } else {
            drawHandBox(stage, x + 16, y + 18, 60, 56, { fill: PALETTE.paperDeep, stroke: PALETTE.hairline, strokeWidth: 1.8, shadow: false, seed: 152 + r * 5 + c });
          }
        }
      }
      stage.appendChild(svgEl('text', { x: 1128, y: 584, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: settle.toFixed(3) }, '单一观察样本 ≠ 所有人的结论'));
    } else if (motif === 'time_ledger_bloat') {
      // CENTERPIECE MID-SECTION: Full-width Editorial Time-Ledger (single task faster + full day overflowing past 100%)
      drawHandBox(stage, 118, 224, 1684, 588, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 161 });

      // Row 1: Single task faster (explicitly labeled as schematic/illustrative)
      stage.appendChild(svgEl('text', { x: 172, y: 294, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '一件事：做得更快（示意）'));
      stage.appendChild(svgEl('rect', { x: 172, y: 320, width: 640, height: 54, rx: 12, fill: PALETTE.paperDeep }));
      stage.appendChild(svgEl('rect', { x: 172, y: 320, width: 384, height: 54, rx: 12, fill: PALETTE.pine }));
      stage.appendChild(svgEl('rect', { x: 564, y: 320, width: 248, height: 54, rx: 12, fill: PALETTE.pinePale, stroke: PALETTE.pine, 'stroke-width': 2.2, 'stroke-dasharray': '7 5' }));
      stage.appendChild(svgEl('text', { x: 688, y: 356, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '省出的空槽'));

      // Divider rule
      stage.appendChild(svgEl('line', { x1: 172, y1: 422, x2: 1748, y2: 422, stroke: PALETTE.hairline, 'stroke-width': 2 }));

      // Row 2: Full-day time ledger overflowing past the original 100% dashed right boundary
      const bx = 172;
      const by = 520;
      const capW = 1140; // Original 100% workday bracket
      const rowH = 128;

      stage.appendChild(svgEl('text', { x: bx, y: 486, fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '一天的时间账（示意）：空槽被填满并溢出'));

      // Original 100% frame
      stage.appendChild(svgEl('rect', { x: bx, y: by, width: capW, height: rowH, rx: 14, fill: PALETTE.paper, stroke: PALETTE.inkSoft, 'stroke-width': 2.4 }));

      // Sliding task blocks filling original capacity AND bursting past capW into vermilion overflow
      const blocks = [
        { w: 260, label: '主任务', fill: PALETTE.pine, text: '#FFFFFF', over: false },
        { w: 230, label: '多改两版', fill: PALETTE.ochre, text: '#FFFFFF', over: false },
        { w: 240, label: '跨组协调', fill: PALETTE.ochreLight, text: PALETTE.ink, over: false },
        { w: 230, label: '顺手新活', fill: PALETTE.vermilionLight, text: '#FFFFFF', over: false },
        { w: 250, label: '临时加单', fill: PALETTE.vermilion, text: '#FFFFFF', over: true },
        { w: 240, label: '下班溢出', fill: PALETTE.vermilionDark, text: '#FFFFFF', over: true },
      ];
      let curX = bx + 12;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const a = easeOutCubic(clamp(peak * 1.5 - i * 0.14, 0, 1));
        if (a <= 0.02) {
          curX += b.w + 10;
          continue;
        }
        const drawX = lerp(curX + 90, curX, a);
        const bw = b.w;
        const g = svgEl('g', { opacity: a.toFixed(3) });
        drawHandBox(g, drawX, by + 16, bw, rowH - 32, { fill: b.fill, stroke: PALETTE.ink, strokeWidth: 2, shadow: false, seed: 165 + i });
        g.appendChild(svgEl('text', { x: (drawX + bw / 2).toFixed(1), y: by + 74, 'text-anchor': 'middle', fill: b.text, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, b.label));
        stage.appendChild(g);
        curX += bw + 10;
      }

      // Bold dashed 100% original ceiling line getting breached!
      const limitX = bx + capW;
      stage.appendChild(svgEl('line', { x1: limitX, y1: by - 26, x2: limitX, y2: by + rowH + 34, stroke: PALETTE.vermilion, 'stroke-width': 4, 'stroke-dasharray': '8 6' }));
      stage.appendChild(svgEl('text', { x: limitX - 12, y: by + rowH + 70, 'text-anchor': 'end', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 600 }, '原满额线'));
      if (settle > 0.05) {
        stage.appendChild(
          svgEl('text', { x: limitX + 20, y: by + rowH + 70, fill: PALETTE.vermilion, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700, opacity: settle.toFixed(3) }, '超出原定工作量 →')
        );
      }
    } else if (motif === 'scale_weigh_options') {
      // Minimal editorial balance beam weighing exploration vs overload
      const cx = 960;
      const pivotY = 472;
      const tilt = Math.sin((peak - 0.5) * Math.PI) * 9;
      // Fulcrum
      stage.appendChild(svgEl('polygon', { points: `${cx},${pivotY} ${cx - 46},748 ${cx + 46},748`, fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 3 }));
      const beamG = svgEl('g', { transform: `translate(${cx}, ${pivotY}) rotate(${tilt.toFixed(2)})` });
      beamG.appendChild(svgEl('line', { x1: -440, y1: 0, x2: 440, y2: 0, stroke: PALETTE.ink, 'stroke-width': 6, 'stroke-linecap': 'round' }));
      // Left pan: slow craft exploration (pine)
      drawHandBox(beamG, -540, 62, 240, 128, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 2.8, seed: 171 });
      beamG.appendChild(svgEl('line', { x1: -420, y1: 0, x2: -420, y2: 62, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      beamG.appendChild(svgEl('text', { x: -420, y: 136, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '从容试错'));
      // Right pan: hurried pressure (vermilion)
      drawHandBox(beamG, 300, 62, 240, 128, { fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, strokeWidth: 2.8, seed: 172 });
      beamG.appendChild(svgEl('line', { x1: 420, y1: 0, x2: 420, y2: 62, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      beamG.appendChild(svgEl('text', { x: 420, y: 136, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '被迫返工'));
      stage.appendChild(beamG);
      stage.appendChild(svgEl('circle', { cx, cy: pivotY, r: 14, fill: PALETTE.ink }));
    } else if (motif === 'day_to_night_sign') {
      // Split Day -> Glowing Night Curtain over the exact same corner shopfront!
      const splitX = lerp(1640, 890, peak);
      const dayClip = `${clipPrefix}-day`;
      const nightClip = `${clipPrefix}-night`;
      const defs = svgEl('defs');
      const c1 = svgEl('clipPath', { id: dayClip });
      c1.appendChild(svgEl('rect', { x: 140, y: 248, width: Math.max(0, splitX - 140).toFixed(1), height: 556, rx: 14 }));
      const c2 = svgEl('clipPath', { id: nightClip });
      c2.appendChild(svgEl('rect', { x: splitX.toFixed(1), y: 248, width: Math.max(0, 1780 - splitX).toFixed(1), height: 556, rx: 14 }));
      defs.appendChild(c1);
      defs.appendChild(c2);
      stage.appendChild(defs);

      // Day half
      const dayG = svgEl('g', { 'clip-path': `url(#${dayClip})` });
      dayG.appendChild(svgEl('rect', { x: 140, y: 248, width: 1640, height: 556, rx: 14, fill: PALETTE.paperDeep }));
      drawCornerShopfront(dayG, 160, 268, 0.98, { nightAmt: 0, lampOn: 0.05, signText: extractShopName(lineText) });
      stage.appendChild(dayG);

      // Night half with glowing signboard
      const nightG = svgEl('g', { 'clip-path': `url(#${nightClip})` });
      nightG.appendChild(svgEl('rect', { x: 140, y: 248, width: 1640, height: 556, rx: 14, fill: PALETTE.twilight }));
      drawCornerShopfront(nightG, 160, 268, 0.98, { nightAmt: 1, lampOn: 1.0, signText: extractShopName(lineText) });
      stage.appendChild(nightG);

      // Crisp wiping divider & day/night labels
      stage.appendChild(svgEl('line', { x1: splitX.toFixed(1), y1: 248, x2: splitX.toFixed(1), y2: 804, stroke: PALETTE.ochreLight, 'stroke-width': 4 }));
      stage.appendChild(svgEl('rect', { x: 174, y: 274, width: 96, height: 38, rx: 19, fill: PALETTE.cream, stroke: PALETTE.inkSoft, 'stroke-width': 1.6 }));
      stage.appendChild(svgEl('text', { x: 222, y: 301, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 21, 'font-weight': 700 }, '白天'));
      stage.appendChild(svgEl('rect', { x: 1646, y: 274, width: 96, height: 38, rx: 19, fill: PALETTE.ochre, stroke: '#FFF4D4', 'stroke-width': 1.6 }));
      stage.appendChild(svgEl('text', { x: 1694, y: 301, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 21, 'font-weight': 700 }, '亮灯'));
    } else if (motif === 'unhurried_pick') {
      // Calm close-up drafting table: warm teacup + 2 relaxed sketches being savored slowly
      drawHandBox(stage, 140, 214, 920, 566, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 181 });
      drawHandBox(stage, 206, 294, 344, 240, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.2, seed: 182 });
      stage.appendChild(svgEl('text', { x: 378, y: 428, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 58, 'font-weight': 700 }, '拐角'));
      drawHandBox(stage, 608, 336, 344, 240, { fill: PALETTE.pinePale, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 183 });
      stage.appendChild(svgEl('text', { x: 780, y: 468, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 56, 'font-weight': 700 }, '街角灯'));
      // Gentle pine circle settling smoothly on left sketch
      drawHandCircleLoop(stage, 378, 414, 188, 134, PALETTE.pine, peak, 4.5);

      // Warm mug with slow-rising steam curls
      const mx = 278;
      const my = 674;
      stage.appendChild(svgEl('circle', { cx: mx, cy: my, r: 44, fill: PALETTE.ochreLight, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      stage.appendChild(svgEl('circle', { cx: mx, cy: my, r: 30, fill: '#9A632A' }));
      stage.appendChild(svgEl('path', { d: `M ${mx - 10} ${my - 54 - 14 * peak} Q ${mx + 6} ${my - 76 - 14 * peak} ${mx - 6} ${my - 98 - 14 * peak}`, fill: 'none', stroke: PALETTE.inkMuted, 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
    } else if (motif === 'morning_deadline_crush') {
      // High-tension close-up: vermilion '明早' deadline wall compressing stacked deliverables
      const wallX = lerp(1640, 1476, peak);
      for (let i = 0; i < 4; i++) {
        const bw = 232;
        const bx = lerp(160 + i * 288, wallX - (4 - i) * 246 - 18, peak);
        drawHandBox(stage, bx, 314 + (i % 2) * 28, bw, 356, {
          fill: i === 3 ? PALETTE.vermilionWash : PALETTE.cream,
          stroke: i === 3 ? PALETTE.vermilion : PALETTE.ink,
          strokeWidth: 2.6,
          seed: 191 + i,
        });
        stage.appendChild(svgEl('text', { x: (bx + bw / 2).toFixed(1), y: 492 + (i % 2) * 28, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700 }, `第 ${i + 1} 版`));
      }
      // Solid vermilion deadline wall
      drawHandBox(stage, wallX, 248, 224, 536, { fill: PALETTE.vermilion, stroke: PALETTE.ink, strokeWidth: 3.2, seed: 199 });
      stage.appendChild(svgEl('text', { x: (wallX + 112).toFixed(1), y: 492, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 48, 'font-weight': 700 }, '明早'));
      stage.appendChild(svgEl('text', { x: (wallX + 112).toFixed(1), y: 552, 'text-anchor': 'middle', fill: '#FFE2D8', 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 600 }, '全部交稿'));
    } else if (motif === 'boundary_stop_line') {
      // Sparse calm composition: decisive vertical pine stop-line halting incoming vermilion ripples
      const lineX = 1096;
      const lineH = 588 * peak;
      // Incoming vermilion task ripples halted to the right of lineX
      for (let i = 0; i < 4; i++) {
        const rx = lerp(1640, lineX + 46 + i * 138, intro);
        drawHandBox(stage, rx, 326 + i * 74, 118, 92, { fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, strokeWidth: 2, seed: 201 + i });
      }
      // Decisive vertical pine boundary drawn downward
      stage.appendChild(svgEl('line', { x1: lineX, y1: 198, x2: lineX, y2: (198 + lineH).toFixed(1), stroke: PALETTE.pine, 'stroke-width': 8, 'stroke-linecap': 'round' }));
      // Calm pine seal badge at center of boundary
      if (settle > 0.05) {
        drawHandBox(stage, lineX - 118, 444, 236, 92, { fill: PALETTE.pine, stroke: PALETTE.ink, strokeWidth: 2.6, seed: 209 });
        stage.appendChild(svgEl('text', { x: lineX, y: 502, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700 }, '到此为止'));
      }
    } else if (motif === 'pen_before_screen') {
      // Overhead close-up: closed/quiet laptop in background, crisp hand-written single-sentence note in foreground
      // Quiet dark closed laptop behind
      drawHandBox(stage, 168, 224, 650, 224, { fill: PALETTE.twilightMid, stroke: PALETTE.ink, strokeWidth: 3, seed: 211 });
      stage.appendChild(svgEl('rect', { x: 432, y: 422, width: 122, height: 10, rx: 5, fill: '#7E969B' }));

      // Foreground warm paper note card with ONE clear underlined intent line
      const noteY = lerp(494, 412, intro);
      drawHandBox(stage, 258, noteY, 744, 344, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 3.2, seed: 214 });
      stage.appendChild(svgEl('rect', { x: 312, y: noteY + 132, width: (590 * peak).toFixed(1), height: 22, rx: 11, fill: PALETTE.pineWash }));
      stage.appendChild(svgEl('line', { x1: 312, y1: noteY + 158, x2: (312 + 590 * peak).toFixed(1), y2: noteY + 158, stroke: PALETTE.pine, 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('text', { x: 312, y: noteY + 94, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '先写下这一句'));
    } else if (motif === 'mini_mail_send') {
      // Compact callback to mail-scene.js: clean email card, pine-circled date, cursor clicks '已发送'
      drawHandBox(stage, 360, 266, 1200, 526, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 221 });
      stage.appendChild(svgEl('line', { x1: 360, y1: 326, x2: 1560, y2: 326, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      stage.appendChild(svgEl('rect', { x: 428, y: 392, width: 520, height: 14, rx: 7, fill: PALETTE.hairline }));
      // Circled date pill
      stage.appendChild(svgEl('rect', { x: 428, y: 454, width: 170, height: 48, rx: 12, fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 2.5 }));
      stage.appendChild(svgEl('text', { x: 513, y: 487, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '改日期'));
      drawHandCircleLoop(stage, 513, 478, 108, 38, PALETTE.pine, clamp(peak * 1.4, 0, 1), 4);
      stage.appendChild(svgEl('rect', { x: 636, y: 472, width: 420, height: 14, rx: 7, fill: PALETTE.hairline }));

      // Send pill switching to confirmed '已发送'
      const sent = peak > 0.52;
      drawHandBox(stage, 1300, 686, 206, 66, { fill: sent ? PALETTE.pine : PALETTE.ink, stroke: PALETTE.ink, strokeWidth: 2.2, shadow: false, seed: 225 });
      stage.appendChild(svgEl('text', { x: 1403, y: 729, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, sent ? '✓ 已发送' : '发送'));
      if (sent) {
        const ft = clamp((peak - 0.52) / 0.44, 0, 1);
        const px = lerp(1360, 1210, ft);
        const py = lerp(664, 542, ft);
        stage.appendChild(svgEl('path', { d: `M ${px.toFixed(1)} ${py.toFixed(1)} l 32 -16 l -10 28 l -9 -8 z`, fill: PALETTE.pine }));
      }
    } else if (motif === 'evening_walk') {
      // Wide dusk boulevard with parallax trees, glowing warm streetlamps, and strolling figure
      const groundY = 744;
      // Warm twilight horizon wash
      stage.appendChild(svgEl('rect', { x: 96, y: 274, width: 1728, height: 470, rx: 18, fill: '#E8DFCF' }));
      stage.appendChild(svgEl('ellipse', { cx: 420, cy: 520, rx: 240, ry: 120, fill: PALETTE.duskWarm, opacity: 0.48 }));
      // Parallax distant trees
      const shift = lerp(0, -68, peak);
      for (let i = 0; i < 6; i++) {
        const tx = 200 + i * 290 + shift * 0.5;
        stage.appendChild(svgEl('circle', { cx: tx.toFixed(1), cy: 562, r: 78, fill: '#B8C9C1', opacity: 0.72 }));
        stage.appendChild(svgEl('line', { x1: tx.toFixed(1), y1: 618, x2: tx.toFixed(1), y2: groundY, stroke: '#7B8E88', 'stroke-width': 8 }));
      }
      // Streetlamps illuminating sequentially
      for (let i = 0; i < 3; i++) {
        const lx = 340 + i * 520 + shift;
        const lit = clamp(peak * 1.6 - i * 0.28, 0, 1);
        stage.appendChild(svgEl('path', { d: `M ${lx.toFixed(1)} ${groundY} L ${lx.toFixed(1)} 414 Q ${lx.toFixed(1)} 386 ${(lx + 38).toFixed(1)} 386`, fill: 'none', stroke: PALETTE.inkSoft, 'stroke-width': 5 }));
        stage.appendChild(svgEl('circle', { cx: (lx + 42).toFixed(1), cy: 398, r: 58 * lit, fill: PALETTE.ochreLight, opacity: (0.34 * lit).toFixed(3) }));
        stage.appendChild(svgEl('circle', { cx: (lx + 42).toFixed(1), cy: 398, r: 12, fill: lit > 0.2 ? '#FFF2C8' : PALETTE.cream, stroke: PALETTE.inkSoft, 'stroke-width': 2 }));
      }
      // Sidewalk line
      stage.appendChild(svgEl('line', { x1: 96, y1: groundY, x2: 1824, y2: groundY, stroke: PALETTE.ink, 'stroke-width': 3.5 }));

      // Strolling minimalist figure gliding smoothly rightward
      const fx = lerp(420, 740, peak);
      const stride = Math.sin(peak * Math.PI * 4) * 14;
      stage.appendChild(svgEl('circle', { cx: fx.toFixed(1), cy: 588, r: 19, fill: PALETTE.pineDark }));
      stage.appendChild(svgEl('path', { d: `M ${fx.toFixed(1)} 610 L ${fx.toFixed(1)} 678 M ${fx.toFixed(1)} 678 L ${(fx - 18 + stride).toFixed(1)} ${groundY} M ${fx.toFixed(1)} 678 L ${(fx + 18 - stride).toFixed(1)} ${groundY}`, fill: 'none', stroke: PALETTE.pineDark, 'stroke-width': 8, 'stroke-linecap': 'round' }));
      // Optional quiet closed laptop left behind on far-left if mentioned in copy
      if (lineText.indexOf('电脑') !== -1) {
        drawHandBox(stage, 146, 694, 152, 26, { fill: PALETTE.twilightMid, stroke: PALETTE.ink, strokeWidth: 2, shadow: false, seed: 233 });
      }
    } else if (motif === 'crosswalk_blank') {
      // High-angle extreme wide with generous negative space & expanding calm breathing circle
      const cx = 1140;
      const cy = 510;
      // Quiet diagonal intersection roads
      stage.appendChild(svgEl('polygon', { points: '680,176 1824,176 1824,812 520,812', fill: PALETTE.paperDeep, opacity: 0.65 }));
      // Diagonal hand-drawn zebra stripes on upper & lower edges
      for (let i = 0; i < 6; i++) {
        stage.appendChild(svgEl('rect', { x: 820 + i * 136, y: 236, width: 76, height: 22, rx: 5, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 1.5, transform: `rotate(-8 ${858 + i * 136} 247)` }));
        stage.appendChild(svgEl('rect', { x: 740 + i * 136, y: 736, width: 76, height: 22, rx: 5, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 1.5, transform: `rotate(-8 ${778 + i * 136} 747)` }));
      }
      // Small serene green pedestrian signal dot at corner
      stage.appendChild(svgEl('rect', { x: 1680, y: 226, width: 42, height: 92, rx: 14, fill: PALETTE.ink }));
      stage.appendChild(svgEl('circle', { cx: 1701, cy: 292, r: 11, fill: PALETTE.pineLight }));

      // Expanding calm negative-space breathing ring at intersection center
      const br = lerp(74, 186, peak);
      stage.appendChild(svgEl('circle', { cx, cy, r: br.toFixed(1), fill: PALETTE.cream, stroke: PALETTE.pine, 'stroke-width': 3, opacity: (0.85 * intro).toFixed(3) }));
      stage.appendChild(svgEl('circle', { cx, cy, r: (br * 0.68).toFixed(1), fill: 'none', stroke: PALETTE.pineWash, 'stroke-width': 8 }));
    } else if (motif === 'close_laptop') {
      // Quiet dusk desk close-up: laptop lid smoothly folding shut + screen light dimming to a calm pine sleep-line
      const deskY = 724;
      // Soft dusk window beam on desk
      stage.appendChild(svgEl('polygon', { points: '1220,210 1760,210 1560,724 940,724', fill: PALETTE.ochreWash, opacity: 0.45 }));
      stage.appendChild(svgEl('line', { x1: 160, y1: deskY, x2: 1760, y2: deskY, stroke: PALETTE.ink, 'stroke-width': 3.5 }));

      // Laptop base
      const lx = 560;
      const lw = 740;
      drawHandBox(stage, lx, deskY - 34, lw, 34, { fill: PALETTE.twilightMid, stroke: PALETTE.ink, strokeWidth: 3, shadow: false, seed: 241 });
      // Folding lid (rotates from open -78 deg smoothly down to 0 deg closed)
      const openFrac = 1 - peak;
      const lidH = Math.max(18, 336 * openFrac);
      const lidY = deskY - 34 - lidH;
      const skew = 48 * openFrac;
      stage.appendChild(
        svgEl('path', {
          d: `M ${(lx + skew).toFixed(1)} ${lidY.toFixed(1)} L ${(lx + lw - skew).toFixed(1)} ${lidY.toFixed(1)} L ${lx + lw} ${deskY - 34} L ${lx} ${deskY - 34} Z`,
          fill: openFrac > 0.15 ? PALETTE.twilight : PALETTE.pineDark,
          stroke: PALETTE.ink,
          'stroke-width': 3,
          'stroke-linejoin': 'round',
        })
      );
      // Fading inner screen glow -> quiet pine sleep strip when closed
      if (openFrac > 0.12) {
        stage.appendChild(
          svgEl('rect', {
            x: (lx + skew + 38).toFixed(1),
            y: (lidY + 28).toFixed(1),
            width: Math.max(0, lw - skew * 2 - 76).toFixed(1),
            height: Math.max(0, lidH - 56).toFixed(1),
            rx: 8,
            fill: PALETTE.cream,
            opacity: (0.72 * openFrac).toFixed(3),
          })
        );
      } else {
        // Calm pine sleep notch
        stage.appendChild(svgEl('rect', { x: lx + lw / 2 - 58, y: deskY - 22, width: 116, height: 10, rx: 5, fill: PALETTE.pineLight }));
      }

      // Warm steaming mug beside laptop
      drawHandBox(stage, 1424, deskY - 96, 84, 96, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.6, shadow: false, seed: 245 });
      stage.appendChild(svgEl('path', { d: `M 1508 ${deskY - 76} Q 1538 ${deskY - 76} 1538 ${deskY - 46} Q 1538 ${deskY - 20} 1508 ${deskY - 20}`, fill: 'none', stroke: PALETTE.ink, 'stroke-width': 3 }));
      stage.appendChild(svgEl('path', { d: `M 1458 ${deskY - 114 - 18 * peak} Q 1474 ${deskY - 144 - 18 * peak} 1456 ${deskY - 172 - 18 * peak}`, fill: 'none', stroke: PALETTE.ochre, 'stroke-width': 2.6, 'stroke-linecap': 'round' }));
    } else if (motif === 'corner_lit_ending') {
      // Poetic full-circle finale: twilight corner shopfront where the '拐角' signboard switches warmly ON as a passerby walks by
      const lampGlow = easeOutCubic(clamp((u - 0.18) / 0.52, 0, 1));
      stage.appendChild(svgEl('rect', { x: 140, y: 248, width: 1640, height: 556, rx: 18, fill: PALETTE.twilight }));
      drawCornerShopfront(stage, 160, 268, 0.98, {
        nightAmt: 1,
        lampOn: lampGlow,
        swingDeg: Math.sin(u * Math.PI) * 2.2,
        signText: extractShopName(lineText),
      });
      // Quiet passerby silhouette on sidewalk looking up toward the newly lit sign
      const px = lerp(420, 610, peak);
      stage.appendChild(svgEl('circle', { cx: px.toFixed(1), cy: 678, r: 15, fill: PALETTE.cream, opacity: 0.9 }));
      stage.appendChild(svgEl('path', { d: `M ${px.toFixed(1)} 696 L ${px.toFixed(1)} 754 M ${px.toFixed(1)} 754 L ${(px - 12).toFixed(1)} 788 M ${px.toFixed(1)} 754 L ${(px + 12).toFixed(1)} 788`, fill: 'none', stroke: PALETTE.cream, 'stroke-width': 6, 'stroke-linecap': 'round', opacity: 0.9 }));
    }
  }

  // ---------------------------------------------------------------------------
  // A worked example only when the four spoken quantities agree.
  function ticketPlan(lines) {
    const value = str => !/^(?:[一二三四五六七八九]|[二三四五]?十[一二三四五六七八九]?)$/.test(str) ? NaN : str.split('十').reduce((a,b,i,parts) =>
      a + (i || parts.length===1 ? digits.indexOf(b) : (b ? digits.indexOf(b) : 1)*10),0);
    const digits='〇一二三四五六七八九';

    const clock = (h,m) => value(h)*60+value(m);
    const spoken='([一二三四五六七八九十]{1,3})';
    const find = exp => lines.map((s,i)=>({i,m:s.match(new RegExp(exp))})).find(v=>v.m);
    const flip=lines.findIndex(s=>/车票翻过来/.test(s));
    const route=find('^车'+spoken+'点开，路上'+spoken+'分钟，往回推，就是'+spoken+'点'+spoken+'。$');
    const start=find('^左边[这那]道，[^。？！不没]{1,24}的'+spoken+'点'+spoken+'。$');
    const gap=find('^夹在两道杠之间的，[^。？！不没]{1,24}的'+spoken+'分钟。$');
    if(!route||!start||!gap||flip<0||!(flip<route.i && route.i<start.i && start.i<gap.i))return null;
    const end=value(route.m[1])*60, walk=value(route.m[2]);
    const leave=clock(route.m[3],route.m[4]), send=clock(start.m[1],start.m[2]);
    if(![end,walk,leave,send].every(Number.isFinite) || end>720 || end-leave!==walk || leave-send!==value(gap.m[1]) ||
       leave-send<3 || walk<3 || end-send>20 || Math.min(walk,leave-send)/(end-send)<0.28)return null;
    return {flip,route:route.i,start:start.i,gap:gap.i,end,leave,send};
  }

  function ticketLedger(g,plan,i,u,line) {
    const {flip,route,start,gap,end,leave,send}=plan;
    const paper='#fff0ca', ink='#10283d', orange='#bb432b', teal='#256564';
    const rect=(p,x,y,width,height,fill,rx=0)=>p.appendChild(svgEl('rect',{x,y,width,height,fill,rx}));
    const text=(p,x,y,s,size,fill=ink,anchor='middle')=>p.appendChild(svgEl('text',{
      x,y,fill,'text-anchor':anchor,'font-family':FONT_FAMILY,'font-size':size,'font-weight':700},s));
    const stamp=v=>Math.floor(v/60)+'点'+(v%60?String(v%60).padStart(2,'0'):'整');
    g.setAttribute('data-ticket',i);
    rect(g,0,0,1920,858,'#913e31');
    g.appendChild(svgEl('path',{d:'M0 0H1300L640 858H0Z',fill:'#ae5038'}));
    for(let y=18;y<850;y+=51)rect(g,0,y,1920,2,'#803a2f');
    const angle=i===flip?easeInOutCubic(u*1.5):1;
    const scale=Math.cos(angle*Math.PI);
    const card=g.appendChild(svgEl('g',{transform:'translate(960 430) rotate('+(-6+6*angle)+') scale('+Math.max(.002,Math.abs(scale))+' 1) translate(-960 -430)'}));
    rect(card,183,142,1580,620,'#702e26',24);
    rect(card,170,120,1580,620,paper,24);
    for(const cx of [170,1750])card.appendChild(svgEl('circle',{cx,cy:430,r:37,fill:'#913e31'}));
    if(scale>0){
      rect(card,260,224,1400,37,ink);
      for(let k=0;k<44;k++)rect(card,264+20*k,463,5+k%7,161,ink);
      card.appendChild(svgEl('circle',{cx:1470,cy:524,r:118,fill:orange}));
    }else{
      text(card,280,234,'返 程   /   时间账',50,ink,'start');
      text(card,1630,234,'演绎',45,orange,'end');
      const l=370,r=1550, mid=l+(r-l)*(leave-send)/(end-send);
      rect(card,l,425,(r-l)*(i===flip?easeOutCubic((u-.43)*2):1),12,ink);
      for(let j=0;j<=(end-send)*(i===flip?easeOutCubic((u-.43)*2):1);j++)rect(card,l+(r-l)*j/(end-send)-3,422,6,30,ink);
      const mark=(x,y,s,color)=>{rect(card,x-6,360,12,142,color);text(card,x,y,s,62,color)};
      if(i>flip){
        const x=i===route?lerp(r,mid,easeInOutCubic((u-.15)*1.9)):mid;
        if(i>=route){
          rect(card,x,391,r-x,82,teal);
          mark(r,344,stamp(end),ink);text(card,r,562,'发车',46);
          if(i>route||u>.7)text(card,(mid+r)/2,451,'路上 '+(end-leave)+' 分钟',49,paper);
        }
        const known=i>route || (i===route&&u>.7);
        if(i!==route || r-x>220){
          mark(x,562,known?stamp(leave):'？',orange);
          text(card,x,637,'必须出发',44,orange);
        }
      }
      if(i>=start){
        const extent=i===gap?easeInOutCubic(u*1.9):i>gap?1:0;
        rect(card,l,391,(mid-l)*extent,82,orange);
        mark(l,344,i===start&&u<.52?'？':stamp(send),ink);
        text(card,l,562,'交稿',46);
        if(extent===1)text(card,(l+mid)/2,451,(leave-send)+' 分钟',50,paper);
      }
      if(i>gap && /电梯/.test(line)){
        const x=mid-128*easeInOutCubic(u*1.5);
        card.appendChild(svgEl('path',{d:'M'+mid+' 303H'+x+'l20 -16v32l-20 -16',stroke:orange,fill:orange,'stroke-width':7}));
        text(card,960,222,'等电梯？',50,orange);
      }
    }
    rect(g,0,858,1920,222,ink);
    text(g,960,986,line,Math.min(53,Math.floor(1780/line.length)),paper);
  }

  // Public Contract: window.mountTimeScene(root, lines, durations) -> { seek }
  // ---------------------------------------------------------------------------
  function mountTimeScene(root, lines, durations) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new Error('mountTimeScene requires a valid DOM root element');
    }

    const cleanLines =
      Array.isArray(lines) && lines.length > 0
        ? lines.map((s) => String(s == null ? '' : s).trim())
        : [''];

    const cleanDurations = cleanLines.map((_, i) => {
      const raw = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(raw) && raw > 0 ? raw : 3.5;
    });

    const ticket = ticketPlan(cleanLines);
    const motifs = cleanLines.map((line) => classifyLine(line));

    const starts = [];
    let totalDuration = 0;
    for (let i = 0; i < cleanDurations.length; i++) {
      starts.push(totalDuration);
      totalDuration += cleanDurations[i];
    }

    mountSeq += 1;
    const clipPrefix = `nl-time-scene-${mountSeq}`;

    while (root.firstChild) {
      root.removeChild(root.firstChild);
    }

    const svg = svgEl('svg', {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      width: WIDTH,
      height: HEIGHT,
      role: 'img',
      'aria-label': 'Time ledger and street corner visual story',
      'data-time-scene': 'v1',
    });
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    // Warm paper backdrop (bottom 220px y=860..1080 kept spotless for subtitles)
    const bgGroup = svgEl('g', { 'data-layer': 'backdrop' });
    bgGroup.appendChild(svgEl('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT, fill: PALETTE.paper }));
    for (let y = 96; y < SUBTITLE_SAFE_TOP - 22; y += 30) {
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
      const motif = motifs[idx];
      const lineText = cleanLines[idx];

      while (dynamicRoot.firstChild) {
        dynamicRoot.removeChild(dynamicRoot.firstChild);
      }

      svg.setAttribute('data-shot-index', String(idx));
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-time', t.toFixed(4));

      const stageGroup = svgEl('g', { 'data-layer': 'stage' });
      const copyGroup = svgEl('g', { 'data-layer': 'copy' });
      dynamicRoot.appendChild(stageGroup);
      dynamicRoot.appendChild(copyGroup);

      if(ticket && idx>=ticket.flip)return ticketLedger(stageGroup,ticket,idx,u,lineText);
      renderMotif(stageGroup, motif, u, lineText, `${clipPrefix}-${idx}`);
      renderCopy(copyGroup, lineText, idx, cleanLines.length, motif, u);
    }

    seek(0);

    return { seek };
  }

  mountTimeScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountTimeScene = mountTimeScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountTimeScene, classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
