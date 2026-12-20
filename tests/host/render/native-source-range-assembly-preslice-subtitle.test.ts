/**
 * NL-018 子包 C 用例：预切片与字幕的组合。
 *
 * 修复前的缺陷：预切片的镜只校验 preslice_id，字幕却仍查原片并按原片路径写 VTT，
 * 片段引用派生件而 VTT 落在原片旁——字幕要么不出现，要么整体偏移。
 * 本用例固定修复后的语义：预切片的镜把源转写按预切片区间重映射到派生时间轴，
 * 写到派生件旁，并逐条与计划字幕锚点核对；native-trim 的既有语义不变。
 *
 * 全部为内存事实：不打开媒体、不写工程、不渲染。导出的字幕用固定版本的上游侧车
 * 算法（src/host/m5/native-effective-sidecars.ts，只读复用）复算，逐条对比计划锚点。
 */

import { describe, expect, it } from "vitest";

import {
  NATIVE_TRIM_QUANTUM_MS,
  planNativeSourceRanges,
  type NativeTrimCapability,
  type PlanSourceFact,
  type SourcePtsReading,
  type SourceRangePlan,
  type SourceRangePlanRequest,
} from "../../../src/host/render/native-source-range-plan.js";
import {
  assembleNativeSourceRange,
  requiredBindings,
  type SourceRangeAssetBinding,
} from "../../../src/host/render/native-source-range-assembly.js";
import {
  NATIVE_ONE_CUE_PER_SUBTITLE_NOTE,
  parseSourceRangeWebVtt,
  remapWebVttCuesForPreslice,
  renderSourceRangeWebVtt,
  webVttStamp,
} from "../../../src/host/render/native-source-range-vtt.js";
import {
  NATIVE_SIDECARS_UPSTREAM,
  computeNativeEffectiveSidecars,
} from "../../../src/host/m5/native-effective-sidecars.js";
import { parseTimeBase, ptsToMicroseconds } from "../../../src/host/assets/segment-index-tools.js";
import type { EditProposalCandidate, EditProposalShot } from "../../../src/host/creative/edit-proposal.js";

const TIME_BASE = "1/15360";
const FRAME_PTS = 512;
const SHA = "a".repeat(64);
const PIN = "e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3";
const NL = String.fromCharCode(10);
const STYLE = { on: true, font: { sizePct: 8 } };

/**
 * 源时长 10 s；转写四条：1–2 s 在取段外，6–7 s、8–9 s、9–9.8 s 在取段内。
 * 取段内三条都是无空格、不足 1200 ms 的短线索——正是上游会当成逐词时间轴的形状，
 * 派生转写必须仍然逐条等于计划锚点。
 */
const TRANSCRIPT_SEGMENTS = [
  { start_us: 1_000_000, end_us: 2_000_000, text: "第一句" },
  { start_us: 6_000_000, end_us: 7_000_000, text: "第二句" },
  { start_us: 8_000_000, end_us: 9_000_000, text: "第三句" },
  { start_us: 9_000_000, end_us: 9_800_000, text: "第四句" },
];

const grid = (frames: number, step = FRAME_PTS, start = 0): number[] =>
  Array.from({ length: frames }, (_unused, index) => start + index * step);

function fact(overrides: Partial<PlanSourceFact> = {}): PlanSourceFact {
  return {
    source_id: "src-1",
    sha256: SHA,
    relative_path: "clip.mp4",
    origin_label: "UNLABELED_SOURCE",
    material_class: "REAL_MATERIAL",
    facts_origin: "segment_index",
    time_base: TIME_BASE,
    duration_us: 10_000_000,
    frame_rate_kind: "constant_by_rate",
    audio_stream_count: 0,
    audio_state: "no_audio_stream",
    transcript_state: "no_audio_stream",
    transcript_segments: [],
    subtitle_burn_safety: { state: "none", evidence: "unit declaration" },
    rights_state: "UNKNOWN",
    ...overrides,
  };
}

const audibleTranscript = (): PlanSourceFact => fact({
  audio_stream_count: 1,
  audio_state: "audible",
  transcript_state: "present",
  transcript_segments: TRANSCRIPT_SEGMENTS,
});

function reading(pts: readonly number[]): SourcePtsReading {
  return { source_id: "src-1", sha256: SHA, time_base: TIME_BASE, pts, method: "unit-pts", tool_version: "unit-1", covers: "whole_source" };
}

function sourceRange(startPts: number, endPts: number, overrides: Record<string, unknown> = {}) {
  const base = parseTimeBase(TIME_BASE)!;
  return {
    source_id: "src-1",
    sha256: SHA,
    root: "/unit-only/never-opened",
    relative_path: "clip.mp4",
    segment_id: "src-1:0-153600",
    time_base: TIME_BASE,
    start_pts: startPts,
    end_pts: endPts,
    start_us: ptsToMicroseconds(startPts, base),
    end_us: ptsToMicroseconds(endPts, base),
    frame_pts: FRAME_PTS,
    source_frame_count: (endPts - startPts) / FRAME_PTS,
    origin_label: "UNLABELED_SOURCE",
    index_rights_state: "UNKNOWN" as const,
    authorization: { basis: "EXTERNAL_GRANT" as const, granted_by: "unit", evidence_path: "unit", evidence_sha256: SHA },
    confidence_level: "high" as const,
    keyframe_sha256s: [],
    ...overrides,
  };
}

function shot(order: number, overrides: Partial<EditProposalShot> = {}): EditProposalShot {
  return {
    shot_id: "shot-" + (order + 1),
    order,
    role: "anchor",
    beat_id: null,
    source: sourceRange(order * 61440, order * 61440 + 61440),
    audio_intent: { source_audio: "mute", audio_reference: null, narration: { state: "none", note: null }, basis: ["UNIT"] },
    caption_intent: { anchor: "none", note: "unit" },
    rationale: { basis: ["UNIT"], detail: "unit" },
    alternates: [],
    lock: { locked: false, condition_id: null, reason: null },
    transcript_protection: { state: "NOT_APPLICABLE_NO_TRANSCRIPT", covered_segment_ids: [] },
    ...overrides,
  };
}

function candidate(shots: readonly EditProposalShot[]): EditProposalCandidate {
  return {
    schema: "narralens.edit-proposal.candidate@1",
    candidate_id: "unit",
    variant: "compact",
    title: "unit",
    goal: "unit",
    strategy: { kind: "chronology", rationale: "unit" },
    summary: "unit",
    material_class: "REAL_MATERIAL",
    shots,
    locks: [],
    ordering_basis: "unit",
    total_source_us: 0,
    source_frame_total: 0,
    distinct_source_ids: ["src-1"],
    shots_complete: true,
    transcript_protection: { state: "NOT_APPLICABLE_NO_TRANSCRIPT", verified_sources: [], unverified_sources: [] },
    gaps: [],
  };
}

const capability = (overrides: Partial<NativeTrimCapability> = {}): NativeTrimCapability => ({
  native_pin: PIN,
  non_zero_in_point: true,
  variable_frame_rate: true,
  trim_quantum_ms: NATIVE_TRIM_QUANTUM_MS,
  evidence: "unit declaration",
  ...overrides,
});

function request(overrides: Partial<SourceRangePlanRequest> = {}): SourceRangePlanRequest {
  return {
    candidate: candidate([shot(0)]),
    sources: [fact()],
    pts_readings: [reading(grid(300))],
    output: { fps_num: 30, fps_den: 1, width: 640, height: 360 },
    native: capability(),
    narration: null,
    audio: { duck_level_permille: null, music: null },
    subtitle: { enabled: false, layers: [] },
    narration_over_keep: [],
    pipeline: { id: "openmontage", version: "1", pinned_sha: "9".repeat(64) },
    allow_non_real_material: false,
    options: {},
    ...overrides,
  };
}

function planOf(overrides: Partial<SourceRangePlanRequest> = {}): SourceRangePlan {
  const result = planNativeSourceRanges(request(overrides));
  if (!result.ok || result.plan === null) throw new Error("plan rejected: " + result.rejections.map((entry) => entry.code).join(","));
  return result.plan;
}

/** 非零入点（6 s–10 s）的可闻字幕镜；native 能力决定走 native-trim 还是可逆预切片。 */
const subtitledShot = (): EditProposalShot => shot(0, {
  source: sourceRange(92160, 153600),
  audio_intent: { source_audio: "keep", audio_reference: null, narration: { state: "none", note: null }, basis: ["UNIT"] },
  caption_intent: { anchor: "source_transcript", note: "unit" },
});

const preslicePlan = (): SourceRangePlan => planOf({
  candidate: candidate([subtitledShot()]),
  sources: [audibleTranscript()],
  native: capability({ non_zero_in_point: false }),
  subtitle: { enabled: true, layers: ["source_transcript"] },
});

const nativeTrimPlan = (): SourceRangePlan => planOf({
  candidate: candidate([subtitledShot()]),
  sources: [audibleLongTranscript()],
  subtitle: { enabled: true, layers: ["source_transcript"] },
});

const sourceVtt = (cues: readonly { start_ms: number; end_ms: number; text: string }[]): string =>
  "WEBVTT" + NL + NL + cues.map((cue) => webVttStamp(cue.start_ms) + " --> " + webVttStamp(cue.end_ms) + NL + cue.text).join(NL + NL) + NL;

const SOURCE_VTT = sourceVtt([
  { start_ms: 1000, end_ms: 2000, text: "第一句" },
  { start_ms: 6000, end_ms: 7000, text: "第二句" },
  { start_ms: 8000, end_ms: 9000, text: "第三句" },
  { start_ms: 9000, end_ms: 9800, text: "第四句" },
]);

/** native-trim 核对用：每条线索 ≥1200 ms，上游按既有语义整行读取（不触发逐词时间轴的判定）。 */
const LONG_SEGMENTS = [
  { start_us: 6_000_000, end_us: 7_500_000, text: "第二句" },
  { start_us: 8_000_000, end_us: 9_500_000, text: "第三句" },
];
const LONG_VTT = sourceVtt([
  { start_ms: 1000, end_ms: 2000, text: "第一句" },
  { start_ms: 6000, end_ms: 7500, text: "第二句" },
  { start_ms: 8000, end_ms: 9500, text: "第三句" },
]);
const audibleLongTranscript = (): PlanSourceFact => fact({
  audio_stream_count: 1,
  audio_state: "audible",
  transcript_state: "present",
  transcript_segments: LONG_SEGMENTS,
});

const presliceBinding = (presliceId: string, transcript?: string): SourceRangeAssetBinding =>
  transcript === undefined
    ? { kind: "preslice", preslice_id: presliceId, tree_path: "assets/derived/preslice.mp4" }
    : { kind: "preslice", preslice_id: presliceId, tree_path: "assets/derived/preslice.mp4", transcript: { text: transcript } };

const sourceBinding = (transcript?: string): SourceRangeAssetBinding =>
  transcript === undefined
    ? { kind: "source", sha256: SHA, tree_path: "assets/video/clip.mp4" }
    : { kind: "source", sha256: SHA, tree_path: "assets/video/clip.mp4", transcript: { text: transcript } };

const codes = (result: { rejections: readonly { code: string }[] }): string[] => result.rejections.map((entry) => entry.code);
const fileText = (files: readonly { relative_path: string; text: string }[], path: string): string =>
  files.find((file) => file.relative_path === path)?.text ?? "";

interface NativeCue { readonly startMs: number; readonly durMs: number; readonly text: string }

/**
 * 用固定版本的上游侧车算法复算“实际会被导出的字幕”：把装配产出的文件集合、
 * 目录清单与媒体探测事实喂给 computeNativeEffectiveSidecars（纯数据，不读写磁盘）。
 */
async function nativeCuesOf(
  assembled: { readonly files: readonly { relative_path: string; text: string }[]; readonly film_text: string | null },
  durations: Readonly<Record<string, number>>,
): Promise<{ readonly status: string; readonly cues: readonly NativeCue[]; readonly untranscribed: readonly string[] }> {
  const files: Record<string, string | null> = {};
  for (const file of assembled.files) files[file.relative_path] = file.text;
  const directories = new Map<string, Set<string>>();
  const media: Record<string, { duration: number; audio: boolean }> = {};
  const srcs = [...(assembled.film_text ?? "").matchAll(/src="([^"#]+)/gu)].map((match) => match[1]!);
  for (const src of srcs) {
    const slash = src.lastIndexOf("/");
    const dir = slash < 0 ? "." : src.slice(0, slash);
    const listing = directories.get(dir) ?? new Set<string>();
    directories.set(dir, listing);
    listing.add(src.slice(slash + 1));
    const vtt = src.replace(/\.[A-Za-z0-9]+$/u, "") + ".vtt";
    if (!(vtt in files)) files[vtt] = null;
    if (files[vtt] !== null) listing.add(vtt.slice(vtt.lastIndexOf("/") + 1));
    media[src] = { duration: durations[src] ?? 0, audio: true };
  }
  const result = await computeNativeEffectiveSidecars({
    upstream_sha: NATIVE_SIDECARS_UPSTREAM,
    files,
    directories: Object.fromEntries([...directories].map(([dir, names]) => [dir, [...names]])),
    media,
  });
  if (result.status !== "computed") return { status: result.reason, cues: [], untranscribed: [] };
  const value = result.captions.value as { cues: readonly NativeCue[]; untranscribed: readonly string[] };
  return { status: "computed", cues: value.cues, untranscribed: value.untranscribed };
}

const frameMs = (frame: number, plan: SourceRangePlan): number =>
  Math.round((frame * plan.output.fps_den * 1000) / plan.output.fps_num);

describe("预切片与字幕的组合", () => {
  it("预切片的镜把源转写重映射到派生时间轴并写到派生件旁，非零起点不再偏移", () => {
    const plan = preslicePlan();
    expect(plan.preslices).toHaveLength(1);
    const presliceId = plan.preslices[0]!.preslice_id;
    expect(plan.subtitle_cues).toHaveLength(3);
    expect(plan.subtitle_cues.map((cue) => [cue.text, cue.output_start_frame, cue.output_end_frame]))
      .toEqual([["第二句", 0, 30], ["第三句", 60, 90], ["第四句", 90, 114]]);

    const assembled = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, SOURCE_VTT)],
      subtitle_style: STYLE,
    });
    expect(assembled.ok).toBe(true);
    expect(assembled.film_text).toContain("src=\"assets/derived/preslice.mp4#t=0,4\"");

    const paths = assembled.files.map((file) => file.relative_path);
    expect(paths).toContain("assets/derived/preslice.vtt");
    expect(paths.filter((path) => path.endsWith(".vtt"))).toEqual(["assets/derived/preslice.vtt"]);

    const derived = fileText(assembled.files, "assets/derived/preslice.vtt");
    expect(derived).toBe(
      "WEBVTT" + NL + NL
      + NATIVE_ONE_CUE_PER_SUBTITLE_NOTE + NL + NL
      + "00:00:00.000 --> 00:00:01.000" + NL + "第二句" + NL + NL
      + "00:00:02.000 --> 00:00:03.000" + NL + "第三句" + NL + NL
      + "00:00:03.000 --> 00:00:03.800" + NL + "第四句" + NL,
    );
    // 非零起点反例：源时间不得原样出现，区间外的线索不得进入派生转写。
    expect(derived).not.toContain("00:00:06.000");
    expect(derived).not.toContain("00:00:08.000");
    expect(derived).not.toContain("第一句");

    const required = requiredBindings(plan);
    expect(required.preslice_ids).toEqual([presliceId]);
    expect(required.transcript_preslice_ids).toEqual([presliceId]);
    expect(required.transcript_source_sha256s).toEqual([]);
  });

  it("预切片导出的字幕与计划锚点逐条一致（按固定版本上游算法复算）", async () => {
    const plan = preslicePlan();
    const presliceId = plan.preslices[0]!.preslice_id;
    const assembled = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, SOURCE_VTT)],
      subtitle_style: STYLE,
    });
    expect(assembled.ok).toBe(true);

    const native = await nativeCuesOf(assembled, { "assets/derived/preslice.mp4": 4 });
    expect(native.status).toBe("computed");
    expect(native.untranscribed).toEqual([]);
    expect(native.cues.map((cue) => [cue.text, cue.startMs, cue.startMs + cue.durMs])).toEqual(
      plan.subtitle_cues.map((cue) => [
        cue.text,
        frameMs(cue.output_start_frame, plan),
        frameMs(cue.output_end_frame, plan),
      ]),
    );
  });

  it("native-trim 的既有语义不变：源旁转写原样落盘，导出字幕仍与计划锚点一致", async () => {
    const plan = nativeTrimPlan();
    expect(plan.preslices).toHaveLength(0);
    const assembled = assembleNativeSourceRange({
      plan,
      bindings: [sourceBinding(LONG_VTT)],
      subtitle_style: STYLE,
    });
    expect(assembled.ok).toBe(true);
    expect(fileText(assembled.files, "assets/video/clip.vtt")).toBe(LONG_VTT);
    expect(requiredBindings(plan).transcript_source_sha256s).toEqual([SHA]);
    expect(requiredBindings(plan).transcript_preslice_ids).toEqual([]);

    const native = await nativeCuesOf(assembled, { "assets/video/clip.mp4": 10 });
    expect(native.status).toBe("computed");
    expect(native.untranscribed).toEqual([]);
    expect(native.cues.map((cue) => [cue.text, cue.startMs, cue.startMs + cue.durMs])).toEqual(
      plan.subtitle_cues.map((cue) => [
        cue.text,
        frameMs(cue.output_start_frame, plan),
        frameMs(cue.output_end_frame, plan),
      ]),
    );
  });

  it("预切片缺转写、计划外转写、非法转写与锚点不符全部拒绝且不产出文件", () => {
    const plan = preslicePlan();
    const presliceId = plan.preslices[0]!.preslice_id;

    const unbound = assembleNativeSourceRange({ plan, bindings: [presliceBinding(presliceId)], subtitle_style: STYLE });
    expect(unbound.ok).toBe(false);
    expect(codes(unbound)).toContain("PRESLICE_TRANSCRIPT_UNBOUND");
    expect(unbound.files).toHaveLength(0);
    expect(unbound.film_text).toBeNull();

    // 只有预切片的镜时，源旁转写会成为计划外的第二层。
    const straySource = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, SOURCE_VTT), sourceBinding(SOURCE_VTT)],
      subtitle_style: STYLE,
    });
    expect(straySource.ok).toBe(false);
    expect(codes(straySource)).toContain("UNPLANNED_TRANSCRIPT_LAYER");
    expect(straySource.files).toHaveLength(0);

    const malformed = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, "NOT A WEBVTT FILE")],
      subtitle_style: STYLE,
    });
    expect(codes(malformed)).toContain("PRESLICE_TRANSCRIPT_INVALID");
    expect(malformed.files).toHaveLength(0);

    const wrongText = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, sourceVtt([
        { start_ms: 1000, end_ms: 2000, text: "第一句" },
        { start_ms: 6000, end_ms: 7000, text: "改过的句子" },
        { start_ms: 8000, end_ms: 9000, text: "第三句" },
        { start_ms: 9000, end_ms: 9800, text: "第四句" },
      ]))],
      subtitle_style: STYLE,
    });
    expect(codes(wrongText)).toContain("PRESLICE_SUBTITLE_MISMATCH");
    expect(wrongText.files).toHaveLength(0);

    const shifted = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, sourceVtt([
        { start_ms: 6500, end_ms: 7500, text: "第二句" },
        { start_ms: 8000, end_ms: 9000, text: "第三句" },
        { start_ms: 9000, end_ms: 9800, text: "第四句" },
      ]))],
      subtitle_style: STYLE,
    });
    expect(codes(shifted)).toContain("PRESLICE_SUBTITLE_MISMATCH");
    expect(shifted.files).toHaveLength(0);

    const missingCue = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, sourceVtt([{ start_ms: 6000, end_ms: 7000, text: "第二句" }]))],
      subtitle_style: STYLE,
    });
    expect(codes(missingCue)).toContain("PRESLICE_SUBTITLE_MISMATCH");
    expect(missingCue.files).toHaveLength(0);
  });

  it("计划没有字幕时，预切片与源都不许带转写", () => {
    const plan = planOf({
      candidate: candidate([shot(0, { source: sourceRange(92160, 153600) })]),
      native: capability({ non_zero_in_point: false }),
    });
    const presliceId = plan.preslices[0]!.preslice_id;
    expect(plan.subtitle_cues).toHaveLength(0);
    const stray = assembleNativeSourceRange({
      plan,
      bindings: [presliceBinding(presliceId, SOURCE_VTT)],
      subtitle_style: STYLE,
    });
    expect(stray.ok).toBe(false);
    expect(codes(stray)).toContain("UNPLANNED_TRANSCRIPT_LAYER");

    const clean = assembleNativeSourceRange({ plan, bindings: [presliceBinding(presliceId)], subtitle_style: STYLE });
    expect(clean.ok).toBe(true);
    expect(clean.files.some((file) => file.relative_path.endsWith(".vtt"))).toBe(false);
  });

  it("重映射模块：解析、裁剪平移与渲染都是确定的", () => {
    const parsed = parseSourceRangeWebVtt(SOURCE_VTT);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("unreachable");
    expect(parsed.cues).toHaveLength(4);

    const derived = remapWebVttCuesForPreslice(parsed.cues, 6_000_000, 10_000_000);
    expect(derived).toEqual([
      { start_ms: 0, end_ms: 1000, text: "第二句" },
      { start_ms: 2000, end_ms: 3000, text: "第三句" },
      { start_ms: 3000, end_ms: 3800, text: "第四句" },
    ]);
    expect(renderSourceRangeWebVtt(derived)).toBe(renderSourceRangeWebVtt(derived));
    const noted = renderSourceRangeWebVtt(derived, { one_cue_per_subtitle: true });
    expect(noted).toContain(NATIVE_ONE_CUE_PER_SUBTITLE_NOTE);
    expect(noted).toBe(renderSourceRangeWebVtt(derived, { one_cue_per_subtitle: true }));
    expect(parseSourceRangeWebVtt(noted).ok).toBe(true);

    // 跨越边界的线索被裁剪到区间内。
    const crossing = remapWebVttCuesForPreslice([{ start_ms: 5500, end_ms: 6500, text: "跨边界" }], 6_000_000, 10_000_000);
    expect(crossing).toEqual([{ start_ms: 0, end_ms: 500, text: "跨边界" }]);

    expect(parseSourceRangeWebVtt("WEBVTT" + NL + NL + "00:00:01.000 --> 00:00:02.000" + NL + "甲" + NL + "乙" + NL).ok).toBe(false);
    expect(parseSourceRangeWebVtt("WEBVTT" + NL + NL + "00:00:02.000 --> 00:00:01.000" + NL + "甲" + NL).ok).toBe(false);
    expect(parseSourceRangeWebVtt("WEBVTT" + NL).ok).toBe(false);
    expect(webVttStamp(3_723_004)).toBe("01:02:03.004");
  });
});
