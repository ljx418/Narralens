/**
 * C04 · 片段索引的只读工具层：ffprobe 探测、帧定位、上游分析工具实调、本地转写可用性探测。
 *
 * 硬约束（与 NL-015 一致，本文件不放松任何一条）：
 *   - 禁止 shell（shell:false），argv 形状固定；工具名与参数只作为数据传递；
 *   - 禁止写 vendor：python 固定带 -B，环境固定 PYTHONDONTWRITEBYTECODE=1；
 *   - 禁止网络、下载、外发与付费调用：所有子进程固定离线环境变量；
 *   - 上游 checkpoint / 事件根指向永不创建的哨兵路径（OPENMONTAGE_PROJECTS_DIR）；
 *   - 工具与参数必须先通过 NL-015 的 validateApprovedToolRequest；未登记工具默认拒绝。
 *
 * NL-016 唯一扩展：transcriber。NL-015 把它登记为 local_not_run_this_package（未批准）。
 * 本文件不改 NL-015 的任何语义，只在其之上加一层“扩展判定”：
 *   - 只有当 NL-015 仍把它归为 local_not_run_this_package（未被改成 blocked_* 或 unclassified），
 *     且本地模块与离线模型都实测可用，且不要求 diarization 时，才批准；
 *   - 任何其他工具、任何其他分类、任何缺失证据一律拒绝。
 */

import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import {
  decideTool,
  validateApprovedToolRequest,
  type ToolRequestVerdict,
} from "../../adapters/openmontage/pipeline-stage-policy.js";

const executeFile = promisify(execFile);

export const SEGMENT_INDEX_RUNNER_VERSION = "1";

/** 流式摘要；与 src/host/assets/media-validator.ts 的做法一致，避免把整片读进内存。 */
export async function hashFileSha256(path: string): Promise<string> {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk as Buffer);
  return digest.digest("hex");
}

export interface TimeBase {
  readonly num: number;
  readonly den: number;
}

export function parseTimeBase(value: string | null): TimeBase | null {
  if (value === null) return null;
  const match = /^(\d+)\/(\d+)$/u.exec(value);
  if (match === null) return null;
  const num = Number(match[1]);
  const den = Number(match[2]);
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0) return null;
  return { num, den };
}

/** 秒 → 整数微秒。索引与缓存键一律用整数，避免浮点进入规范化 JSON。 */
export function secondsToMicroseconds(seconds: number): number {
  if (!Number.isFinite(seconds)) throw new Error("NON_FINITE_SECONDS");
  return Math.round(seconds * 1_000_000);
}

export function microsecondsToPts(microseconds: number, timeBase: TimeBase): number {
  return Math.round((microseconds * timeBase.den) / (timeBase.num * 1_000_000));
}

export function ptsToMicroseconds(pts: number, timeBase: TimeBase): number {
  return Math.round((pts * timeBase.num * 1_000_000) / timeBase.den);
}

export type Orientation = "landscape" | "portrait" | "square" | "UNKNOWN";
export type FrameRateKind = "constant_by_rate" | "variable_by_rate" | "UNKNOWN";

export interface MediaProbeFacts {
  readonly ok: boolean;
  readonly error_code: string | null;
  readonly error_detail: string | null;
  readonly duration_us: number | null;
  readonly time_base: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly display_width: number | null;
  readonly display_height: number | null;
  readonly rotation_degrees: number | null;
  readonly orientation: Orientation;
  readonly avg_frame_rate: string | null;
  readonly r_frame_rate: string | null;
  readonly frame_rate_kind: FrameRateKind;
  readonly video_stream_count: number;
  readonly audio_stream_count: number;
  readonly video_codec: string | null;
  readonly audio_codec: string | null;
  readonly audio_sample_rate: number | null;
  readonly audio_channels: number | null;
  readonly nb_frames: number | null;
}

export type MediaProbe = (path: string) => Promise<MediaProbeFacts>;

/**
 * 工具输出里的指针地址与换行每次运行都不同；派生索引必须可逐字节复现，
 * 因此所有进入索引/缺口的错误文本都先做一次稳定化。
 */
export function sanitizeToolDetail(text: string): string {
  return text
    .replace(/0x[0-9a-f]+/giu, "0x?")
    .replace(/\s+/gu, " ")
    .trim();
}

function failedProbe(code: string, detail: string): MediaProbeFacts {
  return {
    ok: false,
    error_code: code,
    error_detail: sanitizeToolDetail(detail).slice(0, 400),
    duration_us: null,
    time_base: null,
    width: null,
    height: null,
    display_width: null,
    display_height: null,
    rotation_degrees: null,
    orientation: "UNKNOWN",
    avg_frame_rate: null,
    r_frame_rate: null,
    frame_rate_kind: "UNKNOWN",
    video_stream_count: 0,
    audio_stream_count: 0,
    video_codec: null,
    audio_codec: null,
    audio_sample_rate: null,
    audio_channels: null,
    nb_frames: null,
  };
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

function rotationOf(stream: Record<string, unknown>): number | null {
  const tags = asRecord(stream["tags"]);
  const tagged = tags === null ? null : asInteger(tags["rotate"]);
  if (tagged !== null) return ((tagged % 360) + 360) % 360;
  const sideData = stream["side_data_list"];
  if (Array.isArray(sideData)) {
    for (const item of sideData) {
      const record = asRecord(item);
      const rotation = record === null ? null : asInteger(record["rotation"]);
      if (rotation !== null) return ((rotation % 360) + 360) % 360;
    }
  }
  return null;
}

export interface FfprobeMediaProbeOptions {
  readonly ffprobe?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

/** 只读 ffprobe 探测。失败不抛错，返回 ok:false 供调用方隔离坏片。 */
export function createFfprobeMediaProbe(options: FfprobeMediaProbeOptions = {}): MediaProbe {
  const binary = options.ffprobe ?? "ffprobe";
  const timeout = options.timeoutMs ?? 60_000;
  const maxBuffer = options.maxOutputBytes ?? 8 * 1024 * 1024;
  return async (path: string): Promise<MediaProbeFacts> => {
    let stdout: string;
    try {
      const result = await executeFile(
        binary,
        ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
        { timeout, maxBuffer, windowsHide: true, encoding: "utf8" },
      );
      stdout = result.stdout;
    } catch (error) {
      const facts = error as NodeJS.ErrnoException & { stderr?: string; code?: string };
      const detail = typeof facts.stderr === "string" && facts.stderr.trim().length > 0
        ? facts.stderr.trim()
        : error instanceof Error ? error.message : String(error);
      return failedProbe(facts.code === "ENOENT" ? "PROBE_TOOL_UNAVAILABLE" : "SOURCE_UNREADABLE", detail);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      return failedProbe("SOURCE_UNREADABLE", "ffprobe 返回的不是合法 JSON");
    }
    const root = asRecord(parsed);
    if (root === null) return failedProbe("SOURCE_UNREADABLE", "ffprobe 返回结构非法");
    const streams = Array.isArray(root["streams"]) ? root["streams"] : [];
    const videos: Record<string, unknown>[] = [];
    const audios: Record<string, unknown>[] = [];
    for (const item of streams) {
      const record = asRecord(item);
      if (record === null) continue;
      if (record["codec_type"] === "video") videos.push(record);
      else if (record["codec_type"] === "audio") audios.push(record);
    }
    if (videos.length === 0 && audios.length === 0) {
      return failedProbe("SOURCE_UNREADABLE", "文件没有可读音视频流");
    }
    const format = asRecord(root["format"]) ?? {};
    const durationText = asText(format["duration"]);
    const durationUs = durationText === null ? null : (() => {
      const value = Number(durationText);
      return Number.isFinite(value) && value >= 0 ? secondsToMicroseconds(value) : null;
    })();
    const video = videos[0] ?? null;
    const audio = audios[0] ?? null;
    const width = video === null ? null : asInteger(video["width"]);
    const height = video === null ? null : asInteger(video["height"]);
    const rotation = video === null ? null : rotationOf(video);
    const swapped = rotation !== null && (rotation === 90 || rotation === 270);
    const displayWidth = width === null ? null : swapped ? height : width;
    const displayHeight = height === null ? null : swapped ? width : height;
    const orientation: Orientation = displayWidth === null || displayHeight === null
      ? "UNKNOWN"
      : displayWidth > displayHeight ? "landscape"
        : displayHeight > displayWidth ? "portrait" : "square";
    const avgRate = video === null ? null : asText(video["avg_frame_rate"]);
    const rRate = video === null ? null : asText(video["r_frame_rate"]);
    const frameRateKind: FrameRateKind = avgRate === null || rRate === null
      ? "UNKNOWN"
      : avgRate === rRate ? "constant_by_rate" : "variable_by_rate";
    return {
      ok: true,
      error_code: null,
      error_detail: null,
      duration_us: durationUs,
      time_base: video === null ? null : asText(video["time_base"]),
      width,
      height,
      display_width: displayWidth,
      display_height: displayHeight,
      rotation_degrees: rotation,
      orientation,
      avg_frame_rate: avgRate,
      r_frame_rate: rRate,
      frame_rate_kind: frameRateKind,
      video_stream_count: videos.length,
      audio_stream_count: audios.length,
      video_codec: video === null ? null : asText(video["codec_name"]),
      audio_codec: audio === null ? null : asText(audio["codec_name"]),
      audio_sample_rate: audio === null ? null : asInteger(audio["sample_rate"]),
      audio_channels: audio === null ? null : asInteger(audio["channels"]),
      nb_frames: video === null ? null : asInteger(video["nb_frames"]),
    };
  };
}

export interface FrameLocation {
  readonly pts: number;
  readonly pts_us: number;
  readonly pict_type: string | null;
}

export type FrameLocator = (inputPath: string, timestampUs: number, timeBase: TimeBase) => Promise<FrameLocation | null>;

export interface SourceFrameLocatorOptions {
  readonly ffmpeg?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

/**
 * 只读帧定位：返回源中第一条 pts_time ≥ 请求时间的视频帧在源时间基下的真实 PTS。
 *
 * 定位方式与上游 frame_sampler 的取帧方式一致（-ss <t> -i <input> -frames:v 1），
 * 再用 showinfo 读出该帧的真实 pts（-copyts 保留源时间戳）。
 * 不用 ffprobe -read_intervals：实测它在本仓库的 MP4 上不 seek，永远返回首帧，
 * 会把关键帧时码错记成 0。
 */
export function createSourceFrameLocator(options: SourceFrameLocatorOptions = {}): FrameLocator {
  const binary = options.ffmpeg ?? "ffmpeg";
  const timeout = options.timeoutMs ?? 60_000;
  const maxBuffer = options.maxOutputBytes ?? 4 * 1024 * 1024;
  return async (inputPath: string, timestampUs: number, timeBase: TimeBase): Promise<FrameLocation | null> => {
    const seconds = (timestampUs / 1_000_000).toFixed(6);
    let stderr: string;
    try {
      const result = await executeFile(
        binary,
        [
          "-hide_banner", "-nostdin", "-loglevel", "info",
          "-ss", seconds,
          "-copyts",
          "-i", inputPath,
          "-frames:v", "1",
          "-vf", "showinfo",
          "-f", "null", "-",
        ],
        { timeout, maxBuffer, windowsHide: true, encoding: "utf8" },
      );
      stderr = result.stderr;
    } catch (error) {
      const facts = error as { stderr?: unknown };
      if (typeof facts.stderr !== "string" || facts.stderr.length === 0) return null;
      stderr = facts.stderr;
    }
    const match = /pts:\s*(-?\d+)\s+pts_time:\s*(-?[\d.]+)/u.exec(stderr);
    if (match === null) return null;
    const pts = Number(match[1]);
    if (!Number.isSafeInteger(pts)) return null;
    const ptsTime = Number(match[2]);
    return {
      pts,
      pts_us: Number.isFinite(ptsTime) ? Math.round(ptsTime * 1_000_000) : ptsToMicroseconds(pts, timeBase),
      pict_type: null,
    };
  };
}

/** 本包允许实调的上游工具 → (模块, 类)。脚本由该表生成，工具名不进入代码。 */
export const UPSTREAM_ANALYSIS_TOOLS: Readonly<Record<string, readonly [string, string]>> = {
  scene_detect: ["tools.analysis.scene_detect", "SceneDetect"],
  frame_sampler: ["tools.analysis.frame_sampler", "FrameSampler"],
  audio_probe: ["tools.analysis.audio_probe", "AudioProbe"],
  audio_energy: ["tools.analysis.audio_energy", "AudioEnergy"],
  transcriber: ["tools.analysis.transcriber", "Transcriber"],
};

/** 固定实调脚本：读取参数文件 → 实例化上游工具类 → execute → 打印 JSON。不写 vendor、不触网。 */
export const UPSTREAM_ANALYSIS_SCRIPT = [
  "import json, os, sys",
  "",
  "TOOLS = " + JSON.stringify(Object.fromEntries(Object.entries(UPSTREAM_ANALYSIS_TOOLS).map(([key, value]) => [key, [value[0], value[1]]]))),
  "",
  "",
  "def main() -> int:",
  "    if len(sys.argv) != 4:",
  "        print('usage: upstream-analysis <tool> <vendor_root> <params.json>', file=sys.stderr)",
  "        return 2",
  "    tool_name, vendor_root, params_path = sys.argv[1], sys.argv[2], sys.argv[3]",
  "    if tool_name not in TOOLS:",
  "        print('UNAPPROVED_TOOL: ' + tool_name, file=sys.stderr)",
  "        return 2",
  "    sentinel = os.path.join(os.path.dirname(os.path.abspath(params_path)), '.upstream-projects-disabled')",
  "    os.environ['OPENMONTAGE_PROJECTS_DIR'] = sentinel",
  "    sys.path.insert(0, vendor_root)",
  "    module_name, class_name = TOOLS[tool_name]",
  "    module = __import__(module_name, fromlist=[class_name])",
  "    tool = getattr(module, class_name)()",
  "    with open(params_path, encoding='utf-8') as handle:",
  "        params = json.load(handle)",
  "    try:",
  "        status = tool.get_status()",
  "        declared_status = getattr(status, 'value', str(status))",
  "    except Exception as exc:",
  "        declared_status = 'STATUS_UNAVAILABLE:' + type(exc).__name__",
  "    result = tool.execute(params)",
  "    payload = {",
  "        'tool': tool.name,",
  "        'tool_version': tool.version,",
  "        'declared_status': declared_status,",
  "        'success': bool(result.success),",
  "        'data': result.data,",
  "        'artifacts': list(result.artifacts or []),",
  "        'error': result.error,",
  "        'duration_seconds': result.duration_seconds,",
  "    }",
  "    print(json.dumps(payload, ensure_ascii=False, default=str))",
  "    return 0 if result.success else 1",
  "",
  "",
  "if __name__ == '__main__':",
  "    raise SystemExit(main())",
].join("\n");

/** 本地转写可用性探测脚本：只导入模块并离线加载模型，不下载、不写缓存之外的东西。 */
export const TRANSCRIPTION_PROBE_SCRIPT = [
  "import json, sys",
  "",
  "model_size = sys.argv[1]",
  "module_ok = False",
  "model_ok = False",
  "detail = ''",
  "try:",
  "    import faster_whisper  # noqa: F401",
  "    module_ok = True",
  "except Exception as exc:",
  "    detail = 'MODULE_IMPORT_FAILED:' + type(exc).__name__",
  "if module_ok:",
  "    try:",
  "        from faster_whisper import WhisperModel",
  "        WhisperModel(model_size, device='cpu', compute_type='int8')",
  "        model_ok = True",
  "    except Exception as exc:",
  "        detail = 'MODEL_UNAVAILABLE_OFFLINE:' + type(exc).__name__ + ':' + str(exc)[:200]",
  "print(json.dumps({'local_module': module_ok, 'local_model': model_ok, 'detail': detail}))",
].join("\n");

export interface TranscriptionAvailability {
  readonly local_module: boolean;
  readonly local_model: boolean;
  readonly detail: string;
}

export type TranscriptionProbe = (modelSize: string) => Promise<TranscriptionAvailability>;

export type IndexToolDecision =
  | { readonly approved: true; readonly source: "nl015_policy" | "nl016_extension"; readonly reason: string }
  | { readonly approved: false; readonly code: string; readonly reason: string };

/**
 * 工具判定：先问 NL-015 策略；只有 transcriber 在“本地、未运行”分类下且本地离线可用时，
 * 才由 NL-016 扩展批准。任何 blocked_* / unclassified 分类都不允许被扩展覆盖。
 */
export function decideIndexTool(tool: string, transcription?: TranscriptionAvailability | null): IndexToolDecision {
  const base = decideTool(tool);
  if (base.approved) return { approved: true, source: "nl015_policy", reason: base.reason };
  if (tool !== "transcriber") return { approved: false, code: "TOOL_NOT_APPROVED", reason: base.reason };
  if (base.classification !== "local_not_run_this_package") {
    return {
      approved: false,
      code: "TRANSCRIPT_UNAVAILABLE",
      reason: "NL-015 策略把 transcriber 归为 " + base.classification + "，NL-016 扩展不得覆盖：" + base.reason,
    };
  }
  if (transcription === undefined || transcription === null) {
    return { approved: false, code: "TRANSCRIPT_UNAVAILABLE", reason: "缺少本地转写可用性证据，不做静默替代。" };
  }
  if (!transcription.local_module) {
    return { approved: false, code: "TRANSCRIPT_UNAVAILABLE", reason: "本地转写模块不可用：" + transcription.detail };
  }
  if (!transcription.local_model) {
    return { approved: false, code: "TRANSCRIPT_UNAVAILABLE", reason: "离线模型不可用（禁止联网下载）：" + transcription.detail };
  }
  return {
    approved: true,
    source: "nl016_extension",
    reason: "NL-016 扩展：NL-015 仍归类为本地未运行；本地模块与离线模型实测可用，强制离线运行。",
  };
}

export const NL016_EXTENSION_TOOL_CONTRACTS: Readonly<Record<string, {
  readonly tool: string;
  readonly approved_params: readonly string[];
  readonly required_params: readonly string[];
  readonly output_params: readonly string[];
  readonly writes_files: boolean;
}>> = {
  transcriber: {
    tool: "transcriber",
    approved_params: ["input_path", "model_size", "language", "diarize", "output_dir"],
    required_params: ["input_path", "model_size", "output_dir"],
    output_params: ["output_dir"],
    writes_files: true,
  },
};

export const TRANSCRIBER_MODEL_SIZES = ["tiny", "base", "small", "medium", "large-v2", "large-v3"] as const;

function isLocalAbsolutePath(value: string): boolean {
  if (value.length === 0) return false;
  if (value.includes("://")) return false;
  if (value.includes("\0") || value.includes("\n") || value.includes("\r")) return false;
  if (value.startsWith("-")) return false;
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value);
}

function isInside(root: string, candidate: string): boolean {
  const normalizedRoot = root.endsWith(sep) ? root : root + sep;
  return candidate === root || candidate.startsWith(normalizedRoot);
}

export type IndexToolRequestVerdict =
  | { readonly ok: true; readonly tool: string; readonly params: Readonly<Record<string, unknown>>; readonly source: "nl015_policy" | "nl016_extension" }
  | { readonly ok: false; readonly code: string; readonly detail: string };

/**
 * 一次工具调用的准入判定。NL-015 已批准的契约直接复用其校验器；
 * 扩展契约只有在 decideIndexTool 批准时才生效，且同样要求输入为本地绝对路径、产物落在批准根内。
 */
export function validateIndexToolRequest(
  tool: string,
  params: Readonly<Record<string, unknown>>,
  approvedOutputRoot: string,
  transcription?: TranscriptionAvailability | null,
): IndexToolRequestVerdict {
  const decision = decideIndexTool(tool, transcription);
  if (!decision.approved) return { ok: false, code: decision.code, detail: decision.reason };
  const baseVerdict: ToolRequestVerdict = validateApprovedToolRequest(tool, params, approvedOutputRoot);
  if (baseVerdict.ok) return { ok: true, tool, params: baseVerdict.params, source: "nl015_policy" };
  if (baseVerdict.code !== "TOOL_NOT_APPROVED") {
    return { ok: false, code: baseVerdict.code, detail: baseVerdict.detail };
  }
  const contract = NL016_EXTENSION_TOOL_CONTRACTS[tool];
  if (contract === undefined) return { ok: false, code: "TOOL_NOT_APPROVED", detail: baseVerdict.detail };
  for (const key of Object.keys(params)) {
    if (!contract.approved_params.includes(key)) {
      return { ok: false, code: "PARAM_NOT_APPROVED", detail: "参数未获批准：" + tool + "." + key };
    }
  }
  for (const key of contract.required_params) {
    if (params[key] === undefined || params[key] === null) {
      return { ok: false, code: "MISSING_REQUIRED_PARAM", detail: "缺少必需参数：" + tool + "." + key };
    }
  }
  const inputPath = params["input_path"];
  if (typeof inputPath !== "string" || !isLocalAbsolutePath(inputPath)) {
    return { ok: false, code: "INPUT_NOT_LOCAL_FILE", detail: "input_path 必须是本地绝对文件路径" };
  }
  const modelSize = params["model_size"];
  if (typeof modelSize !== "string" || !(TRANSCRIBER_MODEL_SIZES as readonly string[]).includes(modelSize)) {
    return { ok: false, code: "PARAM_NOT_APPROVED", detail: "model_size 必须是上游登记的枚举值" };
  }
  if (params["diarize"] !== undefined && params["diarize"] !== false) {
    return { ok: false, code: "PARAM_NOT_APPROVED", detail: "diarization 需要额外模型与令牌，本包不批准" };
  }
  if (contract.writes_files) {
    for (const key of contract.output_params) {
      const value = params[key];
      if (typeof value !== "string" || value.length === 0) {
        return { ok: false, code: "OUTPUT_REQUIRED", detail: "必须显式提供产物路径：" + tool + "." + key };
      }
      if (!isLocalAbsolutePath(value) || !isInside(approvedOutputRoot, value)) {
        return { ok: false, code: "OUTPUT_OUTSIDE_APPROVED_ROOT", detail: "产物必须落在批准目录内：" + tool + "." + key };
      }
    }
  }
  return { ok: true, tool, params, source: "nl016_extension" };
}

export interface UpstreamToolInvocation {
  readonly tool: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly timeoutMs?: number;
  /** 本次调用的本地转写可用性证据；缺省即视为无证据，扩展工具一律拒绝。 */
  readonly transcription?: TranscriptionAvailability | null;
}

export interface UpstreamToolOutcome {
  readonly tool: string;
  readonly ok: boolean;
  readonly tool_version: string | null;
  readonly data: unknown;
  readonly artifacts: readonly string[];
  readonly error: string | null;
  readonly exit_code: number;
  readonly approved_by: "nl015_policy" | "nl016_extension" | null;
}

export type UpstreamToolRunner = (invocation: UpstreamToolInvocation) => Promise<UpstreamToolOutcome>;

export interface UpstreamToolRunnerOptions {
  readonly vendorDir: string;
  /** 批准输出根：参数文件与上游产物只能落在这里。 */
  readonly indexRoot: string;
  readonly pythonExecutable?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly transcription?: TranscriptionAvailability | null;
}

function offlineEnvironment(extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    LANG: "C.UTF-8",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
    // 全程离线：任何工具都不得联网、下载或外发。
    HF_HUB_OFFLINE: "1",
    TRANSFORMERS_OFFLINE: "1",
    HF_HUB_DISABLE_TELEMETRY: "1",
    ...extra,
  };
}

function spawnFixed(
  executable: string,
  args: readonly string[],
  timeoutMs: number,
  maxOutputBytes: number,
  env: Readonly<Record<string, string>>,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(executable, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    const finish = (value: { exitCode: number; stdout: string; stderr: string }): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish({ exitCode: -2, stdout: Buffer.concat(stdout).toString("utf8"), stderr: "UPSTREAM_TIMEOUT" });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxOutputBytes) {
        child.kill("SIGTERM");
        finish({ exitCode: -3, stdout: "", stderr: "UPSTREAM_OUTPUT_TOO_LARGE" });
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrBytes < 65_536) {
        stderrBytes += chunk.length;
        stderr.push(chunk);
      }
    });
    child.on("error", (error: Error) => finish({ exitCode: -1, stdout: "", stderr: "UPSTREAM_COMMAND_UNAVAILABLE:" + error.message }));
    child.on("close", (code: number | null) => {
      finish({
        exitCode: code ?? -1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

/** 唯一允许 spawn 上游工具的入口：先准入判定，再写参数文件，再固定 argv 实调。 */
export function createUpstreamToolRunner(options: UpstreamToolRunnerOptions): UpstreamToolRunner {
  const vendorDir = resolve(options.vendorDir);
  const indexRoot = resolve(options.indexRoot);
  const python = options.pythonExecutable ?? "python3";
  const defaultTimeout = options.timeoutMs ?? 180_000;
  const maxOutputBytes = options.maxOutputBytes ?? 16 * 1024 * 1024;
  let sequence = 0;
  return async (invocation: UpstreamToolInvocation): Promise<UpstreamToolOutcome> => {
    const verdict = validateIndexToolRequest(
      invocation.tool,
      invocation.params,
      indexRoot,
      invocation.transcription ?? options.transcription ?? null,
    );
    if (!verdict.ok) {
      return {
        tool: invocation.tool,
        ok: false,
        tool_version: null,
        data: null,
        artifacts: [],
        error: verdict.code + ": " + verdict.detail,
        exit_code: -1,
        approved_by: null,
      };
    }
    sequence += 1;
    const paramsDir = join(indexRoot, "params");
    await mkdir(paramsDir, { recursive: true });
    const paramsPath = join(paramsDir, invocation.tool + "-" + String(sequence).padStart(4, "0") + ".json");
    await writeFile(paramsPath, JSON.stringify(invocation.params), { encoding: "utf8" });
    const result = await spawnFixed(
      python,
      ["-B", "-c", UPSTREAM_ANALYSIS_SCRIPT, invocation.tool, vendorDir, paramsPath],
      invocation.timeoutMs ?? defaultTimeout,
      maxOutputBytes,
      offlineEnvironment(),
    );
    if (result.exitCode !== 0) {
      return {
        tool: invocation.tool,
        ok: false,
        tool_version: null,
        data: null,
        artifacts: [],
        error: "UPSTREAM_TOOL_FAILED(exit=" + result.exitCode + "): " + sanitizeToolDetail(result.stderr).slice(0, 400),
        exit_code: result.exitCode,
        approved_by: verdict.source,
      };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(result.stdout.trim());
    } catch {
      return {
        tool: invocation.tool,
        ok: false,
        tool_version: null,
        data: null,
        artifacts: [],
        error: "UPSTREAM_PAYLOAD_INVALID: 上游输出不是合法 JSON",
        exit_code: result.exitCode,
        approved_by: verdict.source,
      };
    }
    const record = asRecord(payload);
    if (record === null || record["success"] !== true) {
      return {
        tool: invocation.tool,
        ok: false,
        tool_version: asText(record?.["tool_version"]),
        data: null,
        artifacts: [],
        error: "UPSTREAM_TOOL_REPORTED_FAILURE: " + sanitizeToolDetail(asText(record?.["error"]) ?? "未知错误"),
        exit_code: result.exitCode,
        approved_by: verdict.source,
      };
    }
    const artifacts = Array.isArray(record["artifacts"])
      ? record["artifacts"].filter((item): item is string => typeof item === "string")
      : [];
    return {
      tool: invocation.tool,
      ok: true,
      tool_version: asText(record["tool_version"]),
      data: record["data"] ?? null,
      artifacts,
      error: null,
      exit_code: result.exitCode,
      approved_by: verdict.source,
    };
  };
}

export function createTranscriptionProbe(options: {
  readonly pythonExecutable?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
} = {}): TranscriptionProbe {
  const python = options.pythonExecutable ?? "python3";
  const timeout = options.timeoutMs ?? 180_000;
  const maxOutputBytes = options.maxOutputBytes ?? 1024 * 1024;
  return async (modelSize: string): Promise<TranscriptionAvailability> => {
    const result = await spawnFixed(
      python,
      ["-B", "-c", TRANSCRIPTION_PROBE_SCRIPT, modelSize],
      timeout,
      maxOutputBytes,
      offlineEnvironment(),
    );
    if (result.exitCode !== 0) {
      return { local_module: false, local_model: false, detail: "PROBE_FAILED(exit=" + result.exitCode + "): " + sanitizeToolDetail(result.stderr).slice(0, 200) };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.stdout.trim());
    } catch {
      return { local_module: false, local_model: false, detail: "PROBE_PAYLOAD_INVALID" };
    }
    const record = asRecord(parsed);
    if (record === null) return { local_module: false, local_model: false, detail: "PROBE_PAYLOAD_INVALID" };
    return {
      local_module: record["local_module"] === true,
      local_model: record["local_model"] === true,
      detail: asText(record["detail"]) ?? "",
    };
  };
}

/** 把上游返回的绝对产物路径转成相对索引根的路径；越界即拒绝。 */
export function relativizeArtifact(indexRoot: string, artifact: string): string {
  const root = resolve(indexRoot);
  const absolute = resolve(artifact);
  if (!isInside(root, absolute)) throw new Error("ARTIFACT_OUTSIDE_INDEX_ROOT:" + artifact);
  const value = relative(root, absolute);
  return value.split(sep).join("/");
}

export function ensureParentDir(path: string): string {
  return dirname(path);
}
