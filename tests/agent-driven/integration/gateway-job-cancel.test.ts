/**
 * NL-011 · the cancellation over the REAL Gateway, with an isolated fixture.
 *
 * The chain under test is the production one, end to end:
 *
 *   the workbench's `GatewayApiClient.uiCall`
 *     → POST /narralens/api/ui/call on the real `OpenFilmStudioGateway`
 *     → `ControlledStudioAccess.invokeUi` (the independent UI cookie + proof, the
 *       closed registry, the session's own project)
 *     → the real `CreationApplication` dispatcher
 *     → the real `job.cancel` route, the real `PersistentJobStore.requestCancel` and the
 *       real `CreatedTaskStore.receipt`
 *
 * and the answer that comes back over the wire is read by the workbench's own gate
 * (`readJobReceipt`), so the panel would really be able to consume it.
 *
 * What is fixture-only: the *reservation authority* of the created task (the gate
 * ports) and the browser's own cookie jar. Node's `fetch` has no cookie jar and no
 * `sessionStorage`, so the test supplies exactly what a browser supplies — the
 * same-origin `Cookie` header and the tab's UI session in `sessionStorage` — and the
 * production client, the Gateway and the Host are untouched.
 *
 * No renderer runs and no media is produced: the Job is a real reserved created task
 * whose lease this test holds, so the production worker never claims it.
 */
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { CreatedTaskStore } from "../../../src/host/agent-driven/created-task-store.js";
import { GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { readJobReceipt } from "../../../src/app/observation/JobCancelControl.js";
import type { JobReceipt, TaskPrepare } from "../../../src/contracts/agent-driven-types.js";

const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8")).vectors as { id: string; value: unknown }[];
const taskVector = structuredClone(vectors.find((v) => v.id === "definition:TaskPrepare:valid")!.value) as TaskPrepare;

const EXECUTION = {
  run_id: "run-fixture",
  plan_version: 1 as const,
  step_id: "sample",
  attempt: 1,
  input_digest: "3".repeat(64),
  run_scope_digest: "2".repeat(64),
  authorization_id: "grant-fixture",
};

const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });

it("cancels, reads back, refuses a foreign project and a mismatched binding over the real Gateway", async () => {
  const f = await createdProjectFixture({ localInputs: true });
  const realFetch = globalThis.fetch;
  try {
    // ── the browser's own shape: the tab's UI session and its same-origin cookie ──
    const opened = await f.request(`/api/ui/v1/projects/${f.projectId}/native-open`, {}, true);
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
    expect(session.ui.csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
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
    // The cookie a browser's same-origin jar sends, and the Origin a browser sends.
    globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const headers = new Headers(init?.headers ?? {});
      if (!headers.has("cookie")) headers.set("cookie", uiCookie!);
      if (!headers.has("origin")) headers.set("origin", link.origin);
      return realFetch(input, { ...init, headers });
    }) as typeof fetch;

    // ── the isolated created task: a real reservation in the real database ──
    const tasks = new CreatedTaskStore(f.host.revisions, {
      assertAllowed: () => {},
      bindStep: () => {},
      assertPrepared: () => {},
    });
    const reserve = (key: string, projectId: string, attempt: number) => {
      const input = structuredClone(taskVector);
      input.meta = meta(key);
      input.project_id = projectId;
      input.snapshot_id = f.commit.snapshot_id;
      input.base_revision = f.commit.revision;
      input.source_digest = f.commit.source_digest;
      // Every reservation is its own execution attempt: the store refuses a second Job
      // for the same attempt of the same step.
      input.execution = { ...EXECUTION, attempt };
      const task = tasks.reserve(input, "owner", { job_kind: "snapshot_publish", max_attempts: 3 }).task;
      // The production worker only claims a QUEUED task. Holding the lease here keeps
      // this Job active and leaves the claim to nobody.
      f.host.revisions.compose((db) => {
        db.prepare("UPDATE job SET state='running', lease_owner='fixture-worker', lease_expires_at=? WHERE job_id=?")
          .run(Date.now() + 60000, task.job_id);
      });
      return task;
    };
    const events = (jobId: string): number => f.host.revisions.compose(
      (db) => Number(db.prepare("SELECT count(*) AS n FROM job_event WHERE job_id=?").get(jobId)?.n),
    );

    const active = reserve("gateway-active", f.projectId, 1);
    const client = new GatewayApiClient(link.origin);

    // ── the cancellation, over the real wire ──
    const body = await client.uiCall("agent.v1", "job.cancel", {
      meta: meta("cancel-active"),
      project_id: f.projectId,
      job_id: active.job_id,
      execution: active.request.execution,
    });
    // The workbench's own gate reads the answer the network really returned.
    const receipt = readJobReceipt(body);
    expect(receipt.job_id).toBe(active.job_id);
    expect(receipt.project_id).toBe(f.projectId);
    expect(receipt.state).toBe("cancel_requested");
    expect(receipt.execution).toEqual(active.request.execution);

    // ── the read-back: the Host's own receipt for that Job ──
    const read = readJobReceipt(await client.uiCall("agent.v1", "job.read", {
      project_id: f.projectId,
      job_id: active.job_id,
    }));
    expect(read.state).toBe("cancel_requested");
    expect(read.job_id).toBe(active.job_id);
    // The durable row itself carries the cancellation, not only the receipt.
    expect(f.host.revisions.readJob(active.job_id)?.state).toBe("cancel_requested");

    // ── the context the workbench reads publishes this very Job ──
    const context = await client.uiCall("agent.v1", "context.read", { project_id: f.projectId }) as { active_jobs: JobReceipt[] };
    const published = context.active_jobs.find((job) => job.job_id === active.job_id);
    expect(published?.state).toBe("cancel_requested");
    expect(published?.execution).toEqual(active.request.execution);

    // ── the same cancellation again: one request, one event ──
    const before = events(active.job_id);
    const again = readJobReceipt(await client.uiCall("agent.v1", "job.cancel", {
      meta: meta("cancel-active"),
      project_id: f.projectId,
      job_id: active.job_id,
      execution: active.request.execution,
    }));
    expect(again.state).toBe("cancel_requested");
    expect(events(active.job_id)).toBe(before);

    // ── a mismatched execution binding is refused, and the Job is untouched ──
    const mismatched = reserve("gateway-mismatch", f.projectId, 2);
    const mismatchEvents = events(mismatched.job_id);
    await expect(client.uiCall("agent.v1", "job.cancel", {
      meta: meta("cancel-mismatch"),
      project_id: f.projectId,
      job_id: mismatched.job_id,
      execution: { ...mismatched.request.execution, input_digest: "4".repeat(64) },
    })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    expect(events(mismatched.job_id)).toBe(mismatchEvents);

    // ── a Job of another project is not this project's Job ──
    const foreign = reserve("gateway-foreign", "other-project", 1);
    await expect(client.uiCall("agent.v1", "job.cancel", {
      meta: meta("cancel-foreign"),
      project_id: f.projectId,
      job_id: foreign.job_id,
      execution: foreign.request.execution,
    })).rejects.toMatchObject({ code: "NOT_FOUND" });

    // ── another project is refused by the session's own binding, before the Host ──
    await expect(client.uiCall("agent.v1", "job.cancel", {
      meta: meta("cancel-other-project"),
      project_id: "other-project",
      job_id: active.job_id,
      execution: active.request.execution,
    })).rejects.toMatchObject({ code: "ORIGIN_REJECTED", status: 403 });

    // ── without the tab's UI proof there is no call at all ──
    storage.set("narralens.ui.session", JSON.stringify({ csrf: session.ui.csrf, expires_at: Date.now() - 1 }));
    await expect(client.uiCall("agent.v1", "job.read", {
      project_id: f.projectId,
      job_id: active.job_id,
    })).rejects.toMatchObject({ code: "UNAUTHORIZED", status: 401 });
    storage.set("narralens.ui.session", JSON.stringify({ csrf: session.ui.csrf, expires_at: session.ui.expires_at }));

    // ── another principal gets no workbench session for this project at all ──
    const stranger = f.app.auth.issue({ principal_id: "other", channel: "trusted_ui", expires_at: Date.now() + 60000 });
    const refused = await fetch(`${f.host.origin}/api/ui/v1/projects/${f.projectId}/native-open`, {
      method: "POST",
      headers: {
        Origin: f.host.origin,
        Cookie: `${f.app.auth.cookieName}=${stranger.token}`,
        "X-Narralens-CSRF": stranger.csrf!,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(refused.status).toBe(404);
  } finally {
    globalThis.fetch = realFetch;
    await f.close();
  }
}, 120000);
