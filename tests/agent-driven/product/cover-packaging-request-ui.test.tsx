// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { Context } from "../../../src/contracts/agent-driven-types.js";
import { AgentWorkbenchClient } from "../../../src/app/agent-workbench-client.js";
import { GatewayApiError, type GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { M5Panel } from "../../../src/app/m5/M5Panel.js";

/**
 * NL-010 封面 lane：**M5 侧的窄请求动作**（MAIN 裁定 msg_4c56334ab6a4）。
 *
 * 这个文件只写测试，跑的是**真的组件**（真的 `M5Panel`）和**真的客户端**（真的
 * `AgentWorkbenchClient`，只把传输换成夹具）。
 *
 * 它证明浏览器这一侧的三件事：
 *
 * 1. **请求只带 run_id**：面板发出的那一次 `cover.packaging.request` 的 input **只有**
 *    `run_id` 一个键——没有路径、没有候选、没有摘要、没有绑定、没有幂等键、没有代号。
 *    代次是 Host 从运行自己的评审历史里推出来的，客户端既不请求也不命名。
 * 2. **动作是按 Host 事实设闸的**：只有当运行是 personal 短片档、还在执行、并且
 *    sample 与 adoption 两个闸门都已接受时，动作才出现；否则它连按钮都不出现。
 * 3. **拒绝不变成假东西**：Host 拒绝时，面板显示的是拒绝码，候选列表为空，运行状态
 *    与闸门一个字也没有改。
 *
 * Host 那一侧（上下文的前置条件、代次的派生、事务内重检、拒绝不写任何东西）由
 * `tests/agent-driven/integration/personal-cover-packaging.test.ts` 证明；本文件不重复它。
 */

afterEach(() => {
  cleanup();
});

/**
 * The panel is on the refine stage of the Studio page.
 *
 * The stage is read from the page's own hash, and the idea stage is a draft: without
 * this the panel shows an empty form and none of the review surfaces at all.
 */
beforeEach(() => {
  window.location.hash = "#/refine/project-1";
});

const PROJECT = "project-1";
const RUN_ID = "run-1";
/** The identity of the package the Host publishes for this run. */
const PACKAGE_ID = `cover_pkg_${"a".repeat(32)}_${"b".repeat(8)}`;
/** The digest of the one candidate of that set. */
const COVER_A = "c".repeat(64);

const PERSONAL_DIGEST = "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f";

/** The personal run whose sample and adoption are both accepted. */
const PERSONAL_RUN = {
  project_id: PROJECT,
  run_id: RUN_ID,
  plan_version: 1,
  workflow: {
    template_id: "personal-short-film",
    template_version: 1,
    execution_digest: PERSONAL_DIGEST,
    stage_ids: ["definition", "sample", "delivery"],
    capability_ids: ["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"],
    status: "published",
    composition: "fixed_personal_v1",
  },
  scope: {
    project_id: PROJECT,
    run_id: RUN_ID,
    plan_version: 1,
    template_id: "personal-short-film",
    template_version: 1,
    execution_digest: PERSONAL_DIGEST,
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
  gates: [
    {
      gate_id: "gate-sample",
      kind: "sample",
      state: "accepted",
      chapter_id: null,
      review_package_id: "package-sample",
      decision_id: "decision-sample",
      input_digest: "3".repeat(64),
      output_digest: "4".repeat(64),
      reuse_of_gate_id: null,
      reason: "已在可信界面上采用",
    },
    {
      gate_id: "gate-adoption",
      kind: "adoption",
      state: "accepted",
      chapter_id: null,
      review_package_id: "package-adoption",
      decision_id: "decision-adoption",
      input_digest: "5".repeat(64),
      output_digest: "6".repeat(64),
      reuse_of_gate_id: null,
      reason: "已采用",
    },
  ],
  checkpoint_id: null,
  observed_at: "2026-12-11T00:00:00.000Z",
  next_actions: [],
};

/** The receipt the Host answers the request with. */
const RECEIPT = {
  format: "narralens.personal-cover-package@1",
  project_id: PROJECT,
  run_id: RUN_ID,
  package_id: PACKAGE_ID,
  package_version: 1,
  package_digest: "7".repeat(64),
  candidate_set_id: "a".repeat(32),
  candidate_set_digest: "9".repeat(64),
  candidate_set_version: 1,
  generation: 0,
  candidate_generation: 0,
  previous_package_id: null,
};

/** The candidates of the package that was just published. */
const CANDIDATES = {
  format: "narralens.cover-candidate-descriptor@1",
  project_id: PROJECT,
  run_id: RUN_ID,
  package_id: PACKAGE_ID,
  package_version: 1,
  package_digest: "7".repeat(64),
  candidate_set_id: "a".repeat(32),
  candidate_set_digest: "9".repeat(64),
  covers: [
    {
      cover_id: `cover-${"a".repeat(32)}`,
      frame_index: 10,
      media_type: "image/png",
      bytes: 1024,
      width: 160,
      height: 90,
      sha256: COVER_A,
      ref: `cover_ref_${"b".repeat(32)}`,
    },
  ],
};

const SUPPLEMENT_RECEIPT = {
  format: "narralens.cover-supplement-receipt@1",
  status: "committed",
  project_id: PROJECT,
  run_id: RUN_ID,
  transaction_id: "txn_cover_supplement_1",
  previous_revision: 3,
  project_revision: 4,
  snapshot_id: "d".repeat(64),
  source_digest: "e".repeat(64),
  outbox_event_id: 41,
};

const COVER_REVIEW = {
  project_id: PROJECT,
  run_id: RUN_ID,
  plan_version: 1,
  package_id: PACKAGE_ID,
  version: 1,
  kind: "cover",
  chapter_id: null,
  input_digest: "e".repeat(64),
  output_digest: "7".repeat(64),
  quality_digest: "8".repeat(64),
  parts: [{ kind: "preview", artifact_ref: { id: RECEIPT.candidate_set_id, version: 1, sha256: RECEIPT.candidate_set_digest }, download_ref: null }],
  source_shot_ids: ["shot-1"],
  selection_reason: "从当前已采用素材生成的候选",
  allowed_choices: ["accept", "changes_requested", "reject"],
  impact: null,
  reuse_of_package_id: null,
  review_url: `/workbench/projects/${PROJECT}/reviews/${PACKAGE_ID}`,
  state: "pending",
};

const PROJECTION = {
  format: "narralens.created-workbench@1.0",
  project_id: PROJECT,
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

function contextOf(run: unknown): Context {
  return {
    project_id: PROJECT,
    origin: "created",
    project_revision: 3,
    control_revision: 1,
    snapshot_id: "snapshot-3",
    source_digest: "9".repeat(64),
    workflow_revision: 4,
    selection_version: 2,
    current_selection: null,
    active_jobs: [],
    artifacts: [],
    capabilities: [],
    next_actions: [],
    active_run: run as never,
    native_ack: null,
    native_sync: "unknown",
  };
}

interface GatewayStub {
  workbench: () => Promise<unknown>;
  inventory: () => Promise<unknown>;
  reviewMedia: (ref: string, signal?: AbortSignal) => Promise<unknown>;
  uiCall: (surface: string, operation: string, input: unknown, signal?: AbortSignal) => Promise<unknown>;
}

/** Every call the panel made, in order. */
type Call = [surface: string, operation: string, input: unknown];

function gatewayStub(context: Context, answers: Record<string, unknown> = {}): {
  readonly client: GatewayApiClient;
  readonly calls: Call[];
} {
  const calls: Call[] = [];
  const known: Record<string, unknown> = {
    "agent.v1/workflow.read": { project_id: PROJECT, workflow_revision: 4, nodes: [], next_actions: [] },
    "agent.v1/context.read": context,
    "agent.v1/health.read": { services: [], sample_interval_ms: 5000, stale_after_ms: 15000 },
    "workbench.v1/cover.packaging.request": RECEIPT,
    "workbench.v1/cover.candidate.read": CANDIDATES,
    "workbench.v1/cover.supplement.publish": SUPPLEMENT_RECEIPT,
    "agent.v1/review.read": COVER_REVIEW,
    ...answers,
  };
  const stub: GatewayStub = {
    workbench: async () => PROJECTION,
    inventory: async () => ({ assets: [] }),
    reviewMedia: async () => ({
      bytes: new Uint8Array([1, 2, 3]), etag: '"x"', contentType: "image/png",
    }),
    uiCall: async (surface, operation, input) => {
      calls.push([surface, operation, input]);
      const answer = known[`${surface}/${operation}`];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { client: stub as unknown as GatewayApiClient, calls };
}

async function flush(times = 12): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

/** The request button of the cover area, when the panel offers one. */
function requestButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>("[data-nl-cover-request='request']");
}

/** The status line of the cover area, when the panel has one. */
function requestStatus(): string | null {
  return document.querySelector("[data-nl-cover-request='status']")?.getAttribute("data-nl-cover-request-status") ?? null;
}

/* -------------------------------------------------------------------------------------- */
/* The client                                                                                */
/* -------------------------------------------------------------------------------------- */

describe("the workbench client and the cover package request", () => {
  it("sends the run and nothing else, and refuses an answer it does not know", async () => {
    const calls: Call[] = [];
    const client = new AgentWorkbenchClient({
      call: async (surface, operation, input) => {
        calls.push([surface, operation, input]);
        return RECEIPT;
      },
    }, PROJECT);
    const receipt = await client.requestCoverPackage(RUN_ID);
    expect(receipt.package_id).toBe(PACKAGE_ID);
    expect(receipt.generation).toBe(0);
    // The request is the run and NOTHING else: no path, no candidate, no digest, no
    // binding, no idempotency key, and no generation either — the generation is the
    // Host's own fact about the run.
    expect(calls).toEqual([["workbench.v1", "cover.packaging.request", { run_id: RUN_ID }]]);
    expect(Object.keys(calls[0]![2] as Record<string, unknown>)).toEqual(["run_id"]);
    // An answer of another shape is refused rather than shown.
    const broken = new AgentWorkbenchClient({
      call: async () => ({ ...RECEIPT, extra: true }),
    }, PROJECT);
    await expect(broken.requestCoverPackage(RUN_ID)).rejects.toThrow();
    // An answer about another run is refused as well.
    const foreign = new AgentWorkbenchClient({
      call: async () => ({ ...RECEIPT, run_id: "run-other" }),
    }, PROJECT);
    await expect(foreign.requestCoverPackage(RUN_ID)).rejects.toThrow();
  });
});

/* -------------------------------------------------------------------------------------- */
/* The M5 panel                                                                              */
/* -------------------------------------------------------------------------------------- */

describe("the M5 panel and the cover package request", () => {
  it("sends ONLY the run id and shows the published package", async () => {
    const { client, calls } = gatewayStub(contextOf(PERSONAL_RUN));
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    const button = requestButton();
    expect(button).not.toBeNull();
    expect(button!.disabled).toBe(false);
    await act(async () => { fireEvent.click(button!); });
    await flush();
    // ONE request, on the closed UI surface, with the run and nothing else.
    const requests = calls.filter(([, operation]) => operation === "cover.packaging.request");
    expect(requests).toHaveLength(1);
    expect(requests[0]![0]).toBe("workbench.v1");
    expect(requests[0]![2]).toEqual({ run_id: RUN_ID });
    expect(Object.keys(requests[0]![2] as Record<string, unknown>)).toEqual(["run_id"]);
    // The receipt is shown as a receipt.
    expect(requestStatus()).toBe("done");
    expect(document.querySelector("[data-nl-cover-request='status']")?.textContent ?? "").toContain(PACKAGE_ID);
    // And the candidates of that package are listed.
    expect(document.querySelectorAll("[data-nl-cover-request='candidates'] li")).toHaveLength(1);
  });

  it("opens the gate-neutral package in the existing review UI and records an accept without adopting or advancing a gate", async () => {
    const decision = {
      decision_id: "decision-cover-1",
      project_id: PROJECT,
      run_id: RUN_ID,
      package_id: PACKAGE_ID,
      package_version: 1,
      input_digest: COVER_REVIEW.input_digest,
      output_digest: COVER_REVIEW.output_digest,
      quality_digest: COVER_REVIEW.quality_digest,
      choice: "accept",
      principal_id: "owner-1",
      channel: "trusted_ui",
      recorded_at: "2026-12-12T00:00:00.000Z",
      approval: null,
    };
    const { client, calls } = gatewayStub(contextOf(PERSONAL_RUN), {
      "agent.v1/review.decide": decision,
    });
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    await act(async () => { fireEvent.click(requestButton()!); });
    await flush(30);

    expect(document.querySelector("[aria-label='封面内容']")).not.toBeNull();
    const candidate = document.querySelector<HTMLInputElement>("input[name='nl-cover-candidate']");
    expect(candidate).not.toBeNull();
    await act(async () => { fireEvent.click(candidate!); });
    const accept = [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "接受");
    expect(accept).toBeTruthy();
    expect(accept!.disabled).toBe(false);
    await act(async () => { fireEvent.click(accept!); });
    await flush(30);

    const reviewReads = calls.filter(([, operation]) => operation === "review.read");
    expect(reviewReads.length).toBeGreaterThanOrEqual(1);
    expect(reviewReads.every(([, , input]) => JSON.stringify(input) === JSON.stringify({ project_id: PROJECT, run_id: RUN_ID, package_id: PACKAGE_ID }))).toBe(true);
    const decisions = calls.filter(([, operation]) => operation === "review.decide");
    expect(decisions).toHaveLength(1);
    expect(decisions[0]![0]).toBe("agent.v1");
    expect(decisions[0]![2]).toMatchObject({
      project_id: PROJECT,
      run_id: RUN_ID,
      package_id: PACKAGE_ID,
      package_version: 1,
      choice: "accept",
      impact_id: null,
      plan_sha256: COVER_A,
    });
    expect(document.querySelector(`[data-nl-review-decision='decision-cover-1']`)?.textContent).toContain("accept");
    const publish = document.querySelector<HTMLButtonElement>("[data-nl-cover-supplement='publish']");
    expect(publish).not.toBeNull();
    await act(async () => { fireEvent.click(publish!); });
    await flush(20);
    const packageCall = calls.find(([, operation]) => operation === "cover.supplement.publish");
    expect(packageCall).toEqual(["workbench.v1", "cover.supplement.publish", { run_id: RUN_ID }]);
    expect(document.querySelector("[data-nl-cover-supplement='receipt']")?.textContent).toContain("修订版 4");
    // The observed run remains exactly the same; this UI decision does not synthesize
    // a cover gate or treat a cover as chapter/delivery acceptance.
    expect(PERSONAL_RUN.gates.map((gate) => gate.kind)).toEqual(["sample", "adoption"]);
  });

  it.each(["changes_requested", "reject"] as const)(
    "records the gate-neutral %s choice through the existing review route",
    async (choice) => {
      const decision = {
        decision_id: `decision-cover-${choice}`,
        project_id: PROJECT,
        run_id: RUN_ID,
        package_id: PACKAGE_ID,
        package_version: 1,
        input_digest: COVER_REVIEW.input_digest,
        output_digest: COVER_REVIEW.output_digest,
        quality_digest: COVER_REVIEW.quality_digest,
        choice,
        principal_id: "owner-1",
        channel: "trusted_ui",
        recorded_at: "2026-12-12T00:00:00.000Z",
        approval: null,
      };
      const { client, calls } = gatewayStub(contextOf(PERSONAL_RUN), {
        "agent.v1/review.decide": decision,
      });
      render(<M5Panel client={client} targetProjectId={PROJECT} />);
      await flush();
      await act(async () => { fireEvent.click(requestButton()!); });
      await flush(30);
      expect(document.querySelector("[aria-label='封面内容']")).not.toBeNull();

      const label = choice === "changes_requested" ? "提出修改" : "拒绝";
      const button = [...document.querySelectorAll("button")]
        .find((candidate) => candidate.textContent?.trim() === label);
      expect(button).toBeTruthy();
      expect(button!.disabled).toBe(false);
      await act(async () => { fireEvent.click(button!); });
      await flush(30);

      const submitted = calls.filter(([, operation]) => operation === "review.decide");
      expect(submitted).toHaveLength(1);
      expect(submitted[0]![2]).toMatchObject({
        project_id: PROJECT,
        run_id: RUN_ID,
        package_id: PACKAGE_ID,
        package_version: 1,
        choice,
        impact_id: null,
        plan_sha256: null,
      });
      expect(calls.some(([, operation]) => operation === "task.prepare" || operation === "review.adopt")).toBe(false);
      expect(document.querySelector("[data-nl-cover-supplement='publish']")).toBeNull();
    },
  );

  it("offers nothing at all when the run is not the personal profile", async () => {
    const legacy = {
      ...PERSONAL_RUN,
      workflow: { ...PERSONAL_RUN.workflow, template_id: "local-short-film" },
      scope: { ...PERSONAL_RUN.scope, template_id: "local-short-film" },
    };
    const { client, calls } = gatewayStub(contextOf(legacy));
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    expect(requestButton()).toBeNull();
    expect(calls.filter(([, operation]) => operation === "cover.packaging.request")).toHaveLength(0);
  });

  it("offers nothing when the sample of the run was not accepted", async () => {
    const run = {
      ...PERSONAL_RUN,
      gates: [
        { ...PERSONAL_RUN.gates[0]!, state: "pending" },
        PERSONAL_RUN.gates[1]!,
      ],
    };
    const { client, calls } = gatewayStub(contextOf(run));
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    expect(requestButton()).toBeNull();
    expect(calls.filter(([, operation]) => operation === "cover.packaging.request")).toHaveLength(0);
  });

  it("offers nothing when the adoption of the run was not accepted", async () => {
    const run = {
      ...PERSONAL_RUN,
      gates: [
        PERSONAL_RUN.gates[0]!,
        { ...PERSONAL_RUN.gates[1]!, state: "pending" },
      ],
    };
    const { client, calls } = gatewayStub(contextOf(run));
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    expect(requestButton()).toBeNull();
    expect(calls.filter(([, operation]) => operation === "cover.packaging.request")).toHaveLength(0);
  });

  it("offers nothing when the run is over", async () => {
    const { client, calls } = gatewayStub(contextOf({ ...PERSONAL_RUN, state: "completed" }));
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    expect(requestButton()).toBeNull();
    expect(calls.filter(([, operation]) => operation === "cover.packaging.request")).toHaveLength(0);
  });

  it("keeps a refusal a refusal: no package, no candidates, the code is shown", async () => {
    const { client } = gatewayStub(contextOf(PERSONAL_RUN), {
      "workbench.v1/cover.packaging.request": new GatewayApiError(409, "RUN_GATE_BLOCKED", "这个运行的采用闸门没有接受。"),
    });
    render(<M5Panel client={client} targetProjectId={PROJECT} />);
    await flush();
    const button = requestButton();
    expect(button).not.toBeNull();
    await act(async () => { fireEvent.click(button!); });
    await flush();
    expect(requestStatus()).toBe("refused");
    const text = document.querySelector("[data-nl-cover-request='status']")?.textContent ?? "";
    expect(text).toContain("RUN_GATE_BLOCKED");
    // Nothing was published, so there is no package and no candidate.
    expect(document.querySelector("[data-nl-cover-request='candidates']")).toBeNull();
  });
});
