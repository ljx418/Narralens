import { useEffect, useRef, useState } from "react";
import type { AgentWorkbenchClient } from "../agent-workbench-client.js";
import type {
  ChapterIndexRead,
  FeedbackAnchorTarget,
  FeedbackCreateOutput,
  FeedbackFact,
  FeedbackRead,
  FeedbackReadItem,
  FeedbackResolveOutput,
  Meta,
} from "../../contracts/agent-driven-types.js";
import { ANCHOR_STALE_LABEL, CHAPTER_INDEX_REFUSAL_LABEL, reasonLabel } from "./feedback-labels.js";

/**
 * NL-013 D-06 · the feedback panel.
 *
 * The panel shows the creator's own anchored opinions and lets one of them be resolved
 * explicitly. Five rules shape it:
 *
 * - **The original opinion is the fact.** What is shown is the text, the target and the
 *   version it was written against — the persistent fact, not a projection of it.
 * - **Open/resolved and stale are two different things.** Whether an opinion is resolved
 *   is derived from the resolution fact that exists. Whether its anchor still resolves
 *   is a read-time projection of the CURRENT committed snapshot. A resolved opinion can
 *   still be stale, and an open one can still resolve — the panel never collapses the
 *   two into one state.
 * - **A stale anchor keeps its opinion.** When the source moved on, the original text
 *   and the original target stay on screen with the exact reason, and nothing is
 *   substituted for them. There is no "nearest shot" fallback anywhere in this panel.
 * - **Resolving is an explicit act of the creator.** The button is the creator's, the
 *   fact is appended, and neither an agent reply nor a rewritten source resolves
 *   anything by itself.
 * - **Bringing an opinion into the editing flow fills a draft and nothing else.** The
 *   button hands the opinion to the existing change draft; the project itself is still
 *   changed only behind the existing approval gate.
 * - **A retry after an unknown result replays the very same request.** A write whose
 *   answer never arrived may still have happened on the Host. The panel therefore keeps
 *   the exact request — body, version facts and request key — and sends it again, byte
 *   for byte. It never re-reads the chapter index for a retry, never invents a second
 *   key for the same command and never sends a different body under a key that was
 *   already used. Only an explicit edit of the creator's intent, or a refusal the
 *   contract proves came BEFORE the write, starts a new operation with a new key. A
 *   server error is not such a refusal: the Host can fail after it has already
 *   committed the fact, so a 5xx keeps the request pending and the retry replays it.
 */

/** The client methods this panel needs. */
export interface FeedbackPanelClientMethods {
  readFeedback(
    input?: {
      readonly run_id?: string | null;
      readonly after_feedback_id?: string | null;
      readonly limit?: number | null;
    },
    signal?: AbortSignal,
  ): Promise<FeedbackRead>;
  createFeedback(input: {
    readonly meta: Meta;
    readonly run_id: string;
    readonly snapshot_id: string;
    readonly source_digest: string;
    readonly revision: number;
    readonly target: FeedbackAnchorTarget;
    readonly body: string;
  }): Promise<FeedbackCreateOutput>;
  resolveFeedback(input: {
    readonly meta: Meta;
    readonly feedback_id: string;
    readonly resolution_note?: string | null;
  }): Promise<FeedbackResolveOutput>;
  readChapterIndex(runId: string, signal?: AbortSignal): Promise<ChapterIndexRead>;
}

/**
 * The client this panel needs, expressed as the `Pick` of `AgentWorkbenchClient`.
 *
 * The `& keyof AgentWorkbenchClient` guard keeps the `Pick` compiling while the methods
 * are still MAIN's to add: the declared method shape below is what the panel calls.
 */
export type FeedbackPanelClient =
  Pick<
    AgentWorkbenchClient,
    ("readFeedback" | "createFeedback" | "resolveFeedback" | "readChapterIndex") & keyof AgentWorkbenchClient
  >
  & FeedbackPanelClientMethods;

export interface FeedbackAnchorPanelProps {
  /** The workbench client, narrowed to the four feedback methods. */
  readonly client: FeedbackPanelClient;
  /** The run whose feedback is shown. */
  readonly runId: string;
  /** The project the feedback belongs to, when the surface knows it. */
  readonly projectId?: string | null;
  /** The target that is currently picked in the chapter locator. */
  readonly target?: FeedbackAnchorTarget | null;
  /** The creator's own principal id, when the surface knows it. */
  readonly principalId?: string | null;
  /** Fills the EXISTING change draft with this opinion. Applying stays behind the approval gate. */
  readonly onBringIntoEditing?: (feedback: FeedbackFact) => void;
  /** Reports the target the creator picked, so the locator can show it. */
  readonly onTargetChange?: (target: FeedbackAnchorTarget | null) => void;
}

function describeFailure(reason: unknown): string {
  if (reason instanceof Error && reason.message !== "") return reason.message;
  if (typeof reason === "string" && reason !== "") return reason;
  return "未知原因";
}

/**
 * One write whose outcome the browser has not observed.
 *
 * The command is IMMUTABLE and it IS the request: it carries the exact body, the exact
 * version facts and the exact request key that go on the wire. A retry after an
 * uncertain result sends this command again as it is, so the Host can answer with the
 * original result instead of writing a second fact.
 *
 * The command lives in memory only. It is never written to storage, and it holds
 * nothing but the creator's own text and the ids of the thing it is about.
 */
interface PendingCreate {
  readonly operation: "create";
  /** The project and the run this command belongs to. */
  readonly projectId: string | null;
  readonly runId: string;
  /** The target the creator picked, as it was sent. */
  readonly target: FeedbackAnchorTarget;
  /** The text the creator wrote, as it was sent. */
  readonly body: string;
  /** The request, exactly as it goes on the wire. */
  readonly request: {
    readonly meta: Meta;
    readonly run_id: string;
    readonly snapshot_id: string;
    readonly source_digest: string;
    readonly revision: number;
    readonly target: FeedbackAnchorTarget;
    readonly body: string;
  };
}

/** One confirmation whose outcome the browser has not observed. */
interface PendingResolve {
  readonly operation: "resolve";
  readonly projectId: string | null;
  readonly feedbackId: string;
  /** The exact nullable reply state that goes on the wire: `null` and `""` differ. */
  readonly note: string | null;
  readonly request: {
    readonly meta: Meta;
    readonly feedback_id: string;
    readonly resolution_note: string | null;
  };
}

type PendingCommand = PendingCreate | PendingResolve;

/**
 * The canonical form of a target.
 *
 * Two targets are the same anchor only when every field is the same, and the order of
 * the fields in the object that carries them is not part of that: the target comes
 * from the locator and is rebuilt on every render.
 */
function targetIdentity(target: FeedbackAnchorTarget): string {
  const fields = Object.entries(target as unknown as Record<string, unknown>)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return JSON.stringify(fields);
}

/**
 * The identity of the reply state that goes on the wire.
 *
 * An untouched reply is `null` and an edited-and-cleared reply is `""`. The Host
 * digests the two differently, so the browser must not let them share a request key.
 */
function noteIdentity(note: string | null): string {
  return note === null ? "null" : `text:${note}`;
}

/**
 * The identity of the operation a command belongs to.
 *
 * Everything that is behaviorally relevant about the command is in here: the operation,
 * the project and the run, the version facts of the source (the snapshot, the source
 * digest and the revision), the anchor, the text, the exact reply state of a
 * confirmation and the request key itself. Two commands with the same identity are the
 * same operation, and the second one of them is a replay and not a new command.
 */
function createIdentity(command: PendingCreate): string {
  return [
    "create",
    command.projectId ?? "",
    command.runId,
    command.request.snapshot_id,
    command.request.source_digest,
    String(command.request.revision),
    targetIdentity(command.request.target),
    command.request.body,
    command.request.meta.idempotency_key,
  ].join("|");
}

/** The identity of a confirmation, with the exact reply state it was made with. */
function resolveIdentity(command: PendingResolve): string {
  return [
    "resolve",
    command.projectId ?? "",
    command.feedbackId,
    noteIdentity(command.note),
    command.request.meta.idempotency_key,
  ].join("|");
}

/** The identity of any command. */
function identityOf(command: PendingCommand): string {
  return command.operation === "create" ? createIdentity(command) : resolveIdentity(command);
}

/**
 * The pending create of the intent the creator is expressing right now.
 *
 * The version facts are NOT part of the match: a command keeps the version it was made
 * against, and a retry replays it even when the project has moved on since. What the
 * match says is that the creator still means the SAME opinion — the same anchor and
 * the same text — and nothing else.
 */
function pendingCreateFor(
  commands: ReadonlyMap<string, PendingCommand>,
  projectId: string | null,
  runId: string,
  target: FeedbackAnchorTarget,
  body: string,
): PendingCreate | null {
  for (const command of commands.values()) {
    if (command.operation !== "create") continue;
    if (command.projectId !== projectId || command.runId !== runId) continue;
    if (command.request.body !== body) continue;
    if (targetIdentity(command.request.target) !== targetIdentity(target)) continue;
    return command;
  }
  return null;
}

/** The pending confirmation of the reply state the creator is expressing right now. */
function pendingResolveFor(
  commands: ReadonlyMap<string, PendingCommand>,
  projectId: string | null,
  feedbackId: string,
  note: string | null,
): PendingResolve | null {
  for (const command of commands.values()) {
    if (command.operation !== "resolve") continue;
    if (command.projectId !== projectId || command.feedbackId !== feedbackId) continue;
    if (command.note !== note) continue;
    return command;
  }
  return null;
}

/**
 * The refusals the frozen contract proves happen BEFORE the write.
 *
 * Each of these is raised by the feedback service before its write transaction, or
 * inside the transaction before the fact and the receipt are written, so the Host
 * holds neither a fact nor a receipt for the request. They are the only answers that
 * may close an operation.
 *
 * `IDEMPOTENCY_CONFLICT` is NOT one of them: it says that the request key already
 * names a DIFFERENT request, and that other request may have written a fact. Closing
 * the operation there would let the next attempt write a second opinion.
 */
const PRE_WRITE_REFUSALS: ReadonlySet<string> = new Set([
  "INVALID_REQUEST",
  "UNAUTHORIZED",
  "NOT_FOUND",
  "REVISION_CONFLICT",
]);

/** The HTTP status of a Host answer, when the failure carries one. */
function statusOf(reason: unknown): number | null {
  if (typeof reason !== "object" || reason === null) return null;
  const status = (reason as { readonly status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

/** The contract code of a Host answer, when the failure carries one. */
function codeOf(reason: unknown): string | null {
  if (typeof reason !== "object" || reason === null) return null;
  const code = (reason as { readonly code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Whether the failure proves that NOTHING was written.
 *
 * Only a refusal the contract raises BEFORE the write closes the operation, and only
 * when it is not a server error. A 5xx is not a refusal: the Host can fail after it
 * has already committed the fact and the receipt — the answer was produced and then
 * lost — and treating it as a refusal would let the next attempt write the same
 * opinion a second time under a new key. Every other failure — a dropped connection,
 * an answer the browser could not read, a server error — leaves the outcome unknown,
 * and the exact request is kept so that the retry replays it.
 */
function isTerminalRefusal(reason: unknown): boolean {
  const status = statusOf(reason);
  const code = codeOf(reason);
  if (status === null || code === null) return false;
  // A server error may come after the write: it is never a proof of zero writes.
  if (status >= 500) return false;
  return PRE_WRITE_REFUSALS.has(code);
}

function describeTarget(target: FeedbackAnchorTarget): string {
  if (target.kind === "chapter") return `章节 ${target.chapter_key}`;
  if (target.kind === "paragraph") return `段落 ${target.paragraph_id}`;
  const sub =
    target.offset_start_frame === undefined && target.offset_end_frame_exclusive === undefined
      ? ""
      : `（段内 ${target.offset_start_frame ?? 0}–${target.offset_end_frame_exclusive ?? "?"} 帧）`;
  if (target.kind === "shot") return `镜头 ${target.shot_id}${sub}`;
  return `场景 ${target.scene_id}${sub}`;
}

export function FeedbackAnchorPanel(props: FeedbackAnchorPanelProps) {
  const { client, runId, projectId = null, target = null, principalId = null, onBringIntoEditing, onTargetChange } = props;
  const [read, setRead] = useState<FeedbackRead | null>(null);
  const [reading, setReading] = useState(false);
  const [readFailure, setReadFailure] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [creating, setCreating] = useState(false);
  const [createFailure, setCreateFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveFailure, setResolveFailure] = useState<string | null>(null);
  const [notes, setNotes] = useState<Readonly<Record<string, string>>>({});

  const mounted = useRef(true);
  const abort = useRef<AbortController | null>(null);
  /**
   * The writes whose outcome the browser has not observed, keyed by the identity of
   * the operation they belong to.
   *
   * A command stays here from the moment it is sent until its outcome is known. While
   * it is here, the very same command is sent again — same body, same version facts,
   * same request key — and the chapter index is NOT read again for it. The commands
   * live in memory only: nothing is written to storage, and no second store of the
   * project is kept here.
   */
  const pendingCommands = useRef(new Map<string, PendingCommand>());
  /** Bumped whenever the set of pending commands changes, so the status is drawn. */
  const [, touchPending] = useState(0);
  /** The (project, run) pair whose feedback was last read on mount. */
  const autoRead = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  /**
   * The pages that were loaded, as the cursor each one was read with.
   *
   * The first page is read with no cursor; every later page is read after the last
   * feedback that was actually loaded, because that is the item the collection is
   * ordered after. The answer's own `next_after_feedback_id` says whether another page
   * exists, not which item the next page starts at.
   */
  const [cursors, setCursors] = useState<ReadonlyArray<string | null>>([null]);

  /**
   * Read the stored feedback of this run.
   *
   * A cursor reads the NEXT page and appends it. A null cursor reads the first page and
   * replaces what is on screen.
   */
  const loadFeedback = async (cursor: string | null = null): Promise<void> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setReading(true);
    setReadFailure(null);
    try {
      const answer = await client.readFeedback(
        cursor === null
          ? { run_id: runId }
          : { run_id: runId, after_feedback_id: cursor },
        controller.signal,
      );
      if (!mounted.current || controller.signal.aborted) return;
      if (cursor === null) {
        setCursors([null]);
        setRead(answer);
        return;
      }
      setCursors((current) => [...current, cursor]);
      setRead((current) =>
        current === null
          ? answer
          : { items: [...current.items, ...answer.items], next_after_feedback_id: answer.next_after_feedback_id },
      );
    } catch (reason) {
      if (!mounted.current || controller.signal.aborted) return;
      setReadFailure(describeFailure(reason));
    } finally {
      if (mounted.current && !controller.signal.aborted) setReading(false);
    }
  };

  /**
   * Read every loaded page again.
   *
   * A write changes what is on screen, and the pages that were loaded are the pages
   * the creator is looking at: they are read again one by one, so a resolved opinion
   * shows its resolution where it stands and a new opinion appears where it belongs.
   */
  const reloadLoaded = async (): Promise<void> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setReading(true);
    setReadFailure(null);
    try {
      const items: FeedbackReadItem[] = [];
      let next: string | null = null;
      for (const cursor of cursors) {
        const answer = await client.readFeedback(
          cursor === null
            ? { run_id: runId }
            : { run_id: runId, after_feedback_id: cursor },
          controller.signal,
        );
        if (!mounted.current || controller.signal.aborted) return;
        items.push(...answer.items);
        next = answer.next_after_feedback_id;
      }
      if (!mounted.current || controller.signal.aborted) return;
      setRead({ items, next_after_feedback_id: next });
    } catch (reason) {
      if (!mounted.current || controller.signal.aborted) return;
      setReadFailure(describeFailure(reason));
    } finally {
      if (mounted.current && !controller.signal.aborted) setReading(false);
    }
  };

  /** The newest read, kept so a mount can read again without waiting for a render. */
  const loadRef = useRef(loadFeedback);
  loadRef.current = loadFeedback;

  /**
   * Read the feedback back when the panel is opened or when the run changes.
   *
   * Reopening a project is a fresh panel: the stored opinions are read back from the
   * Host, so they are the project's own facts and not this session's memory. The read
   * happens once per (project, run) pair — a re-render never repeats it.
   */
  useEffect(() => {
    const key = `${projectId ?? ""}:${runId}`;
    if (autoRead.current === key) return;
    autoRead.current = key;
    void loadRef.current();
  }, [projectId, runId]);

  const create = async (): Promise<void> => {
    if (target === null) {
      setCreateFailure("先在章节目录里选择一个目标，再写下意见。");
      return;
    }
    if (body.trim().length === 0) {
      setCreateFailure("意见正文不能为空。");
      return;
    }
    setCreating(true);
    setCreateFailure(null);
    setNotice(null);
    let command: PendingCreate | null = null;
    try {
      const existing = pendingCreateFor(pendingCommands.current, projectId ?? null, runId, target, body);
      /* An uncertain result is replayed as it was: the same request, the same key and
         the same body. The chapter index is NOT read again for it, because the Host
         has to answer the request that was made — not a request against a version
         that came after it — and a different body under the same key is a conflict
         rather than a replay. */
      let built: PendingCreate;
      if (existing !== null) {
        built = existing;
      } else {
        // The request is bound to the CURRENT committed revision: the index is read
        // here, and its refusal stops the write instead of guessing a version.
        const index = await client.readChapterIndex(runId);
        if (!mounted.current) return;
        if (index.status !== "ready") {
          setCreateFailure(
            `Host 拒绝了本次章节目录：${reasonLabel(index.reason, CHAPTER_INDEX_REFUSAL_LABEL)}（${index.reason}）。未写入任何意见。`,
          );
          return;
        }
        built = {
          operation: "create",
          projectId: projectId ?? null,
          runId,
          target,
          body,
          request: {
            meta: {
              idempotency_key: `nl-feedback-${crypto.randomUUID()}`,
              correlation_id: `nl-feedback-${crypto.randomUUID()}`,
            },
            run_id: runId,
            snapshot_id: index.snapshot_id,
            source_digest: index.source_digest,
            revision: index.project_revision,
            target,
            body,
          },
        };
      }
      command = built;
      /* The command is remembered BEFORE it is sent: an answer that never arrives has
         to be replayable, key and body included. */
      pendingCommands.current.set(identityOf(command), command);
      touchPending((current) => current + 1);
      const answer = await client.createFeedback(command.request);
      if (!mounted.current) return;
      pendingCommands.current.delete(identityOf(command));
      touchPending((current) => current + 1);
      setBody("");
      onTargetChange?.(null);
      setNotice(`已写下意见 ${answer.item.feedback.feedback_id}（修订 ${answer.item.feedback.revision}）。`);
      await reloadLoaded();
    } catch (reason) {
      if (!mounted.current) return;
      const terminal = isTerminalRefusal(reason);
      setCreateFailure(
        terminal
          ? `${describeFailure(reason)}。未写入任何意见，可重试。`
          : `${describeFailure(reason)}。结果未知：Host 可能已经写下这条意见，重试会用同一个请求键原样重放。`,
      );
      if (terminal) {
        /* The Host refused before the write: nothing was written, this operation is
           over, and the next attempt is a new one with a new key. */
        if (command !== null) pendingCommands.current.delete(identityOf(command));
        touchPending((current) => current + 1);
      }
      /* Otherwise the outcome is unknown and the command stays: the retry replays it
         with the same key, the same body and the same version facts. */
    } finally {
      if (mounted.current) setCreating(false);
    }
  };

  const resolve = async (feedback: FeedbackFact): Promise<void> => {
    /* The reply state is part of the intent, and it is the EXACT state that goes on
       the wire: an untouched reply is null and an edited-and-cleared reply is the
       empty string. The Host digests the two differently, so they cannot share a key. */
    const note = notes[feedback.feedback_id] ?? null;
    setResolvingId(feedback.feedback_id);
    setResolveFailure(null);
    setNotice(null);
    let command: PendingResolve | null = null;
    try {
      const existing = pendingResolveFor(pendingCommands.current, projectId ?? null, feedback.feedback_id, note);
      /* An uncertain confirmation is replayed as it was: the same request, the same key
         and the same reply state. */
      const built: PendingResolve =
        existing !== null
          ? existing
          : {
              operation: "resolve",
              projectId: projectId ?? null,
              feedbackId: feedback.feedback_id,
              note,
              request: {
                meta: {
                  idempotency_key: `nl-feedback-${crypto.randomUUID()}`,
                  correlation_id: `nl-feedback-${crypto.randomUUID()}`,
                },
                feedback_id: feedback.feedback_id,
                resolution_note: note,
              },
            };
      command = built;
      pendingCommands.current.set(identityOf(command), command);
      touchPending((current) => current + 1);
      const answer = await client.resolveFeedback(command.request);
      if (!mounted.current) return;
      pendingCommands.current.delete(identityOf(command));
      touchPending((current) => current + 1);
      setNotice(`已确认处理意见 ${answer.item.feedback.feedback_id}：原意见未改动，处理记录已追加。`);
      await reloadLoaded();
    } catch (reason) {
      if (!mounted.current) return;
      const terminal = isTerminalRefusal(reason);
      setResolveFailure(
        terminal
          ? `${describeFailure(reason)}。未写入任何处理记录，可重试。`
          : `${describeFailure(reason)}。结果未知：Host 可能已经写下这条处理记录，重试会用同一个请求键原样重放。`,
      );
      if (terminal) {
        /* The Host refused before the write: nothing was written, and the next attempt
           is a new operation with a new key. */
        if (command !== null) pendingCommands.current.delete(identityOf(command));
        touchPending((current) => current + 1);
      }
    } finally {
      if (mounted.current) setResolvingId(null);
    }
  };

  const busy = reading || creating || resolvingId !== null;

  /**
   * The cursor of the next page.
   *
   * It is the last feedback that was actually loaded: the collection is ordered after
   * that item, and asking for the next page from there cannot skip one. The answer's
   * own `next_after_feedback_id` says whether another page exists.
   */
  const nextCursor = read === null || read.items.length === 0 ? null : read.items[read.items.length - 1]!.item.feedback.feedback_id;
  const hasMore = read !== null && read.next_after_feedback_id !== null;

  /**
   * The pending command of the intent the creator is expressing right now.
   *
   * It is the one the retry would replay: the same request, the same key and the same
   * body. A pending command of another intent is not replayed — that one waits for an
   * explicit edit that brings the creator back to it.
   */
  const pendingCreate =
    target === null
      ? null
      : pendingCreateFor(pendingCommands.current, projectId ?? null, runId, target, body);
  const pendingCount = pendingCommands.current.size;

  return (
    <section
      className="nl-feedback-panel m5-section"
      aria-label="章节反馈"
      data-nl-feedback-project={projectId ?? ""}
      data-nl-feedback-run={runId}
    >
      <header>
        <h3>章节反馈</h3>
        <button type="button" onClick={() => void loadFeedback()} disabled={busy}>
          {reading ? "正在读取反馈…" : read === null ? "读取反馈" : "重新读取反馈"}
        </button>
        {hasMore && nextCursor !== null ? (
          <button
            type="button"
            data-nl-feedback-more="true"
            disabled={busy}
            onClick={() => void loadFeedback(nextCursor)}
          >
            {reading ? "正在继续读取…" : "继续读取反馈"}
          </button>
        ) : null}
      </header>
      <p className="nl-muted" data-nl-feedback-scope="true">
        {projectId === null ? "" : `工程 ${projectId} · `}轮次 {runId}：这里只显示这一轮的意见。
      </p>

      {readFailure === null ? null : (
        <p role="alert" data-nl-feedback-read-failure="true">
          读取反馈失败：{readFailure}。已保留当前显示，可用“重新读取反馈”重试。
        </p>
      )}

      <form
        className="nl-feedback-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <label htmlFor="nl-feedback-body">对当前锚点的意见</label>
        <textarea
          id="nl-feedback-body"
          data-nl-feedback-body="true"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={4}
        />
        <p className="nl-muted" data-nl-feedback-target={target === null ? "none" : target.kind}>
          {target === null ? "尚未选择目标：意见不会落在任何一个目标上。" : `将落在：${describeTarget(target)}`}
        </p>
        <button type="submit" className="nl-primary" disabled={busy}>
          {creating ? "正在写下意见…" : pendingCreate !== null ? "重试写下意见（同一请求键）" : "写下意见"}
        </button>
      </form>

      {createFailure === null ? null : (
        <p role="alert" data-nl-feedback-create-failure="true">
          写下意见失败：{createFailure}
        </p>
      )}
      {pendingCount === 0 ? null : (
        <p className="nl-muted" role="status" aria-live="polite" data-nl-feedback-pending="true">
          {pendingCreate !== null
            ? `上一次请求针对修订 ${pendingCreate.request.revision} · 快照 ${pendingCreate.request.snapshot_id}，结果未知：Host 可能已经写下这条意见。再次点击会用同一个请求键发送完全相同的请求，不会写出第二条意见。`
            : "还有一次写入的结果未知：Host 可能已经写下它。改动正文或目标会开始一次新的写入；重试会发出完全相同的请求。"}
        </p>
      )}
      {resolveFailure === null ? null : (
        <p role="alert" data-nl-feedback-resolve-failure="true">
          确认处理失败：{resolveFailure}
        </p>
      )}
      {notice === null ? null : (
        <p role="status" aria-live="polite" data-nl-feedback-notice="true">{notice}</p>
      )}

      {read === null ? null : read.items.length === 0 ? (
        <p className="nl-muted" data-nl-feedback-empty="true">
          这一轮还没有意见：这里不会显示任何推测出来的意见。
        </p>
      ) : (
        <ul className="nl-feedback-list">
          {read.items.map((entry) => {
            const fact = entry.item.feedback;
            const resolution = entry.item.resolution;
            const projection = entry.current_projection.anchor_resolution;
            const isCreator = principalId === null || fact.created_by === principalId;
            /* The pending confirmation of THIS reply state: the one a retry replays. */
            const pendingResolve = pendingResolveFor(
              pendingCommands.current,
              projectId ?? null,
              fact.feedback_id,
              notes[fact.feedback_id] ?? null,
            );
            const pendingResolveHere = pendingResolve !== null;
            return (
              <li key={fact.feedback_id} data-nl-feedback={fact.feedback_id}>
                <p data-nl-feedback-state={resolution === null ? "open" : "resolved"}>
                  状态：{resolution === null ? "未处理" : "已处理"}
                </p>
                <p data-nl-feedback-original="true">
                  原版本：修订 {fact.revision} · 快照 {fact.snapshot_id} · 摘要 {fact.source_digest}
                </p>
                <p data-nl-feedback-target-of={fact.target.kind}>
                  原目标：{describeTarget(fact.target)} · 观察到的帧 {fact.observed_start_frame}–{fact.observed_end_frame_exclusive}
                </p>
                <p data-nl-feedback-body-text="true">{fact.body}</p>
                <p className="nl-muted">
                  由 {fact.created_by} 于 {fact.created_at} 写下
                  {resolution === null ? "" : `；由 ${resolution.resolved_by} 于 ${resolution.resolved_at} 确认处理`}
                </p>

                {projection.state === "resolved" ? (
                  <section aria-label="当前落位" data-nl-feedback-projection="resolved">
                    <p>
                      当前落位：修订 {entry.current_projection.project_revision} · 快照 {entry.current_projection.snapshot_id}
                    </p>
                    <ul data-nl-feedback-segments="true">
                      {projection.segments.map((segment) => (
                        <li key={`${segment.start_frame}-${segment.end_frame_exclusive}`}>
                          帧 {segment.start_frame}–{segment.end_frame_exclusive} · 镜头 {segment.shot_ids.join("、")}
                        </li>
                      ))}
                    </ul>
                    <p className="nl-muted">
                      章节 {projection.chapter_key ?? "（无）"} · 段落 {projection.paragraph_ids.join("、")} ·
                      镜头 {projection.shot_ids.join("、")} · 场景 {projection.scene_ids.join("、")}
                      {projection.envelope_relocated ? " · 区间已随前置内容移动" : ""}
                    </p>
                  </section>
                ) : (
                  <section aria-label="当前落位" data-nl-feedback-projection="stale" data-nl-feedback-stale={projection.reason}>
                    <p>
                      当前落位：锚点已失效 —— {reasonLabel(projection.reason, ANCHOR_STALE_LABEL)}（{projection.reason}）。
                    </p>
                    <p className="nl-muted">
                      原意见与原目标保持不变，不会被替换到附近的镜头；修改源之后请重新定位。
                    </p>
                  </section>
                )}

                {resolution === null ? (
                  isCreator ? (
                    <div className="nl-feedback-actions">
                      <label htmlFor={`nl-feedback-note-${fact.feedback_id}`}>处理说明（可选）</label>
                      <input
                        id={`nl-feedback-note-${fact.feedback_id}`}
                        data-nl-feedback-note={fact.feedback_id}
                        value={notes[fact.feedback_id] ?? ""}
                        onChange={(event) =>
                          setNotes((current) => ({ ...current, [fact.feedback_id]: event.target.value }))
                        }
                      />
                      <button
                        type="button"
                        data-nl-feedback-resolve={fact.feedback_id}
                        disabled={busy}
                        onClick={() => void resolve(fact)}
                      >
                        {resolvingId === fact.feedback_id ? "正在确认处理…" : "确认已处理"}
                      </button>
                      {pendingResolveHere ? (
                        <p
                          className="nl-muted"
                          role="status"
                          aria-live="polite"
                          data-nl-feedback-pending-resolve={fact.feedback_id}
                        >
                          上一次确认处理的结果未知：Host 可能已经写下这条处理记录。再次点击会用同一个请求键发送完全相同的请求。
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="nl-muted" data-nl-feedback-not-creator="true">
                      只有提出这条意见的创作者可以确认处理。
                    </p>
                  )
                ) : (
                  <p className="nl-muted" data-nl-feedback-resolution-note={resolution.resolution_id}>
                    处理说明：{resolution.note ?? "（无）"}
                  </p>
                )}

                {onBringIntoEditing === undefined ? null : (
                  <button
                    type="button"
                    data-nl-feedback-bring={fact.feedback_id}
                    disabled={busy}
                    onClick={() => onBringIntoEditing(fact)}
                  >
                    带入修改流程
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="nl-muted">
        “带入修改流程”只填充现有的修改草稿：工程本身的改动仍要走既有的审批闸门，意见不会自动被标记为已处理。
      </p>
    </section>
  );
}
