/**
 * C06 · 计划层：NL-017 候选 → 原生草稿所需的源入出点、独立声画映射、单行字幕锚点与可逆预切片登记。
 *
 * 输入：NL-017 的 EditProposalCandidate（只读）+ NL-016 索引派生的源事实（只读）+ 源 PTS 读数（只读）
 *       + 显式声明的原生能力、旁白/配乐与字幕选项。
 * 输出：SourceRangePlanResult —— 成功时给出每镜的输出帧区间、原生毫秒入出点、片段行事实、
 *       声音图层、单行字幕锚点、可逆预切片登记与缓存键；任何拒绝都返回 ok=false 且不产出计划。
 *
 * 硬约束：
 *   - 统一以源 PTS 半开区间换算输出帧；变帧率按时间戳读数计数与换算，禁止按名义帧率近似。
 *   - 原生不支持非零入出点或变帧率时登记可逆预切片（源摘要、区间、工具版本、回退路径），
 *     绝不静默从零取片；能力未显式声明时直接拒绝。
 *   - 声画独立映射：source_audio 只有 keep / duck / mute；配乐在旁白与可闻现场声处必须避让；
 *     旁白不得隐式覆盖 keep（必须显式裁决）；同一输出时刻不得出现两层同源声音。
 *   - 字幕只从最终选段重映射为单行锚点；同一时刻不得出现两层字幕；源已含烧录字幕时禁止再烧一层。
 *   - 缓存键覆盖源摘要、管线与工具版本、区间、选项与读法；沿用 Host 既有规范化序列化
 *     （src/host/engine/source-digest-v1.ts 的 canonicalJson），不自建数据库、不另造 canonical 变体。
 *   - 事实 JSON 不含宿主机绝对路径。本模块不做任何 IO、不写工程、不渲染、不导出。
 */

import { createHash } from "node:crypto";

import { canonicalJson } from "../engine/source-digest-v1.js";
import type { CanonicalValue } from "../assets/segment-index-cache.js";
import { microsecondsToPts, parseTimeBase, ptsToMicroseconds, type TimeBase } from "../assets/segment-index-tools.js";
import type { SegmentIndex, SoundState, TranscriptState } from "../assets/segment-index.js";
import type { EditProposalCandidate, SourceAudioIntent } from "../creative/edit-proposal.js";

export const SOURCE_RANGE_PLAN_SCHEMA = "narralens.native-source-range-plan@1";
export const SOURCE_RANGE_PLAN_RUNNER_VERSION = "1";
export const SOURCE_RANGE_PLAN_CACHE_SCHEMA = "narralens.native-source-range-plan.cache@1";
/** 原生解析器把片段时间量化到毫秒（vendor/openfilm film-doc.mjs 的 toMs）。 */
export const NATIVE_TRIM_QUANTUM_MS = 1;

export type SourceRangePlanRejectionCode =
  | "REQUEST_INVALID"
  | "NATIVE_CAPABILITY_UNDECLARED"
  | "SOURCE_FACT_MISSING"
  | "SOURCE_DIGEST_MISMATCH"
  | "TIME_BASE_MISMATCH"
  | "SOURCE_RANGE_FACTS_INCONSISTENT"
  | "RANGE_OUT_OF_SOURCE"
  | "PTS_READING_MISSING"
  | "PTS_READING_INVALID"
  | "RANGE_NOT_ON_FRAME_BOUNDARY"
  | "SOURCE_FRAME_COUNT_MISMATCH"
  | "TRIM_QUANTIZATION_DRIFT"
  | "TRIM_EXCEEDS_SOURCE"
  | "SILENT_FROM_ZERO_FORBIDDEN"
  | "SOURCE_AUDIO_UNAVAILABLE"
  | "DUCK_LEVEL_UNDECLARED"
  | "NARRATION_ASSET_MISSING"
  | "NARRATION_DOES_NOT_COVER"
  | "NARRATION_OVER_KEEP"
  | "MUSIC_DUCK_LEVEL_UNDECLARED"
  | "MUSIC_NOT_DUCKED"
  | "MUSIC_DOES_NOT_COVER"
  | "DUPLICATE_SOUND_LAYER"
  | "DOUBLE_SUBTITLE_LAYER"
  | "SUBTITLE_LAYER_UNSUPPORTED"
  | "SUBTITLE_NOT_SINGLE_LINE"
  | "SUBTITLE_OVERLAP"
  | "SUBTITLE_OVER_BURNED_IN"
  | "TRANSCRIPT_FACT_MISSING"
  | "NON_REAL_MATERIAL_NOT_ALLOWED";

export type SourceRangePlanGapCode =
  | "SUBTITLE_ANCHOR_NONE"
  | "SUBTITLE_CUE_TOO_SHORT"
  | "REVERSIBLE_PRESLICE_REQUIRED"
  | "SOURCE_AUDIO_MUTED";

export interface SourceRangePlanRejection {
  readonly code: SourceRangePlanRejectionCode;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly shot_id: string | null;
  readonly source_id: string | null;
}

export interface SourceRangePlanGap {
  readonly code: SourceRangePlanGapCode;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly shot_id: string | null;
  readonly source_id: string | null;
}

export type MaterialClass = "REAL_MATERIAL" | "NON_REAL_FIXTURE";
export type FrameRateKind = "constant_by_rate" | "variable_by_rate" | "UNKNOWN";
export type SubtitleBurnState = "none" | "present" | "UNKNOWN";
export type ReadMethod = "native-trim" | "reversible-preslice";
export type SubtitleLayerKind = "source_transcript" | "narration_script";

export interface PlanTranscriptSegment {
  readonly start_us: number;
  readonly end_us: number;
  readonly text: string;
}

/** 计划层使用的源事实：全部来自只读索引，或由调用方用只读探测显式声明。 */
export interface PlanSourceFact {
  readonly source_id: string;
  readonly sha256: string;
  readonly relative_path: string;
  readonly origin_label: string;
  readonly material_class: MaterialClass;
  /** segment_index：NL-016 索引派生的权威事实；declared_probe：调用方显式声明的只读探测事实。 */
  readonly facts_origin: "segment_index" | "declared_probe";
  readonly time_base: string;
  readonly duration_us: number;
  readonly frame_rate_kind: FrameRateKind;
  readonly audio_stream_count: number;
  readonly audio_state: SoundState;
  readonly transcript_state: TranscriptState;
  readonly transcript_segments: readonly PlanTranscriptSegment[];
  readonly subtitle_burn_safety: { readonly state: SubtitleBurnState; readonly evidence: string | null };
  readonly rights_state: "UNKNOWN" | "recorded";
}

/** 源 PTS 读数：变帧率按时间戳处理的事实来源。计划层只消费读数，不自己探测。 */
export interface SourcePtsReading {
  readonly source_id: string;
  readonly sha256: string;
  readonly time_base: string;
  /** 升序、互不相同的源帧 PTS。 */
  readonly pts: readonly number[];
  readonly method: string;
  readonly tool_version: string;
  readonly covers: "whole_source" | "requested_window";
}

/** 原生能力必须显式声明；未声明即拒绝，不做静默假设。 */
export interface NativeTrimCapability {
  readonly native_pin: string;
  readonly non_zero_in_point: boolean;
  readonly variable_frame_rate: boolean;
  readonly trim_quantum_ms: number;
  readonly evidence: string;
}

export interface PlanNarration {
  readonly asset_id: string;
  readonly sha256: string;
  readonly duration_us: number;
}

export interface PlanMusic {
  readonly asset_id: string;
  readonly sha256: string;
  readonly duration_us: number;
  /** 千分比电平（0–1000）；事实与缓存键只允许整数，片段行再换算成原生 volume。 */
  readonly level_permille: number;
  readonly duck_level_permille: number | null;
  readonly allow_duck: boolean;
}

export interface PlanAudioOptions {
  /** keep=1000、duck=该值（1–999）、mute=0；未声明时任何 duck 都拒绝。 */
  readonly duck_level_permille: number | null;
  readonly music: PlanMusic | null;
}

/** 旁白覆盖 keep 的显式裁决；没有裁决就是拒绝，绝不隐式覆盖。 */
export interface NarrationOverKeepResolution {
  readonly shot_id: string;
  readonly decision: "duck_source" | "drop_narration";
  readonly reason: string;
}

export interface PlanSubtitleOptions {
  readonly enabled: boolean;
  readonly layers: readonly SubtitleLayerKind[];
}

export interface PlanOutput {
  readonly fps_num: number;
  readonly fps_den: number;
  readonly width: number;
  readonly height: number;
}

export interface PlanPipelineIdentity {
  readonly id: string;
  readonly version: string;
  readonly pinned_sha: string;
}

export interface SourceRangePlanRequest {
  readonly candidate: EditProposalCandidate;
  readonly sources: readonly PlanSourceFact[];
  readonly pts_readings: readonly SourcePtsReading[];
  readonly output: PlanOutput;
  readonly native: NativeTrimCapability;
  readonly narration: PlanNarration | null;
  readonly audio: PlanAudioOptions;
  readonly subtitle: PlanSubtitleOptions;
  readonly narration_over_keep: readonly NarrationOverKeepResolution[];
  readonly pipeline: PlanPipelineIdentity;
  readonly allow_non_real_material: boolean;
  /** 进入缓存键的读法选项；只允许整数、字符串、布尔与 null。 */
  readonly options: Readonly<Record<string, CanonicalValue>>;
}

export interface PlannedSourceRead {
  readonly method: ReadMethod;
  readonly source_id: string;
  readonly source_sha256: string;
  readonly source_relative_path: string;
  readonly time_base: string;
  readonly start_pts: number;
  readonly end_pts: number;
  readonly start_us: number;
  readonly end_us: number;
  readonly source_frame_count: number;
  readonly first_frame_pts: number;
  readonly last_frame_pts: number;
  readonly pts_method: string;
  readonly pts_tool_version: string;
}

export interface PlannedClipRow {
  readonly id: string;
  readonly kind: "video" | "sound";
  /** 建议的原生树内相对路径；B 负责实际布局，可按 source_sha256 重绑。 */
  readonly suggested_tree_path: string;
  readonly at_seconds: number;
  /** 源入出点（秒，已按原生毫秒量化）；null 表示不带 #t，完整源播放（旁白沿用既有语义）。 */
  readonly time: readonly [number, number] | null;
  readonly volume: number;
  /** <audio src="视频文件">：该视频文件的声音单独成片段。 */
  readonly sound_of_video: boolean;
  readonly source_sha256: string;
  readonly read_method: ReadMethod;
  readonly preslice_id: string | null;
}

export interface PlannedSoundLayer {
  readonly layer_id: string;
  readonly kind: "source_picture_sound" | "audio_reference" | "narration" | "music";
  readonly shot_id: string | null;
  readonly source_id: string | null;
  readonly asset_id: string | null;
  readonly source_sha256: string;
  readonly source_time_base: string | null;
  readonly source_start_pts: number | null;
  readonly source_end_pts: number | null;
  readonly output_start_frame: number;
  readonly output_end_frame: number;
  /** 千分比电平（0–1000）；进入事实与缓存键的只有这个整数。 */
  readonly level_permille: number;
  /** 原生片段行的 volume（千分比换算）。 */
  readonly volume: number;
  readonly ducked: boolean;
  readonly row: PlannedClipRow | null;
}

export interface PlannedSubtitleCue {
  readonly cue_id: string;
  readonly shot_id: string;
  readonly source_id: string;
  readonly text: string;
  readonly output_start_frame: number;
  readonly output_end_frame: number;
  readonly source_start_us: number;
  readonly source_end_us: number;
  readonly origin: "source_transcript";
}

export interface ReversiblePreslice {
  readonly preslice_id: string;
  readonly shot_id: string;
  readonly source_id: string;
  readonly source_sha256: string;
  readonly source_relative_path: string;
  readonly time_base: string;
  readonly start_pts: number;
  readonly end_pts: number;
  readonly start_us: number;
  readonly end_us: number;
  readonly reason: "NON_ZERO_IN_POINT_UNSUPPORTED" | "VARIABLE_FRAME_RATE_UNSUPPORTED";
  readonly tool: { readonly name: string; readonly version: string };
  readonly suggested_derived_path: string;
  /** 派生件自身从零取片；原片仍按登记的区间可回退。 */
  readonly derived_trim: { readonly from_seconds: number; readonly to_seconds: number };
  readonly fallback: { readonly kind: "restore_original_range"; readonly detail: string };
  readonly cache_key: string;
}

export interface PlannedShot {
  readonly shot_id: string;
  readonly order: number;
  readonly role: string;
  readonly locked: boolean;
  readonly output: { readonly start_frame: number; readonly end_frame: number; readonly duration_frames: number };
  readonly read: PlannedSourceRead;
  /** 原生毫秒入出点；可逆预切片时为 null（派生件另有 derived_trim）。 */
  readonly native_trim: { readonly from_seconds: number; readonly to_seconds: number } | null;
  readonly picture: PlannedClipRow;
  readonly preslice_id: string | null;
  readonly subtitle_cue_ids: readonly string[];
  readonly narration_present: boolean;
  readonly source_audio: SourceAudioIntent;
  readonly cache_key: string;
}

export interface SourceRangeCacheIdentity {
  readonly schema: typeof SOURCE_RANGE_PLAN_CACHE_SCHEMA;
  readonly source_sha256: string;
  readonly pipeline: PlanPipelineIdentity;
  readonly tool: { readonly name: string; readonly version: string; readonly runner_version: string };
  readonly interval: { readonly time_base: string; readonly start_pts: number; readonly end_pts: number };
  readonly options: Readonly<Record<string, CanonicalValue>>;
  readonly read_method: ReadMethod;
}

export interface SourceRangePlan {
  readonly schema: typeof SOURCE_RANGE_PLAN_SCHEMA;
  readonly runner_version: string;
  readonly candidate_id: string;
  readonly material_class: MaterialClass;
  readonly output: PlanOutput & { readonly total_frames: number };
  readonly shots: readonly PlannedShot[];
  readonly sound_layers: readonly PlannedSoundLayer[];
  readonly subtitle_cues: readonly PlannedSubtitleCue[];
  readonly preslices: readonly ReversiblePreslice[];
  readonly narration_spans: readonly { readonly start_frame: number; readonly end_frame: number }[];
  readonly cache_keys: readonly string[];
  readonly fact_json: string;
  readonly digest: string;
}

export interface SourceRangePlanResult {
  readonly ok: boolean;
  readonly plan: SourceRangePlan | null;
  readonly rejections: readonly SourceRangePlanRejection[];
  readonly gaps: readonly SourceRangePlanGap[];
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const isSafeInt = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

function reject(
  code: SourceRangePlanRejectionCode,
  detail: string,
  recovery: string,
  shotId: string | null = null,
  sourceId: string | null = null,
  recoverable = true,
): SourceRangePlanRejection {
  return { code, detail, recoverable, recovery, shot_id: shotId, source_id: sourceId };
}

function gap(
  code: SourceRangePlanGapCode,
  detail: string,
  recovery: string,
  shotId: string | null = null,
  sourceId: string | null = null,
  recoverable = true,
): SourceRangePlanGap {
  return { code, detail, recoverable, recovery, shot_id: shotId, source_id: sourceId };
}

/** 微秒 → 输出帧。四舍五入到最近帧；绝不按源名义帧率近似。 */
export function outputFramesFromMicroseconds(microseconds: number, output: PlanOutput): number {
  return Math.round((microseconds * output.fps_num) / (output.fps_den * 1_000_000));
}

/** 微秒 → 原生毫秒量化的秒值（与 film-doc.mjs 的 toMs 一致）。 */
export function nativeSecondsFromMicroseconds(microseconds: number): number {
  return Math.round(microseconds / 1000) / 1000;
}

/** 输出帧 → 原生毫秒量化的片段时间（秒）。 */
export function outputFrameSeconds(frame: number, output: PlanOutput): number {
  return nativeSecondsFromMicroseconds(Math.round((frame * output.fps_den * 1_000_000) / output.fps_num));
}

export function sourceRangeCacheKey(identity: SourceRangeCacheIdentity): string {
  return createHash("sha256").update(canonicalJson(identity)).digest("hex");
}

/** 从 NL-016 索引派生计划层源事实（只读）。索引里没有烧录字幕事实，因此一律 UNKNOWN。 */
export function planSourceFactsFromIndex(
  index: SegmentIndex,
  sourceIds: readonly string[],
): { readonly facts: readonly PlanSourceFact[]; readonly missing: readonly string[] } {
  const facts: PlanSourceFact[] = [];
  const missing: string[] = [];
  for (const sourceId of sourceIds) {
    const source = index.sources.find((entry) => entry.source_id === sourceId);
    if (source === undefined) {
      missing.push(sourceId);
      continue;
    }
    const probe = source.probe;
    facts.push({
      source_id: source.source_id,
      sha256: source.sha256,
      relative_path: source.relative_path,
      origin_label: source.origin.label,
      material_class: source.origin.label.toUpperCase().includes("FIXTURE") ? "NON_REAL_FIXTURE" : "REAL_MATERIAL",
      facts_origin: "segment_index",
      time_base: probe?.time_base ?? "",
      duration_us: probe?.duration_us ?? 0,
      frame_rate_kind: probe?.frame_rate_kind ?? "UNKNOWN",
      audio_stream_count: source.audio?.stream_count ?? 0,
      audio_state: source.audio?.state ?? "UNKNOWN",
      transcript_state: source.transcript?.state ?? "not_run",
      transcript_segments: (source.transcript?.segments ?? []).map((segment) => ({
        start_us: segment.start_us,
        end_us: segment.end_us,
        text: segment.text,
      })),
      subtitle_burn_safety: { state: "UNKNOWN", evidence: null },
      rights_state: source.rights.state,
    });
  }
  return { facts, missing };
}

/** 缓存键沿用 Host 的 canonicalJson：只接受整数、字符串、布尔与 null。 */
function isCanonicalOptions(value: unknown): value is Readonly<Record<string, CanonicalValue>> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const walk = (item: unknown): boolean => {
    if (item === null || typeof item === "string" || typeof item === "boolean") return true;
    if (typeof item === "number") return Number.isSafeInteger(item);
    if (Array.isArray(item)) return item.every(walk);
    if (typeof item === "object") return Object.values(item as Record<string, unknown>).every(walk);
    return false;
  };
  return Object.values(value as Record<string, unknown>).every(walk);
}

function extensionOf(relativePath: string): string {
  const dot = relativePath.lastIndexOf(".");
  return dot < 0 ? "mp4" : relativePath.slice(dot + 1).toLowerCase();
}

function sourceRangeKey(
  request: SourceRangePlanRequest,
  sourceSha256: string,
  timeBase: string,
  startPts: number,
  endPts: number,
  readMethod: ReadMethod,
  reading: SourcePtsReading | null,
): string {
  return sourceRangeCacheKey({
    schema: SOURCE_RANGE_PLAN_CACHE_SCHEMA,
    source_sha256: sourceSha256,
    pipeline: request.pipeline,
    tool: {
      name: reading === null ? "narralens.native-source-range-plan" : reading.method,
      version: reading === null ? SOURCE_RANGE_PLAN_RUNNER_VERSION : reading.tool_version,
      runner_version: SOURCE_RANGE_PLAN_RUNNER_VERSION,
    },
    interval: { time_base: timeBase, start_pts: startPts, end_pts: endPts },
    options: request.options,
    read_method: readMethod,
  });
}

/**
 * 计划入口。任何拒绝都返回 ok=false 且不产出计划：宁可没有计划，也不产出
 * 静默从零取片、双层声音、双层字幕或越界的计划。
 */
export function planNativeSourceRanges(request: SourceRangePlanRequest): SourceRangePlanResult {
  const rejections: SourceRangePlanRejection[] = [];
  const gaps: SourceRangePlanGap[] = [];
  const fail = (): SourceRangePlanResult => ({ ok: false, plan: null, rejections, gaps });

  if (request === null || typeof request !== "object") {
    rejections.push(reject("REQUEST_INVALID", "请求不是对象", "按 SourceRangePlanRequest 构造请求。"));
    return fail();
  }
  const candidate = request.candidate;
  if (candidate === null || typeof candidate !== "object" || !Array.isArray(candidate.shots) || candidate.shots.length === 0) {
    rejections.push(reject("REQUEST_INVALID", "候选为空或没有选段", "先由 NL-017 产出非空候选。"));
    return fail();
  }
  const output = request.output;
  if (
    output === null || typeof output !== "object"
    || !isSafeInt(output.fps_num) || !isSafeInt(output.fps_den) || output.fps_num <= 0 || output.fps_den <= 0
    || !isSafeInt(output.width) || output.width < 16 || output.width > 8192
    || !isSafeInt(output.height) || output.height < 16 || output.height > 8192
  ) {
    rejections.push(reject("REQUEST_INVALID", "输出规格不合法", "输出帧率与舞台尺寸必须是正整数（16–8192）。"));
    return fail();
  }
  const native = request.native;
  if (
    native === null || typeof native !== "object"
    || typeof native.native_pin !== "string" || native.native_pin.trim().length === 0
    || typeof native.non_zero_in_point !== "boolean" || typeof native.variable_frame_rate !== "boolean"
    || native.trim_quantum_ms !== NATIVE_TRIM_QUANTUM_MS
    || typeof native.evidence !== "string" || native.evidence.trim().length === 0
  ) {
    rejections.push(reject(
      "NATIVE_CAPABILITY_UNDECLARED",
      "原生裁剪能力未显式声明（固定版本、非零入出点、变帧率、毫秒量化与证据）",
      "显式声明 NativeTrimCapability 并附证据；不得让计划层静默假设原生支持非零入出点或变帧率。",
    ));
    return fail();
  }
  if (request.pipeline === null || typeof request.pipeline !== "object"
    || typeof request.pipeline.id !== "string" || request.pipeline.id.length === 0
    || typeof request.pipeline.version !== "string" || request.pipeline.version.length === 0
    || !/^[a-f0-9]{40}([a-f0-9]{24})?$/u.test(String(request.pipeline.pinned_sha))) {
    rejections.push(reject("REQUEST_INVALID", "管线身份不完整", "缓存键需要管线 id、版本与固定 SHA（40 位 git SHA-1 或 64 位 SHA-256）。"));
    return fail();
  }

  const factsById = new Map<string, PlanSourceFact>();
  for (const fact of request.sources) {
    if (fact === null || typeof fact !== "object" || typeof fact.source_id !== "string") {
      rejections.push(reject("REQUEST_INVALID", "源事实不是对象", "按 PlanSourceFact 构造源事实。"));
      return fail();
    }
    if (factsById.has(fact.source_id)) {
      rejections.push(reject("REQUEST_INVALID", "源事实重复：" + fact.source_id, "每个源只登记一次事实。", null, fact.source_id));
      return fail();
    }
    factsById.set(fact.source_id, fact);
  }
  const readingsById = new Map<string, SourcePtsReading>();
  for (const reading of request.pts_readings) {
    if (reading === null || typeof reading !== "object" || typeof reading.source_id !== "string" || !Array.isArray(reading.pts)) {
      rejections.push(reject("REQUEST_INVALID", "PTS 读数不是对象", "按 SourcePtsReading 构造读数。"));
      return fail();
    }
    if (readingsById.has(reading.source_id)) {
      rejections.push(reject("PTS_READING_INVALID", "同一源出现多份 PTS 读数：" + reading.source_id, "每个源只提供一份读数。", null, reading.source_id));
      return fail();
    }
    readingsById.set(reading.source_id, reading);
  }

  const ordered = [...candidate.shots].sort((left, right) => left.order - right.order);
  const orders = ordered.map((shot) => shot.order);
  if (!orders.every((value, position) => value === position)) {
    rejections.push(reject("REQUEST_INVALID", "选段序号不是从 0 起的连续序列", "按 NL-017 的有序选段提供候选。"));
    return fail();
  }
  if (new Set(ordered.map((shot) => shot.shot_id)).size !== ordered.length) {
    rejections.push(reject("REQUEST_INVALID", "选段标识重复", "选段标识必须唯一。"));
    return fail();
  }

  const duckLevel = request.audio?.duck_level_permille ?? null;
  if (duckLevel !== null && (!isSafeInt(duckLevel) || duckLevel <= 0 || duckLevel >= 1000)) {
    rejections.push(reject("DUCK_LEVEL_UNDECLARED", "duck 电平必须是 1–999 的千分比整数", "显式声明合法的 duck 电平。"));
    return fail();
  }
  if (!isCanonicalOptions(request.options)) {
    rejections.push(reject("REQUEST_INVALID", "选项只能包含整数、字符串、布尔与 null", "缓存键沿用 Host 规范化序列化，不接受浮点或未定义值。"));
    return fail();
  }
  const resolutions = new Map<string, NarrationOverKeepResolution>();
  for (const resolution of request.narration_over_keep ?? []) {
    if (resolution === null || typeof resolution !== "object" || typeof resolution.shot_id !== "string"
      || (resolution.decision !== "duck_source" && resolution.decision !== "drop_narration")
      || typeof resolution.reason !== "string" || resolution.reason.trim().length === 0) {
      rejections.push(reject("REQUEST_INVALID", "旁白覆盖 keep 的裁决不完整", "每条裁决需要 shot_id、decision 与理由。"));
      return fail();
    }
    resolutions.set(resolution.shot_id, resolution);
  }

  const shots: PlannedShot[] = [];
  const soundLayers: PlannedSoundLayer[] = [];
  const subtitleCues: PlannedSubtitleCue[] = [];
  const preslices: ReversiblePreslice[] = [];
  const narrationFrames: boolean[] = [];
  const cacheKeys: string[] = [];
  const factsForJson: unknown[] = [];
  let frame = 0;

  for (const shot of ordered) {
    const shotId = shot.shot_id;
    const source = shot.source;
    if (source === null || typeof source !== "object") {
      rejections.push(reject("REQUEST_INVALID", "选段没有源引用", "每镜必须可追源。", shotId));
      continue;
    }
    const fact = factsById.get(source.source_id);
    if (fact === undefined) {
      rejections.push(reject(
        "SOURCE_FACT_MISSING",
        "源 " + source.source_id + " 没有计划层事实",
        "由 NL-016 索引派生源事实；未登记的源不得进入计划。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (fact.sha256 !== source.sha256 || !SHA256_PATTERN.test(fact.sha256)) {
      rejections.push(reject(
        "SOURCE_DIGEST_MISMATCH",
        "源 " + source.source_id + " 的摘要与候选不一致",
        "源变化后重新索引并重新提案；不得沿用旧候选。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (fact.material_class === "NON_REAL_FIXTURE" && request.allow_non_real_material !== true) {
      rejections.push(reject(
        "NON_REAL_MATERIAL_NOT_ALLOWED",
        "源 " + source.source_id + " 标注为 " + fact.origin_label + "，不是真实素材",
        "改用真实素材；派生夹具不得冒充实片。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const timeBase = parseTimeBase(fact.time_base);
    if (timeBase === null || fact.time_base !== source.time_base) {
      rejections.push(reject(
        "TIME_BASE_MISMATCH",
        "源 " + source.source_id + " 的时间基与候选不一致（索引 " + fact.time_base + " / 候选 " + source.time_base + "）",
        "以索引时间基为准重新提案。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const startPts = source.start_pts;
    const endPts = source.end_pts;
    if (!isSafeInt(startPts) || !isSafeInt(endPts) || !isSafeInt(fact.duration_us) || fact.duration_us <= 0) {
      rejections.push(reject("REQUEST_INVALID", "源区间或源时长不是整数", "源 PTS 与微秒时长必须是安全整数。", shotId, source.source_id));
      continue;
    }
    const startUs = ptsToMicroseconds(startPts, timeBase);
    const endUs = ptsToMicroseconds(endPts, timeBase);
    if (startUs !== source.start_us || endUs !== source.end_us) {
      rejections.push(reject(
        "SOURCE_RANGE_FACTS_INCONSISTENT",
        "源 " + source.source_id + " 的 PTS 区间与微秒区间不一致",
        "以源 PTS 半开区间为准重新生成候选。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const durationPts = microsecondsToPts(fact.duration_us, timeBase);
    if (startPts < 0 || endPts <= startPts || endPts > durationPts) {
      rejections.push(reject(
        "RANGE_OUT_OF_SOURCE",
        "源 " + source.source_id + " 的区间 [" + startPts + "," + endPts + ") 超出源时长 " + durationPts,
        "选段必须落在源时长内。",
        shotId,
        source.source_id,
      ));
      continue;
    }

    const reading = readingsById.get(source.source_id);
    if (reading === undefined) {
      rejections.push(reject(
        "PTS_READING_MISSING",
        "源 " + source.source_id + " 没有 PTS 读数",
        "提供覆盖整片的源 PTS 读数；变帧率必须按时间戳换算，禁止按名义帧率近似。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (reading.sha256 !== fact.sha256 || reading.time_base !== fact.time_base || reading.covers !== "whole_source") {
      rejections.push(reject(
        "PTS_READING_INVALID",
        "源 " + source.source_id + " 的 PTS 读数与事实不一致（摘要、时间基或覆盖范围）",
        "重新读取整片 PTS；读数必须绑定同一摘要与时间基。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const pts = reading.pts;
    let ptsOrdered = true;
    for (let index = 0; index < pts.length; index += 1) {
      const value = pts[index];
      if (!isSafeInt(value) || value < 0 || (index > 0 && value <= pts[index - 1]!)) {
        ptsOrdered = false;
        break;
      }
    }
    if (!ptsOrdered || pts.length === 0) {
      rejections.push(reject(
        "PTS_READING_INVALID",
        "源 " + source.source_id + " 的 PTS 读数不是严格升序的非负整数序列",
        "读数必须升序且互不相同；重复或乱序读数不得用于换算。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const inRange = pts.filter((value) => value >= startPts && value < endPts);
    if (inRange.length === 0) {
      rejections.push(reject(
        "RANGE_NOT_ON_FRAME_BOUNDARY",
        "源 " + source.source_id + " 的区间内没有源帧",
        "选段必须覆盖至少一个源帧。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    const firstFramePts = inRange[0]!;
    const lastFramePts = inRange[inRange.length - 1]!;
    const endOnBoundary = pts.includes(endPts) || endPts === durationPts;
    if (firstFramePts !== startPts || !endOnBoundary) {
      rejections.push(reject(
        "RANGE_NOT_ON_FRAME_BOUNDARY",
        "源 " + source.source_id + " 的区间 [" + startPts + "," + endPts + ") 没有落在源帧边界上",
        "入点必须等于某个源帧 PTS，出点必须等于某个源帧 PTS 或源时长。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (inRange.length !== source.source_frame_count) {
      rejections.push(reject(
        "SOURCE_FRAME_COUNT_MISMATCH",
        "源 " + source.source_id + " 的区间帧数按时间戳为 " + inRange.length + "，候选声明为 " + source.source_frame_count,
        "以时间戳读数为准重新生成候选；不得按名义帧率近似。",
        shotId,
        source.source_id,
      ));
      continue;
    }

    const durationFrames = outputFramesFromMicroseconds(endUs - startUs, output);
    if (!isSafeInt(durationFrames) || durationFrames < 1) {
      rejections.push(reject("REQUEST_INVALID", "选段换算后不足一个输出帧", "选段时长必须至少一个输出帧。", shotId, source.source_id));
      continue;
    }
    const fromSeconds = nativeSecondsFromMicroseconds(startUs);
    const toSeconds = nativeSecondsFromMicroseconds(endUs);
    const quantizedFrames = outputFramesFromMicroseconds(Math.round((toSeconds - fromSeconds) * 1_000_000), output);
    if (Math.abs(quantizedFrames - durationFrames) > 1) {
      rejections.push(reject(
        "TRIM_QUANTIZATION_DRIFT",
        "原生毫秒量化后为 " + quantizedFrames + " 帧，按时间戳为 " + durationFrames + " 帧，偏差超过一个输出帧",
        "改用可逆预切片，或选择毫秒量化后仍在一个输出帧内的区间。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (Math.round(toSeconds * 1000) * 1000 > fact.duration_us + 1) {
      rejections.push(reject(
        "TRIM_EXCEEDS_SOURCE",
        "原生毫秒出点 " + toSeconds + " s 超出源时长 " + (fact.duration_us / 1_000_000) + " s",
        "选段末端需留出原生毫秒取整余量（尾部句柄），或改用可逆预切片。",
        shotId,
        source.source_id,
      ));
      continue;
    }

    const needsNonZero = startPts > 0;
    const variableRate = fact.frame_rate_kind !== "constant_by_rate";
    let readMethod: ReadMethod = "native-trim";
    let presliceReason: ReversiblePreslice["reason"] | null = null;
    if (needsNonZero && !native.non_zero_in_point) {
      readMethod = "reversible-preslice";
      presliceReason = "NON_ZERO_IN_POINT_UNSUPPORTED";
    } else if (variableRate && !native.variable_frame_rate) {
      readMethod = "reversible-preslice";
      presliceReason = "VARIABLE_FRAME_RATE_UNSUPPORTED";
    }
    const cacheKey = sourceRangeKey(request, fact.sha256, fact.time_base, startPts, endPts, readMethod, reading);
    cacheKeys.push(cacheKey);

    if (readMethod === "native-trim" && needsNonZero && fromSeconds <= 0) {
      rejections.push(reject(
        "SILENT_FROM_ZERO_FORBIDDEN",
        "非零入点 " + startPts + " 被换算成从零取片",
        "禁止静默从零取片；改用可逆预切片并登记回退路径。",
        shotId,
        source.source_id,
      ));
      continue;
    }

    const outputStart = frame;
    const outputEnd = frame + durationFrames;
    frame = outputEnd;

    let presliceId: string | null = null;
    let nativeTrim: PlannedShot["native_trim"] = null;
    let picturePath = "assets/video/" + fact.sha256 + "." + extensionOf(fact.relative_path);
    let pictureTime: readonly [number, number] = [fromSeconds, toSeconds];
    if (readMethod === "reversible-preslice" && presliceReason !== null) {
      presliceId = "preslice-" + cacheKey.slice(0, 32);
      picturePath = "derived/preslice/" + presliceId + "." + extensionOf(fact.relative_path);
      const derivedTo = nativeSecondsFromMicroseconds(endUs - startUs);
      pictureTime = [0, derivedTo];
      preslices.push({
        preslice_id: presliceId,
        shot_id: shotId,
        source_id: source.source_id,
        source_sha256: fact.sha256,
        source_relative_path: fact.relative_path,
        time_base: fact.time_base,
        start_pts: startPts,
        end_pts: endPts,
        start_us: startUs,
        end_us: endUs,
        reason: presliceReason,
        tool: { name: "narralens.reversible-preslice", version: SOURCE_RANGE_PLAN_RUNNER_VERSION },
        suggested_derived_path: picturePath,
        derived_trim: { from_seconds: 0, to_seconds: derivedTo },
        fallback: {
          kind: "restore_original_range",
          detail: "删除派生件并按源 " + source.source_id + " 的 PTS 区间 [" + startPts + "," + endPts + ") 重新计划；原片只读，不被覆盖。",
        },
        cache_key: cacheKey,
      });
      gaps.push(gap(
        "REVERSIBLE_PRESLICE_REQUIRED",
        "镜 " + shotId + " 需要可逆预切片（" + presliceReason + "）",
        "由 B 按登记执行预切片；原片保持只读，回退路径已登记。",
        shotId,
        source.source_id,
      ));
    } else {
      nativeTrim = { from_seconds: fromSeconds, to_seconds: toSeconds };
    }

    const intent = shot.audio_intent;
    const sourceAudio: SourceAudioIntent = intent.source_audio;
    if (sourceAudio !== "keep" && sourceAudio !== "duck" && sourceAudio !== "mute") {
      rejections.push(reject("REQUEST_INVALID", "source_audio 只能是 keep / duck / mute", "修正候选的音频意图。", shotId, source.source_id));
      continue;
    }
    let effectiveSourceAudio: SourceAudioIntent = sourceAudio;
    const narrationState = intent.narration.state;
    if (narrationState !== "none" && narrationState !== "present") {
      rejections.push(reject("REQUEST_INVALID", "旁白状态只能是 none / present", "修正候选的旁白意图。", shotId, source.source_id));
      continue;
    }
    let narrationPresent = narrationState === "present";
    if (narrationPresent && sourceAudio === "keep") {
      const resolution = resolutions.get(shotId);
      if (resolution === undefined) {
        rejections.push(reject(
          "NARRATION_OVER_KEEP",
          "镜 " + shotId + " 同时声明旁白与 keep 原声",
          "旁白不得隐式覆盖 keep：显式登记 duck_source 或 drop_narration 裁决后重新计划。",
          shotId,
          source.source_id,
        ));
        continue;
      }
      if (resolution.decision === "duck_source") effectiveSourceAudio = "duck";
      else narrationPresent = false;
    }

    let sourcePermille = 0;
    if (effectiveSourceAudio === "keep") sourcePermille = 1000;
    else if (effectiveSourceAudio === "duck") {
      if (duckLevel === null) {
        rejections.push(reject(
          "DUCK_LEVEL_UNDECLARED",
          "镜 " + shotId + " 需要 duck，但未声明合法的 duck 电平",
          "显式声明 0 与 1 之间的 duck 电平；不得静默取默认值。",
          shotId,
          source.source_id,
        ));
        continue;
      }
      sourcePermille = duckLevel;
    }
    const sourceVolume = sourcePermille / 1000;
    if (effectiveSourceAudio !== "mute" && fact.audio_stream_count < 1) {
      rejections.push(reject(
        "SOURCE_AUDIO_UNAVAILABLE",
        "镜 " + shotId + " 声明 " + effectiveSourceAudio + "，但源 " + source.source_id + " 没有音轨",
        "改为 mute，或改用有音轨的源。",
        shotId,
        source.source_id,
      ));
      continue;
    }
    if (effectiveSourceAudio === "mute") {
      gaps.push(gap(
        "SOURCE_AUDIO_MUTED",
        "镜 " + shotId + " 的现场声按 mute 计划（显式 volume=0）",
        "需要原声时改用有音轨的源并声明 keep 或 duck。",
        shotId,
        source.source_id,
      ));
    }

    const pictureRow: PlannedClipRow = {
      id: "shot-" + shotId,
      kind: "video",
      suggested_tree_path: picturePath,
      at_seconds: outputFrameSeconds(outputStart, output),
      time: pictureTime,
      volume: sourceVolume,
      sound_of_video: false,
      source_sha256: fact.sha256,
      read_method: readMethod,
      preslice_id: presliceId,
    };

    if (sourcePermille > 0) {
      soundLayers.push({
        layer_id: "sound-" + shotId,
        kind: "source_picture_sound",
        shot_id: shotId,
        source_id: source.source_id,
        asset_id: null,
        source_sha256: fact.sha256,
        source_time_base: fact.time_base,
        source_start_pts: startPts,
        source_end_pts: endPts,
        output_start_frame: outputStart,
        output_end_frame: outputEnd,
        level_permille: sourcePermille,
        volume: sourceVolume,
        ducked: effectiveSourceAudio === "duck",
        row: null,
      });
    }

    const reference = intent.audio_reference;
    if (reference !== null) {
      const referenceFact = factsById.get(reference.source_id);
      if (referenceFact === undefined) {
        rejections.push(reject(
          "SOURCE_FACT_MISSING",
          "镜 " + shotId + " 的独立声音引用源 " + reference.source_id + " 没有计划层事实",
          "独立声音引用必须绑定已登记的源事实。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      const referenceBase = parseTimeBase(referenceFact.time_base);
      if (referenceBase === null || referenceFact.time_base !== reference.time_base || referenceFact.sha256 !== reference.sha256) {
        rejections.push(reject(
          "TIME_BASE_MISMATCH",
          "镜 " + shotId + " 的独立声音引用与源事实不一致",
          "以索引事实为准重新提案。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      if (referenceFact.audio_stream_count < 1) {
        rejections.push(reject(
          "SOURCE_AUDIO_UNAVAILABLE",
          "镜 " + shotId + " 的独立声音引用源没有音轨",
          "改用有音轨的源，或去掉独立声音引用。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      const referenceDurationPts = microsecondsToPts(referenceFact.duration_us, referenceBase);
      if (!isSafeInt(reference.start_pts) || !isSafeInt(reference.end_pts)
        || reference.start_pts < 0 || reference.end_pts <= reference.start_pts || reference.end_pts > referenceDurationPts) {
        rejections.push(reject(
          "RANGE_OUT_OF_SOURCE",
          "镜 " + shotId + " 的独立声音引用区间越界",
          "独立声音引用必须落在源时长内。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      const referenceStartUs = ptsToMicroseconds(reference.start_pts, referenceBase);
      const referenceEndUs = ptsToMicroseconds(reference.end_pts, referenceBase);
      const referenceFrames = outputFramesFromMicroseconds(referenceEndUs - referenceStartUs, output);
      if (referenceFrames < 1) {
        rejections.push(reject("REQUEST_INVALID", "独立声音引用不足一个输出帧", "加长引用区间。", shotId, reference.source_id));
        continue;
      }
      const referenceFrom = nativeSecondsFromMicroseconds(referenceStartUs);
      const referenceTo = nativeSecondsFromMicroseconds(referenceEndUs);
      if (Math.round(referenceTo * 1000) * 1000 > referenceFact.duration_us + 1) {
        rejections.push(reject(
          "TRIM_EXCEEDS_SOURCE",
          "独立声音引用的毫秒出点超出源时长",
          "引用末端需留出原生毫秒取整余量。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      let referenceMethod: ReadMethod = "native-trim";
      let referencePath = "assets/video/" + referenceFact.sha256 + "." + extensionOf(referenceFact.relative_path);
      let referenceTime: readonly [number, number] = [referenceFrom, referenceTo];
      let referencePresliceId: string | null = null;
      if (reference.start_pts > 0 && !native.non_zero_in_point) referenceMethod = "reversible-preslice";
      const referenceKey = sourceRangeKey(
        request, referenceFact.sha256, referenceFact.time_base, reference.start_pts, reference.end_pts, referenceMethod, null,
      );
      cacheKeys.push(referenceKey);
      if (referenceMethod === "reversible-preslice") {
        referencePresliceId = "preslice-" + referenceKey.slice(0, 32);
        referencePath = "derived/preslice/" + referencePresliceId + "." + extensionOf(referenceFact.relative_path);
        referenceTime = [0, nativeSecondsFromMicroseconds(referenceEndUs - referenceStartUs)];
        preslices.push({
          preslice_id: referencePresliceId,
          shot_id: shotId,
          source_id: reference.source_id,
          source_sha256: referenceFact.sha256,
          source_relative_path: referenceFact.relative_path,
          time_base: referenceFact.time_base,
          start_pts: reference.start_pts,
          end_pts: reference.end_pts,
          start_us: referenceStartUs,
          end_us: referenceEndUs,
          reason: "NON_ZERO_IN_POINT_UNSUPPORTED",
          tool: { name: "narralens.reversible-preslice", version: SOURCE_RANGE_PLAN_RUNNER_VERSION },
          suggested_derived_path: referencePath,
          derived_trim: { from_seconds: referenceTime[0], to_seconds: referenceTime[1] },
          fallback: {
            kind: "restore_original_range",
            detail: "删除派生件并按源 " + reference.source_id + " 的 PTS 区间 [" + reference.start_pts + "," + reference.end_pts + ") 重新计划；原片只读。",
          },
          cache_key: referenceKey,
        });
        gaps.push(gap(
          "REVERSIBLE_PRESLICE_REQUIRED",
          "镜 " + shotId + " 的独立声音引用需要可逆预切片（NON_ZERO_IN_POINT_UNSUPPORTED）",
          "由 B 按登记执行预切片；原片保持只读，回退路径已登记。",
          shotId,
          reference.source_id,
        ));
      } else if (reference.start_pts > 0 && referenceFrom <= 0) {
        rejections.push(reject(
          "SILENT_FROM_ZERO_FORBIDDEN",
          "独立声音引用的非零入点被换算成从零取片",
          "禁止静默从零取片；改用可逆预切片。",
          shotId,
          reference.source_id,
        ));
        continue;
      }
      const referencePermille = effectiveSourceAudio === "keep" ? 1000 : effectiveSourceAudio === "duck" ? (duckLevel ?? 0) : 0;
      const referenceLevel = referencePermille / 1000;
      if (effectiveSourceAudio !== "mute" && referencePermille <= 0) {
        rejections.push(reject("DUCK_LEVEL_UNDECLARED", "独立声音引用需要 duck 但未声明电平", "显式声明 duck 电平。", shotId, reference.source_id));
        continue;
      }
      const referenceRow: PlannedClipRow = {
        id: "sound-ref-" + shotId,
        kind: "sound",
        suggested_tree_path: referencePath,
        at_seconds: pictureRow.at_seconds,
        time: referenceTime,
        volume: referenceLevel,
        sound_of_video: true,
        source_sha256: referenceFact.sha256,
        read_method: referenceMethod,
        preslice_id: referenceMethod === "reversible-preslice" ? referencePresliceId : null,
      };
      if (referencePermille > 0) {
        soundLayers.push({
          layer_id: "sound-ref-" + shotId,
          kind: "audio_reference",
          shot_id: shotId,
          source_id: reference.source_id,
          asset_id: null,
          source_sha256: referenceFact.sha256,
          source_time_base: referenceFact.time_base,
          source_start_pts: reference.start_pts,
          source_end_pts: reference.end_pts,
          output_start_frame: outputStart,
          output_end_frame: outputStart + referenceFrames,
          level_permille: referencePermille,
          volume: referenceLevel,
          ducked: effectiveSourceAudio === "duck",
          row: referenceRow,
        });
      }
    }

    if (narrationPresent) {
      if (request.narration === null) {
        rejections.push(reject(
          "NARRATION_ASSET_MISSING",
          "镜 " + shotId + " 声明旁白，但请求没有旁白资产",
          "提供旁白资产，或把候选的旁白状态改为 none。",
          shotId,
          source.source_id,
        ));
        continue;
      }
      for (let index = outputStart; index < outputEnd; index += 1) narrationFrames[index] = true;
    }

    const cueIds: string[] = [];
    if (request.subtitle.enabled && request.subtitle.layers.includes("source_transcript")) {
      if (shot.caption_intent.anchor === "source_transcript") {
        if (fact.transcript_state !== "present") {
          rejections.push(reject(
            "TRANSCRIPT_FACT_MISSING",
            "镜 " + shotId + " 的字幕锚点指向源转写，但源事实的转写状态为 " + fact.transcript_state,
            "补齐该源的转写事实；不得凭空生成字幕。",
            shotId,
            source.source_id,
          ));
          continue;
        }
        let position = 0;
        for (const segment of fact.transcript_segments) {
          const clippedStart = Math.max(segment.start_us, startUs);
          const clippedEnd = Math.min(segment.end_us, endUs);
          if (clippedEnd <= clippedStart) continue;
          position += 1;
          const cueStart = outputStart + outputFramesFromMicroseconds(clippedStart - startUs, output);
          const cueEnd = outputStart + outputFramesFromMicroseconds(clippedEnd - startUs, output);
          if (cueEnd <= cueStart) {
            gaps.push(gap(
              "SUBTITLE_CUE_TOO_SHORT",
              "镜 " + shotId + " 的第 " + position + " 条转写在最终选段内不足一个输出帧，未生成字幕",
              "加长选段或接受该句不字幕。",
              shotId,
              source.source_id,
            ));
            continue;
          }
          if (/[\r\n]/u.test(segment.text) || segment.text.trim().length === 0) {
            rejections.push(reject(
              "SUBTITLE_NOT_SINGLE_LINE",
              "镜 " + shotId + " 的第 " + position + " 条字幕不是单行文本",
              "字幕锚点必须是单行；多行或空文本需先在转写侧修正。",
              shotId,
              source.source_id,
            ));
            continue;
          }
          const cueId = shotId + "-cue-" + position;
          cueIds.push(cueId);
          subtitleCues.push({
            cue_id: cueId,
            shot_id: shotId,
            source_id: source.source_id,
            text: segment.text,
            output_start_frame: cueStart,
            output_end_frame: cueEnd,
            source_start_us: clippedStart,
            source_end_us: clippedEnd,
            origin: "source_transcript",
          });
        }
      } else {
        gaps.push(gap(
          "SUBTITLE_ANCHOR_NONE",
          "镜 " + shotId + " 没有字幕锚点，未生成字幕",
          "字幕只从最终选段重映射；无锚点不得凭空生成。",
          shotId,
          source.source_id,
        ));
      }
    }

    shots.push({
      shot_id: shotId,
      order: shot.order,
      role: shot.role,
      locked: shot.lock.locked,
      output: { start_frame: outputStart, end_frame: outputEnd, duration_frames: durationFrames },
      read: {
        method: readMethod,
        source_id: source.source_id,
        source_sha256: fact.sha256,
        source_relative_path: fact.relative_path,
        time_base: fact.time_base,
        start_pts: startPts,
        end_pts: endPts,
        start_us: startUs,
        end_us: endUs,
        source_frame_count: inRange.length,
        first_frame_pts: firstFramePts,
        last_frame_pts: lastFramePts,
        pts_method: reading.method,
        pts_tool_version: reading.tool_version,
      },
      native_trim: nativeTrim,
      picture: pictureRow,
      preslice_id: presliceId,
      subtitle_cue_ids: cueIds,
      narration_present: narrationPresent,
      source_audio: effectiveSourceAudio,
      cache_key: cacheKey,
    });
    factsForJson.push({
      shot_id: shotId,
      order: shot.order,
      source_id: source.source_id,
      source_sha256: fact.sha256,
      time_base: fact.time_base,
      start_pts: startPts,
      end_pts: endPts,
      output_start_frame: outputStart,
      output_end_frame: outputEnd,
      read_method: readMethod,
      source_audio: effectiveSourceAudio,
      narration_present: narrationPresent,
      subtitle_cue_ids: cueIds,
      cache_key: cacheKey,
    });
  }

  if (rejections.length > 0) return fail();

  const totalFrames = frame;
  if (totalFrames < 1) {
    rejections.push(reject("REQUEST_INVALID", "计划总帧数不足一帧", "至少保留一个选段。"));
    return fail();
  }

  // 旁白必须覆盖整片且不做裁剪或变速（与既有原生草稿语义一致）。
  const narrationSpans: { start_frame: number; end_frame: number }[] = [];
  if (request.narration !== null) {
    if (!isSafeInt(request.narration.duration_us) || request.narration.duration_us <= 0) {
      rejections.push(reject("REQUEST_INVALID", "旁白时长不合法", "旁白时长必须是正整数微秒。"));
      return fail();
    }
    const narrationFramesTotal = outputFramesFromMicroseconds(request.narration.duration_us, output);
    if (narrationFramesTotal < totalFrames) {
      rejections.push(reject(
        "NARRATION_DOES_NOT_COVER",
        "旁白只有 " + narrationFramesTotal + " 帧，计划需要 " + totalFrames + " 帧",
        "旁白必须覆盖完整计划，不得裁剪或变速。",
      ));
      return fail();
    }
    let index = 0;
    while (index < totalFrames) {
      if (narrationFrames[index] !== true) {
        index += 1;
        continue;
      }
      let end = index;
      while (end < totalFrames && narrationFrames[end] === true) end += 1;
      narrationSpans.push({ start_frame: index, end_frame: end });
      index = end;
    }
    soundLayers.push({
      layer_id: "narration",
      kind: "narration",
      shot_id: null,
      source_id: null,
      asset_id: request.narration.asset_id,
      source_sha256: request.narration.sha256,
      source_time_base: null,
      source_start_pts: null,
      source_end_pts: null,
      output_start_frame: 0,
      output_end_frame: totalFrames,
      level_permille: 1000,
      volume: 1,
      ducked: false,
      row: {
        id: "narration",
        kind: "sound",
        suggested_tree_path: "assets/vo/" + request.narration.sha256 + ".wav",
        at_seconds: 0,
        time: null,
        volume: 1,
        sound_of_video: false,
        source_sha256: request.narration.sha256,
        read_method: "native-trim",
        preslice_id: null,
      },
    });
  }

  // 配乐避让：旁白或可闻现场声所在帧必须压到 duck 电平以下。
  const music = request.audio?.music ?? null;
  if (music !== null) {
    if (!isSafeInt(music.level_permille) || music.level_permille < 0 || music.level_permille > 1000) {
      rejections.push(reject("REQUEST_INVALID", "配乐电平不合法", "配乐电平必须是 0–1000 的千分比整数。"));
      return fail();
    }
    if (!isSafeInt(music.duration_us) || music.duration_us <= 0) {
      rejections.push(reject("REQUEST_INVALID", "配乐时长不合法", "配乐时长必须是正整数微秒。"));
      return fail();
    }
    if (outputFramesFromMicroseconds(music.duration_us, output) < totalFrames) {
      rejections.push(reject(
        "MUSIC_DOES_NOT_COVER",
        "配乐只有 " + outputFramesFromMicroseconds(music.duration_us, output) + " 帧，计划需要 " + totalFrames + " 帧",
        "原生没有循环：配乐必须覆盖完整计划，或去掉配乐。",
      ));
      return fail();
    }
    const needsDuck: boolean[] = [];
    let duckNeeded = false;
    for (let index = 0; index < totalFrames; index += 1) {
      const busy = narrationFrames[index] === true
        || soundLayers.some((layer) => layer.level_permille > 0 && index >= layer.output_start_frame && index < layer.output_end_frame);
      needsDuck.push(busy);
      if (busy) duckNeeded = true;
    }
    if (duckNeeded && (music.allow_duck !== true || music.duck_level_permille === null
      || !isSafeInt(music.duck_level_permille) || music.duck_level_permille < 0
      || music.duck_level_permille >= music.level_permille)) {
      rejections.push(reject(
        music.allow_duck !== true ? "MUSIC_NOT_DUCKED" : "MUSIC_DUCK_LEVEL_UNDECLARED",
        "配乐在旁白或可闻现场声处没有可用的避让电平",
        "显式声明 allow_duck 与低于正常电平的 duck_level_permille；配乐不得抢话。",
      ));
      return fail();
    }
    let index = 0;
    while (index < totalFrames) {
      const ducked = needsDuck[index] === true;
      let end = index;
      while (end < totalFrames && (needsDuck[end] === true) === ducked) end += 1;
      soundLayers.push({
        layer_id: "music-" + index,
        kind: "music",
        shot_id: null,
        source_id: null,
        asset_id: music.asset_id,
        source_sha256: music.sha256,
        source_time_base: null,
        source_start_pts: null,
        source_end_pts: null,
        output_start_frame: index,
        output_end_frame: end,
        level_permille: ducked ? (music.duck_level_permille ?? 0) : music.level_permille,
        volume: (ducked ? (music.duck_level_permille ?? 0) : music.level_permille) / 1000,
        ducked,
        row: {
          id: "music-" + index,
          kind: "sound",
          suggested_tree_path: "assets/music/" + music.sha256 + ".wav",
          at_seconds: outputFrameSeconds(index, output),
          time: [outputFrameSeconds(index, output), outputFrameSeconds(end, output)],
          volume: (ducked ? (music.duck_level_permille ?? 0) : music.level_permille) / 1000,
          sound_of_video: false,
          source_sha256: music.sha256,
          read_method: "native-trim",
          preslice_id: null,
        },
      });
      index = end;
    }
  }

  // 同一输出时刻不得出现两层同源声音（重音）。
  for (let left = 0; left < soundLayers.length; left += 1) {
    for (let right = left + 1; right < soundLayers.length; right += 1) {
      const a = soundLayers[left]!;
      const b = soundLayers[right]!;
      if (a.level_permille <= 0 || b.level_permille <= 0) continue;
      if (a.output_start_frame >= b.output_end_frame || b.output_start_frame >= a.output_end_frame) continue;
      if (a.source_id === null || a.source_id !== b.source_id) continue;
      if (a.source_start_pts === null || b.source_start_pts === null
        || a.source_end_pts === null || b.source_end_pts === null) continue;
      if (a.source_start_pts >= b.source_end_pts || b.source_start_pts >= a.source_end_pts) continue;
      rejections.push(reject(
        "DUPLICATE_SOUND_LAYER",
        "图层 " + a.layer_id + " 与 " + b.layer_id + " 在同一时刻播放同一源的重叠区间",
        "同一源的声音不得同时出现两层；去掉独立声音引用或把其中一层设为 mute。",
        a.shot_id ?? b.shot_id,
        a.source_id,
      ));
    }
  }
  if (rejections.length > 0) return fail();

  // 字幕：只有一层来源；不得重叠；不得盖在已有烧录字幕上。
  if (request.subtitle.layers.length > 1) {
    rejections.push(reject(
      "DOUBLE_SUBTITLE_LAYER",
      "字幕声明了 " + request.subtitle.layers.length + " 层来源",
      "同一时刻不得出现两层字幕；只保留一层来源。",
    ));
    return fail();
  }
  if (request.subtitle.enabled && request.subtitle.layers.includes("narration_script")) {
    rejections.push(reject(
      "SUBTITLE_LAYER_UNSUPPORTED",
      "本子包只从最终选段的源转写重映射字幕锚点",
      "旁白稿字幕需要旁白稿与时间事实，留子包 B 接入；不要在此声明第二层字幕。",
    ));
    return fail();
  }
  const orderedCues = [...subtitleCues].sort((left, right) => left.output_start_frame - right.output_start_frame);
  for (let index = 1; index < orderedCues.length; index += 1) {
    const previous = orderedCues[index - 1]!;
    const current = orderedCues[index]!;
    if (current.output_start_frame < previous.output_end_frame) {
      rejections.push(reject(
        "SUBTITLE_OVERLAP",
        "字幕 " + previous.cue_id + " 与 " + current.cue_id + " 在输出帧上重叠",
        "同一时刻不得出现两层字幕；调整选段或转写边界。",
        current.shot_id,
        current.source_id,
      ));
    }
  }
  for (const cue of orderedCues) {
    for (const shot of shots) {
      if (cue.output_start_frame >= shot.output.end_frame || shot.output.start_frame >= cue.output_end_frame) continue;
      const fact = factsById.get(shot.read.source_id);
      if (fact === undefined) continue;
      if (fact.subtitle_burn_safety.state !== "none") {
        rejections.push(reject(
          "SUBTITLE_OVER_BURNED_IN",
          "镜 " + shot.shot_id + " 的源字幕状态为 " + fact.subtitle_burn_safety.state + "，不能再烧一层字幕",
          "确认该源没有烧录字幕并显式登记证据后才允许字幕；严禁对已有烧录字幕再烧一层。",
          shot.shot_id,
          shot.read.source_id,
        ));
      }
    }
  }
  if (rejections.length > 0) return fail();

  const materialClass: MaterialClass = shots.every((shot) => {
    const fact = factsById.get(shot.read.source_id);
    return fact !== undefined && fact.material_class === "REAL_MATERIAL";
  }) ? "REAL_MATERIAL" : "NON_REAL_FIXTURE";

  const facts = {
    schema: SOURCE_RANGE_PLAN_SCHEMA,
    runner_version: SOURCE_RANGE_PLAN_RUNNER_VERSION,
    candidate_id: candidate.candidate_id,
    material_class: materialClass,
    output: { ...output, total_frames: totalFrames },
    native: {
      native_pin: native.native_pin,
      non_zero_in_point: native.non_zero_in_point,
      variable_frame_rate: native.variable_frame_rate,
      trim_quantum_ms: native.trim_quantum_ms,
    },
    pipeline: request.pipeline,
    shots: factsForJson,
    sound_layers: soundLayers.map((layer) => ({
      layer_id: layer.layer_id,
      kind: layer.kind,
      source_id: layer.source_id,
      asset_id: layer.asset_id,
      output_start_frame: layer.output_start_frame,
      output_end_frame: layer.output_end_frame,
      level_permille: layer.level_permille,
      ducked: layer.ducked,
    })),
    subtitle_cues: orderedCues.map((cue) => ({
      cue_id: cue.cue_id,
      shot_id: cue.shot_id,
      output_start_frame: cue.output_start_frame,
      output_end_frame: cue.output_end_frame,
    })),
    preslices: preslices.map((entry) => ({
      preslice_id: entry.preslice_id,
      shot_id: entry.shot_id,
      source_id: entry.source_id,
      start_pts: entry.start_pts,
      end_pts: entry.end_pts,
      reason: entry.reason,
      cache_key: entry.cache_key,
    })),
  };
  const factJson = canonicalJson(facts);

  return {
    ok: true,
    plan: {
      schema: SOURCE_RANGE_PLAN_SCHEMA,
      runner_version: SOURCE_RANGE_PLAN_RUNNER_VERSION,
      candidate_id: candidate.candidate_id,
      material_class: materialClass,
      output: { ...output, total_frames: totalFrames },
      shots,
      sound_layers: soundLayers,
      subtitle_cues: orderedCues,
      preslices,
      narration_spans: narrationSpans,
      cache_keys: cacheKeys,
      fact_json: factJson,
      digest: createHash("sha256").update(factJson).digest("hex"),
    },
    rejections,
    gaps,
  };
}
