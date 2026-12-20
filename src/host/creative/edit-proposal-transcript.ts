/**
 * C02 · 转写驱动的保护规则：否定、因果、人物身份。
 *
 * 规则只对带标注的转写生效，并且只在能读到的证据上生效：
 *
 *   - 合成转写必须自带 SYNTHETIC_TRANSCRIPT 标注，缺标注一律拒绝。真实口播原料尚未提供，
 *     本包的全部规则验证都跑在合成夹具上；真实素材上的规则效果未验证。
 *   - 真实转写必须带证据路径与摘要，否则拒绝：没有证据的真实转写就是臆造。
 *   - 规则只做可判定的结构判断，不做语义改写、不生成新句子、不猜测说话人。
 *
 * 四类保护：
 *
 *   1. 原话完整：选段边界不得落在任一转写句内部（半开区间比较）。
 *   2. 否定：含否定词的句子与其紧邻的同说话人续句构成一组，只能整组保留或整组舍弃。
 *   3. 因果：显式因果配对，或因标记加果标记的相邻句构成一对，只能成对保留，
 *      且保留时因必须排在果之前。
 *   4. 人物身份：被提到的人物，其引入锚点句必须同时在候选内，否则身份无法还原。
 *
 * 全部违规都带可恢复原因，不做静默修复。
 */

export type TranscriptProvenance = "SYNTHETIC_TRANSCRIPT" | "REAL_TRANSCRIPT";

export interface TranscriptOverlaySegment {
  readonly segment_id: string;
  readonly start_us: number;
  readonly end_us: number;
  readonly text: string;
  readonly speaker_id: string | null;
  /** 本句引入的人物 id（身份锚点）。 */
  readonly introduces: readonly string[];
  /** 本句提到的人物 id。 */
  readonly mentions: readonly string[];
  /** 显式因果配对：本句是 other 的因，或本句是 other 的果。 */
  readonly causal_link: { readonly role: "cause" | "effect"; readonly other_segment_id: string } | null;
}

export interface TranscriptOverlay {
  readonly source_id: string;
  readonly sha256: string;
  readonly provenance: TranscriptProvenance;
  readonly label: string;
  readonly evidence_path: string | null;
  readonly evidence_sha256: string | null;
  readonly language: string | null;
  readonly segments: readonly TranscriptOverlaySegment[];
}

export interface TranscriptSpanFact {
  readonly segment_id: string;
  readonly start_us: number;
  readonly end_us: number;
  readonly speaker_id: string | null;
  readonly text: string;
  readonly has_negation: boolean;
  readonly has_cause_marker: boolean;
  readonly has_effect_marker: boolean;
  readonly introduces: readonly string[];
  readonly mentions: readonly string[];
}

export interface NegationGroup {
  readonly group_id: string;
  readonly segment_ids: readonly string[];
}

export interface CausalPair {
  readonly pair_id: string;
  readonly cause_segment_id: string;
  readonly effect_segment_id: string;
  readonly basis: "explicit" | "marker";
}

export interface IdentityAnchor {
  readonly person_id: string;
  readonly anchor_segment_id: string;
}

export interface TranscriptAnalysis {
  readonly source_id: string;
  readonly sha256: string;
  readonly provenance: TranscriptProvenance;
  readonly label: string;
  readonly spans: readonly TranscriptSpanFact[];
  readonly negation_groups: readonly NegationGroup[];
  readonly causal_pairs: readonly CausalPair[];
  readonly identity_anchors: readonly IdentityAnchor[];
}

export interface ProtectionViolation {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly source_id: string;
  readonly segment_ids: readonly string[];
}

/** 否定词表：命中即视为需要保护的句子。宁可多保护，不做语义猜测。 */
export const NEGATION_MARKERS: readonly string[] = [
  "不", "没", "没有", "别", "并非", "不是", "无法", "不能", "未", "勿", "免得", "不至于", "毫无",
];

/** 因标记与果标记：只用于相邻句配对，不做跨句推理。 */
export const CAUSE_MARKERS: readonly string[] = ["因为", "由于", "既然", "之所以", "起因是"];
export const EFFECT_MARKERS: readonly string[] = ["所以", "因此", "导致", "于是", "结果是", "因而", "造成"];

/** 相邻句之间允许的最大间隔；超过即视为不同的话轮，不自动配对。 */
const CONTIGUOUS_GAP_US = 500_000;

function containsAny(text: string, markers: readonly string[]): boolean {
  return markers.some((marker) => text.includes(marker));
}

/** 覆盖层的结构校验。返回错误列表；空列表表示可用。 */
export function validateTranscriptOverlay(overlay: TranscriptOverlay): string[] {
  const errors: string[] = [];
  if (!/^[a-f0-9]{64}$/u.test(overlay.sha256)) errors.push("sha256 必须是 64 位小写十六进制");
  if (overlay.source_id.length === 0) errors.push("source_id 不能为空");
  if (overlay.provenance === "SYNTHETIC_TRANSCRIPT" && !overlay.label.includes("SYNTHETIC_TRANSCRIPT")) {
    errors.push("合成转写必须带 SYNTHETIC_TRANSCRIPT 标注");
  }
  if (overlay.provenance === "REAL_TRANSCRIPT") {
    if (overlay.evidence_path === null || overlay.evidence_sha256 === null) {
      errors.push("真实转写必须带证据路径与证据摘要");
    } else if (!/^[a-f0-9]{64}$/u.test(overlay.evidence_sha256)) {
      errors.push("真实转写的证据摘要必须是 64 位小写十六进制");
    }
  }
  if (overlay.segments.length === 0) errors.push("转写至少要有一句");

  const seen = new Set<string>();
  let previousEnd = -1;
  for (const segment of overlay.segments) {
    if (segment.segment_id.length === 0) errors.push("转写句缺少 segment_id");
    if (seen.has(segment.segment_id)) errors.push("转写句重复：" + segment.segment_id);
    seen.add(segment.segment_id);
    if (!Number.isSafeInteger(segment.start_us) || !Number.isSafeInteger(segment.end_us)) {
      errors.push("转写句 " + segment.segment_id + " 的时间必须是整数微秒");
    } else if (segment.end_us <= segment.start_us) {
      errors.push("转写句 " + segment.segment_id + " 必须是半开区间 [start_us, end_us)");
    } else if (segment.start_us < previousEnd) {
      errors.push("转写句 " + segment.segment_id + " 与前一句重叠或乱序");
    } else {
      previousEnd = segment.end_us;
    }
    if (segment.text.trim().length === 0) errors.push("转写句 " + segment.segment_id + " 文本为空");
    for (const person of [...segment.introduces, ...segment.mentions]) {
      if (person.trim().length === 0) errors.push("转写句 " + segment.segment_id + " 的人物 id 为空");
    }
  }
  for (const segment of overlay.segments) {
    const link = segment.causal_link;
    if (link === null) continue;
    if (!seen.has(link.other_segment_id)) {
      errors.push("转写句 " + segment.segment_id + " 的因果配对指向不存在的 " + link.other_segment_id);
    }
    if (link.other_segment_id === segment.segment_id) {
      errors.push("转写句 " + segment.segment_id + " 不能与自身构成因果配对");
    }
  }
  return errors;
}

/** 把覆盖层分析成可判定的保护结构。调用前必须先通过 validateTranscriptOverlay。 */
export function analyzeTranscript(overlay: TranscriptOverlay): TranscriptAnalysis {
  const spans: TranscriptSpanFact[] = overlay.segments.map((segment) => ({
    segment_id: segment.segment_id,
    start_us: segment.start_us,
    end_us: segment.end_us,
    speaker_id: segment.speaker_id,
    text: segment.text,
    has_negation: containsAny(segment.text, NEGATION_MARKERS),
    has_cause_marker: containsAny(segment.text, CAUSE_MARKERS),
    has_effect_marker: containsAny(segment.text, EFFECT_MARKERS),
    introduces: [...segment.introduces],
    mentions: [...segment.mentions],
  }));

  const negationGroups: NegationGroup[] = [];
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index]!;
    if (!span.has_negation) continue;
    const next = spans[index + 1];
    const contiguous = next !== undefined
      && next.start_us - span.end_us <= CONTIGUOUS_GAP_US
      && (next.speaker_id === span.speaker_id || next.speaker_id === null || span.speaker_id === null);
    negationGroups.push({
      group_id: "negation:" + span.segment_id,
      segment_ids: contiguous ? [span.segment_id, next.segment_id] : [span.segment_id],
    });
  }

  const pairs = new Map<string, CausalPair>();
  const addPair = (causeId: string, effectId: string, basis: "explicit" | "marker"): void => {
    const key = causeId + "->" + effectId;
    if (pairs.has(key)) return;
    pairs.set(key, { pair_id: "causal:" + key, cause_segment_id: causeId, effect_segment_id: effectId, basis });
  };
  for (const segment of overlay.segments) {
    const link = segment.causal_link;
    if (link === null) continue;
    if (link.role === "cause") addPair(segment.segment_id, link.other_segment_id, "explicit");
    else addPair(link.other_segment_id, segment.segment_id, "explicit");
  }
  for (let index = 0; index + 1 < spans.length; index += 1) {
    const cause = spans[index]!;
    const effect = spans[index + 1]!;
    if (effect.start_us - cause.end_us > CONTIGUOUS_GAP_US) continue;
    if (cause.has_cause_marker && effect.has_effect_marker) addPair(cause.segment_id, effect.segment_id, "marker");
  }

  const anchors: IdentityAnchor[] = [];
  for (const span of spans) {
    for (const person of span.introduces) {
      anchors.push({ person_id: person, anchor_segment_id: span.segment_id });
    }
  }

  return {
    source_id: overlay.source_id,
    sha256: overlay.sha256,
    provenance: overlay.provenance,
    label: overlay.label,
    spans,
    negation_groups: negationGroups,
    causal_pairs: [...pairs.values()],
    identity_anchors: anchors,
  };
}

/** 选段区间覆盖到的转写句 id（完全包含才算覆盖）。 */
export function coveredSegmentIds(analysis: TranscriptAnalysis, startUs: number, endUs: number): string[] {
  return analysis.spans
    .filter((span) => span.start_us >= startUs && span.end_us <= endUs)
    .map((span) => span.segment_id);
}

/**
 * 单镜边界检查：区间不得切断任何一句转写。
 *
 * 半开区间比较：区间 [start, end) 与句 [s, e) 有交集但没有完全包含该句，即为切断。
 */
export function checkRangeAgainstTranscript(
  analysis: TranscriptAnalysis,
  startUs: number,
  endUs: number,
): ProtectionViolation[] {
  const violations: ProtectionViolation[] = [];
  for (const span of analysis.spans) {
    const overlap = Math.min(endUs, span.end_us) - Math.max(startUs, span.start_us);
    if (overlap <= 0) continue;
    if (startUs <= span.start_us && endUs >= span.end_us) continue;
    violations.push({
      code: "TRANSCRIPT_SENTENCE_SPLIT",
      detail: "选段 [" + startUs + ", " + endUs + ") 切断了转写句 " + span.segment_id
        + "（[" + span.start_us + ", " + span.end_us + ")）",
      recoverable: true,
      recovery: "把入出点移到该句边界之外，或整句纳入该镜。",
      source_id: analysis.source_id,
      segment_ids: [span.segment_id],
    });
  }
  return violations;
}

export interface CoverageEntry {
  readonly segment_id: string;
  /** 该句在候选中的先后序号（镜序），用于因果顺序判断。 */
  readonly order: number;
}

/**
 * 候选级保护检查：否定组、因果对、人物身份锚点。
 *
 * 只看候选覆盖了哪些句，不看画面内容；顺序用镜序比较。
 */
export function checkCandidateProtection(
  analysis: TranscriptAnalysis,
  coverage: readonly CoverageEntry[],
): ProtectionViolation[] {
  const violations: ProtectionViolation[] = [];
  const order = new Map<string, number>();
  for (const entry of coverage) {
    const previous = order.get(entry.segment_id);
    if (previous === undefined || entry.order < previous) order.set(entry.segment_id, entry.order);
  }

  for (const group of analysis.negation_groups) {
    const covered = group.segment_ids.filter((id) => order.has(id));
    if (covered.length === 0 || covered.length === group.segment_ids.length) continue;
    violations.push({
      code: "NEGATION_GROUP_SPLIT",
      detail: "否定组 " + group.group_id + " 只保留了 " + covered.join(", ")
        + "，其余 " + group.segment_ids.filter((id) => !order.has(id)).join(", ") + " 被舍弃",
      recoverable: true,
      recovery: "整组保留或整组舍弃；不得只留否定句的一半。",
      source_id: analysis.source_id,
      segment_ids: [...group.segment_ids],
    });
  }

  for (const pair of analysis.causal_pairs) {
    const causeCovered = order.has(pair.cause_segment_id);
    const effectCovered = order.has(pair.effect_segment_id);
    if (causeCovered !== effectCovered) {
      violations.push({
        code: "CAUSAL_PAIR_SPLIT",
        detail: "因果对 " + pair.pair_id + "（" + pair.basis + "）只保留了 "
          + (causeCovered ? pair.cause_segment_id : pair.effect_segment_id),
        recoverable: true,
        recovery: "成对保留或成对舍弃；单独保留因或果会让原意反转。",
        source_id: analysis.source_id,
        segment_ids: [pair.cause_segment_id, pair.effect_segment_id],
      });
      continue;
    }
    if (!causeCovered) continue;
    const causeOrder = order.get(pair.cause_segment_id)!;
    const effectOrder = order.get(pair.effect_segment_id)!;
    if (causeOrder > effectOrder) {
      violations.push({
        code: "CAUSAL_ORDER_VIOLATED",
        detail: "因果对 " + pair.pair_id + " 的果（" + pair.effect_segment_id
          + "）排在了因（" + pair.cause_segment_id + "）之前",
        recoverable: true,
        recovery: "调整镜序，使因先于果。",
        source_id: analysis.source_id,
        segment_ids: [pair.cause_segment_id, pair.effect_segment_id],
      });
    }
  }

  const anchorByPerson = new Map<string, string>();
  for (const anchor of analysis.identity_anchors) {
    if (!anchorByPerson.has(anchor.person_id)) anchorByPerson.set(anchor.person_id, anchor.anchor_segment_id);
  }
  for (const span of analysis.spans) {
    if (!order.has(span.segment_id)) continue;
    for (const person of span.mentions) {
      const anchorId = anchorByPerson.get(person);
      if (anchorId === undefined || order.has(anchorId)) continue;
      violations.push({
        code: "IDENTITY_ANCHOR_MISSING",
        detail: "转写句 " + span.segment_id + " 提到人物 " + person
          + "，但引入该人物的锚点句 " + anchorId + " 不在候选内",
        recoverable: true,
        recovery: "把身份锚点句一并纳入候选，或去掉提到该人物的句子。",
        source_id: analysis.source_id,
        segment_ids: [span.segment_id, anchorId],
      });
    }
  }

  return violations;
}
