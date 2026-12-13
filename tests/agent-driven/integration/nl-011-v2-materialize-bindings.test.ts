/**
 * NL-011 · the isolated v2 acceptance · the bindings of the materialization.
 *
 * The round of candidate g reached the materialization and it failed there: the Host
 * answered `INTERNAL_ERROR`, and the row it left behind carried the reason
 *
 *   "A native plan needs one clip per segment and at least two segments; a single clip
 *    is a flattened composite"
 *
 * Two facts of that failure are the Host's own and must not change:
 *
 * - a native plan carries ONE CLIP PER SEGMENT, so a proposal with a single segment
 *   cannot be materialized at all (the retired D4.2 composite shape);
 * - production's `BindingService` refuses a request whose bindings do not correspond to
 *   the proposal's segments one to one.
 *
 * What was wrong was the DRIVER: it bound only `proposal.segments[0]` and took the first
 * proposal of the comparison, which was the single-segment one. These cases are the
 * control of that seam:
 *
 * - the green case goes through production's own `BindingService` and `NativePlanBuilder`,
 *   so the bindings the driver builds now are proved to become a native plan;
 * - the red twin is what the round of candidate g built, and it fails with the Host's own
 *   reasons — not with an assertion written here.
 *
 * WHAT THESE CASES DO NOT CLAIM: the proposal's `asset_requirement_ids` are NOT matched
 * against the assets. The comparison this fixture carries names no requirement at all
 * (`asset_requirement_ids: []`), and neither production's `BindingService` nor its
 * `NativePlanBuilder` looks at them — the asset is the one the round's own resolver
 * picks. The semantic requirement-to-asset matching is therefore NOT VERIFIED and is out
 * of this seam: no case here may be read as evidence that a segment's requirement was met.
 */
import { expect, it } from "vitest";
import { BindingService, type BindingResult } from "../../../src/host/materialize/binding-service.js";
import { NativePlanBuilder } from "../../../src/host/materialize/native-plan-builder.js";
import type { AssetInventory, AssetInventoryPort } from "../../../src/host/projects/asset-inventory-port.js";
import type { ProjectResolver } from "../../../src/host/projects/project-resolver.js";
import type { ProposalComparison } from "../../../src/contracts/types.js";
import type { NativePlanV1 } from "../../../src/contracts/wave2-types.js";
import {
  buildSegmentBindings, chooseMaterializableProposal,
  type MaterializationProposal, type SegmentBindingRequest,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.js";

/**
 * The comparison candidate h2 really carries, read back from the candidate's OWN ledger
 * (`round7-evidence/h2-candidate-readback.txt`): three proposals over a 300-frame shot —
 * ONE segment of 300 frames, TWO of 150, THREE of 100. The proposal ids are the ones the
 * runner really named them with, and the segments carry no requirement at all
 * (`asset_requirement_ids: []`) — see the scope note at the top of this file.
 *
 * Its `project_id` is the CLASSIC source project: the comparison is produced against the
 * classic project and the migration carries it over to the target.
 */
const COMPARISON_ID = "comparison_242ffad3_d6dc_4f5f_9806_6998370a38e9";
const PROPOSAL_IDS = {
  one: "proposal_242ffad3_d6dc_4f5f_9806_6998370a38e9_1",
  two: "proposal_242ffad3_d6dc_4f5f_9806_6998370a38e9_2",
  three: "proposal_242ffad3_d6dc_4f5f_9806_6998370a38e9_3",
};
const COMPARISON: ProposalComparison = {
  schema_version: "1.0",
  kind: "narralens.proposal_comparison",
  comparison_id: COMPARISON_ID,
  project_id: "d1-30s",
  base_revision: 2,
  selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 300 },
  intent_sha256: "88a2f32c002391dae36d63a8571658b7f844a7f11a0dd2a3c4734c1fbf10d8cb",
  preserve: ["narration"],
  proposal_count: 3,
  proposals: [
    {
      proposal_id: PROPOSAL_IDS.one,
      title: "测试方案 1",
      strategy: { kind: "chronology", rationale: "采用第 1 种叙事结构" },
      summary: "针对意图“为 d1-30s 的第一个镜头提出三种剪辑方案”的真实结构化候选",
      segments: [{ segment_id: "segment_1_1", duration_frames: 300, role: "anchor",
        intent: "第 1 段视觉意图", asset_requirement_ids: [] }],
      assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
      materialization_cost: { status: "unknown", currency: null, amount: null },
    },
    {
      proposal_id: PROPOSAL_IDS.two,
      title: "测试方案 2",
      strategy: { kind: "contrast", rationale: "采用第 2 种叙事结构" },
      summary: "针对意图“为 d1-30s 的第一个镜头提出三种剪辑方案”的真实结构化候选",
      segments: [
        { segment_id: "segment_2_1", duration_frames: 150, role: "anchor",
          intent: "第 1 段视觉意图", asset_requirement_ids: [] },
        { segment_id: "segment_2_2", duration_frames: 150, role: "context",
          intent: "第 2 段视觉意图", asset_requirement_ids: [] },
      ],
      assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
      materialization_cost: { status: "unknown", currency: null, amount: null },
    },
    {
      proposal_id: PROPOSAL_IDS.three,
      title: "测试方案 3",
      strategy: { kind: "evidence-led", rationale: "采用第 3 种叙事结构" },
      summary: "针对意图“为 d1-30s 的第一个镜头提出三种剪辑方案”的真实结构化候选",
      segments: [
        { segment_id: "segment_3_1", duration_frames: 100, role: "anchor",
          intent: "第 1 段视觉意图", asset_requirement_ids: [] },
        { segment_id: "segment_3_2", duration_frames: 100, role: "context",
          intent: "第 2 段视觉意图", asset_requirement_ids: [] },
        { segment_id: "segment_3_3", duration_frames: 100, role: "evidence",
          intent: "第 3 段视觉意图", asset_requirement_ids: [] },
      ],
      assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
      materialization_cost: { status: "unknown", currency: null, amount: null },
    },
  ],
  generation_audit: {
    stdout_sha256: "f700fb4d00699ddf8cce70be3f5a4f50a3ea7db2f62866eaabfc2039c90cab9e",
    model_names: ["fake-model"], total_cost_usd: 0.0123,
    duration_ms: 42, num_turns: 1, service_tier: "test",
  },
  created_at: "2026-12-10T03:48:56.309Z",
};

/**
 * The two assets the migration really carried over, read back from the candidate's own
 * ledger (`round7-evidence/h2-candidate-readback.txt`): 300 frames each, both eligible,
 * with the digests and the licences the ledger records.
 *
 * The `inventory_sha256` is a PLACEHOLDER: the inventory is a stub in this file, and
 * nothing in this seam recomputes it — production's own inventory store computes it over
 * the ledger's rows. It is a fixed value here so that the digest under test is stable.
 */
const INVENTORY: AssetInventory = {
  kind: "activated",
  project_id: "of_d1-30s_4179b536",
  store: "migrated_asset_ledger",
  inventory_sha256: "c".repeat(64),
  assets: [
    {
      asset_id: "asset_visual_baseline", sha256: "38cc9e8b7d251b70096f8a355b9823872cff8aedec440074c9d09a2f827db225",
      media_type: "video/mp4",
      duration_frames: 300, source: { kind: "generated", label: "Narralens D1 本地生成测试素材" },
      license: { status: "cleared", label: "项目自生成测试资产", commercial_use: true },
      availability: "available", eligible: true, blocking_reasons: [],
    },
    {
      asset_id: "asset_visual_d4_alt", sha256: "95b24adfd889fac7d63c5f7ead20d76595d63ef47aa5c17c55b5de7e621572aa",
      media_type: "video/mp4",
      duration_frames: 300, source: { kind: "generated", label: "Narralens D4.0 本地生成替代素材" },
      license: { status: "cleared", label: "项目自生成测试资产", commercial_use: true },
      availability: "available", eligible: true, blocking_reasons: [],
    },
  ],
};

/**
 * The refusal production's own binder answers a request whose bindings do not correspond
 * to the proposal's segments one to one.
 *
 * It is the ONE failure this lane catches, and it is caught so that it can be reported by
 * a named assertion instead of travelling out of the test as an uncaught throw. Every
 * other error keeps travelling out untouched, so it cannot be passed off as this one.
 */
const ONE_TO_ONE_REFUSAL = "they must correspond one to one";

function service(inventory: AssetInventory = INVENTORY): BindingService {
  const resolver = {
    resolve: async () => ({ kind: "activated", revision: 1, source_digest: "f".repeat(64),
      control_revision: 0 }),
  } as unknown as ProjectResolver;
  const port = {
    inventory: async () => inventory,
  } as unknown as AssetInventoryPort;
  return new BindingService({
    resolver,
    inventory: port,
    readComparison: async () => COMPARISON,
  });
}

/**
 * The mapping the plan has to carry, clip by clip: which segment it is, which asset it
 * comes from, that asset's digest as the inventory records it, the half-open source span
 * it is cut from and the half-open timeline span it occupies.
 *
 * This is the SHAPE the comparison is made in — the green case compares the plan against
 * the expected mapping with it, and the red case corrupts the plan and shows that the
 * same comparison notices.
 */
function clipMapping(plan: NativePlanV1): unknown[] {
  return plan.clips.map((clip) => ({
    clip_id: clip.clip_id,
    segment_id: clip.segment_id,
    asset_id: clip.asset_id,
    asset_sha256: clip.asset_sha256,
    source: { start_frame: clip.source.start_frame, end_frame_exclusive: clip.source.end_frame_exclusive },
    timeline: { start_frame: clip.timeline.start_frame, end_frame_exclusive: clip.timeline.end_frame_exclusive },
  }));
}

/**
 * The mapping the plan has to have, derived from the proposal, the bindings and the
 * inventory — never from the plan. The timeline is the proposal's own durations, laid
 * out contiguously from the selection's first frame, and the digest is the inventory's
 * digest of the asset the binding names: production's binder reads it from there.
 */
function expectedMapping(proposal: MaterializationProposal, bindings: readonly SegmentBindingRequest[],
  inventory: AssetInventory): unknown[] {
  const assetOf = (assetId: string) => inventory.assets.find((asset) => asset.asset_id === assetId);
  let cursor = COMPARISON.selection.start_frame;
  return proposal.segments.map((segment, index) => {
    const binding = bindings[index]!;
    const timeline = { start_frame: cursor, end_frame_exclusive: cursor + segment.duration_frames };
    cursor = timeline.end_frame_exclusive;
    return {
      clip_id: `clip-${segment.segment_id}`,
      segment_id: segment.segment_id,
      asset_id: binding.asset_id,
      asset_sha256: assetOf(binding.asset_id)!.sha256,
      source: { start_frame: binding.source_start_frame, end_frame_exclusive: binding.source_end_frame_exclusive },
      timeline,
    };
  });
}

it("the round asks for a proposal that can become a native plan", () => {
  // Without a pin: the first proposal with at least two segments, never the single one.
  expect(chooseMaterializableProposal(COMPARISON.proposals, null)?.proposal_id).toBe(PROPOSAL_IDS.two);
  // A pin wins, even when the pinned proposal is the single-segment one: the round does
  // not second-guess an explicit pin.
  expect(chooseMaterializableProposal(COMPARISON.proposals, PROPOSAL_IDS.one)?.proposal_id).toBe(PROPOSAL_IDS.one);
  expect(chooseMaterializableProposal(COMPARISON.proposals, PROPOSAL_IDS.three)?.proposal_id).toBe(PROPOSAL_IDS.three);
});

it("a pin that names a proposal the comparison does not carry refuses, and never substitutes one", () => {
  // The pin is explicit, so the round does not get to choose a different proposal: it
  // refuses, and the refusal names what was pinned and what the comparison carried.
  expect(chooseMaterializableProposal(COMPARISON.proposals, "proposal_absent")).toBeUndefined();
  expect(chooseMaterializableProposal(COMPARISON.proposals, "")).toBeUndefined();
});

it("a pinned single-segment proposal is not replaced by a multi-segment one", () => {
  // The pinned proposal cannot become a native plan — the plan builder refuses a one-clip
  // plan by name — and the round must fail with THAT reason rather than quietly
  // materializing a different proposal than the one that was asked for.
  expect(chooseMaterializableProposal(COMPARISON.proposals, PROPOSAL_IDS.one)?.proposal_id).toBe(PROPOSAL_IDS.one);
  expect(chooseMaterializableProposal(COMPARISON.proposals, PROPOSAL_IDS.one)?.segments).toHaveLength(1);
  // The comparison does carry a proposal that would work — and it is NOT the one chosen.
  expect(COMPARISON.proposals.some((proposal) => proposal.segments.length >= 2)).toBe(true);
});

it("the bindings the driver builds become a native plan on production's own classes", async () => {
  const proposal = chooseMaterializableProposal(COMPARISON.proposals, null)!;
  const bindings = buildSegmentBindings(proposal, INVENTORY.assets)!;
  expect(bindings).toHaveLength(2);
  // Production's own binder accepts them, and returns one bound segment per proposal
  // segment — the one-to-one correspondence the round used to miss.
  const bound = await service().bind({
    projectId: COMPARISON.project_id,
    comparisonId: COMPARISON.comparison_id,
    proposalId: proposal.proposal_id,
    baseRevision: COMPARISON.base_revision,
    requested: bindings.map((entry) => ({ ...entry })),
  });
  expect(bound.bindings).toHaveLength(2);
  expect(bound.total_frames).toBe(300);
  // And the plan builder builds the plan the round of candidate g never reached.
  const plan = new NativePlanBuilder().build(bound);
  expect(plan.clips).toHaveLength(2);
  expect(plan.total_frames).toBe(300);
  expect(plan.plan_sha256).toHaveLength(64);
  // The clips are not "two clips": each one is the segment it claims, cut from the asset
  // it claims, over the frames it claims, in the order of the proposal. The expected
  // mapping comes from the proposal, the bindings and the inventory — never from the
  // plan — so a plan that carries the right numbers in the wrong places cannot pass.
  expect(clipMapping(plan)).toEqual(expectedMapping(proposal, bindings, INVENTORY));
  const assetOf = (assetId: string) => INVENTORY.assets.find((asset) => asset.asset_id === assetId)!;
  let cursor = COMPARISON.selection.start_frame;
  for (const [index, clip] of plan.clips.entries()) {
    const segment = proposal.segments[index]!;
    const binding = bindings[index]!;
    // the segment identity
    expect(clip.segment_id).toBe(segment.segment_id);
    expect(clip.clip_id).toBe(`clip-${segment.segment_id}`);
    // the asset identity, and the digest of THAT asset as the inventory records it
    expect(clip.asset_id).toBe(binding.asset_id);
    expect(clip.asset_sha256).toBe(assetOf(clip.asset_id).sha256);
    // the half-open source range the segment is cut from
    expect(clip.source.start_frame).toBe(binding.source_start_frame);
    expect(clip.source.end_frame_exclusive).toBe(binding.source_end_frame_exclusive);
    expect(clip.source.end_frame_exclusive - clip.source.start_frame).toBe(segment.duration_frames);
    // the half-open timeline range the segment occupies: contiguous, in the proposal's order
    expect(clip.timeline.start_frame).toBe(cursor);
    expect(clip.timeline.end_frame_exclusive).toBe(cursor + segment.duration_frames);
    cursor = clip.timeline.end_frame_exclusive;
  }
  // and the clips cover the selection exactly, in the order of the proposal's segments
  expect(cursor).toBe(COMPARISON.selection.end_frame_exclusive);
  expect(plan.clips.map((clip) => clip.segment_id))
    .toEqual(proposal.segments.map((segment) => segment.segment_id));
});

it("a plan whose clips do not map one to one onto the segments is caught, field by field", async () => {
  const proposal = chooseMaterializableProposal(COMPARISON.proposals, null)!;
  const bindings = buildSegmentBindings(proposal, INVENTORY.assets)!;
  // The WHOLE plan has to be bound before it can be compared one to one, so production's
  // binder refusing the request is a FAILURE OF THIS CASE — not a crash of the test.
  // The refusal is caught here so that it can be reported by the named assertion below:
  // the case goes red at that assertion, and the refusal it names is the reason it went
  // red. ONLY that one refusal is caught — every other error keeps travelling out, so it
  // cannot be passed off as the expected one.
  let refusal: string | undefined;
  let bound: BindingResult | undefined;
  try {
    bound = await service().bind({
      projectId: COMPARISON.project_id,
      comparisonId: COMPARISON.comparison_id,
      proposalId: proposal.proposal_id,
      baseRevision: COMPARISON.base_revision,
      requested: bindings.map((entry) => ({ ...entry })),
    });
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!text.includes(ONE_TO_ONE_REFUSAL)) throw error;
    refusal = text;
  }
  // THE named assertion of this case: the driver's own bindings must be bound one to
  // one. A refusal here is the failure of this case, and the assertion names the refusal
  // that caused it.
  if (refusal !== undefined) {
    expect.fail(`the driver's own bindings must be bound one to one, and the binder refused them: ${refusal}`);
  }
  const plan = new NativePlanBuilder().build(bound!);
  const expected = expectedMapping(proposal, bindings, INVENTORY);
  // The comparison the green case makes is the one that has to notice a wrong mapping.
  expect(clipMapping(plan)).toEqual(expected);
  // Every way the mapping can be wrong is a different answer than the expected one — and
  // it is wrong AT THE CLIP that carries it, so a comparison that only looked at the set
  // of the clips would not notice either.
  const corruptions: [string, NativePlanV1, number][] = [
    ["the order of the clips", { ...plan, clips: [plan.clips[1]!, plan.clips[0]!] }, 0],
    ["the segment identity of the first clip", {
      ...plan, clips: [{ ...plan.clips[0]!, segment_id: "segment_2_2" }, plan.clips[1]!],
    }, 0],
    ["the asset identity of the first clip", {
      ...plan, clips: [{ ...plan.clips[0]!, asset_id: INVENTORY.assets[1]!.asset_id }, plan.clips[1]!],
    }, 0],
    ["the asset digest of the first clip", {
      ...plan, clips: [{ ...plan.clips[0]!, asset_sha256: "0".repeat(64) }, plan.clips[1]!],
    }, 0],
    ["the source range of the first clip", {
      ...plan, clips: [{ ...plan.clips[0]!, source: { start_frame: 10, end_frame_exclusive: 160 } }, plan.clips[1]!],
    }, 0],
    ["the timeline range of the first clip", {
      ...plan, clips: [{ ...plan.clips[0]!, timeline: { start_frame: 0, end_frame_exclusive: 149 } }, plan.clips[1]!],
    }, 0],
    ["the source range of the second clip", {
      ...plan, clips: [plan.clips[0]!, { ...plan.clips[1]!, source: { start_frame: 5, end_frame_exclusive: 155 } }],
    }, 1],
    ["the timeline range of the second clip", {
      ...plan, clips: [plan.clips[0]!, { ...plan.clips[1]!, timeline: { start_frame: 150, end_frame_exclusive: 299 } }],
    }, 1],
  ];
  for (const [what, corrupted, index] of corruptions) {
    expect(clipMapping(corrupted)[index], what).not.toEqual(expected[index]);
    expect(clipMapping(corrupted), what).not.toEqual(expected);
  }
});

it("each segment is cut from its own asset when the assets allow it, and never over the same frames", () => {
  const proposal = chooseMaterializableProposal(COMPARISON.proposals, null)!;
  const bindings = buildSegmentBindings(proposal, INVENTORY.assets)!;
  // Two segments, two assets: two clips of two assets.
  expect(bindings.map((entry) => entry.asset_id))
    .toEqual(["asset_visual_baseline", "asset_visual_d4_alt"]);
  // Each span is exactly the segment's length.
  for (const binding of bindings) {
    const segment = proposal.segments.find((entry) => entry.segment_id === binding.segment_id)!;
    expect(binding.source_end_frame_exclusive - binding.source_start_frame).toBe(segment.duration_frames);
  }
  // A third segment falls back on an asset that is already used, and starts after the
  // frames that are already bound of it.
  const three = buildSegmentBindings(COMPARISON.proposals[2]!, INVENTORY.assets)!;
  expect(three).toHaveLength(3);
  const first = three[0]!;
  const reused = three.filter((entry) => entry.asset_id === first.asset_id
    && entry.segment_id !== first.segment_id);
  expect(reused.length).toBeGreaterThan(0);
  for (const binding of reused) {
    expect(binding.source_start_frame).toBeGreaterThanOrEqual(first.source_end_frame_exclusive);
  }
});

it("an ineligible or too short asset is never bound, and the round refuses instead of inventing one", () => {
  const proposal = chooseMaterializableProposal(COMPARISON.proposals, null)!;
  const ineligible = { ...INVENTORY, assets: INVENTORY.assets.map((asset) => ({ ...asset, eligible: false })) };
  expect(buildSegmentBindings(proposal, ineligible.assets)).toBeUndefined();
  const tooShort = {
    ...INVENTORY,
    assets: INVENTORY.assets.map((asset) => ({ ...asset, duration_frames: 100 })),
  };
  expect(buildSegmentBindings(proposal, tooShort.assets)).toBeUndefined();
});

it("the red twin: what the round of candidate g built is refused by the Host's own reasons", async () => {
  // The driver of candidate g took the first proposal and bound its first segment only.
  const proposal = COMPARISON.proposals[0]!;
  const segment = proposal.segments[0]!;
  const legacy = [{
    segment_id: segment.segment_id,
    asset_id: INVENTORY.assets[0]!.asset_id,
    source_start_frame: 0,
    source_end_frame_exclusive: segment.duration_frames,
  }];
  // The binder accepts that request — one segment, one binding — and the PLAN BUILDER is
  // the one that refuses, by name. This is the reason g's row carries.
  const bound = await service().bind({
    projectId: COMPARISON.project_id,
    comparisonId: COMPARISON.comparison_id,
    proposalId: proposal.proposal_id,
    baseRevision: COMPARISON.base_revision,
    requested: legacy,
  });
  expect(() => new NativePlanBuilder().build(bound))
    .toThrow(/at least two segments/);

  // And when the round took a multi-segment proposal but still bound only the first
  // segment, the binder is the one that refuses.
  const multi = COMPARISON.proposals[1]!;
  await expect(service().bind({
    projectId: COMPARISON.project_id,
    comparisonId: COMPARISON.comparison_id,
    proposalId: multi.proposal_id,
    baseRevision: COMPARISON.base_revision,
    requested: [{
      segment_id: multi.segments[0]!.segment_id,
      asset_id: INVENTORY.assets[0]!.asset_id,
      source_start_frame: 0,
      source_end_frame_exclusive: multi.segments[0]!.duration_frames,
    }],
  })).rejects.toThrow(/they must correspond one to one/);
});
