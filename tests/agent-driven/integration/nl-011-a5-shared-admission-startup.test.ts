/**
 * NL-011-A5 · the shared local-media admission where it meets the Host's startup.
 *
 * Three production facts are under test, all of them over the real `NarralensHost`, the
 * real Gateway routes and the real SQLite file:
 *
 * 1. A pending project creation that is only waiting for the shared media budget does
 *    not block a Host start. The Host starts, the command keeps its recovery facts, and
 *    the existing producer poll converges it as soon as the budget is free.
 * 2. One producer with several queued jobs takes them one at a time. A job that waits
 *    for its turn costs no attempt, no `running` event and no project rotation.
 * 3. A command that is backing off after a retryable dependency is not taken and handed
 *    back: the backoff window is a wait, not a queue of empty attempts.
 *
 * Nothing here renders. A project creation publishes the fixed empty native draft it
 * always publishes, and the shared budget is occupied by a fixture row that holds a real
 * lease — the durable facts the admission reads.
 */
import { expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NarralensHost } from "../../../src/host/server.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { ProjectCatalog } from "../../../src/host/projects/project-catalog.js";
import { CreationApplication } from "../../../src/host/agent-driven/creation-application.js";
import { styleDigest } from "../../../src/host/creative/digest.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import type { IntakePut, Intake, Decision, JobReceipt, CreateProject } from "../../../src/contracts/agent-driven-types.js";
import type { CreationServiceDeps } from "../../../src/host/projects/project-creation-service.js";

const vendorRoot = "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm";
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8")) as { vectors: { id: string; value: unknown }[] };

async function until(check: () => boolean, timeoutMs = 15000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check() && Date.now() < end) await sleep(20);
  expect(check()).toBe(true);
}

/** The real Host, the real Gateway and the real database, over one workspace root. */
async function fixture(root: string, worker?: Pick<CreationServiceDeps, "boundary" | "pollMs">) {
  let app!: CreationApplication;
  const host = new NarralensHost({
    catalog: new ProjectCatalog(new Map()), leaseReapIntervalMs: 10, dbPath: join(root, "host.sqlite"),
    snapshotsRoot: join(root, "snapshots"), adoptionStagingRoot: join(root, "stage"),
    migrationsRoot: join(root, "migrations"), derivedRoot: join(root, "derived"),
    openFilmVendorRoot: vendorRoot,
    agentApplication: instance => app = new CreationApplication(instance, {
      createdRoot: join(root, "projects"), vendorRoot, worker: { pollMs: 10, ...worker },
    }),
  });
  await host.listen(0);
  const driver = app.auth.issue({ principal_id: "owner", channel: "authenticated", expires_at: Date.now() + 300000 });
  const human = app.auth.issue({ principal_id: "owner", channel: "trusted_ui", expires_at: Date.now() + 300000 });
  const request = async (path: string, body?: unknown, ui = false) => fetch(host.origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: host.origin, ...(ui ? { Cookie: app.auth.cookieName + "=" + human.token, "X-Narralens-CSRF": human.csrf! } : { Authorization: "Bearer " + driver.token }), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  /** A real intake, a real confirmation and the real `project.create` request. */
  const prepare = async (key: string) => {
    const intake = structuredClone(vectors.vectors.find(v => v.id === "definition:IntakePut:valid")!.value) as IntakePut;
    intake.intake_id = null; intake.base_version = 0; intake.brief.local_asset_ids = []; intake.brief.narration_asset_id = null;
    Object.assign(intake.brief.content_brief.material_strategy, { asset_ids: [], narration_asset_id: null, rights_refs: [] });
    intake.brief.content_brief.script_ref = null;
    intake.brief.content_brief.style.style_digest = styleDigest(intake.brief.content_brief.style);
    intake.meta = { idempotency_key: key, correlation_id: key };
    const saved = await request("/api/agent/v1/intakes", intake);
    expect(saved.status).toBe(200);
    const stored = await saved.json() as Intake;
    const confirmed = await request(`/api/agent/v1/intakes/${stored.intake_id}/decision`, {
      meta: { idempotency_key: key + "-confirm", correlation_id: key + "-confirm" },
      intake_version: stored.version, brief_sha256: stored.brief_sha256, choice: "confirm_brief",
    }, true);
    expect(confirmed.status).toBe(200);
    const decision = await confirmed.json() as Decision;
    return {
      meta: { idempotency_key: key + "-create", correlation_id: key + "-create" },
      intake_id: stored.intake_id, intake_version: stored.version, decision_id: decision.decision_id,
    } satisfies CreateProject;
  };
  const create = async (key: string) => {
    const response = await request("/api/agent/v1/projects", await prepare(key));
    expect(response.status).toBe(202);
    return await response.json() as JobReceipt;
  };
  const poll = async (receipt: JobReceipt) => {
    const end = Date.now() + 30000;
    let current = receipt;
    while (Date.now() < end) {
      const response = await request(`/api/agent/v1/projects/${receipt.project_id}/jobs/${receipt.job_id}`);
      expect(response.status).toBe(200);
      current = await response.json() as JobReceipt;
      if (["succeeded", "failed", "attention", "cancelled"].includes(current.state)) return current;
      await sleep(25);
    }
    throw new Error("The creation did not converge: " + JSON.stringify({ receipt: current, failures: app.worker.failures }));
  };
  return { host, app, request, prepare, create, poll };
}

/** The durable job store of this Host. The Host builds one itself when none is injected. */
function durableJobs(host: NarralensHost): PersistentJobStore {
  if (!(host.jobs instanceof PersistentJobStore)) throw new Error("The Host did not use the durable job store");
  return host.jobs;
}

/** How many times this job was actually taken by a producer. */
function runningEvents(host: NarralensHost, jobId: string): number {
  return host.revisions.compose(db => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job_event WHERE job_id=? AND type='running'").get(jobId) as { n: number }).n));
}

it("starts a second Host on the same database while a creation waits for the shared media budget, and converges it afterwards", async () => {
  const root = await mkdtemp(join(tmpdir(), "narralens-a5-reopen-"));
  let first: Awaited<ReturnType<typeof fixture>> | undefined;
  let second: Awaited<ReturnType<typeof fixture>> | undefined;
  try {
    first = await fixture(root);
    // The budget is occupied by a real lease on a real media job row: the durable facts
    // the admission reads, held by somebody who is not a producer.
    const occupier = durableJobs(first.host).create({ projectId: "project_a5_occupier", kind: "render", payload: { fixture: "budget-occupier" } });
    expect(durableJobs(first.host).acquireLease(occupier.job_id, { owner: "budget-occupier", leaseMs: 60_000 })).toBe(true);
    // A real project creation through the real Gateway: accepted, and queued behind the
    // shared budget.
    const accepted = await first.create("a5-reopen");
    expect(accepted.state).toBe("queued");
    expect(first.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 0 });
    await first.host.close(); first = undefined;

    // The second Host reads the same SQLite file. A creation that waits for the budget
    // is queued work, not a startup failure: the Host starts.
    second = await fixture(root);
    expect(second.host.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    // The command kept its recovery facts instead of being escalated into a failure.
    expect(second.app.creation.pending().map(row => row.job_id)).toContain(accepted.job_id);
    expect(second.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 0 });
    // The budget is still spent, so the creation still waits.
    await sleep(500);
    expect(second.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 0 });
    expect(runningEvents(second.host, accepted.job_id)).toBe(0);
    // The project is not in attention: the generic recovery left the creation's own
    // journal alone, because the creation producer decides it.
    expect(second.host.revisions.compose(db => db.prepare("SELECT attention FROM project_state WHERE project_id=?").get(accepted.project_id!)?.attention)).toBe(0);

    // Give the budget back. The existing producer poll converges the waiting creation.
    expect(durableJobs(second.host).releaseLease(occupier.job_id, "budget-occupier")).toBe(true);
    const done = await second.poll(accepted);
    expect(done.state, JSON.stringify(second.app.worker.failures)).toBe("succeeded");
    expect(second.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "succeeded", attempt: 1 });
  } finally {
    await second?.host.close(); await first?.host.close();
    await rm(root, { recursive: true, force: true });
  }
}, 120000);

it("lets one producer take its queued jobs one at a time, without spending an attempt on the ones that wait", async () => {
  const root = await mkdtemp(join(tmpdir(), "narralens-a5-multi-"));
  let first: Awaited<ReturnType<typeof fixture>> | undefined;
  let second: Awaited<ReturnType<typeof fixture>> | undefined;
  try {
    first = await fixture(root);
    // The budget is occupied, so the creations queue instead of running.
    const occupier = durableJobs(first.host).create({ projectId: "project_a5_multi_occupier", kind: "render", payload: { fixture: "budget-occupier" } });
    expect(durableJobs(first.host).acquireLease(occupier.job_id, { owner: "budget-occupier", leaseMs: 60_000 })).toBe(true);
    // Several real creations of the SAME producer. The global head decides the order:
    // a project that never took a media job goes first, and the projects are ordered by
    // their own id. The test waits for a pair whose head is NOT the first command, so
    // the recovery cannot settle the commands in creation order by accident.
    const accepted: JobReceipt[] = [];
    for (let index = 0; index < 12 && !accepted.some((row, at) => at > 0 && row.project_id! < accepted[0]!.project_id!); index++) {
      accepted.push(await first.create("a5-multi-" + index));
    }
    expect(accepted.length).toBeGreaterThan(1);
    expect(accepted.some((row, at) => at > 0 && row.project_id! < accepted[0]!.project_id!)).toBe(true);
    for (const receipt of accepted) expect(first.host.revisions.readJob(receipt.job_id)).toMatchObject({ state: "queued", attempt: 0 });
    // The budget is free again before the second Host starts: now the recovery has to
    // decide which of the queued commands may start.
    expect(durableJobs(first.host).releaseLease(occupier.job_id, "budget-occupier")).toBe(true);
    await first.host.close(); first = undefined;

    second = await fixture(root);
    // Every command converges, and every command was taken exactly once: no attempt and
    // no `running` event belongs to a producer run that never happened.
    for (const receipt of accepted) {
      const done = await second.poll(receipt);
      expect(done.state, JSON.stringify(second.app.worker.failures)).toBe("succeeded");
      expect(second.host.revisions.readJob(receipt.job_id)).toMatchObject({ state: "succeeded", attempt: 1 });
      expect(runningEvents(second.host, receipt.job_id)).toBe(1);
    }
  } finally {
    await second?.host.close(); await first?.host.close();
    await rm(root, { recursive: true, force: true });
  }
}, 180000);

it("does not spend an attempt on a command that is backing off, and retries it once the window is over", async () => {
  const root = await mkdtemp(join(tmpdir(), "narralens-a5-backoff-"));
  let current: Awaited<ReturnType<typeof fixture>> | undefined;
  try {
    let refused = 0;
    current = await fixture(root, {
      boundary: async point => {
        // The first attempt meets a retryable dependency and is handed back.
        if (point === "after_lease" && refused === 0) {
          refused += 1;
          throw new ProductError("HOST_RESOURCE_EXHAUSTED", "fixture: no room for one more attempt");
        }
      },
    });
    const accepted = await current.create("a5-backoff");
    await until(() => current!.host.revisions.readJob(accepted.job_id)?.attempt === 1
      && current!.host.revisions.readJob(accepted.job_id)?.state === "queued");
    // The backoff window is a wait. A producer that takes the job and hands it back
    // would spend an attempt and a `running` event on every poll.
    await sleep(800);
    expect(current.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 1 });
    expect(runningEvents(current.host, accepted.job_id)).toBe(1);
    // The window is over: the ordinary poll takes the command again and it converges.
    const done = await current.poll(accepted);
    expect(done.state, JSON.stringify(current.app.worker.failures)).toBe("succeeded");
    expect(current.host.revisions.readJob(accepted.job_id)).toMatchObject({ state: "succeeded", attempt: 2 });
    expect(runningEvents(current.host, accepted.job_id)).toBe(2);
  } finally {
    await current?.host.close();
    await rm(root, { recursive: true, force: true });
  }
}, 120000);
