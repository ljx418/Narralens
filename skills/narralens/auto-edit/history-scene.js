/**
 * Historical institutional visual storytelling scene (Prefecture-County System & Local Governance)
 * for OpenFilm native animation.
 *
 * Contract:
 *   window.mountHistoryScene(root, lines, durations) -> { seek(seconds) }
 *
 * Guarantees:
 *   - Pure deterministic seek(seconds): out-of-order / repeated / re-entrant calls
 *     always produce identical SVG DOM & pixels for the same timestamp.
 *   - Pure offline SVG DOM (createElementNS + textContent only; no raw HTML parsing, no external links).
 *   - No wall-clock timers or CSS animations; direct OpenFilm window.film.frame(t) compatibility.
 *   - Default 1920x1080 stage; spotless bottom 220px subtitle safe zone (y = 860..1080).
 *   - Historical integrity: ZERO territory maps, ZERO fabricated seal characters, ZERO hardcoded
 *     empirical figures or fixed dynasty tier tables; every virtual document / diagram clearly marked 演绎.
 *   - Copy-keyword semantic routing across 16 distinct narrative motifs (never hardcoded shot index).
 */
(function (globalScope) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const SUBTITLE_SAFE_TOP = 860; // Bottom 220px (860..1080) reserved spotless for subtitles.

  const PALETTE = Object.freeze({
    paper: '#EDE7DC',
    paperDeep: '#E2D9C9',
    paperGrain: '#DDD3C2',
    cream: '#FAF7F0',
    ink: '#1C2526',
    inkSoft: '#4A5658',
    inkMuted: '#7A8485',
    hairline: '#CEC4B4',
    cinnabar: '#B83B28',
    cinnabarDark: '#8E2A1B',
    cinnabarWash: '#F3D9D2',
    cinnabarLight: '#D87C6A',
    bronze: '#2C5D55',
    bronzeDark: '#1E423C',
    bronzeWash: '#D6E6E1',
    bronzePale: '#E5EFEA',
    ochre: '#B88645',
    ochreLight: '#DFB678',
    ochreWash: '#F3E5CE',
    mud: '#7E5A38',
    mudLight: '#A8825A',
    water: '#527B82',
    waterWash: '#CFE0E3',
    shadow: 'rgba(28, 37, 38, 0.09)',
  });

  const FONT_FAMILY =
    '"Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Zen Hei", "Microsoft YaHei", "PingFang SC", sans-serif';

  const PUNCT_NO_HEAD = new Set('，。！？；：、）】》」』”’,.!?;:)');
  const PUNCT_NO_TAIL = new Set('（【《「『“‘(');
  const PUNCT_TRAIL = /[，。！？；：、,.!?;:]+$/u;
  const CLAUSE_BREAK = /[，。！？；：、]/u;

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

  function wobble(seed, amp) {
    return Math.sin(seed * 12.9898) * amp;
  }

  function handRectPath(x, y, w, h, seed) {
    const s = seed || 1;
    const w1 = wobble(s + 1, 1.9);
    const w2 = wobble(s + 2, 1.9);
    const w3 = wobble(s + 3, 1.9);
    const w4 = wobble(s + 4, 1.9);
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

  function drawHandBox(parent, x, y, w, h, opts) {
    const o = opts || {};
    if (o.shadow !== false) {
      parent.appendChild(
        svgEl('path', {
          d: handRectPath(x + (o.shadowDx || 7), y + (o.shadowDy || 8), w, h, (o.seed || 1) + 11),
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

  function drawHatch(parent, x, y, w, h, step, stroke, opacity) {
    const g = svgEl('g', { opacity: opacity === undefined ? 0.2 : opacity });
    const s = step || 16;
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

  /**
   * Unlettered pure-geometric vermilion seal impression (ZERO fabricated characters!).
   */
  function drawGeometricStamp(parent, cx, cy, size, opts) {
    const o = opts || {};
    const opacity = o.opacity === undefined ? 1 : o.opacity;
    const color = o.color || PALETTE.cinnabar;
    const half = size / 2;
    const g = svgEl('g', {
      'data-seal-impression': 'geometric-only',
      opacity: opacity.toFixed(3),
      transform: o.rotate ? `rotate(${o.rotate.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})` : undefined,
    });
    g.appendChild(
      svgEl('rect', {
        x: (cx - half).toFixed(1),
        y: (cy - half).toFixed(1),
        width: size.toFixed(1),
        height: size.toFixed(1),
        rx: 4,
        fill: o.solid ? color : 'none',
        stroke: color,
        'stroke-width': Math.max(2.6, size * 0.085).toFixed(1),
        'stroke-dasharray': o.dash,
      })
    );
    const pad = size * 0.2;
    const inner = size - pad * 2;
    const lineCol = o.solid ? PALETTE.cream : color;
    const sw = Math.max(2, size * 0.065).toFixed(1);
    g.appendChild(
      svgEl('rect', {
        x: (cx - inner / 2).toFixed(1),
        y: (cy - inner / 2).toFixed(1),
        width: inner.toFixed(1),
        height: inner.toFixed(1),
        rx: 2,
        fill: 'none',
        stroke: lineCol,
        'stroke-width': sw,
      })
    );
    g.appendChild(svgEl('line', { x1: cx.toFixed(1), y1: (cy - inner / 2).toFixed(1), x2: cx.toFixed(1), y2: (cy + inner / 2).toFixed(1), stroke: lineCol, 'stroke-width': sw }));
    g.appendChild(svgEl('line', { x1: (cx - inner / 2).toFixed(1), y1: cy.toFixed(1), x2: (cx + inner / 2).toFixed(1), y2: cy.toFixed(1), stroke: lineCol, 'stroke-width': sw }));
    g.appendChild(svgEl('rect', { x: (cx - inner * 0.34).toFixed(1), y: (cy - inner * 0.34).toFixed(1), width: (inner * 0.22).toFixed(1), height: (inner * 0.22).toFixed(1), fill: lineCol }));
    g.appendChild(svgEl('rect', { x: (cx + inner * 0.12).toFixed(1), y: (cy + inner * 0.12).toFixed(1), width: (inner * 0.22).toFixed(1), height: (inner * 0.22).toFixed(1), fill: lineCol }));
    parent.appendChild(g);
  }

  /**
   * 3D isometric bronze square official seal + knotted cinnabar ribbon (strictly unlettered).
   */
  function drawBronzeSealObject(parent, cx, cy, scale, liftY) {
    const s = scale || 1;
    const ly = liftY || 0;
    const g = svgEl('g', {
      'data-object': 'bronze-seal',
      transform: `translate(${cx.toFixed(1)}, ${(cy - ly).toFixed(1)}) scale(${s.toFixed(3)})`,
    });
    parent.appendChild(
      svgEl('ellipse', {
        cx: (cx + 12 + ly * 0.25).toFixed(1),
        cy: (cy + 58).toFixed(1),
        rx: (74 * s * (1 + ly * 0.002)).toFixed(1),
        ry: (24 * s).toFixed(1),
        fill: 'rgba(28,37,38,0.16)',
        opacity: clamp(1 - ly * 0.006, 0.25, 0.9).toFixed(3),
      })
    );
    g.appendChild(svgEl('path', { d: 'M 20 -66 C 74 -92, 118 -54, 142 -12 C 156 14, 184 20, 210 6', fill: 'none', stroke: PALETTE.cinnabar, 'stroke-width': 13, 'stroke-linecap': 'round' }));
    g.appendChild(svgEl('path', { d: 'M 22 -58 C 68 -74, 102 -30, 122 14 C 134 40, 162 48, 192 36', fill: 'none', stroke: PALETTE.cinnabarDark, 'stroke-width': 9, 'stroke-linecap': 'round' }));
    g.appendChild(svgEl('polygon', { points: '-68,0 0,-32 68,0 0,32', fill: '#41766C', stroke: PALETTE.ink, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('polygon', { points: '-68,0 0,32 0,68 -68,36', fill: PALETTE.bronze, stroke: PALETTE.ink, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('polygon', { points: '0,32 68,0 68,36 0,68', fill: PALETTE.bronzeDark, stroke: PALETTE.ink, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('path', { d: 'M -24 -6 Q -24 -76 0 -76 Q 24 -76 24 -6 L 12 -2 Q 12 -52 0 -52 Q -12 -52 -12 -2 Z', fill: PALETTE.bronze, stroke: PALETTE.ink, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('circle', { cx: 14, cy: -58, r: 9, fill: PALETTE.cinnabar, stroke: PALETTE.ink, 'stroke-width': 1.8 }));
    parent.appendChild(g);
  }

  /**
   * Subtle crisp '演绎' badge clearly marking every virtual document / schematic diagram.
   */
  function drawIllustrationTag(parent, x, y, label) {
    const text = label || '演绎';
    const w = Math.max(76, text.length * 21 + 26);
    parent.appendChild(
      svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: w,
        height: 32,
        rx: 16,
        fill: PALETTE.paperDeep,
        stroke: PALETTE.inkSoft,
        'stroke-width': 1.5,
      })
    );
    parent.appendChild(
      svgEl(
        'text',
        {
          x: (x + w / 2).toFixed(1),
          y: (y + 22).toFixed(1),
          'text-anchor': 'middle',
          fill: PALETTE.inkSoft,
          'font-family': FONT_FAMILY,
          'font-size': 17,
          'font-weight': 700,
        },
        text
      )
    );
  }

  /**
   * Hand-drawn muddy footprint (sole + heel + subtle mud speckles).
   */
  function drawMudFootprint(parent, cx, cy, angleDeg, flipX, scale, opacity) {
    const s = scale || 1;
    const sx = flipX ? -s : s;
    const g = svgEl('g', {
      'data-motif-element': 'mud-footprint',
      transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${angleDeg.toFixed(1)}) scale(${sx.toFixed(3)}, ${s.toFixed(3)})`,
      opacity: opacity.toFixed(3),
    });
    // Forefoot sole
    g.appendChild(
      svgEl('path', {
        d: 'M -22 -14 C -24 -44, 18 -50, 26 -24 C 30 -8, 20 8, 8 10 C -8 12, -20 4, -22 -14 Z',
        fill: PALETTE.mud,
        opacity: 0.88,
      })
    );
    // Heel pad
    g.appendChild(
      svgEl('path', {
        d: 'M -15 24 C -16 14, 14 14, 16 26 C 18 42, 8 52, -3 50 C -14 48, -16 36, -15 24 Z',
        fill: PALETTE.mud,
        opacity: 0.82,
      })
    );
    // Tactile mud edge speckles
    g.appendChild(svgEl('circle', { cx: -28, cy: -22, r: 3.5, fill: PALETTE.mudLight, opacity: 0.72 }));
    g.appendChild(svgEl('circle', { cx: 31, cy: -8, r: 4.2, fill: PALETTE.mudLight, opacity: 0.68 }));
    g.appendChild(svgEl('circle', { cx: -22, cy: 36, r: 3.0, fill: PALETTE.mudLight, opacity: 0.65 }));
    g.appendChild(svgEl('circle', { cx: 22, cy: 44, r: 2.8, fill: PALETTE.mudLight, opacity: 0.6 }));
    parent.appendChild(g);
  }

  // ---------------------------------------------------------------------------
  // Semantic Keyword Router across 16 Concrete Motifs (strictly copy-driven,
  // never relies on shot index and never collapses unrelated copy into seal!)
  // ---------------------------------------------------------------------------
  function classifyLine(rawLine) {
    const text = String(rawLine || '').trim();
    const has = (list) => list.some((k) => text.indexOf(k) !== -1);

    // Distinguish a prop close-up, an open question and an institutional diagram.
    if (has(['一脚泥','泥鞋'])) return 'muddy_footprints';
    if (has(['县印','印章盖','小小的印'])) return 'seal_closeup';
    if (has(['上一任','你爹'])) return 'father_son_split';
    if (has(['统一六国之前','已经有县','楼上已经'])) return 'county_endures';
    if (has(['三层','那个字','绕晕'])) return 'tier_evolution';
    if (has(['封了国','设郡'])) return 'han_dual_track';
    if (has(['又分封'])) return 'kingdom_has_counties';
    if (has(['哪几家'])) return 'below_county';
    if (has(['有乡','靠当地人'])) return 'dispatch_relay';
    if (has(['靠任命'])) return 'seal_and_edict';
    if (has(['拆开看','接班吗','留给我','一亡'])) return 'open_question';

    // Ch 7: Muddy footprints on the ground (泥脚印)
    if (has(['泥脚印', '脚印', '鞋印', '泥巴', '沾泥', '踩在泥', '泥路', '足迹', '一串脚印'])) {
      return 'muddy_footprints';
    }

    // Ch 6: Hypothetical flood / breached earthen field ridge / damage report (假想洪水田埂报损)
    if (
      has(['洪水', '涨水', '发水', '水灾', '淹了', '冲垮', '冲断', '田埂', '农田', '庄稼', '报损', '报灾', '灾情', '查勘', '田里', '堤坝'])
    ) {
      return 'flood_field_report';
    }

    // Ch 7: Document colophon / signature line (落款 / 署名 / 地址末尾)
    if (has(['落款', '署名', '纸尾', '末尾写着', '盖章处', '地址栏', '户籍簿', '地名落款', '抬头'])) {
      return 'signature_colophon';
    }

    // Ch 1: Desk & heirloom contrast (桌子 / 传家宝 / 带不走 / 家产)
    if (has(['传家宝', '桌子', '书桌', '公案', '带不走', '家产', '自家东西', '私有'])) {
      return 'heirloom_desk';
    }

    // Ch 5: Tang Jimi frontier prefectures & hereditary chieftains (唐代羁縻州首领可世袭)
    if (has(['羁縻', '首领', '土司', '部落', '边疆', '册封', '当地首领', '允许世袭', '可以世袭', '可世袭'])) {
      return 'jimi_hereditary';
    }

    // Ch 4: Sui abolishing commanderies & upstairs floor renovation metaphor (隋撤郡 / 楼上装修)
    if (has(['装修', '楼上', '楼下', '盖楼', '翻修', '撤郡', '隋', '并省', '换招牌', '动上面', '地基不动'])) {
      return 'floor_renovation';
    }

    // Ch 4: Zhou changing from inspector to administrative governor (州监察改行政)
    if (has(['监察', '刺史', '巡查', '巡视', '改行政', '变成行政', '转为行政', '虚级变实', '从监督'])) {
      return 'inspector_to_governor';
    }

    // Ch 3: Counties inside feudal kingdoms (王国内有县 / 国中设县)
    if (
      (has(['王国', '封国', '诸侯国']) && has(['有县', '设县', '也是县', '还是县', '行县', '县制', '里面', '底下', '内部'])) ||
      has(['王国内有县', '国中有县', '照样设县'])
    ) {
      return 'kingdom_has_counties';
    }

    // Ch 2: Father-son succession vs central appointment (父子 / 儿子接班 / 不传儿子)
    if (
      has(['父子', '儿子', '长子', '子孙', '传给儿子', '传子', '世袭制']) &&
      !has(['卸任', '交回', '离任'])
    ) {
      return 'father_son_split';
    }

    // Ch 1: Leaving office / handover / rotating official (卸任 / 交回印信 / 流官轮换)
    if (has(['卸任', '离任', '流官', '轮换', '调任', '任期', '交回', '交接', '回避', '迁转', '下一任', '换人', '儿子'])) {
      return 'rotate_office';
    }

    // Ch 3: Han dual-track system (郡国并行 / 封国 / 诸侯 / 推恩 / 削藩)
    if (has(['郡国并行', '郡国', '封国', '诸侯', '推恩', '削藩', '王国', '两套并行', '汉初', '汉代'])) {
      return 'han_dual_track';
    }

    // Ch 6: Governance below county (县以下 / 乡里 / 亭 / 保甲 / 宗族 / 乡绅 / 皇权不下县)
    if (
      has(['县以下', '县下', '皇权不下县', '不下县', '乡里', '保甲', '宗族', '乡绅', '基层社会', '熟人社会', '亭长', '里正', '村落', '民间'])
    ) {
      return 'below_county';
    }

    // Ch 7: Continuity of the county across eras (县延续 / 还在用 / 留下来)
    if (has(['延续', '留下来', '还在用', '至今', '千年', '最稳', '没散', '一直在', '仍在', '县名', '还在'])) {
      return 'county_endures';
    }

    // Ch 4: General later tier evolution (后世层级变化 / 州 / 道 / 路 / 省 / 府 / 叠床)
    if (
      has(['层级', '后世', '叠床', '虚级', '两级', '三级', '四级', '中层', '州郡', '行省', '道府', '路府', '省府']) ||
      (has(['变化', '演进', '增生', '多出一层']) && has(['州', '道', '路', '省', '府', '县']))
    ) {
      return 'tier_evolution';
    }

    // Ch 2: Qin unification & prefecture-county system establishment
    if (has(['秦统一', '秦朝', '秦代', '秦', '废分封', '推行郡县', '郡县制', '收归中央', '统一', '分封'])) {
      return 'qin_unify';
    }

    // Institutional boundary / governance cost / distance decay / centralization dilemma
    if (
      has(['制度边界', '边界', '成本', '距离', '失真', '遥控', '收放', '两难', '鞭长莫及', '局限', '极限', '衰减', '管不住', '太远'])
    ) {
      return 'institution_boundary';
    }

    // Official dispatches / tax & census relays (文书 / 奏报 / 账册 / 赋税 / 户籍 / 政令)
    if (has(['文书', '奏报', '账册', '赋税', '户籍', '政令', '驿传', '上传下达', '公文', '考成', '上报', '下达', '信息'])) {
      return 'dispatch_relay';
    }

    // Explicit Seal & Appointment Edict (ONLY when copy actually speaks of seal / edict / appointment!)
    if (has(['印章', '官印', '印绶', '印信', '任命书', '任命', '诏书', '委任', '一纸', '盖印'])) {
      return 'seal_and_edict';
    }

    // Semantic fallbacks so transitional lines do NOT pile onto seal_and_edict
    if (has(['为什么', '真的', '可是', '然而', '代价', '难题', '？', '?'])) return 'institution_boundary';
    if (has(['县', '基层', '地方', '乡'])) return 'county_endures';
    return 'dispatch_relay';
  }

  // ---------------------------------------------------------------------------
  // Varied Editorial Typography Layouts (5 framings across 16 motifs)
  // ---------------------------------------------------------------------------
  const MOTIF_META = Object.freeze({
    seal_closeup: { layout: 'top_right', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    open_question: { layout: 'top_right', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    seal_and_edict: { layout: 'top_right', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    heirloom_desk: { layout: 'top_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    rotate_office: { layout: 'top_left', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    father_son_split: { layout: 'top_center', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    qin_unify: { layout: 'top_center', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    han_dual_track: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    kingdom_has_counties: { layout: 'top_right', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    inspector_to_governor: { layout: 'top_left', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    floor_renovation: { layout: 'top_center', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    tier_evolution: { layout: 'top_center', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    jimi_hereditary: { layout: 'sparse_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    below_county: { layout: 'sparse_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    flood_field_report: { layout: 'top_left', accent: PALETTE.water, wash: PALETTE.waterWash },
    dispatch_relay: { layout: 'top_left', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    county_endures: { layout: 'top_center', accent: PALETTE.bronze, wash: PALETTE.bronzeWash },
    signature_colophon: { layout: 'top_right', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
    muddy_footprints: { layout: 'sparse_left', accent: PALETTE.mud, wash: PALETTE.ochreWash },
    institution_boundary: { layout: 'sparse_right', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash },
  });

  function charWeight(ch) {
    if (!ch) return 0;
    if (/[A-Za-z0-9]/.test(ch)) return 0.56;
    if (/\s/.test(ch)) return 0.32;
    if (/[，。！？；：、（）【】《》「」『』“”]/.test(ch)) return 0.85;
    if (/[,.!?;:'"\-]/.test(ch)) return 0.45;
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

  function renderCopy(group, text, idx, total, motif, u) {
    const meta = MOTIF_META[motif] || { layout: 'top_center', accent: PALETTE.cinnabar, wash: PALETTE.cinnabarWash };
    const intro = easeOutCubic(clamp(u / 0.24, 0, 1));
    const dy = lerp(10, 0, intro);

    group.appendChild(svgEl('line', { x1: 96, y1: 72, x2: 1824, y2: 72, stroke: PALETTE.hairline, 'stroke-width': 1.4 }));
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
    let baseY = 158;
    let maxUnits = 24;
    let fontSize = 46;
    let barX = 96;
    let barY = 92;

    if (meta.layout === 'top_center') {
      anchor = 'middle';
      x = 960;
      baseY = 158;
      maxUnits = 26;
      fontSize = 46;
      barX = 930;
      barY = 90;
    } else if (meta.layout === 'top_left') {
      anchor = 'start';
      x = 96;
      baseY = 158;
      maxUnits = 22;
      fontSize = 46;
      barX = 96;
      barY = 92;
    } else if (meta.layout === 'top_right') {
      anchor = 'start';
      x = 1152;
      baseY = 198;
      maxUnits = 13.0;
      fontSize = 46;
      barX = 1152;
      barY = 128;
    } else if (meta.layout === 'sparse_left') {
      anchor = 'start';
      x = 104;
      baseY = 266;
      maxUnits = 12.6;
      fontSize = 44;
      barX = 104;
      barY = 200;
    } else if (meta.layout === 'sparse_right') {
      anchor = 'start';
      x = 1144;
      baseY = 266;
      maxUnits = 13.6;
      fontSize = 44;
      barX = 1144;
      barY = 200;
    }

    const lines = wrapLines(text, maxUnits);
    if (lines.length >= 3 && (meta.layout === 'top_center' || meta.layout === 'top_left')) {
      fontSize = 40;
    }

    tg.appendChild(svgEl('rect', { x: barX, y: barY, width: 60, height: 5, rx: 2.5, fill: meta.accent }));

    const step = Math.round(fontSize * 1.4);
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
            'stroke-width': 0.78,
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
  // 18 Distinct Historical Governance Motifs (ZERO maps, ZERO invented seal text,
  // ZERO fabricated empirical figures/dynasty stacks, every scene clearly marked 演绎)
  // ---------------------------------------------------------------------------
  function renderMotif(stage, motif, u, lineText) {
    const beat1 = easeInOutCubic(clamp((u - 0.04) / 0.42, 0, 1));
    const beat2 = easeInOutCubic(clamp((u - 0.44) / 0.44, 0, 1));

    if (motif === 'open_question' || motif === 'seal_closeup') {
      const prop = motif === 'seal_closeup';
      drawIllustrationTag(stage, 140, 162, prop ? '印信特写 · 演绎' : '设问 · 演绎');
      stage.appendChild(svgEl('circle', { cx: 555, cy: 505, r: 292, fill: MOTIF_META[motif].wash }));
      stage.appendChild(svgEl('circle', { cx: 555, cy: 505, r: 301, fill: 'none', stroke: MOTIF_META[motif].accent,
        'stroke-width': 3, 'stroke-dasharray': (1892 * easeOutCubic(u)) + ' 1900', transform: 'rotate(-90 555 505)' }));
      if (prop) drawBronzeSealObject(stage, 555, 552, 2.7, -82 * (1-beat1));
      else stage.appendChild(svgEl('text', { x: 555, y: 653, 'text-anchor':'middle', fill:PALETTE.cinnabarDark,
        'font-family':FONT_FAMILY, 'font-size':435, opacity:beat1 }, '？'));
      return;
    }
    if (motif === 'seal_and_edict') {
      const sx = 128;
      const sy = 186;
      const sw = 918;
      const sh = 614;
      stage.appendChild(svgEl('rect', { x: sx - 22, y: sy - 14, width: 28, height: sh + 28, rx: 10, fill: PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      stage.appendChild(svgEl('rect', { x: sx + sw - 6, y: sy - 14, width: 28, height: sh + 28, rx: 10, fill: PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      drawHandBox(stage, sx, sy, sw, sh, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 11 });
      drawIllustrationTag(stage, sx + 28, sy + 24, '任命书 · 演绎');

      for (let col = 0; col < 7; col++) {
        const cx = sx + sw - 92 - col * 92;
        stage.appendChild(svgEl('line', { x1: cx, y1: sy + 86, x2: cx, y2: sy + sh - 54, stroke: PALETTE.cinnabarLight, 'stroke-width': 1.4, opacity: 0.55 }));
        if (col < 5) {
          const strokeLen = col === 4 ? 220 : 340 - (col % 2) * 52;
          stage.appendChild(svgEl('rect', { x: cx - 34, y: sy + 104, width: 12, height: strokeLen, rx: 6, fill: PALETTE.inkSoft, opacity: 0.42 }));
          stage.appendChild(svgEl('rect', { x: cx - 54, y: sy + 104, width: 10, height: strokeLen * 0.72, rx: 5, fill: PALETTE.inkMuted, opacity: 0.34 }));
        }
      }

      const stampCx = sx + 178;
      const stampCy = sy + 448;
      stage.appendChild(svgEl('rect', { x: stampCx - 64, y: stampCy - 64, width: 128, height: 128, rx: 8, fill: 'none', stroke: PALETTE.hairline, 'stroke-width': 2, 'stroke-dasharray': '7 6' }));
      if (u >= 0.40) {
        drawGeometricStamp(stage, stampCx, stampCy, 108, { opacity: clamp((u - 0.40) / 0.16, 0, 1), color: PALETTE.cinnabar });
      }

      const dishX = 1488;
      const dishY = 678;
      stage.appendChild(svgEl('ellipse', { cx: dishX, cy: dishY + 14, rx: 82, ry: 34, fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 2.4 }));
      stage.appendChild(svgEl('ellipse', { cx: dishX, cy: dishY, rx: 66, ry: 24, fill: PALETTE.cinnabar, stroke: PALETTE.cinnabarDark, 'stroke-width': 2 }));
      drawIllustrationTag(stage, 1152, 742, '官印印信 · 演绎（无编造文字）');

      const restX = 1316;
      const restY = 584;
      const sealX = u < 0.46 ? lerp(restX, stampCx, beat1) : lerp(stampCx, restX, beat2);
      const sealY = u < 0.46 ? lerp(restY, stampCy - 18, beat1) : lerp(stampCy - 18, restY, beat2);
      const lift = Math.sin((u < 0.46 ? beat1 : beat2) * Math.PI) * 56;
      drawBronzeSealObject(stage, sealX, sealY, 1.05, lift);
    } else if (motif === 'heirloom_desk') {
      // Ch 1: Magistrate desk & heirloom contrast (private family box slides away; official desk & unlettered seal stay put!)
      const dx = 128;
      const dy = 212;
      const dw = 924;
      const dh = 576;
      drawHandBox(stage, dx, dy, dw, dh, { fill: '#E7D8C0', stroke: PALETTE.ink, strokeWidth: 3, seed: 15 });
      drawHatch(stage, dx + 18, dy + dh - 56, dw - 36, 40, 18, PALETTE.mud, 0.22);
      drawIllustrationTag(stage, dx + 28, dy + 24, '官署桌案 · 演绎');

      // Anchored public half on the left of the desk: bronze seal + blank official tally bolted in place
      drawHandBox(stage, dx + 56, dy + 112, 376, 372, { fill: PALETTE.bronzePale, stroke: PALETTE.bronze, strokeWidth: 2.6, seed: 16 });
      stage.appendChild(svgEl('text', { x: dx + 244, y: dy + 158, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, '留在桌上的公器'));
      drawBronzeSealObject(stage, dx + 226, dy + 314, 0.96, 0);
      stage.appendChild(svgEl('text', { x: dx + 244, y: dy + 448, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 600 }, '不能带走 · 不能传家'));

      // Private heirloom bundle on the right sliding away off the desk during Beat 1 -> Beat 2
      const packSlideX = lerp(0, 186, beat1) + lerp(0, 92, beat2);
      const packAlpha = lerp(1.0, 0.46, beat2);
      const pg = svgEl('g', { transform: `translate(${packSlideX.toFixed(1)}, 0)`, opacity: packAlpha.toFixed(3) });
      drawHandBox(pg, dx + 494, dy + 178, 326, 266, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.8, seed: 18 });
      // Crossed cloth wrap ribbon on heirloom box
      pg.appendChild(svgEl('line', { x1: dx + 657, y1: dy + 178, x2: dx + 657, y2: dy + 444, stroke: PALETTE.ochre, 'stroke-width': 6 }));
      pg.appendChild(svgEl('line', { x1: dx + 494, y1: dy + 311, x2: dx + 820, y2: dy + 311, stroke: PALETTE.ochre, 'stroke-width': 6 }));
      pg.appendChild(svgEl('circle', { cx: dx + 657, cy: dy + 311, r: 16, fill: PALETTE.cream, stroke: PALETTE.ochre, 'stroke-width': 3 }));
      pg.appendChild(svgEl('text', { x: dx + 657, y: dy + 412, 'text-anchor': 'middle', fill: PALETTE.mud, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '私家旧物'));
      stage.appendChild(pg);

      // Motion arrow showing private heirloom departing while desk stays behind
      stage.appendChild(svgEl('path', { d: `M ${dx + 462} ${dy + 312} L ${(dx + 462 + 120 * beat1).toFixed(1)} ${dy + 312}`, fill: 'none', stroke: PALETTE.cinnabar, 'stroke-width': 3.5, 'stroke-dasharray': '7 5' }));
      stage.appendChild(svgEl('text', { x: 1152, y: 746, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.25, 1).toFixed(3) }, '桌子与印信属公，非传家宝'));
    } else if (motif === 'rotate_office') {
      const oldX = 176;
      const newX = 1136;
      const cardY = 258;
      const cardW = 588;
      const cardH = 528;

      const oldG = svgEl('g', { opacity: lerp(1.0, 0.48, beat1).toFixed(3), transform: `translate(${lerp(0, -18, beat1).toFixed(1)}, 0)` });
      drawHandBox(oldG, oldX, cardY, cardW, cardH, { fill: PALETTE.paperDeep, stroke: PALETTE.inkSoft, strokeWidth: 2.4, seed: 21 });
      drawIllustrationTag(oldG, oldX + 26, cardY + 24, '前任简 · 演绎');
      for (let i = 0; i < 4; i++) {
        oldG.appendChild(svgEl('rect', { x: oldX + 54, y: cardY + 114 + i * 44, width: 320 - i * 32, height: 12, rx: 6, fill: PALETTE.inkMuted, opacity: 0.45 }));
      }
      drawGeometricStamp(oldG, oldX + 462, cardY + 394, 96, { opacity: lerp(0.85, 0.28, beat1), color: PALETTE.cinnabar, dash: '6 4' });
      stage.appendChild(oldG);

      const newG = svgEl('g', { opacity: lerp(0.55, 1.0, beat2).toFixed(3) });
      drawHandBox(newG, newX, cardY, cardW, cardH, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 3, seed: 24 });
      drawIllustrationTag(newG, newX + 26, cardY + 24, '新任简 · 演绎');
      for (let i = 0; i < 4; i++) {
        newG.appendChild(svgEl('rect', { x: newX + 54, y: cardY + 114 + i * 44, width: 340 - i * 26, height: 12, rx: 6, fill: PALETTE.bronze, opacity: 0.45 }));
      }
      if (beat2 > 0.35) {
        drawGeometricStamp(newG, newX + 462, cardY + 394, 96, { opacity: clamp((beat2 - 0.35) / 0.45, 0, 1), color: PALETTE.cinnabar });
      }
      stage.appendChild(newG);

      const pathT = easeInOutCubic(clamp((u - 0.14) / 0.64, 0, 1));
      const sx = lerp(oldX + 462, newX + 462, pathT);
      const lift = Math.sin(pathT * Math.PI) * 96;
      stage.appendChild(svgEl('path', { d: `M ${oldX + 462} ${cardY + 260} Q 960 ${cardY + 110} ${newX + 462} ${cardY + 260}`, fill: 'none', stroke: PALETTE.cinnabar, 'stroke-width': 3.2, 'stroke-dasharray': '8 7', opacity: (0.8 * pathT).toFixed(3) }));
      drawBronzeSealObject(stage, sx, cardY + 362, 0.92, lift);
      stage.appendChild(svgEl('text', { x: 960, y: 760, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '印信归公 · 官员轮换（演绎）'));
    } else if (motif === 'father_son_split') {
      // Ch 2: Contrast hereditary father->son line (crossed out) vs central appointment line
      drawHandBox(stage, 146, 232, 740, 566, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.6, seed: 26 });
      drawIllustrationTag(stage, 174, 258, '世袭旧法 · 演绎');
      drawHandBox(stage, 356, 336, 320, 108, { fill: PALETTE.cream, stroke: PALETTE.ochre, strokeWidth: 2.4, seed: 27 });
      stage.appendChild(svgEl('text', { x: 516, y: 400, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 32, 'font-weight': 700 }, '父辈封位'));
      stage.appendChild(svgEl('line', { x1: 516, y1: 444, x2: 516, y2: 598, stroke: PALETTE.ochre, 'stroke-width': 4, 'stroke-dasharray': '8 6' }));
      drawHandBox(stage, 356, 598, 320, 108, { fill: PALETTE.cream, stroke: PALETTE.ochre, strokeWidth: 2.4, seed: 28 });
      stage.appendChild(svgEl('text', { x: 516, y: 662, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 32, 'font-weight': 700 }, '子辈承袭'));

      // Decisive cinnabar cross cutting the hereditary link during Beat 1
      if (beat1 > 0.05) {
        const len = 84 * beat1;
        stage.appendChild(svgEl('line', { x1: 516 - len, y1: 520 - len * 0.55, x2: 516 + len, y2: 520 + len * 0.55, stroke: PALETTE.cinnabar, 'stroke-width': 7, 'stroke-linecap': 'round' }));
        stage.appendChild(svgEl('line', { x1: 516 + len, y1: 520 - len * 0.55, x2: 516 - len, y2: 520 + len * 0.55, stroke: PALETTE.cinnabar, 'stroke-width': 7, 'stroke-linecap': 'round' }));
      }

      // Right card: Central appointment direct drop during Beat 2
      drawHandBox(stage, 1034, 232, 740, 566, { fill: PALETTE.bronzePale, stroke: PALETTE.bronze, strokeWidth: 2.8, seed: 29 });
      drawIllustrationTag(stage, 1062, 258, '流官任免 · 演绎');
      drawGeometricStamp(stage, 1404, 386, 98, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('line', { x1: 1404, y1: 442, x2: 1404, y2: lerp(442, 598, beat2).toFixed(1), stroke: PALETTE.cinnabar, 'stroke-width': 5 }));
      const appG = svgEl('g', { opacity: clamp(0.3 + 0.7 * beat2, 0.3, 1).toFixed(3), transform: `translate(0, ${lerp(20, 0, beat2).toFixed(1)})` });
      drawHandBox(appG, 1214, 598, 380, 114, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.8, seed: 30 });
      appG.appendChild(svgEl('text', { x: 1404, y: 666, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '中枢任命 · 不传父子'));
      stage.appendChild(appG);
    } else if (motif === 'qin_unify') {
      drawHandBox(stage, 128, 220, 1664, 594, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 31 });
      drawIllustrationTag(stage, 158, 246, '结构演绎 · 非地图');

      const topCx = 960;
      const topCy = 312;
      drawGeometricStamp(stage, topCx, topCy, 92, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('text', { x: topCx, y: topCy + 76, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '中央权责'));

      const scattered = [
        { x: 260, y: 410, rot: -14, w: 196, h: 78 },
        { x: 590, y: 492, rot: 11, w: 170, h: 86 },
        { x: 1320, y: 404, rot: 16, w: 204, h: 76 },
        { x: 350, y: 660, rot: 9, w: 184, h: 74 },
        { x: 960, y: 618, rot: -8, w: 190, h: 84 },
        { x: 1470, y: 648, rot: -13, w: 174, h: 78 },
      ];
      const aligned = [
        { x: 520, y: 486, rot: 0, w: 240, h: 72, tier: '中层直属' },
        { x: 960, y: 486, rot: 0, w: 240, h: 72, tier: '中层直属' },
        { x: 1400, y: 486, rot: 0, w: 240, h: 72, tier: '中层直属' },
        { x: 520, y: 664, rot: 0, w: 220, h: 72, tier: '基层县' },
        { x: 960, y: 664, rot: 0, w: 220, h: 72, tier: '基层县' },
        { x: 1400, y: 664, rot: 0, w: 220, h: 72, tier: '基层县' },
      ];

      if (beat2 > 0.04) {
        const lineA = beat2;
        stage.appendChild(svgEl('line', { x1: topCx, y1: topCy + 84, x2: topCx, y2: 432, stroke: PALETTE.cinnabar, 'stroke-width': 3.5, opacity: lineA.toFixed(3) }));
        stage.appendChild(svgEl('line', { x1: 520, y1: 432, x2: 1400, y2: 432, stroke: PALETTE.cinnabar, 'stroke-width': 3.5, opacity: lineA.toFixed(3) }));
        for (const colX of [520, 960, 1400]) {
          stage.appendChild(svgEl('line', { x1: colX, y1: 432, x2: colX, y2: lerp(432, 628, lineA).toFixed(1), stroke: PALETTE.bronze, 'stroke-width': 3.2, opacity: lineA.toFixed(3) }));
        }
      }

      for (let i = 0; i < 6; i++) {
        const a = scattered[i];
        const b = aligned[i];
        const cx = lerp(a.x, b.x, beat1);
        const cy = lerp(a.y, b.y, beat1);
        const rot = lerp(a.rot, 0, beat1);
        const w = lerp(a.w, b.w, beat1);
        const h = lerp(a.h, b.h, beat1);
        const isCounty = i >= 3;
        const g = svgEl('g', { transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot.toFixed(1)})` });
        drawHandBox(g, -w / 2, -h / 2, w, h, {
          fill: beat1 > 0.5 ? (isCounty ? PALETTE.bronzeWash : PALETTE.cinnabarWash) : PALETTE.ochreWash,
          stroke: beat1 > 0.5 ? (isCounty ? PALETTE.bronze : PALETTE.cinnabar) : PALETTE.ochre,
          strokeWidth: 2.5,
          seed: 33 + i,
        });
        g.appendChild(svgEl('text', { x: 0, y: 9, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700, opacity: clamp(beat1 * 1.4, 0.35, 1).toFixed(3) }, beat1 > 0.5 ? b.tier : '旧封牌'));
        stage.appendChild(g);
      }
    } else if (motif === 'han_dual_track') {
      const splitMode = lineText.indexOf('推恩') !== -1 || lineText.indexOf('削藩') !== -1 || lineText.indexOf('收束') !== -1;
      drawGeometricStamp(stage, 960, 266, 76, { solid: true, color: PALETTE.cinnabar });
      drawIllustrationTag(stage, 1612, 234, '双轨结构 · 演绎');

      const leftW = lerp(700, splitMode ? 760 : 700, beat2);
      drawHandBox(stage, 136, 336, leftW, 474, { fill: PALETTE.bronzePale, stroke: PALETTE.bronze, strokeWidth: 2.8, seed: 41 });
      stage.appendChild(svgEl('text', { x: 136 + leftW / 2, y: 392, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '直属郡县轨'));
      stage.appendChild(svgEl('path', { d: `M 920 266 L ${136 + leftW / 2} 266 L ${136 + leftW / 2} 336`, fill: 'none', stroke: PALETTE.cinnabar, 'stroke-width': 4 }));

      for (let i = 0; i < 3; i++) {
        const bx = 188 + i * 212;
        const a = clamp(beat1 * 1.4 - i * 0.14, 0, 1);
        stage.appendChild(svgEl('line', { x1: 136 + leftW / 2, y1: 418, x2: bx + 84, y2: 492, stroke: PALETTE.bronze, 'stroke-width': 2.5, opacity: a.toFixed(3) }));
        drawHandBox(stage, bx, 492, 168, 224, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.4, seed: 43 + i });
        stage.appendChild(svgEl('text', { x: bx + 84, y: 612, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, '直属县'));
      }

      const rightX = 1044;
      const rightW = 740;
      stage.appendChild(svgEl('path', { d: 'M 1000 266 L 1414 266 L 1414 336', fill: 'none', stroke: PALETTE.ochre, 'stroke-width': 3.2, 'stroke-dasharray': '9 7' }));

      if (splitMode && beat2 > 0.05) {
        const gap = 36 * beat2;
        const subW = (rightW - gap * 2) / 3;
        for (let i = 0; i < 3; i++) {
          const sx = rightX + i * (subW + gap);
          const g = svgEl('g', { opacity: lerp(1.0, 0.72, beat2).toFixed(3) });
          drawHandBox(g, sx, 386 + 34 * beat2, subW, 384 - 44 * beat2, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.4, seed: 48 + i });
          drawGeometricStamp(g, sx + subW / 2, 540, 56, { color: PALETTE.ochre, opacity: 0.75 });
          g.appendChild(svgEl('text', { x: sx + subW / 2, y: 660, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '拆分小封'));
          stage.appendChild(g);
        }
      } else {
        const rg = svgEl('g', { opacity: clamp(0.28 + 0.72 * beat2, 0.28, 1).toFixed(3), transform: `translate(0, ${lerp(24, 0, beat2).toFixed(1)})` });
        drawHandBox(rg, rightX, 336, rightW, 474, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 3.6, seed: 47 });
        drawHatch(rg, rightX + 16, 352, rightW - 32, 442, 22, PALETTE.ochre, 0.14);
        rg.appendChild(svgEl('text', { x: rightX + rightW / 2, y: 392, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '诸侯封国轨'));
        drawHandBox(rg, rightX + 140, 444, rightW - 280, 294, { fill: PALETTE.cream, stroke: PALETTE.ochre, strokeWidth: 2.8, seed: 49 });
        drawGeometricStamp(rg, rightX + rightW / 2, 566, lerp(64, 102, beat2), { color: PALETTE.ochre, opacity: clamp(beat2 * 1.3, 0.2, 1) });
        rg.appendChild(svgEl('text', { x: rightX + rightW / 2, y: 688, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 600 }, '自成一体 · 虚线牵制'));
        stage.appendChild(rg);
      }

      if (!splitMode && beat2 > 0.05) {
        const tg = svgEl('g', { opacity: beat2.toFixed(3) });
        tg.appendChild(svgEl('line', { x1: 866, y1: 572, x2: 1014, y2: 572, stroke: PALETTE.cinnabar, 'stroke-width': 4, 'stroke-dasharray': '7 5' }));
        tg.appendChild(svgEl('rect', { x: 890, y: 548, width: 100, height: 46, rx: 23, fill: PALETTE.cinnabarWash, stroke: PALETTE.cinnabar, 'stroke-width': 2 }));
        tg.appendChild(svgEl('text', { x: 940, y: 579, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '并行'));
        stage.appendChild(tg);
      }
    } else if (motif === 'kingdom_has_counties') {
      // Ch 3: Cutaway view inside a feudal kingdom revealing neat bronze-pine '县' blocks operating inside it!
      const kx = 136;
      const ky = 196;
      const kw = 918;
      const kh = 602;
      drawHandBox(stage, kx, ky, kw, kh, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 3.6, seed: 50 });
      drawIllustrationTag(stage, kx + 28, ky + 24, '王国内部 · 演绎');
      stage.appendChild(svgEl('text', { x: kx + kw / 2, y: ky + 88, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 32, 'font-weight': 700 }, '诸侯封国框架'));

      // Outer shell peels slightly open during Beat 1 to expose the county grid underneath
      const innerH = lerp(120, 412, beat1);
      drawHandBox(stage, kx + 62, ky + 132, kw - 124, innerH, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.8, seed: 53 });
      if (innerH > 220) {
        const counties = ['国内设县', '国内设县', '国内设县', '国内设县'];
        for (let i = 0; i < 4; i++) {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const a = clamp(beat2 * 1.4 - i * 0.14, 0.15, 1);
          const cx = kx + 114 + col * 366;
          const cy = ky + 178 + row * 172;
          const cg = svgEl('g', { opacity: a.toFixed(3), transform: `translate(0, ${lerp(18, 0, a).toFixed(1)})` });
          drawHandBox(cg, cx, cy, 326, 132, { fill: PALETTE.bronzePale, stroke: PALETTE.bronze, strokeWidth: 2.4, shadow: false, seed: 54 + i });
          cg.appendChild(svgEl('text', { x: cx + 163, y: cy + 76, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, counties[i]));
          stage.appendChild(cg);
        }
      }
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.3, 0.25, 1).toFixed(3) }, '外有封国壳 · 内仍是县'));
    } else if (motif === 'inspector_to_governor') {
      // Ch 4: Zhou evolving from floating dashed inspector beside the rail -> solid administrative tier locked INTO the spine!
      drawHandBox(stage, 146, 232, 1628, 574, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 57 });
      drawIllustrationTag(stage, 174, 258, '职权转变 · 演绎');

      const axisX = 760;
      drawGeometricStamp(stage, axisX, 320, 74, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('line', { x1: axisX, y1: 364, x2: axisX, y2: 676, stroke: PALETTE.bronze, 'stroke-width': 4 }));
      drawHandBox(stage, axisX - 160, 676, 320, 86, { fill: PALETTE.bronze, stroke: PALETTE.ink, strokeWidth: 2.6, shadow: false, seed: 58 });
      stage.appendChild(svgEl('text', { x: axisX, y: 730, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '地方郡县'));

      // Inspector node starts floating to the right (dashed, Beat 1) -> slides LEFT to lock onto axisX as solid cinnabar tier (Beat 2)
      const insX = lerp(1280, axisX, beat2);
      const insY = 516;
      const isSolid = beat2 > 0.55;
      // Dashed observation beam when floating on the right
      if (!isSolid) {
        stage.appendChild(svgEl('line', { x1: insX - 150, y1: insY, x2: axisX + 12, y2: insY, stroke: PALETTE.ochre, 'stroke-width': 3, 'stroke-dasharray': '7 6', opacity: (1 - beat2).toFixed(3) }));
      }
      drawHandBox(stage, insX - 156, insY - 56, 312, 112, {
        fill: isSolid ? PALETTE.cinnabarWash : PALETTE.ochreWash,
        stroke: isSolid ? PALETTE.cinnabar : PALETTE.ochre,
        strokeWidth: isSolid ? 3.2 : 2.4,
        dash: isSolid ? undefined : '8 6',
        seed: 59,
      });
      stage.appendChild(
        svgEl('text', { x: insX.toFixed(1), y: insY + 10, 'text-anchor': 'middle', fill: isSolid ? PALETTE.cinnabarDark : PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, isSolid ? '州：行政实级' : '州：巡查监察')
      );
      stage.appendChild(svgEl('text', { x: 1380, y: 726, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700, opacity: clamp(beat1 * 1.2, 0.3, 1).toFixed(3) }, isSolid ? '嵌入统属主链' : '原本旁侧巡察'));
    } else if (motif === 'floor_renovation') {
      // Ch 4: Sui abolishing commanderies & "upstairs renovation while ground floor (县) never moves"
      drawHandBox(stage, 168, 224, 1584, 588, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 60 });
      drawIllustrationTag(stage, 194, 246, '楼上装修 · 演绎');

      // Rock-solid ground floor: 基层「县」
      const baseX = 340;
      const baseW = 1240;
      drawHandBox(stage, baseX, 624, baseW, 146, { fill: PALETTE.bronze, stroke: PALETTE.ink, strokeWidth: 3.2, seed: 62 });
      stage.appendChild(svgEl('text', { x: 960, y: 710, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700 }, '一楼地基：县（稳固不动）'));

      // Upstairs floor actively renovating / removing middle commandery partition!
      const upY = 312;
      const upH = 296;
      drawHandBox(stage, baseX + 40, upY, baseW - 80, upH, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.6, dash: '10 7', shadow: false, seed: 65 });
      stage.appendChild(svgEl('text', { x: 960, y: upY + 46, 'text-anchor': 'middle', fill: PALETTE.mud, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '楼上结构：拆改合并（撤旧级 / 换新框）'));

      // Middle partition ("旧郡层") fading & lifting out during Beat 1 -> merged unified upper beam settling during Beat 2
      const oldAlpha = clamp(1 - beat1 * 1.2, 0, 1);
      if (oldAlpha > 0.02) {
        const lift = -46 * beat1;
        const og = svgEl('g', { opacity: oldAlpha.toFixed(3), transform: `translate(0, ${lift.toFixed(1)})` });
        drawHandBox(og, 460, 444, 1000, 74, { fill: PALETTE.cinnabarWash, stroke: PALETTE.cinnabar, strokeWidth: 2.4, dash: '7 5', shadow: false, seed: 66 });
        og.appendChild(svgEl('text', { x: 960, y: 490, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '裁撤旧中层'));
        stage.appendChild(og);
      }

      // Renovated upper blocks sliding neatly into place during Beat 2
      const newY = lerp(346, 404, beat2);
      const ng = svgEl('g', { opacity: clamp(0.2 + 0.8 * beat2, 0.2, 1).toFixed(3) });
      drawHandBox(ng, 456, newY, 470, 152, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.6, shadow: false, seed: 67 });
      drawHandBox(ng, 994, newY, 470, 152, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.6, shadow: false, seed: 69 });
      ng.appendChild(svgEl('text', { x: 691, y: newY + 86, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '归并新上层'));
      ng.appendChild(svgEl('text', { x: 1229, y: newY + 86, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '直连楼下县'));
      stage.appendChild(ng);
    } else if (motif === 'tier_evolution') {
      drawHandBox(stage, 168, 220, 1584, 594, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 51 });
      drawIllustrationTag(stage, 194, 240, '层级演进 · 演绎');

      const cols = [
        { cx: 472, title: '较简层级', mids: 1, alpha: clamp(beat1 * 1.5, 0.25, 1) },
        { cx: 960, title: '增设中层', mids: 2, alpha: clamp(beat1 * 1.4 - 0.2, 0.15, 1) },
        { cx: 1448, title: '中层叠厚', mids: 3, alpha: clamp(beat2 * 1.35, 0.12, 1) },
      ];

      drawHandBox(stage, 260, 692, 1400, 86, { fill: PALETTE.bronze, stroke: PALETTE.ink, strokeWidth: 2.8, shadow: false, seed: 52 });
      stage.appendChild(svgEl('text', { x: 960, y: 746, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '基层「县」—— 长期延续'));

      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        const cg = svgEl('g', { opacity: col.alpha.toFixed(3) });
        drawGeometricStamp(cg, col.cx, 332, 60, { solid: true, color: PALETTE.cinnabar });
        cg.appendChild(svgEl('text', { x: col.cx, y: 286, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, col.title));
        cg.appendChild(svgEl('line', { x1: col.cx, y1: 368, x2: col.cx, y2: 692, stroke: PALETTE.inkSoft, 'stroke-width': 2.8, 'stroke-dasharray': '6 5' }));

        const zoneTop = 414;
        const zoneH = 248;
        const slotH = Math.min(72, Math.floor((zoneH - (col.mids - 1) * 16) / col.mids));
        const startY = zoneTop + (zoneH - (col.mids * slotH + (col.mids - 1) * 16)) / 2;
        for (let m = 0; m < col.mids; m++) {
          const my = startY + m * (slotH + 16);
          drawHandBox(cg, col.cx - 126, my, 252, slotH, {
            fill: m === 0 ? PALETTE.ochreWash : m === 1 ? PALETTE.cinnabarWash : PALETTE.paperDeep,
            stroke: m === 0 ? PALETTE.ochre : PALETTE.cinnabar,
            strokeWidth: 2.2,
            shadow: false,
            seed: 55 + c * 4 + m,
          });
          cg.appendChild(svgEl('text', { x: col.cx, y: my + slotH / 2 + 8, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 21, 'font-weight': 700 }, '中间层级'));
        }
        const pulseY = lerp(374, 678, c === 0 ? beat1 : c === 1 ? clamp(beat1 * 0.6 + beat2 * 0.4, 0, 1) : beat2);
        cg.appendChild(svgEl('circle', { cx: col.cx - 146, cy: pulseY.toFixed(1), r: 9, fill: PALETTE.cinnabar }));
        stage.appendChild(cg);
      }
    } else if (motif === 'jimi_hereditary') {
      // Introduce the frontier setting before revealing the inheritance exception.
      if (/羁縻州/.test(lineText) && !/世袭|承袭|首领/.test(lineText)) {
        drawIllustrationTag(stage, 128, 178, '边地传令 · 演绎');
        const route = 'M 192 629 C 342 384 547 736 919 384';
        for (let k = 0; k < 3; k++) {
          const y = 395 + k * 112;
          stage.appendChild(svgEl('path', {
            d: `M 110 ${y} L 286 ${y-94} L 350 ${y-66} L 532 ${y-160} L 700 ${y-65} L 816 ${y-110} L 1050 ${y-6} V 774 H 110 Z`,
            fill: PALETTE.bronze, opacity: 0.08 + k*0.06
          }));
        }
        const trace = svgEl('path', {d:route, fill:'none', stroke:PALETTE.cinnabar,
          'stroke-width':5, pathLength:100, 'stroke-dasharray':(100*easeInOutCubic(clamp(u/0.84,0,1)))+' 101'});
        stage.appendChild(trace);
        drawGeometricStamp(stage, 192, 629, 84, {solid:true,color:PALETTE.cinnabar});
        const tip=trace.getPointAtLength(trace.getTotalLength()*easeInOutCubic(clamp(u/0.84,0,1)));
        stage.appendChild(svgEl('circle',{cx:tip.x,cy:tip.y,r:13,fill:PALETTE.cinnabarDark}));
        for (const [x,y,label] of [[192,741,'朝廷'],[919,316,'羁縻州']]) {
          stage.appendChild(svgEl('text', {x,y,'text-anchor':'middle','font-family':FONT_FAMILY,
            'font-size':40,'font-weight':700,fill:PALETTE.ink,opacity:x===192?1:beat2},label));
        }
        return;
      }
      // Ch 5: Frontier Jimi prefecture — flexible ribbon from center to autonomous outer enclave where local chieftains inherit internally!
      drawIllustrationTag(stage, 128, 178, '羁縻制度 · 演绎');

      // Left central seal + flexible wavy ribbon (not a rigid straight rod!)
      drawGeometricStamp(stage, 242, 496, 98, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('text', { x: 242, y: 586, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '朝廷授职'));

      // Flexible curved dotted ribbon connecting center -> outer enclave during Beat 1
      const ribEndX = lerp(310, 520, beat1);
      stage.appendChild(
        svgEl('path', {
          d: `M 304 496 Q 412 432 ${ribEndX.toFixed(1)} 496`,
          fill: 'none',
          stroke: PALETTE.ochre,
          'stroke-width': 5,
          'stroke-dasharray': '10 7',
        })
      );

      // Outer flexible frontier enclave
      const ex = 524;
      const ey = 256;
      const ew = 556;
      const eh = 522;
      drawHandBox(stage, ex, ey, ew, eh, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 3.2, dash: '10 6', seed: 70 });
      stage.appendChild(svgEl('text', { x: ex + ew / 2, y: ey + 56, 'text-anchor': 'middle', fill: PALETTE.mud, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '羁縻州（柔性统属）'));

      // Internal hereditary chain of local chieftains lighting up across Beat 2
      const gens = ['当地首领', '子孙承袭'];
      for (let i = 0; i < 2; i++) {
        const gy = ey + 116 + i * 214;
        const a = i === 0 ? clamp(beat1 * 1.4, 0.3, 1) : clamp(beat2 * 1.4, 0.15, 1);
        const gg = svgEl('g', { opacity: a.toFixed(3), transform: `translate(0, ${lerp(18, 0, a).toFixed(1)})` });
        drawHandBox(gg, ex + 104, gy, 348, 128, { fill: PALETTE.cream, stroke: PALETTE.ochre, strokeWidth: 2.6, seed: 72 + i });
        gg.appendChild(svgEl('text', { x: ex + ew / 2, y: gy + 74, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, gens[i]));
        stage.appendChild(gg);
      }
      // Solid internal inheritance arrow (contrast with inland non-hereditary officials)
      stage.appendChild(svgEl('line', { x1: ex + ew / 2, y1: ey + 244, x2: ex + ew / 2, y2: lerp(ey + 244, ey + 330, beat2).toFixed(1), stroke: PALETTE.ochre, 'stroke-width': 5 }));
      stage.appendChild(svgEl('text', { x: 1144, y: 604, fill: PALETTE.mud, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700, opacity: beat2.toFixed(3) }, '区别于内地流官：内部可世袭'));
    } else if (motif === 'below_county') {
      const bx = 688;
      const bw = 1116;
      const lineY = 476;
      drawHandBox(stage, bx, 160, bw, 654, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 61 });
      drawIllustrationTag(stage, bx + 28, 184, '治理界面 · 演绎');

      stage.appendChild(svgEl('rect', { x: bx + 16, y: 230, width: bw - 32, height: lineY - 238, rx: 12, fill: PALETTE.bronzePale, opacity: 0.72 }));
      stage.appendChild(svgEl('text', { x: bx + 48, y: 274, fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '县级官署（正式建制）'));

      for (let i = 0; i < 4; i++) {
        drawHandBox(stage, bx + 64 + i * 168, 304, 128, 134, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.2, shadow: false, seed: 63 + i });
        stage.appendChild(svgEl('rect', { x: bx + 92 + i * 168, y: 336, width: 72, height: 10, rx: 5, fill: PALETTE.bronze, opacity: 0.45 }));
        stage.appendChild(svgEl('rect', { x: bx + 92 + i * 168, y: 364, width: 54, height: 10, rx: 5, fill: PALETTE.bronze, opacity: 0.35 }));
      }
      drawGeometricStamp(stage, bx + bw - 148, 368, 84, { color: PALETTE.cinnabar });

      stage.appendChild(svgEl('line', { x1: bx + 16, y1: lineY, x2: bx + bw - 16, y2: lineY, stroke: PALETTE.bronzeDark, 'stroke-width': 6 }));
      const gateX = bx + bw * 0.48;
      stage.appendChild(svgEl('circle', { cx: gateX, cy: lineY, r: 16, fill: PALETTE.cinnabar, stroke: PALETTE.cream, 'stroke-width': 4 }));

      const slipY = lerp(346, lineY - 34, beat1);
      drawHandBox(stage, gateX - 66, slipY, 132, 42, { fill: PALETTE.cinnabarWash, stroke: PALETTE.cinnabar, strokeWidth: 2.2, shadow: false, seed: 68 });
      stage.appendChild(svgEl('text', { x: gateX, y: slipY + 28, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 20, 'font-weight': 700 }, '官文·演绎'));

      stage.appendChild(svgEl('rect', { x: bx + 16, y: lineY + 12, width: bw - 32, height: 800 - lineY - 22, rx: 12, fill: PALETTE.ochreWash, opacity: 0.52 }));
      stage.appendChild(svgEl('text', { x: bx + 48, y: lineY + 54, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '县以下：消息从哪里来？'));

      const nodes = [
        { x: gateX - 310, y: 636, r: 44, label: '乡里' },
        { x: gateX - 110, y: 704, r: 48, label: '乡邻' },
        { x: gateX + 128, y: 626, r: 46, label: '农户' },
        { x: gateX + 344, y: 702, r: 44, label: '田间' },
      ];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const reach = clamp(beat2 * 1.45 - i * 0.12, 0, 1);
        stage.appendChild(svgEl('path', { d: `M ${gateX} ${lineY + 16} Q ${(gateX + n.x) / 2} ${(lineY + n.y) / 2 - 22} ${n.x} ${n.y}`, fill: 'none', stroke: PALETTE.ochre, 'stroke-width': 3.2, 'stroke-dasharray': '7 5', opacity: (0.25 + 0.75 * reach).toFixed(3) }));
        if (i < nodes.length - 1) {
          stage.appendChild(svgEl('line', { x1: n.x, y1: n.y, x2: nodes[i + 1].x, y2: nodes[i + 1].y, stroke: PALETTE.ochre, 'stroke-width': 2, opacity: (0.45 * reach).toFixed(3) }));
        }
        stage.appendChild(svgEl('circle', { cx: n.x, cy: n.y, r: (n.r * (0.88 + 0.12 * reach)).toFixed(1), fill: reach > 0.35 ? PALETTE.cream : PALETTE.paperDeep, stroke: PALETTE.ochre, 'stroke-width': 2.8 }));
        stage.appendChild(svgEl('text', { x: n.x, y: n.y + 9, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, n.label));
      }
    } else if (motif === 'flood_field_report') {
      // Ch 6: Hypothetical flood breaching earthen field ridges (田埂) + damage report carried to county office!
      drawHandBox(stage, 124, 232, 1672, 578, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 91 });
      drawIllustrationTag(stage, 154, 256, '假想洪水田埂 · 演绎');

      // Left-center terraced paddy field plots with hand-drawn earthen ridges (田埂)
      const fx = 186;
      const fy = 334;
      const plotW = 264;
      const plotH = 186;
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          const px = fx + c * (plotW + 26);
          const py = fy + r * (plotH + 26);
          const flooded = (r === 1 && c <= 1) || (r === 0 && c === 0);
          const waterLevel = flooded ? clamp(beat1 * 1.4 - c * 0.22, 0, 1) : 0;
          // Dry field soil
          drawHandBox(stage, px, py, plotW, plotH, { fill: PALETTE.ochreWash, stroke: PALETTE.mud, strokeWidth: 3.4, shadow: false, seed: 92 + r * 3 + c });
          // Rising floodwater fill + hand-drawn wave crests on flooded cells
          if (waterLevel > 0.04) {
            const wh = plotH * waterLevel;
            stage.appendChild(svgEl('rect', { x: px + 4, y: (py + plotH - wh + 4).toFixed(1), width: plotW - 8, height: Math.max(0, wh - 8).toFixed(1), rx: 6, fill: PALETTE.waterWash, opacity: 0.92 }));
            for (let w = 0; w < 2; w++) {
              const wy = py + plotH - wh * (0.35 + w * 0.35);
              stage.appendChild(svgEl('path', { d: `M ${px + 24} ${wy.toFixed(1)} Q ${px + 84} ${(wy - 14).toFixed(1)} ${px + 134} ${wy.toFixed(1)} T ${px + plotW - 24} ${wy.toFixed(1)}`, fill: 'none', stroke: PALETTE.water, 'stroke-width': 3.5, 'stroke-linecap': 'round' }));
            }
          }
        }
      }

      // Breached earthen ridge (田埂缺口) highlighted in Beat 1
      const breachX = fx + plotW + 13;
      const breachY = fy + plotH + 92;
      stage.appendChild(svgEl('path', { d: `M ${breachX - 24} ${breachY} Q ${breachX} ${breachY - 18} ${breachX + 26} ${breachY}`, fill: 'none', stroke: PALETTE.water, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: beat1.toFixed(3) }));
      stage.appendChild(svgEl('text', { x: fx + plotW + 144, y: fy + plotH * 2 + 56, 'text-anchor': 'middle', fill: PALETTE.water, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '田埂受淹缺口（假想示意）'));

      // Right side: County office gate receiving the damage report (报损文书) during Beat 2
      const offX = 1434;
      const offY = 398;
      drawHandBox(stage, offX, offY, 304, 294, { fill: PALETTE.bronzePale, stroke: PALETTE.bronze, strokeWidth: 2.8, seed: 98 });
      drawGeometricStamp(stage, offX + 152, offY + 114, 76, { color: PALETTE.cinnabar });
      stage.appendChild(svgEl('text', { x: offX + 152, y: offY + 236, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '县署核验'));

      // Moving bamboo damage-report slip traveling from the village ridge to county office during Beat 2
      const repX = lerp(1044, 1346, beat2);
      const repY = lerp(586, 538, beat2) - Math.sin(beat2 * Math.PI) * 34;
      stage.appendChild(svgEl('path', { d: 'M 1030 586 Q 1230 486 1424 544', fill: 'none', stroke: PALETTE.cinnabar, 'stroke-width': 3.2, 'stroke-dasharray': '8 6', opacity: beat2.toFixed(3) }));
      const rg = svgEl('g', { opacity: clamp(beat2 * 1.4, 0.2, 1).toFixed(3) });
      drawHandBox(rg, repX - 96, repY - 36, 192, 72, { fill: PALETTE.cinnabarWash, stroke: PALETTE.cinnabar, strokeWidth: 2.4, shadow: false, seed: 99 });
      rg.appendChild(svgEl('text', { x: repX.toFixed(1), y: (repY + 8).toFixed(1), 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '乡里报损·演绎'));
      stage.appendChild(rg);
    } else if (motif === 'dispatch_relay') {
      drawHandBox(stage, 128, 248, 1664, 548, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 71 });
      drawIllustrationTag(stage, 158, 274, '文书往返 · 演绎');

      drawHandBox(stage, 184, 356, 232, 344, { fill: PALETTE.cinnabarWash, stroke: PALETTE.cinnabar, strokeWidth: 2.6, seed: 72 });
      drawGeometricStamp(stage, 300, 492, 92, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('text', { x: 300, y: 636, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '中央中枢'));

      drawHandBox(stage, 1504, 356, 232, 344, { fill: PALETTE.bronzeWash, stroke: PALETTE.bronze, strokeWidth: 2.6, seed: 73 });
      drawHandBox(stage, 1564, 444, 112, 112, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.6, shadow: false, seed: 74 });
      stage.appendChild(svgEl('text', { x: 1620, y: 636, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '地方县署'));

      const topY = 446;
      const botY = 608;
      stage.appendChild(svgEl('line', { x1: 426, y1: topY, x2: 1494, y2: topY, stroke: PALETTE.cinnabarLight, 'stroke-width': 3.5, 'stroke-dasharray': '10 8' }));
      stage.appendChild(svgEl('line', { x1: 426, y1: botY, x2: 1494, y2: botY, stroke: PALETTE.bronze, 'stroke-width': 3.5, 'stroke-dasharray': '10 8' }));

      const downX = lerp(474, 1384, easeInOutCubic(clamp((u - 0.06) / 0.78, 0, 1)));
      const upX = lerp(1384, 474, easeInOutCubic(clamp((u - 0.14) / 0.74, 0, 1)));

      for (let i = 0; i < 4; i++) {
        const px = 636 + i * 216;
        stage.appendChild(svgEl('circle', { cx: px, cy: topY, r: 9, fill: downX >= px ? PALETTE.cinnabar : PALETTE.paperDeep, stroke: PALETTE.cinnabar, 'stroke-width': 2 }));
        stage.appendChild(svgEl('circle', { cx: px, cy: botY, r: 9, fill: upX <= px ? PALETTE.bronze : PALETTE.paperDeep, stroke: PALETTE.bronze, 'stroke-width': 2 }));
      }

      drawHandBox(stage, downX - 84, topY - 34, 168, 68, { fill: PALETTE.cinnabar, stroke: PALETTE.ink, strokeWidth: 2.2, shadow: false, seed: 76 });
      stage.appendChild(svgEl('text', { x: downX.toFixed(1), y: topY + 8, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '政令下行 →'));

      drawHandBox(stage, upX - 84, botY - 34, 168, 68, { fill: PALETTE.bronze, stroke: PALETTE.ink, strokeWidth: 2.2, shadow: false, seed: 77 });
      stage.appendChild(svgEl('text', { x: upX.toFixed(1), y: botY + 8, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '← 账册上行'));
    } else if (motif === 'county_endures') {
      // Ch 7: Long horizontal foundation showing upper eras changing & fading while the base '县' beam runs unbroken across time!
      drawHandBox(stage, 136, 224, 1648, 588, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 101 });
      drawIllustrationTag(stage, 164, 248, '县制延续 · 演绎');

      // Shifting upper era canopies fading/moving overhead (no fixed dynasty names or fabricated years)
      const eras = [
        { x: 240, w: 300, label: '更迭上层' },
        { x: 630, w: 340, label: '改制上层' },
        { x: 1060, w: 280, label: '重划上层' },
        { x: 1420, w: 260, label: '新设上层' },
      ];
      for (let i = 0; i < eras.length; i++) {
        const e = eras[i];
        const wave = clamp(beat1 * 1.4 - i * 0.16, 0, 1);
        const fadeOut = i < 3 ? lerp(0.85, 0.34, beat2) : lerp(0.3, 0.92, beat2);
        const g = svgEl('g', { opacity: (wave * fadeOut).toFixed(3), transform: `translate(0, ${lerp(24, 0, wave).toFixed(1)})` });
        drawHandBox(g, e.x, 326 + (i % 2) * 32, e.w, 128, { fill: i % 2 === 0 ? PALETTE.ochreWash : PALETTE.cinnabarWash, stroke: i % 2 === 0 ? PALETTE.ochre : PALETTE.cinnabar, strokeWidth: 2.2, dash: '7 5', shadow: false, seed: 102 + i });
        g.appendChild(svgEl('text', { x: e.x + e.w / 2, y: 398 + (i % 2) * 32, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, e.label));
        stage.appendChild(g);
      }

      // Unbroken horizontal bronze foundation bar growing steadily across the entire timeline!
      const barW = lerp(340, 1460, easeInOutCubic(clamp((u - 0.08) / 0.78, 0, 1)));
      drawHandBox(stage, 230, 616, barW, 124, { fill: PALETTE.bronze, stroke: PALETTE.ink, strokeWidth: 3.2, shadow: false, seed: 109 });
      stage.appendChild(svgEl('text', { x: 230 + Math.min(barW / 2, 730), y: 690, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700 }, '基层「县」持续延续至今'));
    } else if (motif === 'signature_colophon') {
      // Ch 7: Tight close-up of the lower-left colophon / signature corner of a paper document with vermilion bracket & geometric seal
      const px = 148;
      const py = 178;
      const pw = 886;
      const ph = 626;
      drawHandBox(stage, px, py, pw, ph, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 111 });
      drawIllustrationTag(stage, px + 28, py + 24, '文书落款 · 演绎');

      // Body text strokes finishing neatly at top-right of the corner page
      for (let i = 0; i < 4; i++) {
        stage.appendChild(svgEl('rect', { x: px + 112, y: py + 118 + i * 54, width: 650 - i * 68, height: 14, rx: 7, fill: PALETTE.hairline }));
      }

      // Highlighted colophon / signature line at lower-right corner of the page
      const colY = py + 432;
      const hlW = 486 * beat1;
      stage.appendChild(svgEl('rect', { x: px + 340, y: colY - 34, width: hlW.toFixed(1), height: 74, rx: 12, fill: PALETTE.bronzePale, stroke: PALETTE.bronze, 'stroke-width': 2.6 }));
      stage.appendChild(svgEl('text', { x: px + 584, y: colY + 14, 'text-anchor': 'middle', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700, opacity: clamp(beat1 * 1.4, 0.25, 1).toFixed(3) }, '落款 · 某县'));

      // Vermilion callout bracket + crisp geometric seal impression arriving in Beat 2
      if (beat2 > 0.04) {
        drawGeometricStamp(stage, px + 224, colY + 4, 114, { opacity: beat2, color: PALETTE.cinnabar });
        stage.appendChild(svgEl('line', { x1: px + 340, y1: colY + 58, x2: (px + 340 + 486 * beat2).toFixed(1), y2: colY + 58, stroke: PALETTE.cinnabar, 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      }
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.3, 0.25, 1).toFixed(3) }, '落到纸尾，依然是县'));
    } else if (motif === 'muddy_footprints') {
      // Ch 7: Low-angle tactile earthen trail with muddy footprints appearing step by step across xuan-paper
      drawIllustrationTag(stage, 104, 132, '田埂泥脚印 · 演绎');

      // Diagonal earthen ridge / village path sweeping from lower-left (x=420, y=790) toward upper-right (x=1790, y=246)
      stage.appendChild(
        svgEl('path', {
          d: 'M 320 806 Q 940 612 1824 282 L 1824 476 Q 1020 710 640 822 Z',
          fill: PALETTE.paperDeep,
          opacity: 0.9,
        })
      );
      stage.appendChild(svgEl('path', { d: 'M 320 806 Q 940 612 1824 282', fill: 'none', stroke: PALETTE.mudLight, 'stroke-width': 3.5, 'stroke-dasharray': '12 8' }));
      stage.appendChild(svgEl('path', { d: 'M 640 822 Q 1020 710 1824 476', fill: 'none', stroke: PALETTE.mudLight, 'stroke-width': 2.5, opacity: 0.65 }));

      // Faint geometric seal echoing softly in the distant upper-right sky (contrasting paper rule vs mud on ground)
      drawGeometricStamp(stage, 1668, 224, 72, { opacity: 0.28, color: PALETTE.cinnabar });

      // 6 tactile muddy footprints appearing sequentially step-by-step across u=0.06..0.86
      const steps = [
        { x: 584, y: 742, ang: 56, flip: false, s: 1.08 },
        { x: 768, y: 696, ang: 54, flip: true, s: 1.02 },
        { x: 964, y: 618, ang: 58, flip: false, s: 0.96 },
        { x: 1162, y: 568, ang: 55, flip: true, s: 0.90 },
        { x: 1364, y: 486, ang: 60, flip: false, s: 0.84 },
        { x: 1556, y: 432, ang: 58, flip: true, s: 0.78 },
      ];
      const walkProgress = clamp((u - 0.05) / 0.80, 0, 1);
      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        const appear = easeOutCubic(clamp(walkProgress * steps.length - i * 0.85, 0, 1));
        if (appear <= 0.02) continue;
        drawMudFootprint(stage, st.x, st.y, st.ang, st.flip, st.s * lerp(0.88, 1.0, appear), appear);
      }

      // Quiet bamboo slip corner resting near the foreground edge (linking paperwork back to the muddy ground)
      drawHandBox(stage, 114, 594, 248, 172, { fill: PALETTE.cream, stroke: PALETTE.bronze, strokeWidth: 2.4, seed: 121 });
      stage.appendChild(svgEl('rect', { x: 146, y: 642, width: 154, height: 11, rx: 5.5, fill: PALETTE.hairline }));
      stage.appendChild(svgEl('rect', { x: 146, y: 678, width: 112, height: 11, rx: 5.5, fill: PALETTE.hairline }));
      stage.appendChild(svgEl('text', { x: 238, y: 738, 'text-anchor': 'middle', fill: PALETTE.mud, 'font-family': FONT_FAMILY, 'font-size': 21, 'font-weight': 700 }, '纸上制度 · 地上脚印'));
    } else if (motif === 'institution_boundary') {
      drawIllustrationTag(stage, 128, 178, '制度边界 · 演绎');

      const origX = 248;
      const origY = 474;
      drawGeometricStamp(stage, origX, origY, 108, { solid: true, color: PALETTE.cinnabar });
      stage.appendChild(svgEl('text', { x: origX, y: origY + 94, 'text-anchor': 'middle', fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '中心指令'));

      const echoes = [
        { x: 472, y: 470, op: 0.68, rot: 2, dash: '8 4' },
        { x: 696, y: 484, op: 0.42, rot: -4, dash: '6 5' },
        { x: 916, y: 458, op: 0.22, rot: 7, dash: '4 6' },
      ];
      for (let i = 0; i < echoes.length; i++) {
        const e = echoes[i];
        const a = clamp(beat1 * 1.4 - i * 0.22, 0, 1);
        if (a <= 0.02) continue;
        stage.appendChild(svgEl('path', { d: `M ${e.x - 94} 336 Q ${e.x - 56} 474 ${e.x - 94} 612`, fill: 'none', stroke: PALETTE.hairline, 'stroke-width': 2.2, opacity: a.toFixed(3) }));
        drawGeometricStamp(stage, e.x, e.y, 96, { opacity: e.op * a, color: PALETTE.cinnabar, rotate: e.rot, dash: e.dash });
      }

      const bndX = 1044;
      stage.appendChild(svgEl('line', { x1: bndX, y1: 236, x2: bndX, y2: lerp(236, 744, beat2).toFixed(1), stroke: PALETTE.ink, 'stroke-width': 4.5, 'stroke-dasharray': '12 7' }));
      stage.appendChild(svgEl('text', { x: bndX, y: 786, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 23, 'font-weight': 700, opacity: beat2.toFixed(3) }, '信息衰减与治理成本边界'));

      const barX = 1144;
      const barY = 592;
      const barW = 638;
      drawHandBox(stage, barX, barY - 46, barW, 186, { fill: PALETTE.cream, stroke: PALETTE.hairline, strokeWidth: 2, seed: 84 });
      stage.appendChild(svgEl('line', { x1: barX + 52, y1: barY + 46, x2: barX + barW - 52, y2: barY + 46, stroke: PALETTE.inkSoft, 'stroke-width': 4, 'stroke-linecap': 'round' }));
      const knobX = barX + barW / 2 + Math.sin(beat2 * Math.PI * 1.5) * 148;
      stage.appendChild(svgEl('circle', { cx: knobX.toFixed(1), cy: barY + 46, r: 17, fill: PALETTE.cinnabar, stroke: PALETTE.cream, 'stroke-width': 4 }));
      stage.appendChild(svgEl('text', { x: barX + 52, y: barY + 104, fill: PALETTE.cinnabarDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '收紧：成本攀升'));
      stage.appendChild(svgEl('text', { x: barX + barW - 52, y: barY + 104, 'text-anchor': 'end', fill: PALETTE.bronzeDark, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '放权：失控风险'));
    }
  }

  function mountHistoryScene(root, lines, durations) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new Error('mountHistoryScene requires a valid DOM root element');
    }

    const cleanLines =
      Array.isArray(lines) && lines.length > 0
        ? lines.map((s) => String(s == null ? '' : s).trim())
        : [''];

    const cleanDurations = cleanLines.map((_, i) => {
      const raw = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(raw) && raw > 0 ? raw : 3.5;
    });

    const motifs = cleanLines.map((line) => classifyLine(line));

    const starts = [];
    let totalDuration = 0;
    for (let i = 0; i < cleanDurations.length; i++) {
      starts.push(totalDuration);
      totalDuration += cleanDurations[i];
    }

    while (root.firstChild) {
      root.removeChild(root.firstChild);
    }

    const svg = svgEl('svg', {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      width: WIDTH,
      height: HEIGHT,
      role: 'img',
      'aria-label': 'Historical local governance visual diagram',
      'data-history-scene': 'v2',
    });
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    const bgGroup = svgEl('g', { 'data-layer': 'backdrop' });
    bgGroup.appendChild(svgEl('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT, fill: PALETTE.paper }));
    for (let y = 96; y < SUBTITLE_SAFE_TOP - 22; y += 30) {
      bgGroup.appendChild(svgEl('line', { x1: 0, y1: y, x2: WIDTH, y2: y, stroke: PALETTE.paperGrain, 'stroke-width': 1, opacity: 0.34 }));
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

      renderMotif(stageGroup, motif, u, lineText);
      renderCopy(copyGroup, lineText, idx, cleanLines.length, motif, u);
    }

    seek(0);

    return { seek };
  }

  mountHistoryScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountHistoryScene = mountHistoryScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountHistoryScene, classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
