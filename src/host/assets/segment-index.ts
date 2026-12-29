/**
 * C04 · SegmentIndex：对原料目录只读建立派生片段索引。
 *
 * 契约（docs/design/narralens-creative-system/OPENMONTAGE.md 组件表 016 行）：
 *   登记资产 → source_id、sha256、起止 PTS（半开）、time_base、关键帧、转写、声音、权利、置信度 → C02。
 *   原片只读，索引为派生物；源变化只失效关联项；坏片隔离且不中断整批。
 *
 * 硬约束：
 *   - 只读源目录；所有写入都在 indexRoot（批准输出根）内，且由一把锁保护；
 *   - 探测与帧定位用 ffprobe 只读；切镜、采帧、声音、转写一律经 NL-015 白名单运行器实调上游工具；
 *   - 人物动作、清晰度、权利、无证据的不确定区间一律 UNKNOWN，不臆造；
 *   - 缓存键覆盖源摘要、上游 SHA、工具文件摘要、运行器版本、区间与选项；重跑复用未变片段；
 *   - 规范化序列化沿用 Host 的 canonicalJson（只允许整数/字符串/布尔/null），因此本索引里没有浮点数：
 *     时间一律是整数 PTS 与整数微秒。
 */

import { createHash } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

import {
  PINNED_UPSTREAM_SHA,
  readUpstreamPipelines,
  type UpstreamReadResult,
} from "../../adapters/openmontage/upstream-readonly-reader.js";
import { canonicalJson, compareUtf8 } from "../engine/source-digest-v1.js";
import {
  SegmentIndexCache,
  cacheKey,
  createFileSystemIndexStorage,
  type CacheArtifact,
  type CacheEntry,
  type CacheIdentity,
  type CacheInterval,
  type CanonicalValue,
  type IndexStorage,
} from "./segment-index-cache.js";
import {
  IndexLockError,
  createFlockFallbackLockProvider,
  createHostLeaseLockProvider,
  type IndexLock,
  type IndexLockProvider,
} from "./segment-index-lock.js";
import {
  SEGMENT_INDEX_RUNNER_VERSION,
  UPSTREAM_ANALYSIS_SCRIPT,
  createFfprobeMediaProbe,
  createSourceFrameLocator,
  createTranscriptionProbe,
  createUpstreamToolRunner,
  decideIndexTool,
  microsecondsToPts,
  parseTimeBase,
  ptsToMicroseconds,
  relativizeArtifact,
  secondsToMicroseconds,
  type FrameLocator,
  type MediaProbe,
  type MediaProbeFacts,
  type TimeBase,
  type TranscriptionAvailability,
  type TranscriptionProbe,
  type UpstreamToolRunner,
} from "./segment-index-tools.js";

export const SEGMENT_INDEX_SCHEMA = "narralens.segment-index@1";
export const SEGMENT_INDEX_RUN_LOG_SCHEMA = "narralens.segment-index.run@1";

export const MEDIA_EXTENSIONS: ReadonlySet<string> = new Set([
  "mp4", "m4v", "mov", "mkv", "webm", "avi", "ogv",
  "mp3", "wav", "m4a", "aac", "flac", "ogg", "oga", "opus", "aif", "aiff",
]);

export interface IndexGap {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly source_id: string | null;
}

export interface ScannedFile {
  readonly relative_path: string;
  readonly bytes: number;
  readonly kind: "file" | "symlink" | "other";
}

export interface SkippedFile {
  readonly root: string;
  readonly relative_path: string;
  readonly reason: string;
}

export interface DuplicateRef {
  readonly root: string;
  readonly relative_path: string;
  readonly bytes: number;
}

export interface SourceOrigin {
  readonly label: string;
  readonly evidence_path: string | null;
  readonly evidence_sha256: string | null;
  readonly note: string | null;
}

export interface RightsFacts {
  readonly state: "UNKNOWN" | "recorded";
  readonly source_label: string | null;
  readonly license_label: string | null;
  readonly evidence_path: string | null;
  readonly evidence_sha256: string | null;
}

export interface KeyframeFact {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly requested_us: number;
  readonly pts: number;
  readonly pts_us: number;
  readonly located: boolean;
  readonly within_segment: boolean;
}

export type SoundState = "audible" | "silent" | "no_audio_stream" | "UNKNOWN";

export interface SoundFacts {
  readonly state: SoundState;
  readonly evidence: string;
  readonly active_seconds: number | null;
  readonly peak_milli_lufs: number | null;
}

export type TranscriptState = "present" | "empty" | "unavailable" | "not_run" | "no_audio_stream";

export interface TranscriptSegmentFact {
  readonly start_us: number;
  readonly end_us: number;
  readonly text: string;
}

export interface TranscriptFacts {
  readonly state: TranscriptState;
  readonly reason: string | null;
  readonly model_size: string | null;
  readonly language: string | null;
  readonly segments: readonly TranscriptSegmentFact[];
}

export interface UncertainInterval {
  readonly start_pts: number;
  readonly end_pts: number;
  readonly reason: string;
}

export interface ConfidenceFacts {
  readonly level: "high" | "medium" | "low";
  readonly basis: readonly string[];
}

export interface SegmentRecord {
  readonly segment_id: string;
  readonly source_id: string;
  readonly sha256: string;
  readonly time_base: string;
  readonly start_pts: number;
  readonly end_pts: number;
  readonly start_us: number;
  readonly end_us: number;
  readonly end_pts_clamped: boolean;
  readonly keyframes: readonly KeyframeFact[];
  readonly sound: SoundFacts;
  readonly transcript: TranscriptFacts;
  readonly rights: RightsFacts;
  readonly people_action: "UNKNOWN";
  readonly sharpness: "UNKNOWN";
  readonly uncertain_intervals: readonly UncertainInterval[];
  readonly confidence: ConfidenceFacts;
}

export interface SourceAudioFacts {
  readonly stream_count: number;
  readonly codec: string | null;
  readonly sample_rate: number | null;
  readonly channels: number | null;
  readonly state: SoundState;
  readonly evidence: string;
  readonly active_seconds: number | null;
  readonly peak_milli_lufs: number | null;
  readonly threshold_milli_lufs: number | null;
}

export interface SourceRecord {
  readonly source_id: string;
  readonly sha256: string;
  readonly status: "indexed" | "isolated" | "invalidated";
  readonly root: string;
  readonly relative_path: string;
  readonly bytes: number;
  readonly origin: SourceOrigin;
  readonly duplicates: readonly DuplicateRef[];
  readonly verified_unchanged: boolean;
  readonly probe: MediaProbeFacts | null;
  readonly error: { readonly code: string; readonly detail: string } | null;
  readonly audio: SourceAudioFacts | null;
  readonly transcript: TranscriptFacts | null;
  readonly rights: RightsFacts;
  readonly segments: readonly SegmentRecord[];
  readonly gaps: readonly IndexGap[];
}

export interface SegmentIndex {
  readonly schema: typeof SEGMENT_INDEX_SCHEMA;
  readonly runner_version: string;
  readonly upstream: {
    readonly pinned_sha: string;
    readonly observed_sha: string;
    readonly tool_file_digests: Readonly<Record<string, string>>;
  };
  readonly lock: { readonly kind: string; readonly detail: string };
  readonly roots: readonly string[];
  readonly sources: readonly SourceRecord[];
  readonly skipped: readonly SkippedFile[];
  readonly gaps: readonly IndexGap[];
}

export interface RunLogToolCall {
  readonly tool: string;
  readonly source_id: string;
  readonly key: string;
  readonly reused: boolean;
  readonly ok: boolean;
  readonly detail: string | null;
}

export interface RunLog {
  readonly format: typeof SEGMENT_INDEX_RUN_LOG_SCHEMA;
  readonly started_at: string;
  readonly finished_at: string;
  readonly lock: { readonly kind: string; readonly detail: string };
  readonly index_sha256: string;
  readonly tool_calls: readonly RunLogToolCall[];
  readonly reused_count: number;
  readonly executed_count: number;
  readonly gaps: readonly IndexGap[];
}

export interface SegmentIndexDependencies {
  readonly storage: IndexStorage;
  readonly listFiles: (root: string) => Promise<readonly ScannedFile[]>;
  readonly probe: MediaProbe;
  readonly locateFrame: FrameLocator;
  readonly runTool: UpstreamToolRunner;
  readonly observeUpstream: () => Promise<UpstreamReadResult>;
  readonly transcriptionProbe: TranscriptionProbe;
  readonly lock: IndexLockProvider;
  readonly now: () => Date;
}

export interface BuildSegmentIndexOptions {
  readonly roots: readonly string[];
  readonly indexRoot: string;
  readonly vendorDir: string;
  readonly dependencies?: Partial<SegmentIndexDependencies>;
  readonly lock?: "host-lease" | "flock-fallback";
  readonly pythonExecutable?: string;
  readonly transcription?: {
    readonly enabled?: boolean;
    readonly modelSize?: string;
    readonly language?: string;
  };
  readonly sceneDetect?: { readonly minSceneLengthSeconds?: number; readonly proxy30?: boolean };
  readonly keyframes?: {
    readonly maxPerSegment?: number;
    readonly maxSegments?: number;
    readonly format?: "jpg" | "png";
    readonly quality?: number;
  };
}

export interface BuildSegmentIndexResult {
  readonly ok: boolean;
  readonly index: SegmentIndex | null;
  readonly index_text: string | null;
  readonly run_log: RunLog | null;
  readonly gaps: readonly IndexGap[];
}

function gap(code: string, detail: string, recovery: string, sourceId: string | null = null, recoverable = true): IndexGap {
  return { code, detail, recoverable, recovery, source_id: sourceId };
}

function isPathInside(root: string, candidate: string): boolean {
  const normalizedRoot = root.endsWith(sep) ? root : root + sep;
  return candidate === root || candidate.startsWith(normalizedRoot);
}

export function createFileSystemLister(): (root: string) => Promise<readonly ScannedFile[]> {
  return async (root: string): Promise<readonly ScannedFile[]> => {
    const found: ScannedFile[] = [];
    const walk = async (directory: string, prefix: string): Promise<void> => {
      const entries = await readdir(directory, { withFileTypes: true });
      const names = entries.map((entry) => entry.name).sort(compareUtf8);
      for (const name of names) {
        const absolute = join(directory, name);
        const relativePath = prefix === "" ? name : prefix + "/" + name;
        const facts = await lstat(absolute);
        if (facts.isSymbolicLink()) found.push({ relative_path: relativePath, bytes: facts.size, kind: "symlink" });
        else if (facts.isDirectory()) await walk(absolute, relativePath);
        else if (facts.isFile()) found.push({ relative_path: relativePath, bytes: facts.size, kind: "file" });
        else found.push({ relative_path: relativePath, bytes: facts.size, kind: "other" });
      }
    };
    await walk(root, "");
    return found.sort((left, right) => compareUtf8(left.relative_path, right.relative_path));
  };
}

function extensionOf(relativePath: string): string {
  const value = extname(relativePath);
  return value.startsWith(".") ? value.slice(1).toLowerCase() : value.toLowerCase();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asInteger(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function milli(value: number): number {
  return Math.round(value * 1000);
}

interface SceneFact {
  readonly index: number;
  readonly start_us: number;
  readonly end_us: number;
  readonly duration_us: number;
}

interface NormalizedSceneList {
  readonly method: string;
  readonly scenes: readonly SceneFact[];
  readonly output: string | null;
}

function parseSceneList(value: CanonicalValue): NormalizedSceneList {
  const record = asRecord(value);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect");
  const rawScenes = record["scenes"];
  if (!Array.isArray(rawScenes)) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scenes");
  const scenes: SceneFact[] = [];
  for (const item of rawScenes) {
    const scene = asRecord(item);
    if (scene === null) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scene");
    const index = asInteger(scene["index"]);
    const startUs = asInteger(scene["start_us"]);
    const endUs = asInteger(scene["end_us"]);
    const durationUs = asInteger(scene["duration_us"]);
    if (index === null || startUs === null || endUs === null || durationUs === null) {
      throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scene_field");
    }
    scenes.push({ index, start_us: startUs, end_us: endUs, duration_us: durationUs });
  }
  const method = asText(record["method"]);
  const output = asText(record["output"]);
  return { method: method ?? "UNKNOWN", scenes, output: output ?? null };
}

function normalizeSceneDetect(data: unknown, indexRoot: string): { result: CanonicalValue; artifacts: readonly string[] } {
  const record = asRecord(data);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect");
  const rawScenes = record["scenes"];
  if (!Array.isArray(rawScenes)) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scenes");
  const scenes: SceneFact[] = [];
  for (const item of rawScenes) {
    const scene = asRecord(item);
    if (scene === null) throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scene");
    const startSeconds = asNumber(scene["start_seconds"]);
    const endSeconds = asNumber(scene["end_seconds"]);
    const index = asInteger(scene["index"]);
    if (index === null || startSeconds === null || endSeconds === null) {
      throw new Error("TOOL_PAYLOAD_INVALID:scene_detect.scene_field");
    }
    const startUs = secondsToMicroseconds(startSeconds);
    const endUs = secondsToMicroseconds(endSeconds);
    scenes.push({ index, start_us: startUs, end_us: endUs, duration_us: endUs - startUs });
  }
  const method = asText(record["method"]) ?? "UNKNOWN";
  const outputAbsolute = asText(record["output"]);
  const output = outputAbsolute === null ? null : relativizeArtifact(indexRoot, outputAbsolute);
  const result: CanonicalValue = {
    method,
    scene_count: scenes.length,
    scenes: scenes.map((scene) => ({
      index: scene.index,
      start_us: scene.start_us,
      end_us: scene.end_us,
      duration_us: scene.duration_us,
    })),
    output,
  };
  return { result, artifacts: outputAbsolute === null ? [] : [outputAbsolute] };
}

interface FrameFact {
  readonly path: string;
  readonly timestamp_us: number;
  readonly index: number;
}

interface NormalizedFrameList {
  readonly strategy: string;
  readonly frames: readonly FrameFact[];
}

function parseFrameList(value: CanonicalValue): NormalizedFrameList {
  const record = asRecord(value);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler");
  const rawFrames = record["frames"];
  if (!Array.isArray(rawFrames)) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frames");
  const frames: FrameFact[] = [];
  for (const item of rawFrames) {
    const frame = asRecord(item);
    if (frame === null) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frame");
    const path = asText(frame["path"]);
    const timestampUs = asInteger(frame["timestamp_us"]);
    const index = asInteger(frame["index"]);
    if (path === null || timestampUs === null || index === null) {
      throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frame_field");
    }
    frames.push({ path, timestamp_us: timestampUs, index });
  }
  return { strategy: asText(record["strategy"]) ?? "UNKNOWN", frames };
}

function normalizeFrameSampler(data: unknown, indexRoot: string): { result: CanonicalValue; artifacts: readonly string[] } {
  const record = asRecord(data);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler");
  const rawFrames = record["frames"];
  if (!Array.isArray(rawFrames)) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frames");
  const frames: FrameFact[] = [];
  const artifacts: string[] = [];
  for (const item of rawFrames) {
    const frame = asRecord(item);
    if (frame === null) throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frame");
    const absolute = asText(frame["path"]);
    const timestampSeconds = asNumber(frame["timestamp_seconds"]);
    const index = asInteger(frame["index"]);
    if (absolute === null || timestampSeconds === null || index === null) {
      throw new Error("TOOL_PAYLOAD_INVALID:frame_sampler.frame_field");
    }
    frames.push({ path: relativizeArtifact(indexRoot, absolute), timestamp_us: secondsToMicroseconds(timestampSeconds), index });
    artifacts.push(absolute);
  }
  const result: CanonicalValue = {
    strategy: asText(record["strategy"]) ?? "UNKNOWN",
    frame_count: frames.length,
    frames: frames.map((frame) => ({ path: frame.path, timestamp_us: frame.timestamp_us, index: frame.index })),
  };
  return { result, artifacts };
}

interface EnergyPoint {
  readonly time_seconds: number;
  readonly loudness_milli_lufs: number;
  readonly active: boolean;
}

interface NormalizedEnergy {
  readonly threshold_milli_lufs: number | null;
  readonly total_seconds: number | null;
  readonly active_seconds: number | null;
  readonly peak_milli_lufs: number | null;
  readonly profile: readonly EnergyPoint[];
}

function parseEnergy(value: CanonicalValue): NormalizedEnergy {
  const record = asRecord(value);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy");
  const rawProfile = record["profile"];
  if (!Array.isArray(rawProfile)) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.profile");
  const profile: EnergyPoint[] = [];
  for (const item of rawProfile) {
    const point = asRecord(item);
    if (point === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.point");
    const timeSeconds = asInteger(point["time_seconds"]);
    const loudness = asInteger(point["loudness_milli_lufs"]);
    if (timeSeconds === null || loudness === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.point_field");
    profile.push({ time_seconds: timeSeconds, loudness_milli_lufs: loudness, active: point["active"] === true });
  }
  return {
    threshold_milli_lufs: asInteger(record["threshold_milli_lufs"]),
    total_seconds: asInteger(record["total_seconds"]),
    active_seconds: asInteger(record["active_seconds"]),
    peak_milli_lufs: asInteger(record["peak_milli_lufs"]),
    profile,
  };
}

function normalizeAudioEnergy(data: unknown): { result: CanonicalValue; artifacts: readonly string[] } {
  const record = asRecord(data);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy");
  const analysis = asRecord(record["analysis"]);
  if (analysis === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.analysis");
  const rawProfile = record["energy_profile"];
  if (!Array.isArray(rawProfile)) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.profile");
  const profile: EnergyPoint[] = [];
  for (const item of rawProfile) {
    const point = asRecord(item);
    if (point === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.point");
    const timeSeconds = asInteger(point["time_seconds"]);
    const loudness = asNumber(point["loudness_lufs"]);
    if (timeSeconds === null || loudness === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_energy.point_field");
    profile.push({ time_seconds: timeSeconds, loudness_milli_lufs: milli(loudness), active: point["active"] === true });
  }
  const threshold = asNumber(analysis["threshold_lufs"]);
  const peak = asNumber(analysis["peak_loudness_lufs"]);
  const result: CanonicalValue = {
    threshold_milli_lufs: threshold === null ? null : milli(threshold),
    total_seconds: asInteger(analysis["total_seconds"]),
    active_seconds: asInteger(analysis["active_seconds"]),
    peak_milli_lufs: peak === null ? null : milli(peak),
    profile: profile.map((point) => ({
      time_seconds: point.time_seconds,
      loudness_milli_lufs: point.loudness_milli_lufs,
      active: point.active,
    })),
  };
  return { result, artifacts: [] };
}

interface NormalizedAudioProbe {
  readonly duration_us: number | null;
  readonly stream_count: number | null;
  readonly audio_codec: string | null;
  readonly audio_sample_rate: number | null;
  readonly audio_channels: number | null;
}

function parseAudioProbe(value: CanonicalValue): NormalizedAudioProbe {
  const record = asRecord(value);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_probe");
  const audio = asRecord(record["audio"]);
  return {
    duration_us: asInteger(record["duration_us"]),
    stream_count: asInteger(record["stream_count"]),
    audio_codec: audio === null ? null : asText(audio["codec"]),
    audio_sample_rate: audio === null ? null : asInteger(audio["sample_rate"]),
    audio_channels: audio === null ? null : asInteger(audio["channels"]),
  };
}

function normalizeAudioProbe(data: unknown): { result: CanonicalValue; artifacts: readonly string[] } {
  const record = asRecord(data);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:audio_probe");
  const durationSeconds = asNumber(record["duration_seconds"]);
  const audio = asRecord(record["audio"]);
  const result: CanonicalValue = {
    duration_us: durationSeconds === null ? null : secondsToMicroseconds(durationSeconds),
    stream_count: asInteger(record["stream_count"]),
    audio: audio === null
      ? null
      : {
        codec: asText(audio["codec"]),
        sample_rate: asInteger(audio["sample_rate"]),
        channels: asInteger(audio["channels"]),
      },
  };
  return { result, artifacts: [] };
}

interface NormalizedTranscript {
  readonly language: string | null;
  readonly model_size: string | null;
  readonly segments: readonly TranscriptSegmentFact[];
}

function parseTranscript(value: CanonicalValue): NormalizedTranscript {
  const record = asRecord(value);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber");
  const rawSegments = record["segments"];
  if (!Array.isArray(rawSegments)) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segments");
  const segments: TranscriptSegmentFact[] = [];
  for (const item of rawSegments) {
    const segment = asRecord(item);
    if (segment === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segment");
    const startUs = asInteger(segment["start_us"]);
    const endUs = asInteger(segment["end_us"]);
    const text = asText(segment["text"]) ?? "";
    if (startUs === null || endUs === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segment_field");
    segments.push({ start_us: startUs, end_us: endUs, text });
  }
  return {
    language: asText(record["language"]),
    model_size: asText(record["model_size"]),
    segments,
  };
}

function normalizeTranscriber(data: unknown): { result: CanonicalValue; artifacts: readonly string[] } {
  const record = asRecord(data);
  if (record === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber");
  const rawSegments = record["segments"];
  if (!Array.isArray(rawSegments)) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segments");
  const segments: TranscriptSegmentFact[] = [];
  for (const item of rawSegments) {
    const segment = asRecord(item);
    if (segment === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segment");
    const start = asNumber(segment["start"]);
    const end = asNumber(segment["end"]);
    if (start === null || end === null) throw new Error("TOOL_PAYLOAD_INVALID:transcriber.segment_field");
    segments.push({
      start_us: secondsToMicroseconds(start),
      end_us: secondsToMicroseconds(end),
      text: asText(segment["text"]) ?? "",
    });
  }
  const result: CanonicalValue = {
    language: asText(record["language"]),
    model_size: asText(record["model_size"]),
    segment_count: segments.length,
    segments: segments.map((segment) => ({
      start_us: segment.start_us,
      end_us: segment.end_us,
      text: segment.text,
    })),
  };
  return { result, artifacts: [] };
}

interface BuildContext {
  readonly deps: SegmentIndexDependencies;
  readonly cache: SegmentIndexCache;
  readonly indexRoot: string;
  readonly upstreamSha: string;
  readonly toolFileDigests: Readonly<Record<string, string>>;
  readonly toolCalls: RunLogToolCall[];
  readonly gaps: IndexGap[];
  readonly transcription: {
    readonly enabled: boolean;
    readonly modelSize: string;
    readonly language: string | null;
  };
  readonly sceneDetectMinSceneLengthSeconds: number;
  readonly proxy30: boolean;
  readonly keyframeFormat: "jpg" | "png";
  readonly keyframeQuality: number;
  readonly maxKeyframesPerSegment: number;
  readonly maxSegmentsWithKeyframes: number;
}

interface CachedToolOutcome {
  readonly ok: boolean;
  readonly reused: boolean;
  readonly key: string;
  readonly tool_version: string | null;
  readonly result: CanonicalValue | null;
  readonly error: string | null;
}

async function runCachedTool(
  context: BuildContext,
  source: { readonly source_id: string; readonly sha256: string },
  tool: string,
  interval: CacheInterval,
  options: Readonly<Record<string, CanonicalValue>>,
  buildParams: (key: string) => Readonly<Record<string, unknown>>,
  normalize: (data: unknown, indexRoot: string) => { result: CanonicalValue; artifacts: readonly string[] },
  transcription?: TranscriptionAvailability | null,
): Promise<CachedToolOutcome> {
  const identity: CacheIdentity = {
    schema: "narralens.segment-index.cache@1",
    source_sha256: source.sha256,
    tool,
    tool_file_sha256: context.toolFileDigests[tool] ?? "UNKNOWN",
    upstream_sha: context.upstreamSha,
    runner_version: SEGMENT_INDEX_RUNNER_VERSION,
    runner_script_sha256: createHash("sha256").update(UPSTREAM_ANALYSIS_SCRIPT).digest("hex"),
    interval,
    options,
  };
  const key = cacheKey(identity);
  const cached = await context.cache.read(identity);
  if (cached.entry !== null) {
    context.toolCalls.push({
      tool,
      source_id: source.source_id,
      key,
      reused: true,
      ok: true,
      detail: "cache:" + cached.reason,
    });
    return { ok: true, reused: true, key, tool_version: cached.entry.tool_version, result: cached.entry.result, error: null };
  }
  const outcome = await context.deps.runTool({
    tool,
    params: buildParams(key),
    ...(transcription === undefined ? {} : { transcription }),
  });
  if (!outcome.ok) {
    context.toolCalls.push({ tool, source_id: source.source_id, key, reused: false, ok: false, detail: outcome.error });
    return { ok: false, reused: false, key, tool_version: outcome.tool_version, result: null, error: outcome.error };
  }
  let normalized: { result: CanonicalValue; artifacts: readonly string[] };
  try {
    normalized = normalize(outcome.data, context.indexRoot);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    context.toolCalls.push({ tool, source_id: source.source_id, key, reused: false, ok: false, detail });
    return { ok: false, reused: false, key, tool_version: outcome.tool_version, result: null, error: detail };
  }
  const artifacts: CacheArtifact[] = [];
  for (const absolute of normalized.artifacts) {
    const bytes = await context.deps.storage.fileBytes(absolute);
    if (bytes === null) {
      const detail = "ARTIFACT_MISSING:" + absolute;
      context.toolCalls.push({ tool, source_id: source.source_id, key, reused: false, ok: false, detail });
      return { ok: false, reused: false, key, tool_version: outcome.tool_version, result: null, error: detail };
    }
    artifacts.push({
      path: relativizeArtifact(context.indexRoot, absolute),
      sha256: await context.deps.storage.hashFile(absolute),
      bytes,
    });
  }
  const entry: CacheEntry = {
    format: "narralens.segment-index.cache@1",
    key,
    identity,
    tool_version: outcome.tool_version,
    result: normalized.result,
    artifacts,
  };
  await context.cache.write(entry);
  context.toolCalls.push({
    tool,
    source_id: source.source_id,
    key,
    reused: false,
    ok: true,
    detail: "cache:" + cached.reason,
  });
  return { ok: true, reused: false, key, tool_version: outcome.tool_version, result: normalized.result, error: null };
}

async function readSidecar(
  context: BuildContext,
  path: string,
): Promise<{ readonly text: string; readonly sha256: string } | null> {
  const text = await context.deps.storage.readText(path);
  if (text === null) return null;
  return { text, sha256: await context.deps.storage.hashFile(path) };
}

function parseSidecarJson(text: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return null;
  }
}

function segmentSound(
  sourceState: SoundState,
  energy: NormalizedEnergy | null,
  startUs: number,
  endUs: number,
): SoundFacts {
  if (sourceState === "no_audio_stream") {
    return { state: "no_audio_stream", evidence: "PROBE_NO_AUDIO_STREAM", active_seconds: null, peak_milli_lufs: null };
  }
  if (energy === null) {
    return { state: "UNKNOWN", evidence: "AUDIO_ENERGY_UNAVAILABLE", active_seconds: null, peak_milli_lufs: null };
  }
  let active = 0;
  let peak: number | null = null;
  for (const point of energy.profile) {
    const pointStart = point.time_seconds * 1_000_000;
    const pointEnd = pointStart + 1_000_000;
    if (pointStart >= endUs || pointEnd <= startUs) continue;
    if (point.active) active += 1;
    if (peak === null || point.loudness_milli_lufs > peak) peak = point.loudness_milli_lufs;
  }
  return {
    state: active > 0 ? "audible" : "silent",
    evidence: "AUDIO_ENERGY_PROFILE",
    active_seconds: active,
    peak_milli_lufs: peak,
  };
}

function segmentTranscript(
  source: TranscriptFacts,
  startUs: number,
  endUs: number,
): TranscriptFacts {
  if (source.state !== "present" && source.state !== "empty") {
    return { state: source.state, reason: source.reason, model_size: source.model_size, language: source.language, segments: [] };
  }
  const overlapping = source.segments.filter((item) => item.start_us < endUs && item.end_us > startUs);
  return {
    state: overlapping.length > 0 ? "present" : "empty",
    reason: source.reason,
    model_size: source.model_size,
    language: source.language,
    segments: overlapping,
  };
}

function confidenceOf(basis: readonly string[]): ConfidenceFacts {
  const has = (code: string): boolean => basis.includes(code);
  const level = has("PROBE_OK") && has("SCENE_DETECT_OK") && has("KEYFRAMES_LOCATED") && has("AUDIO_EVIDENCE")
    ? "high"
    : has("PROBE_OK") && has("SCENE_DETECT_OK") ? "medium" : "low";
  return { level, basis };
}

async function buildSource(
  context: BuildContext,
  entry: {
    readonly sha256: string;
    readonly root: string;
    readonly relative_path: string;
    readonly absolute: string;
    readonly bytes: number;
    readonly duplicates: readonly DuplicateRef[];
  },
): Promise<SourceRecord> {
  const sourceId = "src_" + entry.sha256.slice(0, 32);
  const sourceGaps: IndexGap[] = [];
  const originSidecar = await readSidecar(context, entry.absolute + ".fixture.json");
  const originRecord = originSidecar === null ? null : parseSidecarJson(originSidecar.text);
  const origin: SourceOrigin = {
    label: originRecord === null ? "UNLABELED_SOURCE" : (asText(originRecord["label"]) ?? "UNLABELED_SOURCE"),
    evidence_path: originSidecar === null ? null : entry.absolute + ".fixture.json",
    evidence_sha256: originSidecar === null ? null : originSidecar.sha256,
    note: originRecord === null ? null : asText(originRecord["note"]),
  };
  const rightsSidecar = await readSidecar(context, entry.absolute + ".rights.json");
  const rightsRecord = rightsSidecar === null ? null : parseSidecarJson(rightsSidecar.text);
  const rights: RightsFacts = rightsRecord === null
    ? { state: "UNKNOWN", source_label: null, license_label: null, evidence_path: null, evidence_sha256: null }
    : {
      state: "recorded",
      source_label: asText(rightsRecord["source_label"]),
      license_label: asText(rightsRecord["license_label"]),
      evidence_path: entry.absolute + ".rights.json",
      evidence_sha256: rightsSidecar === null ? null : rightsSidecar.sha256,
    };

  const probe = await context.deps.probe(entry.absolute);
  if (!probe.ok) {
    const code = probe.error_code ?? "SOURCE_UNREADABLE";
    sourceGaps.push(gap(code, "源无法探测：" + (probe.error_detail ?? "未知原因"), "隔离该源后单独修复；整批继续。", sourceId));
    return {
      source_id: sourceId,
      sha256: entry.sha256,
      status: "isolated",
      root: entry.root,
      relative_path: entry.relative_path,
      bytes: entry.bytes,
      origin,
      duplicates: entry.duplicates,
      verified_unchanged: true,
      probe,
      error: { code, detail: probe.error_detail ?? "未知原因" },
      audio: null,
      transcript: null,
      rights,
      segments: [],
      gaps: sourceGaps,
    };
  }

  const timeBase: TimeBase | null = parseTimeBase(probe.time_base);
  const durationPts = probe.duration_us !== null && timeBase !== null
    ? microsecondsToPts(probe.duration_us, timeBase)
    : null;
  const wholeInterval: CacheInterval = {
    start_pts: 0,
    end_pts: durationPts ?? 0,
    time_base: probe.time_base ?? "",
  };

  // ---- 声音 -------------------------------------------------------------
  let energy: NormalizedEnergy | null = null;
  let audioProbeFacts: NormalizedAudioProbe | null = null;
  if (probe.audio_stream_count > 0) {
    const probeOutcome = await runCachedTool(
      context,
      { source_id: sourceId, sha256: entry.sha256 },
      "audio_probe",
      wholeInterval,
      {},
      () => ({ input_path: entry.absolute }),
      (data) => normalizeAudioProbe(data),
    );
    if (probeOutcome.ok && probeOutcome.result !== null) {
      audioProbeFacts = parseAudioProbe(probeOutcome.result);
    } else {
      sourceGaps.push(gap("AUDIO_PROBE_FAILED", probeOutcome.error ?? "未知错误", "修复后重跑；该源的声音字段保持 UNKNOWN。", sourceId));
    }
    const energyOutcome = await runCachedTool(
      context,
      { source_id: sourceId, sha256: entry.sha256 },
      "audio_energy",
      wholeInterval,
      {},
      () => ({ input_path: entry.absolute }),
      (data) => normalizeAudioEnergy(data),
    );
    if (energyOutcome.ok && energyOutcome.result !== null) {
      energy = parseEnergy(energyOutcome.result);
    } else {
      sourceGaps.push(gap("AUDIO_ENERGY_FAILED", energyOutcome.error ?? "未知错误", "修复后重跑；该源的声音状态保持 UNKNOWN。", sourceId));
    }
  }
  const sourceSoundState: SoundState = probe.audio_stream_count === 0
    ? "no_audio_stream"
    : energy === null ? "UNKNOWN" : (energy.active_seconds ?? 0) > 0 ? "audible" : "silent";
  const audio: SourceAudioFacts = {
    stream_count: probe.audio_stream_count,
    codec: audioProbeFacts?.audio_codec ?? probe.audio_codec,
    sample_rate: audioProbeFacts?.audio_sample_rate ?? probe.audio_sample_rate,
    channels: audioProbeFacts?.audio_channels ?? probe.audio_channels,
    state: sourceSoundState,
    evidence: probe.audio_stream_count === 0 ? "PROBE_NO_AUDIO_STREAM" : energy === null ? "AUDIO_ENERGY_UNAVAILABLE" : "AUDIO_ENERGY_PROFILE",
    active_seconds: energy === null ? null : energy.active_seconds,
    peak_milli_lufs: energy === null ? null : energy.peak_milli_lufs,
    threshold_milli_lufs: energy === null ? null : energy.threshold_milli_lufs,
  };

  // ---- 原声转写 ---------------------------------------------------------
  let transcript: TranscriptFacts;
  if (probe.audio_stream_count === 0) {
    transcript = { state: "no_audio_stream", reason: "源没有音频流，无需转写。", model_size: null, language: null, segments: [] };
  } else if (!context.transcription.enabled) {
    transcript = { state: "not_run", reason: "本次构建未启用转写。", model_size: null, language: null, segments: [] };
    sourceGaps.push(gap("TRANSCRIPT_NOT_RUN", "本次构建未启用转写。", "显式启用转写后重跑。", sourceId));
  } else {
    const availability: TranscriptionAvailability = await context.deps.transcriptionProbe(context.transcription.modelSize);
    const decision = decideIndexTool("transcriber", availability);
    if (!decision.approved) {
      transcript = { state: "unavailable", reason: decision.reason, model_size: null, language: null, segments: [] };
      sourceGaps.push(gap("TRANSCRIPT_UNAVAILABLE", decision.reason, "提供本地离线转写能力后重跑；不做静默替代、不外发。", sourceId));
    } else {
      const transcriptOutcome = await runCachedTool(
        context,
        { source_id: sourceId, sha256: entry.sha256 },
        "transcriber",
        wholeInterval,
        {
          model_size: context.transcription.modelSize,
          language: context.transcription.language ?? "",
          diarize: false,
        },
        (key) => ({
          input_path: entry.absolute,
          model_size: context.transcription.modelSize,
          ...(context.transcription.language === null ? {} : { language: context.transcription.language }),
          diarize: false,
          output_dir: join(context.indexRoot, "artifacts", sourceId, "transcriber", key),
        }),
        (data) => normalizeTranscriber(data),
        availability,
      );
      if (transcriptOutcome.ok && transcriptOutcome.result !== null) {
        const parsed = parseTranscript(transcriptOutcome.result);
        transcript = {
          state: parsed.segments.length > 0 ? "present" : "empty",
          reason: null,
          model_size: parsed.model_size,
          language: parsed.language,
          segments: parsed.segments,
        };
      } else {
        transcript = { state: "unavailable", reason: transcriptOutcome.error ?? "未知错误", model_size: null, language: null, segments: [] };
        sourceGaps.push(gap("TRANSCRIPT_UNAVAILABLE", transcriptOutcome.error ?? "未知错误", "修复本地转写后重跑；不做静默替代、不外发。", sourceId));
      }
    }
  }

  // ---- 切镜与关键帧 -----------------------------------------------------
  const segments: SegmentRecord[] = [];
  let sceneDetectOk = false;
  if (probe.video_stream_count === 0) {
    sourceGaps.push(gap("NO_VIDEO_STREAM", "源没有视频流，不产生片段。", "如需片段请提供带视频流的源。", sourceId));
  } else if (timeBase === null) {
    sourceGaps.push(gap("TIME_BASE_UNAVAILABLE", "ffprobe 未给出视频流 time_base，无法换算 PTS。", "修复源或探测后重跑。", sourceId));
  } else {
    const sceneOutcome = await runCachedTool(
      context,
      { source_id: sourceId, sha256: entry.sha256 },
      "scene_detect",
      wholeInterval,
      { method: "content", min_scene_length_us: secondsToMicroseconds(context.sceneDetectMinSceneLengthSeconds) },
      (key) => ({
        input_path: entry.absolute,
        method: "content",
        min_scene_length_seconds: context.sceneDetectMinSceneLengthSeconds,
        output_path: join(context.indexRoot, "artifacts", sourceId, "scene_detect", key + ".json"),
      }),
      (data, indexRoot) => normalizeSceneDetect(data, indexRoot),
    );
    if (!sceneOutcome.ok || sceneOutcome.result === null) {
      sourceGaps.push(gap("SCENE_DETECT_FAILED", sceneOutcome.error ?? "未知错误", "修复上游切镜工具后重跑；该源不产生片段。", sourceId));
    } else {
      sceneDetectOk = true;
      const sceneList = parseSceneList(sceneOutcome.result);
      let keyframedSegments = 0;
      for (const scene of sceneList.scenes) {
        const startPts = Math.max(0, microsecondsToPts(scene.start_us, timeBase));
        let endPts = microsecondsToPts(scene.end_us, timeBase);
        // Only picture-only proxies have a known exact clock. The scene tool rounds to ms.
        if (context.proxy30 && scene === sceneList.scenes.at(-1) && scene.end_us > scene.start_us &&
            probe.time_base === "1/90000" && probe.avg_frame_rate === "30/1" && probe.r_frame_rate === "30/1" &&
            probe.frame_rate_kind === "constant_by_rate" && probe.audio_stream_count === 0 &&
            probe.nb_frames !== null && durationPts !== null && probe.duration_us !== null &&
            probe.nb_frames * 3000 === durationPts && scene.end_us === Math.round(probe.duration_us / 1000) * 1000 &&
            endPts < durationPts) {
          endPts = durationPts;
        }
        let clamped = false;
        if (durationPts !== null && endPts > durationPts) {
          endPts = durationPts;
          clamped = true;
        }
        if (endPts <= startPts) {
          sourceGaps.push(gap("SEGMENT_DEGENERATE", "场景 " + String(scene.index) + " 换算后区间为空，已丢弃。", "核对切镜输出。", sourceId));
          continue;
        }
        const startUs = ptsToMicroseconds(startPts, timeBase);
        const endUs = ptsToMicroseconds(endPts, timeBase);
        const keyframes: KeyframeFact[] = [];
        let keyframeSkipReason: string | null = null;
        if (keyframedSegments >= context.maxSegmentsWithKeyframes) {
          keyframeSkipReason = "KEYFRAMES_SKIPPED_BUDGET";
          sourceGaps.push(gap(
            "KEYFRAMES_SKIPPED_BUDGET",
            "片段 " + String(startPts) + "-" + String(endPts) + " 超出每源关键帧预算，未采帧。",
            "提高 maxSegments 后重跑；该片段登记为不确定区间。",
            sourceId,
          ));
        } else {
          keyframedSegments += 1;
          const timestampsUs: number[] = [];
          const headUs = Math.min(startUs + 100_000, endUs - 1);
          if (headUs >= startUs) timestampsUs.push(headUs);
          if (endUs - startUs > 3_000_000 && context.maxKeyframesPerSegment >= 2) {
            timestampsUs.push(startUs + Math.floor((endUs - startUs) / 2));
          }
          const limited = timestampsUs.slice(0, context.maxKeyframesPerSegment);
          if (limited.length > 0) {
            const frameOutcome = await runCachedTool(
              context,
              { source_id: sourceId, sha256: entry.sha256 },
              "frame_sampler",
              { start_pts: startPts, end_pts: endPts, time_base: probe.time_base ?? "" },
              {
                strategy: "timestamps",
                timestamps_us: limited,
                format: context.keyframeFormat,
                quality: context.keyframeQuality,
              },
              (key) => ({
                input_path: entry.absolute,
                strategy: "timestamps",
                timestamps: limited.map((value) => value / 1_000_000),
                output_dir: join(context.indexRoot, "artifacts", sourceId, "frame_sampler", key),
                format: context.keyframeFormat,
                quality: context.keyframeQuality,
              }),
              (data, indexRoot) => normalizeFrameSampler(data, indexRoot),
            );
            if (frameOutcome.ok && frameOutcome.result !== null) {
              const frameList = parseFrameList(frameOutcome.result);
              for (const frame of frameList.frames) {
                const absolute = join(context.indexRoot, frame.path);
                const bytes = await context.deps.storage.fileBytes(absolute);
                if (bytes === null) continue;
                const digest = await context.deps.storage.hashFile(absolute);
                const location = await context.deps.locateFrame(entry.absolute, frame.timestamp_us, timeBase);
                const pts = location === null ? microsecondsToPts(frame.timestamp_us, timeBase) : location.pts;
                keyframes.push({
                  path: frame.path,
                  sha256: digest,
                  bytes,
                  requested_us: frame.timestamp_us,
                  pts,
                  pts_us: location === null ? ptsToMicroseconds(pts, timeBase) : location.pts_us,
                  located: location !== null,
                  within_segment: pts >= startPts && pts < endPts,
                });
              }
            } else {
              keyframeSkipReason = "KEYFRAME_EXTRACTION_FAILED";
              sourceGaps.push(gap("KEYFRAME_EXTRACTION_FAILED", frameOutcome.error ?? "未知错误", "修复采帧后重跑。", sourceId));
            }
          }
        }

        const sound = segmentSound(sourceSoundState, energy, startUs, endUs);
        const segmentTranscriptFacts = segmentTranscript(transcript, startUs, endUs);
        const uncertain: UncertainInterval[] = [];
        if (keyframes.length === 0) {
          uncertain.push({ start_pts: startPts, end_pts: endPts, reason: keyframeSkipReason ?? "KEYFRAME_MISSING" });
        } else if (keyframes.some((item) => !item.located)) {
          uncertain.push({ start_pts: startPts, end_pts: endPts, reason: "KEYFRAME_NOT_LOCATED" });
        }
        if (keyframes.some((item) => !item.within_segment)) {
          uncertain.push({ start_pts: startPts, end_pts: endPts, reason: "KEYFRAME_OUTSIDE_SEGMENT" });
        }
        if (sound.state === "UNKNOWN") {
          uncertain.push({ start_pts: startPts, end_pts: endPts, reason: "AUDIO_EVIDENCE_MISSING" });
        }
        if (segmentTranscriptFacts.state === "unavailable" || segmentTranscriptFacts.state === "not_run") {
          uncertain.push({ start_pts: startPts, end_pts: endPts, reason: "TRANSCRIPT_UNAVAILABLE" });
        }

        const basis: string[] = ["PROBE_OK"];
        if (sceneDetectOk) basis.push("SCENE_DETECT_OK");
        if (keyframes.length > 0 && keyframes.every((item) => item.located)) basis.push("KEYFRAMES_LOCATED");
        else if (keyframes.length > 0) basis.push("KEYFRAMES_PARTIALLY_LOCATED");
        if (sound.state !== "UNKNOWN") basis.push("AUDIO_EVIDENCE");
        if (segmentTranscriptFacts.state === "present" || segmentTranscriptFacts.state === "empty") {
          basis.push("TRANSCRIPT_EVIDENCE");
        }

        segments.push({
          segment_id: sourceId + ":" + String(startPts) + "-" + String(endPts),
          source_id: sourceId,
          sha256: entry.sha256,
          time_base: probe.time_base ?? "",
          start_pts: startPts,
          end_pts: endPts,
          start_us: startUs,
          end_us: endUs,
          end_pts_clamped: clamped,
          keyframes,
          sound,
          transcript: segmentTranscriptFacts,
          rights,
          people_action: "UNKNOWN",
          sharpness: "UNKNOWN",
          uncertain_intervals: uncertain,
          confidence: confidenceOf(basis),
        });
      }
    }
  }

  // ---- 源只读复核 -------------------------------------------------------
  const afterDigest = await context.deps.storage.hashFile(entry.absolute);
  const unchanged = afterDigest === entry.sha256;
  if (!unchanged) {
    sourceGaps.push(gap(
      "SOURCE_CHANGED_DURING_INDEX",
      "索引期间源摘要发生变化，派生结果作废。",
      "重新扫描该源；其他源不受影响。",
      sourceId,
    ));
  }
  for (const duplicate of entry.duplicates) {
    const duplicateAbsolute = join(duplicate.root, duplicate.relative_path);
    const duplicateDigest = await context.deps.storage.hashFile(duplicateAbsolute);
    if (duplicateDigest !== entry.sha256) {
      sourceGaps.push(gap(
        "DUPLICATE_CHANGED_DURING_INDEX",
        "重复项 " + duplicate.relative_path + " 在索引期间发生变化。",
        "下次扫描会把它当作新源处理。",
        sourceId,
      ));
    }
  }

  return {
    source_id: sourceId,
    sha256: entry.sha256,
    status: unchanged ? "indexed" : "invalidated",
    root: entry.root,
    relative_path: entry.relative_path,
    bytes: entry.bytes,
    origin,
    duplicates: entry.duplicates,
    verified_unchanged: unchanged,
    probe,
    error: null,
    audio,
    transcript,
    rights,
    segments: unchanged ? segments : [],
    gaps: sourceGaps,
  };
}

function resolveLockProvider(options: BuildSegmentIndexOptions): IndexLockProvider {
  const injected = options.dependencies?.lock;
  if (injected !== undefined) return injected;
  return options.lock === "flock-fallback" ? createFlockFallbackLockProvider() : createHostLeaseLockProvider();
}

/**
 * 建立派生索引。返回 ok:false 时不写任何文件（锁不可用、上游漂移、根重叠等）。
 * 坏片只隔离自身，不中断整批。
 */
export async function buildSegmentIndex(options: BuildSegmentIndexOptions): Promise<BuildSegmentIndexResult> {
  const startedAt = options.dependencies?.now?.() ?? new Date();
  const roots = options.roots.map((root) => resolve(root));
  const indexRoot = resolve(options.indexRoot);
  const vendorDir = resolve(options.vendorDir);
  const refusal = (code: string, detail: string, recovery: string): BuildSegmentIndexResult => ({
    ok: false,
    index: null,
    index_text: null,
    run_log: null,
    gaps: [gap(code, detail, recovery)],
  });

  if (roots.length === 0) return refusal("NO_SOURCE_ROOT", "至少需要一个源目录。", "提供已授权的原料目录。");
  for (const root of roots) {
    if (isPathInside(indexRoot, root) || isPathInside(root, indexRoot)) {
      return refusal("INDEX_ROOT_OVERLAP", "索引根与源目录重叠：" + root, "把索引根放在源目录之外。");
    }
  }

  const storage = options.dependencies?.storage ?? createFileSystemIndexStorage();
  const lockProvider = resolveLockProvider(options);
  let lock: IndexLock;
  try {
    lock = lockProvider(indexRoot);
  } catch (error) {
    const code = error instanceof IndexLockError ? error.code : "INDEX_LOCK_UNAVAILABLE";
    return refusal(
      "INDEX_LOCK_UNAVAILABLE",
      (error instanceof Error ? error.message : String(error)) + "（" + code + "）",
      "使用可验证的私有目录，或显式选用 flock 后备并登记缺口。",
    );
  }

  try {
    const deps: SegmentIndexDependencies = {
      storage,
      listFiles: options.dependencies?.listFiles ?? createFileSystemLister(),
      probe: options.dependencies?.probe ?? createFfprobeMediaProbe(),
      locateFrame: options.dependencies?.locateFrame ?? createSourceFrameLocator(),
      runTool: options.dependencies?.runTool ?? createUpstreamToolRunner({
        vendorDir,
        indexRoot,
        ...(options.pythonExecutable === undefined ? {} : { pythonExecutable: options.pythonExecutable }),
      }),
      observeUpstream: options.dependencies?.observeUpstream ?? (() => readUpstreamPipelines({ vendorDir })),
      transcriptionProbe: options.dependencies?.transcriptionProbe ?? createTranscriptionProbe({
        ...(options.pythonExecutable === undefined ? {} : { pythonExecutable: options.pythonExecutable }),
      }),
      lock: lockProvider,
      now: options.dependencies?.now ?? (() => new Date()),
    };

    let upstream: UpstreamReadResult;
    try {
      upstream = await deps.observeUpstream();
    } catch (error) {
      return refusal(
        "UPSTREAM_READ_FAILED",
        error instanceof Error ? error.message : String(error),
        "修复上游只读读取条件后重跑；不得沿用旧结果。",
      );
    }
    if (upstream.head_sha !== PINNED_UPSTREAM_SHA) {
      return refusal("UPSTREAM_SHA_DRIFT", "上游 SHA 为 " + upstream.head_sha + "，与固定值不一致。", "核对上游版本后重跑。");
    }
    if (upstream.tree_dirty) {
      return refusal("VENDOR_TREE_DIRTY", "上游工作树存在未提交差异：" + upstream.dirty_entries.slice(0, 5).join(" | "), "恢复到固定提交后重跑。");
    }

    const toolFileDigests: Record<string, string> = {};
    for (const tool of ["scene_detect", "frame_sampler", "audio_probe", "audio_energy", "transcriber"]) {
      toolFileDigests[tool] = await storage.hashFile(join(vendorDir, "tools", "analysis", tool + ".py"));
    }

    const context: BuildContext = {
      deps,
      cache: new SegmentIndexCache(storage, indexRoot),
      indexRoot,
      upstreamSha: upstream.head_sha,
      toolFileDigests,
      toolCalls: [],
      gaps: [],
      transcription: {
        enabled: options.transcription?.enabled ?? true,
        modelSize: options.transcription?.modelSize ?? "base",
        language: options.transcription?.language ?? null,
      },
      proxy30: options.sceneDetect?.proxy30 === true,
      sceneDetectMinSceneLengthSeconds: options.sceneDetect?.minSceneLengthSeconds ?? 1,
      keyframeFormat: options.keyframes?.format ?? "jpg",
      keyframeQuality: options.keyframes?.quality ?? 2,
      maxKeyframesPerSegment: options.keyframes?.maxPerSegment ?? 2,
      maxSegmentsWithKeyframes: options.keyframes?.maxSegments ?? 24,
    };

    // ---- 扫描与去重 -----------------------------------------------------
    const skipped: SkippedFile[] = [];
    const mediaFiles: { root: string; relative_path: string; absolute: string; bytes: number; sha256: string }[] = [];
    for (const root of roots) {
      const files = await deps.listFiles(root);
      for (const file of files) {
        const absolute = join(root, file.relative_path);
        if (file.kind !== "file") {
          skipped.push({ root, relative_path: file.relative_path, reason: file.kind === "symlink" ? "SYMLINK" : "SPECIAL_FILE" });
          continue;
        }
        if (!MEDIA_EXTENSIONS.has(extensionOf(file.relative_path))) {
          skipped.push({ root, relative_path: file.relative_path, reason: "NOT_MEDIA_EXTENSION" });
          continue;
        }
        try {
          const sha256 = await storage.hashFile(absolute);
          mediaFiles.push({ root, relative_path: file.relative_path, absolute, bytes: file.bytes, sha256 });
        } catch (error) {
          skipped.push({
            root,
            relative_path: file.relative_path,
            reason: "HASH_FAILED:" + (error instanceof Error ? error.message : String(error)),
          });
        }
      }
    }

    const byDigest = new Map<string, typeof mediaFiles>();
    for (const file of mediaFiles) {
      const bucket = byDigest.get(file.sha256);
      if (bucket === undefined) byDigest.set(file.sha256, [file]);
      else bucket.push(file);
    }
    const canonicalEntries = [...byDigest.values()].map((bucket) => {
      const sorted = [...bucket].sort((left, right) => compareUtf8(left.absolute, right.absolute));
      const canonical = sorted[0]!;
      return {
        sha256: canonical.sha256,
        root: canonical.root,
        relative_path: canonical.relative_path,
        absolute: canonical.absolute,
        bytes: canonical.bytes,
        duplicates: sorted.slice(1).map((item) => ({ root: item.root, relative_path: item.relative_path, bytes: item.bytes })),
      };
    }).sort((left, right) => compareUtf8(left.absolute, right.absolute));

    const sources: SourceRecord[] = [];
    for (const entry of canonicalEntries) {
      sources.push(await buildSource(context, entry));
    }

    const indexGaps: IndexGap[] = [...context.gaps];
    if (lock.kind !== "host-lease") {
      indexGaps.push(gap(
        "HOST_LEASE_UNAVAILABLE",
        "Host 租约锁在该输出根不可用，本次使用显式 flock 后备：" + lock.detail,
        "把索引根放到可验证的私有目录后改回 Host 租约。",
      ));
    }
    for (const source of sources) {
      for (const item of source.gaps) indexGaps.push(item);
    }

    const index: SegmentIndex = {
      schema: SEGMENT_INDEX_SCHEMA,
      runner_version: SEGMENT_INDEX_RUNNER_VERSION,
      upstream: {
        pinned_sha: PINNED_UPSTREAM_SHA,
        observed_sha: upstream.head_sha,
        tool_file_digests: toolFileDigests,
      },
      lock: { kind: lock.kind, detail: lock.detail },
      roots,
      sources,
      skipped,
      gaps: indexGaps,
    };
    const indexText = canonicalJson(index) + "\n";
    await storage.ensureDir(indexRoot);
    await storage.writeTextAtomic(join(indexRoot, "segment-index.json"), indexText);

    const finishedAt = deps.now();
    const runLog: RunLog = {
      format: SEGMENT_INDEX_RUN_LOG_SCHEMA,
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      lock: { kind: lock.kind, detail: lock.detail },
      index_sha256: createHash("sha256").update(indexText).digest("hex"),
      tool_calls: context.toolCalls,
      reused_count: context.toolCalls.filter((item) => item.reused).length,
      executed_count: context.toolCalls.filter((item) => !item.reused).length,
      gaps: indexGaps,
    };
    await storage.writeTextAtomic(join(indexRoot, "run-log.json"), JSON.stringify(runLog, null, 2) + "\n");
    return { ok: true, index, index_text: indexText, run_log: runLog, gaps: indexGaps };
  } finally {
    lock.release();
  }
}
