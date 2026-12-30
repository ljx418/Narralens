/**
 * Spatial & metaphorical editorial OpenFilm scene for organizational-governance commentary
 * ("Follow a change order down a corporate corridor — rubber-stamping vs catching real risk").
 *
 * Contract:
 *   window.mountReviewScene(root, lines, durations) -> { seek(seconds) }
 *
 * Guarantees:
 *   - Pure deterministic seek(seconds): out-of-order / repeated / re-entrant calls
 *     always produce identical SVG DOM & pixels for the same timestamp.
 *   - Pure offline SVG DOM (createElementNS + textContent only; no raw HTML parsing, no external URLs).
 *   - No wall-clock timers or CSS animations; direct OpenFilm window.film.frame(t) compatibility.
 *   - Default 1920x1080 stage; spotless bottom 220px subtitle safe zone (y = 860..1080).
 *   - Editorial integrity: every fictional corridor/document scene clearly marked 演绎;
 *     ZERO unsourced line charts or bar charts; headcount scale shown strictly as background context
 *     with ZERO hardcoded unstated figures and ZERO real company logos.
 *   - Copy-keyword semantic routing across 32 spatial & metaphorical scenes (never hardcoded shot index).
 */
(function (globalScope) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const SUBTITLE_SAFE_TOP = 860; // Bottom 220px (860..1080) reserved spotless for subtitles.

  const PALETTE = Object.freeze({
    paper: '#ECE7DD',
    paperDeep: '#E1DACE',
    paperGrain: '#DBD3C4',
    cream: '#FAF8F2',
    ink: '#1C2629',
    inkSoft: '#49575B',
    inkMuted: '#788488',
    hairline: '#CEC6B7',
    slate: '#5A6D73',
    slateLight: '#8CA0A6',
    slateWash: '#DCE4E6',
    pine: '#2A6158',
    pineDark: '#1C433D',
    pineWash: '#D6E7E2',
    blueprintBg: '#193534',
    blueprintGrid: '#2A5452',
    blueprintLine: '#8ED0C2',
    vermilion: '#C2462F',
    vermilionDark: '#94301E',
    vermilionWash: '#F4DBD4',
    vermilionLight: '#DE8574',
    ochre: '#C68B3D',
    ochreLight: '#E7BC78',
    ochreWash: '#F5E7CE',
    water: '#4E7D88',
    waterWash: '#CDE0E5',
    shadow: 'rgba(28, 38, 41, 0.09)',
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
    const w1 = wobble(s + 1, 1.6);
    const w2 = wobble(s + 2, 1.6);
    const w3 = wobble(s + 3, 1.6);
    const w4 = wobble(s + 4, 1.6);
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
        'stroke-width': o.strokeWidth || 2.3,
        'stroke-linejoin': 'round',
        'stroke-dasharray': o.dash,
      })
    );
  }

  /**
   * The recurring physical protagonist: ONE folded Change Order sheet with a red corner clip.
   */
  function drawChangeOrderProp(parent, cx, cy, scale, opts) {
    const o = opts || {};
    const s = scale || 1;
    const rot = o.rotate || 0;
    const extraPages = o.extraPages || 0;
    const g = svgEl('g', {
      'data-prop': 'change-order',
      transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${s.toFixed(3)})`,
      opacity: (o.opacity === undefined ? 1 : o.opacity).toFixed(3),
    });

    for (let i = extraPages; i >= 1; i--) {
      g.appendChild(
        svgEl('rect', {
          x: -56 + i * 8,
          y: -74 + i * 6,
          width: 112,
          height: 148,
          rx: 5,
          fill: PALETTE.ochreWash,
          stroke: PALETTE.ochre,
          'stroke-width': 2,
        })
      );
    }

    g.appendChild(svgEl('rect', { x: -50, y: -66, width: 112, height: 148, rx: 5, fill: 'rgba(28,38,41,0.14)' }));
    g.appendChild(
      svgEl('path', {
        d: 'M -56 -74 L 30 -74 L 56 -48 L 56 74 L -56 74 Z',
        fill: PALETTE.cream,
        stroke: PALETTE.ink,
        'stroke-width': 2.5,
        'stroke-linejoin': 'round',
      })
    );
    g.appendChild(svgEl('polygon', { points: '30,-74 30,-48 56,-48', fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 2 }));
    g.appendChild(svgEl('rect', { x: -56, y: -74, width: 42, height: 18, rx: 3, fill: o.pineClip ? PALETTE.pine : PALETTE.vermilion }));
    g.appendChild(svgEl('rect', { x: -38, y: -34, width: 72, height: 8, rx: 4, fill: PALETTE.inkSoft, opacity: 0.65 }));
    g.appendChild(svgEl('rect', { x: -38, y: -12, width: 58, height: 7, rx: 3.5, fill: PALETTE.hairline }));
    g.appendChild(svgEl('rect', { x: -38, y: 8, width: 66, height: 7, rx: 3.5, fill: PALETTE.hairline }));
    g.appendChild(svgEl('line', { x1: -38, y1: 48, x2: 38, y2: 48, stroke: o.signed ? PALETTE.pine : PALETTE.vermilion, 'stroke-width': 3, 'stroke-dasharray': o.signed ? undefined : '5 4' }));
    parent.appendChild(g);
  }

  function drawEnactmentTag(parent, x, y, label, darkBg) {
    const text = label || '场景演绎';
    const w = Math.max(82, text.length * 20 + 28);
    parent.appendChild(
      svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: w,
        height: 30,
        rx: 15,
        fill: darkBg ? 'rgba(250,248,242,0.12)' : PALETTE.paperDeep,
        stroke: darkBg ? 'rgba(250,248,242,0.45)' : PALETTE.inkSoft,
        'stroke-width': 1.4,
      })
    );
    parent.appendChild(
      svgEl(
        'text',
        {
          x: (x + w / 2).toFixed(1),
          y: (y + 21).toFixed(1),
          'text-anchor': 'middle',
          fill: darkBg ? PALETTE.cream : PALETTE.inkSoft,
          'font-family': FONT_FAMILY,
          'font-size': 16,
          'font-weight': 700,
        },
        text
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Semantic Keyword Router across 32 Spatial & Metaphorical Scenes
  // (strictly copy-driven, zero index hardcoding, eliminates corridor flooding!)
  // ---------------------------------------------------------------------------
  function classifyLine(rawLine) {
    const text = String(rawLine || '').trim();
    const has = (list) => list.some((k) => text.indexOf(k) !== -1);

    // Ch 8 pilot / reversible rollback lines
    if (has(['差错多了', '改回去', '可回滚', '退回原样'])) {
      return 'safety_brake_gate';
    }
    if (has(['先试一类', '低风险的单', '小范围试点'])) {
      return 'frontline_empower';
    }
    if (has(['系统填型号', '人照旧核对', '自动带过来', '别再让人抄', '自动带'])) {
      return 'auto_fill_bridge';
    }

    // Ch 7 ending & core accountability
    if (has(['谁能拍板', '删一栏', '谁负责', '等谁', '到底是谁', '谁来负责', '谁承担', '谁兜底', '负责的人'])) {
      return 'who_owns_ending';
    }
    if (has(['加一栏', '往表里加', '人人都有权'])) {
      return 'everyone_adds_column';
    }
    if (has(['留下那个问水管', '问水管的人', '留下那个'])) {
      return 'keep_pipe_inspector';
    }
    if (has(['砍掉一道', '砍哪一道', '你会砍掉什么', '再选一次'])) {
      return 'choose_gate_to_cut';
    }

    // Ch 6 real comparison methodology
    if (has(['缺了这些数', '排不出', '病得更重'])) {
      return 'missing_evidence_blank';
    }
    if (has(['交付后', '又返工了', '交付后又返工'])) {
      return 'delivery_rework_loop';
    }
    if (has(['翻退单理由', '有几次只是重复填表', '重复填表'])) {
      return 'sort_return_reasons';
    }
    if (has(['等签字花了多久', '花多久', '先看等签字'])) {
      return 'wait_clock_hallway';
    }
    if (has(['找同一年', '两组相似的活', '真相比'])) {
      return 'matched_pair_setup';
    }

    // Ch 5 contrast & annual report boundaries
    if (has(['每道关都管用', '年报没替我算', '没替我算'])) {
      return 'report_blank_margin';
    }
    if (has(['为什么得有人把关', '得有人把关'])) {
      return 'safety_brake_gate';
    }
    if (has(['供应商', '管到供应商', '质量管理'])) {
      return 'supplier_quality_chain';
    }
    if (has(['只统计退单', '两回各算一次', '各算一次'])) {
      return 'tally_blinds_difference';
    }
    if (has(['多抄一遍', '少漏一屋水', '头一次', '漏一屋水'])) {
      return 'compare_copy_vs_flood';
    }

    // Ch 4 second return & blueprint pipe inspection
    if (has(['还真换错了', '换错了', '你一查'])) {
      return 'catch_real_risk';
    }
    if (has(['这截水管', '承压', '漏水', '渗水', '滴水', '承重', '管线'])) {
      return 'pipe_pressure_leak';
    }
    if (has(['师傅指着图纸', '指着图纸', '图纸问了一句'])) {
      return 'master_points_blueprint';
    }
    if (has(['第二次又被退', '第二次', '又被退了'])) {
      return 'second_return_gate';
    }
    if (has(['回到那张假想', '回到那张'])) {
      return 'corridor_opening';
    }

    // Ch 3 annual reports, headcount scale background (NO fake bar/line charts!)
    if (has(['光数工牌', '数工牌', '数不出', '要等多久'])) {
      return 'badges_not_wait_time';
    }
    if (has(['两家业务不同', '做的活儿都不一样', '业务不同'])) {
      return 'different_work_scopes';
    }
    if (has(['年报摆在一起', '两家公司的年报', '年报摆'])) {
      return 'reports_side_by_side';
    }
    if (has(['爱立信'])) {
      return 'scale_crowd_b';
    }
    if (has(['二零二四', '2024', '二十万', '员工数', '人数', '规模背景', '不能证明']) && !has(['爱立信'])) {
      return 'scale_crowd_a';
    }

    // Ch 2 tearing sheet, hypothetical disclosure, single story vs verdict, who pays
    if (has(['把这张表撕了', '撕了', '想撕'])) {
      return 'tear_the_sheet';
    }
    if (has(['是我编的', '编的', '虚构'])) {
      return 'script_story_reveal';
    }
    if (has(['凭这个故事', '能说华为有大公司病'])) {
      return 'single_story_not_verdict';
    }
    if (has(['凭什么说它格外严重', '格外严重'])) {
      return 'public_debate_lens';
    }
    if (has(['替这张表买单', '买单', '先算算'])) {
      return 'who_pays_the_cost';
    }

    // Ch 1 part change, return, already-written attachment, re-fill table
    if (has(['再往表格里填一遍', '往表格里填', '麻烦您'])) {
      return 'copy_same_field_again';
    }
    if (has(['附件里已经写过', '已经写过的型号', '写过的型号'])) {
      return 'attachment_clip_zoom';
    }
    if (has(['刚递上去', '被退回来了', '退回', '打回', '附件重新填', '重新填', '返工', '等待和返工'])) {
      return 'rework_attachment_return';
    }
    if (has(['换个零件', '零件型号', '零件', '型号', '料号'])) {
      return 'part_model_change';
    }

    // Standalone governance commentary motifs
    if (has(['同一个字', '重复签', '反复签', '橡皮图章', '照签', '顺手签', '走过场', '只看前面'])) {
      return 'repeat_same_signature';
    }
    if (has(['真实风险', '发现风险', '查出', '隐患', '漏洞', '故障', '拦下来', '风险'])) {
      return 'catch_real_risk';
    }
    if (has(['内部流动', '流动', '轮岗', '活水', '换血', '流通'])) {
      return 'internal_flow';
    }
    if (has(['一线', '听得见炮火', '放权', '授权', '精简', '砍掉', '直达', '闭环'])) {
      return 'frontline_empower';
    }
    if (has(['背锅', '避责', '留痕', '怕出事', '免责', '自保', '甩锅', '垫背', '拉人'])) {
      return 'incentive_fear_blame';
    }
    if (has(['区分', '两种', '表面', '实质', '必要', '多余', '刹车'])) {
      return 'compare_two_gates';
    }
    if (has(['排队', '转手', '跨部门', '一层层', '等回复', '卡在', '拖延', '审批链'])) {
      return 'door_to_door_queue';
    }
    if (has(['走廊', '变更单', '等待签字', '等签字'])) {
      return 'corridor_opening';
    }
    if (has(['大公司', '普遍', '组织', '治理', '华为'])) {
      return 'public_debate_lens';
    }

    return has(['？', '?']) ? 'who_owns_ending' : 'corridor_opening';
  }

  // ---------------------------------------------------------------------------
  // Varied Editorial Typography Layouts (5 framings across 32 scenes)
  // ---------------------------------------------------------------------------
  const MOTIF_META = Object.freeze({
    choose_gate_to_cut: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    part_model_change: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    rework_attachment_return: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    attachment_clip_zoom: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    copy_same_field_again: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    tear_the_sheet: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    script_story_reveal: { layout: 'sparse_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    single_story_not_verdict: { layout: 'top_left', accent: PALETTE.slate, wash: PALETTE.slateWash },
    public_debate_lens: { layout: 'top_center', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    who_pays_the_cost: { layout: 'top_right', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    reports_side_by_side: { layout: 'top_center', accent: PALETTE.slate, wash: PALETTE.slateWash },
    scale_crowd_a: { layout: 'top_left', accent: PALETTE.slate, wash: PALETTE.slateWash },
    scale_crowd_b: { layout: 'top_right', accent: PALETTE.slate, wash: PALETTE.slateWash },
    different_work_scopes: { layout: 'top_center', accent: PALETTE.pine, wash: PALETTE.pineWash },
    badges_not_wait_time: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    corridor_opening: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    second_return_gate: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    master_points_blueprint: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    pipe_pressure_leak: { layout: 'top_center', accent: PALETTE.water, wash: PALETTE.waterWash },
    catch_real_risk: { layout: 'top_center', accent: PALETTE.pine, wash: PALETTE.pineWash },
    compare_copy_vs_flood: { layout: 'top_center', accent: PALETTE.pine, wash: PALETTE.pineWash },
    tally_blinds_difference: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    supplier_quality_chain: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    safety_brake_gate: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    report_blank_margin: { layout: 'sparse_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    matched_pair_setup: { layout: 'top_center', accent: PALETTE.pine, wash: PALETTE.pineWash },
    wait_clock_hallway: { layout: 'top_right', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    sort_return_reasons: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    delivery_rework_loop: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    missing_evidence_blank: { layout: 'top_center', accent: PALETTE.slate, wash: PALETTE.slateWash },
    keep_pipe_inspector: { layout: 'top_right', accent: PALETTE.pine, wash: PALETTE.pineWash },
    auto_fill_bridge: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    everyone_adds_column: { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    who_owns_ending: { layout: 'sparse_right', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    repeat_same_signature: { layout: 'top_right', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    door_to_door_queue: { layout: 'top_left', accent: PALETTE.ochre, wash: PALETTE.ochreWash },
    internal_flow: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    frontline_empower: { layout: 'top_left', accent: PALETTE.pine, wash: PALETTE.pineWash },
    compare_two_gates: { layout: 'top_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
    incentive_fear_blame: { layout: 'sparse_left', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash },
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
    const meta = MOTIF_META[motif] || { layout: 'top_center', accent: PALETTE.vermilion, wash: PALETTE.vermilionWash };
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
      maxUnits = 13.4;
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
    if (lines.length >= 2 && (meta.layout === 'top_center' || meta.layout === 'top_left')) {
      fontSize = lines.length >= 3 ? 36 : 42;
      baseY = 136;
      barY = 84;
    }

    tg.appendChild(svgEl('rect', { x: barX, y: barY, width: 60, height: 5, rx: 2.5, fill: meta.accent }));

    const step = Math.round(fontSize * 1.36);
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
  // Spatial & Metaphorical Scene Renderers (ZERO unsourced bar/line charts,
  // every scene explicitly marked 演绎, strictly constrained to y <= 838)
  // ---------------------------------------------------------------------------
  function renderMotif(stage, motif, u, lineText) {
    const beat1 = easeInOutCubic(clamp((u - 0.04) / 0.42, 0, 1));
    const beat2 = easeInOutCubic(clamp((u - 0.44) / 0.44, 0, 1));
    const sweep = easeInOutCubic(clamp((u - 0.05) / 0.82, 0, 1));

    if (/先试一类|低风险的单|系统填型号|差错多了|改回去/.test(lineText)) {
      const rollback = /差错多了|改回去/.test(lineText);
      const pilot = !rollback && !lineText.includes('系统填型号');
      const font = { 'font-family': FONT_FAMILY, 'font-weight': 700, 'text-anchor': 'middle' };
      const label = (x,y,text,color,size) => stage.appendChild(svgEl('text', {
        ...font,x,y,fill:color,'font-size':size
      },text));
      drawEnactmentTag(stage,150,245,'试点设想 · 演绎');
      if (pilot) {
        for (let i=0;i<6;i++) {
          const chosen=i===2;
          const x=300+260*i;
          drawChangeOrderProp(stage,x,544-(chosen ? beat1*135 : 0),chosen?1.27:0.88,{pineClip:chosen});
          if (chosen) {
            stage.appendChild(svgEl('circle',{cx:x,cy:417,r:140,fill:'none',stroke:PALETTE.pine,
              'stroke-width':6,'stroke-dasharray':(880*beat2)+' 900'}));
            label(x,657,'只选低风险单',PALETTE.pineDark,38);
          }
        }
        label(960,760,'其余照旧',PALETTE.inkSoft,30);
      } else {
        const progress=rollback ? 1-beat2 : beat1;
        const left=rollback?274:532;
        const right=left+620;
        const cx=lerp(left,right,progress);
        stage.appendChild(svgEl('path',{d:'M '+left+' 519 h620',stroke:PALETTE.inkSoft,
          'stroke-dasharray':'8 10','stroke-width':4}));
        for(const [x,name] of [[left,'手动填'],[right,'自动填']]){
          stage.appendChild(svgEl('circle',{cx:x,cy:519,r:104,fill:PALETTE.cream,stroke:PALETTE.pine,'stroke-width':4}));
          label(x,702,name,PALETTE.ink,38);
        }
        drawChangeOrderProp(stage,cx,519,0.79,{pineClip:true,signed:!rollback&&beat2>.55});
        if(rollback){
          stage.appendChild(svgEl('path',{d:'M894 396 Q584 218 274 396 l42 -70 M274 396 l82 6',
            fill:'none',stroke:PALETTE.vermilion,'stroke-width':8,opacity:beat1}));
          label(584,794,'差错增加，退回原流程',PALETTE.vermilionDark,34);
        }else{
          label(1530,534,beat2>.45?'人来复核 ✓':'待核对',PALETTE.pineDark,46);
        }
      }
      return;
    }

    if (motif === 'choose_gate_to_cut') {
      // Corridor with 3 approval gates & editorial vermilion cut-line choosing which gate to remove
      const yFloor = 744;
      const isSecondPick = lineText.indexOf('再选') !== -1;
      stage.appendChild(svgEl('rect', { x: 124, y: 236, width: 1672, height: yFloor - 236, rx: 14, fill: '#E5E0D5' }));
      stage.appendChild(svgEl('line', { x1: 124, y1: yFloor, x2: 1796, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));

      const gates = [
        { x: 430, label: '重复抄表关', col: PALETTE.vermilion, cut: isSecondPick },
        { x: 960, label: '中转候签关', col: PALETTE.ochre, cut: false },
        { x: 1490, label: '图纸承压关', col: PALETTE.pine, cut: false },
      ];
      for (let i = 0; i < 3; i++) {
        const g = gates[i];
        const lift = g.cut ? lerp(0, -140, beat2) : 0;
        const op = g.cut ? lerp(1.0, 0.32, beat2) : 1.0;
        const gg = svgEl('g', { transform: `translate(0, ${lift.toFixed(1)})`, opacity: op.toFixed(3) });
        gg.appendChild(svgEl('rect', { x: g.x - 110, y: 344, width: 220, height: yFloor - 344, fill: PALETTE.cream, stroke: g.col, 'stroke-width': 3 }));
        gg.appendChild(svgEl('rect', { x: g.x - 86, y: 382, width: 172, height: 156, rx: 6, fill: i === 2 ? PALETTE.pineWash : i === 0 ? PALETTE.vermilionWash : PALETTE.ochreWash }));
        gg.appendChild(svgEl('text', { x: g.x, y: 626, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, g.label));
        stage.appendChild(gg);
      }

      // Moving vermilion cut marker hovering across gates (or locking onto gate 1 in Ch 7)
      const cutX = isSecondPick ? lerp(960, 430, beat1) : lerp(430, 1490, Math.sin(sweep * Math.PI));
      stage.appendChild(svgEl('line', { x1: cutX.toFixed(1), y1: 274, x2: cutX.toFixed(1), y2: 770, stroke: PALETTE.vermilion, 'stroke-width': 4, 'stroke-dasharray': '9 7' }));
      stage.appendChild(svgEl('circle', { cx: cutX.toFixed(1), cy: 274, r: 16, fill: PALETTE.vermilion }));
      drawEnactmentTag(stage, 152, 260, '关口取舍 · 演绎');
    } else if (motif === 'part_model_change') {
      const bx = 118;
      const by = 186;
      const bw = 956;
      const bh = 626;
      stage.appendChild(svgEl('rect', { x: bx, y: by, width: bw, height: bh, rx: 14, fill: PALETTE.blueprintBg, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
      for (let gx = bx + 64; gx < bx + bw; gx += 64) stage.appendChild(svgEl('line', { x1: gx, y1: by, x2: gx, y2: by + bh, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));
      for (let gy = by + 64; gy < by + bh; gy += 64) stage.appendChild(svgEl('line', { x1: bx, y1: gy, x2: bx + bw, y2: gy, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));

      const cx = bx + bw * 0.5;
      const cy = by + bh * 0.54;
      stage.appendChild(svgEl('line', { x1: cx - 290, y1: cy, x2: cx + 290, y2: cy, stroke: PALETTE.blueprintLine, 'stroke-width': 1.8, 'stroke-dasharray': '8 6', opacity: 0.6 }));
      stage.appendChild(svgEl('line', { x1: cx, y1: cy - 180, x2: cx, y2: cy + 180, stroke: PALETTE.blueprintLine, 'stroke-width': 1.8, 'stroke-dasharray': '8 6', opacity: 0.6 }));

      const oldX = lerp(cx, cx - 246, beat1);
      const oldG = svgEl('g', { transform: `translate(${oldX.toFixed(1)}, ${cy})`, opacity: lerp(1.0, 0.36, beat1).toFixed(3) });
      oldG.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 84, fill: 'none', stroke: PALETTE.ochreLight, 'stroke-width': 14, 'stroke-dasharray': '22 10' }));
      oldG.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 42, fill: PALETTE.blueprintBg, stroke: PALETTE.ochreLight, 'stroke-width': 4 }));
      oldG.appendChild(svgEl('text', { x: 0, y: 126, 'text-anchor': 'middle', fill: PALETTE.ochreWash, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, '原零件型号'));
      stage.appendChild(oldG);

      const newX = lerp(cx + 266, cx, beat2);
      const newG = svgEl('g', { transform: `translate(${newX.toFixed(1)}, ${cy})`, opacity: clamp(0.28 + 0.72 * beat2, 0.28, 1).toFixed(3) });
      newG.appendChild(svgEl('polygon', { points: '0,-96 84,-48 84,48 0,96 -84,48 -84,-48', fill: 'none', stroke: PALETTE.blueprintLine, 'stroke-width': 12, 'stroke-linejoin': 'round' }));
      newG.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 40, fill: PALETTE.pine, stroke: PALETTE.blueprintLine, 'stroke-width': 3.5 }));
      newG.appendChild(svgEl('text', { x: 0, y: 136, 'text-anchor': 'middle', fill: PALETTE.blueprintLine, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '替换新型号'));
      stage.appendChild(newG);

      drawChangeOrderProp(stage, 1460, 622, 1.05, { rotate: -4 });
      stage.appendChild(svgEl('path', { d: 'M 1084 548 Q 1240 548 1384 606', fill: 'none', stroke: PALETTE.pine, 'stroke-width': 3, 'stroke-dasharray': '7 6', opacity: beat2.toFixed(3) }));
      drawEnactmentTag(stage, bx + 26, by + 22, '工程台变更 · 演绎', true);
    } else if (motif === 'rework_attachment_return') {
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: 112, y: 248, width: 1696, height: yFloor - 248, rx: 12, fill: '#E5E0D5' }));
      stage.appendChild(svgEl('line', { x1: 112, y1: yFloor, x2: 1808, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));

      for (let i = 0; i < 3; i++) {
        const dx = 310 + i * 440;
        const isWall = i === 2;
        stage.appendChild(svgEl('rect', { x: dx, y: 368, width: 196, height: yFloor - 368, fill: isWall ? PALETTE.vermilionWash : PALETTE.slateWash, stroke: isWall ? PALETTE.vermilion : PALETTE.slate, 'stroke-width': isWall ? 3.5 : 2 }));
        stage.appendChild(svgEl('line', { x1: dx + 164, y1: 540, x2: dx + 164, y2: 590, stroke: isWall ? PALETTE.vermilion : PALETTE.slate, 'stroke-width': 5, 'stroke-linecap': 'round' }));
      }
      stage.appendChild(svgEl('rect', { x: 1180, y: 344, width: 18, height: yFloor - 344, rx: 4, fill: PALETTE.vermilion }));
      stage.appendChild(svgEl('text', { x: 1296, y: 346, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '退回重填'));

      stage.appendChild(svgEl('path', { d: 'M 248 610 L 1120 610', fill: 'none', stroke: PALETTE.slateLight, 'stroke-width': 3.5, 'stroke-dasharray': '9 7' }));
      if (beat2 > 0.04) {
        stage.appendChild(svgEl('path', { d: 'M 1120 580 Q 684 316 268 588', fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': 4.5, 'stroke-dasharray': '10 7', opacity: beat2.toFixed(3) }));
      }

      const px = u < 0.45 ? lerp(256, 1084, beat1) : lerp(1084, 276, beat2);
      const py = u < 0.45 ? 602 : 596 - Math.sin(beat2 * Math.PI) * 198;
      const rot = u < 0.45 ? 4 : lerp(12, -10, beat2);
      drawChangeOrderProp(stage, px, py, 1.0, { rotate: rot, extraPages: u < 0.45 ? 0 : beat2 > 0.35 ? 2 : 1 });

      const clockCx = 1608;
      const clockCy = 552;
      stage.appendChild(svgEl('circle', { cx: clockCx, cy: clockCy, r: 92, fill: PALETTE.cream, stroke: PALETTE.vermilion, 'stroke-width': 2.6 }));
      const handAng = -Math.PI / 2 + sweep * Math.PI * 2.5;
      stage.appendChild(svgEl('line', { x1: clockCx, y1: clockCy, x2: (clockCx + Math.cos(handAng) * 64).toFixed(1), y2: (clockCy + Math.sin(handAng) * 64).toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('text', { x: clockCx, y: 694, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '等待与返工'));
      drawEnactmentTag(stage, 140, 272, '走廊退回 · 演绎');
    } else if (motif === 'attachment_clip_zoom') {
      // Overhead desk zoom: pinned paper attachment ALREADY has the model spec written clearly & circled in pine!
      drawHandBox(stage, 124, 186, 944, 622, { fill: '#E4DFD4', stroke: PALETTE.hairline, strokeWidth: 2, seed: 12 });
      // Main Change Order underneath
      drawHandBox(stage, 212, 246, 560, 504, { fill: PALETTE.cream, stroke: PALETTE.inkSoft, strokeWidth: 2.2, seed: 13 });
      // Pinned paper attachment sliding forward into focus during Beat 1
      const ax = lerp(420, 466, beat1);
      const ay = lerp(296, 272, beat1);
      drawHandBox(stage, ax, ay, 540, 462, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.8, seed: 14 });
      // Paperclip emblem pinning the two sheets together
      stage.appendChild(svgEl('rect', { x: ax - 18, y: ay + 42, width: 54, height: 18, rx: 9, fill: 'none', stroke: PALETTE.ink, 'stroke-width': 4 }));
      stage.appendChild(svgEl('text', { x: ax + 48, y: ay + 96, fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '已附技术附件'));
      stage.appendChild(svgEl('rect', { x: ax + 48, y: ay + 144, width: 410, height: 14, rx: 7, fill: PALETTE.hairline }));
      // Highlighted model block ALREADY written inside the attachment
      stage.appendChild(svgEl('rect', { x: ax + 48, y: ay + 206, width: 320, height: 64, rx: 12, fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 3 }));
      stage.appendChild(svgEl('text', { x: ax + 208, y: ay + 247, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '零件型号（已写明）'));
      // Magnifying pine reticle settling over it during Beat 2
      stage.appendChild(svgEl('circle', { cx: ax + 208, cy: ay + 238, r: lerp(180, 128, beat2).toFixed(1), fill: 'none', stroke: PALETTE.pine, 'stroke-width': 4, 'stroke-dasharray': '10 6', opacity: beat2.toFixed(3) }));
      drawEnactmentTag(stage, 152, 212, '附件细节 · 演绎');
    } else if (motif === 'copy_same_field_again') {
      // Desk-lamp close-up: pen forced to manually re-copy the exact same highlighted line from left attachment to right box
      stage.appendChild(svgEl('rect', { x: 118, y: 236, width: 1684, height: 572, rx: 14, fill: '#E5E0D5', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      drawHandBox(stage, 196, 306, 620, 444, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.6, seed: 21 });
      stage.appendChild(svgEl('text', { x: 244, y: 368, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '附件原文（已有）'));
      stage.appendChild(svgEl('rect', { x: 244, y: 468, width: 460, height: 56, rx: 10, fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 2.5 }));
      stage.appendChild(svgEl('text', { x: 474, y: 505, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '原型号 → 新型号'));

      // Right blank sheet forcing manual re-copy
      drawHandBox(stage, 1104, 306, 620, 444, { fill: PALETTE.cream, stroke: PALETTE.vermilion, strokeWidth: 2.8, seed: 22 });
      stage.appendChild(svgEl('text', { x: 1152, y: 368, fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '主表空格（再抄一遍）'));
      stage.appendChild(svgEl('rect', { x: 1152, y: 468, width: 460, height: 56, rx: 10, fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, 'stroke-width': 2.2, 'stroke-dasharray': '7 5' }));
      // Copying arc & pen hand-copying progress
      stage.appendChild(svgEl('path', { d: 'M 716 496 Q 960 390 1144 496', fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': 3.5, 'stroke-dasharray': '8 6', opacity: beat1.toFixed(3) }));
      stage.appendChild(svgEl('rect', { x: 1172, y: 486, width: (380 * beat2).toFixed(1), height: 20, rx: 10, fill: PALETTE.vermilion, opacity: 0.72 }));
      drawEnactmentTag(stage, 148, 260, '重复手抄 · 演绎');
    } else if (motif === 'tear_the_sheet') {
      // Dramatic editorial close-up: the Change Order splitting cleanly down a jagged vertical tear seam!
      const cx = 960;
      const cy = 530;
      const split = lerp(0, 96, beat2);
      const tilt = lerp(0, 6.5, beat2);
      // Left torn half
      const lg = svgEl('g', { transform: `translate(${(cx - split).toFixed(1)}, ${cy}) rotate(${(-tilt).toFixed(1)})` });
      lg.appendChild(svgEl('path', { d: 'M -250 -230 L 0 -230 L -18 -150 L 14 -72 L -16 14 L 18 96 L -12 170 L 0 230 L -250 230 Z', fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2.8 }));
      lg.appendChild(svgEl('rect', { x: -250, y: -230, width: 106, height: 32, rx: 4, fill: PALETTE.vermilion }));
      lg.appendChild(svgEl('rect', { x: -210, y: -120, width: 164, height: 14, rx: 7, fill: PALETTE.hairline }));
      lg.appendChild(svgEl('rect', { x: -210, y: -64, width: 146, height: 14, rx: 7, fill: PALETTE.hairline }));
      stage.appendChild(lg);
      // Right torn half
      const rg = svgEl('g', { transform: `translate(${(cx + split).toFixed(1)}, ${cy}) rotate(${tilt.toFixed(1)})` });
      rg.appendChild(svgEl('path', { d: 'M 0 -230 L 250 -230 L 250 230 L 0 230 L -12 170 L 18 96 L -16 14 L 14 -72 L -18 -150 Z', fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2.8 }));
      rg.appendChild(svgEl('rect', { x: 46, y: -120, width: 160, height: 14, rx: 7, fill: PALETTE.hairline }));
      rg.appendChild(svgEl('rect', { x: 46, y: -64, width: 132, height: 14, rx: 7, fill: PALETTE.hairline }));
      stage.appendChild(rg);
      // Vertical tear tension spark during Beat 1
      stage.appendChild(svgEl('line', { x1: cx, y1: 280, x2: cx, y2: lerp(280, 770, beat1).toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 3.5, 'stroke-dasharray': '6 6', opacity: (1 - beat2 * 0.6).toFixed(3) }));
      drawEnactmentTag(stage, 148, 246, '情绪隐喻 · 演绎');
    } else if (motif === 'script_story_reveal') {
      // Drafting story-frame pulling back cleanly with a calm ochre '假想故事 · 演绎' seal stamp!
      const sx = 136;
      const sy = 198;
      const sw = 918;
      const sh = 602;
      stage.appendChild(svgEl('rect', { x: sx, y: sy, width: sw, height: sh, rx: 14, fill: PALETTE.paperDeep, stroke: PALETTE.inkSoft, 'stroke-width': 2.2, 'stroke-dasharray': '12 8' }));
      // Inner sketch receding slightly as framing pulls back in Beat 1
      const sc = lerp(1.0, 0.84, beat1);
      const cx = sx + sw / 2;
      const cy = sy + sh / 2;
      const inner = svgEl('g', { transform: `translate(${cx}, ${cy}) scale(${sc.toFixed(3)}) translate(${-cx}, ${-cy})`, opacity: lerp(0.95, 0.45, beat1).toFixed(3) });
      drawChangeOrderProp(inner, cx - 120, cy, 1.35, { rotate: -5 });
      inner.appendChild(svgEl('rect', { x: cx + 70, y: cy - 110, width: 210, height: 220, rx: 8, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.5 }));
      stage.appendChild(inner);
      // Clear editorial stamp settling in Beat 2: '假想开场 · 演绎'
      const sg = svgEl('g', { transform: `translate(${cx}, ${cy}) rotate(-8) scale(${lerp(1.25, 1.0, beat2).toFixed(3)})`, opacity: clamp(beat2 * 1.4, 0.15, 1).toFixed(3) });
      sg.appendChild(svgEl('rect', { x: -186, y: -56, width: 372, height: 112, rx: 14, fill: PALETTE.cream, stroke: PALETTE.ochre, 'stroke-width': 5 }));
      sg.appendChild(svgEl('text', { x: 0, y: 14, 'text-anchor': 'middle', fill: PALETTE.ochre, 'font-family': FONT_FAMILY, 'font-size': 42, 'font-weight': 700 }, '假想故事 · 演绎'));
      stage.appendChild(sg);
      drawEnactmentTag(stage, sx + 26, sy + 22, '虚构明示 · 演绎');
    } else if (motif === 'single_story_not_verdict') {
      // One tiny folded anecdote sheet on left ≠ massive complex architecture on right
      drawChangeOrderProp(stage, 360, 540, 1.05, { rotate: -6 });
      stage.appendChild(svgEl('text', { x: 360, y: 716, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '单个假想故事'));

      // Center cautious '≠' lens divider
      stage.appendChild(svgEl('line', { x1: 720, y1: 274, x2: 720, y2: 774, stroke: PALETTE.vermilion, 'stroke-width': 3.5, 'stroke-dasharray': '10 8' }));
      stage.appendChild(svgEl('circle', { cx: 720, cy: 524, r: 44, fill: PALETTE.vermilion, opacity: clamp(beat1 * 1.3, 0.3, 1).toFixed(3) }));
      stage.appendChild(svgEl('text', { x: 720, y: 539, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 42, 'font-weight': 700 }, '?'));

      // Right architectural complex silhouette expanding across Beat 2
      const bx = 860;
      const bw = 900;
      const yBase = 754;
      const heights = [240, 360, 290, 410, 260];
      for (let i = 0; i < heights.length; i++) {
        const bh = heights[i] * clamp(beat2 * 1.35 - i * 0.08, 0.25, 1);
        stage.appendChild(svgEl('rect', { x: bx + i * 176, y: (yBase - bh).toFixed(1), width: 150, height: bh.toFixed(1), rx: 6, fill: i === 3 ? PALETTE.slate : PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.2 }));
        // Window grids and a shared street make these offices legible as buildings.
        for (let floor = 0; floor * 44 + 38 < bh; floor++) {
          for (let col = 0; col < 3; col++) {
            stage.appendChild(svgEl('rect', { x: bx + i * 176 + 16 + col * 42,
              y: yBase - 38 - floor * 44, width: 31, height: 24,
              fill: i === 3 ? PALETTE.ochreWash : PALETTE.cream, stroke: PALETTE.slate }));
          }
        }
      }
      stage.appendChild(svgEl('text', { x: bx + bw / 2, y: 794, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '一家公司的日常运转'));
      drawEnactmentTag(stage, 148, 260, '样本边界 · 演绎');
    } else if (motif === 'who_pays_the_cost') {
      // Editorial balance beam: Single paper Change Order on left vs real waiting hours & footsteps on right
      const cx = 560;
      const py = 468;
      const tilt = lerp(-8, 10, beat2);
      stage.appendChild(svgEl('polygon', { points: `${cx},${py} ${cx - 42},766 ${cx + 42},766`, fill: PALETTE.paperDeep, stroke: PALETTE.ink, 'stroke-width': 3 }));
      const beam = svgEl('g', { transform: `translate(${cx}, ${py}) rotate(${tilt.toFixed(2)})` });
      beam.appendChild(svgEl('line', { x1: -360, y1: 0, x2: 360, y2: 0, stroke: PALETTE.ink, 'stroke-width': 6, 'stroke-linecap': 'round' }));
      drawChangeOrderProp(beam, -300, -84, 0.86, { rotate: -4 });
      // Right pan: waiting clock + corridor steps weighing down heavily
      beam.appendChild(svgEl('circle', { cx: 300, cy: -74, r: 68, fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, 'stroke-width': 3 }));
      beam.appendChild(svgEl('line', { x1: 300, y1: -74, x2: 300, y2: -118, stroke: PALETTE.vermilion, 'stroke-width': 4 }));
      beam.appendChild(svgEl('line', { x1: 300, y1: -74, x2: 336, y2: -60, stroke: PALETTE.vermilion, 'stroke-width': 4 }));
      stage.appendChild(beam);
      stage.appendChild(svgEl('circle', { cx, cy: py, r: 12, fill: PALETTE.ink }));
      stage.appendChild(svgEl('text', { x: 1152, y: 586, fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '时间与返工，谁在买单？'));
      drawEnactmentTag(stage, 148, 224, '成本权衡 · 演绎');
    } else if (motif === 'reports_side_by_side') {
      // Overhead archival desk: two bound public annual reports placed neatly side by side (ZERO bar/line charts!)
      stage.appendChild(svgEl('rect', { x: 148, y: 236, width: 1624, height: 576, rx: 14, fill: '#E5E0D5', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const books = [
        { x: lerp(240, 320, beat1), label: '公开年报 · 甲', accent: PALETTE.pine, wash: PALETTE.pineWash },
        { x: lerp(1160, 1080, beat1), label: '公开年报 · 乙', accent: PALETTE.slate, wash: PALETTE.slateWash },
      ];
      for (let i = 0; i < 2; i++) {
        const b = books[i];
        drawHandBox(stage, b.x, 306, 520, 444, { fill: PALETTE.cream, stroke: b.accent, strokeWidth: 3, seed: 34 + i });
        stage.appendChild(svgEl('rect', { x: b.x, y: 306, width: 34, height: 444, fill: b.accent }));
        stage.appendChild(svgEl('rect', { x: b.x + 76, y: 376, width: 368, height: 78, rx: 8, fill: b.wash }));
        stage.appendChild(svgEl('text', { x: b.x + 260, y: 426, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, b.label));
        stage.appendChild(svgEl('rect', { x: b.x + 96, y: 526, width: 320, height: 12, rx: 6, fill: PALETTE.hairline }));
        stage.appendChild(svgEl('rect', { x: b.x + 96, y: 566, width: 250, height: 12, rx: 6, fill: PALETTE.hairline }));
      }
      stage.appendChild(svgEl('text', { x: 960, y: 788, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700, opacity: beat2.toFixed(3) }, '仅从公开材料看体量与管理边界'));
      drawEnactmentTag(stage, 174, 260, '年报对照 · 演绎');
    } else if (motif === 'scale_crowd_a') {
      // Pure calm scale-background dot-field (ZERO bar charts, ZERO line charts, ZERO hardcoded figures!)
      stage.appendChild(svgEl('rect', { x: 124, y: 240, width: 1672, height: 564, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const cols = 22;
      const rows = 8;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const reveal = clamp(sweep * 1.4 - (c / cols) * 0.45, 0, 1);
          if (reveal <= 0.02) continue;
          stage.appendChild(
            svgEl('circle', {
              cx: 214 + c * 70,
              cy: 334 + r * 52,
              r: (10 * reveal).toFixed(1),
              fill: PALETTE.slate,
              opacity: (0.28 + 0.42 * reveal).toFixed(3),
            })
          );
        }
      }
      drawHandBox(stage, 1180, 696, 574, 78, { fill: PALETTE.slateWash, stroke: PALETTE.slate, strokeWidth: 2, shadow: false, seed: 42 });
      stage.appendChild(svgEl('text', { x: 1467, y: 745, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 25, 'font-weight': 700 }, '规模背景点阵 · 不代表审批负担'));
      drawEnactmentTag(stage, 152, 264, '规模背景 · 演绎');
    } else if (motif === 'scale_crowd_b') {
      // Companion architectural horizon skyline (distinct from dot-field, ZERO bar/line charts, ZERO hardcoded numbers!)
      const yBase = 758;
      stage.appendChild(svgEl('rect', { x: 118, y: 204, width: 956, height: 598, rx: 14, fill: PALETTE.slateWash, opacity: 0.6 }));
      stage.appendChild(svgEl('line', { x1: 158, y1: yBase, x2: 1034, y2: yBase, stroke: PALETTE.inkSoft, 'stroke-width': 3 }));
      const spans = [
        { x: 186, w: 164, h: 210 },
        { x: 374, w: 220, h: 310 },
        { x: 618, w: 186, h: 256 },
        { x: 828, w: 170, h: 196 },
      ];
      for (let i = 0; i < spans.length; i++) {
        const sp = spans[i];
        const h = sp.h * clamp(beat1 * 1.3 - i * 0.12, 0.25, 1);
        stage.appendChild(svgEl('rect', { x: sp.x, y: (yBase - h).toFixed(1), width: sp.w, height: h.toFixed(1), rx: 5, fill: PALETTE.cream, stroke: PALETTE.slate, 'stroke-width': 2.4 }));
        for (let wy = yBase - h + 28; wy < yBase - 18; wy += 34) {
          stage.appendChild(svgEl('line', { x1: sp.x + 18, y1: wy.toFixed(1), x2: sp.x + sp.w - 18, y2: wy.toFixed(1), stroke: PALETTE.slateLight, 'stroke-width': 2, opacity: 0.65 }));
        }
      }
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '同为大型组织 · 体量参照'));
      drawEnactmentTag(stage, 146, 228, '体量参照 · 演绎');
    } else if (motif === 'different_work_scopes') {
      // Two completely different physical workbench rooms side by side (multi-domain devices/cloud vs focused telecom stations)
      // Left room: Multi-product workbench
      drawHandBox(stage, 136, 240, 780, 562, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 44 });
      stage.appendChild(svgEl('text', { x: 526, y: 304, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '多业务工位群'));
      const leftIcons = [
        { x: 240, y: 386, w: 164, h: 112, label: '终端硬件' },
        { x: 454, y: 386, w: 164, h: 112, label: '通信设备' },
        { x: 668, y: 386, w: 164, h: 112, label: '云与车端' },
        { x: 344, y: 556, w: 364, h: 120, label: '多条产线并行' },
      ];
      for (let i = 0; i < leftIcons.length; i++) {
        const ic = leftIcons[i];
        const a = clamp(beat1 * 1.4 - i * 0.14, 0.2, 1);
        const g = svgEl('g', { opacity: a.toFixed(3) });
        drawHandBox(g, ic.x, ic.y, ic.w, ic.h, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 2.2, shadow: false, seed: 45 + i });
        g.appendChild(svgEl('text', { x: ic.x + ic.w / 2, y: ic.y + ic.h / 2 + 8, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 22, 'font-weight': 700 }, ic.label));
        stage.appendChild(g);
      }

      // Right room: Focused telecom network desk
      drawHandBox(stage, 1004, 240, 780, 562, { fill: PALETTE.slateWash, stroke: PALETTE.slate, strokeWidth: 2.6, seed: 49 });
      stage.appendChild(svgEl('text', { x: 1394, y: 304, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '聚焦主航道工位'));
      // Stylized telecom antenna tower silhouette + network nodes
      const tx = 1394;
      stage.appendChild(svgEl('path', { d: `M ${tx} 376 L ${tx - 78} 690 M ${tx} 376 L ${tx + 78} 690 M ${tx - 46} 560 L ${tx + 46} 560 M ${tx - 62} 632 L ${tx + 62} 632`, fill: 'none', stroke: PALETTE.slate, 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      for (let r = 1; r <= 3; r++) {
        stage.appendChild(svgEl('circle', { cx: tx, cy: 376, r: (r * 38 * clamp(beat2 * 1.3, 0.25, 1)).toFixed(1), fill: 'none', stroke: PALETTE.pine, 'stroke-width': 2.5, opacity: (0.75 - r * 0.18).toFixed(3) }));
      }
      drawEnactmentTag(stage, 164, 746, '业务差异 · 演绎');
    } else if (motif === 'badges_not_wait_time') {
      // Hanging lanyard ID badges (工牌) ≠ Change Order waiting beneath a corridor wall clock!
      stage.appendChild(svgEl('rect', { x: 124, y: 244, width: 1672, height: 556, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      // Left: Row of 4 hanging lanyard ID badges
      stage.appendChild(svgEl('line', { x1: 184, y1: 318, x2: 816, y2: 318, stroke: PALETTE.slate, 'stroke-width': 4 }));
      for (let i = 0; i < 4; i++) {
        const bx = 224 + i * 148;
        const swing = Math.sin(beat1 * Math.PI * 2 + i) * 3.5;
        const bg = svgEl('g', { transform: `translate(${bx + 54}, 318) rotate(${swing.toFixed(1)}) translate(${-(bx + 54)}, -318)` });
        bg.appendChild(svgEl('line', { x1: bx + 54, y1: 318, x2: bx + 54, y2: 416, stroke: PALETTE.slateLight, 'stroke-width': 3 }));
        drawHandBox(bg, bx, 416, 108, 152, { fill: PALETTE.slateWash, stroke: PALETTE.slate, strokeWidth: 2.2, shadow: false, seed: 51 + i });
        bg.appendChild(svgEl('circle', { cx: bx + 54, cy: 468, r: 18, fill: PALETTE.cream, stroke: PALETTE.slate, 'stroke-width': 2 }));
        bg.appendChild(svgEl('rect', { x: bx + 22, y: 506, width: 64, height: 10, rx: 5, fill: PALETTE.slateLight }));
        stage.appendChild(bg);
      }
      stage.appendChild(svgEl('text', { x: 500, y: 656, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '工牌总数（静态人头）'));

      // Center bold '≠' divider
      stage.appendChild(svgEl('line', { x1: 960, y1: 278, x2: 960, y2: 766, stroke: PALETTE.vermilion, 'stroke-width': 3.5, 'stroke-dasharray': '10 8' }));
      stage.appendChild(svgEl('circle', { cx: 960, cy: 520, r: 42, fill: PALETTE.vermilion }));
      stage.appendChild(svgEl('text', { x: 960, y: 536, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 42, 'font-weight': 700 }, '≠'));

      // Right: Change Order waiting beneath sweeping wall clock
      const cx = 1440;
      const cy = 436;
      stage.appendChild(svgEl('circle', { cx, cy, r: 96, fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, 'stroke-width': 3 }));
      const ang = -Math.PI / 2 + sweep * Math.PI * 1.8;
      stage.appendChild(svgEl('line', { x1: cx, y1: cy, x2: (cx + Math.cos(ang) * 68).toFixed(1), y2: (cy + Math.sin(ang) * 68).toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 5, 'stroke-linecap': 'round' }));
      drawChangeOrderProp(stage, cx - 180, 626, 0.94, { rotate: -4 });
      stage.appendChild(svgEl('text', { x: cx + 40, y: 656, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '单据实际等待时间'));
      drawEnactmentTag(stage, 152, 742, '指标区分 · 演绎');
    } else if (motif === 'corridor_opening') {
      const x0 = 112;
      const y0 = 228;
      const w = 1696;
      const h = 588;
      const vx = 960;
      const vy = 492;
      stage.appendChild(svgEl('rect', { x: x0, y: y0, width: w, height: h, rx: 14, fill: '#E4DFD4', stroke: PALETTE.hairline, 'stroke-width': 1.8 }));
      stage.appendChild(svgEl('polygon', { points: `${x0},${y0} ${x0 + w},${y0} ${vx + 190},${vy - 96} ${vx - 190},${vy - 96}`, fill: '#EAE5DA' }));
      stage.appendChild(svgEl('polygon', { points: `${x0},${y0 + h} ${x0 + w},${y0 + h} ${vx + 190},${vy + 116} ${vx - 190},${vy + 116}`, fill: '#DAD4C7' }));
      stage.appendChild(svgEl('rect', { x: vx - 190, y: vy - 96, width: 380, height: 212, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2 }));
      const depths = [0.16, 0.42, 0.68, 0.88];
      for (let i = 0; i < depths.length; i++) {
        const d = depths[i];
        const lx = lerp(x0, vx - 190, d);
        const rx = lerp(x0 + w, vx + 190, d);
        const ty = lerp(y0, vy - 96, d);
        const by = lerp(y0 + h, vy + 116, d);
        const dNext = i < depths.length - 1 ? depths[i + 1] : 0.96;
        const lx2 = lerp(x0, vx - 190, dNext);
        const rx2 = lerp(x0 + w, vx + 190, dNext);
        const ty2 = lerp(y0, vy - 96, dNext);
        const by2 = lerp(y0 + h, vy + 116, dNext);
        stage.appendChild(svgEl('polygon', { points: `${lx.toFixed(1)},${(ty + 18 * (1 - d)).toFixed(1)} ${lx2.toFixed(1)},${(ty2 + 18 * (1 - dNext)).toFixed(1)} ${lx2.toFixed(1)},${by2.toFixed(1)} ${lx.toFixed(1)},${by.toFixed(1)}`, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2, opacity: 0.78 }));
        stage.appendChild(svgEl('polygon', { points: `${rx.toFixed(1)},${(ty + 18 * (1 - d)).toFixed(1)} ${rx2.toFixed(1)},${(ty2 + 18 * (1 - dNext)).toFixed(1)} ${rx2.toFixed(1)},${by2.toFixed(1)} ${rx.toFixed(1)},${by.toFixed(1)}`, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2, opacity: 0.78 }));
        const lampLit = clamp(sweep * 1.5 - i * 0.18, 0.25, 1);
        const lw = lerp(240, 62, d);
        const ly = lerp(y0 + 26, vy - 82, d);
        stage.appendChild(svgEl('ellipse', { cx: vx, cy: ly.toFixed(1), rx: (lw * 0.75).toFixed(1), ry: (26 * (1 - d * 0.6)).toFixed(1), fill: PALETTE.ochreLight, opacity: (0.28 * lampLit).toFixed(3) }));
        stage.appendChild(svgEl('rect', { x: (vx - lw / 2).toFixed(1), y: (ly - 5).toFixed(1), width: lw.toFixed(1), height: Math.max(5, 12 * (1 - d * 0.55)).toFixed(1), rx: 4, fill: PALETTE.ochreWash, stroke: PALETTE.ochre, 'stroke-width': 1.5 }));
      }
      stage.appendChild(svgEl('line', { x1: x0, y1: y0 + h, x2: vx - 190, y2: vy + 116, stroke: PALETTE.slate, 'stroke-width': 2 }));
      stage.appendChild(svgEl('line', { x1: x0 + w, y1: y0 + h, x2: vx + 190, y2: vy + 116, stroke: PALETTE.slate, 'stroke-width': 2 }));
      drawChangeOrderProp(stage, vx, lerp(700, 560, sweep), lerp(1.38, 0.88, sweep), { rotate: lerp(-3, 2, sweep) });
      drawEnactmentTag(stage, x0 + 26, y0 + 22, '走廊场景 · 演绎');
    } else if (motif === 'second_return_gate') {
      // Distinct from Shot 3's harsh red bounce: a calm PINE engineering review door gently halts the Change Order for a technical check!
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: 124, y: 244, width: 1672, height: yFloor - 244, rx: 14, fill: PALETTE.pineWash, opacity: 0.45 }));
      stage.appendChild(svgEl('line', { x1: 124, y1: yFloor, x2: 1796, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      // Open engineering office doorway on the right (warm drafting lamp inside)
      stage.appendChild(svgEl('rect', { x: 1180, y: 320, width: 390, height: yFloor - 320, fill: PALETTE.blueprintBg, stroke: PALETTE.pineDark, 'stroke-width': 3 }));
      stage.appendChild(svgEl('text', { x: 1375, y: 404, 'text-anchor': 'middle', fill: PALETTE.blueprintLine, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '第二次拦截 · 图纸室'));
      // Sturdy pine stop bar gently holding the Change Order at the doorway
      stage.appendChild(svgEl('rect', { x: 1136, y: 364, width: 22, height: yFloor - 364, rx: 6, fill: PALETTE.pine }));
      const px = u < 0.5 ? lerp(320, 1024, beat1) : lerp(1024, 920, beat2);
      drawChangeOrderProp(stage, px, 594, 1.08, { pineClip: true, rotate: lerp(2, -4, beat2) });
      stage.appendChild(svgEl('circle', { cx: 1024, cy: 444, r: 34, fill: PALETTE.pine, opacity: beat2.toFixed(3) }));
      stage.appendChild(svgEl('text', { x: 1024, y: 455, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: beat2.toFixed(3) }, '②'));
      drawEnactmentTag(stage, 152, 268, '二次退单 · 演绎');
    } else if (motif === 'master_points_blueprint') {
      // Overhead deep-pine blueprint: experienced engineer's pointer tapping straight onto a pipe joint!
      const bx = 118;
      const by = 186;
      const bw = 956;
      const bh = 622;
      stage.appendChild(svgEl('rect', { x: bx, y: by, width: bw, height: bh, rx: 14, fill: PALETTE.blueprintBg, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
      for (let gx = bx + 64; gx < bx + bw; gx += 64) stage.appendChild(svgEl('line', { x1: gx, y1: by, x2: gx, y2: by + bh, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));
      for (let gy = by + 64; gy < by + bh; gy += 64) stage.appendChild(svgEl('line', { x1: bx, y1: gy, x2: bx + bw, y2: gy, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));

      // Pipe joint technical drawing across blueprint
      const jy = 516;
      stage.appendChild(svgEl('rect', { x: 186, y: jy - 34, width: 816, height: 68, rx: 10, fill: 'none', stroke: PALETTE.blueprintLine, 'stroke-width': 4 }));
      stage.appendChild(svgEl('line', { x1: 604, y1: jy - 52, x2: 604, y2: jy + 52, stroke: PALETTE.ochreLight, 'stroke-width': 5 }));
      stage.appendChild(svgEl('circle', { cx: 604, cy: jy, r: lerp(28, 66, beat2).toFixed(1), fill: 'rgba(231,188,120,0.16)', stroke: PALETTE.ochreLight, 'stroke-width': 3.5 }));

      // Engineer's drafting pencil gliding in from upper-right to tap the exact pipe joint
      const tipX = lerp(920, 616, beat1);
      const tipY = lerp(310, jy - 8, beat1);
      const pG = svgEl('g', { transform: `translate(${tipX.toFixed(1)}, ${tipY.toFixed(1)}) rotate(-38)` });
      pG.appendChild(svgEl('polygon', { points: '0,0 32,-12 32,12', fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2 }));
      pG.appendChild(svgEl('rect', { x: 32, y: -12, width: 220, height: 24, rx: 6, fill: PALETTE.ochre, stroke: PALETTE.ink, 'stroke-width': 2.2 }));
      stage.appendChild(pG);
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '看图纸 · 问承压'));
      drawEnactmentTag(stage, bx + 26, by + 22, '图纸查验 · 演绎', true);
    } else if (motif === 'pipe_pressure_leak') {
      const x0 = 136;
      const y0 = 232;
      const w = 1648;
      const h = 578;
      stage.appendChild(svgEl('rect', { x: x0, y: y0, width: w, height: h, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const sag = 34 * beat1;
      const beamY = 392;
      for (let i = 0; i < 5; i++) {
        const ax = 480 + i * 240;
        const ay1 = lerp(266, 302, beat1);
        stage.appendChild(svgEl('line', { x1: ax, y1: ay1.toFixed(1), x2: ax, y2: (beamY - 26 + sag * 0.5).toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 4, 'stroke-linecap': 'round' }));
        stage.appendChild(svgEl('polygon', { points: `${ax},${(beamY - 12 + sag * 0.5).toFixed(1)} ${ax - 10},${(beamY - 30 + sag * 0.5).toFixed(1)} ${ax + 10},${(beamY - 30 + sag * 0.5).toFixed(1)}`, fill: PALETTE.vermilion }));
      }
      stage.appendChild(svgEl('rect', { x: 268, y: beamY, width: 64, height: 376, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.4 }));
      stage.appendChild(svgEl('rect', { x: 1588, y: beamY, width: 64, height: 376, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.4 }));
      stage.appendChild(svgEl('path', { d: `M 250 ${beamY} Q 960 ${(beamY + sag).toFixed(1)} 1670 ${beamY} L 1670 ${beamY + 42} Q 960 ${(beamY + 42 + sag).toFixed(1)} 250 ${beamY + 42} Z`, fill: PALETTE.pineDark, stroke: PALETTE.ink, 'stroke-width': 2.6 }));

      const pipeY = 534;
      stage.appendChild(svgEl('rect', { x: 332, y: pipeY, width: 1256, height: 42, rx: 14, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.6 }));
      const leakX = 1044;
      stage.appendChild(svgEl('path', { d: `M ${leakX - 10} ${pipeY + 6} L ${leakX + 4} ${pipeY + 24} L ${leakX - 6} ${pipeY + 42}`, fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': 4.5, 'stroke-linecap': 'round', opacity: clamp(beat1 * 1.4, 0.25, 1).toFixed(3) }));

      if (beat2 > 0.04) {
        for (let d = 0; d < 3; d++) {
          const dropT = (beat2 * 2.2 + d * 0.33) % 1;
          const dy = lerp(pipeY + 48, 742, dropT);
          stage.appendChild(svgEl('path', { d: `M ${leakX} ${dy.toFixed(1)} Q ${leakX + 12} ${(dy + 18).toFixed(1)} ${leakX} ${(dy + 26).toFixed(1)} Q ${leakX - 12} ${(dy + 18).toFixed(1)} ${leakX} ${dy.toFixed(1)} Z`, fill: PALETTE.water, opacity: (0.85 * beat2).toFixed(3) }));
        }
        stage.appendChild(svgEl('ellipse', { cx: leakX, cy: 760, rx: lerp(32, 224, beat2).toFixed(1), ry: 22, fill: PALETTE.waterWash, stroke: PALETTE.water, 'stroke-width': 2.4 }));
      }
      stage.appendChild(svgEl('text', { x: 560, y: 716, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '系统承压处，最怕漏水'));
      drawEnactmentTag(stage, x0 + 26, y0 + 22, '承压漏水隐喻 · 演绎');
    } else if (motif === 'catch_real_risk') {
      const bx = 136;
      const by = 224;
      const bw = 1648;
      const bh = 592;
      stage.appendChild(svgEl('rect', { x: bx, y: by, width: bw, height: bh, rx: 16, fill: PALETTE.blueprintBg, stroke: PALETTE.ink, 'stroke-width': 2.8 }));
      for (let gx = bx + 80; gx < bx + bw; gx += 80) stage.appendChild(svgEl('line', { x1: gx, y1: by, x2: gx, y2: by + bh, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));
      for (let gy = by + 80; gy < by + bh; gy += 80) stage.appendChild(svgEl('line', { x1: bx, y1: gy, x2: bx + bw, y2: gy, stroke: PALETTE.blueprintGrid, 'stroke-width': 1 }));

      for (const d of [
        'M 230 390 L 660 390 L 760 490 L 1180 490 L 1280 390 L 1660 390',
        'M 230 620 L 580 620 L 680 540 L 1140 540 L 1240 640 L 1660 640',
        'M 660 390 L 660 680 M 1180 320 L 1180 680',
      ]) {
        stage.appendChild(svgEl('path', { d, fill: 'none', stroke: PALETTE.blueprintLine, 'stroke-width': 3.5, opacity: 0.72 }));
      }
      drawChangeOrderProp(stage, 326, 650, 0.92, { rotate: -6 });

      const faultX = 1180;
      const faultY = 490;
      stage.appendChild(svgEl('circle', { cx: faultX, cy: faultY, r: lerp(14, 24, beat1).toFixed(1), fill: PALETTE.vermilion }));
      stage.appendChild(svgEl('circle', { cx: lerp(480, faultX, beat1).toFixed(1), cy: lerp(520, faultY, beat1).toFixed(1), r: 88, fill: 'none', stroke: PALETTE.ochreLight, 'stroke-width': 3.2, 'stroke-dasharray': '10 6' }));

      if (beat2 > 0.04) {
        stage.appendChild(svgEl('circle', { cx: faultX, cy: faultY, r: lerp(148, 108, beat2).toFixed(1), fill: 'rgba(142,208,194,0.16)', stroke: PALETTE.blueprintLine, 'stroke-width': 5, opacity: beat2.toFixed(3) }));
        stage.appendChild(svgEl('line', { x1: faultX + 92, y1: faultY - 64, x2: faultX + 206, y2: faultY - 118, stroke: PALETTE.blueprintLine, 'stroke-width': 2.8, opacity: beat2.toFixed(3) }));
        stage.appendChild(svgEl('text', { x: faultX + 220, y: faultY - 110, fill: PALETTE.blueprintLine, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: beat2.toFixed(3) }, '拦下真实风险'));
      }
      drawEnactmentTag(stage, bx + 26, by + 22, '蓝图查险 · 演绎', true);
    } else if (motif === 'compare_copy_vs_flood') {
      // Split spatial contrast: Left redundant copying on paper vs Right sturdy pine valve stopping room flood!
      stage.appendChild(svgEl('rect', { x: 124, y: 236, width: 792, height: 568, rx: 14, fill: PALETTE.vermilionWash, opacity: 0.45 }));
      stage.appendChild(svgEl('text', { x: 520, y: 298, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '头一次：多抄一遍'));
      drawChangeOrderProp(stage, 390, 536, 1.0, { rotate: -5 });
      drawChangeOrderProp(stage, lerp(430, 620, beat1), 536, 1.0, { rotate: 4 });

      stage.appendChild(svgEl('rect', { x: 1004, y: 236, width: 792, height: 568, rx: 14, fill: PALETTE.pineWash, opacity: 0.5 }));
      stage.appendChild(svgEl('text', { x: 1400, y: 298, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '第二次：少漏一屋水'));
      // Pipe + pine shut-off valve wheel turning cleanly to stop water rise
      stage.appendChild(svgEl('rect', { x: 1110, y: 492, width: 580, height: 46, rx: 12, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.6 }));
      const vg = svgEl('g', { transform: `translate(1400, 460) rotate(${(beat2 * 180).toFixed(1)})` });
      vg.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 52, fill: 'none', stroke: PALETTE.pine, 'stroke-width': 10 }));
      vg.appendChild(svgEl('line', { x1: -52, y1: 0, x2: 52, y2: 0, stroke: PALETTE.pine, 'stroke-width': 7 }));
      vg.appendChild(svgEl('line', { x1: 0, y1: -52, x2: 0, y2: 52, stroke: PALETTE.pine, 'stroke-width': 7 }));
      stage.appendChild(vg);
      // Receding water level below showing the saved room floor!
      const waterH = lerp(120, 22, beat2);
      stage.appendChild(svgEl('rect', { x: 1110, y: (760 - waterH).toFixed(1), width: 580, height: waterH.toFixed(1), rx: 8, fill: PALETTE.waterWash, stroke: PALETTE.water, 'stroke-width': 2 }));
      drawEnactmentTag(stage, 152, 260, '两回对比 · 演绎');
    } else if (motif === 'tally_blinds_difference') {
      // Two identical flat tally boxes hiding completely different underlying realities (paper copy vs pipe leak!)
      stage.appendChild(svgEl('rect', { x: 136, y: 244, width: 1648, height: 556, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const cols = [
        { cx: 580, top: '退单统计：记一笔', hidden: '其实是重复抄表', col: PALETTE.vermilion },
        { cx: 1340, top: '退单统计：记一笔', hidden: '其实是拦住漏水', col: PALETTE.pine },
      ];
      for (let i = 0; i < 2; i++) {
        const c = cols[i];
        // Identical gray top tally box
        drawHandBox(stage, c.cx - 240, 316, 480, 148, { fill: PALETTE.slateWash, stroke: PALETTE.slate, strokeWidth: 2.6, seed: 61 + i });
        stage.appendChild(svgEl('text', { x: c.cx, y: 400, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, c.top));
        // Curtain lifting during Beat 2 to expose the totally different reality underneath
        const revealY = lerp(494, 546, beat2);
        const rg = svgEl('g', { opacity: clamp(beat2 * 1.4, 0.2, 1).toFixed(3) });
        drawHandBox(rg, c.cx - 240, revealY, 480, 180, { fill: i === 0 ? PALETTE.vermilionWash : PALETTE.pineWash, stroke: c.col, strokeWidth: 2.8, seed: 64 + i });
        rg.appendChild(svgEl('text', { x: c.cx, y: revealY + 102, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, c.hidden));
        stage.appendChild(rg);
      }
      stage.appendChild(svgEl('text', { x: 960, y: 398, 'text-anchor': 'middle', fill: PALETTE.slate, 'font-family': FONT_FAMILY, 'font-size': 40, 'font-weight': 700 }, '='));
      stage.appendChild(svgEl('text', { x: 960, y: 646, 'text-anchor': 'middle', fill: PALETTE.vermilion, 'font-family': FONT_FAMILY, 'font-size': 44, 'font-weight': 700, opacity: beat2.toFixed(3) }, '≠'));
      drawEnactmentTag(stage, 164, 268, '统计盲区 · 演绎');
    } else if (motif === 'supplier_quality_chain') {
      // Spatial workshop-to-assembly quality chain (upstream supplier -> incoming inspection gate -> main line)
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: 124, y: 244, width: 1672, height: yFloor - 244, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      stage.appendChild(svgEl('line', { x1: 180, y1: 540, x2: 1740, y2: 540, stroke: PALETTE.pine, 'stroke-width': 4, 'stroke-dasharray': '10 8' }));
      const stations = [
        { x: 230, w: 320, label: '上游供应商车间', fill: PALETTE.ochreWash, stroke: PALETTE.ochre },
        { x: 800, w: 320, label: '质量查验关口', fill: PALETTE.pineWash, stroke: PALETTE.pine },
        { x: 1370, w: 320, label: '整机装配交付', fill: PALETTE.slateWash, stroke: PALETTE.slate },
      ];
      for (let i = 0; i < stations.length; i++) {
        const s = stations[i];
        const a = clamp(sweep * 1.6 - i * 0.22, 0.25, 1);
        const g = svgEl('g', { opacity: a.toFixed(3) });
        drawHandBox(g, s.x, 404, s.w, 256, { fill: s.fill, stroke: s.stroke, strokeWidth: 2.8, seed: 68 + i });
        g.appendChild(svgEl('text', { x: s.x + s.w / 2, y: 542, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, s.label));
        stage.appendChild(g);
      }
      // Moving quality-checked component gliding along the chain
      stage.appendChild(svgEl('circle', { cx: lerp(390, 1530, sweep).toFixed(1), cy: 360, r: 22, fill: PALETTE.pine, stroke: PALETTE.cream, 'stroke-width': 4 }));
      drawEnactmentTag(stage, 152, 268, '供应链把关 · 演绎');
    } else if (motif === 'safety_brake_gate') {
      // Single sturdy pine safety barrier halting cleanly before a vermilion hazard drop
      const yFloor = 736;
      stage.appendChild(svgEl('rect', { x: 118, y: 204, width: 956, height: 598, rx: 14, fill: PALETTE.pineWash, opacity: 0.45 }));
      stage.appendChild(svgEl('line', { x1: 158, y1: yFloor, x2: 680, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 4 }));
      stage.appendChild(svgEl('rect', { x: 680, y: yFloor - 6, width: 220, height: 34, rx: 6, fill: PALETTE.vermilion }));
      stage.appendChild(svgEl('line', { x1: 900, y1: yFloor, x2: 1034, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 4 }));
      stage.appendChild(svgEl('rect', { x: 636, y: 424, width: 26, height: yFloor - 424, rx: 6, fill: PALETTE.pine }));
      drawChangeOrderProp(stage, lerp(276, 548, beat1), 604, 1.0, { pineClip: true, signed: beat2 > 0.3 });
      if (beat2 > 0.05) {
        stage.appendChild(svgEl('path', { d: 'M 548 510 Q 790 340 976 540', fill: 'none', stroke: PALETTE.pine, 'stroke-width': 4.5, 'stroke-dasharray': '9 6', opacity: beat2.toFixed(3) }));
      }
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '把关的价值：险前刹停'));
      drawEnactmentTag(stage, 146, 228, '安全闸门 · 演绎');
    } else if (motif === 'report_blank_margin') {
      // Open annual report spread: left page shows quality principles, right page "每道关管用吗" is empty dotted space with quiet '?'
      drawHandBox(stage, 672, 186, 1126, 616, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 71 });
      stage.appendChild(svgEl('line', { x1: 1235, y1: 186, x2: 1235, y2: 802, stroke: PALETTE.hairline, 'stroke-width': 3 }));
      // Left page: written quality chapter
      stage.appendChild(svgEl('text', { x: 742, y: 274, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '年报已写：质量与流程'));
      for (let i = 0; i < 6; i++) {
        stage.appendChild(svgEl('rect', { x: 742, y: 326 + i * 58, width: 410 - (i % 2) * 76, height: 14, rx: 7, fill: PALETTE.pineWash, stroke: PALETTE.pine, 'stroke-width': 1.2 }));
      }
      // Right page: blank unanswered question
      stage.appendChild(svgEl('rect', { x: 1304, y: 276, width: 424, height: 444, rx: 12, fill: PALETTE.paper, stroke: PALETTE.vermilion, 'stroke-width': 2.4, 'stroke-dasharray': '9 7' }));
      const qa = clamp(beat2 * 1.4, 0.2, 1);
      stage.appendChild(svgEl('circle', { cx: 1516, cy: 470, r: lerp(38, 56, beat2).toFixed(1), fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, 'stroke-width': 3, opacity: qa.toFixed(3) }));
      stage.appendChild(svgEl('text', { x: 1516, y: 488, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 48, 'font-weight': 700, opacity: qa.toFixed(3) }, '?'));
      stage.appendChild(svgEl('text', { x: 1516, y: 604, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700, opacity: qa.toFixed(3) }, '单道审批有效率：未披露'));
      drawEnactmentTag(stage, 704, 744, '年报空白页 · 演绎');
    } else if (motif === 'matched_pair_setup') {
      // Two aligned matching workbenches on the same baseline ("same year, comparable tasks")
      stage.appendChild(svgEl('rect', { x: 136, y: 240, width: 1648, height: 564, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      stage.appendChild(svgEl('line', { x1: 210, y1: 684, x2: 1710, y2: 684, stroke: PALETTE.pine, 'stroke-width': 4 }));
      stage.appendChild(svgEl('text', { x: 960, y: 744, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '同一年 · 同一风险基准线'));
      const benches = [
        { x: 310, label: '相似任务组 · 甲' },
        { x: 1090, label: '相似任务组 · 乙' },
      ];
      for (let i = 0; i < 2; i++) {
        const b = benches[i];
        const dy = lerp(44, 0, clamp(beat1 * 1.3 - i * 0.14, 0, 1));
        const g = svgEl('g', { transform: `translate(0, ${dy.toFixed(1)})` });
        drawHandBox(g, b.x, 372, 520, 312, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 74 + i });
        drawChangeOrderProp(g, b.x + 260, 504, 0.9, { pineClip: true });
        g.appendChild(svgEl('text', { x: b.x + 260, y: 636, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, b.label));
        stage.appendChild(g);
      }
      stage.appendChild(svgEl('line', { x1: 830, y1: 520, x2: 1090, y2: 520, stroke: PALETTE.pine, 'stroke-width': 3.5, 'stroke-dasharray': '8 6', opacity: beat2.toFixed(3) }));
      drawEnactmentTag(stage, 164, 264, '对照组构想 · 演绎');
    } else if (motif === 'wait_clock_hallway') {
      // Quiet corridor bench where the Change Order sits beneath a large sweeping architectural wall clock (NO fake numbers!)
      stage.appendChild(svgEl('rect', { x: 118, y: 196, width: 956, height: 608, rx: 14, fill: '#E5E0D5', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const cx = 596;
      const cy = 416;
      const r = 164;
      stage.appendChild(svgEl('circle', { cx, cy, r, fill: PALETTE.cream, stroke: PALETTE.ochre, 'stroke-width': 4 }));
      // Sweeping elapsed-wait wedge (pure visual duration, zero fabricated hour numbers)
      const deg = 230 * sweep;
      const endRad = -Math.PI / 2 + (deg * Math.PI) / 180;
      const largeArc = deg > 180 ? 1 : 0;
      if (deg > 2) {
        stage.appendChild(svgEl('path', { d: `M ${cx} ${cy} L ${cx} ${cy - r + 14} A ${r - 14} ${r - 14} 0 ${largeArc} 1 ${(cx + Math.cos(endRad) * (r - 14)).toFixed(1)} ${(cy + Math.sin(endRad) * (r - 14)).toFixed(1)} Z`, fill: PALETTE.ochreWash }));
      }
      stage.appendChild(svgEl('line', { x1: cx, y1: cy, x2: (cx + Math.cos(endRad) * (r - 28)).toFixed(1), y2: (cy + Math.sin(endRad) * (r - 28)).toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 5, 'stroke-linecap': 'round' }));
      stage.appendChild(svgEl('rect', { x: 240, y: 696, width: 712, height: 26, rx: 8, fill: PALETTE.inkSoft }));
      drawChangeOrderProp(stage, cx, 650, 0.92, { rotate: -3 });
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '看点一：等签字耗时'));
      drawEnactmentTag(stage, 146, 220, '候签观察 · 演绎');
    } else if (motif === 'sort_return_reasons') {
      // Desk sorting returned slips into 2 open wooden trays: '重复填表' vs '真查出问题'
      stage.appendChild(svgEl('rect', { x: 136, y: 240, width: 1648, height: 564, rx: 14, fill: '#E6E1D6', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      drawHandBox(stage, 236, 464, 580, 276, { fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, strokeWidth: 3, seed: 81 });
      stage.appendChild(svgEl('text', { x: 526, y: 704, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '篮甲：只是重复填表'));

      drawHandBox(stage, 1104, 464, 580, 276, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 3, seed: 82 });
      stage.appendChild(svgEl('text', { x: 1394, y: 704, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '篮乙：查出真实隐患'));

      // Slips gliding from center top stack into their respective trays
      drawChangeOrderProp(stage, lerp(960, 526, beat1), lerp(346, 558, beat1), 0.78, { rotate: lerp(0, -8, beat1) });
      drawChangeOrderProp(stage, lerp(960, 1394, beat2), lerp(346, 558, beat2), 0.78, { pineClip: true, rotate: lerp(0, 7, beat2) });
      drawEnactmentTag(stage, 164, 264, '退单归因 · 演绎');
    } else if (motif === 'delivery_rework_loop') {
      // Shipping dock door -> customer delivery -> boomerang return loop back to repair bench!
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: 124, y: 244, width: 1672, height: yFloor - 244, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      stage.appendChild(svgEl('line', { x1: 124, y1: yFloor, x2: 1796, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      drawHandBox(stage, 210, 444, 300, 300, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 2.6, shadow: false, seed: 85 });
      stage.appendChild(svgEl('text', { x: 360, y: 604, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '返修工位'));
      drawHandBox(stage, 1410, 444, 300, 300, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.6, shadow: false, seed: 86 });
      stage.appendChild(svgEl('text', { x: 1560, y: 604, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '客户交付口'));
      // Outbound delivery arrow (Beat 1) & boomerang rework return arc (Beat 2)
      stage.appendChild(svgEl('line', { x1: 520, y1: 636, x2: 1400, y2: 636, stroke: PALETTE.pine, 'stroke-width': 4, 'stroke-dasharray': '9 7' }));
      stage.appendChild(svgEl('path', { d: 'M 1400 500 Q 960 286 520 500', fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': 4.5, 'stroke-dasharray': '10 7', opacity: beat2.toFixed(3) }));
      const bx = u < 0.48 ? lerp(540, 1360, beat1) : lerp(1360, 540, beat2);
      const by = u < 0.48 ? 604 : 500 - Math.sin(beat2 * Math.PI) * 108;
      drawHandBox(stage, bx - 46, by - 36, 92, 72, { fill: u < 0.48 ? PALETTE.pine : PALETTE.vermilion, stroke: PALETTE.ink, strokeWidth: 2.4, shadow: false, seed: 88 });
      drawEnactmentTag(stage, 152, 268, '交付返工 · 演绎');
    } else if (motif === 'missing_evidence_blank') {
      // Three quiet empty dotted evidence frames — intellectual honesty: without these facts, no ranking!
      const labels = ['等签字耗时', '重复填表占比', '交付后返工率'];
      for (let i = 0; i < 3; i++) {
        const bx = 196 + i * 524;
        const a = clamp(beat1 * 1.4 - i * 0.14, 0.25, 1);
        const g = svgEl('g', { opacity: a.toFixed(3) });
        drawHandBox(g, bx, 316, 460, 396, { fill: PALETTE.cream, stroke: PALETTE.slate, strokeWidth: 2.6, dash: '10 8', seed: 91 + i });
        g.appendChild(svgEl('circle', { cx: bx + 230, cy: 486, r: 48, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2.4 }));
        g.appendChild(svgEl('text', { x: bx + 230, y: 504, 'text-anchor': 'middle', fill: PALETTE.slate, 'font-family': FONT_FAMILY, 'font-size': 44, 'font-weight': 700 }, '?'));
        g.appendChild(svgEl('text', { x: bx + 230, y: 636, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, `${labels[i]}：缺公开数`));
        stage.appendChild(g);
      }
      stage.appendChild(svgEl('text', { x: 960, y: 782, 'text-anchor': 'middle', fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700, opacity: beat2.toFixed(3) }, '缺实证维度，暂不下轻率结论'));
      drawEnactmentTag(stage, 196, 256, '证据缺口 · 演绎');
    } else if (motif === 'keep_pipe_inspector') {
      // Sunlit drafting alcove: the pipe-inspector's blueprint & valve protected inside a warm pine keep-ring!
      stage.appendChild(svgEl('rect', { x: 118, y: 196, width: 956, height: 608, rx: 14, fill: PALETTE.pineWash, opacity: 0.55 }));
      // Warm skylight beam over the inspector's drafting desk
      stage.appendChild(svgEl('polygon', { points: '340,196 840,196 960,804 220,804', fill: PALETTE.ochreLight, opacity: (0.16 + 0.16 * beat1).toFixed(3) }));
      // Pipe section + pine check badge
      stage.appendChild(svgEl('rect', { x: 256, y: 472, width: 680, height: 60, rx: 14, fill: PALETTE.cream, stroke: PALETTE.pine, 'stroke-width': 3.5 }));
      stage.appendChild(svgEl('circle', { cx: 596, cy: 502, r: lerp(124, 152, beat2).toFixed(1), fill: 'none', stroke: PALETTE.pine, 'stroke-width': 6 }));
      stage.appendChild(svgEl('path', { d: 'M 556 502 L 584 532 L 644 468', fill: 'none', stroke: PALETTE.pine, 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: beat2.toFixed(3) }));
      stage.appendChild(svgEl('text', { x: 1152, y: 584, fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '保留真懂业务的把关人'));
      drawEnactmentTag(stage, 146, 220, '保留把关 · 演绎');
    } else if (motif === 'auto_fill_bridge') {
      // Pine data-bridge automatically carrying the model chip across from attachment to Change Order so nobody copies by hand!
      stage.appendChild(svgEl('rect', { x: 124, y: 244, width: 1672, height: 556, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      drawHandBox(stage, 210, 344, 480, 380, { fill: PALETTE.ochreWash, stroke: PALETTE.ochre, strokeWidth: 2.6, seed: 95 });
      stage.appendChild(svgEl('text', { x: 450, y: 414, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '源附件（已有型号）'));

      drawHandBox(stage, 1230, 344, 480, 380, { fill: PALETTE.pineWash, stroke: PALETTE.pine, strokeWidth: 2.6, seed: 96 });
      stage.appendChild(svgEl('text', { x: 1470, y: 414, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '变更主表（自动带入）'));

      // Clean pine rail & gliding model token
      stage.appendChild(svgEl('line', { x1: 690, y1: 544, x2: 1230, y2: 544, stroke: PALETTE.pine, 'stroke-width': 6 }));
      const chipX = lerp(450, 1470, sweep);
      drawHandBox(stage, chipX - 116, 504, 232, 80, { fill: PALETTE.pine, stroke: PALETTE.ink, strokeWidth: 2.4, shadow: false, seed: 97 });
      stage.appendChild(svgEl('text', { x: chipX.toFixed(1), y: 554, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '型号自动同步 →'));
      drawEnactmentTag(stage, 152, 268, '自动带入 · 演绎');
    } else if (motif === 'everyone_adds_column') {
      // Crowded table overhead: 5 directional vermilion bars bolting extra columns onto the Change Order from every side!
      stage.appendChild(svgEl('rect', { x: 124, y: 240, width: 1672, height: 564, rx: 14, fill: '#E5E0D5', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      // Central core Change Order getting progressively squeezed by bolted-on extra columns
      const coreW = lerp(460, 260, beat2);
      drawHandBox(stage, 960 - coreW / 2, 344, coreW, 384, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.8, seed: 101 });
      stage.appendChild(svgEl('text', { x: 960, y: 544, 'text-anchor': 'middle', fill: PALETTE.ink, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '原核心事项'));

      // Extra columns pushing inward from left & right edges across Beat 1 -> Beat 2
      const addCols = [
        { side: -1, slot: 1, label: '+ 备查栏' },
        { side: 1, slot: 1, label: '+ 会签栏' },
        { side: -1, slot: 2, label: '+ 留痕栏' },
        { side: 1, slot: 2, label: '+ 抄送栏' },
      ];
      for (let i = 0; i < addCols.length; i++) {
        const c = addCols[i];
        const a = clamp(sweep * 1.5 - i * 0.16, 0, 1);
        if (a <= 0.02) continue;
        const targetX = c.side < 0 ? 960 - coreW / 2 - c.slot * 212 : 960 + coreW / 2 + (c.slot - 1) * 212 + 16;
        const startX = c.side < 0 ? 150 : 1620;
        const x = lerp(startX, targetX, a);
        const g = svgEl('g', { opacity: a.toFixed(3) });
        drawHandBox(g, x, 368, 196, 336, { fill: PALETTE.vermilionWash, stroke: PALETTE.vermilion, strokeWidth: 2.4, seed: 103 + i });
        g.appendChild(svgEl('text', { x: (x + 98).toFixed(1), y: 544, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, c.label));
        stage.appendChild(g);
      }
      drawEnactmentTag(stage, 152, 264, '字段膨胀 · 演绎');
    } else if (motif === 'repeat_same_signature') {
      const px = 118;
      const py = 218;
      const pw = 964;
      const ph = 584;
      stage.appendChild(svgEl('rect', { x: px, y: py, width: pw, height: ph, rx: 14, fill: '#222F33' }));
      stage.appendChild(svgEl('ellipse', { cx: px + pw * 0.5, cy: py + ph * 0.52, rx: 460, ry: 270, fill: PALETTE.ochreLight, opacity: 0.14 }));
      drawHandBox(stage, px + 52, py + 114, pw - 104, 376, { fill: PALETTE.cream, stroke: PALETTE.ink, strokeWidth: 2.6, seed: 31 });
      stage.appendChild(svgEl('rect', { x: px + 52, y: py + 114, width: 92, height: 22, rx: 3, fill: PALETTE.vermilion }));

      const slotW = 192;
      const startX = px + 92;
      const sigY = py + 318;
      let penX = startX + 40;
      let penY = sigY;
      for (let i = 0; i < 4; i++) {
        const sx = startX + i * (slotW + 14);
        const slotProg = easeInOutCubic(clamp(sweep * 4 - i, 0, 1));
        stage.appendChild(svgEl('line', { x1: sx + 10, y1: sigY + 46, x2: sx + slotW - 10, y2: sigY + 46, stroke: PALETTE.hairline, 'stroke-width': 2.2 }));
        const d = `M ${sx + 26} ${sigY + 12} Q ${sx + 56} ${sigY - 34} ${sx + 88} ${sigY + 4} T ${sx + 158} ${sigY - 6}`;
        if (slotProg > 0.02) {
          stage.appendChild(svgEl('path', { d, fill: 'none', stroke: PALETTE.vermilion, 'stroke-width': (5.2 - i * 0.65).toFixed(1), 'stroke-linecap': 'round', 'stroke-dasharray': 190, 'stroke-dashoffset': (190 * (1 - slotProg)).toFixed(1), opacity: (1.0 - i * 0.18).toFixed(3) }));
        }
        if (Math.min(3, Math.floor(sweep * 4)) === i) {
          penX = lerp(sx + 26, sx + 158, slotProg);
          penY = sigY - Math.sin(slotProg * Math.PI) * 14;
        }
      }
      const penG = svgEl('g', { transform: `translate(${penX.toFixed(1)}, ${penY.toFixed(1)}) rotate(-38)` });
      penG.appendChild(svgEl('polygon', { points: '0,0 26,-11 26,11', fill: PALETTE.ochreLight, stroke: PALETTE.ink, 'stroke-width': 2 }));
      penG.appendChild(svgEl('rect', { x: 26, y: -12, width: 174, height: 24, rx: 6, fill: PALETTE.vermilion, stroke: PALETTE.ink, 'stroke-width': 2.2 }));
      stage.appendChild(penG);
      stage.appendChild(svgEl('text', { x: 1152, y: 556, fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700, opacity: clamp(beat2 * 1.4, 0.3, 1).toFixed(3) }, '照抄前人笔锋 · 不看正文'));
      drawEnactmentTag(stage, px + 26, py + 22, '机械连签 · 演绎', true);
    } else if (motif === 'door_to_door_queue') {
      const yFloor = 762;
      stage.appendChild(svgEl('rect', { x: 112, y: 248, width: 1696, height: yFloor - 248, rx: 12, fill: '#E5E0D5' }));
      stage.appendChild(svgEl('line', { x1: 112, y1: yFloor, x2: 1808, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      const activeDoor = Math.min(3, Math.floor(sweep * 4));
      for (let i = 0; i < 4; i++) {
        const dx = 212 + i * 392;
        const isPassed = i <= activeDoor;
        stage.appendChild(svgEl('polygon', { points: `${dx + 96},268 ${dx + 148},268 ${dx + 228 + i * 20},${yFloor} ${dx + 16},${yFloor}`, fill: PALETTE.ochreLight, opacity: isPassed ? 0.22 : 0.08 }));
        stage.appendChild(svgEl('rect', { x: dx, y: 356, width: 224, height: yFloor - 356, fill: isPassed ? PALETTE.cream : PALETTE.slateWash, stroke: isPassed ? PALETTE.ochre : PALETTE.slate, 'stroke-width': 2.4 }));
        stage.appendChild(svgEl('rect', { x: dx + 26, y: 392, width: 172, height: 176, rx: 4, fill: PALETTE.slateWash, opacity: 0.7 }));
        stage.appendChild(svgEl('rect', { x: dx + 236, y: 590, width: 78, height: 18, rx: 4, fill: PALETTE.inkSoft }));
      }
      drawChangeOrderProp(stage, lerp(296, 1524, sweep), 598 - Math.abs(Math.sin(sweep * Math.PI * 3)) * 28, 0.92, { rotate: Math.sin(sweep * Math.PI * 6) * 4 });
      drawEnactmentTag(stage, 140, 272, '逐门候签 · 演绎');
    } else if (motif === 'internal_flow') {
      const ax = 128;
      const ay = 236;
      const aw = 1664;
      const ah = 574;
      stage.appendChild(svgEl('rect', { x: ax, y: ay, width: aw, height: ah, rx: 14, fill: PALETTE.cream, stroke: PALETTE.hairline, 'stroke-width': 2 }));
      for (let f = 0; f < 3; f++) {
        stage.appendChild(svgEl('line', { x1: ax + 64, y1: 382 + f * 176, x2: ax + aw - 64, y2: 382 + f * 176, stroke: PALETTE.slate, 'stroke-width': 4 }));
      }
      stage.appendChild(svgEl('line', { x1: 580, y1: 382, x2: 760, y2: 558, stroke: PALETTE.pine, 'stroke-width': 5 }));
      stage.appendChild(svgEl('line', { x1: 1120, y1: 558, x2: 1320, y2: 734, stroke: PALETTE.pine, 'stroke-width': 5 }));
      const flowPath = 'M 280 350 L 580 350 L 760 526 L 1120 526 L 1320 702 L 1640 702';
      stage.appendChild(svgEl('path', { d: flowPath, fill: 'none', stroke: PALETTE.pineWash, 'stroke-width': 18, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      stage.appendChild(svgEl('path', { d: flowPath, fill: 'none', stroke: PALETTE.pine, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': 1850, 'stroke-dashoffset': (1850 * (1 - sweep)).toFixed(1) }));
      const pts = [[280, 350], [580, 350], [760, 526], [1120, 526], [1320, 702], [1640, 702]];
      for (let i = 0; i < 3; i++) {
        const t = clamp(sweep * 1.15 - i * 0.22, 0, 1);
        const seg = Math.min(4, Math.floor(t * 5));
        const lt = t * 5 - seg;
        stage.appendChild(svgEl('circle', { cx: lerp(pts[seg][0], pts[seg + 1][0], lt).toFixed(1), cy: lerp(pts[seg][1], pts[seg + 1][1], lt).toFixed(1), r: 16, fill: i === 0 ? PALETTE.pine : PALETTE.ochre, stroke: PALETTE.cream, 'stroke-width': 3.5 }));
      }
      stage.appendChild(svgEl('text', { x: 1680, y: 312, 'text-anchor': 'end', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 26, 'font-weight': 700 }, '跨层活水流动'));
      drawEnactmentTag(stage, ax + 26, ay + 22, '中庭流动 · 演绎');
    } else if (motif === 'frontline_empower') {
      const x0 = 128;
      const y0 = 240;
      const w = 1664;
      const h = 568;
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: x0, y: y0, width: w, height: h, rx: 14, fill: '#E8E4DA' }));
      stage.appendChild(svgEl('line', { x1: x0, y1: yFloor, x2: x0 + w, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      for (let i = 0; i < 3; i++) {
        const wallH = lerp(420, 48, clamp(beat1 * 1.3 - i * 0.14, 0, 1));
        stage.appendChild(svgEl('rect', { x: 490 + i * 250, y: y0 + 20, width: 18, height: wallH.toFixed(1), rx: 4, fill: PALETTE.slateLight, stroke: PALETTE.slate, 'stroke-width': 1.8, opacity: lerp(0.85, 0.3, beat1).toFixed(3) }));
      }
      stage.appendChild(svgEl('polygon', { points: '1320,240 1792,240 1792,744 1200,744', fill: PALETTE.pineWash, opacity: (0.28 + 0.42 * beat2).toFixed(3) }));
      drawHandBox(stage, 1446, 560, 266, 184, { fill: PALETTE.cream, stroke: PALETTE.pine, strokeWidth: 3, shadow: false, seed: 62 });
      stage.appendChild(svgEl('text', { x: 1579, y: 660, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 30, 'font-weight': 700 }, '一线现场'));
      stage.appendChild(svgEl('line', { x1: 260, y1: 624, x2: lerp(380, 1420, beat2).toFixed(1), y2: 624, stroke: PALETTE.pine, 'stroke-width': 5, 'stroke-dasharray': '10 6' }));
      drawChangeOrderProp(stage, lerp(280, 1340, beat2), 590, 0.96, { signed: beat2 > 0.78 });
      drawEnactmentTag(stage, x0 + 26, y0 + 22, '一线直达 · 演绎');
    } else if (motif === 'compare_two_gates') {
      const yFloor = 744;
      stage.appendChild(svgEl('rect', { x: 120, y: 244, width: 796, height: 556, rx: 14, fill: PALETTE.vermilionWash, opacity: 0.42 }));
      stage.appendChild(svgEl('text', { x: 518, y: 304, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '形式空转：重复设卡'));
      stage.appendChild(svgEl('line', { x1: 154, y1: yFloor, x2: 882, y2: yFloor, stroke: PALETTE.inkSoft, 'stroke-width': 3 }));
      for (let i = 0; i < 4; i++) {
        const gx = 248 + i * 168;
        const gateAng = Math.sin(sweep * Math.PI * 3 + i) * 32;
        stage.appendChild(svgEl('line', { x1: gx, y1: yFloor, x2: gx, y2: 520, stroke: PALETTE.vermilion, 'stroke-width': 6 }));
        stage.appendChild(svgEl('line', { x1: gx, y1: 540, x2: gx + 96, y2: 540, stroke: PALETTE.vermilion, 'stroke-width': 7, 'stroke-linecap': 'round', transform: `rotate(${gateAng.toFixed(1)} ${gx} 540)` }));
      }
      drawChangeOrderProp(stage, 518 + Math.sin(sweep * Math.PI * 4) * 56, 618, 0.78, { rotate: Math.sin(sweep * Math.PI * 4) * 8 });

      stage.appendChild(svgEl('rect', { x: 1004, y: 244, width: 796, height: 556, rx: 14, fill: PALETTE.pineWash, opacity: 0.48 }));
      stage.appendChild(svgEl('text', { x: 1402, y: 304, 'text-anchor': 'middle', fill: PALETTE.pineDark, 'font-family': FONT_FAMILY, 'font-size': 28, 'font-weight': 700 }, '实质把关：险前刹车'));
      stage.appendChild(svgEl('line', { x1: 1038, y1: yFloor, x2: 1480, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      stage.appendChild(svgEl('rect', { x: 1480, y: yFloor - 6, width: 160, height: 34, rx: 6, fill: PALETTE.vermilion }));
      stage.appendChild(svgEl('line', { x1: 1640, y1: yFloor, x2: 1766, y2: yFloor, stroke: PALETTE.ink, 'stroke-width': 3.5 }));
      stage.appendChild(svgEl('rect', { x: 1446, y: 492, width: 22, height: yFloor - 492, rx: 6, fill: PALETTE.pine }));
      drawChangeOrderProp(stage, lerp(1140, 1368, beat1), 626, 0.84, { signed: beat2 > 0.35 });
      if (beat2 > 0.08) {
        stage.appendChild(svgEl('path', { d: 'M 1368 530 Q 1560 400 1710 560', fill: 'none', stroke: PALETTE.pine, 'stroke-width': 4, 'stroke-dasharray': '8 6', opacity: beat2.toFixed(3) }));
      }
      drawEnactmentTag(stage, 144, 268, '双闸对照 · 演绎');
    } else if (motif === 'incentive_fear_blame') {
      const cx = 1236;
      const cy = 496;
      stage.appendChild(svgEl('polygon', { points: '650,180 1810,180 1810,816 560,816', fill: '#E3DDD0' }));
      stage.appendChild(svgEl('polygon', { points: '650,180 1240,180 960,816 560,816', fill: 'rgba(28,38,41,0.06)' }));
      const shields = [{ x: 920, y: 332 }, { x: 1560, y: 318 }, { x: 868, y: 656 }, { x: 1610, y: 642 }, { x: 1240, y: 266 }];
      for (let i = 0; i < shields.length; i++) {
        const s = shields[i];
        const a = clamp(sweep * 1.6 - i * 0.14, 0, 1);
        if (a <= 0.02) continue;
        const nx = lerp(cx, s.x, a);
        const ny = lerp(cy, s.y, a);
        stage.appendChild(svgEl('line', { x1: cx, y1: cy, x2: nx.toFixed(1), y2: ny.toFixed(1), stroke: PALETTE.vermilion, 'stroke-width': 2.6, 'stroke-dasharray': '7 5', opacity: a.toFixed(3) }));
        const sg = svgEl('g', { transform: `translate(${nx.toFixed(1)}, ${ny.toFixed(1)})`, opacity: a.toFixed(3) });
        sg.appendChild(svgEl('path', { d: 'M -34 -30 L 34 -30 L 34 6 Q 34 38 0 50 Q -34 38 -34 6 Z', fill: PALETTE.cream, stroke: PALETTE.vermilion, 'stroke-width': 2.6 }));
        sg.appendChild(svgEl('text', { x: 0, y: 12, 'text-anchor': 'middle', fill: PALETTE.vermilionDark, 'font-family': FONT_FAMILY, 'font-size': 18, 'font-weight': 700 }, '留痕'));
        stage.appendChild(sg);
      }
      drawChangeOrderProp(stage, cx, cy, 1.12, { extraPages: 1 });
      drawEnactmentTag(stage, 680, 206, '防责留痕 · 演绎');
    } else if (motif === 'public_debate_lens') {
      const camScale = lerp(1.24, 1.0, sweep);
      const cx = 960;
      const cy = 530;
      const clipId = 'nl-rev-debate-clip';
      const defs = svgEl('defs');
      const cp = svgEl('clipPath', { id: clipId });
      cp.appendChild(svgEl('rect', { x: 124, y: 224, width: 1672, height: 588, rx: 14 }));
      defs.appendChild(cp);
      stage.appendChild(defs);

      stage.appendChild(svgEl('rect', { x: 124, y: 224, width: 1672, height: 588, rx: 14, fill: '#E5E0D6', stroke: PALETTE.hairline, 'stroke-width': 2 }));
      const inner = svgEl('g', { 'clip-path': `url(#${clipId})` });
      const camG = svgEl('g', { transform: `translate(${cx}, ${cy}) scale(${camScale.toFixed(4)}) translate(${-cx}, ${-cy})` });
      const towers = [
        { x: 210, y: 340, w: 230, h: 450, fill: PALETTE.slateWash },
        { x: 486, y: 286, w: 264, h: 504, fill: PALETTE.paperDeep },
        { x: 800, y: 256, w: 320, h: 534, fill: PALETTE.cream, focus: true },
        { x: 1170, y: 298, w: 264, h: 492, fill: PALETTE.paperDeep },
        { x: 1480, y: 348, w: 230, h: 442, fill: PALETTE.slateWash },
      ];
      for (const t of towers) {
        camG.appendChild(svgEl('rect', { x: t.x, y: t.y, width: t.w, height: t.h, rx: 6, fill: t.fill, stroke: t.focus ? PALETTE.ochre : PALETTE.slate, 'stroke-width': t.focus ? 3 : 2 }));
        for (let wy = t.y + 42; wy < t.y + t.h - 24; wy += 42) {
          camG.appendChild(svgEl('line', { x1: t.x + 18, y1: wy, x2: t.x + t.w - 18, y2: wy, stroke: t.focus ? PALETTE.ochreLight : PALETTE.slateLight, 'stroke-width': 2, opacity: 0.65 }));
        }
      }
      camG.appendChild(svgEl('rect', { x: 842, y: 452, width: 236, height: 52, rx: 6, fill: PALETTE.ochreWash, stroke: PALETTE.ochre, 'stroke-width': 2 }));
      inner.appendChild(camG);
      stage.appendChild(inner);
      drawEnactmentTag(stage, 152, 248, '大型组织群像 · 演绎');
    } else if (motif === 'who_owns_ending') {
      const sx = 112;
      const sy = 186;
      const sw = 964;
      const sh = 626;
      stage.appendChild(svgEl('rect', { x: sx, y: sy, width: sw, height: sh, rx: 14, fill: '#E4DFD4', stroke: PALETTE.hairline, 'stroke-width': 1.8 }));
      for (let i = 0; i < 3; i++) {
        const dx = sx + 96 + i * 288;
        stage.appendChild(svgEl('rect', { x: dx, y: sy + 52, width: 196, height: 312, fill: '#D5D0C5', stroke: PALETTE.slate, 'stroke-width': 2 }));
        stage.appendChild(svgEl('polygon', { points: `${dx},${sy + 52} ${dx + 148},${sy + 68} ${dx + 148},${sy + 350} ${dx},${sy + 364}`, fill: PALETTE.slateWash, stroke: PALETTE.slate, 'stroke-width': 2, opacity: 0.85 }));
      }
      stage.appendChild(svgEl('polygon', { points: `${sx + 380},${sy} ${sx + 584},${sy} ${sx + 740},${sy + sh} ${sx + 224},${sy + sh}`, fill: PALETTE.ochreLight, opacity: lerp(0.14, 0.28, beat1).toFixed(3) }));
      stage.appendChild(svgEl('polygon', { points: `${sx + 124},${sy + 432} ${sx + sw - 124},${sy + 432} ${sx + sw - 46},${sy + sh} ${sx + 46},${sy + sh}`, fill: PALETTE.cream, stroke: PALETTE.ink, 'stroke-width': 2.6 }));
      drawChangeOrderProp(stage, sx + sw / 2, sy + 516, lerp(1.0, 1.12, beat1) * 1.18, { rotate: -2 });

      const lineX = 1144;
      const lineY = 636;
      stage.appendChild(svgEl('line', { x1: lineX, y1: lineY, x2: lineX + 560, y2: lineY, stroke: PALETTE.vermilion, 'stroke-width': 4, 'stroke-dasharray': '10 7' }));
      stage.appendChild(svgEl('text', { x: lineX, y: lineY - 22, fill: PALETTE.inkSoft, 'font-family': FONT_FAMILY, 'font-size': 24, 'font-weight': 700 }, '最终拍板签位（空白）'));
      const qAlpha = clamp(beat2 * 1.4, 0.15, 1);
      const qY = lerp(lineY - 64, lineY - 40, beat2);
      stage.appendChild(svgEl('circle', { cx: lineX + 506, cy: qY.toFixed(1), r: 30, fill: PALETTE.vermilion, opacity: qAlpha.toFixed(3) }));
      stage.appendChild(svgEl('text', { x: lineX + 506, y: (qY + 11).toFixed(1), 'text-anchor': 'middle', fill: '#FFFFFF', 'font-family': FONT_FAMILY, 'font-size': 34, 'font-weight': 700, opacity: qAlpha.toFixed(3) }, '?'));
      drawEnactmentTag(stage, sx + 26, sy + 22, '走廊尽头 · 演绎');
    }
  }

  function mountReviewScene(root, lines, durations) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new Error('mountReviewScene requires a valid DOM root element');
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
      'aria-label': 'Corporate corridor review commentary scene',
      'data-review-scene': 'v2',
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

    // Distinct accounts, never a cumulative time series.
    const reports = [/营销.*指令/, /检查.*靠谱/, /老师.*作业/, /规矩写下来/, /有人负责看/, /受访者.*加班/];
    const survey = cleanLines.length===reports.length &&
      cleanLines.every((line,i)=>reports[i].test(line));
    function testimony(stage, text, u) {
      const ink='#10283d', paper='#fff2d5', accent='#be482e', teal='#236863', gold='#ffca72';
      const add=(g,tag,attrs,value)=>g.appendChild(svgEl(tag,attrs,value));
      const group=(g,transform)=>add(g,'g',{transform});
      const label=(g,x,y,value,size,color)=>add(g,'text',{x,y,fill:color,'font-size':size,
        'font-weight':700,'text-anchor':'middle','font-family':'WenQuanYi Zen Hei, sans-serif'},value);
      const box=(g,x,y,width,height,fill)=>add(g,'rect',{x,y,width,height,fill});
      const stroke=(g,d,color,width)=>add(g,'path',{d,fill:'none',stroke:color,'stroke-width':width,'stroke-linecap':'round'});
      const a=easeInOutCubic(Math.min(1,u*1.6));
      box(stage,0,0,1920,860,teal);
      for(let i=0;i<34;i++) stroke(stage,'M'+(i*84)+' 0 l-860 860','#296e67',4);
      label(stage,960,91,'受访者自述   /   情景演绎',44,paper);
      function page(x,y,angle,name){
        const g=group(stage,'translate('+x+' '+y+') rotate('+angle+')');
        box(g,-204,-285,450,590,ink);
        box(g,-225,-300,450,590,paper);
        label(g,0,-177,name,62,ink);
        for(let i=0;i<6;i++)box(g,-160,i*54-108,i%3===2?190:320,12,'#8d9b91');
        return g;
      }
      if(/加班/.test(text)){
        label(stage,960,323,'多了一项新工作',87,paper);
        const cross=group(stage,'translate(960 465)');
        for(const y of [-17,17])box(cross,-59,y,118,10,gold);
        stroke(cross,'M-39 70 l78 -140',gold,14);
        label(stage,960,684+30*(1-a),'一定要加班',95,gold);
      } else if(/有人负责看/.test(text)){
        const names=['写','查','定规矩'];
        names.forEach((name,i)=>page(960+(i-1)*(210+360*a),482+Math.abs(i-1)*34,(i-1)*8,name));
      } else {
        const edit=/营销/.test(text), check=/检查/.test(text), school=/老师/.test(text);
        const left=page(646,479,-8,edit?'修改指令':check?'原件':school?'课堂笔记':'使用场景');
        const right=page(1240,482,6,edit?'文案':check?'待核稿':school?'作业':'使用规范');
        if(check){
          const lens=group(stage,'translate('+(660+568*a)+' '+(532+32*Math.sin(u*7))+')');
          stroke(lens,'M98 98 L265 265',ink,54);
          add(lens,'circle',{r:151,fill:'#ffffff55',stroke:ink,'stroke-width':24});
          stroke(lens,'M-105 -10 Q-98 -91 -26 -105',paper,13);
        }else if(school){
          label(right,135,151,'？',Math.round(80+110*a),accent);
          stroke(right,'M-154 -20 h'+(211*a),accent,11);
        }else{
          const pen=group(right,'translate('+(-166+330*a)+' 4) rotate(-48)');
          add(pen,'path',{d:'M0 0 L65 -32 H420 V32 H65Z',fill:gold});
          box(pen,65,-32,355,27,accent);
          add(pen,'path',{d:'M0 0 L26 -14 V14Z',fill:ink});
          stroke(right,'M-166 4 h'+(330*a),accent,9);
          if(edit)stroke(left,'M-166 -53 l'+(314*easeOutCubic(Math.min(u*4,1)))+' -13',accent,10);
        }
      }
      label(dynamicRoot,960,990,text,Math.min(66,Math.floor(1670/Array.from(text).length)),ink);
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

      if (survey) {
        svg.setAttribute('data-shot-motif','testimony');
        return testimony(stageGroup,lineText,u);
      }
      renderMotif(stageGroup, motif, u, lineText);
      renderCopy(copyGroup, lineText, idx, cleanLines.length, motif, u);
    }

    seek(0);

    return { seek };
  }

  mountReviewScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountReviewScene = mountReviewScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountReviewScene, classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
