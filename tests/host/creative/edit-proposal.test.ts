import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { ProposalComparisonAdapter } from "../../../src/adapters/openmontage/proposal-comparison-adapter.js";
import type { SegmentIndex, SegmentRecord, SourceRecord } from "../../../src/host/assets/segment-index.js";
import type { MediaProbeFacts } from "../../../src/host/assets/segment-index-tools.js";
import {
  assertNoPlaybackClock,
  parseSegmentIndex,
  proposeEditCandidates,
  validateProposedRange,
  type CandidatePlan,
  type EditProposalRequest,
  type RangeValidationContext,
  type SourceAuthorization,
} from "../../../src/host/creative/edit-proposal.js";
import {
  buildCandidateComparison,
  compareCandidateStructures,
  projectCandidate,
} from "../../../src/host/creative/edit-proposal-comparison.js";
import type { TranscriptOverlay } from "../../../src/host/creative/edit-proposal-transcript.js";

/**
 * C02 单元用例。
 *
 * 全部索引都是内存合成件，来源标注为 TEST_FIXTURE：候选在这里一律是 NON_REAL_FIXTURE，
 * 不代表任何真实素材已验证。真实索引上的实测见 var/main-transfer/NL-017/evidence/。
 *
 * 转写保护规则只用标注 SYNTHETIC_TRANSCRIPT 的合成转写验证；真实口播原料未提供。
 */

const TIME_BASE = "1/15360";
const FRAME_PTS = 512;

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

type AudioState = "audible" | "silent" | "no_audio_stream";

interface SourceOptions {
  readonly sourceId: string;
  readonly relativePath: string;
  readonly durationUs: number;
  readonly audioState: AudioState;
  readonly originLabel: string;
  readonly rightsState: "UNKNOWN" | "recorded";
}

function makeSource(options: SourceOptions): SourceRecord {
  const sha = sha256Hex(options.sourceId);
  const endPts = Math.round((options.durationUs * 15360) / 1_000_000);
  const hasAudio = options.audioState !== "no_audio_stream";
  const probe: MediaProbeFacts = {
    ok: true,
    error_code: null,
    error_detail: null,
    duration_us: options.durationUs,
    time_base: TIME_BASE,
    width: 1280,
    height: 720,
    display_width: 1280,
    display_height: 720,
    rotation_degrees: null,
    orientation: "landscape",
    avg_frame_rate: "30/1",
    r_frame_rate: "30/1",
    frame_rate_kind: "constant_by_rate",
    video_stream_count: 1,
    audio_stream_count: hasAudio ? 1 : 0,
    video_codec: "h264",
    audio_codec: hasAudio ? "aac" : null,
    audio_sample_rate: hasAudio ? 48000 : null,
    audio_channels: hasAudio ? 2 : null,
    nb_frames: Math.round((options.durationUs * 30) / 1_000_000),
  };
  const segment: SegmentRecord = {
    segment_id: options.sourceId + ":0-" + endPts,
    source_id: options.sourceId,
    sha256: sha,
    time_base: TIME_BASE,
    start_pts: 0,
    end_pts: endPts,
    start_us: 0,
    end_us: options.durationUs,
    end_pts_clamped: false,
    keyframes: [],
    sound: {
      state: options.audioState,
      evidence: "TEST",
      active_seconds: null,
      peak_milli_lufs: null,
    },
    transcript: {
      state: hasAudio ? "empty" : "no_audio_stream",
      reason: null,
      model_size: null,
      language: null,
      segments: [],
    },
    rights: {
      state: options.rightsState,
      source_label: null,
      license_label: null,
      evidence_path: null,
      evidence_sha256: null,
    },
    people_action: "UNKNOWN",
    sharpness: "UNKNOWN",
    uncertain_intervals: [],
    confidence: { level: "high", basis: ["TEST"] },
  };
  return {
    source_id: options.sourceId,
    sha256: sha,
    status: "indexed",
    root: "/virtual/root",
    relative_path: options.relativePath,
    bytes: 1024,
    origin: { label: options.originLabel, evidence_path: null, evidence_sha256: null, note: null },
    duplicates: [],
    verified_unchanged: true,
    probe,
    error: null,
    audio: {
      stream_count: hasAudio ? 1 : 0,
      codec: hasAudio ? "aac" : null,
      sample_rate: hasAudio ? 48000 : null,
      channels: hasAudio ? 2 : null,
      state: options.audioState,
      evidence: "TEST",
      active_seconds: null,
      peak_milli_lufs: null,
      threshold_milli_lufs: null,
    },
    transcript: {
      state: hasAudio ? "empty" : "no_audio_stream",
      reason: null,
      model_size: null,
      language: null,
      segments: [],
    },
    rights: {
      state: options.rightsState,
      source_label: null,
      license_label: null,
      evidence_path: null,
      evidence_sha256: null,
    },
    segments: [segment],
    gaps: [],
  };
}

function makeIndex(sources: readonly SourceRecord[]): SegmentIndex {
  return {
    schema: "narralens.segment-index@1",
    runner_version: "1",
    upstream: { pinned_sha: "test", observed_sha: "test", tool_file_digests: {} },
    lock: { kind: "test", detail: "test" },
    roots: ["/virtual/root"],
    sources,
    skipped: [],
    gaps: [],
  };
}

function grant(source: SourceRecord, allowsNonReal = true): SourceAuthorization {
  return {
    source_id: source.source_id,
    sha256: source.sha256,
    scope: "edit-selection",
    granted_by: "TEST",
    evidence_path: "tests/host/creative/edit-proposal.test.ts",
    evidence_sha256: sha256Hex("test-grant"),
    note: null,
    allows_non_real_material: allowsNonReal,
  };
}

function plan(
  candidateId: string,
  variant: CandidatePlan["variant"],
  shotCount: number,
  strategyKind: CandidatePlan["strategy_kind"],
  narration = false,
  audioOverrides: CandidatePlan["audio_overrides"] = [],
): CandidatePlan {
  return {
    candidate_id: candidateId,
    variant,
    title: candidateId + " 候选",
    strategy_kind: strategyKind,
    strategy_rationale: "测试用策略依据",
    summary: "测试用摘要",
    shot_count: shotCount,
    narration,
    audio_overrides: audioOverrides,
  };
}

const SOURCE_A = makeSource({
  sourceId: "src_a",
  relativePath: "a.mp4",
  durationUs: 10_000_000,
  audioState: "no_audio_stream",
  originLabel: "TEST_FIXTURE",
  rightsState: "UNKNOWN",
});
const SOURCE_B = makeSource({
  sourceId: "src_b",
  relativePath: "b.mp4",
  durationUs: 10_000_000,
  audioState: "audible",
  originLabel: "TEST_FIXTURE",
  rightsState: "UNKNOWN",
});
const SOURCE_C = makeSource({
  sourceId: "src_c",
  relativePath: "c.mp4",
  durationUs: 10_000_000,
  audioState: "audible",
  originLabel: "TEST_FIXTURE",
  rightsState: "UNKNOWN",
});

function baseRequest(overrides: Partial<EditProposalRequest> = {}): EditProposalRequest {
  return {
    index: makeIndex([SOURCE_A, SOURCE_B]),
    goal: "用已授权素材讲清一件事",
    budget_us: 4_000_000,
    authorizations: [grant(SOURCE_A), grant(SOURCE_B)],
    must_keep: [],
    forbidden: [],
    beats: [],
    transcripts: [],
    plans: [plan("compact", "compact", 1, "chronology"), plan("full", "full", 2, "evidence-led")],
    audio_references: [],
    ...overrides,
  };
}

function context(overrides: Partial<RangeValidationContext> = {}): RangeValidationContext {
  return {
    index: makeIndex([SOURCE_A, SOURCE_B]),
    authorizations: [grant(SOURCE_A), grant(SOURCE_B)],
    forbidden: [],
    transcripts: [],
    ...overrides,
  };
}

function syntheticOverlay(source: SourceRecord, label = "SYNTHETIC_TRANSCRIPT 测试夹具"): TranscriptOverlay {
  return {
    source_id: source.source_id,
    sha256: source.sha256,
    provenance: "SYNTHETIC_TRANSCRIPT",
    label,
    evidence_path: null,
    evidence_sha256: null,
    language: "zh",
    segments: [
      {
        segment_id: "t1",
        start_us: 0,
        end_us: 2_000_000,
        text: "我不建议这样做",
        speaker_id: "s1",
        introduces: [],
        mentions: [],
        causal_link: null,
      },
      {
        segment_id: "t2",
        start_us: 2_000_000,
        end_us: 4_000_000,
        text: "因为会出问题",
        speaker_id: "s1",
        introduces: [],
        mentions: [],
        causal_link: null,
      },
      {
        segment_id: "t3",
        start_us: 4_000_000,
        end_us: 6_000_000,
        text: "所以我们改用另一套方案",
        speaker_id: "s1",
        introduces: [],
        mentions: [],
        causal_link: null,
      },
      {
        segment_id: "t4",
        start_us: 6_000_000,
        end_us: 8_000_000,
        text: "我是李工",
        speaker_id: "s2",
        introduces: ["李工"],
        mentions: [],
        causal_link: null,
      },
      {
        segment_id: "t5",
        start_us: 8_000_000,
        end_us: 10_000_000,
        text: "李工负责这一段",
        speaker_id: "s2",
        introduces: [],
        mentions: ["李工"],
        causal_link: null,
      },
    ],
  };
}

function transcriptRequest(
  mustKeep: EditProposalRequest["must_keep"],
  shotCount: number,
): EditProposalRequest {
  return {
    index: makeIndex([SOURCE_C]),
    goal: "保留原话的保护规则",
    budget_us: 10_000_000,
    authorizations: [grant(SOURCE_C)],
    must_keep: mustKeep,
    forbidden: [],
    beats: [],
    transcripts: [syntheticOverlay(SOURCE_C)],
    plans: [plan("compact", "compact", shotCount, "chronology")],
    audio_references: [],
  };
}

describe("C02 选段提案", () => {
  it("两种候选可对照，每镜可追源，同一素材可多次取段", () => {
    const result = proposeEditCandidates(baseRequest());
    expect(result.ok).toBe(true);
    expect(result.candidates.length).toBe(2);

    const compact = result.candidates.find((candidate) => candidate.candidate_id === "compact")!;
    const full = result.candidates.find((candidate) => candidate.candidate_id === "full")!;
    expect(compact.shots.length).toBe(1);
    expect(full.shots.length).toBe(2);
    expect(compact.source_frame_total).toBe(120);
    expect(full.source_frame_total).toBe(120);
    expect(compact.material_class).toBe("NON_REAL_FIXTURE");

    for (const candidate of result.candidates) {
      expect(assertNoPlaybackClock(candidate)).toEqual([]);
      for (const shot of candidate.shots) {
        expect(shot.source.source_id.length).toBeGreaterThan(0);
        expect(shot.source.sha256).toMatch(/^[a-f0-9]{64}$/u);
        expect(shot.source.time_base).toBe(TIME_BASE);
        expect(shot.source.end_pts).toBeGreaterThan(shot.source.start_pts);
        expect(shot.source.start_pts % FRAME_PTS).toBe(0);
        expect((shot.source.end_pts - shot.source.start_pts) % FRAME_PTS).toBe(0);
        expect(shot.source.source_frame_count).toBe((shot.source.end_pts - shot.source.start_pts) / FRAME_PTS);
        expect(shot.alternates.length).toBeGreaterThan(0);
        expect(shot.lock.locked).toBe(false);
      }
    }

    const compactShot = compact.shots[0]!;
    const sameSourceAlternate = compactShot.alternates.find(
      (alternate) => alternate.source.source_id === compactShot.source.source_id,
    );
    expect(sameSourceAlternate).toBeDefined();
    expect(sameSourceAlternate!.source.start_pts).not.toBe(compactShot.source.start_pts);

    const left = projectCandidate(compact);
    const right = projectCandidate(full);
    const comparison = compareCandidateStructures(left, right);
    expect(comparison.distinct).toBe(true);
  });

  it("同一素材可在一份候选里多次取段", () => {
    const result = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_A]),
      authorizations: [grant(SOURCE_A)],
      plans: [plan("full", "full", 3, "evidence-led")],
    }));
    expect(result.ok).toBe(true);
    const candidate = result.candidates[0]!;
    expect(candidate.shots.length).toBe(3);
    expect(candidate.distinct_source_ids).toEqual(["src_a"]);
    const starts = candidate.shots.map((shot) => shot.source.start_pts);
    expect(new Set(starts).size).toBe(3);
  });

  it("必留条件进入每个候选并加锁", () => {
    const result = proposeEditCandidates(baseRequest({
      must_keep: [{
        kind: "source_range",
        condition_id: "keep-1",
        source_id: "src_a",
        time_base: TIME_BASE,
        start_pts: 0,
        end_pts: 30_720,
        reason: "必须保留的开场",
      }],
      plans: [plan("compact", "compact", 1, "chronology"), plan("full", "full", 2, "evidence-led")],
    }));
    expect(result.ok).toBe(true);
    for (const candidate of result.candidates) {
      expect(candidate.locks.length).toBe(1);
      const locked = candidate.shots[0]!;
      expect(locked.lock.locked).toBe(true);
      expect(locked.lock.condition_id).toBe("keep-1");
      expect(locked.source.source_id).toBe("src_a");
      expect(locked.source.end_pts).toBe(30_720);
    }
  });

  it("越界区间被拒绝并给可恢复原因", () => {
    const rejections = validateProposedRange(context(), {
      source_id: "src_a",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 999_999,
    });
    expect(rejections.map((entry) => entry.code)).toContain("OUT_OF_RANGE");
    expect(rejections[0]!.recoverable).toBe(true);
    expect(rejections[0]!.recovery.length).toBeGreaterThan(0);
  });

  it("未对齐帧网格与 time_base 不符被拒绝", () => {
    const unaligned = validateProposedRange(context(), {
      source_id: "src_a",
      time_base: TIME_BASE,
      start_pts: 100,
      end_pts: 30_720,
    });
    expect(unaligned.map((entry) => entry.code)).toContain("RANGE_NOT_FRAME_ALIGNED");

    const wrongBase = validateProposedRange(context(), {
      source_id: "src_a",
      time_base: "1/1000",
      start_pts: 0,
      end_pts: 30_720,
    });
    expect(wrongBase.map((entry) => entry.code)).toContain("TIME_BASE_MISMATCH");
  });

  it("禁用源、禁用片段与禁用区间被拒绝", () => {
    const forbiddenSource = validateProposedRange(context({
      forbidden: [{ kind: "source", condition_id: "f1", source_id: "src_a", reason: "客户要求排除" }],
    }), { source_id: "src_a", time_base: TIME_BASE, start_pts: 0, end_pts: 30_720 });
    expect(forbiddenSource.map((entry) => entry.code)).toContain("FORBIDDEN_SOURCE");

    const segmentId = SOURCE_A.segments[0]!.segment_id;
    const forbiddenSegment = validateProposedRange(context({
      forbidden: [{ kind: "segment", condition_id: "f2", segment_id: segmentId, reason: "画面不可用" }],
    }), { source_id: "src_a", time_base: TIME_BASE, start_pts: 0, end_pts: 30_720 });
    expect(forbiddenSegment.map((entry) => entry.code)).toContain("FORBIDDEN_SEGMENT");

    const forbiddenRange = validateProposedRange(context({
      forbidden: [{
        kind: "source_range",
        condition_id: "f3",
        source_id: "src_a",
        time_base: TIME_BASE,
        start_pts: 10_240,
        end_pts: 20_480,
        reason: "含隐私画面",
      }],
    }), { source_id: "src_a", time_base: TIME_BASE, start_pts: 0, end_pts: 30_720 });
    expect(forbiddenRange.map((entry) => entry.code)).toContain("FORBIDDEN_RANGE");
  });

  it("权利为 UNKNOWN 的素材不得被当作已授权引用", () => {
    const rejections = validateProposedRange(context({ authorizations: [] }), {
      source_id: "src_a",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 30_720,
    });
    expect(rejections.map((entry) => entry.code)).toContain("RIGHTS_UNKNOWN_NOT_AUTHORIZED");

    const result = proposeEditCandidates(baseRequest({
      must_keep: [{
        kind: "source_range",
        condition_id: "keep-unauthorized",
        source_id: "src_a",
        time_base: TIME_BASE,
        start_pts: 0,
        end_pts: 30_720,
        reason: "测试无授权引用",
      }],
      authorizations: [grant(SOURCE_B)],
    }));
    expect(result.ok).toBe(false);
    expect(result.candidates.length).toBe(0);
    expect(result.rejections.map((entry) => entry.code)).toContain("RIGHTS_UNKNOWN_NOT_AUTHORIZED");
  });

  it("授权记录与源摘要不一致时拒绝", () => {
    const stale = grant(SOURCE_A);
    const rejections = validateProposedRange(context({
      authorizations: [{ ...stale, sha256: sha256Hex("other") }],
    }), { source_id: "src_a", time_base: TIME_BASE, start_pts: 0, end_pts: 30_720 });
    expect(rejections.map((entry) => entry.code)).toContain("AUTHORIZATION_DIGEST_MISMATCH");
  });

  it("派生夹具不得冒充实片", () => {
    const derived = makeSource({
      sourceId: "src_derived",
      relativePath: "derived.mp4",
      durationUs: 10_000_000,
      audioState: "no_audio_stream",
      originLabel: "DERIVED_FIXTURE",
      rightsState: "UNKNOWN",
    });
    const rejections = validateProposedRange({
      index: makeIndex([derived]),
      authorizations: [grant(derived, false)],
      forbidden: [],
      transcripts: [],
    }, { source_id: "src_derived", time_base: TIME_BASE, start_pts: 0, end_pts: 30_720 });
    expect(rejections.map((entry) => entry.code)).toContain("NON_REAL_MATERIAL_NOT_ALLOWED");
  });

  it("候选不承载播放时钟", () => {
    expect(assertNoPlaybackClock({ shots: [{ output_start_frame: 0 }] })).toEqual(["shots[0].output_start_frame"]);
    expect(assertNoPlaybackClock({ timeline_position: 3 })).toEqual(["timeline_position"]);
    expect(assertNoPlaybackClock({ shots: [{ source: { start_pts: 0, end_pts: 512, duration_frames: 1 } }] }))
      .toEqual(["shots[0].source.duration_frames"]);

    const result = proposeEditCandidates(baseRequest());
    for (const candidate of result.candidates) {
      expect(assertNoPlaybackClock(candidate)).toEqual([]);
    }
  });

  it("旁白不得隐式覆盖 keep", () => {
    const result = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_B]),
      authorizations: [grant(SOURCE_B)],
      plans: [plan("compact", "compact", 1, "chronology", true)],
    }));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("NARRATION_OVER_KEEP");
  });

  it("无音轨源不得声明 keep 或 duck", () => {
    const result = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_A]),
      authorizations: [grant(SOURCE_A)],
      plans: [plan("compact", "compact", 1, "chronology", false, [
        { shot_id: "compact-shot-1", source_audio: "keep", reason: "测试覆盖" },
      ])],
    }));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("AUDIO_INTENT_UNSUPPORTED");
  });

  it("有音轨且无旁白时保留原声，无音轨时静音", () => {
    const result = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_A, SOURCE_B]),
      plans: [plan("compact", "compact", 2, "chronology")],
    }));
    expect(result.ok).toBe(true);
    const intents = result.candidates[0]!.shots.map((shot) => [shot.source.source_id, shot.audio_intent.source_audio]);
    expect(intents).toEqual([["src_a", "mute"], ["src_b", "keep"]]);
  });

  it("字幕只输出锚点意图", () => {
    const result = proposeEditCandidates(baseRequest());
    for (const candidate of result.candidates) {
      for (const shot of candidate.shots) {
        expect(shot.caption_intent.anchor).toBe("none");
        expect(Object.keys(shot.caption_intent)).toEqual(["anchor", "note"]);
      }
    }
  });

  it("缺镜与未满足节拍列入空缺", () => {
    const shortfall = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_A]),
      authorizations: [grant(SOURCE_A)],
      budget_us: 30_000_000,
      plans: [plan("compact", "compact", 1, "chronology")],
    }));
    expect(shortfall.ok).toBe(true);
    expect(shortfall.candidates[0]!.shots_complete).toBe(false);
    expect(shortfall.candidates[0]!.gaps.map((entry) => entry.code)).toContain("MATERIAL_SHORTFALL");

    const beat = proposeEditCandidates(baseRequest({
      beats: [{ beat_id: "beat-1", intent: "口播原话", requires_transcript: true }],
    }));
    expect(beat.ok).toBe(true);
    expect(beat.gaps.map((entry) => entry.code)).toContain("BEAT_UNSATISFIED");
  });

  it("合成转写必须标注，真实转写必须有证据，覆盖层必须绑定源摘要", () => {
    const unlabeled = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_C]),
      authorizations: [grant(SOURCE_C)],
      transcripts: [syntheticOverlay(SOURCE_C, "未标注夹具")],
      plans: [plan("compact", "compact", 1, "chronology")],
    }));
    expect(unlabeled.ok).toBe(false);
    expect(unlabeled.rejections.map((entry) => entry.code)).toContain("TRANSCRIPT_OVERLAY_INVALID");

    const realWithoutEvidence = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_C]),
      authorizations: [grant(SOURCE_C)],
      transcripts: [{ ...syntheticOverlay(SOURCE_C), provenance: "REAL_TRANSCRIPT" }],
      plans: [plan("compact", "compact", 1, "chronology")],
    }));
    expect(realWithoutEvidence.ok).toBe(false);
    expect(realWithoutEvidence.rejections.map((entry) => entry.code)).toContain("TRANSCRIPT_OVERLAY_INVALID");

    const mismatched = proposeEditCandidates(baseRequest({
      index: makeIndex([SOURCE_C]),
      authorizations: [grant(SOURCE_C)],
      transcripts: [{ ...syntheticOverlay(SOURCE_C), sha256: sha256Hex("other") }],
      plans: [plan("compact", "compact", 1, "chronology")],
    }));
    expect(mismatched.ok).toBe(false);
    expect(mismatched.rejections.map((entry) => entry.code)).toContain("TRANSCRIPT_SOURCE_MISMATCH");
  });

  it("转写句被切断时拒绝", () => {
    const result = proposeEditCandidates(transcriptRequest([{
      kind: "source_range",
      condition_id: "split",
      source_id: "src_c",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 15_360,
      reason: "切断第一句",
    }], 1));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("TRANSCRIPT_SENTENCE_SPLIT");
  });

  it("否定组被拆开时拒绝", () => {
    const result = proposeEditCandidates(transcriptRequest([{
      kind: "source_range",
      condition_id: "negation",
      source_id: "src_c",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 30_720,
      reason: "只留否定句",
    }], 1));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("NEGATION_GROUP_SPLIT");
  });

  it("因果对被拆开时拒绝", () => {
    const result = proposeEditCandidates(transcriptRequest([{
      kind: "source_range",
      condition_id: "causal",
      source_id: "src_c",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 61_440,
      reason: "保留因不保留果",
    }], 1));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("CAUSAL_PAIR_SPLIT");
  });

  it("因果顺序颠倒时拒绝", () => {
    const result = proposeEditCandidates(transcriptRequest([
      {
        kind: "source_range",
        condition_id: "effect-first",
        source_id: "src_c",
        time_base: TIME_BASE,
        start_pts: 61_440,
        end_pts: 92_160,
        reason: "先放果",
      },
      {
        kind: "source_range",
        condition_id: "cause-later",
        source_id: "src_c",
        time_base: TIME_BASE,
        start_pts: 0,
        end_pts: 61_440,
        reason: "后放因",
      },
    ], 2));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("CAUSAL_ORDER_VIOLATED");
  });

  it("人物身份锚点缺失时拒绝", () => {
    const result = proposeEditCandidates(transcriptRequest([{
      kind: "source_range",
      condition_id: "identity",
      source_id: "src_c",
      time_base: TIME_BASE,
      start_pts: 122_880,
      end_pts: 153_600,
      reason: "只留提到人物的句子",
    }], 1));
    expect(result.ok).toBe(false);
    expect(result.rejections.map((entry) => entry.code)).toContain("IDENTITY_ANCHOR_MISSING");
  });

  it("带转写的源只接受整句显式选段，并输出字幕锚点意图", () => {
    const result = proposeEditCandidates(transcriptRequest([{
      kind: "source_range",
      condition_id: "whole",
      source_id: "src_c",
      time_base: TIME_BASE,
      start_pts: 0,
      end_pts: 92_160,
      reason: "整段保留否定与因果",
    }], 1));
    expect(result.ok).toBe(true);
    const shot = result.candidates[0]!.shots[0]!;
    expect(shot.caption_intent.anchor).toBe("source_transcript");
    expect(shot.transcript_protection.state).toBe("VERIFIED_SYNTHETIC");
    expect(shot.transcript_protection.covered_segment_ids).toEqual(["t1", "t2", "t3"]);
  });

  it("伪造索引被拒绝", () => {
    expect(parseSegmentIndex({ schema: "narralens.segment-index@1" }).ok).toBe(false);
    expect(parseSegmentIndex({ schema: "other", sources: [] }).ok).toBe(false);
    expect(parseSegmentIndex(makeIndex([SOURCE_A])).ok).toBe(true);
  });
});

describe("C02 候选对照（复用既有提案比较服务）", () => {
  const adapter = new ProposalComparisonAdapter("/virtual/staging");
  const audit = {
    stdout_sha256: sha256Hex("nl017-test"),
    model_names: [],
    total_cost_usd: null,
    duration_ms: null,
    num_turns: null,
    service_tier: null,
  };

  it("只有两个候选时，既有服务要求三个提案，拒绝并给可恢复原因", () => {
    const result = proposeEditCandidates(baseRequest());
    const comparison = buildCandidateComparison(adapter, {
      candidates: result.candidates,
      project_id: "nl017_test",
      base_revision: 0,
      intent: "用已授权素材讲清一件事",
      preserve: ["duration"],
      generation_audit: audit,
      now: new Date("2026-12-18T00:00:00.000Z"),
    });
    expect(comparison.ok).toBe(false);
    expect(comparison.comparison).toBeNull();
    expect(comparison.rejections.map((entry) => entry.code)).toContain("COMPARISON_REQUIRES_THREE_PROPOSALS");
    expect(comparison.structure_comparisons[0]!.distinct).toBe(true);
  });

  it("三个等总帧候选通过既有比较服务", () => {
    const result = proposeEditCandidates(baseRequest({
      plans: [
        plan("compact", "compact", 1, "chronology"),
        plan("full", "full", 2, "evidence-led"),
        plan("alternate", "alternate", 3, "contrast"),
      ],
    }));
    expect(result.ok).toBe(true);
    expect(result.candidates.map((candidate) => candidate.source_frame_total)).toEqual([120, 120, 120]);

    const comparison = buildCandidateComparison(adapter, {
      candidates: result.candidates,
      project_id: "nl017_test",
      base_revision: 0,
      intent: "用已授权素材讲清一件事",
      preserve: ["duration"],
      generation_audit: audit,
      now: new Date("2026-12-18T00:00:00.000Z"),
    });
    expect(comparison.ok).toBe(true);
    expect(comparison.comparison).not.toBeNull();
    expect(comparison.comparison!.proposal_count).toBe(3);
    expect(comparison.comparison!.selection.end_frame_exclusive).toBe(120);
    expect(comparison.comparison!.proposals.map((proposal) => proposal.strategy.kind))
      .toEqual(["chronology", "evidence-led", "contrast"]);
  });

  it("总帧数不一致时拒绝，不缩放时长", () => {
    const result = proposeEditCandidates(baseRequest({
      budget_us: 7_000_000,
      plans: [
        plan("compact", "compact", 1, "chronology"),
        plan("full", "full", 2, "evidence-led"),
        plan("alternate", "alternate", 4, "contrast"),
      ],
    }));
    expect(result.ok).toBe(true);
    expect(result.candidates.map((candidate) => candidate.source_frame_total)).toEqual([210, 210, 212]);

    const comparison = buildCandidateComparison(adapter, {
      candidates: result.candidates,
      project_id: "nl017_test",
      base_revision: 0,
      intent: "用已授权素材讲清一件事",
      preserve: ["duration"],
      generation_audit: audit,
      now: new Date("2026-12-18T00:00:00.000Z"),
    });
    expect(comparison.ok).toBe(false);
    expect(comparison.rejections.map((entry) => entry.code)).toContain("COMPARISON_TOTAL_MISMATCH");
  });
});
