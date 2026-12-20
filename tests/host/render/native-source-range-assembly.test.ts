/**
 * NL-018 子包 B 装配用例：源区间计划 → 原生源码树。
 *
 * 计划由 A 的计划层真实产出（只读复用）；本用例只验证映射、绑定、字幕单层与确定性，
 * 不打开任何媒体文件、不写工程、不渲染。
 */

import { describe, expect, it } from "vitest";
import { pathToFileURL } from "node:url";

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
  formatNativeSeconds,
  isSafeTreePath,
  requiredBindings,
  type SourceRangeAssetBinding,
} from "../../../src/host/render/native-source-range-assembly.js";
import { parseTimeBase, ptsToMicroseconds } from "../../../src/host/assets/segment-index-tools.js";
import type { EditProposalCandidate, EditProposalShot } from "../../../src/host/creative/edit-proposal.js";

const TIME_BASE = "1/15360";
const FRAME_PTS = 512;
const SHA = "a".repeat(64);
const PIN = "e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3";
const NL = String.fromCharCode(10);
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

const sourceBinding = (overrides: Partial<SourceRangeAssetBinding & { kind: "source" }> = {}): SourceRangeAssetBinding =>
  ({ kind: "source", sha256: SHA, tree_path: "assets/video/clip.mp4", ...overrides }) as SourceRangeAssetBinding;

const codes = (result: { rejections: readonly { code: string }[] }): string[] => result.rejections.map((entry) => entry.code);
const fileText = (files: readonly { relative_path: string; text: string }[], path: string): string =>
  files.find((file) => file.relative_path === path)?.text ?? "";

describe("源区间计划 → 原生源码树", () => {
  it("同一原片两处不连续取段落成非零入出点片段行，并被固定解析器接受", async () => {
    const plan = planOf({ candidate: candidate([shot(0, { source: sourceRange(0, 61440) }), shot(1, { source: sourceRange(92160, 153600) })]) });
    const assembled = assembleNativeSourceRange({ plan, bindings: [sourceBinding()], subtitle_style: STYLE });
    expect(assembled.ok).toBe(true);
    expect(assembled.frame_count).toBe(240);
    expect(assembled.clip_ids).toEqual(["shot-shot-1", "shot-shot-2"]);
    const film = assembled.film_text!;
    expect(film).toContain("src=\"assets/video/clip.mp4#t=0,4\" at=\"0\" muted");
    expect(film).toContain("src=\"assets/video/clip.mp4#t=6,10\" at=\"4\" muted");
    expect(assembled.files.map((file) => file.relative_path)).toEqual([
      ".film/settings.json",
      ".film/subtitles.json",
      "film.html",
      "source-range-plan.json",
    ]);
    expect(fileText(assembled.files, ".film/settings.json")).toBe("{\"fps\":30}" + NL);
    expect(fileText(assembled.files, "source-range-plan.json")).toBe(plan.fact_json + NL);

    const upstream = await import(pathToFileURL(process.cwd() + "/vendor/openfilm/packages/openfilm/src/film-doc.mjs").href);
    const parsed = upstream.readFilmFile(film);
    expect(parsed.problems).toHaveLength(0);
    const clips = parsed.doc.tracks.flatMap((track: { clips: unknown[] }) => track.clips) as { id: string; src: string }[];
    expect(clips.map((clip) => clip.id)).toEqual(assembled.clip_ids);
    const spans = clips.map((clip) => upstream.clipSpan(clip, 10));
    expect(spans.map((span: { from: number; to: number }) => [span.from, span.to])).toEqual([[0, 4], [6, 10]]);
  });

  it("同一计划与同一绑定逐字节确定", () => {
    const plan = planOf({ candidate: candidate([shot(0, { source: sourceRange(0, 61440) }), shot(1, { source: sourceRange(92160, 153600) })]) });
    const first = assembleNativeSourceRange({ plan, bindings: [sourceBinding()], subtitle_style: STYLE });
    const second = assembleNativeSourceRange({ plan, bindings: [sourceBinding()], subtitle_style: STYLE });
    expect(second.files).toEqual(first.files);
    expect(second.film_text).toBe(first.film_text);
  });

  it("现场声电平按计划落成原生 volume：keep 无属性、duck 显式千分比、mute 为 muted", () => {
    const audible = fact({ audio_stream_count: 1, audio_state: "audible", transcript_state: "not_run" });
    const keep = planOf({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "keep", audio_reference: null, narration: { state: "none", note: null }, basis: ["UNIT"] } })]),
      sources: [audible],
    });
    const duck = planOf({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "duck", audio_reference: null, narration: { state: "none", note: null }, basis: ["UNIT"] } })]),
      sources: [audible],
      audio: { duck_level_permille: 250, music: null },
    });
    const keepFilm = assembleNativeSourceRange({ plan: keep, bindings: [sourceBinding()], subtitle_style: STYLE }).film_text!;
    const duckFilm = assembleNativeSourceRange({ plan: duck, bindings: [sourceBinding()], subtitle_style: STYLE }).film_text!;
    expect(keepFilm).toContain("at=\"0\"></video>");
    expect(keepFilm).not.toContain("muted");
    expect(duckFilm).toContain("volume=\"0.25\"");
  });

  it("旁白整段不带 #t，独立声音图层按计划落成 audio 片段", () => {
    const audible = fact({ audio_stream_count: 1, audio_state: "audible", transcript_state: "not_run" });
    const plan = planOf({
      candidate: candidate([shot(0, { audio_intent: { source_audio: "mute", audio_reference: null, narration: { state: "present", note: null }, basis: ["UNIT"] } })]),
      sources: [audible],
      narration: { asset_id: "vo-unit", sha256: "c".repeat(64), duration_us: 4_000_000 },
    });
    const assembled = assembleNativeSourceRange({
      plan,
      bindings: [sourceBinding(), { kind: "asset", asset_id: "vo-unit", tree_path: "assets/vo/voice.wav" }],
      subtitle_style: STYLE,
    });
    expect(assembled.ok).toBe(true);
    expect(assembled.film_text).toContain("<audio id=\"narration\" src=\"assets/vo/voice.wav\" at=\"0\"></audio>");
    expect(requiredBindings(plan).asset_ids).toEqual(["vo-unit"]);
  });

  it("可逆预切片按登记绑定派生路径并从零取片，缺绑定即拒绝", () => {
    const plan = planOf({
      candidate: candidate([shot(0, { source: sourceRange(92160, 153600) })]),
      native: capability({ non_zero_in_point: false }),
    });
    expect(plan.preslices).toHaveLength(1);
    const presliceId = plan.preslices[0]!.preslice_id;
    const missing = assembleNativeSourceRange({ plan, bindings: [sourceBinding()], subtitle_style: STYLE });
    expect(missing.ok).toBe(false);
    expect(codes(missing)).toContain("ASSET_BINDING_MISSING");
    const bound = assembleNativeSourceRange({
      plan,
      bindings: [{ kind: "preslice", preslice_id: presliceId, tree_path: "assets/derived/preslice.mp4" }],
      subtitle_style: STYLE,
    });
    expect(bound.ok).toBe(true);
    expect(bound.film_text).toContain("src=\"assets/derived/preslice.mp4#t=0,4\"");
    expect(requiredBindings(plan).preslice_ids).toEqual([presliceId]);
  });

  it("字幕只有一层来源：计划有字幕才写转写，计划外转写与缺转写都被拒绝", () => {
    const transcript = fact({
      transcript_state: "present",
      transcript_segments: [{ start_us: 0, end_us: 1_000_000, text: "第一句" }, { start_us: 1_000_000, end_us: 3_000_000, text: "第二句" }],
    });
    const withCues = planOf({
      candidate: candidate([shot(0, { caption_intent: { anchor: "source_transcript", note: "unit" } })]),
      sources: [transcript],
      subtitle: { enabled: true, layers: ["source_transcript"] },
    });
    expect(withCues.subtitle_cues.length).toBeGreaterThan(0);
    const unbound = assembleNativeSourceRange({ plan: withCues, bindings: [sourceBinding()], subtitle_style: STYLE });
    expect(unbound.ok).toBe(false);
    expect(codes(unbound)).toContain("SUBTITLE_TRANSCRIPT_UNBOUND");

    const vtt = "WEBVTT" + NL + NL + "00:00:00.000 --> 00:00:01.000" + NL + "第一句" + NL + NL + "00:00:01.000 --> 00:00:03.000" + NL + "第二句" + NL;
    const bound = assembleNativeSourceRange({
      plan: withCues,
      bindings: [sourceBinding({ transcript: { text: vtt } })],
      subtitle_style: STYLE,
    });
    expect(bound.ok).toBe(true);
    expect(fileText(bound.files, "assets/video/clip.vtt")).toBe(vtt);

    const withoutCues = planOf({ candidate: candidate([shot(0)]) });
    const unplanned = assembleNativeSourceRange({
      plan: withoutCues,
      bindings: [sourceBinding({ transcript: { text: vtt } })],
      subtitle_style: STYLE,
    });
    expect(unplanned.ok).toBe(false);
    expect(codes(unplanned)).toContain("UNPLANNED_TRANSCRIPT_LAYER");
  });

  it("绑定与表达层负例全部拒绝且不产出文件", () => {
    const plan = planOf({ candidate: candidate([shot(0, { source: sourceRange(0, 61440) }), shot(1, { source: sourceRange(92160, 153600) })]) });
    const unsafe = assembleNativeSourceRange({
      plan,
      bindings: [sourceBinding({ tree_path: "../escape.mp4" })],
      subtitle_style: STYLE,
    });
    expect(codes(unsafe)).toContain("UNSAFE_TREE_PATH");
    expect(unsafe.files).toHaveLength(0);

    const duplicate = assembleNativeSourceRange({
      plan,
      bindings: [sourceBinding(), sourceBinding({ tree_path: "assets/video/other.mp4" })],
      subtitle_style: STYLE,
    });
    expect(codes(duplicate)).toContain("ASSET_BINDING_DUPLICATE");

    const ambiguous = assembleNativeSourceRange({
      plan,
      bindings: [sourceBinding(), { kind: "asset", asset_id: "vo", tree_path: "assets/video/clip.mp4" }],
      subtitle_style: STYLE,
    });
    expect(codes(ambiguous)).toContain("ASSET_BINDING_AMBIGUOUS");

    const badStyle = assembleNativeSourceRange({ plan, bindings: [sourceBinding()], subtitle_style: { font: {} } });
    expect(codes(badStyle)).toContain("INVALID_SUBTITLE_STYLE");

    const forged = structuredClone(plan) as SourceRangePlan;
    (forged.shots[1]!.picture as { id: string }).id = forged.shots[0]!.picture.id;
    const duplicateId = assembleNativeSourceRange({ plan: forged, bindings: [sourceBinding()], subtitle_style: STYLE });
    expect(duplicateId.ok).toBe(false);
    expect(codes(duplicateId)).toContain("DUPLICATE_CLIP_ID");
    expect(duplicateId.film_text).toBeNull();
  });

  it("路径与秒的规范化是确定且安全的", () => {
    expect(isSafeTreePath("assets/video/a.mp4")).toBe(true);
    expect(isSafeTreePath("/abs.mp4")).toBe(false);
    expect(isSafeTreePath("a/../b.mp4")).toBe(false);
    expect(isSafeTreePath("a//b.mp4")).toBe(false);
    expect(isSafeTreePath("a.mp4#t=0,1")).toBe(false);
    expect(formatNativeSeconds(4)).toBe("4");
    expect(formatNativeSeconds(1 / 3)).toBe("0.333333");
    expect(() => formatNativeSeconds(-1)).toThrow("INVALID_NATIVE_SECONDS");
  });
});
