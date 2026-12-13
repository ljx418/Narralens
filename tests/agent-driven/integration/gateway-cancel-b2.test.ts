/**
 * NL-011-B2 · the cancellation of a queued Job, over the REAL Gateway, with the
 * producers that settle it.
 *
 * The chain under test is the production one:
 *
 *   the workbench's `GatewayApiClient.uiCall`
 *     → POST /narralens/api/ui/call on the real `OpenFilmStudioGateway`
 *     → `ControlledStudioAccess.invokeUi` (the independent UI cookie + proof, the
 *       closed registry, the session's own project)
 *     → the real `CreationApplication` dispatcher
 *     → the real `job.cancel` route and the real `PersistentJobStore.requestCancel`
 *
 * and then the real producer that owns each Job:
 *
 *   → `CreatedPreviewWorker.drain()` → the producer that owns the preview Job
 *   → `CreatedTaskStore.reapExpired()` → the settlement the created-task producer runs
 *
 * What is fixture-only, and why:
 *
 * - The *reservation authority* of the created task (the gate ports) and the browser's
 *   own cookie jar: Node's `fetch` has no cookie jar and no `sessionStorage`, so the
 *   test supplies exactly what a browser supplies. The production client, the Gateway
 *   and the Host are untouched.
 * - The prepared-source mapping and the preview Job row: the fixture's own project has
 *   no prepared source to publish a preview from, so the test writes them with the
 *   production `CreatedPreparedSourceStore` and the production `job` row. Their
 *   execution names no Run, so the preview producer never claims them and no renderer
 *   ever runs.
 * - The step-attempt bookkeeping behind the created-task settlement: the fixture has no
 *   Run for the synthetic export, and a step attempt can only be recorded against one.
 *   The settlement FUNCTION (`CreatedTaskStore.reapExpired` — the very function the
 *   created-task producer's `recover()` calls) and its compare-and-set are production;
 *   only the attempt bookkeeping behind the settle hook is stood in for.
 *
 * No renderer runs and no media is produced.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { CreatedTaskStore } from "../../../src/host/agent-driven/created-task-store.js";
import { CreatedPreparedSourceStore } from "../../../src/host/agent-driven/created-prepared-source-store.js";
import { GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { readJobReceipt } from "../../../src/app/observation/JobCancelControl.js";
import { canonicalDigest, styleDigest } from "../../../src/host/creative/digest.js";
import type {
  Decision, ExecutionBinding, Intake, IntakePut, JobReceipt, TaskPrepare,
} from "../../../src/contracts/agent-driven-types.js";

const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8"))
  .vectors as { id: string; value: unknown }[];
const taskVector = structuredClone(vectors.find((v) => v.id === "definition:TaskPrepare:valid")!.value) as TaskPrepare;
const renderSpec = structuredClone(vectors.find((v) => v.id === "definition:RenderSpec:valid")!.value) as TaskPrepare["render_spec"];
const intakeVector = structuredClone(vectors.find((v) => v.id === "definition:IntakePut:valid")!.value) as IntakePut;

const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });

type Host = Awaited<ReturnType<typeof createdProjectFixture>>;

interface State {
  readonly host: Host;
  readonly client: GatewayApiClient;
  /** The second project of the SAME owner. */
  readonly other: string;
  readonly tasks: CreatedTaskStore;
}

let state: State;
let restoreFetch: () => void;

/** The settlements the test drove by hand. The created-task producer runs the same
 *  function with the real step-attempt bookkeeping behind it. */
const settlements: { job_id: string; state: string }[] = [];
const settleStub = (_rows: unknown, task: { job_id: string }, settled: string): void => {
  settlements.push({ job_id: task.job_id, state: settled });
};

interface JobRow {
  readonly state: string;
  readonly attempt: number;
  readonly lease_owner: string | null;
  readonly terminal_reason: string;
}

const jobRow = (jobId: string): JobRow | undefined => state.host.host.revisions.compose((db) => {
  const row = db.prepare("SELECT state,attempt,lease_owner,terminal_reason FROM job WHERE job_id=?").get(jobId) as
    JobRow | undefined;
  return row;
});

const eventCount = (jobId: string): number => state.host.host.revisions.compose(
  (db) => Number(db.prepare("SELECT count(*) AS n FROM job_event WHERE job_id=?").get(jobId)?.n),
);

const waitFor = async (predicate: () => boolean, label: string, timeoutMs = 20000): Promise<void> => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (predicate()) return;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  throw new Error(`TIMEOUT:${label}`);
};

/** A second project of the same owner, created through the real intake flow. */
async function createProject(host: Host, tag: string): Promise<string> {
  const input = structuredClone(intakeVector);
  input.meta = meta(`${tag}-intake`);
  input.intake_id = null;
  input.base_version = 0;
  input.brief.local_asset_ids = [];
  input.brief.narration_asset_id = null;
  Object.assign(input.brief.content_brief.material_strategy, { asset_ids: [], narration_asset_id: null, rights_refs: [] });
  input.brief.content_brief.script_ref = null;
  input.brief.content_brief.style.style_digest = styleDigest(input.brief.content_brief.style);
  const saved = await host.request("/api/agent/v1/intakes", input);
  expect(saved.status).toBe(200);
  const intake = await saved.json() as Intake;
  const confirmed = await host.request(`/api/agent/v1/intakes/${intake.intake_id}/decision`, {
    meta: meta(`${tag}-confirm`), intake_version: intake.version, brief_sha256: intake.brief_sha256, choice: "confirm_brief",
  }, true);
  expect(confirmed.status).toBe(200);
  const decision = await confirmed.json() as Decision;
  const created = await host.request("/api/agent/v1/projects", {
    meta: meta(`${tag}-create`), intake_id: intake.intake_id, intake_version: intake.version, decision_id: decision.decision_id,
  });
  expect(created.status).toBe(202);
  let job = await created.json() as JobReceipt;
  const until = Date.now() + 60000;
  while (Date.now() < until && job.state !== "succeeded") {
    const response = await host.request(`/api/agent/v1/projects/${job.project_id}/jobs/${job.job_id}`);
    expect(response.status).toBe(200);
    job = await response.json() as JobReceipt;
    if (["failed", "cancelled", "attention"].includes(job.state)) throw new Error(`Project creation failed: ${job.state}`);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  expect(job.state).toBe("succeeded");
  return job.project_id!;
}

/** A preview Job of a project, written the way the preview producer writes it. */
function previewJob(host: Host, projectId: string, tag: string): { job_id: string; execution: ExecutionBinding } {
  const prepared = new CreatedPreparedSourceStore(host.host.revisions);
  const execution: ExecutionBinding = {
    run_id: `run-${tag}`, plan_version: 1, step_id: "sample", attempt: 1,
    input_digest: "5".repeat(64), run_scope_digest: "6".repeat(64), authorization_id: `grant-${tag}`,
  };
  const mapping = prepared.register({
    project_id: projectId,
    job_id: `job_source_${tag}`,
    request_digest: "7".repeat(64),
    fact_digest: "8".repeat(64),
    execution,
    base_revision: 1,
    source_digest: "9".repeat(64),
    plan_sha256: "a".repeat(64),
    rights_digest: "b".repeat(64),
    frame_count: 1,
    fps_numerator: 25,
    fps_denominator: 1,
    stage_root: join(host.root, "preview-stage", tag),
    roots: ["index.html"],
    files: [{ relative_path: "index.html", bytes: 1, sha256: "c".repeat(64) }],
  });
  const job_id = `job_preview_${tag}`;
  const at = new Date().toISOString();
  host.host.revisions.createJobRow({
    job_id, project_id: projectId, kind: "render",
    payload_digest: canonicalDigest({ prepared_source_id: mapping.prepared_source_id }),
    state: "queued", lease_owner: null, lease_expires_at: null, attempt: 0, max_attempts: 3,
    cost_status: "unknown", created_at: at, updated_at: at,
  });
  host.host.revisions.compose((db) => {
    db.prepare("INSERT INTO created_preview_input(prepared_source_id,job_id,principal_id) VALUES(?,?,?)")
      .run(mapping.prepared_source_id, job_id, "owner");
  });
  return { job_id, execution };
}

/** A real export reservation, in the fixture's own created-task store. */
function reserveExport(host: Host, tasks: CreatedTaskStore, tag: string, attempt: number) {
  const input = structuredClone(taskVector);
  input.meta = meta(`b2-export-${tag}`);
  input.project_id = host.projectId;
  input.kind = "render_snapshot";
  input.render_spec = structuredClone(renderSpec);
  input.snapshot_id = host.commit.snapshot_id;
  input.base_revision = host.commit.revision;
  input.source_digest = host.commit.source_digest;
  input.execution = {
    run_id: "run-b2-export", plan_version: 1, step_id: "sample", attempt,
    input_digest: "d".repeat(64), run_scope_digest: "e".repeat(64), authorization_id: "grant-b2-export",
  };
  return tasks.reserve(input, "owner", { job_kind: "render", max_attempts: 3 }).task;
}

beforeAll(async () => {
  const host = await createdProjectFixture({ localInputs: true });
  const realFetch = globalThis.fetch;
  try {
    // ── the browser's own shape: the tab's UI session and its same-origin cookie ──
    const opened = await host.request(`/api/ui/v1/projects/${host.projectId}/native-open`, {}, true);
    expect(opened.status).toBe(200);
    const entry = await opened.json() as { url: string };
    const link = new URL(entry.url);
    const exchange = await fetch(`${link.origin}/narralens/session/exchange`, {
      method: "POST",
      headers: { Origin: link.origin, "Content-Type": "application/json" },
      body: JSON.stringify({ ticket: link.hash.slice("#native_ticket=".length) }),
    });
    expect(exchange.status).toBe(200);
    const session = await exchange.json() as { csrf: string; ui: { csrf: string; expires_at: number } };
    const setCookies = typeof exchange.headers.getSetCookie === "function"
      ? exchange.headers.getSetCookie()
      : [exchange.headers.get("Set-Cookie") ?? ""];
    const uiCookie = setCookies.map((value) => value.split(";")[0]!).find((value) => value.startsWith("narralens_ui_"));
    expect(uiCookie).toBeTruthy();
    const storage = new Map<string, string>([
      ["narralens.ui.session", JSON.stringify({ csrf: session.ui.csrf, expires_at: session.ui.expires_at })],
    ]);
    Object.defineProperty(globalThis, "sessionStorage", {
      value: { getItem: (key: string) => storage.get(key) ?? null },
      configurable: true,
    });
    globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const headers = new Headers(init?.headers ?? {});
      if (!headers.has("cookie")) headers.set("cookie", uiCookie!);
      if (!headers.has("origin")) headers.set("origin", link.origin);
      return realFetch(input, { ...init, headers });
    }) as typeof fetch;
    restoreFetch = () => { globalThis.fetch = realFetch; };

    const other = await createProject(host, "b2-other");
    const tasks = new CreatedTaskStore(host.host.revisions, {
      assertAllowed: () => {},
      bindStep: () => {},
      assertPrepared: () => {},
    });
    state = { host, client: new GatewayApiClient(link.origin), other, tasks };
  } catch (error) {
    globalThis.fetch = realFetch;
    await host.close();
    throw error;
  }
}, 300000);

afterAll(async () => {
  restoreFetch?.();
  await state?.host.close();
});

it("refuses a preview of another project at the Job authority, with no state change at all", async () => {
  const { host, client } = state;
  // The same owner owns both projects: this is not an ownership refusal.
  expect(host.app.creation.ownerOf(host.projectId)).toBe("owner");
  expect(host.app.creation.ownerOf(state.other)).toBe("owner");
  expect(state.other).not.toBe(host.projectId);

  const preview = previewJob(host, state.other, "b2foreign");
  const before = jobRow(preview.job_id);
  const events = eventCount(preview.job_id);
  expect(before?.state).toBe("queued");

  // The session's own project is the one this tab shows; the Job belongs to the other.
  await expect(client.uiCall("agent.v1", "job.cancel", {
    meta: meta("b2-foreign"),
    project_id: host.projectId,
    job_id: preview.job_id,
    execution: preview.execution,
  })).rejects.toMatchObject({ code: "NOT_FOUND" });

  // Zero state change: the Job is exactly as it was.
  expect(jobRow(preview.job_id)?.state).toBe("queued");
  expect(jobRow(preview.job_id)?.attempt).toBe(0);
  expect(jobRow(preview.job_id)?.lease_owner).toBeNull();
  expect(eventCount(preview.job_id)).toBe(events);
}, 120000);

it("cancels the preview of this project and lets the producer that owns it settle it", async () => {
  const { host, client } = state;
  const preview = previewJob(host, host.projectId, "b2own");
  const receipt = readJobReceipt(await client.uiCall("agent.v1", "job.cancel", {
    meta: meta("b2-own"),
    project_id: host.projectId,
    job_id: preview.job_id,
    execution: preview.execution,
  }));
  expect(receipt.job_id).toBe(preview.job_id);
  expect(receipt.project_id).toBe(host.projectId);
  expect(receipt.state).toBe("cancel_requested");

  // The producer that already owns this Job converges it. It was never claimed, so
  // there is no renderer to reconcile.
  await waitFor(() => jobRow(preview.job_id)?.state === "cancelled", "preview-cancelled");
  expect(jobRow(preview.job_id)?.attempt).toBe(0);
  expect(jobRow(preview.job_id)?.lease_owner).toBeNull();

  // The workbench reads the terminal state back over the existing job.read.
  const read = readJobReceipt(await client.uiCall("agent.v1", "job.read", {
    project_id: host.projectId,
    job_id: preview.job_id,
  }));
  expect(read.state).toBe("cancelled");
}, 120000);

it("settles an export that was never claimed as cancelled", async () => {
  const { host, tasks } = state;
  const task = reserveExport(host, tasks, "never", 1);
  expect(jobRow(task.job_id)?.state).toBe("queued");

  // The cancellation is issued through the production route itself, in the same tick
  // as the reservation: an HTTP round trip would let the scheduler claim the queued
  // export first, and a claimed export is a different case.
  const pending = host.app.dispatcher.invoke("job.cancel", {
    meta: meta("b2-export-never"),
    project_id: host.projectId,
    job_id: task.job_id,
    execution: task.request.execution,
  }, { principal_id: "owner", channel: "trusted_ui", session_ref: "b2-session", expires_at: Date.now() + 60000 });
  expect(jobRow(task.job_id)?.state).toBe("cancel_requested");
  expect(jobRow(task.job_id)?.attempt).toBe(0);
  await pending;

  // The settlement the created-task producer runs.
  settlements.length = 0;
  expect(tasks.reapExpired(settleStub as never)).toBeGreaterThan(0);
  expect(jobRow(task.job_id)?.state).toBe("cancelled");
  expect(jobRow(task.job_id)?.lease_owner).toBeNull();
  expect(settlements).toContainEqual({ job_id: task.job_id, state: "cancelled" });
}, 120000);

it("keeps an export that was already started in the reconciliation it always needed", async () => {
  const { host, client, tasks } = state;
  const task = reserveExport(host, tasks, "started", 2);
  // The lease that says a renderer may have been started. It expires by itself.
  const expiry = Date.now() + 100;
  host.host.revisions.compose((db) => {
    db.prepare("UPDATE job SET state='running', attempt=1, lease_owner='fixture-worker', lease_expires_at=? WHERE job_id=?")
      .run(expiry, task.job_id);
  });
  expect(jobRow(task.job_id)?.state).toBe("running");

  // The cancellation goes over the real wire.
  const receipt = readJobReceipt(await client.uiCall("agent.v1", "job.cancel", {
    meta: meta("b2-export-started"),
    project_id: host.projectId,
    job_id: task.job_id,
    execution: task.request.execution,
  }));
  expect(receipt.state).toBe("cancel_requested");

  // The lease expires; the settlement then finds a Job that was started.
  await waitFor(() => Date.now() > expiry, "lease-expired");
  settlements.length = 0;
  tasks.reapExpired(settleStub as never);
  expect(jobRow(task.job_id)?.state).toBe("attention");
  expect(jobRow(task.job_id)?.terminal_reason).toBe("RENDER_INTERRUPTED_RECONCILIATION_REQUIRED");
}, 120000);
