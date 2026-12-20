/**
 * C06 计划层用例：源入出点换算、独立声画映射、单行字幕与可逆预切片。
 *
 * 全部为内存事实，不打开任何媒体文件、不写工程、不渲染。
 */

import { describe, expect, it } from "vitest";

import {
  NATIVE_TRIM_QUANTUM_MS,
  SOURCE_RANGE_PLAN_RUNNER_VERSION,
  nativeSecondsFromMicroseconds,
  outputFrameSeconds,
  outputFramesFromMicroseconds,
  planNativeSourceRanges,
  planSourceFactsFromIndex,
  type NativeTrimCapability,
  type PlanSourceFact,
  type SourcePtsReading,
  type SourceRangePlanRequest,
} from "../../../src/host/render/native-source-range-plan.js";
import { microsecondsToPts, parseTimeBase, ptsToMicroseconds } from "../../../src/host/assets/segment-index-tools.js";
import type { SegmentIndex } from "../../../src/host/assets/segment-index.js";
import type { EditProposalCandidate, EditProposalShot } from "../../../src/host/creative/edit-proposal.js";

const TIME_BASE = "1/15360";
const FRAME_PTS = 512;
const SHA = "a".repeat(64);
const OTHER_SHA = "b".repeat(64);
const PIN = "e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3";
const NEWLINE = String.fromCharCode(10);
const CARRIAGE_RETURN = String.fromCharCode(13);

function grid(frames: number, step = FRAME_PTS, start = 0): number[] {
  return Array.from({ length: frames }, (_unused, index) => start + index * step);
}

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

function reading(pts: readonly number[], overrides: Partial<SourcePtsReading> = {}): SourcePtsReading {
  return {
    source_id: "src-1",
    sha256: SHA,
    time_base: TIME_BASE,
    pts,
    method: "unit-pts",
    tool_version: "unit-1",
    covers: "whole_source",
    ...overrides,
  };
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
    authorization: {
      basis: "EXTERNAL_GRANT" as const,
      granted_by: "unit",
      evidence_path: "unit",
      evidence_sha256: SHA,
    },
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
    audio_intent: {
      source_audio: "mute",
      audio_reference: null,
      narration: { state: "none", note: null },
      basis: ["UNIT"],
    },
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

const nativeCapability = (overrides: Partial<NativeTrimCapability> = {}): NativeTrimCapability => ({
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
    native: nativeCapability(),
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

const codes = (result: { rejections: readonly { code: string }[] }): string[] => result.rejections.map((entry) => entry.code);

describe("源 PTS 半开区间 → 输出帧", () => {
  it("同一原片两处不连续取段各自换算，缓存键随区间变化", () => {
    const first = shot(0, { source: sourceRange(0, 61440) });
    const second = shot(1, { source: sourceRange(92160, 153600) });
    const result = planNativeSourceRanges(request({ candidate: candidate([first, second]) }));
    expect(result.ok).toBe(true);
    const plan = result.plan!;
    expect(plan.output.total_frames).toBe(240);
    expect(plan.shots.map((entry) => entry.output)).toEqual([
      { start_frame: 0, end_frame: 120, duration_frames: 120 },
      { start_frame: 120, end_frame: 240, duration_frames: 120 },
    ]);
    expect(plan.shots[0]!.native_trim).toEqual({ from_seconds: 0, to_seconds: 4 });
    expect(plan.shots[1]!.native_trim).toEqual({ from_seconds: 6, to_seconds: 10 });
    expect(plan.shots[1]!.read.source_frame_count).toBe(120);
    expect(plan.shots[1]!.read.first_frame_pts).toBe(92160);
    expect(plan.shots[1]!.read.last_frame_pts).toBe(153600 - FRAME_PTS);
    expect(plan.shots[0]!.cache_key).not.toBe(plan.shots[1]!.cache_key);
    expect(plan.preslices).toHaveLength(0);
    expect(plan.fact_json).not.toContain("/unit-only/never-opened");
  });

  it("变帧率按时间戳计数与换算，不按名义帧率近似", () => {
    // 前 10 帧按 512 PTS 排布，随后跳到 15360 起的 20 帧：名义 30fps 会把 1 秒算成 30 帧。
    const irregular = [...grid(10), ...grid(21, 512, 15360)];
    const variableFact = fact({ frame_rate_kind: "variable_by_rate" });
    const range = sourceRange(15360, 25600, { source_frame_count: 20 });
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: range })]),
      sources: [variableFact],
      pts_readings: [reading(irregular)],
    }));
    expect(result.ok).toBe(true);
    const planned = result.plan!.shots[0]!;
    expect(planned.read.source_frame_count).toBe(20);
    // 10240 PTS = 666666 微秒 → 20 帧，而不是名义帧率的 20 帧巧合；换算走时间戳。
    expect(planned.output.duration_frames).toBe(outputFramesFromMicroseconds(planned.read.end_us - planned.read.start_us, { fps_num: 30, fps_den: 1, width: 640, height: 360 }));
    expect(planned.native_trim).not.toBeNull();
  });

  it("时间戳帧数与候选声明不符时拒绝，并给可恢复原因", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: sourceRange(0, 61440, { source_frame_count: 999 }) })]),
    }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("SOURCE_FRAME_COUNT_MISMATCH");
    expect(result.rejections[0]!.recoverable).toBe(true);
    expect(result.rejections[0]!.recovery.length).toBeGreaterThan(0);
  });

  it("入出点必须落在源帧边界上", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: sourceRange(100, 61440, { source_frame_count: 119 }) })]),
    }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("RANGE_NOT_ON_FRAME_BOUNDARY");
  });

  it("原生毫秒出点超出源时长时拒绝（尾部句柄）", () => {
    const microBase = "1/1000000";
    const microFact = fact({ time_base: microBase, duration_us: 10_000_600 });
    const microReading = reading([9_000_000, 9_333_333, 9_666_666, 10_000_600], { time_base: microBase });
    const range = {
      ...sourceRange(9_000_000, 10_000_600, { source_frame_count: 3, time_base: microBase }),
      start_us: 9_000_000,
      end_us: 10_000_600,
    };
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: range })]),
      sources: [microFact],
      pts_readings: [microReading],
    }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("TRIM_EXCEEDS_SOURCE");
  });

  it("非零入点被量化成从零取片时拒绝，禁止静默从零", () => {
    const fineBase = "1/10000";
    const fineFact = fact({ time_base: fineBase, duration_us: 10_000_000 });
    const fineReading = reading(grid(1001, 1), { time_base: fineBase });
    const base = parseTimeBase(fineBase)!;
    const range = {
      ...sourceRange(1, 1000, { source_frame_count: 999, time_base: fineBase }),
      start_us: ptsToMicroseconds(1, base),
      end_us: ptsToMicroseconds(1000, base),
    };
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: range })]),
      sources: [fineFact],
      pts_readings: [fineReading],
    }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("SILENT_FROM_ZERO_FORBIDDEN");
  });
});

describe("原生能力与可逆预切片", () => {
  it("能力未显式声明时拒绝，不做静默假设", () => {
    const result = planNativeSourceRanges(request({ native: undefined as unknown as NativeTrimCapability }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("NATIVE_CAPABILITY_UNDECLARED");
  });

  it("原生不支持非零入出点时登记可逆预切片，原片不被从零取片", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: sourceRange(92160, 153600) })]),
      native: nativeCapability({ non_zero_in_point: false }),
    }));
    expect(result.ok).toBe(true);
    const plan = result.plan!;
    expect(plan.shots[0]!.read.method).toBe("reversible-preslice");
    expect(plan.shots[0]!.native_trim).toBeNull();
    expect(plan.shots[0]!.picture.time).toEqual([0, 4]);
    expect(plan.shots[0]!.picture.suggested_tree_path.startsWith("derived/preslice/")).toBe(true);
    const registration = plan.preslices[0]!;
    expect(registration.source_sha256).toBe(SHA);
    expect(registration.start_pts).toBe(92160);
    expect(registration.end_pts).toBe(153600);
    expect(registration.reason).toBe("NON_ZERO_IN_POINT_UNSUPPORTED");
    expect(registration.tool.version).toBe(SOURCE_RANGE_PLAN_RUNNER_VERSION);
    expect(registration.fallback.kind).toBe("restore_original_range");
    expect(registration.cache_key).toBe(plan.shots[0]!.cache_key);
    expect(codes(result)).toHaveLength(0);
    expect(result.gaps.map((entry) => entry.code)).toContain("REVERSIBLE_PRESLICE_REQUIRED");
  });

  it("原生不支持变帧率时同样登记预切片", () => {
    const irregular = [...grid(10), ...grid(21, 512, 15360)];
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: sourceRange(15360, 25600, { source_frame_count: 20 }) })]),
      sources: [fact({ frame_rate_kind: "variable_by_rate" })],
      pts_readings: [reading(irregular)],
      native: nativeCapability({ variable_frame_rate: false }),
    }));
    expect(result.ok).toBe(true);
    expect(result.plan!.preslices[0]!.reason).toBe("VARIABLE_FRAME_RATE_UNSUPPORTED");
  });
});

describe("独立声画映射", () => {
  const audible = fact({ audio_stream_count: 1, audio_state: "audible" });

  it("keep 需要源有音轨；mute 显式记为 volume 0 且不产生声音图层", () => {
    const withoutStream = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "keep", audio_reference: null, narration: { state: "none", note: null }, basis: [] } })]),
    }));
    expect(codes(withoutStream)).toContain("SOURCE_AUDIO_UNAVAILABLE");

    const muted = planNativeSourceRanges(request({
      candidate: candidate([shot(0)]),
      sources: [audible],
    }));
    expect(muted.ok).toBe(true);
    expect(muted.plan!.shots[0]!.picture.volume).toBe(0);
    expect(muted.plan!.sound_layers).toHaveLength(0);
    expect(muted.gaps.map((entry) => entry.code)).toContain("SOURCE_AUDIO_MUTED");
  });

  it("duck 必须显式声明电平", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "duck", audio_reference: null, narration: { state: "none", note: null }, basis: [] } })]),
      sources: [audible],
    }));
    expect(codes(result)).toContain("DUCK_LEVEL_UNDECLARED");

    const declared = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "duck", audio_reference: null, narration: { state: "none", note: null }, basis: [] } })]),
      sources: [audible],
      audio: { duck_level_permille: 250, music: null },
    }));
    expect(declared.ok).toBe(true);
    expect(declared.plan!.shots[0]!.picture.volume).toBe(0.25);
    expect(declared.plan!.sound_layers[0]!.ducked).toBe(true);
  });

  it("旁白不得隐式覆盖 keep：没有显式裁决就拒绝", () => {
    const narrationShot = shot(0, {
      audio_intent: { source_audio: "keep", audio_reference: null, narration: { state: "present", note: null }, basis: [] },
    });
    const narration = { asset_id: "vo", sha256: OTHER_SHA, duration_us: 20_000_000 };
    const rejected = planNativeSourceRanges(request({
      candidate: candidate([narrationShot]),
      sources: [audible],
      narration,
    }));
    expect(rejected.ok).toBe(false);
    expect(codes(rejected)).toContain("NARRATION_OVER_KEEP");

    const ducked = planNativeSourceRanges(request({
      candidate: candidate([narrationShot]),
      sources: [audible],
      narration,
      audio: { duck_level_permille: 200, music: null },
      narration_over_keep: [{ shot_id: "shot-1", decision: "duck_source", reason: "unit decision" }],
    }));
    expect(ducked.ok).toBe(true);
    expect(ducked.plan!.shots[0]!.source_audio).toBe("duck");
    expect(ducked.plan!.shots[0]!.narration_present).toBe(true);
    expect(ducked.plan!.narration_spans).toEqual([{ start_frame: 0, end_frame: 120 }]);

    const dropped = planNativeSourceRanges(request({
      candidate: candidate([narrationShot]),
      sources: [audible],
      narration,
      narration_over_keep: [{ shot_id: "shot-1", decision: "drop_narration", reason: "unit decision" }],
    }));
    expect(dropped.ok).toBe(true);
    expect(dropped.plan!.shots[0]!.narration_present).toBe(false);
    expect(dropped.plan!.narration_spans).toEqual([]);
  });

  it("配乐在旁白处必须避让", () => {
    const narrationShot = shot(0, {
      audio_intent: { source_audio: "mute", audio_reference: null, narration: { state: "present", note: null }, basis: [] },
    });
    const narration = { asset_id: "vo", sha256: OTHER_SHA, duration_us: 20_000_000 };
    const music = { asset_id: "bgm", sha256: OTHER_SHA, duration_us: 20_000_000, level_permille: 800, duck_level_permille: 200, allow_duck: false };
    const rejected = planNativeSourceRanges(request({
      candidate: candidate([narrationShot]),
      narration,
      audio: { duck_level_permille: null, music },
    }));
    expect(codes(rejected)).toContain("MUSIC_NOT_DUCKED");

    const ducked = planNativeSourceRanges(request({
      candidate: candidate([narrationShot]),
      narration,
      audio: { duck_level_permille: null, music: { ...music, allow_duck: true } },
    }));
    expect(ducked.ok).toBe(true);
    const musicLayers = ducked.plan!.sound_layers.filter((layer) => layer.kind === "music");
    expect(musicLayers).toHaveLength(1);
    expect(musicLayers[0]!.level_permille).toBe(200);
    expect(musicLayers[0]!.ducked).toBe(true);
  });

  it("同一时刻不得出现两层同源声音（重音）", () => {
    const reference = {
      source_id: "src-1",
      sha256: SHA,
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 61440,
      reason: "unit",
    };
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0, {
        audio_intent: { source_audio: "keep", audio_reference: reference, narration: { state: "none", note: null }, basis: [] },
      })]),
      sources: [audible],
    }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("DUPLICATE_SOUND_LAYER");
  });
});

describe("单行字幕锚点", () => {
  const transcriptFact = fact({
    transcript_state: "present",
    transcript_segments: [
      { start_us: 0, end_us: 1_000_000, text: "第一句" },
      { start_us: 1_000_000, end_us: 3_000_000, text: "第二句" },
    ],
  });
  const anchored = shot(0, { caption_intent: { anchor: "source_transcript", note: "unit" } });

  it("字幕从最终选段重映射为单行锚点", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([anchored]),
      sources: [transcriptFact],
      subtitle: { enabled: true, layers: ["source_transcript"] },
    }));
    expect(result.ok).toBe(true);
    const cues = result.plan!.subtitle_cues;
    expect(cues).toHaveLength(2);
    expect(cues[0]!.output_start_frame).toBe(0);
    expect(cues[0]!.output_end_frame).toBe(30);
    expect(cues[1]!.output_start_frame).toBe(30);
    expect(cues[1]!.output_end_frame).toBe(90);
    expect(cues.every((cue) => !cue.text.includes(NEWLINE) && !cue.text.includes(CARRIAGE_RETURN))).toBe(true);
    expect(result.plan!.shots[0]!.subtitle_cue_ids).toEqual(cues.map((cue) => cue.cue_id));
  });

  it("多行字幕文本被拒绝", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([anchored]),
      sources: [fact({ transcript_state: "present", transcript_segments: [{ start_us: 0, end_us: 1_000_000, text: "第一行" + NEWLINE + "第二行" }] })],
      subtitle: { enabled: true, layers: ["source_transcript"] },
    }));
    expect(codes(result)).toContain("SUBTITLE_NOT_SINGLE_LINE");
  });

  it("同一时刻不得出现两层字幕", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([anchored]),
      sources: [fact({
        transcript_state: "present",
        transcript_segments: [
          { start_us: 0, end_us: 2_000_000, text: "甲" },
          { start_us: 1_000_000, end_us: 3_000_000, text: "乙" },
        ],
      })],
      subtitle: { enabled: true, layers: ["source_transcript"] },
    }));
    expect(codes(result)).toContain("SUBTITLE_OVERLAP");

    const twoLayers = planNativeSourceRanges(request({
      candidate: candidate([anchored]),
      sources: [transcriptFact],
      subtitle: { enabled: true, layers: ["source_transcript", "narration_script"] },
    }));
    expect(codes(twoLayers)).toContain("DOUBLE_SUBTITLE_LAYER");
  });

  it("源已含烧录字幕或状态未知时禁止再烧一层", () => {
    for (const state of ["present", "UNKNOWN"] as const) {
      const result = planNativeSourceRanges(request({
        candidate: candidate([anchored]),
        sources: [{ ...transcriptFact, subtitle_burn_safety: { state, evidence: null } }],
        subtitle: { enabled: true, layers: ["source_transcript"] },
      }));
      expect(codes(result)).toContain("SUBTITLE_OVER_BURNED_IN");
    }
  });

  it("没有锚点就不生成字幕", () => {
    const result = planNativeSourceRanges(request({
      candidate: candidate([shot(0)]),
      sources: [transcriptFact],
      subtitle: { enabled: true, layers: ["source_transcript"] },
    }));
    expect(result.ok).toBe(true);
    expect(result.plan!.subtitle_cues).toHaveLength(0);
    expect(result.gaps.map((entry) => entry.code)).toContain("SUBTITLE_ANCHOR_NONE");
  });
});

describe("授权、事实与缓存键", () => {
  it("派生夹具不得冒充实片", () => {
    const result = planNativeSourceRanges(request({
      sources: [fact({ material_class: "NON_REAL_FIXTURE", origin_label: "DERIVED_FIXTURE" })],
    }));
    expect(codes(result)).toContain("NON_REAL_MATERIAL_NOT_ALLOWED");

    const allowed = planNativeSourceRanges(request({
      sources: [fact({ material_class: "NON_REAL_FIXTURE", origin_label: "DERIVED_FIXTURE" })],
      allow_non_real_material: true,
    }));
    expect(allowed.ok).toBe(true);
    expect(allowed.plan!.material_class).toBe("NON_REAL_FIXTURE");
  });

  it("缓存键覆盖源摘要、区间、选项与读法", () => {
    const base = planNativeSourceRanges(request()).plan!.shots[0]!.cache_key;
    const otherOptions = planNativeSourceRanges(request({ options: { read: "fast" } })).plan!.shots[0]!.cache_key;
    const otherInterval = planNativeSourceRanges(request({
      candidate: candidate([shot(0, { source: sourceRange(61440, 122880) })]),
    })).plan!.shots[0]!.cache_key;
    const otherMethod = planNativeSourceRanges(request({
      native: nativeCapability({ non_zero_in_point: false }),
      candidate: candidate([shot(0, { source: sourceRange(61440, 122880) })]),
    })).plan!.shots[0]!.cache_key;
    const otherSource = planNativeSourceRanges(request({
      sources: [fact({ sha256: OTHER_SHA })],
      pts_readings: [reading(grid(300), { sha256: OTHER_SHA })],
      candidate: candidate([shot(0, { source: sourceRange(0, 61440, { sha256: OTHER_SHA }) })]),
    })).plan!.shots[0]!.cache_key;
    expect(new Set([base, otherOptions, otherInterval, otherMethod, otherSource]).size).toBe(5);
  });

  it("摘要与事实 JSON 一致，且不含宿主机路径", () => {
    const plan = planNativeSourceRanges(request()).plan!;
    expect(plan.digest).toHaveLength(64);
    expect(plan.fact_json).toContain("narralens.native-source-range-plan@1");
    expect(plan.fact_json).not.toContain("/unit-only");
  });

  it("索引派生的源事实把烧录字幕状态记为 UNKNOWN", () => {
    const index = {
      sources: [{
        source_id: "src-1",
        sha256: SHA,
        relative_path: "clip.mp4",
        origin: { label: "UNLABELED_SOURCE" },
        rights: { state: "UNKNOWN" },
        probe: { time_base: TIME_BASE, duration_us: 10_000_000, frame_rate_kind: "constant_by_rate" },
        audio: { stream_count: 0, state: "no_audio_stream" },
        transcript: { state: "no_audio_stream", segments: [] },
      }],
    } as unknown as SegmentIndex;
    const derived = planSourceFactsFromIndex(index, ["src-1", "src-missing"]);
    expect(derived.missing).toEqual(["src-missing"]);
    expect(derived.facts[0]!.subtitle_burn_safety.state).toBe("UNKNOWN");
    expect(derived.facts[0]!.facts_origin).toBe("segment_index");
  });

  it("换算助手与原生毫秒量化一致", () => {
    const output = { fps_num: 30, fps_den: 1, width: 640, height: 360 };
    expect(nativeSecondsFromMicroseconds(4_000_000)).toBe(4);
    expect(outputFrameSeconds(120, output)).toBe(4);
    expect(outputFramesFromMicroseconds(4_000_000, output)).toBe(120);
    expect(microsecondsToPts(10_000_000, parseTimeBase(TIME_BASE)!)).toBe(153600);
  });
});
