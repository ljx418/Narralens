/**
 * NL-011 · a valid content decision drives creation → draft task → preview.
 *
 * The round of candidate g stopped at the content decision: the Host answered
 * `400 INVALID_REQUEST` for a body whose `meta.idempotency_key` was 79 characters
 * long, and the frozen contract allows 64. Nothing after it happened — no draft task,
 * no preview — so the round proved nothing about the chain it was built to prove.
 *
 * These cases are that chain, on the Host's own routes:
 *
 * - the relay is a REAL request over the agent channel, with the body the round now
 *   builds, and the decision is recorded by the Host itself;
 * - the red twin is the key the round really sent: the same route refuses it with
 *   `INVALID_REQUEST`, and NOTHING is recorded;
 * - the chain itself is the real creation, the real draft task and the Host's own
 *   preview worker. The preview is deliberately NOT rendered: the shared media budget
 *   is held by another job, so the preview Job is enqueued and waits — which is the
 *   very state the round's own third producer waits in.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { createdProjectFixture, vendorRoot } from "./helpers/created-project-fixture.js";
import { preparedDraftFixture, waitForCompletedDraft } from "./helpers/created-draft-fixture.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreatedSourceApplication } from "../../../src/host/agent-driven/created-source-application.js";
import { CreatedPreviewWorker } from "../../../src/host/agent-driven/created-preview-worker.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import type { RevisionStore } from "../../../src/host/projects/revision-store.js";
import type { Intake } from "../../../src/contracts/agent-driven-types.js";
import { closureDigest, contentDecisionBody } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.js";

/** The job that holds the one shared media slot, so that nothing renders. */
function holdTheMediaBudget(revisions: RevisionStore, projectId: string): void {
  const now = Date.now();
  revisions.createJobRow({
    job_id: "job_nl011_budget_holder", project_id: projectId, kind: "render",
    payload_digest: "0".repeat(64), state: "running", lease_owner: "nl011_budget_holder",
    lease_expires_at: now + 600_000, attempt: 1, max_attempts: 3, cost_status: "unknown",
    created_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(),
  });
}

it("the agent channel accepts the round's content decision and refuses the key it used to send", async () => {
  const f = await createdProjectFixture();
  try {
    const intakeId = f.app.creation.forProject(f.projectId)!.request.intake_id;
    const read = await f.request(`/api/agent/v1/intakes/${intakeId}`);
    expect(read.status).toBe(200);
    const intake = await read.json() as Intake;
    // The Host's own closure, and the client's own recipe of it: they agree, so the
    // digest the body carries is the one the Host will compare against.
    const server = await new ProductSqliteRepository(f.host.revisions)
      .transaction((tx) => canonicalDigest(creativeInputClosure(tx, intakeId, intake.version)));
    expect(closureDigest(intake)).toBe(server);

    const body = contentDecisionBody({
      intakeId: intake.intake_id, intakeVersion: intake.version, inputDigest: server,
    });
    const accepted = await f.request("/api/agent/v1/content-decisions", body);
    expect(accepted.status, await accepted.clone().text()).toBe(200);
    const decision = await accepted.json() as { decision_id: string; input_digest: string };
    expect(decision.input_digest).toBe(server);
    expect(decision.decision_id).toBeTruthy();

    // The red twin: the key of candidate g — 79 characters, and the contract allows 64.
    const oldKey = `nl011-v2-host-content-${intakeId}-${Date.now()}`;
    expect(oldKey.length).toBeGreaterThan(64);
    const refused = await f.request("/api/agent/v1/content-decisions", {
      ...body, meta: { ...body.meta, idempotency_key: oldKey },
    });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("INVALID_REQUEST");
    // Nothing was recorded by the refused request: the decision table holds the one
    // decision of the accepted request and no other.
    const rows = f.host.revisions.compose((db) => db.prepare(
      "SELECT decision_id, request_id FROM cp_a0_intake_content_decision WHERE intake_id=?",
    ).all(intakeId)) as { decision_id: string; request_id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.decision_id).toBe(decision.decision_id);
  } finally {
    await f.close();
  }
}, 120000);

it("an accepted content decision drives the creation, the draft task and the preview", async () => {
  const f = await preparedDraftFixture();
  let source: CreatedSourceApplication | undefined;
  let preview: CreatedPreviewWorker | undefined;
  try {
    // 1 · the creation settled: the project holds the source it committed.
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
    // 2 · the content decision is recorded, and the run it authorized is the one the
    //     draft task runs under.
    expect(f.decision.decision_id).toBeTruthy();
    expect(f.grant.authorization_id).toBeTruthy();
    // 3 · the draft task settles into its SOURCE_ONLY.
    f.worker.start();
    const completed = await waitForCompletedDraft(f);
    expect(completed.terminal_reason).toBe("SOURCE_ONLY");
    expect(f.host.revisions.readJob(f.task.job_id)!.state).toBe("succeeded");
    expect(f.host.revisions.readJob(f.task.job_id)!.lease_owner).toBeNull();

    // 4 · the Host's own preview worker turns that completion into a preview Job.
    source = new CreatedSourceApplication({
      host: f.host, creation: f.app.creation, tasks: f.tasks, assets: f.registry,
      verifier: f.verifier, selection: f.app.nativeObservation.service,
      stageDomainRoot: f.taskRoot, privateRoot: join(f.root, "publication"),
      createdRoot: join(f.root, "projects"),
      sessionGuard: ({ principal_id, session_ref }) => f.app.auth.isPrincipalActive({
        principal_id, session_ref, channel: "trusted_ui", expires_at: 0,
      }),
    });
    const command = {
      project_id: f.projectId, run_id: f.run.run_id, expected_plan_version: 1 as const,
      run_scope_digest: f.run.scope_digest, authorization_id: f.grant.authorization_id,
    };
    await f.workflow.startRun({ ...command, meta: { idempotency_key: "nl011-chain-start", correlation_id: "nl011-chain" } }, f.owner);
    // The one shared media slot is held by another job: the preview is enqueued and
    // waits for the budget, so nothing is rendered here.
    holdTheMediaBudget(f.host.revisions, f.projectId);
    const jobs = new PersistentJobStore(f.host.revisions);
    preview = new CreatedPreviewWorker({
      revisions: f.host.revisions, jobs, creation: f.app.creation, source, tasks: f.tasks,
      verifier: f.verifier, workflow: f.workflow, upstreamRoot: vendorRoot,
      workspaceRoot: join(f.root, "preview-work"), objectRoot: join(f.root, "objects"),
      protectedRoots: [f.authorRoot, f.taskRoot, ...f.registry!.protectedRoots()],
      width: 320, height: 180, pollMs: 10,
    });
    preview.start();
    const deadline = Date.now() + 30_000;
    let row: { job_id: string; state: string; prepared_source_id: string } | undefined;
    while (Date.now() < deadline && row === undefined) {
      row = f.host.revisions.compose((db) => db.prepare(
        "SELECT p.job_id, j.state, p.prepared_source_id FROM created_preview_input p JOIN job j ON j.job_id=p.job_id",
      ).get()) as { job_id: string; state: string; prepared_source_id: string } | undefined;
      if (row === undefined) await new Promise<void>((done) => setTimeout(done, 25));
    }
    // The preview Job exists, it belongs to the prepared source of the draft task, and
    // it is WAITING: the shared budget is held, so the producer never claimed it.
    expect(row).toBeTruthy();
    expect(row!.prepared_source_id).toBe(source.prepared.byJob(f.task.job_id)!.prepared_source_id);
    expect(row!.state).toBe("queued");
    expect(f.host.revisions.readJob(row!.job_id)!.lease_owner).toBeNull();
  } finally {
    await preview?.close();
    await source?.close();
    await f.close();
  }
}, 180000);
