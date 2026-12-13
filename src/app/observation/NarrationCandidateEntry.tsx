import { useEffect, useRef, useState } from "react";
import { GatewayApiError, sha256Hex } from "../m5/GatewayApiClient.js";
import type { NarrationCandidate, NarrationCandidateStatus } from "../agent-workbench-client.js";

/**
 * The collapsed narration-candidate entry of the material area.
 *
 * It reuses the delivered `AgentWorkbenchClient.prepareNarrationCandidate` and
 * `readNarrationCandidateStatus`: the browser sends a work unit and a narration text —
 * or, for the read-only reconciliation, the work unit alone — and nothing else. No
 * project, no service address, no voice, no path.
 *
 * The rules that shape it:
 *
 * - **The work key is the content.** The first key is derived from the normalized text
 *   that is actually sent, so the same sentence always lands on the same work unit. A
 *   click, a retry counter and a network exception never open a second key.
 * - **An attempt is recorded before it is sent.** The key and a digest of the request —
 *   never the text, never a credential, never anything of another project — are written
 *   to this browser's storage *before* the request leaves, and updated only when a
 *   structured Host answer arrives. A refresh, an interruption, a revoked session, a
 *   lost connection and an unmount therefore cannot silently forget it.
 * - **Every recorded key can be reconciled on its own.** A read-only status query takes
 *   the key alone, so a Host-minted successor key is as queryable as a content key; it
 *   does not depend on the text box happening to reproduce a 64-hex content key.
 * - **While a key is unaccounted for, that key and that sentence are frozen.** No second
 *   POST, no new key for the same sentence, no backfill of a receipt the Host never
 *   wrote. A *different* sentence is a different request and is not blocked by it.
 * - **A known terminal state may be retried under a Host-minted key**, and only when the
 *   Host itself names a successor *together with* the reason that justifies one.
 * - **One outbound intent at a time.** Every button claims a single mutex, so a fast
 *   double click or a slow digest computation cannot send two requests.
 * - **The draft belongs to the project.** Switching project clears the text, the derived
 *   key and every result; a moved commit generation clears the results but keeps the
 *   sentence, which is still this project's sentence.
 * - **A candidate is only a candidate**, and a failure shows none.
 */

/** The client-side bound of one narration text, in characters. */
export const NARRATION_TEXT_MAX_CHARACTERS = 6000;
/** The Host's own bound of one narration text, in UTF-8 bytes. */
export const NARRATION_TEXT_MAX_BYTES = 24_000;

/**
 * The text that is actually requested: line endings folded, Unicode composed, outer
 * blank space removed. The key is derived from *this* string and this string is what is
 * sent, so the key always describes the real request.
 */
export function normalizeNarrationText(text: string): string {
  return text.replace(/\r\n?/g, "\n").normalize("NFC").trim();
}

/** Why the text in the box cannot be requested, or `null` when it can. */
export function narrationRequestProblem(text: string): string | null {
  const normalized = normalizeNarrationText(text);
  if (normalized === "") return "请输入旁白文本：空白内容不会提交。";
  if (normalized.length > NARRATION_TEXT_MAX_CHARACTERS) {
    return `旁白文本超过 ${NARRATION_TEXT_MAX_CHARACTERS} 字上限：不会提交。`;
  }
  if (new TextEncoder().encode(normalized).byteLength > NARRATION_TEXT_MAX_BYTES) {
    return `旁白文本超过 ${NARRATION_TEXT_MAX_BYTES} 字节上限：不会提交。`;
  }
  return null;
}

/** The digest of the normalized text: what is remembered about a request, never the text. */
export async function narrationTextDigest(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(normalizeNarrationText(text)));
}

/**
 * The stable work unit of one narration text.
 *
 * It is the digest of the normalized request content, so it is reproducible from the
 * sentence alone — no counter, no clock, no random part.
 */
export async function narrationWorkUnitId(text: string): Promise<string> {
  return `narration-${await narrationTextDigest(text)}`;
}

/**
 * One attempt this browser knows about.
 *
 * It carries the work unit and the digest of the sentence it was sent for, and nothing
 * else: no text, no credential, no service address, no voice and no other project. The
 * digest is what lets an operator prove, after a refresh, that the sentence typed back
 * into the box is the very sentence a recorded key was sent for.
 */
export interface NarrationAttemptRecord {
  readonly work_unit_id: string;
  readonly text_sha256: string;
  /** Still unaccounted for: the Host has not answered with a structured outcome yet. */
  readonly awaiting: boolean;
}

/** Where this project's attempts are kept, so a refresh cannot lose them. */
export const NARRATION_ATTEMPT_STORAGE_KEY = "narralens.narration-attempts@1";
const ATTEMPT_STORAGE_LIMIT = 32;
const WORK_UNIT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TEXT_DIGEST = /^[a-f0-9]{64}$/;

/** The records of one project, or none when nothing valid is stored. */
export function readNarrationAttemptRecords(projectId: string): NarrationAttemptRecord[] {
  try {
    const raw = window.localStorage.getItem(NARRATION_ATTEMPT_STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const list = (parsed as Record<string, unknown>)[projectId];
    if (!Array.isArray(list)) return [];
    const records: NarrationAttemptRecord[] = [];
    for (const item of list) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
      const value = item as Record<string, unknown>;
      const key = value["work_unit_id"];
      const digest = value["text_sha256"];
      const awaiting = value["awaiting"];
      if (typeof key !== "string" || !WORK_UNIT_ID.test(key)) continue;
      if (typeof digest !== "string" || !TEXT_DIGEST.test(digest)) continue;
      if (typeof awaiting !== "boolean") continue;
      records.push({ work_unit_id: key, text_sha256: digest, awaiting });
    }
    return records;
  } catch {
    return [];
  }
}

/** Replaces one project's records and leaves every other project's untouched. */
export function writeNarrationAttemptRecords(projectId: string, records: readonly NarrationAttemptRecord[]): void {
  try {
    const raw = window.localStorage.getItem(NARRATION_ATTEMPT_STORAGE_KEY);
    const parsed: unknown = raw === null ? {} : JSON.parse(raw);
    const map: Record<string, unknown> =
      parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? { ...(parsed as Record<string, unknown>) }
        : {};
    map[projectId] = records.slice(-ATTEMPT_STORAGE_LIMIT);
    window.localStorage.setItem(NARRATION_ATTEMPT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // The reconciliation still holds for this session; only the refresh recovery is lost.
  }
}

/**
 * The Host's own safe reasons that still leave the key unaccounted for.
 *
 * Every other reason is a structured answer about this very narration call: the Host has
 * recorded what happened, so nothing may be re-sent under a guessed key.
 */
const UNACCOUNTED_REASONS: ReadonlySet<string> = new Set(["outcome_unknown", "ledger_unavailable"]);

/**
 * The reasons that may carry a Host-minted successor, and the only ones.
 *
 * A reason and a successor are one answer: a successor token that arrives without a
 * reason that justifies it — or with a reason that proves nothing (a task the service
 * cannot show, an ordinary conflict between two different sentences) — is not adopted.
 */
const SUCCESSOR_REASONS: ReadonlySet<string> = new Set([
  "recorded_task_terminal",
  "authorization_or_binding_refused",
]);

/** The closed reason tokens the Host may put at the head of its own refusal message. */
const REASON_TOKEN = /\[narration_reason=([a-z_]{1,64})\]/;
const SUCCESSOR_TOKEN = /\[narration_successor=(narration-[a-f0-9]{48})\]/;

export interface NarrationRefusalDetail {
  /** The Host's safe reason token, or `null` when the answer carried none. */
  readonly reason: string | null;
  /** The Host-minted successor work unit for a confirmed new attempt, or `null`. */
  readonly successor: string | null;
}

/**
 * Reads the Host's own safe reason — and never anything else — out of a refusal.
 *
 * A successor is only reported when the very same answer carries a reason that justifies
 * one; a successor that travels alone, or beside a reason that proves nothing, is
 * dropped rather than trusted.
 */
export function narrationRefusalDetail(reason: unknown): NarrationRefusalDetail {
  const message = reason instanceof GatewayApiError ? reason.message : reason instanceof Error ? reason.message : "";
  const token = REASON_TOKEN.exec(message)?.[1] ?? null;
  const successor = SUCCESSOR_TOKEN.exec(message)?.[1] ?? null;
  return {
    reason: token,
    successor: token !== null && SUCCESSOR_REASONS.has(token) ? successor : null,
  };
}

/**
 * Whether the outcome of a call is still unaccounted for.
 *
 * An answer is accounted for only when it is the Host's own structured refusal of this
 * narration call — it names one of the safe reasons — and that reason does not itself say
 * the outcome is unknown. Everything else may have been produced *after* the Host already
 * acted: a transport failure, a malformed answer, an expired session (401), a revoked one
 * (403), a retired one (409), a project that is gone (404) or an unreadable body. The one
 * exception is the client's own pre-send refusal: that request was never sent.
 */
export function isUnknownNarrationOutcome(reason: unknown): boolean {
  if (reason instanceof Error && reason.message === "INVALID_NARRATION_CANDIDATE_REQUEST") return false;
  if (!(reason instanceof GatewayApiError)) return true;
  if (reason.code === "PROVIDER_RESULT_UNKNOWN") return true;
  if (reason.status === 401 || reason.status === 403) return true;
  const detail = narrationRefusalDetail(reason);
  if (detail.reason === null) return true;
  return UNACCOUNTED_REASONS.has(detail.reason);
}

/** What each safe reason tells the operator. */
const REASON_TEXT: Readonly<Record<string, string>> = Object.freeze({
  operation_not_configured: "当前服务未开启：Host 没有配置配音服务或本地素材根目录，没有提交任何请求。",
  service_unreachable: "已配置但当前不可用：配音服务没有响应，当前未取得候选，也没有因此改用别的服务。",
  authorization_or_binding_refused: "授权或绑定故障：声档授权、用途或模型绑定与记录不一致，当前未取得候选。",
  recorded_task_terminal: "已记录的上游任务处于明确终态，当前未取得候选。",
  recorded_task_unqueryable: "已记录的上游任务此刻查询不到：这只说明服务现在答不上来，不代表任务已结束，当前未取得候选。",
  recorded_request_conflict: "这个工作键已经属于另一份请求：Host 无法证明它与本句是同一次请求，当前未取得候选。",
  candidate_publication_refused: "产物发布故障：任务已被上游受理并保留记录，但候选没能写入受控素材目录，当前未取得候选。",
  request_refused: "Host 拒绝了这次请求，当前未取得候选。",
  ledger_unavailable: "提交账本暂时无法回答：当前未取得候选，也没有发出第二次提交，请只读核对。",
  outcome_unknown: "这次提交的结果不明：不会为同一工作键发出第二次提交，请只读核对。",
});

function reasonSentence(reason: string | null): string {
  if (reason !== null && REASON_TEXT[reason] !== undefined) return REASON_TEXT[reason]!;
  return "Host 拒绝了这次请求，当前未取得候选。";
}

function refusalText(reason: unknown): string {
  const detail = narrationRefusalDetail(reason);
  const sentence = reasonSentence(detail.reason);
  if (reason instanceof GatewayApiError) return `${sentence}（${reason.code}）`;
  if (reason instanceof Error) return `${sentence}（${reason.message}）`;
  return sentence;
}

function codeOf(reason: unknown): string {
  return reason instanceof GatewayApiError ? reason.code : "未收到 Host 的明确回答";
}

function unknownText(reason: unknown): string {
  return `结果不明（${codeOf(reason)}）：这次提交可能已经到达 Host，也可能没有。不会重发；正在用只读状态核对同一工作键。`;
}

/** What the Host's own record proves, in the operator's words. */
function statusSentence(status: NarrationCandidateStatus): string {
  if (status.state === "unrecorded") return "只读核对结果：Host 的台账里没有这个工作键的记录，因此没有任何提交被发出。可以用原键重新开始。";
  if (status.state === "awaiting_receipt") return "只读核对结果：Host 已持有这个工作键的提交意图，但还没有上游受理记录。提交结果仍未对账：这个键和这一句不会再次提交，也不会换新键或补录回执；可以反复查询只读状态。";
  return "只读核对结果：Host 已记录这个工作键的上游任务。可以用原键和原文本继续，由台账保证不会第二次提交。";
}

export interface NarrationCandidateEntryProps {
  /** The project the candidate is prepared for. Never sent: the Host takes it from its delegate. */
  readonly projectId: string;
  /** The commit generation an answer must still belong to. */
  readonly commitGeneration: string;
  /** Prepares one candidate: the delivered client method. */
  readonly prepare: (workUnitId: string, text: string, signal?: AbortSignal) => Promise<NarrationCandidate>;
  /** Reads the Host's own record of one work unit: the delivered read-only client method. */
  readonly readStatus: (workUnitId: string, signal?: AbortSignal) => Promise<NarrationCandidateStatus>;
  /** Re-reads the existing controlled candidate list and inventory. */
  readonly onGuideToInventory?: () => void;
}

type Phase = "idle" | "busy" | "ready" | "pending" | "failed" | "unknown";

interface ExclusiveContext {
  readonly controller: AbortController;
  /** Whether this call still belongs to the scope it was started for. */
  readonly live: () => boolean;
}

export function NarrationCandidateEntry(props: NarrationCandidateEntryProps) {
  const [text, setText] = useState("");
  const [derived, setDerived] = useState<{ text: string; key: string; digest: string } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [answer, setAnswer] = useState<NarrationCandidate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ key: string; text: string } | null>(null);
  const [records, setRecords] = useState<readonly NarrationAttemptRecord[]>([]);
  const [uncertainKey, setUncertainKey] = useState<string | null>(null);
  const [status, setStatus] = useState<NarrationCandidateStatus | null>(null);
  const [successor, setSuccessor] = useState<{ key: string; text: string } | null>(null);

  const scope = `${props.projectId} ${props.commitGeneration}`;
  const scopeRef = useRef(scope);
  const tokenRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const recordsRef = useRef<readonly NarrationAttemptRecord[]>([]);
  const inFlightRef = useRef(false);
  const projectRef = useRef(props.projectId);

  const store = (next: readonly NarrationAttemptRecord[]): void => {
    recordsRef.current = next;
    writeNarrationAttemptRecords(props.projectId, next);
    setRecords(next);
  };

  // A moved project starts completely empty — the draft belongs to the project it was
  // typed for — and a moved commit generation drops everything that was answered. An
  // answer still in flight is dropped either way. The recorded attempts of a project are
  // re-read, never merged: one project never sees another project's keys.
  useEffect(() => {
    const projectMoved = projectRef.current !== props.projectId;
    projectRef.current = props.projectId;
    scopeRef.current = scope;
    tokenRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    const stored = readNarrationAttemptRecords(props.projectId);
    recordsRef.current = stored;
    setRecords(stored);
    setPhase("idle");
    setAnswer(null);
    setError(null);
    setSubmitted(null);
    setUncertainKey(null);
    setStatus(null);
    setSuccessor(null);
    if (projectMoved) {
      setText("");
      setDerived(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, props.projectId]);

  // Unmounting stops the request; it never forgets it. The attempt was written before
  // the request left, so the next mount reads it back and reconciles it.
  useEffect(() => () => {
    tokenRef.current += 1;
    controllerRef.current?.abort();
  }, []);

  // The key of what is in the box, derived from the normalized content only.
  useEffect(() => {
    const normalized = normalizeNarrationText(text);
    if (normalized === "") { setDerived(null); return; }
    let cancelled = false;
    void (async () => {
      try {
        const digest = await narrationTextDigest(normalized);
        if (!cancelled) setDerived({ text: normalized, key: `narration-${digest}`, digest });
      } catch {
        if (!cancelled) setDerived(null);
      }
    })();
    return () => { cancelled = true; };
  }, [text]);

  /** Writes one attempt down, before the request leaves and whenever its evidence changes. */
  const record = (key: string, digest: string, awaiting: boolean): void => {
    const rest = recordsRef.current.filter((item) => item.work_unit_id !== key);
    store([...rest, { work_unit_id: key, text_sha256: digest, awaiting }]);
  };

  /** The unaccounted record that freezes this key or this sentence, if there is one. */
  const frozenRecord = (key: string, digest: string): NarrationAttemptRecord | null =>
    recordsRef.current.find((item) => item.awaiting && (item.work_unit_id === key || item.text_sha256 === digest)) ?? null;

  /** One outbound intent at a time; a second click while one is in flight is dropped. */
  const exclusive = (operation: (context: ExclusiveContext) => Promise<void>): void => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const token = ++tokenRef.current;
    const capturedScope = scopeRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const live = (): boolean =>
      token === tokenRef.current && capturedScope === scopeRef.current && !controller.signal.aborted;
    setPhase("busy");
    setError(null);
    void (async () => {
      try {
        await operation({ controller, live });
      } finally {
        inFlightRef.current = false;
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    })();
  };

  /** The read-only reconciliation of one key. It never submits anything. */
  const reconcile = async (key: string, context: ExclusiveContext): Promise<void> => {
    setUncertainKey(key);
    try {
      const result = await props.readStatus(key, context.controller.signal);
      if (!context.live()) return;
      if (result.project_id !== props.projectId || result.work_unit_id !== key) {
        setStatus(null);
        setError("只读状态的回答不属于当前工程或当前工作键：没有采用这份回答。");
        setPhase("unknown");
        return;
      }
      setStatus(result);
      const digest = recordsRef.current.find((item) => item.work_unit_id === key)?.text_sha256;
      if (digest !== undefined) record(key, digest, result.state === "awaiting_receipt");
      setError(statusSentence(result));
      setPhase("unknown");
    } catch (reason) {
      if (!context.live()) return;
      setStatus(null);
      setError(`只读核对没有成功（${codeOf(reason)}）：仍然不能重发，请再查询一次只读状态。`);
      setPhase("unknown");
    }
  };

  /** One prepare call, under the caller's exclusive context. */
  const sendPrepare = async (key: string, requestText: string, context: ExclusiveContext): Promise<void> => {
    setAnswer(null);
    setStatus(null);
    setSuccessor(null);
    setSubmitted({ key, text: requestText });
    let digest: string;
    try {
      digest = await narrationTextDigest(requestText);
    } catch {
      if (!context.live()) return;
      setPhase("failed");
      setError("无法计算请求摘要：没有提交任何请求。");
      return;
    }
    // Recorded BEFORE the request leaves: a refresh, a lost connection, a revoked session
    // or an unmounted window can then never silently forget that this key was sent.
    record(key, digest, true);
    try {
      const result = await props.prepare(key, requestText, context.controller.signal);
      if (!context.live()) return;
      if (result.project_id !== props.projectId || result.work_unit_id !== key) {
        setPhase("failed");
        setError("Host 的回答不属于当前工程或当前工作键：没有采用这份回答。");
        return;
      }
      // A structured answer: the outcome of this key is known and recorded.
      record(key, digest, false);
      setAnswer(result);
      setPhase(result.state === "ready" ? "ready" : "pending");
    } catch (reason) {
      if (!context.live()) return;
      setAnswer(null);
      if (isUnknownNarrationOutcome(reason)) {
        setUncertainKey(key);
        setError(unknownText(reason));
        setPhase("unknown");
        // The uncertain outcome is reconciled with the read-only status, never re-sent.
        await reconcile(key, context);
        return;
      }
      // A structured refusal: the Host has answered for this key.
      record(key, digest, false);
      const detail = narrationRefusalDetail(reason);
      setPhase("failed");
      setError(refusalText(reason));
      setSuccessor(detail.successor === null || detail.successor === key
        ? null
        : { key: detail.successor, text: requestText });
    }
  };

  const submit = (key: string, requestText: string): void => {
    exclusive(async (context) => {
      let digest: string;
      try {
        digest = await narrationTextDigest(requestText);
      } catch {
        if (!context.live()) return;
        setPhase("failed");
        setError("无法计算请求摘要：没有提交任何请求。");
        return;
      }
      const frozen = frozenRecord(key, digest);
      if (frozen !== null) {
        // This key — or this very sentence under another recorded key — is still
        // unaccounted for. Reconcile it; never send, never mint, never backfill.
        setError("这个工作键或这一句的结果仍未对账：不会再次提交，也不会换新键或补录回执。正在只读核对。");
        await reconcile(frozen.work_unit_id, context);
        return;
      }
      await sendPrepare(key, requestText, context);
    });
  };

  const generate = (): void => {
    if (inFlightRef.current) return;
    const normalized = normalizeNarrationText(text);
    const problem = narrationRequestProblem(normalized);
    if (problem !== null) { setPhase("failed"); setError(problem); return; }
    exclusive(async (context) => {
      let key: string;
      let digest: string;
      try {
        digest = derived !== null && derived.text === normalized
          ? derived.digest
          : await narrationTextDigest(normalized);
        key = `narration-${digest}`;
      } catch {
        if (!context.live()) return;
        setPhase("failed");
        setError("无法计算稳定工作键：没有提交任何请求。");
        return;
      }
      if (!context.live()) return;
      const frozen = frozenRecord(key, digest);
      if (frozen !== null) {
        setUncertainKey(frozen.work_unit_id);
        await reconcile(frozen.work_unit_id, context);
        return;
      }
      await sendPrepare(key, normalized, context);
    });
  };

  const resume = (): void => {
    if (submitted === null || inFlightRef.current) return;
    submit(submitted.key, submitted.text);
  };

  /** Reads the status of one recorded key again. It needs no text and no derived key. */
  const reread = (key: string | null = uncertainKey): void => {
    if (key === null || inFlightRef.current) return;
    exclusive(async (context) => { await reconcile(key, context); });
  };

  /** Restarts the SAME key — only offered when the Host's record proves nothing was sent. */
  const restartSameKey = (): void => {
    if (inFlightRef.current || uncertainKey === null) return;
    const normalized = normalizeNarrationText(text);
    const known = recordsRef.current.find((item) => item.work_unit_id === uncertainKey);
    if (derived === null || derived.text !== normalized || known === undefined || known.text_sha256 !== derived.digest) {
      setPhase("unknown");
      setError("请先在文本框里输入与这个工作键相同的那一句：只有同一句话才能用原键重新开始。");
      return;
    }
    submit(uncertainKey, normalized);
  };

  /** Resumes the recorded task of the SAME key with the SAME text. */
  const resumeRecorded = (): void => {
    if (inFlightRef.current || uncertainKey === null) return;
    const normalized = normalizeNarrationText(text);
    const known = recordsRef.current.find((item) => item.work_unit_id === uncertainKey);
    if (derived === null || derived.text !== normalized || known === undefined || known.text_sha256 !== derived.digest) {
      setPhase("unknown");
      setError("请先在文本框里输入与这个工作键相同的那一句：继续读取的是已提交的那一句。");
      return;
    }
    submit(uncertainKey, normalized);
  };

  /** Continues one recorded key of the sentence that is in the box right now. */
  const resumeRecordedKey = (key: string): void => {
    if (inFlightRef.current) return;
    const normalized = normalizeNarrationText(text);
    const known = recordsRef.current.find((item) => item.work_unit_id === key);
    if (derived === null || derived.text !== normalized || known === undefined || known.text_sha256 !== derived.digest) {
      setPhase("unknown");
      setError("请先在文本框里输入与这个记录键相同的那一句：只有同一句话才能用这个键继续。");
      return;
    }
    submit(key, normalized);
  };

  /** An explicitly confirmed new attempt under the Host-minted successor key. */
  const confirmSuccessor = (): void => {
    if (successor === null || inFlightRef.current) return;
    submit(successor.key, successor.text);
  };

  const normalized = normalizeNarrationText(text);
  const frozen = derived !== null && frozenRecord(derived.key, derived.digest) !== null;
  const candidate = answer?.candidate ?? null;
  const generateLabel = frozen
    ? "该工作键结果不明：先只读核对"
    : phase === "failed" && submitted !== null && submitted.text === normalized
      ? "用同一工作键再试一次"
      : "生成旁白候选";

  return (
    <details className="nl-narration-candidate">
      <summary>旁白候选（合成配音，默认关闭）</summary>
      <p className="nl-muted">
        稳定工作键由规范化后的实际请求文本决定：同一句话重试或刷新后仍是同一个键，不会因为点击或网络异常另开键。
        请求发出前会记下这个键和请求摘要（不含正文）；结果不明时只做只读核对，不会重发，也不会在没有证据时换键。
      </p>
      <label htmlFor="nl-narration-text">旁白文本</label>
      <textarea
        id="nl-narration-text"
        value={text}
        disabled={phase === "busy"}
        onChange={(event) => setText(event.target.value)}
      />
      <button
        type="button"
        className="nl-primary"
        data-nl-narration-generate="true"
        disabled={phase === "busy" || normalized === ""}
        onClick={generate}
      >
        {phase === "busy" ? "正在读取…" : generateLabel}
      </button>
      {derived === null ? null : (
        <p className="nl-muted" data-nl-narration-work-key={derived.key}>
          当前文本的工作键 {derived.key}
        </p>
      )}

      {phase === "failed" && error !== null ? (
        <p className="nl-local-assets-error" role="alert" data-nl-narration-error="true">{error}</p>
      ) : null}
      {phase === "unknown" && error !== null ? (
        <p className="nl-local-assets-error" role="alert" data-nl-narration-unknown="true">{error}</p>
      ) : null}

      {phase === "unknown" ? (
        <div data-nl-narration-reconcile="true">
          <p className="nl-muted" data-nl-narration-status={status === null ? "unknown" : status.state}>
            {status === null
              ? "只读状态：尚未取得。"
              : `只读状态：${status.state}（${status.next_action}）`}
          </p>
          <button type="button" data-nl-narration-reread="true" onClick={() => reread()} disabled={phase !== "unknown" || uncertainKey === null}>
            再次查询只读状态
          </button>
          {status?.state === "unrecorded" ? (
            <button type="button" data-nl-narration-restart="true" onClick={restartSameKey}>
              用原键重新开始
            </button>
          ) : null}
          {status?.state === "accepted" ? (
            <button type="button" data-nl-narration-resume-recorded="true" onClick={resumeRecorded}>
              用原键与原文本继续
            </button>
          ) : null}
        </div>
      ) : null}

      {records.length > 0 ? (
        <div data-nl-narration-attempts="true">
          <p className="nl-muted">本工程已记录的工作键（只保存键与请求摘要，不保存正文）：</p>
          <ul>
            {records.map((item) => (
              <li key={item.work_unit_id} data-nl-narration-attempt={item.work_unit_id} data-nl-narration-attempt-awaiting={item.awaiting ? "true" : "false"}>
                <span>{item.work_unit_id}</span>
                <span> · {item.awaiting ? "待核对" : "已答复"}</span>
                <button
                  type="button"
                  data-nl-narration-reconcile-key={item.work_unit_id}
                  disabled={phase === "busy"}
                  onClick={() => reread(item.work_unit_id)}
                >
                  只读核对
                </button>
                <button
                  type="button"
                  data-nl-narration-continue-key={item.work_unit_id}
                  disabled={phase === "busy" || item.awaiting}
                  onClick={() => resumeRecordedKey(item.work_unit_id)}
                >
                  用原文续取此键
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {successor !== null && phase === "failed" ? (
        <div data-nl-narration-successor="true">
          <p className="nl-muted">
            Host 的记录证明这个工作键已处于明确终态或绑定已变更，并发放了一个新的尝试键 {successor.key}。
            旧键与它的历史结果都会保留；确认后才会用同一句话发起一次新的尝试，这不是改后缀规避。
          </p>
          <button type="button" data-nl-narration-confirm-successor="true" onClick={confirmSuccessor}>
            确认用新尝试键重新合成这一句
          </button>
        </div>
      ) : null}

      {phase === "pending" && answer !== null ? (
        <div data-nl-narration-pending="true">
          <p role="status">
            任务仍在进行（pending）：工作键 {answer.work_unit_id} 可以继续读取，不会重复提交。
          </p>
          {submitted !== null && submitted.text !== normalized ? (
            <p className="nl-muted">
              文本已改动：继续读取的是已提交的那一句；改动后的文本会作为新的候选。
            </p>
          ) : null}
          <button type="button" data-nl-narration-resume="true" onClick={resume} disabled={phase !== "pending"}>
            继续读取同一任务
          </button>
        </div>
      ) : null}

      {phase === "ready" && answer !== null && candidate !== null ? (
        <div data-nl-narration-ready="true">
          <p role="status">候选已生成：工作键 {answer.work_unit_id}</p>
          <ul>
            <li data-nl-narration-duration="true">实测时长 {candidate.duration_seconds.toFixed(2)} 秒</li>
            <li data-nl-narration-origin="true">
              合成标识 {candidate.recording_origin} · 类型 {candidate.kind} · 人工音质未确认
            </li>
            <li data-nl-narration-file="true">文件 {candidate.relative_path}</li>
            <li>{candidate.bytes} 字节 · 内容摘要 {candidate.sha256.slice(0, 16)}…</li>
          </ul>
          {answer.replayed_submission === true ? (
            <p className="nl-muted">本次读取沿用了已提交的任务，没有重复提交。</p>
          ) : null}
          <p className="nl-muted">
            这只是候选：不会自动采用，也不会替你声明任何权利。请在上面的「选择一个受控候选」里确认导入，并自行声明来源与许可。
          </p>
          {props.onGuideToInventory === undefined ? null : (
            <button type="button" data-nl-narration-guide="true" onClick={props.onGuideToInventory}>
              刷新候选与清单
            </button>
          )}
        </div>
      ) : null}
    </details>
  );
}
