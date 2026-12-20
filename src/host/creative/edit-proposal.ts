/**
 * C02 · 素材驱动故事与选段（EditProposal）。
 *
 * 输入：NL-016 的片段索引（只读）+ 必留/禁用条件 + 一句目标。
 * 输出：有序选段、备选、依据、音频意图、锁；两种可对照候选；空缺清单；拒绝清单。
 *
 * 硬约束：
 *   - 每镜可追源：source_id、sha256、源 PTS 半开区间与 time_base；同一素材可多次取段。
 *   - 候选不承载播放时钟：任何输出时间线字段都由 assertNoPlaybackClock 拒绝。
 *     输出帧换算在 NL-018 实施。
 *   - 禁用片段、越界区间、无授权引用一律拒绝，并给可恢复原因。
 *   - 索引里权利为 UNKNOWN 的素材不得被当作已授权引用：必须另有授权记录，
 *     或索引权利本身是 recorded 且带证据。
 *   - 派生夹具不得冒充实片：origin 标注为夹具的源必须显式声明允许非真实素材。
 *   - source_audio 只能是 keep / duck / mute；旁白不得隐式覆盖 keep。
 *   - 字幕只输出锚点意图，重映射在 NL-018 实施。
 *   - 转写驱动的保护规则见 edit-proposal-transcript.ts；真实口播原料未提供，
 *     规则只在标注 SYNTHETIC_TRANSCRIPT 的合成夹具上验证。
 */

import type { ProposalSegmentRole, ProposalStrategyKind } from "../../contracts/types.js";
import type { SegmentIndex, SegmentRecord, SourceRecord } from "../assets/segment-index.js";
import { parseTimeBase, ptsToMicroseconds, type TimeBase } from "../assets/segment-index-tools.js";
import {
  analyzeTranscript,
  checkCandidateProtection,
  checkRangeAgainstTranscript,
  coveredSegmentIds,
  validateTranscriptOverlay,
  type CoverageEntry,
  type ProtectionViolation,
  type TranscriptAnalysis,
  type TranscriptOverlay,
} from "./edit-proposal-transcript.js";

export const EDIT_PROPOSAL_SCHEMA = "narralens.edit-proposal@1";
export const EDIT_PROPOSAL_CANDIDATE_SCHEMA = "narralens.edit-proposal.candidate@1";
export const EDIT_PROPOSAL_RUNNER_VERSION = "1";

export type SourceAudioIntent = "keep" | "duck" | "mute";
export type CandidateVariant = "compact" | "full" | "alternate";
export type MaterialClass = "REAL_MATERIAL" | "NON_REAL_FIXTURE";
export type AuthorizationBasis = "EXTERNAL_GRANT" | "INDEX_RIGHTS_RECORDED";
export type TranscriptProtectionState = "VERIFIED_SYNTHETIC" | "VERIFIED_REAL" | "NOT_APPLICABLE_NO_TRANSCRIPT";

export interface ProposalRejection {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly source_id: string | null;
  readonly segment_id: string | null;
  readonly shot_id: string | null;
}

export interface ProposalGap {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly source_id: string | null;
  readonly beat_id: string | null;
}

export interface SourceAuthorization {
  readonly source_id: string;
  readonly sha256: string;
  readonly scope: "edit-selection";
  readonly granted_by: string;
  readonly evidence_path: string;
  readonly evidence_sha256: string;
  readonly note: string | null;
  /** 只有显式声明时，派生/测试夹具才允许进入候选。 */
  readonly allows_non_real_material: boolean;
}

export type MustKeepCondition =
  | {
    readonly kind: "source_range";
    readonly condition_id: string;
    readonly source_id: string;
    readonly time_base: string;
    readonly start_pts: number;
    readonly end_pts: number;
    readonly reason: string;
  }
  | {
    readonly kind: "segment";
    readonly condition_id: string;
    readonly segment_id: string;
    readonly reason: string;
  };

export type ForbiddenCondition =
  | { readonly kind: "source"; readonly condition_id: string; readonly source_id: string; readonly reason: string }
  | { readonly kind: "segment"; readonly condition_id: string; readonly segment_id: string; readonly reason: string }
  | {
    readonly kind: "source_range";
    readonly condition_id: string;
    readonly source_id: string;
    readonly time_base: string;
    readonly start_pts: number;
    readonly end_pts: number;
    readonly reason: string;
  };

export interface StoryBeat {
  readonly beat_id: string;
  readonly intent: string;
  readonly requires_transcript: boolean;
}

export interface AudioOverride {
  readonly shot_id: string;
  readonly source_audio: SourceAudioIntent;
  readonly reason: string;
}

export interface AudioReferenceIntent {
  readonly shot_id: string;
  readonly source_id: string;
  readonly time_base: string;
  readonly start_pts: number;
  readonly end_pts: number;
  readonly reason: string;
}

export interface CandidatePlan {
  readonly candidate_id: string;
  readonly variant: CandidateVariant;
  readonly title: string;
  readonly strategy_kind: ProposalStrategyKind;
  readonly strategy_rationale: string;
  readonly summary: string;
  readonly shot_count: number;
  readonly narration: boolean;
  readonly audio_overrides: readonly AudioOverride[];
}

export interface EditProposalRequest {
  readonly index: SegmentIndex;
  readonly goal: string;
  /** 选段总时长预算，按源时长计（微秒）。不是输出时间线。 */
  readonly budget_us: number;
  readonly authorizations: readonly SourceAuthorization[];
  readonly must_keep: readonly MustKeepCondition[];
  readonly forbidden: readonly ForbiddenCondition[];
  readonly beats: readonly StoryBeat[];
  readonly transcripts: readonly TranscriptOverlay[];
  readonly plans: readonly CandidatePlan[];
  readonly audio_references: readonly AudioReferenceIntent[];
}

export interface ShotAuthorization {
  readonly basis: AuthorizationBasis;
  readonly granted_by: string;
  readonly evidence_path: string;
  readonly evidence_sha256: string;
}

export interface EditProposalShotSource {
  readonly source_id: string;
  readonly sha256: string;
  readonly root: string;
  readonly relative_path: string;
  readonly segment_id: string;
  readonly time_base: string;
  /** 源 PTS 半开区间 [start_pts, end_pts)。 */
  readonly start_pts: number;
  readonly end_pts: number;
  readonly start_us: number;
  readonly end_us: number;
  /** 源帧网格：time_base 与 r_frame_rate 推出的单帧 PTS 跨度。 */
  readonly frame_pts: number;
  readonly source_frame_count: number;
  readonly origin_label: string;
  readonly index_rights_state: "UNKNOWN" | "recorded";
  readonly authorization: ShotAuthorization;
  readonly confidence_level: "high" | "medium" | "low";
  readonly keyframe_sha256s: readonly string[];
}

export interface ShotAudioIntent {
  readonly source_audio: SourceAudioIntent;
  /** 独立声音引用：存在时 source_audio 作用于该引用（换画保原声）。 */
  readonly audio_reference: {
    readonly source_id: string;
    readonly sha256: string;
    readonly time_base: string;
    readonly start_pts: number;
    readonly end_pts: number;
    readonly reason: string;
  } | null;
  readonly narration: { readonly state: "none" | "present"; readonly note: string | null };
  readonly basis: readonly string[];
}

export interface ShotCaptionIntent {
  readonly anchor: "source_transcript" | "none";
  readonly note: string;
}

export interface EditProposalAlternate {
  readonly alternate_id: string;
  readonly source: EditProposalShotSource;
  readonly audio_intent: ShotAudioIntent;
  readonly reason: string;
}

export interface EditProposalShot {
  readonly shot_id: string;
  /** 有序选段的序号；不是播放时钟。 */
  readonly order: number;
  readonly role: ProposalSegmentRole;
  readonly beat_id: string | null;
  readonly source: EditProposalShotSource;
  readonly audio_intent: ShotAudioIntent;
  readonly caption_intent: ShotCaptionIntent;
  readonly rationale: { readonly basis: readonly string[]; readonly detail: string };
  readonly alternates: readonly EditProposalAlternate[];
  readonly lock: { readonly locked: boolean; readonly condition_id: string | null; readonly reason: string | null };
  readonly transcript_protection: {
    readonly state: TranscriptProtectionState;
    readonly covered_segment_ids: readonly string[];
  };
}

export interface EditProposalCandidate {
  readonly schema: typeof EDIT_PROPOSAL_CANDIDATE_SCHEMA;
  readonly candidate_id: string;
  readonly variant: CandidateVariant;
  readonly title: string;
  readonly goal: string;
  readonly strategy: { readonly kind: ProposalStrategyKind; readonly rationale: string };
  readonly summary: string;
  readonly material_class: MaterialClass;
  readonly shots: readonly EditProposalShot[];
  readonly locks: readonly { readonly shot_id: string; readonly condition_id: string; readonly reason: string }[];
  readonly ordering_basis: string;
  readonly total_source_us: number;
  readonly source_frame_total: number;
  readonly distinct_source_ids: readonly string[];
  readonly shots_complete: boolean;
  readonly transcript_protection: {
    readonly state: TranscriptProtectionState;
    readonly verified_sources: readonly string[];
    readonly unverified_sources: readonly string[];
  };
  readonly gaps: readonly ProposalGap[];
}

export interface EditProposalResult {
  readonly schema: typeof EDIT_PROPOSAL_SCHEMA;
  readonly runner_version: string;
  readonly ok: boolean;
  readonly goal: string;
  readonly candidates: readonly EditProposalCandidate[];
  readonly rejections: readonly ProposalRejection[];
  readonly gaps: readonly ProposalGap[];
  readonly pool: {
    readonly authorized_source_ids: readonly string[];
    readonly excluded: readonly { readonly source_id: string; readonly code: string; readonly detail: string; readonly recovery: string }[];
  };
}

export interface ProposedRange {
  readonly source_id: string;
  readonly time_base: string;
  readonly start_pts: number;
  readonly end_pts: number;
}

export interface RangeValidationContext {
  readonly index: SegmentIndex;
  readonly authorizations: readonly SourceAuthorization[];
  readonly forbidden: readonly ForbiddenCondition[];
  readonly transcripts: readonly TranscriptOverlay[];
}

const CANDIDATE_ID_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/u;
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;

function rejection(
  code: string,
  detail: string,
  recovery: string,
  sourceId: string | null = null,
  segmentId: string | null = null,
  shotId: string | null = null,
  recoverable = true,
): ProposalRejection {
  return { code, detail, recoverable, recovery, source_id: sourceId, segment_id: segmentId, shot_id: shotId };
}

function gap(
  code: string,
  detail: string,
  recovery: string,
  sourceId: string | null = null,
  beatId: string | null = null,
  recoverable = true,
): ProposalGap {
  return { code, detail, recoverable, recovery, source_id: sourceId, beat_id: beatId };
}

/** 索引产物的最小结构校验：不接受凭空构造的索引。 */
export function parseSegmentIndex(value: unknown): { ok: true; index: SegmentIndex } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof value !== "object" || value === null) return { ok: false, errors: ["索引不是对象"] };
  const raw = value as Record<string, unknown>;
  if (raw["schema"] !== "narralens.segment-index@1") errors.push("索引 schema 不是 narralens.segment-index@1");
  if (!Array.isArray(raw["sources"])) errors.push("索引缺少 sources 数组");
  else {
    for (const [position, entry] of (raw["sources"] as unknown[]).entries()) {
      if (typeof entry !== "object" || entry === null) {
        errors.push("sources[" + position + "] 不是对象");
        continue;
      }
      const source = entry as Record<string, unknown>;
      for (const key of ["source_id", "sha256", "status", "root", "relative_path"]) {
        if (typeof source[key] !== "string") errors.push("sources[" + position + "]." + key + " 缺失");
      }
      if (typeof source["origin"] !== "object" || source["origin"] === null) {
        errors.push("sources[" + position + "].origin 缺失");
      }
      if (typeof source["rights"] !== "object" || source["rights"] === null) {
        errors.push("sources[" + position + "].rights 缺失");
      }
      if (!Array.isArray(source["segments"])) errors.push("sources[" + position + "].segments 缺失");
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, index: value as SegmentIndex };
}

interface FrameGrid {
  readonly time_base: TimeBase;
  readonly frame_pts: number;
  readonly fps_num: number;
  readonly fps_den: number;
}

function resolveFrameGrid(source: SourceRecord): FrameGrid | null {
  const probe = source.probe;
  if (probe === null || !probe.ok) return null;
  const timeBase = parseTimeBase(probe.time_base);
  if (timeBase === null) return null;
  const rate = probe.r_frame_rate;
  if (rate === null) return null;
  const match = /^(\d+)\/(\d+)$/u.exec(rate);
  if (match === null) return null;
  const fpsNum = Number(match[1]);
  const fpsDen = Number(match[2]);
  if (!Number.isSafeInteger(fpsNum) || !Number.isSafeInteger(fpsDen) || fpsNum <= 0 || fpsDen <= 0) return null;
  if (probe.frame_rate_kind !== "constant_by_rate") return null;
  if (probe.avg_frame_rate !== rate) return null;
  const framePts = (timeBase.den * fpsDen) / (timeBase.num * fpsNum);
  if (!Number.isSafeInteger(framePts) || framePts <= 0) return null;
  return { time_base: timeBase, frame_pts: framePts, fps_num: fpsNum, fps_den: fpsDen };
}

function isNonRealMaterial(source: SourceRecord): boolean {
  return source.origin.label.toUpperCase().includes("FIXTURE");
}

interface ResolvedAuthorization {
  readonly basis: AuthorizationBasis;
  readonly granted_by: string;
  readonly evidence_path: string;
  readonly evidence_sha256: string;
  readonly allows_non_real_material: boolean;
}

function resolveAuthorization(
  source: SourceRecord,
  grants: readonly SourceAuthorization[],
): { ok: true; value: ResolvedAuthorization } | { ok: false; rejection: ProposalRejection } {
  const grant = grants.find((entry) => entry.source_id === source.source_id);
  if (grant !== undefined) {
    if (grant.sha256 !== source.sha256) {
      return {
        ok: false,
        rejection: rejection(
          "AUTHORIZATION_DIGEST_MISMATCH",
          "授权记录绑定的摘要 " + grant.sha256 + " 与索引中的源摘要 " + source.sha256 + " 不一致",
          "源变化后重新取得授权记录；不得沿用旧授权。",
          source.source_id,
        ),
      };
    }
    if (!SHA256_PATTERN.test(grant.evidence_sha256) || grant.evidence_path.length === 0) {
      return {
        ok: false,
        rejection: rejection(
          "AUTHORIZATION_EVIDENCE_MISSING",
          "授权记录缺少可核对的证据路径或证据摘要",
          "补齐授权证据后重试。",
          source.source_id,
        ),
      };
    }
    return {
      ok: true,
      value: {
        basis: "EXTERNAL_GRANT",
        granted_by: grant.granted_by,
        evidence_path: grant.evidence_path,
        evidence_sha256: grant.evidence_sha256,
        allows_non_real_material: grant.allows_non_real_material,
      },
    };
  }
  if (source.rights.state === "recorded"
    && source.rights.evidence_path !== null
    && source.rights.evidence_sha256 !== null
    && SHA256_PATTERN.test(source.rights.evidence_sha256)) {
    return {
      ok: true,
      value: {
        basis: "INDEX_RIGHTS_RECORDED",
        granted_by: source.rights.source_label ?? "INDEX_RIGHTS",
        evidence_path: source.rights.evidence_path,
        evidence_sha256: source.rights.evidence_sha256,
        allows_non_real_material: false,
      },
    };
  }
  if (source.rights.state === "UNKNOWN") {
    return {
      ok: false,
      rejection: rejection(
        "RIGHTS_UNKNOWN_NOT_AUTHORIZED",
        "源 " + source.source_id + " 在索引中的权利状态为 UNKNOWN，且没有外部授权记录",
        "取得绑定该源摘要的授权记录后再引用；UNKNOWN 不得当作已授权。",
        source.source_id,
      ),
    };
  }
  return {
    ok: false,
    rejection: rejection(
      "UNAUTHORIZED_REFERENCE",
      "源 " + source.source_id + " 没有可用的授权记录",
      "补充绑定该源摘要的授权记录后再引用。",
      source.source_id,
    ),
  };
}

function findSource(index: SegmentIndex, sourceId: string): SourceRecord | undefined {
  return index.sources.find((source) => source.source_id === sourceId);
}

function findSegment(index: SegmentIndex, segmentId: string): { source: SourceRecord; segment: SegmentRecord } | undefined {
  for (const source of index.sources) {
    for (const segment of source.segments) {
      if (segment.segment_id === segmentId) return { source, segment };
    }
  }
  return undefined;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return Math.min(aEnd, bEnd) > Math.max(aStart, bStart);
}

function analysisFor(
  analyses: readonly TranscriptAnalysis[],
  sourceId: string,
): TranscriptAnalysis | null {
  return analyses.find((analysis) => analysis.source_id === sourceId) ?? null;
}

/**
 * 单个区间的全部拒绝判定。构建器与负例测试共用同一入口。
 *
 * 判定顺序固定：源存在 → 源状态 → 探测 → time_base → 区间形状 → 越界 → 禁用 →
 * 授权 → 非真实素材 → 帧网格 → 不确定区间 → 转写切断。
 */
export function validateProposedRange(
  context: RangeValidationContext,
  range: ProposedRange,
  shotId: string | null = null,
): ProposalRejection[] {
  const rejections: ProposalRejection[] = [];
  const source = findSource(context.index, range.source_id);
  if (source === undefined) {
    return [rejection(
      "SOURCE_NOT_FOUND",
      "索引中没有 source_id=" + range.source_id,
      "改用索引内已登记的 source_id。",
      range.source_id,
      null,
      shotId,
    )];
  }
  if (source.status !== "indexed") {
    rejections.push(rejection(
      "SOURCE_NOT_INDEXED",
      "源 " + source.source_id + " 的索引状态是 " + source.status,
      "先修复或隔离该源，再重新建索引。",
      source.source_id,
      null,
      shotId,
    ));
    return rejections;
  }
  const probe = source.probe;
  if (probe === null || !probe.ok) {
    rejections.push(rejection(
      "SOURCE_PROBE_FAILED",
      "源 " + source.source_id + " 没有可用的探测结果",
      "重新探测该源后再选段。",
      source.source_id,
      null,
      shotId,
    ));
    return rejections;
  }
  if (probe.time_base !== range.time_base) {
    rejections.push(rejection(
      "TIME_BASE_MISMATCH",
      "请求的 time_base " + range.time_base + " 与索引登记的 " + String(probe.time_base) + " 不一致",
      "用索引登记的 time_base 表达区间。",
      source.source_id,
      null,
      shotId,
    ));
    return rejections;
  }
  if (!Number.isSafeInteger(range.start_pts) || !Number.isSafeInteger(range.end_pts)
    || range.start_pts < 0 || range.end_pts <= range.start_pts) {
    rejections.push(rejection(
      "RANGE_INVALID",
      "区间 [" + range.start_pts + ", " + range.end_pts + ") 不是合法的半开区间",
      "给出满足 0 <= start_pts < end_pts 的整数 PTS。",
      source.source_id,
      null,
      shotId,
    ));
    return rejections;
  }

  const containing = source.segments.find(
    (segment) => range.start_pts >= segment.start_pts && range.end_pts <= segment.end_pts,
  );
  if (containing === undefined) {
    const grid = resolveFrameGrid(source);
    const durationPts = probe.duration_us !== null && grid !== null
      ? Math.round((probe.duration_us * grid.time_base.den) / (grid.time_base.num * 1_000_000))
      : null;
    const beyond = durationPts !== null && range.end_pts > durationPts;
    rejections.push(rejection(
      "OUT_OF_RANGE",
      "区间 [" + range.start_pts + ", " + range.end_pts + ") 不在任何已索引片段内"
        + (beyond ? "，且超出源时长 " + durationPts + " PTS" : ""),
      "改用索引片段 [start_pts, end_pts) 内的区间。",
      source.source_id,
      null,
      shotId,
    ));
    return rejections;
  }

  for (const condition of context.forbidden) {
    if (condition.kind === "source" && condition.source_id === source.source_id) {
      rejections.push(rejection(
        "FORBIDDEN_SOURCE",
        "源 " + source.source_id + " 被禁用条件 " + condition.condition_id + " 排除：" + condition.reason,
        "改用其他已授权源，或解除该禁用条件。",
        source.source_id,
        containing.segment_id,
        shotId,
      ));
    }
    if (condition.kind === "segment" && condition.segment_id === containing.segment_id) {
      rejections.push(rejection(
        "FORBIDDEN_SEGMENT",
        "片段 " + containing.segment_id + " 被禁用条件 " + condition.condition_id + " 排除：" + condition.reason,
        "改用其他片段，或解除该禁用条件。",
        source.source_id,
        containing.segment_id,
        shotId,
      ));
    }
    if (condition.kind === "source_range" && condition.source_id === source.source_id
      && condition.time_base === range.time_base
      && rangesOverlap(range.start_pts, range.end_pts, condition.start_pts, condition.end_pts)) {
      rejections.push(rejection(
        "FORBIDDEN_RANGE",
        "区间与禁用条件 " + condition.condition_id + " 的 [" + condition.start_pts + ", " + condition.end_pts + ") 重叠：" + condition.reason,
        "把入出点移出禁用区间。",
        source.source_id,
        containing.segment_id,
        shotId,
      ));
    }
  }

  const authorization = resolveAuthorization(source, context.authorizations);
  if (!authorization.ok) {
    rejections.push({ ...authorization.rejection, shot_id: shotId });
  } else if (isNonRealMaterial(source) && !authorization.value.allows_non_real_material) {
    rejections.push(rejection(
      "NON_REAL_MATERIAL_NOT_ALLOWED",
      "源 " + source.source_id + " 的来源标注是 " + source.origin.label + "，不是真实素材",
      "改用真实素材；确需技术验证时，授权记录必须显式声明允许非真实素材。",
      source.source_id,
      containing.segment_id,
      shotId,
    ));
  }

  const grid = resolveFrameGrid(source);
  if (grid === null) {
    rejections.push(rejection(
      "FRAME_GRID_UNKNOWN",
      "源 " + source.source_id + " 没有可用的恒定帧率网格（time_base 或帧率不可用/可变）",
      "可变帧率按时间戳处理属于 NL-018；本包只接受恒定帧率源。",
      source.source_id,
      containing.segment_id,
      shotId,
    ));
  } else {
    if (range.start_pts % grid.frame_pts !== 0 || (range.end_pts - range.start_pts) % grid.frame_pts !== 0) {
      rejections.push(rejection(
        "RANGE_NOT_FRAME_ALIGNED",
        "区间没有对齐源帧网格（单帧 " + grid.frame_pts + " PTS）",
        "把入出点对齐到帧网格；本包不改写请求区间。",
        source.source_id,
        containing.segment_id,
        shotId,
      ));
    }
  }

  for (const uncertain of containing.uncertain_intervals) {
    if (rangesOverlap(range.start_pts, range.end_pts, uncertain.start_pts, uncertain.end_pts)) {
      rejections.push(rejection(
        "UNCERTAIN_INTERVAL_OVERLAP",
        "区间与不确定区间 [" + uncertain.start_pts + ", " + uncertain.end_pts + ") 重叠：" + uncertain.reason,
        "避开不确定区间，或先补齐该区间的证据。",
        source.source_id,
        containing.segment_id,
        shotId,
      ));
    }
  }

  const analyses = context.transcripts
    .filter((overlay) => overlay.source_id === source.source_id && overlay.sha256 === source.sha256)
    .map((overlay) => analyzeTranscript(overlay));
  const analysis = analyses[0];
  if (analysis !== undefined) {
    const timeBase = parseTimeBase(range.time_base)!;
    const startUs = ptsToMicroseconds(range.start_pts, timeBase);
    const endUs = ptsToMicroseconds(range.end_pts, timeBase);
    for (const violation of checkRangeAgainstTranscript(analysis, startUs, endUs)) {
      rejections.push(rejection(
        violation.code,
        violation.detail,
        violation.recovery,
        source.source_id,
        containing.segment_id,
        shotId,
        violation.recoverable,
      ));
    }
  }

  return rejections;
}

/** 禁止出现在候选里的播放时钟字段名。 */
const FORBIDDEN_CLOCK_KEY_PATTERNS: readonly RegExp[] = [
  /(^|_)output(_|$)/iu,
  /timeline/iu,
  /playback/iu,
  /(^|_)position(_|$)/iu,
  /(^|_)(start|end)_frame(_|$)/iu,
  /duration_frames/iu,
  /(^|_)frame_index(_|$)/iu,
  /(^|_)offset_frames(_|$)/iu,
  /(^|_)frame_range(_|$)/iu,
  /(^|_)timecode(_|$)/iu,
  /(^|_)sequence_time(_|$)/iu,
];

/** 返回候选里出现的播放时钟字段路径；空数组表示候选不承载播放时钟。 */
export function assertNoPlaybackClock(value: unknown): string[] {
  const hits: string[] = [];
  const walk = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((item, position) => walk(item, path + "[" + position + "]"));
      return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const here = path === "" ? key : path + "." + key;
      if (FORBIDDEN_CLOCK_KEY_PATTERNS.some((pattern) => pattern.test(key))) hits.push(here);
      walk(child, here);
    }
  };
  walk(value, "");
  return hits;
}

interface PoolEntry {
  readonly source: SourceRecord;
  readonly grid: FrameGrid;
  readonly authorization: ResolvedAuthorization;
  readonly material_class: MaterialClass;
  readonly analysis: TranscriptAnalysis | null;
  readonly segments: readonly SegmentRecord[];
}

interface BlockedInterval {
  readonly start_pts: number;
  readonly end_pts: number;
}

function alignUp(value: number, step: number): number {
  const remainder = value % step;
  return remainder === 0 ? value : value + (step - remainder);
}

function findFreeWindow(
  segment: SegmentRecord,
  framePts: number,
  spanPts: number,
  blocked: readonly BlockedInterval[],
): BlockedInterval | null {
  let cursor = alignUp(segment.start_pts, framePts);
  while (cursor + spanPts <= segment.end_pts) {
    const end = cursor + spanPts;
    const hit = blocked.find((interval) => rangesOverlap(cursor, end, interval.start_pts, interval.end_pts));
    if (hit === undefined) return { start_pts: cursor, end_pts: end };
    cursor = alignUp(hit.end_pts, framePts);
  }
  return null;
}

function buildShotSource(
  source: SourceRecord,
  segment: SegmentRecord,
  grid: FrameGrid,
  authorization: ResolvedAuthorization,
  startPts: number,
  endPts: number,
): EditProposalShotSource {
  return {
    source_id: source.source_id,
    sha256: source.sha256,
    root: source.root,
    relative_path: source.relative_path,
    segment_id: segment.segment_id,
    time_base: source.probe!.time_base!,
    start_pts: startPts,
    end_pts: endPts,
    start_us: ptsToMicroseconds(startPts, grid.time_base),
    end_us: ptsToMicroseconds(endPts, grid.time_base),
    frame_pts: grid.frame_pts,
    source_frame_count: (endPts - startPts) / grid.frame_pts,
    origin_label: source.origin.label,
    index_rights_state: source.rights.state,
    authorization: {
      basis: authorization.basis,
      granted_by: authorization.granted_by,
      evidence_path: authorization.evidence_path,
      evidence_sha256: authorization.evidence_sha256,
    },
    confidence_level: segment.confidence.level,
    keyframe_sha256s: segment.keyframes
      .filter((frame) => frame.located && frame.pts >= startPts && frame.pts < endPts)
      .map((frame) => frame.sha256),
  };
}

function deriveAudioIntent(
  source: SourceRecord,
  override: AudioOverride | undefined,
  narration: boolean,
  reference: EditProposalShot["audio_intent"]["audio_reference"],
  shotId: string,
): { ok: true; value: ShotAudioIntent; gap: ProposalGap | null } | { ok: false; rejection: ProposalRejection } {
  const state = source.audio?.state ?? "UNKNOWN";
  const basis: string[] = ["AUDIO_STATE:" + state];
  let natural: SourceAudioIntent;
  let gapEntry: ProposalGap | null = null;
  if (state === "audible") natural = "keep";
  else if (state === "silent" || state === "no_audio_stream") natural = "mute";
  else {
    natural = "mute";
    gapEntry = gap(
      "AUDIO_STATE_UNKNOWN",
      "源 " + source.source_id + " 的声音状态为 UNKNOWN，只能按静音处理",
      "补齐声音证据后重新提案；不得凭 UNKNOWN 声称保留原声。",
      source.source_id,
    );
    basis.push("AUDIO_STATE_UNKNOWN_DEFAULT_MUTE");
  }
  let chosen: SourceAudioIntent = natural;
  if (override !== undefined) {
    chosen = override.source_audio;
    basis.push("AUDIO_OVERRIDE:" + override.reason);
    if ((chosen === "keep" || chosen === "duck") && (state === "no_audio_stream" || state === "UNKNOWN")) {
      return {
        ok: false,
        rejection: rejection(
          "AUDIO_INTENT_UNSUPPORTED",
          "镜 " + shotId + " 要求 source_audio=" + chosen + "，但源声音状态是 " + state,
          "没有可用音轨时只能 mute；补齐音轨后再声明 keep 或 duck。",
          source.source_id,
          null,
          shotId,
        ),
      };
    }
  }
  if (narration && chosen === "keep") {
    return {
      ok: false,
      rejection: rejection(
        "NARRATION_OVER_KEEP",
        "镜 " + shotId + " 声明了旁白，但 source_audio 仍是 keep：旁白不得隐式覆盖原声",
        "显式把该镜 source_audio 改为 duck 或 mute 并记录依据，或去掉旁白。",
        source.source_id,
        null,
        shotId,
      ),
    };
  }
  basis.push("SOURCE_AUDIO:" + chosen);
  return {
    ok: true,
    value: {
      source_audio: chosen,
      audio_reference: reference,
      narration: narration ? { state: "present", note: "旁白意图已登记；不得覆盖 keep 原声" } : { state: "none", note: null },
      basis,
    },
    gap: gapEntry,
  };
}

function roleFor(order: number, total: number, locked: boolean): ProposalSegmentRole {
  if (order === 0) return "anchor";
  if (order === total - 1) return "conclusion";
  return locked ? "context" : "evidence";
}

function validateRequest(request: EditProposalRequest): string[] {
  const errors: string[] = [];
  if (request.goal.trim().length === 0) errors.push("目标句不能为空");
  if (request.goal.length > 4000) errors.push("目标句超过 4000 字符");
  if (!Number.isSafeInteger(request.budget_us) || request.budget_us <= 0) errors.push("budget_us 必须是正整数微秒");
  if (request.plans.length === 0) errors.push("至少要有一个候选计划");
  const candidateIds = new Set<string>();
  const strategyKinds = new Set<string>();
  for (const plan of request.plans) {
    if (!CANDIDATE_ID_PATTERN.test(plan.candidate_id)) errors.push("候选 id 不合法：" + plan.candidate_id);
    if (candidateIds.has(plan.candidate_id)) errors.push("候选 id 重复：" + plan.candidate_id);
    candidateIds.add(plan.candidate_id);
    if (strategyKinds.has(plan.strategy_kind)) errors.push("候选策略重复：" + plan.strategy_kind);
    strategyKinds.add(plan.strategy_kind);
    if (!Number.isSafeInteger(plan.shot_count) || plan.shot_count < 1 || plan.shot_count > 12) {
      errors.push("候选 " + plan.candidate_id + " 的镜数必须在 1..12");
    }
  }
  const conditionIds = new Set<string>();
  for (const condition of [...request.must_keep, ...request.forbidden]) {
    if (conditionIds.has(condition.condition_id)) errors.push("条件 id 重复：" + condition.condition_id);
    conditionIds.add(condition.condition_id);
  }
  for (const grant of request.authorizations) {
    if (!SHA256_PATTERN.test(grant.sha256)) errors.push("授权记录摘要不合法：" + grant.source_id);
    if (grant.evidence_path.length === 0 || !SHA256_PATTERN.test(grant.evidence_sha256)) {
      errors.push("授权记录缺少证据：" + grant.source_id);
    }
    if (grant.scope !== "edit-selection") errors.push("授权范围必须是 edit-selection：" + grant.source_id);
  }
  return errors;
}

interface PlannedShot {
  readonly entry: PoolEntry;
  readonly segment: SegmentRecord;
  readonly start_pts: number;
  readonly end_pts: number;
  readonly locked: boolean;
  readonly condition_id: string | null;
  readonly reason: string;
}

function blockedFor(
  entry: PoolEntry,
  segment: SegmentRecord,
  used: ReadonlyMap<string, readonly BlockedInterval[]>,
  forbidden: readonly ForbiddenCondition[],
): BlockedInterval[] {
  const blocked: BlockedInterval[] = [...(used.get(segment.segment_id) ?? [])];
  for (const condition of forbidden) {
    if (condition.kind === "source_range" && condition.source_id === entry.source.source_id) {
      blocked.push({ start_pts: condition.start_pts, end_pts: condition.end_pts });
    }
  }
  for (const uncertain of segment.uncertain_intervals) {
    blocked.push({ start_pts: uncertain.start_pts, end_pts: uncertain.end_pts });
  }
  return blocked;
}

function buildCandidate(
  request: EditProposalRequest,
  plan: CandidatePlan,
  pool: readonly PoolEntry[],
  analyses: readonly TranscriptAnalysis[],
  mustKeepShots: readonly PlannedShot[],
): { ok: true; candidate: EditProposalCandidate } | { ok: false; rejections: ProposalRejection[] } {
  const rejections: ProposalRejection[] = [];
  const gaps: ProposalGap[] = [];
  const used = new Map<string, BlockedInterval[]>();
  const context: RangeValidationContext = {
    index: request.index,
    authorizations: request.authorizations,
    forbidden: request.forbidden,
    transcripts: request.transcripts,
  };

  if (mustKeepShots.length > plan.shot_count) {
    return {
      ok: false,
      rejections: [rejection(
        "PLAN_SHOT_COUNT_TOO_SMALL",
        "候选 " + plan.candidate_id + " 的镜数 " + plan.shot_count + " 少于必留镜数 " + mustKeepShots.length,
        "提高该候选的镜数，或减少必留条件。",
        null,
        null,
        null,
      )],
    };
  }

  const planned: PlannedShot[] = [];
  let mustKeepUs = 0;
  for (const shot of mustKeepShots) {
    planned.push(shot);
    const list = used.get(shot.segment.segment_id) ?? [];
    list.push({ start_pts: shot.start_pts, end_pts: shot.end_pts });
    used.set(shot.segment.segment_id, list);
    mustKeepUs += ptsToMicroseconds(shot.end_pts, shot.entry.grid.time_base)
      - ptsToMicroseconds(shot.start_pts, shot.entry.grid.time_base);
  }

  const remainingUs = request.budget_us - mustKeepUs;
  if (remainingUs < 0) {
    return {
      ok: false,
      rejections: [rejection(
        "BUDGET_EXCEEDED",
        "必留区间合计 " + mustKeepUs + " 微秒，已超出预算 " + request.budget_us,
        "调大预算或减少必留条件。",
      )],
    };
  }

  const fillCount = plan.shot_count - mustKeepShots.length;
  const targetUs = fillCount === 0 ? 0 : Math.floor(remainingUs / fillCount);
  const fillShots: PlannedShot[] = [];
  for (let slot = 0; slot < fillCount; slot += 1) {
    let allocated: PlannedShot | null = null;
    for (let offset = 0; offset < pool.length && allocated === null; offset += 1) {
      const entry = pool[(slot + offset) % pool.length]!;
      if (entry.analysis !== null) {
        gaps.push(gap(
          "AUTO_FILL_SKIPPED_TRANSCRIPT_SOURCE",
          "源 " + entry.source.source_id + " 带转写覆盖层，自动填充不做整句选段",
          "对带转写的源只能用必留条件显式选段，由整句边界保证原话完整。",
          entry.source.source_id,
        ));
        continue;
      }
      for (const segment of entry.segments) {
        if (request.forbidden.some((condition) => condition.kind === "segment" && condition.segment_id === segment.segment_id)) continue;
        const frames = Math.max(1, Math.round((targetUs * entry.grid.fps_num) / (entry.grid.fps_den * 1_000_000)));
        const spanPts = frames * entry.grid.frame_pts;
        const blocked = blockedFor(entry, segment, used, request.forbidden);
        const window = findFreeWindow(segment, entry.grid.frame_pts, spanPts, blocked);
        if (window === null) continue;
        const candidateRange: ProposedRange = {
          source_id: entry.source.source_id,
          time_base: entry.source.probe!.time_base!,
          start_pts: window.start_pts,
          end_pts: window.end_pts,
        };
        const rangeRejections = validateProposedRange(context, candidateRange);
        if (rangeRejections.length > 0) continue;
        allocated = {
          entry,
          segment,
          start_pts: window.start_pts,
          end_pts: window.end_pts,
          locked: false,
          condition_id: null,
          reason: "按预算填充：源内空闲窗口，帧网格对齐",
        };
        break;
      }
    }
    if (allocated === null) {
      gaps.push(gap(
        "MATERIAL_SHORTFALL",
        "候选 " + plan.candidate_id + " 第 " + (slot + 1) + " 个填充镜没有可用素材",
        "补充已授权素材、放宽预算，或减少该候选的镜数。",
      ));
      continue;
    }
    fillShots.push(allocated);
    const list = used.get(allocated.segment.segment_id) ?? [];
    list.push({ start_pts: allocated.start_pts, end_pts: allocated.end_pts });
    used.set(allocated.segment.segment_id, list);
  }
  planned.push(...fillShots);

  const total = planned.length;
  const shots: EditProposalShot[] = [];
  const claimedBeats = new Set<string>();
  const coverageBySource = new Map<string, CoverageEntry[]>();

  for (const [position, shot] of planned.entries()) {
    const shotId = plan.candidate_id + "-shot-" + (position + 1);
    const entry = shot.entry;
    const sourceRef = buildShotSource(entry.source, shot.segment, entry.grid, entry.authorization, shot.start_pts, shot.end_pts);

    const reference = request.audio_references.find((item) => item.shot_id === shotId) ?? null;
    let audioReference: EditProposalShot["audio_intent"]["audio_reference"] = null;
    if (reference !== null) {
      const referenceSource = findSource(request.index, reference.source_id);
      if (referenceSource === undefined) {
        rejections.push(rejection(
          "AUDIO_REFERENCE_SOURCE_NOT_FOUND",
          "镜 " + shotId + " 的独立声音引用指向不存在的源 " + reference.source_id,
          "改用索引内已登记的源。",
          reference.source_id,
          null,
          shotId,
        ));
        continue;
      }
      const referenceRejections = validateProposedRange(context, {
        source_id: reference.source_id,
        time_base: reference.time_base,
        start_pts: reference.start_pts,
        end_pts: reference.end_pts,
      }, shotId);
      if (referenceRejections.length > 0) {
        rejections.push(...referenceRejections);
        continue;
      }
      if ((referenceSource.audio?.stream_count ?? 0) === 0) {
        rejections.push(rejection(
          "AUDIO_REFERENCE_WITHOUT_STREAM",
          "镜 " + shotId + " 的独立声音引用源没有音轨",
          "改用有音轨的源，或去掉独立声音引用。",
          reference.source_id,
          null,
          shotId,
        ));
        continue;
      }
      audioReference = {
        source_id: referenceSource.source_id,
        sha256: referenceSource.sha256,
        time_base: reference.time_base,
        start_pts: reference.start_pts,
        end_pts: reference.end_pts,
        reason: reference.reason,
      };
    }

    const override = plan.audio_overrides.find((item) => item.shot_id === shotId);
    const audio = deriveAudioIntent(entry.source, override, plan.narration, audioReference, shotId);
    if (!audio.ok) {
      rejections.push(audio.rejection);
      continue;
    }
    if (audio.gap !== null) gaps.push(audio.gap);

    const analysis = analysisFor(analyses, entry.source.source_id);
    const covered = analysis === null ? [] : coveredSegmentIds(analysis, sourceRef.start_us, sourceRef.end_us);
    const protectionState: TranscriptProtectionState = analysis === null
      ? "NOT_APPLICABLE_NO_TRANSCRIPT"
      : (analysis.provenance === "SYNTHETIC_TRANSCRIPT" ? "VERIFIED_SYNTHETIC" : "VERIFIED_REAL");
    if (analysis !== null) {
      const list = coverageBySource.get(entry.source.source_id) ?? [];
      for (const segmentId of covered) list.push({ segment_id: segmentId, order: position });
      coverageBySource.set(entry.source.source_id, list);
    }

    let beatId: string | null = null;
    for (const beat of request.beats) {
      if (claimedBeats.has(beat.beat_id)) continue;
      if (beat.requires_transcript && covered.length === 0) continue;
      beatId = beat.beat_id;
      claimedBeats.add(beat.beat_id);
      break;
    }

    const alternates: EditProposalAlternate[] = [];
    for (let offset = 0; offset < pool.length && alternates.length < 2; offset += 1) {
      const alternateEntry = pool[(position + offset + 1) % pool.length]!;
      if (alternateEntry.analysis !== null) continue;
      for (const segment of alternateEntry.segments) {
        if (request.forbidden.some((condition) => condition.kind === "segment" && condition.segment_id === segment.segment_id)) continue;
        const spanPts = shot.end_pts - shot.start_pts;
        const blocked = blockedFor(alternateEntry, segment, used, request.forbidden);
        const window = findFreeWindow(segment, alternateEntry.grid.frame_pts, spanPts, blocked);
        if (window === null) continue;
        const alternateRange: ProposedRange = {
          source_id: alternateEntry.source.source_id,
          time_base: alternateEntry.source.probe!.time_base!,
          start_pts: window.start_pts,
          end_pts: window.end_pts,
        };
        if (validateProposedRange(context, alternateRange).length > 0) continue;
        const alternateAudio = deriveAudioIntent(alternateEntry.source, undefined, plan.narration, null, shotId);
        if (!alternateAudio.ok) continue;
        alternates.push({
          alternate_id: shotId + "-alt-" + (alternates.length + 1),
          source: buildShotSource(
            alternateEntry.source, segment, alternateEntry.grid, alternateEntry.authorization,
            window.start_pts, window.end_pts,
          ),
          audio_intent: alternateAudio.value,
          reason: alternateEntry.source.source_id === entry.source.source_id
            ? "同一素材的另一段空闲区间"
            : "另一已授权素材的等长区间",
        });
        break;
      }
    }
    if (alternates.length === 0) {
      gaps.push(gap(
        "ALTERNATE_UNAVAILABLE",
        "镜 " + shotId + " 没有可用的备选区间",
        "补充已授权素材后再生成备选。",
        entry.source.source_id,
      ));
    }

    const basis: string[] = [];
    if (shot.locked) basis.push("MUST_KEEP:" + String(shot.condition_id));
    else basis.push("BUDGET_FILL");
    basis.push("AUTHORIZATION:" + entry.authorization.basis);
    basis.push("FRAME_GRID:" + entry.grid.frame_pts);
    basis.push("TRANSCRIPT_PROTECTION:" + protectionState);

    shots.push({
      shot_id: shotId,
      order: position,
      role: roleFor(position, total, shot.locked),
      beat_id: beatId,
      source: sourceRef,
      audio_intent: audio.value,
      caption_intent: covered.length > 0
        ? { anchor: "source_transcript", note: "只输出锚点意图；字幕重映射在 NL-018 实施" }
        : { anchor: "none", note: "该区间没有转写锚点；NL-018 不得凭空生成字幕" },
      rationale: {
        basis,
        detail: shot.locked
          ? "必留条件 " + String(shot.condition_id) + "：" + shot.reason
          : shot.reason,
      },
      alternates,
      lock: {
        locked: shot.locked,
        condition_id: shot.condition_id,
        reason: shot.locked ? shot.reason : null,
      },
      transcript_protection: { state: protectionState, covered_segment_ids: covered },
    });
  }

  if (rejections.length > 0) return { ok: false, rejections };

  for (const beat of request.beats) {
    if (claimedBeats.has(beat.beat_id)) continue;
    gaps.push(gap(
      "BEAT_UNSATISFIED",
      "节拍 " + beat.beat_id + "（" + beat.intent + "）没有可用素材"
        + (beat.requires_transcript ? "：需要带转写的口播素材，当前已授权素材中没有" : ""),
      "补充满足该节拍的已授权素材；缺口不得用派生夹具冒充。",
      null,
      beat.beat_id,
    ));
  }

  const verifiedSources: string[] = [];
  const unverifiedSources: string[] = [];
  for (const sourceId of new Set(shots.map((shot) => shot.source.source_id))) {
    const analysis = analysisFor(analyses, sourceId);
    if (analysis === null) {
      unverifiedSources.push(sourceId);
      continue;
    }
    verifiedSources.push(sourceId);
    const violations: ProtectionViolation[] = checkCandidateProtection(
      analysis,
      coverageBySource.get(sourceId) ?? [],
    );
    for (const violation of violations) {
      rejections.push(rejection(
        violation.code,
        violation.detail,
        violation.recovery,
        violation.source_id,
        null,
        null,
        violation.recoverable,
      ));
    }
  }
  if (rejections.length > 0) return { ok: false, rejections };

  for (const sourceId of unverifiedSources) {
    gaps.push(gap(
      "PROTECTION_UNVERIFIED_NO_TRANSCRIPT",
      "源 " + sourceId + " 没有转写，否定/因果/人物身份保护未在该素材上验证",
      "真实口播原料到位后重新验证；本包不得声称真实素材已验证。",
      sourceId,
    ));
  }

  const totalSourceUs = shots.reduce((sum, shot) => sum + (shot.source.end_us - shot.source.start_us), 0);
  const frameTotal = shots.reduce((sum, shot) => sum + shot.source.source_frame_count, 0);
  const materialClass: MaterialClass = shots.every((shot) => {
    const entry = pool.find((item) => item.source.source_id === shot.source.source_id);
    return entry !== undefined && entry.material_class === "REAL_MATERIAL";
  }) ? "REAL_MATERIAL" : "NON_REAL_FIXTURE";

  const candidate: EditProposalCandidate = {
    schema: EDIT_PROPOSAL_CANDIDATE_SCHEMA,
    candidate_id: plan.candidate_id,
    variant: plan.variant,
    title: plan.title,
    goal: request.goal,
    strategy: { kind: plan.strategy_kind, rationale: plan.strategy_rationale },
    summary: plan.summary,
    material_class: materialClass,
    shots,
    locks: shots
      .filter((shot) => shot.lock.locked)
      .map((shot) => ({
        shot_id: shot.shot_id,
        condition_id: String(shot.lock.condition_id),
        reason: String(shot.lock.reason),
      })),
    ordering_basis: "必留条件按条件顺序优先，其余按已授权素材登记顺序与源内时间推进",
    total_source_us: totalSourceUs,
    source_frame_total: frameTotal,
    distinct_source_ids: [...new Set(shots.map((shot) => shot.source.source_id))],
    shots_complete: shots.length === plan.shot_count,
    transcript_protection: {
      state: verifiedSources.length === 0
        ? "NOT_APPLICABLE_NO_TRANSCRIPT"
        : (verifiedSources.every((id) => analysisFor(analyses, id)?.provenance === "SYNTHETIC_TRANSCRIPT")
          ? "VERIFIED_SYNTHETIC"
          : "VERIFIED_REAL"),
      verified_sources: verifiedSources,
      unverified_sources: unverifiedSources,
    },
    gaps,
  };

  const clockHits = assertNoPlaybackClock(candidate);
  if (clockHits.length > 0) {
    return {
      ok: false,
      rejections: [rejection(
        "PLAYBACK_CLOCK_PRESENT",
        "候选 " + plan.candidate_id + " 出现播放时钟字段：" + clockHits.join(", "),
        "候选不得承载播放时钟；输出帧换算在 NL-018 实施。",
      )],
    };
  }

  return { ok: true, candidate };
}

/**
 * 提案入口。任何拒绝都返回 ok=false 且不产出候选：宁可没有候选，也不产出
 * 违反禁用、越界、授权或保护规则的候选。
 */
export function proposeEditCandidates(request: EditProposalRequest): EditProposalResult {
  const rejections: ProposalRejection[] = [];
  const gaps: ProposalGap[] = [];
  const base = {
    schema: EDIT_PROPOSAL_SCHEMA,
    runner_version: EDIT_PROPOSAL_RUNNER_VERSION,
    goal: request.goal,
  } as const;

  const requestErrors = validateRequest(request);
  if (requestErrors.length > 0) {
    return {
      ...base,
      ok: false,
      candidates: [],
      rejections: requestErrors.map((detail) => rejection(
        "REQUEST_INVALID",
        detail,
        "修正请求后重试。",
      )),
      gaps,
      pool: { authorized_source_ids: [], excluded: [] },
    };
  }

  const analyses: TranscriptAnalysis[] = [];
  for (const overlay of request.transcripts) {
    const errors = validateTranscriptOverlay(overlay);
    if (errors.length > 0) {
      rejections.push(rejection(
        "TRANSCRIPT_OVERLAY_INVALID",
        "转写覆盖层 " + overlay.source_id + " 不合法：" + errors.join("；"),
        "修正转写覆盖层；合成转写必须带 SYNTHETIC_TRANSCRIPT 标注。",
        overlay.source_id,
      ));
      continue;
    }
    const source = findSource(request.index, overlay.source_id);
    if (source === undefined || source.sha256 !== overlay.sha256) {
      rejections.push(rejection(
        "TRANSCRIPT_SOURCE_MISMATCH",
        "转写覆盖层绑定的源或摘要与索引不一致：" + overlay.source_id,
        "转写必须绑定索引中同一源摘要；源变化后重新转写。",
        overlay.source_id,
      ));
      continue;
    }
    analyses.push(analyzeTranscript(overlay));
  }
  if (rejections.length > 0) {
    return {
      ...base,
      ok: false,
      candidates: [],
      rejections,
      gaps,
      pool: { authorized_source_ids: [], excluded: [] },
    };
  }

  const pool: PoolEntry[] = [];
  const excluded: { source_id: string; code: string; detail: string; recovery: string }[] = [];
  for (const source of request.index.sources) {
    if (source.status !== "indexed") {
      excluded.push({
        source_id: source.source_id,
        code: "SOURCE_NOT_INDEXED",
        detail: "索引状态为 " + source.status,
        recovery: "修复或隔离该源后重建索引。",
      });
      continue;
    }
    const grid = resolveFrameGrid(source);
    if (grid === null) {
      excluded.push({
        source_id: source.source_id,
        code: "FRAME_GRID_UNKNOWN",
        detail: "没有可用的恒定帧率网格",
        recovery: "可变帧率按时间戳处理属于 NL-018。",
      });
      continue;
    }
    const authorization = resolveAuthorization(source, request.authorizations);
    if (!authorization.ok) {
      excluded.push({
        source_id: source.source_id,
        code: authorization.rejection.code,
        detail: authorization.rejection.detail,
        recovery: authorization.rejection.recovery,
      });
      continue;
    }
    if (request.forbidden.some((condition) => condition.kind === "source" && condition.source_id === source.source_id)) {
      excluded.push({
        source_id: source.source_id,
        code: "FORBIDDEN_SOURCE",
        detail: "被禁用条件排除",
        recovery: "解除禁用条件或改用其他源。",
      });
      continue;
    }
    const nonReal = isNonRealMaterial(source);
    if (nonReal && !authorization.value.allows_non_real_material) {
      excluded.push({
        source_id: source.source_id,
        code: "NON_REAL_MATERIAL_NOT_ALLOWED",
        detail: "来源标注为 " + source.origin.label + "，不是真实素材",
        recovery: "改用真实素材；派生夹具不得冒充实片。",
      });
      continue;
    }
    pool.push({
      source,
      grid,
      authorization: authorization.value,
      material_class: nonReal ? "NON_REAL_FIXTURE" : "REAL_MATERIAL",
      analysis: analysisFor(analyses, source.source_id),
      segments: source.segments,
    });
  }

  const context: RangeValidationContext = {
    index: request.index,
    authorizations: request.authorizations,
    forbidden: request.forbidden,
    transcripts: request.transcripts,
  };

  const mustKeepShots: PlannedShot[] = [];
  for (const condition of request.must_keep) {
    let range: ProposedRange;
    let reason = condition.reason;
    if (condition.kind === "segment") {
      const found = findSegment(request.index, condition.segment_id);
      if (found === undefined) {
        rejections.push(rejection(
          "MUST_KEEP_TARGET_MISSING",
          "必留条件 " + condition.condition_id + " 指向不存在的片段 " + condition.segment_id,
          "改用索引内已登记的片段。",
          null,
          condition.segment_id,
        ));
        continue;
      }
      range = {
        source_id: found.source.source_id,
        time_base: found.segment.time_base,
        start_pts: found.segment.start_pts,
        end_pts: found.segment.end_pts,
      };
    } else {
      range = {
        source_id: condition.source_id,
        time_base: condition.time_base,
        start_pts: condition.start_pts,
        end_pts: condition.end_pts,
      };
    }
    const rangeRejections = validateProposedRange(context, range);
    if (rangeRejections.length > 0) {
      rejections.push(...rangeRejections);
      continue;
    }
    const source = findSource(request.index, range.source_id)!;
    const entry = pool.find((item) => item.source.source_id === source.source_id);
    if (entry === undefined) {
      rejections.push(rejection(
        "MUST_KEEP_SOURCE_NOT_AVAILABLE",
        "必留条件 " + condition.condition_id + " 的源不在可用素材池内",
        "先解除该源的排除原因（授权、禁用或非真实素材）。",
        source.source_id,
      ));
      continue;
    }
    const segment = source.segments.find(
      (item) => range.start_pts >= item.start_pts && range.end_pts <= item.end_pts,
    )!;
    mustKeepShots.push({
      entry,
      segment,
      start_pts: range.start_pts,
      end_pts: range.end_pts,
      locked: true,
      condition_id: condition.condition_id,
      reason,
    });
  }
  if (rejections.length > 0) {
    return {
      ...base,
      ok: false,
      candidates: [],
      rejections,
      gaps,
      pool: { authorized_source_ids: pool.map((entry) => entry.source.source_id), excluded },
    };
  }

  const candidates: EditProposalCandidate[] = [];
  for (const plan of request.plans) {
    const built = buildCandidate(request, plan, pool, analyses, mustKeepShots);
    if (!built.ok) {
      rejections.push(...built.rejections);
      continue;
    }
    candidates.push(built.candidate);
    gaps.push(...built.candidate.gaps);
  }

  return {
    ...base,
    ok: rejections.length === 0 && candidates.length === request.plans.length,
    candidates: rejections.length === 0 ? candidates : [],
    rejections,
    gaps,
    pool: { authorized_source_ids: pool.map((entry) => entry.source.source_id), excluded },
  };
}
