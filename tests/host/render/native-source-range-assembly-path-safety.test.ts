/**
 * NL-018 子包 B 装配路径安全与绑定冲突回归：
 * 两个绑定即使不同名（如 a.mov 与 a.mp4）也会生成同一个旁侧 a.vtt，
 * 绑定与 film.html 等装配输出同名，或路径含 Windows 盘符、大小写折叠、URL 方案时，
 * 装配必须拒绝且不产出任何文件；正常树内路径仍然可用。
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
  isSafeTreePath,
  type SourceRangeAssetBinding,
} from "../../../src/host/render/native-source-range-assembly.js";
import { parseTimeBase, ptsToMicroseconds } from "../../../src/host/assets/segment-index-tools.js";
import type { EditProposalCandidate, EditProposalShot } from "../../../src/host/creative/edit-proposal.js";

const TIME_BASE = "1/15360";
const FRAME_PTS = 512;
const SHA = "a".repeat(64);
const PIN = "e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3";
const STYLE = { on: true, font: { sizePct: 8 } };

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

function reading(pts: readonly number[]): SourcePtsReading {
  return { source_id: "src-1", sha256: SHA, time_base: TIME_BASE, pts, method: "unit-pts", tool_version: "unit-1", covers: "whole_source" };
}

function sourceRange(startPts: number, endPts: number) {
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
  };
}

function shot(order: number): EditProposalShot {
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

const capability = (): NativeTrimCapability => ({
  native_pin: PIN,
  non_zero_in_point: true,
  variable_frame_rate: true,
  trim_quantum_ms: NATIVE_TRIM_QUANTUM_MS,
  evidence: "unit declaration",
});

function planOf(): SourceRangePlan {
  const request: SourceRangePlanRequest = {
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
  };
  const result = planNativeSourceRanges(request);
  if (!result.ok || result.plan === null) throw new Error("plan rejected: " + result.rejections.map((entry) => entry.code).join(","));
  return result.plan;
}

const PLAN = planOf();
const source = (treePath: string): SourceRangeAssetBinding => ({ kind: "source", sha256: SHA, tree_path: treePath });
const asset = (treePath: string): SourceRangeAssetBinding => ({ kind: "asset", asset_id: "vo-unit", tree_path: treePath });
const codes = (result: { rejections: readonly { code: string }[] }): string[] => result.rejections.map((entry) => entry.code);

function assemble(bindings: readonly SourceRangeAssetBinding[]) {
  return assembleNativeSourceRange({ plan: PLAN, bindings, subtitle_style: STYLE });
}

describe("装配路径安全与绑定冲突", () => {
  it("正常树内路径仍然可用", () => {
    const ok = assemble([source("assets/video/clip.mp4"), asset("assets/vo/voice.wav")]);
    expect(ok.ok).toBe(true);
    expect(ok.rejections).toHaveLength(0);
    expect(ok.files.map((file) => file.relative_path)).toContain("film.html");
  });

  it("不同名但同干（如 a.mov 与 a.mp4）的两个绑定会争用同一个旁侧 a.vtt，被拒绝", () => {
    const clash = assemble([source("assets/video/a.mov"), asset("assets/video/a.mp4")]);
    expect(clash.ok).toBe(false);
    expect(codes(clash)).toContain("ASSET_BINDING_AMBIGUOUS");
    expect(clash.files).toHaveLength(0);
    expect(clash.film_text).toBeNull();
  });

  it("素材路径与另一个绑定的旁侧转写路径同名时被拒绝", () => {
    const clash = assemble([source("assets/video/a.mov"), asset("assets/video/a.vtt")]);
    expect(clash.ok).toBe(false);
    expect(codes(clash)).toContain("ASSET_BINDING_AMBIGUOUS");
    expect(clash.files).toHaveLength(0);
  });

  it("仅大小写不同的两个路径在 Windows 上是同一文件，被拒绝", () => {
    const clash = assemble([source("assets/video/clip.mp4"), asset("assets/video/CLIP.MP4")]);
    expect(clash.ok).toBe(false);
    expect(codes(clash)).toContain("ASSET_BINDING_AMBIGUOUS");
    expect(clash.files).toHaveLength(0);
  });

  it("绑定占用 film.html 等装配输出路径时被拒绝", () => {
    for (const reserved of ["film.html", "FILM.HTML", ".film/settings.json", ".film/subtitles.json", "source-range-plan.json"]) {
      const clash = assemble([source(reserved)]);
      expect(clash.ok).toBe(false);
      expect(codes(clash)).toContain("ASSET_BINDING_AMBIGUOUS");
      expect(clash.files).toHaveLength(0);
    }
  });

  it("绑定路径与装配输出形成文件/目录冲突时被拒绝", () => {
    const clash = assemble([source(".film"), asset("assets/vo/voice.wav")]);
    expect(clash.ok).toBe(false);
    expect(codes(clash)).toContain("ASSET_BINDING_AMBIGUOUS");
    expect(clash.files).toHaveLength(0);
  });

  it("Windows 盘符、UNC 与 URL 方案路径被拒绝", () => {
    for (const unsafe of ["C:/media/a.mp4", "C:a.mp4", "//host/share/a.mp4", "file:///tmp/a.mp4", "https://example.com/a.mp4", "a%2fb.mp4", "a%2e%2e/b.mp4", "a.mp4.", "a.mp4 "]) {
      expect(isSafeTreePath(unsafe)).toBe(false);
      const result = assemble([source(unsafe)]);
      expect(result.ok).toBe(false);
      expect(codes(result)).toContain("UNSAFE_TREE_PATH");
      expect(result.files).toHaveLength(0);
    }
  });

  it("既有安全路径判定保持不变", () => {
    expect(isSafeTreePath("assets/video/a.mp4")).toBe(true);
    expect(isSafeTreePath("/abs.mp4")).toBe(false);
    expect(isSafeTreePath("a/../b.mp4")).toBe(false);
    expect(isSafeTreePath("a//b.mp4")).toBe(false);
    expect(isSafeTreePath("a.mp4#t=0,1")).toBe(false);
  });
});
