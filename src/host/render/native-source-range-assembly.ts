/**
 * NL-018 子包 B · 源区间计划 → 原生源码树（纯映射，无 IO）。
 *
 * 输入是 NL-018 子包 A 的 SourceRangePlan（只读复用，不改其语义）；输出是 OpenFilm
 * 原生工程的文件集合：film.html、.film/settings.json、.film/subtitles.json、源转写
 * WebVTT 与 source-range-plan.json。写盘、复制素材与渲染由调用方承担。
 *
 * 硬约束：
 * 1. 片段行只来自计划：画面行按 picture（#t=from,to、at、volume），独立声音行按
 *    sound_layers[].row，旁白整段不带 #t。
 * 2. 素材路径一律由调用方按 sha256 / preslice_id / asset_id 重绑；计划里的
 *    suggested_tree_path 只是建议，不构成约束。
 * 3. 字幕只有一层来源：转写 VTT 放在“被片段引用的素材”旁，由原生按取段区间自行重映射；
 *    计划之外的带转写素材一律拒绝，避免第二层字幕。native-trim 的镜用源旁转写（原片时间轴）；
 *    预切片的镜引用派生件，旁侧是按预切片区间重映射到派生时间轴的转写，并逐条核对计划锚点。
 * 4. 输出是确定性的：同一计划与同一绑定得到逐字节相同的文件集合。
 */

import { outputFramesFromMicroseconds } from "./native-source-range-plan.js";
import type {
  PlannedClipRow,
  PlannedShot,
  PlannedSoundLayer,
  PlannedSubtitleCue,
  ReversiblePreslice,
  SourceRangePlan,
} from "./native-source-range-plan.js";
import {
  parseSourceRangeWebVtt,
  remapWebVttCuesForPreslice,
  renderSourceRangeWebVtt,
  type SourceRangeVttCue,
} from "./native-source-range-vtt.js";

export const SOURCE_RANGE_ASSEMBLY_SCHEMA = "narralens.native-source-range-assembly@1";
export const SOURCE_RANGE_ASSEMBLY_PLAN_FILE = "source-range-plan.json";
export const SOURCE_RANGE_ASSEMBLY_SETTINGS_FILE = ".film/settings.json";
export const SOURCE_RANGE_ASSEMBLY_SUBTITLE_STYLE_FILE = ".film/subtitles.json";

export type SourceRangeAssemblyRejectionCode =
  | "ASSET_BINDING_MISSING"
  | "ASSET_BINDING_DUPLICATE"
  | "ASSET_BINDING_AMBIGUOUS"
  | "UNSAFE_TREE_PATH"
  | "UNSAFE_CLIP_ID"
  | "DUPLICATE_CLIP_ID"
  | "INVALID_CLIP_ROW"
  | "INVALID_SUBTITLE_STYLE"
  | "SUBTITLE_TRANSCRIPT_UNBOUND"
  | "UNPLANNED_TRANSCRIPT_LAYER"
  | "TRANSCRIPT_TEXT_INVALID"
  | "PRESLICE_TRANSCRIPT_UNBOUND"
  | "PRESLICE_TRANSCRIPT_INVALID"
  | "PRESLICE_SUBTITLE_MISMATCH";

export interface SourceRangeAssemblyRejection {
  readonly code: SourceRangeAssemblyRejectionCode;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
}

/** 一项素材在原生树里的位置。键是计划里可核对的身份，不是请求字段。 */
export type SourceRangeAssetBinding =
  | { readonly kind: "source"; readonly sha256: string; readonly tree_path: string; readonly transcript?: { readonly text: string } }
  | {
      readonly kind: "preslice";
      readonly preslice_id: string;
      readonly tree_path: string;
      /** 该预切片来源的 WebVTT（源时间轴）；装配按预切片区间重映射后写到派生件旁。 */
      readonly transcript?: { readonly text: string };
    }
  | { readonly kind: "asset"; readonly asset_id: string; readonly tree_path: string };

export interface SourceRangeAssemblyRequest {
  readonly plan: SourceRangePlan;
  readonly bindings: readonly SourceRangeAssetBinding[];
  /** 固定版本的原生字幕样式对象（FILM_SUBTITLE_DEFAULT 的结构化副本）。 */
  readonly subtitle_style: unknown;
}

export interface SourceRangeAssemblyFile {
  readonly relative_path: string;
  readonly text: string;
}

export interface SourceRangeAssemblyResult {
  readonly ok: boolean;
  readonly schema: typeof SOURCE_RANGE_ASSEMBLY_SCHEMA;
  readonly film_text: string | null;
  readonly files: readonly SourceRangeAssemblyFile[];
  readonly clip_ids: readonly string[];
  readonly frame_count: number;
  readonly fps: { readonly num: number; readonly den: number };
  readonly plan_digest: string;
  readonly rejections: readonly SourceRangeAssemblyRejection[];
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SAFE_SHA = /^[a-f0-9]{64}$/;

function reject(
  code: SourceRangeAssemblyRejectionCode,
  detail: string,
  recovery: string,
): SourceRangeAssemblyRejection {
  return { code, detail, recoverable: true, recovery };
}

/**
 * 相对路径必须是树内的普通文件路径：不绝对、不上跳、不含控制字符与反斜杠。
 * 同时拒绝 Windows 盘符与 UNC、URL 方案（file:// 等）、百分号编码出的分隔符或上跳，
 * 以及 Windows 会折叠的尾随点与尾随空格——这些在 Windows 上会指向与字面不同的文件。
 */
export function isSafeTreePath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > 512) return false;
  if (path.startsWith("/") || path.includes("\\") || /[\u0000-\u001f\u007f]/.test(path)) return false;
  if (path.includes("?") || path.includes("#")) return false;
  // 冒号：盘符（C:…）、URL 方案（file://…）与 ADS 一律不接受；其余是 Windows 非法文件名字符。
  if (path.includes(":") || /[<>*|"]/.test(path)) return false;
  const encoded = path.match(/%[0-9a-fA-F]{2}/g);
  if (encoded !== null) {
    const decoded = encoded.map((token) => String.fromCharCode(parseInt(token.slice(1), 16))).join("");
    if (/[\\/:?#<>*|"]/.test(decoded) || decoded.includes(".")) return false;
  }
  const parts = path.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) return false;
  if (parts.some((part) => part.endsWith(".") || part.endsWith(" "))) return false;
  return true;
}

/** Windows 下文件名大小写不敏感：路径冲突一律按折叠后的键比较。 */
function treePathKey(path: string): string {
  return path.toLowerCase();
}

/** 装配自己写出的文件：素材与旁侧转写都不能占用这些路径。 */
const RESERVED_ASSEMBLY_OUTPUTS: readonly string[] = [
  "film.html",
  SOURCE_RANGE_ASSEMBLY_SETTINGS_FILE,
  SOURCE_RANGE_ASSEMBLY_SUBTITLE_STYLE_FILE,
  SOURCE_RANGE_ASSEMBLY_PLAN_FILE,
];

/** 秒的确定性文本：至多六位小数，去掉多余的零。 */
export function formatNativeSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error("INVALID_NATIVE_SECONDS");
  const rounded = Math.round(seconds * 1_000_000) / 1_000_000;
  return String(rounded);
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function transcriptPathFor(treePath: string): string {
  return treePath.replace(/\.[A-Za-z0-9]+$/, "") + ".vtt";
}

interface ResolvedBindings {
  readonly source: Map<string, SourceRangeAssetBinding & { kind: "source" }>;
  readonly preslice: Map<string, SourceRangeAssetBinding & { kind: "preslice" }>;
  readonly asset: Map<string, SourceRangeAssetBinding & { kind: "asset" }>;
}

function resolveBindings(bindings: readonly SourceRangeAssetBinding[]): {
  resolved: ResolvedBindings | null;
  rejections: readonly SourceRangeAssemblyRejection[];
} {
  const source = new Map<string, SourceRangeAssetBinding & { kind: "source" }>();
  const preslice = new Map<string, SourceRangeAssetBinding & { kind: "preslice" }>();
  const asset = new Map<string, SourceRangeAssetBinding & { kind: "asset" }>();
  const rejections: SourceRangeAssemblyRejection[] = [];
  for (const binding of bindings) {
    if (!isSafeTreePath(binding.tree_path)) {
      rejections.push(reject("UNSAFE_TREE_PATH", "绑定路径不安全：" + binding.tree_path, "改用树内相对路径，不含 ..、绝对路径或控制字符"));
      continue;
    }
    if (binding.kind === "source") {
      if (!SAFE_SHA.test(binding.sha256)) {
        rejections.push(reject("ASSET_BINDING_MISSING", "源绑定缺少合法 sha256：" + binding.sha256, "按计划里的 source_sha256 绑定"));
        continue;
      }
      if (source.has(binding.sha256)) {
        rejections.push(reject("ASSET_BINDING_DUPLICATE", "同一 sha256 绑定了两次：" + binding.sha256, "每个源只绑定一次"));
        continue;
      }
      source.set(binding.sha256, binding);
    } else if (binding.kind === "preslice") {
      if (binding.preslice_id.length === 0) {
        rejections.push(reject("ASSET_BINDING_MISSING", "预切片绑定缺少 preslice_id", "按计划登记的 preslice_id 绑定"));
        continue;
      }
      if (preslice.has(binding.preslice_id)) {
        rejections.push(reject("ASSET_BINDING_DUPLICATE", "同一 preslice_id 绑定了两次：" + binding.preslice_id, "每个预切片只绑定一次"));
        continue;
      }
      preslice.set(binding.preslice_id, binding);
    } else {
      if (binding.asset_id.length === 0) {
        rejections.push(reject("ASSET_BINDING_MISSING", "素材绑定缺少 asset_id", "按计划里的 asset_id 绑定"));
        continue;
      }
      if (asset.has(binding.asset_id)) {
        rejections.push(reject("ASSET_BINDING_DUPLICATE", "同一 asset_id 绑定了两次：" + binding.asset_id, "每个素材只绑定一次"));
        continue;
      }
      asset.set(binding.asset_id, binding);
    }
  }
  // 路径占用：素材自身路径与它旁侧的转写路径（去掉扩展名 + .vtt）都要独占，
  // 且不能落在装配输出上；比较按 Windows 规则（大小写不敏感）并覆盖目录/文件前缀冲突。
  const reserved = new Set(RESERVED_ASSEMBLY_OUTPUTS.map(treePathKey));
  const claimed = new Map<string, string>();
  for (const binding of [...source.values(), ...preslice.values(), ...asset.values()]) {
    const entries: readonly (readonly [string, string])[] = [
      [binding.tree_path, "素材路径"],
      [transcriptPathFor(binding.tree_path), "旁侧转写路径"],
    ];
    for (const [path, label] of entries) {
      const key = treePathKey(path);
      const owner = claimed.get(key);
      if (reserved.has(key)) {
        rejections.push(reject("ASSET_BINDING_AMBIGUOUS", "绑定 " + binding.tree_path + " 的" + label + " " + path + " 与装配输出文件同名", "素材不要放在 film.html、.film/ 与 source-range-plan.json 等装配输出路径上"));
        continue;
      }
      if (owner !== undefined) {
        rejections.push(reject("ASSET_BINDING_AMBIGUOUS", "绑定 " + binding.tree_path + " 的" + label + " " + path + " 与 " + owner + " 指向同一文件（Windows 大小写不敏感）", "每个素材与旁侧转写使用各自的树内路径"));
        continue;
      }
      claimed.set(key, binding.tree_path + " 的" + label + " " + path);
    }
  }
  // Check each ancestor once per path instead of comparing every pair of media files.
  const occupied = new Set([...claimed.keys(), ...reserved]);
  for (const other of occupied) {
    for (let slash = other.indexOf("/"); slash >= 0; slash = other.indexOf("/", slash + 1)) {
      const dir = other.slice(0, slash);
      if (occupied.has(dir)) {
        rejections.push(reject("ASSET_BINDING_AMBIGUOUS", "路径 " + dir + " 与其下的 " + other + " 冲突（同一位置既是文件又是目录）", "每个素材使用各自独立的树内路径"));
        break;
      }
    }
  }
  return { resolved: rejections.length === 0 ? { source, preslice, asset } : null, rejections };
}

function pathForShot(shot: PlannedShot, resolved: ResolvedBindings): string | null {
  if (shot.preslice_id !== null) return resolved.preslice.get(shot.preslice_id)?.tree_path ?? null;
  return resolved.source.get(shot.read.source_sha256)?.tree_path ?? null;
}

function clipMarkup(row: PlannedClipRow, path: string): string {
  const tag = row.kind === "video" ? "video" : "audio";
  const fragment = row.time === null ? "" : "#t=" + formatNativeSeconds(row.time[0]) + "," + formatNativeSeconds(row.time[1]);
  const parts = [
    "<" + tag + " id=\"" + escapeAttribute(row.id) + "\"",
    "src=\"" + escapeAttribute(path + fragment) + "\"",
    "at=\"" + formatNativeSeconds(row.at_seconds) + "\"",
  ];
  if (row.volume === 0) parts.push("muted");
  else if (row.volume !== 1) parts.push("volume=\"" + String(row.volume) + "\"");
  return parts.join(" ") + "></" + tag + ">";
}

function validRow(row: PlannedClipRow): string | null {
  if (!SAFE_ID.test(row.id)) return "片段 id 不安全：" + row.id;
  if (!Number.isFinite(row.at_seconds) || row.at_seconds < 0) return "片段 " + row.id + " 的 at_seconds 非法";
  if (!Number.isFinite(row.volume) || row.volume < 0) return "片段 " + row.id + " 的 volume 非法";
  if (row.time !== null) {
    if (row.time.length !== 2 || !Number.isFinite(row.time[0]) || !Number.isFinite(row.time[1])) return "片段 " + row.id + " 的 time 非法";
    if (row.time[0] < 0 || row.time[1] <= row.time[0]) return "片段 " + row.id + " 的 time 区间非法";
  }
  return null;
}

function invalidTranscriptText(text: string): boolean {
  return text.length === 0 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text);
}

/**
 * 派生件旁 VTT 与计划字幕锚点的逐条核对：条数、文本、派生时间落在派生片段内，
 * 并且按原生换算（片段 at + 派生时间）回到输出帧后与计划锚点完全相同。
 * 任何不一致都返回原因，由调用方转成可恢复拒绝——不写一个与计划不符的派生字幕。
 */
function verifyDerivedCues(
  plan: SourceRangePlan,
  shot: PlannedShot | null,
  entry: ReversiblePreslice,
  anchors: readonly PlannedSubtitleCue[],
  derived: readonly SourceRangeVttCue[],
): string | null {
  if (shot === null) return "预切片 " + entry.preslice_id + " 登记的镜在计划里不存在";
  const ordered = [...anchors].sort((left, right) => left.output_start_frame - right.output_start_frame);
  if (ordered.length !== derived.length) {
    return "派生转写有 " + derived.length + " 条，计划锚点有 " + ordered.length + " 条";
  }
  const derivedLengthMs = Math.round((entry.end_us - entry.start_us) / 1000);
  for (let index = 0; index < ordered.length; index += 1) {
    const anchor = ordered[index]!;
    const cue = derived[index]!;
    if (cue.text !== anchor.text) return "第 " + (index + 1) + " 条派生字幕的文本与计划锚点 " + anchor.cue_id + " 不一致";
    if (cue.end_ms <= cue.start_ms) return "第 " + (index + 1) + " 条派生字幕在毫秒取整后时长为零";
    if (cue.start_ms < 0 || cue.end_ms > derivedLengthMs) return "第 " + (index + 1) + " 条派生字幕超出派生片段范围";
    const startFrame = shot.output.start_frame + outputFramesFromMicroseconds(cue.start_ms * 1000, plan.output);
    const endFrame = shot.output.start_frame + outputFramesFromMicroseconds(cue.end_ms * 1000, plan.output);
    if (startFrame !== anchor.output_start_frame || endFrame !== anchor.output_end_frame) {
      return "派生字幕 " + anchor.cue_id + " 换算到输出帧为 [" + startFrame + "," + endFrame + "]，计划锚点为 ["
        + anchor.output_start_frame + "," + anchor.output_end_frame + "]";
    }
  }
  return null;
}

/**
 * 把计划映射成原生源码树。计划本身已由 A 的计划层拒绝过越界、重音、双字幕等问题；
 * 这里只做绑定与表达层的检查，任何拒绝都不产出文件。
 */
export function assembleNativeSourceRange(request: SourceRangeAssemblyRequest): SourceRangeAssemblyResult {
  const { plan } = request;
  const base: SourceRangeAssemblyResult = {
    ok: false,
    schema: SOURCE_RANGE_ASSEMBLY_SCHEMA,
    film_text: null as string | null,
    files: [] as readonly SourceRangeAssemblyFile[],
    clip_ids: [] as readonly string[],
    frame_count: plan.output.total_frames,
    fps: { num: plan.output.fps_num, den: plan.output.fps_den },
    plan_digest: plan.digest,
    rejections: [] as readonly SourceRangeAssemblyRejection[],
  };
  const rejections: SourceRangeAssemblyRejection[] = [];
  const { resolved, rejections: bindingRejections } = resolveBindings(request.bindings);
  rejections.push(...bindingRejections);
  if (resolved === null) return { ...base, rejections };

  const style = request.subtitle_style;
  if (style === null || typeof style !== "object" || Array.isArray(style) || typeof (style as { on?: unknown }).on !== "boolean") {
    rejections.push(reject("INVALID_SUBTITLE_STYLE", "字幕样式不是固定版本的原生样式对象", "传入固定版本 FILM_SUBTITLE_DEFAULT 的结构化副本"));
  }

  const picture: string[] = [];
  const sounds: string[] = [];
  const clipIds: string[] = [];
  const seenIds = new Set<string>();
  const noteId = (id: string): void => {
    if (!SAFE_ID.test(id)) {
      rejections.push(reject("UNSAFE_CLIP_ID", "片段 id 不安全：" + id, "片段 id 只用字母数字、连字符与下划线"));
      return;
    }
    if (seenIds.has(id)) rejections.push(reject("DUPLICATE_CLIP_ID", "片段 id 重复：" + id, "每个片段使用唯一 id"));
    seenIds.add(id);
    clipIds.push(id);
  };

  for (const shot of plan.shots) {
    const path = pathForShot(shot, resolved);
    if (path === null) {
      rejections.push(reject("ASSET_BINDING_MISSING", "镜 " + shot.shot_id + " 的素材未绑定", "按 source_sha256 或 preslice_id 绑定树内路径"));
      continue;
    }
    const problem = validRow(shot.picture);
    if (problem !== null) {
      rejections.push(reject("INVALID_CLIP_ROW", problem, "修正计划片段行后重新装配"));
      continue;
    }
    picture.push(clipMarkup(shot.picture, path));
    noteId(shot.picture.id);
  }

  for (const layer of plan.sound_layers) {
    if (layer.row === null) continue;
    const row = layer.row;
    const path = row.preslice_id !== null
      ? resolved.preslice.get(row.preslice_id)?.tree_path ?? null
      : layer.asset_id !== null
        ? resolved.asset.get(layer.asset_id)?.tree_path ?? null
        : row.source_sha256.length > 0
          ? resolved.source.get(row.source_sha256)?.tree_path ?? null
          : null;
    if (path === null) {
      rejections.push(reject("ASSET_BINDING_MISSING", "声音图层 " + layer.layer_id + " 的素材未绑定", "按 source_sha256、preslice_id 或 asset_id 绑定树内路径"));
      continue;
    }
    const problem = validRow(row);
    if (problem !== null) {
      rejections.push(reject("INVALID_CLIP_ROW", problem, "修正计划片段行后重新装配"));
      continue;
    }
    sounds.push(clipMarkup(row, path));
    noteId(row.id);
  }

  // 字幕：按镜路由到“被片段引用的素材旁”，只有一层来源。
  // native-trim 的镜用源旁转写（原片时间轴，原生按 #t=from,to 重映射）；
  // 预切片的镜引用派生件且从零取片，旁侧必须是按预切片区间重映射到派生时间轴的转写。
  const transcriptFiles: SourceRangeAssemblyFile[] = [];
  const shotsById = new Map<string, PlannedShot>();
  for (const shot of plan.shots) shotsById.set(shot.shot_id, shot);
  const presliceById = new Map<string, ReversiblePreslice>();
  for (const entry of plan.preslices) presliceById.set(entry.preslice_id, entry);

  const cueSources = new Set<string>();
  const presliceCueAnchors = new Map<string, PlannedSubtitleCue[]>();
  for (const cue of plan.subtitle_cues) {
    const shot = shotsById.get(cue.shot_id);
    if (shot === undefined || shot.read.source_id !== cue.source_id) {
      rejections.push(reject("SUBTITLE_TRANSCRIPT_UNBOUND", "计划字幕 " + cue.cue_id + " 的来源 " + cue.source_id + " 在计划里没有对应素材", "字幕来源必须是本计划取段的源"));
      continue;
    }
    if (shot.preslice_id === null) {
      cueSources.add(shot.read.source_sha256);
      continue;
    }
    const anchors = presliceCueAnchors.get(shot.preslice_id);
    if (anchors === undefined) presliceCueAnchors.set(shot.preslice_id, [cue]);
    else anchors.push(cue);
  }

  for (const [sha256, binding] of resolved.source) {
    if (binding.transcript === undefined) continue;
    if (!cueSources.has(sha256)) {
      rejections.push(reject("UNPLANNED_TRANSCRIPT_LAYER", "素材 " + binding.tree_path + " 带转写但计划没有它的字幕", "计划没有该源字幕时不要放转写，避免出现计划外字幕"));
      continue;
    }
    if (invalidTranscriptText(binding.transcript.text)) {
      rejections.push(reject("TRANSCRIPT_TEXT_INVALID", "素材 " + binding.tree_path + " 的转写为空或含控制字符", "提供合法的 WebVTT 文本"));
      continue;
    }
    transcriptFiles.push({ relative_path: transcriptPathFor(binding.tree_path), text: binding.transcript.text });
  }
  for (const sha256 of cueSources) {
    const binding = resolved.source.get(sha256);
    if (binding === undefined || binding.transcript === undefined) {
      rejections.push(reject("SUBTITLE_TRANSCRIPT_UNBOUND", "计划字幕来源 " + sha256 + " 没有绑定转写", "为该源绑定 WebVTT 转写，或关闭字幕"));
    }
  }

  for (const [presliceId, binding] of resolved.preslice) {
    if (binding.transcript === undefined) continue;
    const anchors = presliceCueAnchors.get(presliceId);
    if (anchors === undefined) {
      rejections.push(reject("UNPLANNED_TRANSCRIPT_LAYER", "预切片 " + binding.tree_path + " 带转写但计划没有它的字幕", "计划没有该预切片字幕时不要放转写，避免出现计划外字幕"));
      continue;
    }
    if (invalidTranscriptText(binding.transcript.text)) {
      rejections.push(reject("TRANSCRIPT_TEXT_INVALID", "预切片 " + binding.tree_path + " 的转写为空或含控制字符", "提供合法的 WebVTT 文本"));
      continue;
    }
    const entry = presliceById.get(presliceId);
    if (entry === undefined) {
      rejections.push(reject("PRESLICE_TRANSCRIPT_UNBOUND", "预切片 " + presliceId + " 在计划里没有登记", "按计划登记的 preslice_id 绑定"));
      continue;
    }
    const parsed = parseSourceRangeWebVtt(binding.transcript.text);
    if (!parsed.ok) {
      rejections.push(reject("PRESLICE_TRANSCRIPT_INVALID", "预切片 " + binding.tree_path + " 的转写无法解析：" + parsed.detail, "提供合法的单行 WebVTT 源转写（源时间轴）"));
      continue;
    }
    const derived = remapWebVttCuesForPreslice(parsed.cues, entry.start_us, entry.end_us);
    const problem = verifyDerivedCues(plan, shotsById.get(entry.shot_id) ?? null, entry, anchors, derived);
    if (problem !== null) {
      rejections.push(reject("PRESLICE_SUBTITLE_MISMATCH", "预切片 " + binding.tree_path + " 的派生字幕与计划锚点不一致：" + problem, "让源转写与计划字幕锚点一致（条数、文本与毫秒时间），或关闭字幕"));
      continue;
    }
    transcriptFiles.push({
      relative_path: transcriptPathFor(binding.tree_path),
      // 一条计划锚点一条字幕：带上游声明，避免上游把派生线索重新切分或当成逐词时间轴。
      text: renderSourceRangeWebVtt(derived, { one_cue_per_subtitle: true }),
    });
  }
  for (const presliceId of presliceCueAnchors.keys()) {
    const binding = resolved.preslice.get(presliceId);
    if (binding === undefined || binding.transcript === undefined) {
      rejections.push(reject("PRESLICE_TRANSCRIPT_UNBOUND", "计划字幕所在的预切片 " + presliceId + " 没有绑定转写", "为该预切片绑定源 WebVTT 转写（装配会按预切片区间重映射到派生时间轴），或关闭字幕"));
    }
  }

  if (rejections.length > 0) return { ...base, rejections };

  const sections = [picture, sounds]
    .filter((clips) => clips.length > 0)
    .map((clips) => "<section>\n" + clips.join("\n") + "\n</section>")
    .join("\n");
  const film = "<!doctype html>\n<html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width="
    + plan.output.width + ", height=" + plan.output.height
    + "\"><title>Native source range draft</title></head><body>\n" + sections + "\n</body></html>\n";

  const files: SourceRangeAssemblyFile[] = [
    { relative_path: "film.html", text: film },
    { relative_path: SOURCE_RANGE_ASSEMBLY_SETTINGS_FILE, text: "{\"fps\":" + plan.output.fps_num + "}\n" },
    { relative_path: SOURCE_RANGE_ASSEMBLY_SUBTITLE_STYLE_FILE, text: JSON.stringify(style) + "\n" },
    { relative_path: SOURCE_RANGE_ASSEMBLY_PLAN_FILE, text: plan.fact_json + "\n" },
    ...transcriptFiles,
  ].sort((left, right) => (left.relative_path < right.relative_path ? -1 : left.relative_path > right.relative_path ? 1 : 0));

  return { ...base, ok: true, film_text: film, files, clip_ids: clipIds, rejections: [] };
}

/** 计划的画面行与声音行在原生树里需要的绑定键，供调用方准备素材。 */
export function requiredBindings(plan: SourceRangePlan): {
  readonly source_sha256s: readonly string[];
  readonly preslice_ids: readonly string[];
  readonly asset_ids: readonly string[];
  /** 需要源旁转写（native-trim 字幕）的源。 */
  readonly transcript_source_sha256s: readonly string[];
  /** 需要转写的预切片：绑定里带源时间轴 WebVTT，装配按预切片区间重映射到派生件旁。 */
  readonly transcript_preslice_ids: readonly string[];
} {
  const sources = new Set<string>();
  const preslices = new Set<string>();
  const assets = new Set<string>();
  const transcriptSources = new Set<string>();
  const transcriptPreslices = new Set<string>();
  const shotsById = new Map<string, PlannedShot>();
  for (const shot of plan.shots) {
    shotsById.set(shot.shot_id, shot);
    if (shot.preslice_id !== null) preslices.add(shot.preslice_id);
    else sources.add(shot.read.source_sha256);
  }
  for (const layer of plan.sound_layers as readonly PlannedSoundLayer[]) {
    if (layer.row === null) continue;
    if (layer.row.preslice_id !== null) preslices.add(layer.row.preslice_id);
    else if (layer.asset_id !== null) assets.add(layer.asset_id);
    else if (layer.row.source_sha256.length > 0) sources.add(layer.row.source_sha256);
  }
  for (const cue of plan.subtitle_cues) {
    const shot = shotsById.get(cue.shot_id);
    if (shot === undefined) continue;
    if (shot.preslice_id === null) transcriptSources.add(shot.read.source_sha256);
    else transcriptPreslices.add(shot.preslice_id);
  }
  return {
    source_sha256s: [...sources].sort(),
    preslice_ids: [...preslices].sort(),
    asset_ids: [...assets].sort(),
    transcript_source_sha256s: [...transcriptSources].sort(),
    transcript_preslice_ids: [...transcriptPreslices].sort(),
  };
}
