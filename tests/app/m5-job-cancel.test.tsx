// @vitest-environment happy-dom
/**
 * NL-011 · the cancellation control at the REAL M5 workbench entry.
 *
 * The control itself is covered by `tests/app/JobCancelControl.test.tsx`. What is proven
 * here is the wiring: the control is reachable from the M5 panel that the Studio page
 * actually mounts, it is offered for the Job the Host's own context published, the
 * request it sends carries exactly the binding the context carried, and the workbench's
 * own polling does not wipe the answer the Host gave.
 *
 * The fixture is the existing workbench fixture's shape (the same projection, the same
 * `gatewayStub`, the same read answers). It is copied instead of imported because
 * `tests/agent-driven/product/observation-ui.test.tsx` carries uncommitted work from
 * another writer, and this lane does not write into another writer's file.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Context, HealthRead, Workflow } from "../../src/contracts/agent-driven-types.js";
import { GatewayApiError, type GatewayApiClient } from "../../src/app/m5/GatewayApiClient.js";
import { M5Panel } from "../../src/app/m5/M5Panel.js";

afterEach(cleanup);

// The panel is mounted at the Studio's own refine route, exactly as the page mounts it.
beforeEach(() => { window.location.hash = "#/refine/project-1"; });

const PROJECTION = {
  format: "narralens.created-workbench@1.0",
  project_id: "project-1",
  source_project_id: null,
  migration_id: null,
  origin: "created",
  native_sync: "unknown",
  revision: 3,
  control_revision: 1,
  source_digest: "a".repeat(64),
  active_snapshot_id: "b".repeat(64),
  fps: { num: 30, den: 1 },
  frame_count: 900,
  engine: "openfilm",
  engine_upstream_sha: "c".repeat(40),
  tracks: [{ track_id: "track-1", index: 0, clip_ids: ["clip-1"] }],
  clips: [{
    clip_id: "clip-1", track_id: "track-1", kind: "page", start_frame: 0,
    end_frame_exclusive: 900, source_shot_id: "shot-1", source_label: "第一页",
  }],
  history: [],
  active_locks: [],
  capabilities: [],
  preview: null,
  narration: "unknown",
};

const WORKFLOW: Workflow = {
  project_id: "project-1",
  workflow_revision: 4,
  nodes: [{
    node_id: "sample",
    state: "waiting_user",
    reason: "waiting_for_decision",
    input_refs: [{ id: "in-1", version: 2, sha256: "a".repeat(64) }],
    output_refs: [{ id: "out-1", version: 1, sha256: "b".repeat(64) }],
    job_id: "job-7",
    attempt: 2,
    dependencies: ["definition"],
    allowed_actions: ["clip_prepare"],
  }],
  next_actions: [],
};

const RUN = {
  project_id: "project-1",
  run_id: "run-1",
  plan_version: 1,
  workflow: {
    template_id: "local-short-film",
    template_version: 1,
    execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
    stage_ids: ["definition", "sample", "first_chapter", "chapters", "cover", "delivery"],
    capability_ids: ["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"],
    status: "published",
    composition: "fixed_a",
  },
  scope: {
    project_id: "project-1",
    run_id: "run-1",
    plan_version: 1,
    template_id: "local-short-film",
    template_version: 1,
    execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
    input_digest: "e".repeat(64),
    content_type: "short_film",
    style_ref: { id: "style-1", version: 1, sha256: "f".repeat(64) },
    capability_fingerprint: "1".repeat(64),
    allowed_actions: ["clip.prepare"],
    allow_paid: false,
    allow_external_write: false,
    allow_runtime_mutation: false,
  },
  scope_digest: "2".repeat(64),
  authorization: null,
  state: "running",
  gates: [],
  checkpoint_id: null,
  observed_at: "2026-11-11T00:00:00.000Z",
  next_actions: [],
};

/** The Job the Host's own context published: this project's, this Run's, still active. */
const JOB = {
  job_id: "job-fixture-1",
  project_id: "project-1",
  state: "queued",
  attempt: 1,
  snapshot_id: "snapshot-3",
  result_ref: null,
  next_actions: ["poll_job"],
  execution: {
    run_id: "run-1",
    plan_version: 1,
    step_id: "sample",
    attempt: 1,
    input_digest: "3".repeat(64),
    run_scope_digest: "2".repeat(64),
    authorization_id: "grant-1",
  },
  bootstrap: null,
};

const HEALTH: HealthRead = { services: [], sample_interval_ms: 5000, stale_after_ms: 15000 };

function contextWith(job: unknown): Context {
  return {
    project_id: "project-1",
    origin: "created",
    project_revision: 3,
    control_revision: 1,
    snapshot_id: "snapshot-3",
    source_digest: "9".repeat(64),
    workflow_revision: 4,
    selection_version: 2,
    current_selection: null,
    active_jobs: (job === null ? [] : [job]) as Context["active_jobs"],
    artifacts: [],
    capabilities: [],
    next_actions: ["review_package"],
    active_run: RUN as never,
    native_ack: null,
    native_sync: "unknown",
  };
}

interface GatewayStub {
  workbench: () => Promise<unknown>;
  uiCall: (surface: string, operation: string, input: unknown, signal?: AbortSignal) => Promise<unknown>;
}

function gatewayStub(answers: Record<string, unknown>, overrides: Partial<GatewayStub> = {}): GatewayApiClient {
  const stub: GatewayStub = {
    workbench: async () => PROJECTION,
    uiCall: async (surface, operation) => {
      const answer = answers[`${surface}/${operation}`];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
    ...overrides,
  };
  return stub as unknown as GatewayApiClient;
}

function mountPanel(client: GatewayApiClient) {
  return render(<M5Panel client={client} targetProjectId="project-1" />);
}

it("offers the cancellation at the M5 entry and sends exactly the binding the context carried", async () => {
  const uiCall = vi.fn(async (surface: string, operation: string, _input: unknown) => {
    if (surface === "agent.v1" && operation === "job.cancel") {
      // The Host's own answer for that Job: the cancellation is recorded, not settled.
      return { ...JOB, state: "cancel_requested" };
    }
    if (surface === "agent.v1" && operation === "context.read") return contextWith(JOB);
    if (surface === "agent.v1" && operation === "workflow.read") return WORKFLOW;
    if (surface === "agent.v1" && operation === "health.read") return HEALTH;
    throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
  });
  mountPanel(gatewayStub({}, { uiCall }));

  const button = await screen.findByRole("button", { name: "取消当前作业" });
  fireEvent.click(button);
  await waitFor(() => expect(uiCall.mock.calls.filter(([, operation]) => operation === "job.cancel")).toHaveLength(1));

  const [surface, operation, input] = uiCall.mock.calls.find(([, name]) => name === "job.cancel")!;
  expect(surface).toBe("agent.v1");
  expect(operation).toBe("job.cancel");
  expect(input).toEqual({
    meta: { idempotency_key: expect.any(String), correlation_id: expect.any(String) },
    project_id: "project-1",
    job_id: JOB.job_id,
    execution: JOB.execution,
  });
  // The answer is the Host's own state for that Job, not a local guess.
  await waitFor(() => {
    const answer = document.querySelector("[data-nl-job-answer='state']");
    expect(answer?.textContent).toContain("取消已记录，尚未结算；结果仍可能到达");
  });
  // One answered cancellation is not offered twice from facts read before the answer.
  expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
});

it("keeps the answer when the workbench polls again", async () => {
  let reads = 0;
  const uiCall = vi.fn(async (surface: string, operation: string, _input: unknown) => {
    if (surface === "agent.v1" && operation === "job.cancel") {
      return { ...JOB, state: "cancel_requested" };
    }
    if (surface === "agent.v1" && operation === "context.read") {
      reads += 1;
      // The Host keeps the cancelled Job in the active list, and its state has moved.
      return contextWith(reads === 1 ? JOB : { ...JOB, state: "cancel_requested" });
    }
    if (surface === "agent.v1" && operation === "workflow.read") return WORKFLOW;
    if (surface === "agent.v1" && operation === "health.read") return HEALTH;
    throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
  });
  mountPanel(gatewayStub({}, { uiCall }));

  fireEvent.click(await screen.findByRole("button", { name: "取消当前作业" }));
  await waitFor(() => expect(document.querySelector("[data-nl-job-answer='state']")).not.toBeNull());

  // The panel polls every 1.5s. The poll is a new read, not a new question.
  await waitFor(() => expect(reads).toBeGreaterThan(1), { timeout: 5000 });
  const answer = document.querySelector("[data-nl-job-answer='state']");
  expect(answer?.textContent).toContain("取消已记录，尚未结算；结果仍可能到达");
  expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
});

it("offers no cancellation when the context published no active job of this Run", async () => {
  const uiCall = vi.fn(async (surface: string, operation: string, _input: unknown) => {
    if (surface === "agent.v1" && operation === "context.read") return contextWith(null);
    if (surface === "agent.v1" && operation === "workflow.read") return WORKFLOW;
    if (surface === "agent.v1" && operation === "health.read") return HEALTH;
    throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
  });
  mountPanel(gatewayStub({}, { uiCall }));

  await waitFor(() => expect(uiCall.mock.calls.filter(([, operation]) => operation === "context.read").length).toBeGreaterThan(0));
  expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
  expect(screen.getByText("本次制作没有可取消的活动作业。")).toBeTruthy();
});
