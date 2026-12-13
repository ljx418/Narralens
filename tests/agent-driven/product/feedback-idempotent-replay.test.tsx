// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  FeedbackAnchorPanel,
  type FeedbackPanelClient,
} from "../../../src/app/observation/FeedbackAnchorPanel.js";
import { GatewayApiError } from "../../../src/app/m5/GatewayApiClient.js";
import type {
  ChapterIndexRead,
  FeedbackAnchorTarget,
  FeedbackCreateOutput,
  FeedbackFact,
  FeedbackRead,
  FeedbackResolveOutput,
  Meta,
} from "../../../src/contracts/agent-driven-types.js";

/**
 * NL-013 MAJOR 2 · the workbench replays the very same request after an unknown result.
 *
 * A write whose answer never reached the browser may still have happened on the Host.
 * The panel therefore keeps the exact request — body, version facts and request key —
 * and sends it again instead of inventing a second command. A server error is one of
 * those unknown results: the Host can commit the fact and only then fail to deliver
 * the answer, so a 5xx keeps the request pending as well. These cases are about the
 * BROWSER's behaviour only: the Host's own replay and changed-body conflict rules are
 * the service's, and they are what this stub imitates.
 */

afterEach(() => {
  cleanup();
});

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);

const TARGET: FeedbackAnchorTarget = {
  format: "narralens.feedback-anchor-target@1",
  kind: "shot",
  shot_id: "shot-1",
  offset_start_frame: 300,
  offset_end_frame_exclusive: 330,
};

/** The stored opinion the panel shows when it is opened. */
const FACT_ONE: FeedbackFact = {
  feedback_id: "fb-1",
  project_id: "project-1",
  run_id: "run-1",
  snapshot_id: "snapshot-3",
  source_digest: DIGEST_A,
  revision: 3,
  target: TARGET,
  observed_start_frame: 300,
  observed_end_frame_exclusive: 330,
  body: "这一镜的字幕挡住了关键关系。",
  created_by: "creator-1",
  created_at: "2026-11-11T00:00:00.000Z",
};

/** The directory of one committed revision. */
function indexOf(snapshotId: string, digest: string, revision: number): ChapterIndexRead {
  return {
    status: "ready",
    project_id: "project-1",
    run_id: "run-1",
    project_revision: revision,
    snapshot_id: snapshotId,
    source_digest: digest,
    index: {
      format: "narralens.chapter-index@1",
      project_id: "project-1",
      snapshot_id: snapshotId,
      source_digest: digest,
      revision,
      fps: 30,
      frame_count: 900,
      chapters: [
        {
          chapter_key: "chapter-1",
          ordinal: 0,
          paragraph_ids: ["para-1"],
          shot_ids: ["shot-1"],
          scene_ids: ["scene-1"],
          start_frame: 0,
          end_frame_exclusive: 900,
          contiguous: true,
        },
      ],
      paragraphs: [
        { paragraph_id: "para-1", chapter_key: "chapter-1", shot_ids: ["shot-1"], start_frame: 0, end_frame_exclusive: 900 },
      ],
      shots: [
        { shot_id: "shot-1", paragraph_id: "para-1", clip_ids: ["clip-1"], start_frame: 0, end_frame_exclusive: 900, scene_id: "scene-1" },
      ],
      unassigned_paragraph_ids: [],
      consumer_graph: "present",
    },
  };
}

interface RecordedCall {
  readonly operation: string;
  readonly input: Record<string, unknown>;
}

/**
 * The body of a request, without its meta.
 *
 * The Host digests the request like this: the request key is the receipt's name and
 * everything else is the body, so two requests under one key must agree on it.
 */
function bodyOf(request: Record<string, unknown>): string {
  const { meta: _meta, ...rest } = request;
  return JSON.stringify(Object.keys(rest).sort().map((key) => [key, rest[key]]));
}

/** The request key of one recorded call. */
function keyOf(call: RecordedCall): string {
  return (call.input["meta"] as Meta).idempotency_key;
}

/** A Host answer that carries an HTTP status and a contract code. */
interface HostError {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

/**
 * How the next write of the stub ends.
 *
 * - `answered`: the Host answers normally.
 * - `lost`: the Host wrote the fact and the receipt, and the answer never arrived.
 * - `{ afterCommit: … }`: the Host wrote the fact and the receipt, and THEN the answer
 *   was a server error. The write happened; the browser only ever sees the failure.
 * - `{ beforeCommit: … }`: the Host refused the request BEFORE the transaction, so
 *   neither the fact nor the receipt exists.
 */
type Ending =
  | "answered"
  | "lost"
  | { readonly afterCommit: HostError }
  | { readonly beforeCommit: HostError };

function isBeforeCommit(ending: Ending): ending is { readonly beforeCommit: HostError } {
  return typeof ending !== "string" && "beforeCommit" in ending;
}

function isAfterCommit(ending: Ending): ending is { readonly afterCommit: HostError } {
  return typeof ending !== "string" && "afterCommit" in ending;
}

interface StubState {
  readonly calls: RecordedCall[];
  /** The directory the Host answers with right now. */
  index: ChapterIndexRead;
  /** Every opinion the Host has stored. */
  readonly facts: FeedbackFact[];
  /** How the next write of a create ends. */
  createEnding: Ending;
  /** How the next write of a confirmation ends. */
  resolveEnding: Ending;
  /** The receipts, by request key. */
  readonly receipts: Map<string, { readonly body: string; readonly response: unknown }>;
  /** The request keys that were used twice with two different bodies. */
  readonly conflicts: string[];
  /** The request keys the Host answered with an idempotency conflict of its own. */
  readonly conflictAnswers: string[];
  /** How many opinions the Host has written in this stub. */
  createdCount: number;
  /** How many resolution records the Host has written in this stub. */
  resolvedCount: number;
}

/**
 * The Host's side of the feedback loop, with the Host's own replay rules.
 *
 * A request under a key that was already answered is answered with THAT answer, and a
 * different body under the same key is an `IDEMPOTENCY_CONFLICT` — exactly what the
 * service does. The stub keeps the stored opinions open, so that two reply states of
 * the same opinion can be exercised in the browser; the Host's own "already resolved"
 * refusal is a service rule and is not what these cases are about.
 */
function feedbackStub() {
  const state: StubState = {
    calls: [],
    index: indexOf("snapshot-3", DIGEST_A, 3),
    facts: [FACT_ONE],
    createEnding: "answered",
    resolveEnding: "answered",
    receipts: new Map(),
    conflicts: [],
    conflictAnswers: [],
    createdCount: 0,
    resolvedCount: 0,
  };

  const client: FeedbackPanelClient = {
    async readFeedback(): Promise<FeedbackRead> {
      state.calls.push({ operation: "feedback.read", input: {} });
      return {
        items: state.facts.map((fact) => ({
          item: { feedback: fact, resolution: null },
          current_projection: {
            snapshot_id: fact.snapshot_id,
            project_revision: fact.revision,
            source_digest: fact.source_digest,
            anchor_resolution: {
              state: "resolved",
              feedback_id: fact.feedback_id,
              chapter_key: "chapter-1",
              chapter_ordinal: 0,
              paragraph_ids: ["para-1"],
              shot_ids: ["shot-1"],
              scene_ids: ["scene-1"],
              clip_ids: ["clip-1"],
              start_frame: 300,
              end_frame_exclusive: 330,
              segments: [{ start_frame: 300, end_frame_exclusive: 330, shot_ids: ["shot-1"] }],
              envelope_relocated: false,
              same_source_digest: true,
            },
          },
        })),
        next_after_feedback_id: null,
      };
    },

    async readChapterIndex(): Promise<ChapterIndexRead> {
      state.calls.push({ operation: "chapter.index.read", input: {} });
      return state.index;
    },

    async createFeedback(request): Promise<FeedbackCreateOutput> {
      const input = request as unknown as Record<string, unknown>;
      state.calls.push({ operation: "feedback.create", input });
      const key = request.meta.idempotency_key;
      const body = bodyOf(input);
      const receipt = state.receipts.get(key);
      if (receipt !== undefined) {
        if (receipt.body !== body) {
          state.conflicts.push(key);
          throw new GatewayApiError(409, "IDEMPOTENCY_CONFLICT", "同一个请求键下发了不同的请求。");
        }
        // The exact replay: the answer of that request, and nothing written twice.
        return receipt.response as FeedbackCreateOutput;
      }
      const ending = state.createEnding;
      if (isBeforeCommit(ending)) {
        /* The Host refused before the transaction: no fact, no receipt, and the browser
           may treat the operation as over. */
        if (ending.beforeCommit.code === "IDEMPOTENCY_CONFLICT") state.conflictAnswers.push(key);
        throw new GatewayApiError(
          ending.beforeCommit.status,
          ending.beforeCommit.code,
          ending.beforeCommit.message,
        );
      }
      state.createdCount += 1;
      const created: FeedbackFact = {
        feedback_id: `fb-new-${state.createdCount}`,
        project_id: "project-1",
        run_id: request.run_id,
        snapshot_id: request.snapshot_id,
        source_digest: request.source_digest,
        revision: request.revision,
        target: request.target,
        observed_start_frame: 300,
        observed_end_frame_exclusive: 330,
        body: request.body,
        created_by: "creator-1",
        created_at: "2026-11-11T03:00:00.000Z",
      };
      const response: FeedbackCreateOutput = { item: { feedback: created, resolution: null } };
      state.receipts.set(key, { body, response });
      state.facts.push(created);
      if (ending === "lost") throw new Error("答案没有到达浏览器。");
      if (isAfterCommit(ending)) {
        /* The write is committed and the answer is a server error: the Host holds the
           opinion, and the browser has only seen the failure. */
        throw new GatewayApiError(ending.afterCommit.status, ending.afterCommit.code, ending.afterCommit.message);
      }
      return response;
    },

    async resolveFeedback(request): Promise<FeedbackResolveOutput> {
      const input = request as unknown as Record<string, unknown>;
      state.calls.push({ operation: "feedback.resolve", input });
      const key = request.meta.idempotency_key;
      const body = bodyOf(input);
      const receipt = state.receipts.get(key);
      if (receipt !== undefined) {
        if (receipt.body !== body) {
          state.conflicts.push(key);
          throw new GatewayApiError(409, "IDEMPOTENCY_CONFLICT", "同一个请求键下发了不同的请求。");
        }
        return receipt.response as FeedbackResolveOutput;
      }
      const fact = state.facts.find((entry) => entry.feedback_id === request.feedback_id);
      if (fact === undefined) throw new GatewayApiError(404, "NOT_FOUND", "找不到这条意见。");
      const ending = state.resolveEnding;
      if (isBeforeCommit(ending)) {
        /* The Host refused before the transaction: no resolution record, no receipt. */
        if (ending.beforeCommit.code === "IDEMPOTENCY_CONFLICT") state.conflictAnswers.push(key);
        throw new GatewayApiError(
          ending.beforeCommit.status,
          ending.beforeCommit.code,
          ending.beforeCommit.message,
        );
      }
      state.resolvedCount += 1;
      const response: FeedbackResolveOutput = {
        item: {
          feedback: fact,
          resolution: {
            resolution_id: `res-${fact.feedback_id}`,
            project_id: fact.project_id,
            feedback_id: fact.feedback_id,
            resolved_by: "creator-1",
            resolved_at: "2026-11-11T04:00:00.000Z",
            note: request.resolution_note ?? null,
          },
        },
      };
      state.receipts.set(key, { body, response });
      if (ending === "lost") throw new Error("答案没有到达浏览器。");
      if (isAfterCommit(ending)) {
        /* The resolution is committed and the answer is a server error. */
        throw new GatewayApiError(ending.afterCommit.status, ending.afterCommit.code, ending.afterCommit.message);
      }
      return response;
    },
  };

  return { state, client };
}

/** The button that confirms one named opinion. */
function resolveButton(feedbackId: string): HTMLElement {
  const button = document.querySelector<HTMLElement>(`[data-nl-feedback-resolve="${feedbackId}"]`);
  if (button === null) throw new Error(`没有 ${feedbackId} 的确认处理按钮`);
  return button;
}

/** The field of the reply of one named opinion. */
function noteField(feedbackId: string): HTMLElement {
  const field = document.querySelector<HTMLElement>(`[data-nl-feedback-note="${feedbackId}"]`);
  if (field === null) throw new Error(`没有 ${feedbackId} 的处理说明输入框`);
  return field;
}

function callsOf(state: StubState, operation: string): RecordedCall[] {
  return state.calls.filter((call) => call.operation === operation);
}

/** Mounts the panel and waits for the stored opinion to be on the page. */
async function renderPanel(client: FeedbackPanelClient): Promise<void> {
  render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
  await screen.findByText("这一镜的字幕挡住了关键关系。");
}

/** Writes one opinion and lets the Host's answer (or its failure) arrive. */
async function submitOpinion(text: string): Promise<void> {
  fireEvent.change(screen.getByLabelText("对当前锚点的意见"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
}

/** Retries the pending opinion with the very same request key. */
async function retryOpinion(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "重试写下意见（同一请求键）" }));
}

describe("the feedback panel replays an unknown write instead of starting a new one", () => {
  it("sends the identical request and key again when the answer of a write was lost", async () => {
    const { state, client } = feedbackStub();
    state.createEnding = "lost";
    render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), { target: { value: "字幕挡住了关键关系。" } });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
    // The answer never arrived: the outcome of the write is unknown.
    await screen.findByText(/上一次请求针对修订/);

    // The project moves on while the browser does not know the answer.
    state.index = indexOf("snapshot-4", DIGEST_B, 4);
    state.createEnding = "answered";
    fireEvent.click(screen.getByRole("button", { name: "重试写下意见（同一请求键）" }));
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

    const creates = callsOf(state, "feedback.create");
    const first = creates[0]!;
    const second = creates[1]!;
    // The same command: the same request key and the same body.
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second.input["snapshot_id"]).toBe("snapshot-3");
    expect(second.input["source_digest"]).toBe(DIGEST_A);
    expect(second.input["revision"]).toBe(3);
    expect(second.input["body"]).toBe("字幕挡住了关键关系。");
    expect(second.input["target"]).toEqual(TARGET);
    // The retry did not refresh the snapshot facts of the command.
    expect(callsOf(state, "chapter.index.read")).toHaveLength(1);
    // The Host wrote ONE opinion: the retry was a replay and not a second write.
    expect(state.facts.filter((fact) => fact.feedback_id.startsWith("fb-new"))).toHaveLength(1);
    expect(state.conflicts).toHaveLength(0);
    // The original answer is recovered, with the fact it was about.
    await screen.findByText(/已写下意见 fb-new-1（修订 3）/);
  });

  it("starts a new operation with a new key when the creator changes the intent", async () => {
    const { state, client } = feedbackStub();
    state.createEnding = "lost";
    render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), { target: { value: "字幕挡住了关键关系。" } });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
    await screen.findByText(/上一次请求针对修订/);

    // The project moves on, and the creator writes something else.
    state.index = indexOf("snapshot-4", DIGEST_B, 4);
    state.createEnding = "answered";
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), { target: { value: "字幕挡住了关键关系，改一下字。" } });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

    const creates = callsOf(state, "feedback.create");
    const first = creates[0]!;
    const second = creates[1]!;
    // A different opinion is a different operation: a different request key.
    expect(keyOf(second)).not.toBe(keyOf(first));
    expect(second.input["body"]).toBe("字幕挡住了关键关系，改一下字。");
    // The new operation is bound to the version that is current now.
    expect(second.input["snapshot_id"]).toBe("snapshot-4");
    expect(second.input["source_digest"]).toBe(DIGEST_B);
    expect(second.input["revision"]).toBe(4);
    expect(state.conflicts).toHaveLength(0);
  });

  it("gives an untouched reply and an edited-and-cleared reply two different keys", async () => {
    const { state, client } = feedbackStub();
    state.resolveEnding = "lost";
    render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    // The reply is untouched: null is what goes on the wire.
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(1));
    await screen.findByText(/上一次确认处理的结果未知/);

    // The creator writes a note and clears it again: the empty string is what goes
    // on the wire now, and it is not the null of the untouched reply.
    fireEvent.change(noteField("fb-1"), { target: { value: "改过了。" } });
    fireEvent.change(noteField("fb-1"), { target: { value: "" } });
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(2));

    const resolves = callsOf(state, "feedback.resolve");
    const first = resolves[0]!;
    const second = resolves[1]!;
    expect(first.input["resolution_note"]).toBeNull();
    expect(second.input["resolution_note"]).toBe("");
    // Two different bodies cannot share one request key.
    expect(keyOf(second)).not.toBe(keyOf(first));
    expect(state.conflicts).toHaveLength(0);
  });

  it("sends the identical confirmation and key again when its answer was lost", async () => {
    const { state, client } = feedbackStub();
    state.resolveEnding = "lost";
    render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    fireEvent.change(noteField("fb-1"), { target: { value: "已经改过字幕。" } });
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(1));
    await screen.findByText(/上一次确认处理的结果未知/);

    // The creator tries again: the same confirmation, the same key and the same body.
    state.resolveEnding = "answered";
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(2));

    const resolves = callsOf(state, "feedback.resolve");
    const first = resolves[0]!;
    const second = resolves[1]!;
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second.input["resolution_note"]).toBe("已经改过字幕。");
    expect(second.input["feedback_id"]).toBe("fb-1");
    expect(state.conflicts).toHaveLength(0);
    // The original answer is recovered.
    await screen.findByText(/已确认处理意见 fb-1/);
  });

  it("starts a new confirmation with a new key when the reply itself changes", async () => {
    const { state, client } = feedbackStub();
    state.resolveEnding = "lost";
    render(<FeedbackAnchorPanel client={client} runId="run-1" projectId="project-1" target={TARGET} />);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    fireEvent.change(noteField("fb-1"), { target: { value: "改过了。" } });
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(1));
    await screen.findByText(/上一次确认处理的结果未知/);

    // The creator writes another reply: this is another command.
    state.resolveEnding = "answered";
    fireEvent.change(noteField("fb-1"), { target: { value: "换了个说法。" } });
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(2));

    const resolves = callsOf(state, "feedback.resolve");
    const first = resolves[0]!;
    const second = resolves[1]!;
    expect(keyOf(second)).not.toBe(keyOf(first));
    expect(second.input["resolution_note"]).toBe("换了个说法。");
    expect(state.conflicts).toHaveLength(0);
  });
});

/**
 * A server error is not a proof that nothing was written.
 *
 * The Host can commit the fact and the receipt, and only then fail to deliver the
 * answer. The browser therefore may not treat a 5xx as the end of the operation: the
 * pending command stays, and the retry replays the very same request under the very
 * same key. Only a refusal that the contract raises BEFORE the transaction may close
 * the operation.
 */
describe("the feedback panel keeps an uncertain write until the Host proves it wrote nothing", () => {
  it("replays the same key and body after the Host saved the opinion and then failed with 503", async () => {
    const { state, client } = feedbackStub();
    state.createEnding = {
      afterCommit: {
        status: 503,
        code: "HOST_RESOURCE_EXHAUSTED",
        message: "Host 写下意见之后没有给出答案。",
      },
    };
    await renderPanel(client);
    await submitOpinion("字幕挡住了关键关系。");
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
    /* The 503 says nothing about the write: the Host may already hold the opinion, so
       the outcome is unknown and the request stays pending. */
    await screen.findByText(/可能已经写下这条意见，重试会用同一个请求键原样重放/);
    await screen.findByText(/上一次请求针对修订/);

    // The project moves on while the browser does not know the answer.
    state.index = indexOf("snapshot-4", DIGEST_B, 4);
    state.createEnding = "answered";
    await retryOpinion();
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

    const creates = callsOf(state, "feedback.create");
    const first = creates[0]!;
    const second = creates[1]!;
    // The same command: the same request key and the same body.
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second.input["snapshot_id"]).toBe("snapshot-3");
    expect(second.input["source_digest"]).toBe(DIGEST_A);
    expect(second.input["revision"]).toBe(3);
    expect(second.input["body"]).toBe("字幕挡住了关键关系。");
    expect(second.input["target"]).toEqual(TARGET);
    // The retry did not refresh the snapshot facts of the command.
    expect(callsOf(state, "chapter.index.read")).toHaveLength(1);
    // The Host holds ONE opinion: the retry was a replay and not a second write.
    expect(state.facts.filter((fact) => fact.feedback_id.startsWith("fb-new"))).toHaveLength(1);
    expect(state.conflicts).toHaveLength(0);
    // The original answer is recovered, with the fact it was about.
    await screen.findByText(/已写下意见 fb-new-1（修订 3）/);
  });

  it.each([500, 502, 503, 504])(
    "keeps the pending write after a %i that came after the Host had written",
    async (status) => {
      const { state, client } = feedbackStub();
      state.createEnding = {
        afterCommit: {
          status,
          code: status === 500 ? "INTERNAL_ERROR" : "HOST_RESOURCE_EXHAUSTED",
          message: `Host 在写下意见之后失败了（${status}）。`,
        },
      };
      await renderPanel(client);
      await submitOpinion("字幕挡住了关键关系。");
      await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
      await screen.findByText(/可能已经写下这条意见，重试会用同一个请求键原样重放/);
      await screen.findByText(/上一次请求针对修订/);

      state.createEnding = "answered";
      await retryOpinion();
      await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

      const creates = callsOf(state, "feedback.create");
      expect(keyOf(creates[1]!)).toBe(keyOf(creates[0]!));
      expect(creates[1]!.input["snapshot_id"]).toBe("snapshot-3");
      expect(creates[1]!.input["source_digest"]).toBe(DIGEST_A);
      expect(creates[1]!.input["revision"]).toBe(3);
      expect(creates[1]!.input["body"]).toBe("字幕挡住了关键关系。");
      // ONE opinion on the Host, and no conflict: the retry was a replay.
      expect(state.facts.filter((fact) => fact.feedback_id.startsWith("fb-new"))).toHaveLength(1);
      expect(state.conflicts).toHaveLength(0);
      await screen.findByText(/已写下意见 fb-new-1（修订 3）/);
    },
  );

  it.each([500, 502, 503, 504])(
    "keeps the pending confirmation after a %i that came after the Host had written",
    async (status) => {
      const { state, client } = feedbackStub();
      state.resolveEnding = {
        afterCommit: {
          status,
          code: status === 500 ? "INTERNAL_ERROR" : "HOST_RESOURCE_EXHAUSTED",
          message: `Host 在写下处理记录之后失败了（${status}）。`,
        },
      };
      await renderPanel(client);
      fireEvent.change(noteField("fb-1"), { target: { value: "已经改过字幕。" } });
      fireEvent.click(resolveButton("fb-1"));
      await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(1));
      await screen.findByText(/可能已经写下这条处理记录，重试会用同一个请求键原样重放/);
      await screen.findByText(/上一次确认处理的结果未知/);

      state.resolveEnding = "answered";
      fireEvent.click(resolveButton("fb-1"));
      await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(2));

      const resolves = callsOf(state, "feedback.resolve");
      expect(keyOf(resolves[1]!)).toBe(keyOf(resolves[0]!));
      expect(resolves[1]!.input["resolution_note"]).toBe("已经改过字幕。");
      expect(resolves[1]!.input["feedback_id"]).toBe("fb-1");
      // ONE resolution record on the Host: the retry was a replay.
      expect(state.resolvedCount).toBe(1);
      expect(state.conflicts).toHaveLength(0);
      await screen.findByText(/已确认处理意见 fb-1/);
    },
  );

  it("closes the operation when the Host refused before the write", async () => {
    const { state, client } = feedbackStub();
    state.createEnding = {
      beforeCommit: {
        status: 409,
        code: "REVISION_CONFLICT",
        message: "这个请求绑定了另一个修订。",
      },
    };
    await renderPanel(client);
    await submitOpinion("字幕挡住了关键关系。");
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
    /* The contract raises this refusal before the transaction: nothing was written, so
       the operation is over and nothing is left pending. */
    await screen.findByText(/未写入任何意见，可重试/);
    expect(screen.queryByText(/上一次请求针对修订/)).toBeNull();
    expect(screen.queryByText(/可能已经写下这条意见/)).toBeNull();

    // The next attempt is a NEW operation, with a new request key.
    state.createEnding = "answered";
    await submitOpinion("字幕挡住了关键关系。");
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

    const creates = callsOf(state, "feedback.create");
    expect(keyOf(creates[1]!)).not.toBe(keyOf(creates[0]!));
    // The Host wrote exactly one opinion.
    expect(state.facts.filter((fact) => fact.feedback_id.startsWith("fb-new"))).toHaveLength(1);
    expect(state.conflicts).toHaveLength(0);
  });

  it("closes a confirmation when the Host refused before the write", async () => {
    const { state, client } = feedbackStub();
    state.resolveEnding = {
      beforeCommit: {
        status: 400,
        code: "INVALID_REQUEST",
        message: "这个处理说明太长了。",
      },
    };
    await renderPanel(client);
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(1));
    await screen.findByText(/未写入任何处理记录，可重试/);
    expect(screen.queryByText(/上一次确认处理的结果未知/)).toBeNull();

    // The next attempt is a NEW operation, with a new request key.
    state.resolveEnding = "answered";
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(callsOf(state, "feedback.resolve")).toHaveLength(2));

    const resolves = callsOf(state, "feedback.resolve");
    expect(keyOf(resolves[1]!)).not.toBe(keyOf(resolves[0]!));
    expect(state.resolvedCount).toBe(1);
  });

  it("keeps the pending write when the Host answered an idempotency conflict of its own", async () => {
    const { state, client } = feedbackStub();
    state.createEnding = {
      beforeCommit: {
        status: 409,
        code: "IDEMPOTENCY_CONFLICT",
        message: "同一个请求键下发了不同的请求。",
      },
    };
    await renderPanel(client);
    await submitOpinion("字幕挡住了关键关系。");
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(1));
    /* The conflict says that ANOTHER request already used this key, and that request
       may have written a fact: it is no proof that this operation wrote nothing. */
    await screen.findByText(/可能已经写下这条意见，重试会用同一个请求键原样重放/);
    await screen.findByText(/上一次请求针对修订/);

    await retryOpinion();
    await waitFor(() => expect(callsOf(state, "feedback.create")).toHaveLength(2));

    const creates = callsOf(state, "feedback.create");
    const key = keyOf(creates[0]!);
    // The retry replays the same command: same key, same body.
    expect(keyOf(creates[1]!)).toBe(key);
    expect(creates[1]!.input["body"]).toBe("字幕挡住了关键关系。");
    expect(state.conflictAnswers).toHaveLength(2);
    expect(state.conflictAnswers.every((entry) => entry === key)).toBe(true);
    // And the panel wrote no second opinion under a new key.
    expect(state.facts.filter((fact) => fact.feedback_id.startsWith("fb-new"))).toHaveLength(0);
  });
});
