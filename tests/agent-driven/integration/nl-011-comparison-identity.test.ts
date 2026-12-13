import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ProposalAdapter } from "../../../src/adapters/openmontage/proposal-adapter.js";
import { ProposalComparisonAdapter } from "../../../src/adapters/openmontage/proposal-comparison-adapter.js";
import { canonicalJson } from "../../../src/host/engine/source-digest-v1.js";
import { comparisonIdentityText } from "../../../src/host/materialize/comparison-identity.js";
import { NarralensHost } from "../../../src/host/server.js";
import type { ProposalComparison, ProposalComparisonRequest } from "../../../src/contracts/types.js";

/**
 * NL-011: the identity of a comparison, and the one function both sides of materialize use.
 *
 * `canonicalJson` refuses every number that is not a safe integer, and a verified
 * comparison may legitimately carry a fractional cost: the frozen contract types
 * `generation_audit.total_cost_usd` as a `number`, the repository's own runner fixture
 * emits `0.0123`, and every other numeric field of a comparison is an integer. The
 * identity was computed before the job row existed, so such a comparison could not be
 * materialized at all — the request failed with a 500 and left a job behind that nothing
 * would ever run.
 *
 * The fix is one function, used by the reservation and by the worker's re-read, so the two
 * can never disagree about what a comparison is.
 *
 * Nothing here encodes anything. The worker is driven by hand and every case that runs it
 * stops at the identity gate or at the binding gate, both of which are before the
 * renderer; the automatic drain is moved out of the way so no row is picked up by a timer.
 */

/** The OpenFilm checkout the Host vendors its engine from. */
const REAL_UPSTREAM_PARENT = "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b";
/** Two one-second segments: the seam tests do not depend on the film being long. */
const SEGMENT_FRAMES = [30, 30];
const SELECTION_FRAMES = SEGMENT_FRAMES.reduce((sum, frames) => sum + frames, 0);

const hosts: NarralensHost[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.close()));
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/**
 * A comparison shaped like a verified one, with the cost the case is about.
 *
 * The cost is deliberately not typed as `number | null` here: the refusals this file
 * proves are about values the contract would never carry, and the function has to be
 * handed them to refuse them.
 */
function sampleComparison(totalCostUsd: unknown): ProposalComparison {
  return {
    schema_version: "1.0", kind: "narralens.proposal_comparison",
    comparison_id: "comparison_00000000_0000_0000_0000_000000000000",
    project_id: "of_sample", base_revision: 1,
    selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 60 },
    intent_sha256: "a".repeat(64), preserve: ["narration"], proposal_count: 1,
    proposals: [{
      proposal_id: "proposal_00000000_0000_0000_0000_000000000001",
      title: "双镜", summary: "s",
      strategy: { kind: "chronology", rationale: "r" },
      segments: [
        { segment_id: "seg-1", duration_frames: 30, role: "anchor", intent: "i", asset_requirement_ids: [] },
        { segment_id: "seg-2", duration_frames: 30, role: "context", intent: "i", asset_requirement_ids: [] },
      ],
      assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
      materialization_cost: { status: "unknown", currency: null, amount: null },
    }],
    generation_audit: {
      stdout_sha256: "b".repeat(64), model_names: ["<recorded>"], total_cost_usd: totalCostUsd as number | null,
      duration_ms: 1, num_turns: 1, service_tier: null,
    },
    created_at: new Date(0).toISOString(),
  };
}

describe("NL-011 the identity of a comparison", () => {
  it("keeps the legacy bytes for an integer or a null cost", () => {
    // Every materialization row written before this fix holds exactly this text, and the
    // worker compares the freshly computed identity against it byte for byte. A stored row
    // that became a false drift would be a materialized film nobody could produce.
    for (const cost of [null, 0, 1, 42, -0]) {
      const comparison = sampleComparison(cost);
      expect(comparisonIdentityText(comparison), `cost ${String(cost)}`).toBe(canonicalJson(comparison));
    }
  });

  it("identifies a fractional cost without rounding and without losing precision", () => {
    const comparison = sampleComparison(0.0123);
    // The legacy rule would have refused this comparison outright.
    expect(() => canonicalJson(comparison)).toThrow(/CANONICAL_NON_INTEGER/u);
    const identity = comparisonIdentityText(comparison);
    expect(identity).toContain("0.0123");
    // Stable: the same comparison yields the same identity every time.
    expect(comparisonIdentityText(comparison)).toBe(identity);
    // And the value is not rounded on its way in: 0.1 + 0.2 is not 0.3.
    const rounded = comparisonIdentityText(sampleComparison(0.1 + 0.2));
    expect(rounded).toContain("0.30000000000000004");
    expect(rounded).not.toContain("0.3\"");
  });

  it("gives two different fractional costs two different identities", () => {
    const first = comparisonIdentityText(sampleComparison(0.0123));
    const second = comparisonIdentityText(sampleComparison(0.0456));
    expect(first).not.toBe(second);
    // A fractional cost is not an integer cost either.
    expect(first).not.toBe(comparisonIdentityText(sampleComparison(0)));
  });

  it("refuses a cost that is not one", () => {
    for (const cost of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "0.5", undefined]) {
      let thrown: unknown;
      try {
        comparisonIdentityText(sampleComparison(cost));
      } catch (error) {
        thrown = error;
      }
      const error = thrown as { status?: number; code?: string; details?: { reason?: string } };
      expect(error?.status, `cost ${String(cost)}`).toBe(422);
      expect(error?.code, `cost ${String(cost)}`).toBe("INVALID_REQUEST");
      expect(error?.details?.reason, `cost ${String(cost)}`).toContain("INVALID_TOTAL_COST_USD");
    }
  });
});

interface Started {
  host: NarralensHost;
  origin: string;
  token: string;
}

function headers(origin: string, token: string): Record<string, string> {
  return { origin, authorization: `Bearer ${token}`, "content-type": "application/json" };
}

async function started(): Promise<Started> {
  const base = await mkdtemp(join(tmpdir(), "narralens-nl011-identity-"));
  dirs.push(base);
  // The Host treats this as the *parent* of `vendor/openfilm`, not the checkout itself.
  process.env.NARRALENS_OPENFILM_VENDOR = REAL_UPSTREAM_PARENT;
  const host = new NarralensHost({
    migrationsRoot: join(base, "migrations"), dbPath: join(base, "narralens.sqlite"),
    derivedRoot: join(base, "derived"),
    // Comparisons live in the test's own tree. The default root is the repository's `var/`,
    // which this file must not write to.
    proposals: new ProposalAdapter(join(base, "proposals")),
    comparisons: new ProposalComparisonAdapter(join(base, "proposal-comparisons")),
    // The worker is driven by hand here. Every case that runs it stops before the
    // renderer, so no case may encode anything — and a timer must not pick a row up
    // behind the test's back.
    materializeDrainIntervalMs: 3_600_000,
  });
  hosts.push(host);
  const port = await host.listen(0);
  const origin = `http://127.0.0.1:${port}`;
  const session = await fetch(`${origin}/api/session`, { headers: { origin } });
  const token = (await session.json() as { token: string }).token;
  return { host, origin, token };
}

/** Splits a duration vector so the parts still sum to the whole. */
function split(durations: number[], firstShare: number): number[] {
  const [first, ...rest] = durations;
  const head = Math.max(1, Math.round((first ?? 1) * firstShare));
  const tail = Math.max(1, (first ?? 1) - head);
  return [head, ...rest.map((frames) => frames === tail ? frames + 1 : frames), tail];
}

interface Target {
  projectId: string;
  assets: string[];
  view: { revision: number; control_revision: number; source_digest: string };
}

/** Migrates `d1-30s` through the Host's own route and returns the new target. */
async function migrateTarget(running: Started): Promise<Target> {
  const response = await fetch(`${running.origin}/api/migration/v1/projects/d1-30s/migrate-copy`, {
    method: "POST", headers: headers(running.origin, running.token),
    body: JSON.stringify({ idempotency_key: "nl011-identity-migrate-1" }),
  });
  if (response.status !== 200) {
    throw new Error(`MIGRATE_${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const report = await response.json() as { plan: { target_project_id: string } };
  const projectId = report.plan.target_project_id;
  const assets = running.host.assetLedger.assets(projectId).map((asset) => asset.asset_id).sort();
  const view = await running.host.projectResolver.resolveActivated(projectId);
  return { projectId, assets, view };
}

/**
 * Writes a target-owned comparison through the Host's own adapter.
 *
 * The audit is where the cost lives, so the cost is the argument: a comparison the
 * repository's own runner could have produced, with the cost that runner reported.
 */
async function seedComparison(running: Started, target: Target, totalCostUsd: number | null): Promise<ProposalComparison> {
  const role = (index: number): "anchor" | "context" | "evidence" =>
    (["anchor", "context", "evidence"] as const)[index % 3]!;
  const option = (index: number, durations: number[]) => ({
    option_key: `option_${index}`,
    title: `recorded option ${index}`,
    strategy: { kind: (["chronology", "contrast", "evidence-led"] as const)[index - 1]!, rationale: "recorded" },
    summary: "recorded draft replayed onto the target",
    segments: durations.map((duration_frames, part) => ({
      segment_id: `s_${index}_${part}`, duration_frames, role: role(part),
      intent: "视觉意图", asset_requirement_ids: [],
    })),
    assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
  });
  const draft = {
    schema_version: "1.0", kind: "narralens.proposal_comparison_draft",
    // D4.1 wants three to six candidates that differ structurally, and every candidate has
    // to cover the selected range exactly.
    proposals: [
      option(1, SEGMENT_FRAMES),
      option(2, split(SEGMENT_FRAMES, 0.6)),
      option(3, split(SEGMENT_FRAMES, 0.4)),
    ],
  };
  const request: ProposalComparisonRequest = {
    base_revision: target.view.revision,
    selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: SELECTION_FRAMES },
    intent: "recorded", preserve: ["narration"], proposal_count: 3,
  };
  const built = running.host.comparisons.build(draft, target.projectId, request, {
    stdout_sha256: sha(Buffer.from("recorded-runner-stdout")), model_names: ["<recorded>"],
    total_cost_usd: totalCostUsd, duration_ms: 1, num_turns: 1, service_tier: null,
  });
  await running.host.comparisons.save(built);
  return built;
}

/** The bindings a client would send, from the *stored* proposal. */
function bindingsFor(comparison: ProposalComparison, proposalId: string, assetIds: string[],
  spanFrames?: number): Array<{
    segment_id: string; asset_id: string; source_start_frame: number; source_end_frame_exclusive: number;
  }> {
  const proposal = comparison.proposals.find((candidate) => candidate.proposal_id === proposalId);
  if (proposal === undefined) throw new Error(`PROPOSAL_NOT_IN_COMPARISON:${proposalId}`);
  return proposal.segments.map((segment, index) => ({
    segment_id: segment.segment_id,
    asset_id: assetIds[index % assetIds.length]!,
    source_start_frame: 0,
    source_end_frame_exclusive: spanFrames ?? segment.duration_frames,
  }));
}

async function postMaterialize(running: Started, target: Target, comparison: ProposalComparison,
  proposalId: string, idempotencyKey: string, spanFrames?: number): Promise<Response> {
  return await fetch(
    `${running.origin}/api/migration/v1/projects/${target.projectId}/proposals/${proposalId}/materialize`,
    { method: "POST", headers: headers(running.origin, running.token), body: JSON.stringify({
      format: "narralens.materialize-request@1.0",
      profile: { profile_id: "wave2-proxy-720p30-v1" },
      comparison_id: comparison.comparison_id, base_revision: target.view.revision,
      expected_source_digest: target.view.source_digest, control_revision: target.view.control_revision,
      segment_bindings: bindingsFor(comparison, proposalId, target.assets, spanFrames),
      idempotency_key: idempotencyKey,
    }) },
  );
}

function jobCount(running: Started): number {
  return (running.host.revisions.compose((db) => db.prepare("SELECT count(*) AS n FROM job").get()) as { n: number }).n;
}

/**
 * The identity the row pinned, read from the row itself.
 *
 * The public view of a materialization does not carry the pinned identity — it is an
 * internal fact of the row — so the row is read the way the Host reads it.
 */
function pinnedIdentity(running: Started, materializationId: string): string {
  const row = running.host.revisions.compose((db) => db.prepare(
    "SELECT comparison_sha256 FROM materialization WHERE materialization_id=?").get(materializationId)) as
    { comparison_sha256?: string } | undefined;
  return row?.comparison_sha256 ?? "";
}

/**
 * Drives the worker until every row it can pick up has settled.
 *
 * The rows this file runs all stop at a gate before the renderer, so the drain is quick;
 * it is called more than once because the media budget lets one row hold the head while
 * another waits.
 */
async function drain(running: Started): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await running.host.materialize.drain();
  }
}

describe("NL-011 the live path, with a comparison the runner could have produced", () => {
  it("accepts a fractional cost, pins its identity, and refuses an illegal one without a job", async () => {
    const running = await started();
    const target = await migrateTarget(running);

    // The cost the repository's own runner fixture emits.
    const fractional = await seedComparison(running, target, 0.0123);
    const fractionalProposal = fractional.proposals[0]!.proposal_id;
    const posted = await postMaterialize(running, target, fractional, fractionalProposal, "nl011-identity-fractional-1");
    expect(posted.status, await posted.clone().text()).toBe(202);
    const created = await posted.json() as { job_id: string; materialization_id: string };

    // The pinned identity is the one the worker will recompute.
    expect(pinnedIdentity(running, created.materialization_id)).toBe(comparisonIdentityText(fractional));
    expect(pinnedIdentity(running, created.materialization_id)).not.toBe("");
    expect(running.host.jobs.get(created.job_id)?.state).toBe("queued");

    // Another fractional cost, on the same live path.
    const other = await seedComparison(running, target, 0.0456);
    const otherPosted = await postMaterialize(running, target, other, other.proposals[0]!.proposal_id,
      "nl011-identity-fractional-2");
    expect(otherPosted.status, await otherPosted.clone().text()).toBe(202);

    // An integer cost keeps the legacy bytes, so a row stored before this fix still
    // compares equal to its re-read.
    const integral = await seedComparison(running, target, 0);
    const integralPosted = await postMaterialize(running, target, integral, integral.proposals[0]!.proposal_id,
      "nl011-identity-integral-1");
    expect(integralPosted.status, await integralPosted.clone().text()).toBe(202);
    const integralCreated = await integralPosted.json() as { materialization_id: string };
    expect(pinnedIdentity(running, integralCreated.materialization_id)).toBe(canonicalJson(integral));

    // A cost that is not a legal cost is refused, and nothing is written: no job row to
    // orphan, no materialization row to explain.
    const jobsBefore = jobCount(running);
    const rowsBefore = running.host.materializations.byProject(target.projectId).length;
    const illegal = { ...fractional, generation_audit: { ...fractional.generation_audit, total_cost_usd: -1 } };
    let thrown: unknown;
    try {
      await running.host.materialize.request({
        projectId: target.projectId, comparisonId: illegal.comparison_id, proposalId: fractionalProposal,
        baseRevision: target.view.revision, sourceDigest: target.view.source_digest,
        controlRevision: target.view.control_revision, bindings: bindingsFor(fractional, fractionalProposal, target.assets),
        idempotencyKey: "nl011-identity-illegal-1", requestDigest: "7".repeat(64), comparison: illegal,
      });
    } catch (error) {
      thrown = error;
    }
    const error = thrown as { status?: number; code?: string };
    expect(error?.status).toBe(422);
    expect(error?.code).toBe("INVALID_REQUEST");
    expect(jobCount(running)).toBe(jobsBefore);
    expect(running.host.materializations.byProject(target.projectId)).toHaveLength(rowsBefore);
  }, 600_000);
});

describe("NL-011 the worker re-reads the comparison and notices that it moved", () => {
  it("refuses a comparison whose cost or proposal content changed, and refuses a short binding", async () => {
    const running = await started();
    const target = await migrateTarget(running);

    // The cost changed under the row.
    const costComparison = await seedComparison(running, target, 0.0123);
    const costProposal = costComparison.proposals[0]!.proposal_id;
    const costPosted = await postMaterialize(running, target, costComparison, costProposal, "nl011-identity-drift-cost-1");
    expect(costPosted.status, await costPosted.clone().text()).toBe(202);
    const costCreated = await costPosted.json() as { materialization_id: string };
    await running.host.comparisons.save({
      ...costComparison,
      generation_audit: { ...costComparison.generation_audit, total_cost_usd: 0.0456 },
    });

    // The proposal's content changed under the row, and the cost did not.
    const contentComparison = await seedComparison(running, target, 0.0123);
    const contentProposal = contentComparison.proposals[0]!.proposal_id;
    const contentPosted = await postMaterialize(running, target, contentComparison, contentProposal, "nl011-identity-drift-content-1");
    expect(contentPosted.status, await contentPosted.clone().text()).toBe(202);
    const contentCreated = await contentPosted.json() as { materialization_id: string };
    await running.host.comparisons.save({
      ...contentComparison,
      proposals: contentComparison.proposals.map((proposal, index) => index === 0
        ? { ...proposal, summary: "the same proposal, with different content" }
        : proposal),
    });

    // The negative control of the binding gate: a span shorter than the segment needs.
    const bindingComparison = await seedComparison(running, target, 0.0123);
    const bindingProposal = bindingComparison.proposals[0]!.proposal_id;
    const bindingPosted = await postMaterialize(running, target, bindingComparison, bindingProposal,
      "nl011-identity-binding-1", 10);
    expect(bindingPosted.status, await bindingPosted.clone().text()).toBe(202);
    const bindingCreated = await bindingPosted.json() as { materialization_id: string };

    await drain(running);

    // The comparison that moved is a drift: the worker's re-read does not match what the
    // row pinned, and the row says so instead of producing a film nobody asked for.
    const costRow = running.host.materializations.require(costCreated.materialization_id);
    expect(costRow.state).toBe("stale");
    expect(costRow.blocking_reasons).toContain("REVISION_CONFLICT");

    const contentRow = running.host.materializations.require(contentCreated.materialization_id);
    expect(contentRow.state).toBe("stale");
    expect(contentRow.blocking_reasons).toContain("REVISION_CONFLICT");

    // The binding negative control reaches the gate's own refusal — a 422 class code, and
    // not the 500 the fractional cost used to produce before it ever got this far.
    const bindingRow = running.host.materializations.require(bindingCreated.materialization_id);
    expect(bindingRow.state).toBe("stale");
    expect(bindingRow.blocking_reasons).toContain("INVALID_RANGE");
    expect(bindingRow.blocking_reasons).not.toContain("INTERNAL_ERROR");
  }, 600_000);
});
