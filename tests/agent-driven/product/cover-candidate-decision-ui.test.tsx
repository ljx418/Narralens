// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Context, ReviewPackage } from "../../../src/contracts/agent-driven-types.js";
import type { CoverCandidateDescriptorV1 } from "../../../src/contracts/cover-candidate.js";
import { CreativeReviewPanel } from "../../../src/app/observation/CreativeReviewPanel.js";
import { AgentWorkbenchClient } from "../../../src/app/agent-workbench-client.js";
import { GatewayApiError, type GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { M5Panel } from "../../../src/app/m5/M5Panel.js";

/**
 * NL-010 子票 B（封面候选写侧 · 决定校验接缝）——浏览器这一侧。
 *
 * 本文件只写测试，跑的是**真的组件**（真的 `CreativeReviewPanel`、真的 `M5Panel`）
 * 和**真的客户端**（真的 `AgentWorkbenchClient`，只把传输换成夹具）。
 *
 * 它证明浏览器这一侧的四件事：
 *
 * 1. 封面包上会列出**候选**，而且「接受」在**没有选中候选之前是不能点的**；
 * 2. 选中的那张图就是决定里带出去的那张：换一张图，带出去的就是**另一张**的摘要；
 * 3. **切包**（换了一个包）、**晚响应**（旧包的答复迟到）、**取消**（读被中止）之后，
 *    旧包的候选和旧的选择都**不会**留在屏幕上，也**不会**变成一条决定；
 * 4. **普通审阅行为不变**：不是封面的包，候选区不出现，接受照旧可点，决定照旧不带封面摘要。
 *
 * Host 那一侧（决定在写事务里核当前 Run/gate、scope、包版本/摘要、权威候选集里的
 * 唯一 PNG SHA 与 session/grant）由 `tests/agent-driven/media/project-cover-decision-guard.test.ts`
 * 证明；本文件不重复它。
 */

/**
 * The DOM is cleaned between the cases.
 *
 * Without it the panels of the earlier cases stay in the document and every query finds
 * two elements, which is how cases fail for a reason that had nothing to do with the
 * behaviour they were checking.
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
const PACKAGE_ID = "package-cover";
const COVER_A = "a".repeat(64);
const COVER_B = "b".repeat(64);

/** The cover package under review. */
const COVER_PACKAGE: ReviewPackage = {
  project_id: PROJECT,
  run_id: RUN_ID,
  plan_version: 1,
  package_id: PACKAGE_ID,
  version: 1,
  kind: "cover",
  chapter_id: null,
  input_digest: "1".repeat(64),
  output_digest: "2".repeat(64),
  quality_digest: "3".repeat(64),
  parts: [
    { kind: "preview", artifact_ref: { id: "set-1", version: 1, sha256: "4".repeat(64) }, download_ref: null },
  ],
  source_shot_ids: ["shot-1"],
  selection_reason: "封面候选",
  allowed_choices: ["accept", "changes_requested", "reject"],
  impact: null,
  reuse_of_package_id: null,
  review_url: "/workbench/projects/project-1/reviews/package-cover",
  state: "pending",
};

/** The cover package that takes the panel after the first one. */
const COVER_PACKAGE_2: ReviewPackage = {
  ...COVER_PACKAGE,
  package_id: "package-cover-2",
  version: 1,
  input_digest: "5".repeat(64),
  output_digest: "6".repeat(64),
  review_url: "/workbench/projects/project-1/reviews/package-cover-2",
};

/** An ordinary chapter package: no cover listing at all. */
const CHAPTER_PACKAGE: ReviewPackage = {
  ...COVER_PACKAGE,
  package_id: "package-1",
  kind: "chapter_pack",
  chapter_id: "chapter-1",
  parts: [
    { kind: "preview", artifact_ref: { id: "video", version: 1, sha256: "d".repeat(64) }, download_ref: null },
    { kind: "narration", artifact_ref: { id: "audio", version: 1, sha256: "e".repeat(64) }, download_ref: null },
    { kind: "subtitles", artifact_ref: { id: "subs", version: 1, sha256: "f".repeat(64) }, download_ref: null },
    { kind: "shot_summary", artifact_ref: { id: "shots", version: 1, sha256: "1".repeat(64) }, download_ref: null },
    { kind: "rights_quality", artifact_ref: { id: "rights", version: 1, sha256: "2".repeat(64) }, download_ref: null },
  ],
};

/** The two candidates of the first cover package. */
const CANDIDATES: CoverCandidateDescriptorV1 = {
  format: "narralens.cover-candidate-descriptor@1",
  project_id: PROJECT,
  run_id: RUN_ID,
  package_id: PACKAGE_ID,
  package_version: 1,
  package_digest: "7".repeat(64),
  candidate_set_id: "8".repeat(32),
  candidate_set_digest: "9".repeat(64),
  covers: [
    {
      cover_id: `cover-${"a".repeat(32)}`,
      frame_index: 3,
      media_type: "image/png",
      bytes: 1024,
      width: 160,
      height: 90,
      sha256: COVER_A,
      ref: `cover_ref_${"b".repeat(32)}`,
    },
    {
      cover_id: `cover-${"c".repeat(32)}`,
      frame_index: 11,
      media_type: "image/png",
      bytes: 2048,
      width: 160,
      height: 90,
      sha256: COVER_B,
      ref: `cover_ref_${"d".repeat(32)}`,
    },
  ],
};

/** The candidates of the second cover package: a different set of bytes entirely. */
const CANDIDATES_2: CoverCandidateDescriptorV1 = {
  ...CANDIDATES,
  package_id: COVER_PACKAGE_2.package_id,
  package_digest: "e".repeat(64),
  candidate_set_id: "f".repeat(32),
  candidate_set_digest: "0".repeat(64),
  covers: [
    {
      cover_id: `cover-${"1".repeat(32)}`,
      frame_index: 5,
      media_type: "image/png",
      bytes: 4096,
      width: 160,
      height: 90,
      sha256: "2".repeat(64),
      ref: `cover_ref_${"3".repeat(32)}`,
    },
  ],
};

/** The cover candidates of the panel, if the panel is showing any. */
function coverRadios(): HTMLInputElement[] {
  const list = document.querySelector(".nl-cover-candidates");
  if (list === null) return [];
  return Array.from(list.querySelectorAll("input[type=radio]"));
}

/** The digest of the candidate the panel says is picked. */
function shownSelection(): string | null {
  return document.querySelector("[data-nl-cover-selected]")?.getAttribute("data-nl-cover-selected") ?? null;
}

/* -------------------------------------------------------------------------------------- */
/* The panel on its own                                                                       */
/* -------------------------------------------------------------------------------------- */

describe("the cover candidate area of the review panel", () => {
  it("lists the candidates of a cover package and keeps the accept disabled until one is picked", () => {
    const onAccept = vi.fn();
    const onSelectCover = vi.fn();
    render(
      <CreativeReviewPanel
        package={COVER_PACKAGE}
        coverCandidates={CANDIDATES}
        selectedCoverSha256={null}
        onSelectCover={onSelectCover}
        onAccept={onAccept}
      />,
    );
    const radios = coverRadios();
    expect(radios).toHaveLength(2);
    expect(radios.map((radio) => radio.value)).toEqual([COVER_A, COVER_B]);
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    // No candidate is picked: an accept that names no cover is not offered.
    expect(accept.disabled).toBe(true);
    fireEvent.click(radios[1]!);
    expect(onSelectCover).toHaveBeenCalledTimes(1);
    expect(onSelectCover.mock.calls[0]![0]).toMatchObject({ sha256: COVER_B, frame_index: 11 });
  });

  it("offers the accept once the picked candidate is the one on screen", () => {
    const onAccept = vi.fn();
    render(
      <CreativeReviewPanel
        package={COVER_PACKAGE}
        coverCandidates={CANDIDATES}
        selectedCoverSha256={COVER_A}
        onAccept={onAccept}
      />,
    );
    expect(shownSelection()).toBe(COVER_A);
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(false);
    fireEvent.click(accept);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it("keeps the reject possible when the listing is not available", () => {
    render(
      <CreativeReviewPanel
        package={COVER_PACKAGE}
        coverCandidates={null}
        selectedCoverSha256={null}
        onAccept={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect(document.querySelector("[data-nl-cover-candidates='unavailable']")).not.toBeNull();
    expect((screen.getByRole("button", { name: "接受" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("leaves an ordinary review exactly as it was", () => {
    const onAccept = vi.fn();
    render(<CreativeReviewPanel package={CHAPTER_PACKAGE} onAccept={onAccept} />);
    expect(coverRadios()).toHaveLength(0);
    expect(document.querySelector(".nl-review-covers")).toBeNull();
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(false);
    fireEvent.click(accept);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });
});

/* -------------------------------------------------------------------------------------- */
/* The client and the listing                                                                  */
/* -------------------------------------------------------------------------------------- */

describe("the workbench client and the cover candidate listing", () => {
  it("asks for the listing of one package and refuses an answer it does not know", async () => {
    const calls: Array<{ surface: string; operation: string; input: unknown }> = [];
    const client = new AgentWorkbenchClient({
      call: async (surface, operation, input) => {
        calls.push({ surface, operation, input });
        return CANDIDATES;
      },
    }, PROJECT);
    const descriptor = await client.readCoverCandidates({
      run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
    });
    expect(descriptor.candidate_set_id).toBe(CANDIDATES.candidate_set_id);
    // The caller names the package and its version, and nothing else: no set, no
    // candidate, no path.
    expect(calls).toEqual([{
      surface: "workbench.v1",
      operation: "cover.candidate.read",
      input: { run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1 },
    }]);
    const broken = new AgentWorkbenchClient({
      call: async () => ({ ...CANDIDATES, extra: true }),
    }, PROJECT);
    await expect(broken.readCoverCandidates({
      run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
    })).rejects.toThrow();
  });
});

/* -------------------------------------------------------------------------------------- */
/* The M5 panel, mounted                                                                       */
/* -------------------------------------------------------------------------------------- */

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

/** A run whose pending gate is the cover gate of the first package. */
const RUN = {
  project_id: PROJECT,
  run_id: RUN_ID,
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
    project_id: PROJECT,
    run_id: RUN_ID,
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
  gates: [
    {
      gate_id: "gate-chapter",
      kind: "chapter_pack",
      state: "accepted",
      chapter_id: "chapter-1",
      review_package_id: "package-old",
      decision_id: "decision-old",
      input_digest: "3".repeat(64),
      output_digest: "4".repeat(64),
      reuse_of_gate_id: null,
      reason: "已决定的历史阶段",
    },
    {
      gate_id: "gate-cover",
      kind: "cover",
      state: "pending",
      chapter_id: null,
      review_package_id: PACKAGE_ID,
      decision_id: null,
      input_digest: "5".repeat(64),
      output_digest: null,
      reuse_of_gate_id: null,
      reason: "等待操作者决定",
    },
  ],
  checkpoint_id: null,
  observed_at: "2026-11-11T00:00:00.000Z",
  next_actions: [],
};

/** The run whose pending gate names the second cover package. */
const RUN_2 = {
  ...RUN,
  gates: [RUN.gates[0]!, { ...RUN.gates[1]!, gate_id: "gate-cover-2", review_package_id: COVER_PACKAGE_2.package_id }],
};

const CONTEXT_WITH_RUN: Context = {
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
  artifacts: [{ id: PACKAGE_ID, version: 1, sha256: "7".repeat(64) }],
  capabilities: [],
  next_actions: ["review_package"],
  active_run: RUN as never,
  native_ack: null,
  native_sync: "unknown",
};

const CONTEXT_RUN_2: Context = {
  ...CONTEXT_WITH_RUN,
  workflow_revision: 5,
  artifacts: [{ id: COVER_PACKAGE_2.package_id, version: 1, sha256: "e".repeat(64) }],
  active_run: RUN_2 as never,
};

/** The context of a run whose pending gate names an ordinary chapter package. */
const CONTEXT_CHAPTER: Context = {
  ...CONTEXT_WITH_RUN,
  active_run: {
    ...RUN,
    gates: [{
      gate_id: "gate-chapter",
      kind: "chapter_pack",
      state: "pending",
      chapter_id: "chapter-1",
      review_package_id: CHAPTER_PACKAGE.package_id,
      decision_id: null,
      input_digest: "5".repeat(64),
      output_digest: null,
      reuse_of_gate_id: null,
      reason: "等待操作者决定",
    }],
  } as never,
};

const LISTING = {
  format: "narralens.local-source-files@1",
  project_id: PROJECT,
  items: [],
  cursor_next: null,
};

const INVENTORY = {
  format: "narralens.asset-inventory@1",
  project_id: PROJECT,
  items: [],
  cursor_next: null,
};

interface GatewayStub {
  workbench: () => Promise<unknown>;
  inventory: () => Promise<unknown>;
  reviewMedia: (ref: string, signal?: AbortSignal) => Promise<unknown>;
  uiCall: (surface: string, operation: string, input: unknown, signal?: AbortSignal) => Promise<unknown>;
}

/** The answer of a decision about one package. */
function decisionOf(document_: ReviewPackage, choice: string): unknown {
  return {
    decision_id: "decision-1",
    project_id: PROJECT,
    run_id: document_.run_id,
    package_id: document_.package_id,
    package_version: document_.version,
    input_digest: document_.input_digest,
    output_digest: document_.output_digest,
    quality_digest: document_.quality_digest,
    choice,
    principal_id: "operator",
    channel: "trusted_ui",
    recorded_at: "2026-11-11T00:00:00.000Z",
    approval: null,
  };
}

const DEFAULT_ANSWERS: Record<string, unknown> = {
  "agent.v1/workflow.read": { project_id: PROJECT, workflow_revision: 4, nodes: [], next_actions: [] },
  "agent.v1/context.read": CONTEXT_WITH_RUN,
  "agent.v1/health.read": { services: [], sample_interval_ms: 5000, stale_after_ms: 15000 },
  "agent.v1/review.read": COVER_PACKAGE,
  "agent.v1/review.decide": decisionOf(COVER_PACKAGE, "accept"),
  "local-assets.v1/local-source-files.read": LISTING,
  "local-assets.v1/local-assets.read.ui": INVENTORY,
  "workbench.v1/cover.candidate.read": CANDIDATES,
};

function gatewayStub(overrides: Partial<GatewayStub> = {}): GatewayApiClient {
  const stub: GatewayStub = {
    workbench: async () => PROJECTION,
    inventory: async () => ({ assets: [] }),
    reviewMedia: async () => ({
      bytes: new Uint8Array([1, 2, 3]), etag: '"x"', contentType: "image/png",
    }),
    uiCall: async (surface, operation) => {
      const key = `${surface}/${operation}`;
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
    ...overrides,
  };
  return stub as unknown as GatewayApiClient;
}

function mountPanel(client: GatewayApiClient = gatewayStub()) {
  return render(<M5Panel client={client} targetProjectId={PROJECT} />);
}

/** Flush the pending promise chain without waiting for a timer. */
async function flush(times = 12): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

/** The package that is on screen right now. */
function shownPackage(): string | null {
  return document.querySelector("[data-nl-review-package]")?.getAttribute("data-nl-review-package") ?? null;
}

/** The decisions the panel has sent. */
function sentDecisions(calls: unknown[][]): unknown[] {
  return calls.filter(([, operation]) => operation === "review.decide").map(([, , input]) => input);
}

describe("the M5 panel and the cover candidates", () => {
  it("sends the decision with the digest of the picked candidate", async () => {
    const calls: unknown[][] = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        calls.push([surface, operation, input]);
        const answer = DEFAULT_ANSWERS[`${surface}/${operation}`];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await flush();
    const radios = coverRadios();
    expect(radios).toHaveLength(2);
    // The second candidate is picked: the decision has to name THAT one.
    fireEvent.click(radios[1]!);
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(false);
    await act(async () => { fireEvent.click(accept); });
    await flush();
    const decisions = sentDecisions(calls);
    expect(decisions).toHaveLength(1);
    expect((decisions[0] as { plan_sha256?: string | null }).plan_sha256).toBe(COVER_B);
  });

  it("sends no decision at all while no candidate is picked", async () => {
    const calls: unknown[][] = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        calls.push([surface, operation, input]);
        const answer = DEFAULT_ANSWERS[`${surface}/${operation}`];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await flush();
    expect(coverRadios()).toHaveLength(2);
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    fireEvent.click(accept);
    await flush();
    expect(sentDecisions(calls)).toHaveLength(0);
  });

  it("drops the listing and the pick when another package takes the panel", async () => {
    vi.useFakeTimers();
    try {
      let currentContext: Context = CONTEXT_WITH_RUN;
      const calls: unknown[][] = [];
      const client = gatewayStub({
        uiCall: async (surface, operation, input) => {
          calls.push([surface, operation, input]);
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            return (input as { package_id: string }).package_id === PACKAGE_ID
              ? COVER_PACKAGE
              : COVER_PACKAGE_2;
          }
          if (key === "workbench.v1/cover.candidate.read") {
            return (input as { package_id: string }).package_id === PACKAGE_ID
              ? CANDIDATES
              : CANDIDATES_2;
          }
          if (key === "agent.v1/review.decide") return decisionOf(COVER_PACKAGE_2, "accept");
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);
      fireEvent.click(coverRadios()[0]!);
      expect(shownSelection()).toBe(COVER_A);

      // Another package takes the panel.
      currentContext = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      // The old pick is gone with the old listing: the new package needs its own pick.
      expect(shownSelection()).toBeNull();
      expect((screen.getByRole("button", { name: "接受" }) as HTMLButtonElement).disabled).toBe(true);
      // And nothing was decided in between.
      expect(sentDecisions(calls)).toHaveLength(0);
      // The new listing is the new package's own candidates.
      expect(coverRadios().map((radio) => radio.value)).toEqual([CANDIDATES_2.covers[0]!.sha256]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let the late listing of an older package land", async () => {
    vi.useFakeTimers();
    try {
      let currentContext: Context = CONTEXT_WITH_RUN;
      let resolveOld: ((value: unknown) => void) | null = null;
      const calls: unknown[][] = [];
      const client = gatewayStub({
        uiCall: async (surface, operation, input) => {
          calls.push([surface, operation, input]);
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            return (input as { package_id: string }).package_id === PACKAGE_ID
              ? COVER_PACKAGE
              : COVER_PACKAGE_2;
          }
          if (key === "workbench.v1/cover.candidate.read") {
            if ((input as { package_id: string }).package_id === PACKAGE_ID) {
              return await new Promise((resolve) => { resolveOld = resolve; });
            }
            return CANDIDATES_2;
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(coverRadios()).toHaveLength(0);

      // Another package takes the panel while the first listing is still on its way.
      currentContext = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      expect(coverRadios().map((radio) => radio.value)).toEqual([CANDIDATES_2.covers[0]!.sha256]);

      // The late answer of the first package arrives: it is history, and it must not
      // land on the panel of the second one.
      await act(async () => {
        resolveOld?.(CANDIDATES);
        await Promise.resolve();
      });
      await flush();
      expect(coverRadios().map((radio) => radio.value)).toEqual([CANDIDATES_2.covers[0]!.sha256]);
      expect(shownSelection()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("releases the cover listing when the page goes away", async () => {
    const signals: AbortSignal[] = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, _input, signal) => {
        if (operation === "cover.candidate.read") {
          if (signal !== undefined) signals.push(signal);
          return await new Promise(() => { /* never answers */ });
        }
        const answer = DEFAULT_ANSWERS[`${surface}/${operation}`];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    const view = mountPanel(client);
    await flush();
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);
    // The page goes away: the read is released, not left on its way.
    view.unmount();
    expect(signals[0]!.aborted).toBe(true);
  });

  it("cancels the cover listing read when a newer one starts", async () => {
    vi.useFakeTimers();
    try {
      const signals: AbortSignal[] = [];
      let currentContext: Context = CONTEXT_WITH_RUN;
      const client = gatewayStub({
        uiCall: async (surface, operation, input, signal) => {
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            return (input as { package_id: string }).package_id === PACKAGE_ID
              ? COVER_PACKAGE
              : COVER_PACKAGE_2;
          }
          if (key === "workbench.v1/cover.candidate.read") {
            if (signal !== undefined) signals.push(signal);
            // The first listing never answers: it is the one that has to be cancelled.
            if ((input as { package_id: string }).package_id === PACKAGE_ID) {
              return await new Promise(() => { /* never answers */ });
            }
            return CANDIDATES_2;
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(signals).toHaveLength(1);
      expect(signals[0]!.aborted).toBe(false);

      // Another package takes the panel: the read of the old one is CANCELLED, not
      // left on its way.
      currentContext = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(signals).toHaveLength(2);
      expect(signals[0]!.aborted).toBe(true);
      expect(signals[1]!.aborted).toBe(false);
      expect(coverRadios().map((radio) => radio.value)).toEqual([CANDIDATES_2.covers[0]!.sha256]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps no candidate and sends no decision when the run was cancelled", async () => {
    const calls: unknown[][] = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        calls.push([surface, operation, input]);
        const key = `${surface}/${operation}`;
        // A cancelled run refuses the listing. The panel says so and invents nothing.
        if (key === "workbench.v1/cover.candidate.read") {
          throw new GatewayApiError(409, "RUN_PLAN_STALE", "运行已取消，封面候选不再可读。");
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await flush();
    // The listing WAS asked for, and the Host refused it: the empty list is the
    // refusal, not a listing that never happened.
    expect(calls.filter(([, operation]) => operation === "cover.candidate.read")).toHaveLength(1);
    // No candidate was made up, and the panel says the listing is not available.
    expect(coverRadios()).toHaveLength(0);
    expect(document.querySelector("[data-nl-cover-candidates='unavailable']")).not.toBeNull();
    // An accept that names no cover is not offered, and clicking it sends nothing.
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    await act(async () => { fireEvent.click(accept); });
    await flush();
    expect(sentDecisions(calls)).toHaveLength(0);
  });

  it("leaves an ordinary review alone: no listing, no cover digest", async () => {
    const calls: unknown[][] = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        calls.push([surface, operation, input]);
        const key = `${surface}/${operation}`;
        if (key === "agent.v1/context.read") return CONTEXT_CHAPTER;
        if (key === "agent.v1/review.read") return CHAPTER_PACKAGE;
        if (key === "agent.v1/review.decide") return decisionOf(CHAPTER_PACKAGE, "accept");
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await flush();
    expect(shownPackage()).toBe(CHAPTER_PACKAGE.package_id);
    // No cover listing at all, and no cover read was even asked for.
    expect(document.querySelector(".nl-review-covers")).toBeNull();
    expect(calls.filter(([, operation]) => operation === "cover.candidate.read")).toHaveLength(0);
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(false);
    await act(async () => { fireEvent.click(accept); });
    await flush();
    const decisions = sentDecisions(calls);
    expect(decisions).toHaveLength(1);
    expect((decisions[0] as { plan_sha256?: string | null }).plan_sha256).toBeNull();
  });
});

/* -------------------------------------------------------------------------------------- */
/* The frozen reproduction of the independent review's P1                                   */
/* -------------------------------------------------------------------------------------- */

/**
 * The finding, in the reviewer's own words:
 *
 *   真实 UI A确认等待 → 切Run/包B → A回执让界面退回A
 *
 * A decision about the package on screen is on its way. The operator moves on to
 * another package, or to another run, before the Host answers. When the answer arrives
 * it belongs to the package that was left, so it may NOT take the panel back:
 *
 * - the receipt of another domain is not shown on the panel of this one;
 * - the package on screen is not replaced by the package that was left;
 * - the candidate the operator picked on the panel that is on screen is not dropped;
 * - and the busy state of the domain that is on screen is not held by the answer that
 *   is late — it is released when the package that was waiting for it is gone.
 *
 * The decision the Host already wrote is KEPT: this is about what the panel shows, not
 * about what the Host did. The request is never cancelled, because a decision that the
 * Host may have recorded must not be taken back by the browser.
 *
 * This block is frozen: it is the reproduction of the reviewer's finding, and it stays
 * as it is, so that a later change cannot quietly make the finding unreachable.
 */
/** The decision that is on its way. */
interface PendingDecision {
  resolve: ((value: unknown) => void) | null;
  reject: ((reason: unknown) => void) | null;
}

/** The package of the other run: the same package, in the run the operator moved to. */
const COVER_PACKAGE_OTHER_RUN: ReviewPackage = {
  ...COVER_PACKAGE_2,
  run_id: "run-2",
};

/** The candidates of the package of the other run. */
const CANDIDATES_OTHER_RUN: CoverCandidateDescriptorV1 = {
  ...CANDIDATES_2,
  run_id: "run-2",
};

/**
 * The stub of a panel whose decision about the first package never answers by itself.
 */
function lateDecisionStub(
  facts: { context: Context },
  pending: PendingDecision,
  calls: unknown[][],
): GatewayApiClient {
  return gatewayStub({
    uiCall: async (surface, operation, input) => {
      calls.push([surface, operation, input]);
      const key = `${surface}/${operation}`;
      if (key === "agent.v1/context.read") return facts.context;
      if (key === "agent.v1/review.read") {
        const asked = input as { package_id: string; run_id: string };
        if (asked.package_id === PACKAGE_ID) return COVER_PACKAGE;
        return asked.run_id === "run-2" ? COVER_PACKAGE_OTHER_RUN : COVER_PACKAGE_2;
      }
      if (key === "workbench.v1/cover.candidate.read") {
        const asked = input as { package_id: string; run_id: string };
        if (asked.package_id === PACKAGE_ID) return CANDIDATES;
        return asked.run_id === "run-2" ? CANDIDATES_OTHER_RUN : CANDIDATES_2;
      }
      if (key === "agent.v1/review.decide") {
        // The decision is on its way: it answers when the operator has moved on.
        return await new Promise((resolve, reject) => {
          pending.resolve = resolve;
          pending.reject = reject;
        });
      }
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
  });
}

/** The decision the panel shows, if it shows one. */
function shownDecision(): string | null {
  return document.querySelector("[data-nl-review-decision]")?.getAttribute("data-nl-review-decision") ?? null;
}

/** The same package id, published again with a new version. */
const COVER_PACKAGE_V2: ReviewPackage = {
  ...COVER_PACKAGE,
  version: 2,
  output_digest: "9".repeat(64),
};

/**
 * The stub of a panel whose decision never answers by itself and whose first package
 * is published again with a new version while the answer is on its way.
 */
function lateDecisionVersionStub(
  facts: { context: Context; package: ReviewPackage },
  pending: PendingDecision,
  calls: unknown[][],
): GatewayApiClient {
  return gatewayStub({
    uiCall: async (surface, operation, input) => {
      calls.push([surface, operation, input]);
      const key = `${surface}/${operation}`;
      if (key === "agent.v1/context.read") return facts.context;
      if (key === "agent.v1/review.read") {
        const asked = input as { package_id: string; run_id: string };
        if (asked.package_id === PACKAGE_ID) return facts.package;
        return asked.run_id === "run-2" ? COVER_PACKAGE_OTHER_RUN : COVER_PACKAGE_2;
      }
      if (key === "workbench.v1/cover.candidate.read") {
        const asked = input as { package_id: string; run_id: string };
        if (asked.package_id === PACKAGE_ID) return CANDIDATES;
        return asked.run_id === "run-2" ? CANDIDATES_OTHER_RUN : CANDIDATES_2;
      }
      if (key === "agent.v1/review.decide") {
        return await new Promise((resolve, reject) => {
          pending.resolve = resolve;
          pending.reject = reject;
        });
      }
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
  });
}

describe("the frozen reproduction: the late answer of a package that was left", () => {
  /** The run the operator moved to: another run of the same project. */
  const RUN_OTHER = {
    ...RUN,
    run_id: "run-2",
    gates: [RUN.gates[0]!, { ...RUN.gates[1]!, gate_id: "gate-cover-2", review_package_id: COVER_PACKAGE_2.package_id }],
  };

  /** The facts of the run the operator moved to. */
  const CONTEXT_OTHER_RUN: Context = {
    ...CONTEXT_WITH_RUN,
    workflow_revision: 5,
    artifacts: [{ id: COVER_PACKAGE_2.package_id, version: 1, sha256: "e".repeat(64) }],
    active_run: RUN_OTHER as never,
  };

  it("does not roll the panel back to the package that was left", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover of the first package. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // Another package takes the panel while the decision is still on its way.
      facts.context = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      // The busy state of the package that was left is not held by the panel that is on
      // screen now: the new package can be decided.
      expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(false);
      // The operator picks a candidate of the package that is on screen.
      fireEvent.click(coverRadios()[0]!);
      expect(shownSelection()).toBe(CANDIDATES_2.covers[0]!.sha256);

      // The late answer of the first package arrives.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The panel is still the second package: the late answer did not roll it back.
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      // The receipt of the first package is not shown on the second one.
      expect(shownDecision()).toBeNull();
      // The candidate the operator picked on the second package is still picked.
      expect(shownSelection()).toBe(CANDIDATES_2.covers[0]!.sha256);
      // The second package is still decidable: the late answer did not freeze it.
      expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(false);
      // And the decision the Host was asked for was not taken back by the browser.
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not roll the panel back when the operator moved to another run", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // Another RUN takes the panel while the decision is still on its way.
      facts.context = CONTEXT_OTHER_RUN;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);

      // The late answer of the first run arrives.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The panel is still the other run's package.
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      expect(shownDecision()).toBeNull();
      expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(false);
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the receipt of the package it is on", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts, and the Host answers without any delay.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();

      // The ordinary answer is shown: the panel is still on the package it decided.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(shownDecision()).toBe("decision-1");
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not show the failure of a decision that belongs to a package that was left", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();

      // Another package takes the panel while the decision is still on its way.
      facts.context = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);

      // The late answer is a refusal: it belongs to the package that was left.
      await act(async () => {
        pending.reject?.(new GatewayApiError(409, "REVIEW_STALE", "这份内容包已经过期。"));
        await Promise.resolve();
      });
      await flush();

      // The panel of the package that is on screen now shows no failure of the other one.
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      expect(document.querySelector("[data-error-code]")).toBeNull();
      expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * The second round of the same finding: the answer of an action that belongs to a life
 * the panel has left.
 *
 * Two independent cases, both reproduced by the reviewer:
 *
 * 1. the run was cancelled while the answer was on its way — the Host keeps the gate
 *    it accepted, and the answer is a valid write, but a cancelled run reviews
 *    nothing any more and the panel must not reopen its history;
 * 2. the operator left the package and came back — the identity is the very same, so
 *    the name cannot tell the two apart, and the answer of the first visit must not
 *    land on the second one.
 *
 * And the positive control of the case both of them must not swallow: the panel's own
 * decision really ends its gate, the pending gate disappears, and the receipt of that
 * normal acceptance stays on screen.
 *
 * This block is frozen: it is the reproduction of the reviewer's finding, and it stays
 * as it is, so that a later change cannot quietly make the finding unreachable.
 */
describe("the frozen reproduction: the answer of an action whose life has ended", () => {
  /**
   * The run that was cancelled while the answer was on its way.
   *
   * The Host keeps the gate it accepted and records the decision that settled it. The
   * run itself reviews nothing any more, and there is no pending gate left.
   */
  const RUN_CANCELLED = {
    ...RUN,
    state: "cancelled",
    gates: [
      RUN.gates[0]!,
      { ...RUN.gates[1]!, state: "accepted", decision_id: "decision-1" },
    ],
  };

  /** The facts of the cancelled run. */
  const CONTEXT_CANCELLED: Context = {
    ...CONTEXT_WITH_RUN,
    workflow_revision: 6,
    active_run: RUN_CANCELLED as never,
  };

  /**
   * The facts of the run whose gate this panel's own decision settled.
   *
   * The gate is accepted and carries the very decision that was recorded, and there is
   * no pending gate any more.
   */
  const RUN_SETTLED = {
    ...RUN,
    gates: [
      RUN.gates[0]!,
      { ...RUN.gates[1]!, state: "accepted", decision_id: "decision-1" },
    ],
  };

  /** The facts after the panel's own decision settled its gate. */
  const CONTEXT_SETTLED: Context = {
    ...CONTEXT_WITH_RUN,
    workflow_revision: 7,
    active_run: RUN_SETTLED as never,
  };

  /**
   * The facts of the first package again, after the operator came back to it.
   *
   * The workflow has moved on while the operator was away, so the package is read
   * again instead of being suppressed as the same request.
   */
  const CONTEXT_BACK_TO_FIRST: Context = {
    ...CONTEXT_WITH_RUN,
    workflow_revision: 8,
  };

  it("does not reopen the review of a run that was cancelled", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // The run is cancelled while the answer is on its way. The Host keeps the gate it
      // accepted, so the facts name no pending gate any more.
      facts.context = CONTEXT_CANCELLED;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      // The review is gone: a cancelled run reviews nothing.
      expect(shownPackage()).toBeNull();

      // The answer arrives. It is a valid write: the Host really recorded the decision.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The review stays empty: the cancelled run did not reopen its history.
      expect(shownPackage()).toBeNull();
      // And no receipt of the late answer is shown on a panel that reviews nothing.
      expect(shownDecision()).toBeNull();
      // The decision the Host was asked for was not taken back by the browser.
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not take an old answer back when the operator returns to the same package", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover of the first package. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // Another package takes the panel.
      facts.context = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);

      // The operator comes back to the first package. Its identity is the very same, so
      // only the lifecycle tells the two visits apart.
      facts.context = CONTEXT_BACK_TO_FIRST;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The answer of the first visit arrives.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The panel is on the package the operator came back to, and it shows no receipt
      // of the action that belonged to the earlier visit.
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(shownDecision()).toBeNull();
      // The decision the Host was asked for was not taken back by the browser.
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the receipt when the panel's own decision settled its gate", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover of the first package.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // The Host recorded the decision, so the gate is accepted and carries that very
      // decision id. There is no pending gate any more.
      facts.context = CONTEXT_SETTLED;

      // The answer arrives.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The panel's own decision really ended its gate: the receipt stays on screen,
      // and the panel that shows it is the package the decision was made about.
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(shownDecision()).toBe("decision-1");
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not show the answer of a version that is no longer on screen", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context, package: COVER_PACKAGE as ReviewPackage };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionVersionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(document.querySelector("[data-nl-review-package-version]")?.getAttribute("data-nl-review-package-version")).toBe("1");

      // The operator accepts the first version. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // The Host published the same package id again, with a new version.
      facts.package = COVER_PACKAGE_V2;
      facts.context = { ...CONTEXT_WITH_RUN, workflow_revision: 9 };
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(document.querySelector("[data-nl-review-package-version]")?.getAttribute("data-nl-review-package-version")).toBe("2");

      // The answer of the first version arrives.
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The answer of the version that is no longer on screen is not shown on it.
      expect(shownDecision()).toBeNull();
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("decides the next package after the first decision settled its gate", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const pending: PendingDecision = { resolve: null, reject: null };
      const calls: unknown[][] = [];
      mountPanel(lateDecisionStub(facts, pending, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the first package.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // The Host settled the gate of the first package.
      facts.context = CONTEXT_SETTLED;
      await act(async () => {
        pending.resolve?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();
      expect(shownDecision()).toBe("decision-1");

      // The next gate takes the panel.
      facts.context = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      // The receipt of the first package does not follow the operator to the next one.
      expect(shownDecision()).toBeNull();

      // The operator decides the next package. The workbench is free again.
      fireEvent.click(coverRadios()[0]!);
      const acceptNext = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(acceptNext.disabled).toBe(false);
      await act(async () => { fireEvent.click(acceptNext); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(2);

      // The answer of the second decision is shown on the package it was made about.
      await act(async () => {
        pending.resolve?.({
          decision_id: "decision-2",
          project_id: PROJECT,
          run_id: RUN_ID,
          package_id: COVER_PACKAGE_2.package_id,
          package_version: COVER_PACKAGE_2.version,
          input_digest: COVER_PACKAGE_2.input_digest,
          output_digest: COVER_PACKAGE_2.output_digest,
          quality_digest: COVER_PACKAGE_2.quality_digest,
          choice: "accept",
          principal_id: "operator",
          channel: "trusted_ui",
          recorded_at: "2026-11-11T00:00:00.000Z",
          approval: null,
        });
        await Promise.resolve();
      });
      await flush();
      expect(shownPackage()).toBe(COVER_PACKAGE_2.package_id);
      expect(shownDecision()).toBe("decision-2");
      expect(sentDecisions(calls)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * The lifecycle of the review, as one group of behaviours.
 *
 * The reviewer found two gaps that are the same gap seen from two sides: the panel
 * decided on its own what it may show, instead of asking the facts. So this group
 * does not test one function at a time — it tests the one authority of the review
 * against the four situations in which the panel used to decide for itself:
 *
 * 1. a run that is over and still carries its pending gate — the Host keeps the gate
 *    of a cancelled run in its history, and the panel is not that history;
 * 2. an ordinary read that is still on its way when somebody else settles the gate —
 *    the read of a settled package may not reopen it;
 * 3. the panel's own decision, which does settle the gate and does keep its receipt —
 *    including the order in which the facts and the answer arrive;
 * 4. the same package again — after the operator came back to it, after it was
 *    published again with a new version, and after the panel went away.
 *
 * This block is frozen: it is the reproduction of the reviewer's findings, and it
 * stays as it is, so that a later change cannot quietly make the findings
 * unreachable.
 */

/** The answers that are held back. */
interface Held {
  /** The answer of a read of a review package. */
  read: ((value: unknown) => void) | null;
  /** The answer of a decision. */
  decide: ((value: unknown) => void) | null;
}

/**
 * The stub of a panel whose reads and answers can be held back.
 *
 * The read of the review package with the number `holdAt` waits for the test to
 * release it; every other read answers at once. `holdAt` of zero holds nothing back.
 * The answer of a decision always waits.
 */
function heldStub(
  facts: { context: Context },
  held: Held,
  calls: unknown[][],
  holdAt = 0,
): GatewayApiClient {
  let reads = 0;
  return gatewayStub({
    uiCall: async (surface, operation, input) => {
      calls.push([surface, operation, input]);
      const key = `${surface}/${operation}`;
      if (key === "agent.v1/context.read") return facts.context;
      if (key === "agent.v1/review.read") {
        reads += 1;
        if (holdAt !== 0 && reads === holdAt) {
          return await new Promise((resolve) => { held.read = resolve; });
        }
        const asked = input as { package_id: string };
        return asked.package_id === PACKAGE_ID ? COVER_PACKAGE : COVER_PACKAGE_2;
      }
      if (key === "workbench.v1/cover.candidate.read") {
        const asked = input as { package_id: string };
        return asked.package_id === PACKAGE_ID ? CANDIDATES : CANDIDATES_2;
      }
      if (key === "agent.v1/review.decide") {
        return await new Promise((resolve) => { held.decide = resolve; });
      }
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
  });
}

/** The reads of the review package the panel has issued. */
function reviewReads(calls: unknown[][]): unknown[] {
  return calls.filter(([, operation]) => operation === "review.read");
}

/**
 * The run that was cancelled while it still carried its pending gate.
 *
 * The Host keeps the gate of a cancelled run in its history: the gate is still
 * pending and it still names the very package. The panel is not that history.
 */
const RUN_CANCELLED_WITH_PENDING_GATE = {
  ...RUN,
  state: "cancelled",
  gates: [RUN.gates[0]!, { ...RUN.gates[1]!, state: "pending", decision_id: null }],
};

/** The facts of the cancelled run that still carries its pending gate. */
const CONTEXT_CANCELLED_WITH_PENDING_GATE: Context = {
  ...CONTEXT_WITH_RUN,
  workflow_revision: 6,
  active_run: RUN_CANCELLED_WITH_PENDING_GATE as never,
};

/**
 * The run whose gate was settled by somebody else.
 *
 * The run is still alive, the gate of the package is accepted, and the decision that
 * settled it is not the panel's own.
 */
const RUN_SETTLED_ELSEWHERE = {
  ...RUN,
  gates: [RUN.gates[0]!, { ...RUN.gates[1]!, state: "accepted", decision_id: "external-decision" }],
};

/** The facts of the run whose gate somebody else settled. */
const CONTEXT_SETTLED_ELSEWHERE: Context = {
  ...CONTEXT_WITH_RUN,
  workflow_revision: 7,
  active_run: RUN_SETTLED_ELSEWHERE as never,
};

/**
 * The facts of the run whose gate the panel's own decision settled.
 *
 * The gate carries the very decision the panel made, and there is no pending gate
 * any more.
 */
const CONTEXT_SETTLED_BY_THIS_PANEL: Context = {
  ...CONTEXT_WITH_RUN,
  workflow_revision: 8,
  active_run: {
    ...RUN,
    gates: [RUN.gates[0]!, { ...RUN.gates[1]!, state: "accepted", decision_id: "decision-1" }],
  } as never,
};

describe("the lifecycle of the review, as one authority", () => {
  it("closes the review of a run that is over even though its gate is still pending", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const held: Held = { read: null, decide: null };
      const calls: unknown[][] = [];
      mountPanel(heldStub(facts, held, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The run is cancelled. The Host keeps the gate of the cancelled run in its
      // history, so the facts still name the pending gate of the very same package.
      facts.context = CONTEXT_CANCELLED_WITH_PENDING_GATE;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();

      // The review is gone: a run that is over reviews nothing, whatever its gates say.
      expect(shownPackage()).toBeNull();
      // The candidates of the closed package are gone with it.
      expect(coverRadios()).toHaveLength(0);
      // And the closed domain is not read any more.
      const reads = reviewReads(calls).length;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(reviewReads(calls)).toHaveLength(reads);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not reopen the settled package when an ordinary read is still on its way", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const held: Held = { read: null, decide: null };
      const calls: unknown[][] = [];
      // The first read answers at once; the second one is held back.
      mountPanel(heldStub(facts, held, calls, 2));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The workflow moves on, so the package is read again — and that read waits.
      facts.context = { ...CONTEXT_WITH_RUN, workflow_revision: 5 };
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(held.read).not.toBeNull();

      // The gate of the package is settled by somebody else. The run is still alive
      // and there is no pending gate any more.
      facts.context = CONTEXT_SETTLED_ELSEWHERE;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      // The review is closed: nobody of this panel decided this gate.
      expect(shownPackage()).toBeNull();

      // The read that was on its way answers now, with the normal accepted package.
      await act(async () => {
        held.read?.(COVER_PACKAGE);
        await Promise.resolve();
      });
      await flush();

      // It does not reopen the settled package: an ordinary read of a settled package
      // is history, and history does not come back on screen.
      expect(shownPackage()).toBeNull();
      expect(shownDecision()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the receipt of its own decision when the facts settle the gate first", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const held: Held = { read: null, decide: null };
      const calls: unknown[][] = [];
      mountPanel(heldStub(facts, held, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      // The Host recorded the decision, so the gate is accepted and carries that very
      // decision id — and the facts say so before the answer of the decision arrives.
      facts.context = CONTEXT_SETTLED_BY_THIS_PANEL;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      // The review closes for the moment: the panel does not hold the confirmation yet.
      expect(shownPackage()).toBeNull();

      // The answer arrives. It is the decision the gate carries.
      await act(async () => {
        held.decide?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The receipt of the panel's own decision is shown on the package it was made
      // about: the answer proves itself with the decision id of the gate.
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(shownDecision()).toBe("decision-1");
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let the receipt of an earlier visit come back with the operator", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const held: Held = { read: null, decide: null };
      const calls: unknown[][] = [];
      // The first read answers at once, the read that follows the decision answers at
      // once as well, and the read of the second package waits for the whole test.
      mountPanel(heldStub(facts, held, calls, 3));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover, and the answer arrives: the receipt of this
      // decision is shown on the package it was made about.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      await act(async () => { fireEvent.click(accept); });
      await flush();
      await act(async () => {
        held.decide?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);
      expect(shownDecision()).toBe("decision-1");

      // Another package takes the panel — and its read never answers, so the receipt of
      // the first visit is still in the panel's hands.
      facts.context = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(held.read).not.toBeNull();

      // The operator comes back to the very same package. Its identity is the same, so
      // only the lifecycle tells the two visits apart — and the gate of the package is
      // settled by the decision of the *earlier* visit.
      facts.context = CONTEXT_SETTLED_BY_THIS_PANEL;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();

      // The receipt of the earlier visit does not come back with the operator: the old
      // data may not carry the epoch backwards.
      expect(shownPackage()).toBeNull();
      expect(shownDecision()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not read anything back after the panel has gone away", async () => {
    vi.useFakeTimers();
    try {
      const facts = { context: CONTEXT_WITH_RUN as Context };
      const held: Held = { read: null, decide: null };
      const calls: unknown[][] = [];
      const view = mountPanel(heldStub(facts, held, calls));
      await flush();
      expect(shownPackage()).toBe(PACKAGE_ID);

      // The operator accepts the cover. The answer is on its way.
      fireEvent.click(coverRadios()[0]!);
      const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
      await act(async () => { fireEvent.click(accept); });
      await flush();
      expect(sentDecisions(calls)).toHaveLength(1);

      const reads = reviewReads(calls).length;
      // The page goes away.
      view.unmount();

      // The answer of the decision arrives after the panel is gone.
      await act(async () => {
        held.decide?.(decisionOf(COVER_PACKAGE, "accept"));
        await Promise.resolve();
      });
      await flush();

      // The panel that is gone reads nothing back: the lifecycle it belonged to has
      // ended, and nothing of it may land on anything.
      expect(reviewReads(calls)).toHaveLength(reads);
      expect(sentDecisions(calls)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

