/**
 * NL-013 MAJOR 7 · the client-side reading of the two feedback mutations.
 *
 * A create and a resolve are two different operations and they answer with two
 * different states: a create answers with the fact that was just written, which has no
 * resolution yet, and a resolve answers with the fact AND the resolution it just
 * appended. The two replies share one wire shape (`FeedbackItem`), so a reply that
 * carries the wrong state for its operation is a shape the client used to accept.
 *
 * These cases drive the client the way the app drives it — over the transport that
 * delivers the Host's HTTP reply — and check two things:
 *
 * - a reply with the WRONG state for its operation fails closed: the mutation is
 *   refused, and the caller learns nothing that the Host did not say;
 * - a reply with the RIGHT state still succeeds, and the identity checks that were
 *   already there (project, run, version, feedback ID) still refuse.
 *
 * Nothing here starts a Host, a browser or a database: the reply DTO is the one the
 * Host writes (`src/host/agent-driven/nl013-feedback-service.ts` — `resolution: null`
 * on the create, a resolution fact on the resolve).
 */
import { describe, expect, it } from "vitest";
import {
  AgentWorkbenchClient,
  type WorkbenchUiTransport,
} from "../../../src/app/agent-workbench-client.js";
import type { FeedbackAnchorTarget } from "../../../src/contracts/agent-driven-types.js";

const DIGEST = "9".repeat(64);
const FORMAT = "narralens.feedback-anchor-target@1";

const META = { idempotency_key: "idem-1", correlation_id: "corr-1" };

/** The target of the fact: a whole shot, with neither offset named. */
const TARGET: FeedbackAnchorTarget = { format: FORMAT, kind: "shot", shot_id: "shot-1" };

/** One feedback fact, as the Host writes it. */
function fact(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    feedback_id: "fb-1",
    project_id: "project-1",
    run_id: "run-1",
    snapshot_id: "snapshot-3",
    source_digest: DIGEST,
    revision: 3,
    target: TARGET,
    observed_start_frame: 0,
    observed_end_frame_exclusive: 900,
    body: "这一镜需要改。",
    created_by: "creator-1",
    created_at: "2026-11-11T00:00:00.000Z",
    ...overrides,
  };
}

/** One resolution fact, as the Host writes it. */
function resolution(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    resolution_id: "res-1",
    project_id: "project-1",
    feedback_id: "fb-1",
    resolved_by: "creator-1",
    resolved_at: "2026-11-11T02:00:00.000Z",
    note: null,
    ...overrides,
  };
}

/**
 * The HTTP adapter's answer for one operation.
 *
 * The transport is what carries the Host's reply to the client, so a case can answer
 * with the exact DTO the Host wrote — or with one that does not belong to the
 * operation it answers.
 */
function adapter(answers: Record<string, unknown>): WorkbenchUiTransport {
  return {
    call: async (surface: string, operation: string): Promise<unknown> => {
      const answer = answers[`${surface}/${operation}`];
      if (answer === undefined) throw new Error(`NO_ANSWER ${surface}/${operation}`);
      return answer;
    },
  };
}

describe("the client refuses a create answer that carries a resolution", () => {
  it("fails closed when the create reply is already resolved", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.create": { item: { feedback: fact(), resolution: resolution() } },
      }),
      "project-1",
    );
    await expect(client.createFeedback({
      meta: META,
      run_id: "run-1",
      snapshot_id: "snapshot-3",
      source_digest: DIGEST,
      revision: 3,
      target: TARGET,
      body: "这一镜需要改。",
    })).rejects.toThrow("INVALID_FEEDBACK_CREATE");
  });

  it("accepts the create reply the Host writes — a fact with no resolution", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.create": { item: { feedback: fact(), resolution: null } },
      }),
      "project-1",
    );
    const created = await client.createFeedback({
      meta: META,
      run_id: "run-1",
      snapshot_id: "snapshot-3",
      source_digest: DIGEST,
      revision: 3,
      target: TARGET,
      body: "这一镜需要改。",
    });
    expect(created.item.feedback.feedback_id).toBe("fb-1");
    expect(created.item.resolution).toBeNull();
  });
});

describe("the client refuses a resolve answer that carries no resolution", () => {
  it("fails closed when the resolve reply has resolved nothing", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.resolve": { item: { feedback: fact(), resolution: null } },
      }),
      "project-1",
    );
    await expect(client.resolveFeedback({
      meta: META,
      feedback_id: "fb-1",
    })).rejects.toThrow("INVALID_FEEDBACK_RESOLVE");
  });

  it("accepts the resolve reply the Host writes — the fact and its resolution", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.resolve": { item: { feedback: fact(), resolution: resolution() } },
      }),
      "project-1",
    );
    const resolved = await client.resolveFeedback({
      meta: META,
      feedback_id: "fb-1",
    });
    expect(resolved.item.feedback.feedback_id).toBe("fb-1");
    expect(resolved.item.resolution?.resolution_id).toBe("res-1");
  });
});

describe("the identity checks that were already there still refuse", () => {
  it("refuses a create answer of another project", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.create": {
          item: { feedback: fact({ project_id: "project-2" }), resolution: null },
        },
      }),
      "project-1",
    );
    await expect(client.createFeedback({
      meta: META,
      run_id: "run-1",
      snapshot_id: "snapshot-3",
      source_digest: DIGEST,
      revision: 3,
      target: TARGET,
      body: "这一镜需要改。",
    })).rejects.toThrow("FEEDBACK_PROJECT_MISMATCH");
  });

  it("refuses a create answer of another version", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.create": {
          item: { feedback: fact({ revision: 4 }), resolution: null },
        },
      }),
      "project-1",
    );
    await expect(client.createFeedback({
      meta: META,
      run_id: "run-1",
      snapshot_id: "snapshot-3",
      source_digest: DIGEST,
      revision: 3,
      target: TARGET,
      body: "这一镜需要改。",
    })).rejects.toThrow("FEEDBACK_REVISION_MISMATCH");
  });

  it("refuses a resolve answer of another feedback", async () => {
    const client = new AgentWorkbenchClient(
      adapter({
        "agent.v1/feedback.resolve": {
          item: {
            feedback: fact({ feedback_id: "fb-2" }),
            resolution: resolution({ feedback_id: "fb-2" }),
          },
        },
      }),
      "project-1",
    );
    await expect(client.resolveFeedback({
      meta: META,
      feedback_id: "fb-1",
    })).rejects.toThrow("FEEDBACK_ID_MISMATCH");
  });
});
