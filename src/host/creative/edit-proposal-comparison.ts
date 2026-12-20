/**
 * C02 · 候选对照：把 C02 候选投影到既有提案比较服务。
 *
 * 本文件不新建比较服务。结构判别复用 src/adapters/openmontage/proposal-comparison-adapter.ts
 * 导出的 proposalStructureSignature；持久对照复用同一个 ProposalComparisonAdapter 的
 * build / save / receiptJson。既有服务的语义一条都不改。
 *
 * 既有服务的两条硬约束必须如实面对，不得绕过：
 *   - 一次比较要 3 到 6 个提案（契约 minItems/maxItems）；
 *   - 每个提案的 duration_frames 之和必须恰好覆盖同一个 selection 帧区间。
 *
 * 因此：
 *   - 只有两个候选时，既有服务会拒绝。本模块不伪造第三个提案，而是把拒绝原样返回，
 *     由调用方决定是否再提供一个备选整体方案。
 *   - 投影里的 duration_frames 是源侧帧数（源 PTS 半开区间按源帧网格换算），
 *     只用于喂既有服务；C02 候选本身不承载播放时钟，输出帧换算在 NL-018 实施。
 *   - 投影的 selection 是比较信封，不是工程时间线，也不写入任何正式工程。
 */

import {
  ProposalComparisonAdapter,
  proposalStructureSignature,
  type ProposalStructureSignature,
} from "../../adapters/openmontage/proposal-comparison-adapter.js";
import type {
  ProposalComparison,
  ProposalComparisonDraft,
  ProposalComparisonRequest,
  RunnerGenerationAudit,
} from "../../contracts/types.js";
import type { EditProposalCandidate, ProposalRejection } from "./edit-proposal.js";

type DraftProposal = ProposalComparisonDraft["proposals"][number];

export const COMPARISON_SELECTION_SHOT_ID = "shot-nl017-candidates";

export interface CandidateProjection {
  readonly candidate_id: string;
  readonly proposal: DraftProposal;
  readonly signature: ProposalStructureSignature;
  readonly source_frame_total: number;
  readonly total_source_us: number;
}

export interface StructureComparison {
  readonly distinct: boolean;
  readonly detail: string;
  readonly left: ProposalStructureSignature;
  readonly right: ProposalStructureSignature;
}

function rejection(code: string, detail: string, recovery: string): ProposalRejection {
  return {
    code,
    detail,
    recoverable: true,
    recovery,
    source_id: null,
    segment_id: null,
    shot_id: null,
  };
}

function shotIntent(candidate: EditProposalCandidate, shotIndex: number): string {
  const shot = candidate.shots[shotIndex]!;
  const text = "源 " + shot.source.source_id
    + " [" + shot.source.start_pts + ", " + shot.source.end_pts + ") time_base " + shot.source.time_base
    + "；角色 " + shot.role
    + "；source_audio=" + shot.audio_intent.source_audio
    + "；字幕锚点=" + shot.caption_intent.anchor;
  return text.length <= 500 ? text : text.slice(0, 500);
}

/**
 * 把一个候选投影成既有比较服务的提案形状。
 *
 * assets_needed 留空：所有镜都指向已索引的源，没有新素材需求。
 * source_refs 留空：既有服务在没有受信来源清单时要求为空，溯源留在 C02 候选里。
 */
export function projectCandidateToDraftProposal(candidate: EditProposalCandidate): DraftProposal {
  return {
    option_key: candidate.candidate_id,
    title: candidate.title,
    strategy: { kind: candidate.strategy.kind, rationale: candidate.strategy.rationale },
    summary: candidate.summary,
    segments: candidate.shots.map((shot, index) => ({
      segment_id: shot.shot_id,
      duration_frames: shot.source.source_frame_count,
      role: shot.role,
      intent: shotIntent(candidate, index),
      asset_requirement_ids: [],
    })),
    assets_needed: [],
    source_refs: [],
    requires_materialization: true,
    renderable: false,
  };
}

export function projectCandidate(candidate: EditProposalCandidate): CandidateProjection {
  const proposal = projectCandidateToDraftProposal(candidate);
  return {
    candidate_id: candidate.candidate_id,
    proposal,
    signature: proposalStructureSignature(proposal),
    source_frame_total: candidate.source_frame_total,
    total_source_us: candidate.total_source_us,
  };
}

/**
 * 两个候选的结构判别。
 *
 * 判别规则沿用既有服务的口径：段数、角色序列与归一化时长完全相同即视为结构相同。
 * 权威门仍在 ProposalComparisonAdapter.build 的 validateDraftSemantics 里。
 */
export function compareCandidateStructures(
  left: CandidateProjection,
  right: CandidateProjection,
): StructureComparison {
  const same = left.signature.segment_count === right.signature.segment_count
    && left.signature.roles.length === right.signature.roles.length
    && left.signature.roles.every((role, index) => role === right.signature.roles[index])
    && left.signature.normalized_durations.length === right.signature.normalized_durations.length
    && left.signature.normalized_durations.every((value, index) => value === right.signature.normalized_durations[index]);
  return {
    distinct: !same,
    detail: same
      ? "候选 " + left.candidate_id + " 与 " + right.candidate_id + " 结构相同（段数、角色、归一化时长一致）"
      : "候选 " + left.candidate_id + " 与 " + right.candidate_id + " 结构不同",
    left: left.signature,
    right: right.signature,
  };
}

export interface BuildCandidateComparisonOptions {
  readonly candidates: readonly EditProposalCandidate[];
  readonly project_id: string;
  readonly base_revision: number;
  readonly intent: string;
  readonly preserve: ReadonlyArray<"narration" | "duration">;
  readonly generation_audit: RunnerGenerationAudit;
  readonly now?: Date;
}

export interface CandidateComparisonResult {
  readonly ok: boolean;
  readonly comparison: ProposalComparison | null;
  readonly projections: readonly CandidateProjection[];
  readonly structure_comparisons: readonly StructureComparison[];
  readonly rejections: readonly ProposalRejection[];
}

/**
 * 用既有 ProposalComparisonAdapter 生成对照。
 *
 * 前置检查只判断能否交给既有服务，不替代它的校验：提案数量、总帧数一致性、
 * 候选是否填满预算。任一不满足即返回拒绝，不伪造提案、不缩放时长、不改写既有服务的语义。
 */
export function buildCandidateComparison(
  adapter: ProposalComparisonAdapter,
  options: BuildCandidateComparisonOptions,
): CandidateComparisonResult {
  const rejections: ProposalRejection[] = [];
  const projections = options.candidates.map((candidate) => projectCandidate(candidate));

  const structureComparisons: StructureComparison[] = [];
  for (let left = 0; left < projections.length; left += 1) {
    for (let right = left + 1; right < projections.length; right += 1) {
      structureComparisons.push(compareCandidateStructures(projections[left]!, projections[right]!));
    }
  }

  if (options.candidates.length < 3) {
    rejections.push(rejection(
      "COMPARISON_REQUIRES_THREE_PROPOSALS",
      "既有提案比较服务要求 3 到 6 个提案，当前只有 " + options.candidates.length + " 个候选",
      "再提供一个备选整体方案（同一素材池、同一预算）后重试；不得伪造提案或绕过既有服务。",
    ));
  }
  if (options.candidates.length > 6) {
    rejections.push(rejection(
      "COMPARISON_TOO_MANY_PROPOSALS",
      "既有提案比较服务最多接受 6 个提案，当前有 " + options.candidates.length + " 个候选",
      "减少候选数量后重试。",
    ));
  }

  const totals = new Set(options.candidates.map((candidate) => candidate.source_frame_total));
  if (totals.size > 1) {
    rejections.push(rejection(
      "COMPARISON_TOTAL_MISMATCH",
      "候选的源帧合计不一致：" + options.candidates.map((candidate) => candidate.candidate_id + "=" + candidate.source_frame_total).join(", "),
      "既有服务要求所有提案覆盖同一帧区间；调整预算或镜数使各候选总帧数一致，不得缩放时长。",
    ));
  }

  for (const candidate of options.candidates) {
    if (!candidate.shots_complete) {
      rejections.push(rejection(
        "COMPARISON_CANDIDATE_INCOMPLETE",
        "候选 " + candidate.candidate_id + " 没有填满计划镜数，缺镜见该候选的 gaps",
        "补齐素材后再生成对照；缺镜候选不得进入比较信封。",
      ));
    }
    if (candidate.title.length > 80) {
      rejections.push(rejection(
        "COMPARISON_TITLE_TOO_LONG",
        "候选 " + candidate.candidate_id + " 的标题超过既有契约的 80 字符上限",
        "缩短标题后重试。",
      ));
    }
    if (candidate.summary.length > 600) {
      rejections.push(rejection(
        "COMPARISON_SUMMARY_TOO_LONG",
        "候选 " + candidate.candidate_id + " 的摘要超过既有契约的 600 字符上限",
        "缩短摘要后重试。",
      ));
    }
  }

  if (rejections.length > 0) {
    return { ok: false, comparison: null, projections, structure_comparisons: structureComparisons, rejections };
  }

  const totalFrames = options.candidates[0]!.source_frame_total;
  const request: ProposalComparisonRequest = {
    base_revision: options.base_revision,
    selection: {
      shot_id: COMPARISON_SELECTION_SHOT_ID,
      start_frame: 0,
      end_frame_exclusive: totalFrames,
    },
    intent: options.intent,
    preserve: [...options.preserve],
    proposal_count: options.candidates.length,
  };

  const draft: ProposalComparisonDraft = {
    schema_version: "1.0",
    kind: "narralens.proposal_comparison_draft",
    proposals: projections.map((projection) => projection.proposal),
  };

  try {
    const comparison = adapter.build(draft, options.project_id, request, options.generation_audit, options.now ?? new Date());
    return { ok: true, comparison, projections, structure_comparisons: structureComparisons, rejections };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      comparison: null,
      projections,
      structure_comparisons: structureComparisons,
      rejections: [rejection(
        "COMPARISON_REFUSED_BY_EXISTING_SERVICE",
        "既有提案比较服务拒绝了本次对照：" + message,
        "按既有服务的拒绝原因修正候选后重试；不得另建比较服务绕过。",
      )],
    };
  }
}

/** 用既有适配器落盘并取回持久回执字节。 */
export async function publishCandidateComparison(
  adapter: ProposalComparisonAdapter,
  comparison: ProposalComparison,
): Promise<{ readonly receipt_json: string; readonly receipt_bytes: number }> {
  await adapter.save(comparison);
  const receiptJson = adapter.receiptJson(comparison);
  return { receipt_json: receiptJson, receipt_bytes: Buffer.byteLength(receiptJson, "utf8") };
}
