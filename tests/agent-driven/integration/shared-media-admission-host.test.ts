/**
 * NL-011-A4 · the shared local-media admission, over the REAL Host and the REAL Gateway.
 *
 * The chain under test is the production one:
 *
 *   the workbench's HTTP call
 *     → POST /api/agent/v1/projects on the real `NarralensHost`
 *     → the real `CreationApplication`
 *     → the real `ProjectCreationService` producer
 *     → the real `PersistentJobStore.claimMedia`
 *     → the real `RevisionStore.claimMediaJob` transaction
 *
 * and the budget it has to respect is the real one: the `NARRALENS_MEDIA_CAPACITY`
 * configuration of the Host, read from the same database every producer reads.
 *
 * What is fixture-only, and why:
 *
 * - The *occupier* of the budget. A budget can only be observed as spent, so the test
 *   writes one real media job row and takes a real lease on it — the durable facts the
 *   admission reads. It is not a producer job: it has no `created_task_input` row, so no
 *   producer may execute it, and it holds the budget exactly the way a running render
 *   holds it.
 * - The second intake. The fixture already spent its one intake on the first project, so
 *   the test writes a second one through the same real Gateway route.
 *
 * No renderer runs and no media is produced: the creation publishes the fixed empty
 * native draft it always publishes.
 */
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { styleDigest } from "../../../src/host/creative/digest.js";
import type { Decision, Intake, IntakePut, JobReceipt } from "../../../src/contracts/agent-driven-types.js";

const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8"))
  .vectors as { id: string; value: unknown }[];
const intakeVector = structuredClone(vectors.find((v) => v.id === "definition:IntakePut:valid")!.value) as IntakePut;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

it("a real Host project creation waits for the shared media budget instead of taking a lease of its own", async () => {
  const fixture = await createdProjectFixture();
  try {
    const jobs = fixture.host.jobs as PersistentJobStore;
    const host = fixture.host;

    // Occupy the one shared slot with a real media job that holds a real lease.
    const occupier = jobs.create({ projectId: fixture.projectId, kind: "render", payload: { fixture: "budget-occupier" } });
    expect(jobs.acquireLease(occupier.job_id, { owner: "budget-occupier", leaseMs: 60_000 })).toBe(true);
    expect(host.revisions.readJob(occupier.job_id)).toMatchObject({ state: "running", lease_owner: "budget-occupier" });

    // A second intake through the real Gateway route, so the second project creation is
    // a real request and not a synthetic reservation.
    const input = structuredClone(intakeVector);
    input.intake_id = null;
    input.base_version = 0;
    input.brief.local_asset_ids = [];
    input.brief.narration_asset_id = null;
    Object.assign(input.brief.content_brief.material_strategy, { asset_ids: [], narration_asset_id: null, rights_refs: [] });
    input.brief.content_brief.script_ref = null;
    input.brief.content_brief.style.style_digest = styleDigest(input.brief.content_brief.style);
    input.meta = { idempotency_key: "fixture-second-intake", correlation_id: "fixture-second-intake" };
    const saved = await fixture.request("/api/agent/v1/intakes", input);
    expect(saved.status).toBe(200);
    const intake = (await saved.json()) as Intake;

    const confirmed = await fixture.request(`/api/agent/v1/intakes/${intake.intake_id}/decision`, {
      meta: { idempotency_key: "fixture-second-confirm", correlation_id: "fixture-second-confirm" },
      intake_version: intake.version,
      brief_sha256: intake.brief_sha256,
      choice: "confirm_brief",
    }, true);
    expect(confirmed.status).toBe(200);
    const decision = (await confirmed.json()) as Decision;

    const created = await fixture.request("/api/agent/v1/projects", {
      meta: { idempotency_key: "fixture-second-create", correlation_id: "fixture-second-create" },
      intake_id: intake.intake_id,
      intake_version: intake.version,
      decision_id: decision.decision_id,
    });
    expect(created.status).toBe(202);
    const accepted = (await created.json()) as JobReceipt;

    // The budget is spent. The creation is accepted by the Gateway, but its producer may
    // not start it: the durable job row stays queued and holds no lease of its own.
    const deadline = Date.now() + 2_000;
    let observed = accepted;
    while (Date.now() < deadline) {
      await sleep(25);
      const response = await fixture.request(`/api/agent/v1/projects/${accepted.project_id}/jobs/${accepted.job_id}`);
      expect(response.ok).toBe(true);
      observed = (await response.json()) as JobReceipt;
      expect(observed.state).toBe("queued");
      const row = host.revisions.readJob(accepted.job_id);
      expect(row).toMatchObject({ state: "queued", lease_owner: null });
    }

    // The occupier is still the only media job that holds the budget.
    const mediaRows = host.revisions.compose(db => db.prepare(
      "SELECT job_id, lease_owner FROM job WHERE kind IN ('render','materialize','snapshot_publish') AND state='running' AND lease_owner IS NOT NULL",
    ).all() as Array<{ job_id: string; lease_owner: string }>);
    expect(mediaRows.map(row => row.job_id)).toEqual([occupier.job_id]);

    // Give the budget back. The waiting creation is a wait, not a loss: it starts and
    // converges as soon as the slot is free.
    expect(jobs.releaseLease(occupier.job_id, "budget-occupier")).toBe(true);
    const until = Date.now() + 30_000;
    let converged: JobReceipt = observed;
    while (Date.now() < until) {
      await sleep(25);
      const response = await fixture.request(`/api/agent/v1/projects/${accepted.project_id}/jobs/${accepted.job_id}`);
      if (!response.ok) continue;
      converged = (await response.json()) as JobReceipt;
      if (converged.state === "succeeded") break;
      if (["failed", "cancelled", "attention"].includes(converged.state)) throw new Error(`The waiting creation ended as ${converged.state}`);
    }
    expect(converged.state).toBe("succeeded");
    expect(host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "succeeded" });
  } finally {
    await fixture.close();
  }
});
