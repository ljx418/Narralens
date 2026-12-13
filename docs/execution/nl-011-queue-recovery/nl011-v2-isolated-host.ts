/**
 * NL-011 · the isolated v2 acceptance · the shared access to the isolated Host.
 *
 * Everything the prepared acceptance scripts need to talk to the isolated runtime and to
 * look at its ledger, in one place. Nothing here writes to the ledger: the ledger is opened
 * read-only, and the only writer in the round is the Host itself.
 *
 * These modules live under docs/ because they are round evidence, not production code.
 * They import the production modules by relative path, so they exercise the real routes
 * and the real contract types — they do not re-implement them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import type {
  ArtifactPut, Intake, IntakePut, QuestionAnswer, Ref, Script, ShortFilmBrief, Storyboard, TaskPrepare, WorkflowRun,
} from "../../../src/contracts/agent-driven-types.js";

export interface Operator {
  format: string;
  instance_id: string;
  generation: number;
  origin: string;
  token: string;
}

export interface Session {
  cookie: string;
  csrf: string;
  origin: string;
  operator: Operator;
}

export interface JobRow {
  job_id: string;
  project_id: string;
  kind: string;
  state: string;
  attempt: number;
  owner: string | null;
  lease_expires_at: number | null;
  created_at: string;
  updated_at: string;
}

export interface LedgerView {
  jobs: JobRow[];
  budget: Record<string, unknown>[];
  events: { job_id: string; event: string; at: string }[];
}

/** The contract vectors are the frozen bodies of the A-mode routes. */
export function contractVectors(): { id: string; value: unknown }[] {
  const parsed = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8")) as { vectors: { id: string; value: unknown }[] };
  return parsed.vectors;
}

export function intakeVector(): IntakePut {
  return structuredClone(contractVectors().find((v) => v.id === "definition:IntakePut:valid")!.value) as IntakePut;
}

export function taskVector(): TaskPrepare {
  return structuredClone(contractVectors().find((v) => v.id === "definition:TaskPrepare:valid")!.value) as TaskPrepare;
}

/** The operator file is written by the runtime at start-up; it is never copied by hand. */
export function operatorFile(runtimeRoot: string): Operator {
  const value = JSON.parse(readFileSync(join(runtimeRoot, "workbench-operator.json"), "utf8")) as Operator;
  if (value.format !== "narralens.workbench-operator@1") throw new Error("OPERATOR_FILE_INVALID");
  return value;
}

/** The production session exchange: the operator token opens a ticket, the ticket buys a
 *  trusted-UI session (cookie + CSRF). No fixture credential is involved.
 *
 *  Every request here carries an optional abort signal, so a caller that runs out of
 *  budget can cancel the request instead of waiting for a Host that will never answer. */
export async function openSession(runtimeRoot: string, signal?: AbortSignal): Promise<Session> {
  const operator = operatorFile(runtimeRoot);
  const opened = await fetch(`${operator.origin}/api/workbench/session/open`, {
    method: "POST",
    headers: { Authorization: `Bearer ${operator.token}`, "Content-Type": "application/json", Origin: operator.origin },
    body: "{}",
    ...(signal === undefined ? {} : { signal }),
  });
  if (!opened.ok) throw new Error(`SESSION_OPEN_REFUSED:${opened.status}`);
  const openedBody = await opened.json() as { url: string };
  const ticket = new URL(openedBody.url).hash.replace(/^#workbench_ticket=/, "");
  if (!/^[A-Za-z0-9_-]{16,}$/.test(ticket)) throw new Error("SESSION_TICKET_INVALID");
  const exchanged = await fetch(`${operator.origin}/api/workbench/session/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: operator.origin },
    body: JSON.stringify({ ticket }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!exchanged.ok) throw new Error(`SESSION_EXCHANGE_REFUSED:${exchanged.status}`);
  const setCookie = exchanged.headers.getSetCookie().find((value) => value.startsWith("narralens"));
  if (setCookie === undefined) throw new Error("SESSION_COOKIE_MISSING");
  const body = await exchanged.json() as { csrf: string };
  return { cookie: setCookie.split(";")[0]!, csrf: body.csrf, origin: operator.origin, operator };
}

/** A caller for the A-mode and migration routes: cookie + CSRF + Origin, exactly what the
 *  workbench sends. The optional signal cancels the request. */
export function caller(session: Session): (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response> {
  return (path, body, signal) => fetch(`${session.origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Cookie: session.cookie,
      "X-Narralens-CSRF": session.csrf,
      Origin: session.origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal === undefined ? {} : { signal }),
  });
}

/** A read-only view of the isolated ledger. */
export function readLedger(runtimeRoot: string): LedgerView {
  const db = new DatabaseSync(join(runtimeRoot, "host.sqlite"), { readOnly: true });
  try {
    const jobs = db.prepare(
      "SELECT job_id, project_id, kind, state, attempt, owner, lease_expires_at, created_at, updated_at FROM job ORDER BY created_at",
    ).all() as unknown as JobRow[];
    let budget: Record<string, unknown>[] = [];
    try {
      budget = db.prepare("SELECT * FROM host_media_budget").all() as Record<string, unknown>[];
    } catch { budget = []; }
    let events: { job_id: string; event: string; at: string }[] = [];
    try {
      events = db.prepare("SELECT job_id, event, created_at AS at FROM job_event ORDER BY sequence").all() as unknown as { job_id: string; event: string; at: string }[];
    } catch { events = []; }
    return { jobs, budget, events };
  } finally { db.close(); }
}

/** The one-line-per-observation journal every prepared script writes into the evidence root. */
export class Timeline {
  readonly entries: { at: string; event: string; detail?: unknown }[] = [];
  mark(event: string, detail?: unknown): void {
    const entry = { at: new Date().toISOString(), event, ...(detail === undefined ? {} : { detail }) };
    this.entries.push(entry);
    console.log(`[${entry.at}] ${event}`);
  }
}

/**
 * The digest of the creative input closure, rebuilt the way the Host computes it.
 *
 * The Host owns the closure (`creativeInputClosure`): the brief version plus the current
 * question of that version with the version of its current answer, sorted by ascending
 * question id. A client cannot ask for the digest over the API, and every task body has to
 * carry it, so the client has to rebuild it from what the read routes return.
 *
 * The recipe is not a guess: `nl011-v2-closure-digest-check.ts` rebuilds it from the
 * isolated ledger and compares it with the digest the Host itself recorded on the accepted
 * content decision — the very value a client had to send.
 */
export function closureDigest(intake: Intake): string {
  const current = new Map<string, QuestionAnswer>();
  for (const answer of intake.current_answers) {
    if (answer.state === "current") current.set(answer.question_id, answer);
  }
  const questions = [...intake.questions]
    .sort((left, right) => left.question_id < right.question_id ? -1 : left.question_id > right.question_id ? 1 : 0)
    .map((question) => {
      const answer = current.get(question.question_id);
      return {
        question_id: question.question_id,
        question_version: question.version,
        answer: answer === undefined ? null : { answer_id: answer.answer_id, answer_version: answer.version },
      };
    });
  return canonicalDigest({
    intake_id: intake.intake_id,
    intake_version: intake.version,
    brief_sha256: intake.brief_sha256,
    questions,
  });
}

/**
 * The kinds of a project's artifacts, read from the ledger.
 *
 * The context route returns artifact refs but not their kinds, and a run has to name the
 * Script and the Storyboard by kind. The ledger copy of the isolated root is read
 * read-only for that one fact; nothing is written and no request body is built from
 * anything but these rows.
 */
export function artifactKinds(runtimeRoot: string, projectId: string): { id: string; kind: string; sha256: string; version: number }[] {
  const db = new DatabaseSync(join(runtimeRoot, "host.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare(
      "SELECT v.artifact_id, v.kind, v.content_digest, v.version FROM cp_a0_artifact_version v JOIN cp_a0_artifact_head h ON h.project_id = v.project_id AND h.artifact_id = v.artifact_id WHERE v.project_id = ? AND v.version = h.draft_version ORDER BY v.artifact_id",
    ).all(projectId) as { artifact_id: string; kind: string; content_digest: string; version: number }[];
    return rows.map((row) => ({ id: row.artifact_id, kind: row.kind, sha256: row.content_digest, version: row.version }));
  } finally { db.close(); }
}

/** The refs of the artifacts of a kind, in the shape the request bodies use. */
export function refsOfKind(rows: { id: string; kind: string; sha256: string; version: number }[], kind: string): Ref[] {
  return rows.filter((row) => row.kind === kind).map((row) => ({ id: row.id, sha256: row.sha256, version: row.version }));
}

/** The project facts, read from the Host's own context route. */
export interface ContextFacts {
  project_revision: number;
  source_digest: string;
  snapshot_id: string | null;
  artifacts: Ref[];
  active_run: WorkflowRun | null;
}

export async function readContext(call: (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response>,
  projectId: string, signal?: AbortSignal): Promise<ContextFacts | undefined> {
  const response = await call(`/api/agent/v1/projects/${projectId}/context`, undefined, signal);
  if (!response.ok) return undefined;
  const body = await response.json() as {
    project_revision: number; source_digest: string; snapshot_id: string | null;
    artifacts: Ref[]; active_run: WorkflowRun | null;
  };
  return {
    project_revision: body.project_revision,
    source_digest: body.source_digest,
    snapshot_id: body.snapshot_id,
    artifacts: body.artifacts,
    active_run: body.active_run,
  };
}

/**
 * The content decision the Host recorded for this project, and the creative closure
 * digest it decided against.
 *
 * The digest is the Host's own value, read from the ledger copy of the isolated root. A
 * client cannot ask for it over the API, so the request body carries the value the Host
 * itself wrote down — and the closure-digest cross-check proves that the client-side
 * recipe reproduces exactly this value.
 */
export function recordedContentDecision(runtimeRoot: string): { decisionId: string; closureDigest: string } | undefined {
  const db = new DatabaseSync(join(runtimeRoot, "host.sqlite"), { readOnly: true });
  try {
    const decision = db.prepare(
      "SELECT decision_id, input_digest FROM cp_a0_intake_content_decision WHERE choice = 'accept_content' ORDER BY recorded_at DESC LIMIT 1",
    ).get() as { decision_id: string; input_digest: string } | undefined;
    if (decision === undefined) return undefined;
    return { decisionId: decision.decision_id, closureDigest: decision.input_digest };
  } finally { db.close(); }
}

/** A prepared and authorized run: the run the Host made, and the grant it issued. */
export interface AuthorizedRun {
  run: WorkflowRun;
  grantId: string;
  scopeDigest: string;
}

/**
 * Prepares a run for the project and authorizes it.
 *
 * Every value in the two bodies comes from the Host: the content decision is the one the
 * Host recorded, the input digest is the closure that decision decided against, the input
 * refs are the Script and the Storyboard the project already holds, and the style ref is
 * the one the previous run's scope named.
 */
export async function prepareAuthorizedRun(
  call: (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response>,
  projectId: string,
  leg: string,
  options: {
    intakeDecisionId: string;
    inputDigest: string;
    inputRefs: Ref[];
    styleRef: Ref;
    templateId: "local-short-film" | "personal-short-film";
    correlationId?: string;
    signal?: AbortSignal;
  },
): Promise<{ run?: AuthorizedRun; refusal?: { status: number; body: string } }> {
  const stamp = Date.now();
  const prepared = await call(`/api/agent/v1/projects/${projectId}/runs`, {
    meta: {
      idempotency_key: boundedIdempotencyKey("run", `run|${leg}|${stamp}|${projectId}`),
      correlation_id: options.correlationId ?? `nl011-v2-${leg}`,
    },
    project_id: projectId,
    intake_decision_id: options.intakeDecisionId,
    template_id: options.templateId,
    template_version: 1,
    input_refs: options.inputRefs,
    input_digest: options.inputDigest,
    style_ref: options.styleRef,
    content_type: "short_film",
  }, options.signal);
  if (prepared.status !== 200) {
    return { refusal: { status: prepared.status, body: (await prepared.text()).slice(0, 400) } };
  }
  const run = await prepared.json() as WorkflowRun;
  const authorized = await call(`/api/agent/v1/projects/${projectId}/runs/${run.run_id}/authorization`, {
    meta: {
      idempotency_key: boundedIdempotencyKey("auth", `auth|${leg}|${stamp}|${run.run_id}`),
      correlation_id: options.correlationId ?? `nl011-v2-${leg}`,
    },
    project_id: projectId,
    run_id: run.run_id,
    scope_digest: run.scope_digest,
    choice: "authorize",
  }, options.signal);
  if (authorized.status !== 200) {
    return { refusal: { status: authorized.status, body: (await authorized.text()).slice(0, 400) } };
  }
  const authorization = await authorized.json() as { authorization_id: string; scope_digest: string };
  return { run: { run, grantId: authorization.authorization_id, scopeDigest: authorization.scope_digest } };
}

/**
 * The body of a real native draft task: the `assemble_draft` of the personal short film at
 * the "sample" step, which is the one task a freshly authorized run may dispatch.
 *
 * The delivery step is not reachable from a fresh run — it needs the "sample" gate to be
 * accepted, and a new run starts with only the definition gate accepted — so the sample
 * step is where a real draft is produced, and the Host's own preview worker turns its
 * SOURCE_ONLY completion into the preview render job.
 */
/**
 * The frozen limit of an idempotency key.
 *
 * The contract's `Meta.idempotency_key` pattern allows at most 64 characters, and the
 * validator checks it BEFORE anything else in the body. A key that is longer is refused
 * with `INVALID_REQUEST` and the decision is never even looked at — so the length of a
 * key is part of the contract, not a detail of the client.
 */
export const IDEMPOTENCY_KEY_MAX_LENGTH = 64;
export const IDEMPOTENCY_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/**
 * A bounded idempotency key for one decision.
 *
 * The key is DERIVED from what the decision is about, never from the wall clock:
 *
 * - the same closure asked for twice produces the SAME key, so a retry is a recall of
 *   the first decision instead of a second one (the Host compares the request digest
 *   when it recalls, so a deterministic body is what makes the recall honest);
 * - a different closure can never collide with it, because the identity is hashed;
 * - the length is bounded by construction: the identity enters as a short digest, so
 *   even an intake id that fills the contract's own 64 characters fits.
 */
export function boundedIdempotencyKey(scope: string, identity: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(scope)) throw new Error(`IDEMPOTENCY_SCOPE_INVALID:${scope}`);
  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 20);
  const key = `nl011-v2-${scope}-${digest}`;
  if (key.length > IDEMPOTENCY_KEY_MAX_LENGTH || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new Error(`IDEMPOTENCY_KEY_UNBOUNDED:${key.length}`);
  }
  return key;
}

/** The body of a content decision, in the shape the frozen route accepts. */
export interface ContentDecisionBody {
  meta: { idempotency_key: string; correlation_id: string };
  project_id: string | null;
  intake_id: string;
  intake_version: number;
  input_digest: string;
  request_id: string;
  choice: "accept_content" | "revise_content" | "reject_content";
  source: "agent_conversation" | "driver_relay";
  source_message_ref: string;
}

/**
 * The content decision the agent channel records.
 *
 * Every string in the body is inside the contract's own limits: the key and the request
 * id are derived from the closure (see `boundedIdempotencyKey`), and the correlation id
 * and the message ref are fixed names. The key is the field the frozen validator checks
 * first, so it is built here — in one place — and never spelled out at the call site.
 */
export function contentDecisionBody(options: {
  intakeId: string;
  intakeVersion: number;
  inputDigest: string;
  projectId?: string | null;
  scope?: string;
  correlationId?: string;
  sourceMessageRef?: string;
}): ContentDecisionBody {
  const scope = options.scope ?? "content";
  const identity = `${options.intakeId}|${options.intakeVersion}|${options.inputDigest}`;
  return {
    meta: {
      idempotency_key: boundedIdempotencyKey(scope, identity),
      correlation_id: options.correlationId ?? "nl011-v2-host-content",
    },
    project_id: options.projectId ?? null,
    intake_id: options.intakeId,
    intake_version: options.intakeVersion,
    input_digest: options.inputDigest,
    request_id: boundedIdempotencyKey(`${scope}-req`, identity),
    choice: "accept_content",
    source: "driver_relay",
    source_message_ref: options.sourceMessageRef ?? "nl011-v2-host-content",
  };
}

/* ------------------------------------------------------------------ *
 * The materialization's bindings.
 *
 * A native plan carries ONE CLIP PER SEGMENT, so the request that asks for it has to
 * carry one binding per segment — production's `BindingService` refuses anything else
 * ("The proposal has N segment(s) and M binding(s); they must correspond one to one"),
 * and a proposal with a single segment cannot become a plan at all: the plan builder
 * refuses a one-clip plan by name, because one clip is the retired D4.2 composite shape.
 *
 * The round of candidate g bound only `proposal.segments[0]` and took the first proposal
 * of the comparison, which was the single-segment one. Both were the driver's mistake:
 * the Host answered with its own reasons, and the round proved nothing about the
 * materialization it was built to prove.
 * ------------------------------------------------------------------ */

export interface MaterializationSegment {
  readonly segment_id: string;
  readonly duration_frames: number;
}

export interface MaterializationProposal {
  readonly proposal_id: string;
  readonly segments: readonly MaterializationSegment[];
}

export interface MaterializationAsset {
  readonly asset_id: string;
  readonly eligible: boolean;
  readonly duration_frames: number;
}

export interface SegmentBindingRequest {
  readonly segment_id: string;
  readonly asset_id: string;
  readonly source_start_frame: number;
  readonly source_end_frame_exclusive: number;
}

/**
 * The proposal the round materializes.
 *
 * A pinned proposal is always the one that is asked for — the round does not second-guess
 * an explicit pin, and a pinned proposal that cannot become a plan fails with the Host's
 * own reason, which is the truth of that case. A pin that names a proposal the comparison
 * does not carry is REFUSED: materializing a different proposal than the one that was
 * asked for would be a silent substitution, and the round's evidence would then describe
 * a film nobody pinned.
 *
 * Without a pin, the round asks for a proposal that CAN become a native plan: one with at
 * least two segments. A proposal with a single segment is refused by the plan builder by
 * name, so choosing it would prove nothing about the materialization.
 */
export function chooseMaterializableProposal(
  proposals: readonly MaterializationProposal[],
  pinnedProposalId: string | null | undefined,
): MaterializationProposal | undefined {
  if (pinnedProposalId !== null && pinnedProposalId !== undefined) {
    // An explicit pin is never replaced by another proposal — not even by one that would
    // work. Either the pinned proposal is there, or the round refuses.
    return proposals.find((proposal) => proposal.proposal_id === pinnedProposalId);
  }
  return proposals.find((proposal) => proposal.segments.length >= 2) ?? proposals[0];
}

/**
 * One binding per segment, in the proposal's own order.
 *
 * Every segment is cut from an eligible asset that is long enough for it, and no asset is
 * cut twice over the same frames: the frames already bound of an asset are remembered, so
 * the next segment that lands on it starts after them. A segment that prefers an asset no
 * other segment has used gets one, so two segments of two assets are two clips of two
 * assets — which is what "one clip per segment, each pointing at its own asset" means.
 *
 * Returns `undefined` when no eligible asset can host a segment: that is a refusal the
 * round has to report, not a binding it may invent.
 */
export function buildSegmentBindings(
  proposal: MaterializationProposal,
  assets: readonly MaterializationAsset[],
): SegmentBindingRequest[] | undefined {
  const eligible = assets.filter((asset) => asset.eligible)
    .sort((left, right) => right.duration_frames - left.duration_frames);
  const bound = new Map<string, number>();
  const bindings: SegmentBindingRequest[] = [];
  for (const segment of proposal.segments) {
    const unused = eligible.find((asset) => (bound.get(asset.asset_id) ?? 0) === 0
      && segment.duration_frames <= asset.duration_frames);
    const host = unused ?? eligible.find((asset) => (bound.get(asset.asset_id) ?? 0) + segment.duration_frames
      <= asset.duration_frames);
    if (host === undefined) return undefined;
    const start = bound.get(host.asset_id) ?? 0;
    bound.set(host.asset_id, start + segment.duration_frames);
    bindings.push({
      segment_id: segment.segment_id,
      asset_id: host.asset_id,
      source_start_frame: start,
      source_end_frame_exclusive: start + segment.duration_frames,
    });
  }
  return bindings;
}

/* ------------------------------------------------------------------ *
 * The acceptance composition: the Script, the Storyboard and the two
 * bodies that publish them.
 *
 * Round 8's project A held exactly ONE artifact — the `brief` carrier the
 * creation path writes — so the real created-task route had no Script and no
 * Storyboard to name, produced no task job, and the Host's own preview worker
 * had no SOURCE_ONLY to turn into a preview job. The composition was wrong,
 * not the Host.
 *
 * The smallest composition that satisfies the real route is:
 *
 *   - a Script with three paragraphs;
 *   - a Storyboard whose shots cover those paragraphs, one of which is a
 *     CONCEPT shot (no asset, a short concept text) and two of which show the
 *     registered diagnostic VIDEO;
 *   - a narration, because a planned caption needs the complete narration
 *     source (`native-draft-plan.ts`: "Native planned captions currently
 *     require the complete narration source").
 *
 * The frames are 31 + 29 + 30 = 90, which is exactly the frame count of the
 * diagnostic media the preparation writes (three seconds at 30 fps). The
 * narration has to cover the complete draft without trimming, so the three
 * lengths add up to the narration and are never added to it.
 *
 * The texts are ASCII on purpose: the concept text is measured against a
 * native card by the browser at render time, and a text that cannot be
 * measured is a failed render, not a failed assertion.
 * ------------------------------------------------------------------ */

/** The frames of the three shots of the acceptance storyboard. */
export const ACCEPTANCE_SHOT_FRAMES = { s1: 31, s2: 29, s3: 30 } as const;

/** The total frame count of the acceptance draft: the narration covers it exactly. */
export const ACCEPTANCE_TOTAL_FRAMES = 90;

/** The three paragraphs of the acceptance script. */
export function acceptanceScriptContent(): Script {
  return {
    kind: "script",
    paragraphs: [
      { paragraph_id: "p1", text: "The first paragraph of the isolated v2 acceptance script." },
      { paragraph_id: "p2", text: "The second paragraph of the isolated v2 acceptance script." },
      { paragraph_id: "p3", text: "The third paragraph of the isolated v2 acceptance script." },
    ],
  };
}

/**
 * The storyboard of the acceptance draft.
 *
 * The two picture shots name the registered diagnostic VIDEO; the third shot
 * is a CONCEPT shot, so it names no asset and carries a short concept text
 * (`planNativeDraft` refuses a shot without an asset and without concept
 * text). Every shot carries a caption, because a planned caption is what the
 * assembler turns into the subtitles the preview leg needs.
 */
export function acceptanceStoryboardContent(videoAssetId: string): Storyboard {
  return {
    kind: "storyboard",
    fps: 30,
    shots: [
      {
        shot_id: "s1", paragraph_id: "p1", asset_id: videoAssetId,
        duration_frames: ACCEPTANCE_SHOT_FRAMES.s1,
        caption: "the first diagnostic shot", concept_text: "",
      },
      {
        shot_id: "s2", paragraph_id: "p2", asset_id: videoAssetId,
        duration_frames: ACCEPTANCE_SHOT_FRAMES.s2,
        caption: "the second diagnostic shot", concept_text: "",
      },
      {
        shot_id: "s3", paragraph_id: "p3", asset_id: null,
        duration_frames: ACCEPTANCE_SHOT_FRAMES.s3,
        caption: "the third diagnostic shot", concept_text: "diagnostic concept",
      },
    ],
  };
}

/**
 * The body that registers one diagnostic local asset over the trusted-UI route.
 *
 * The declaration is the one the adjunct protocol accepts: a `generated`
 * source with no URI, a cleared commercial licence, and a recording origin
 * that is `null` for a VIDEO and `synthetic` for an AUDIO — the registry
 * refuses a video that claims a recording origin
 * (`local-asset-registry.ts`: a video's origin must be null).
 */
export function localAssetRegistrationBody(options: {
  projectId: string;
  candidateId: string;
  kind: "video" | "audio";
  idempotencyKey: string;
  correlationId: string;
}): {
  meta: { idempotency_key: string; correlation_id: string };
  project_id: string;
  candidate_id: string;
  source: { kind: "generated"; label: string; uri: null };
  license: { status: "cleared"; label: string; commercial_use: boolean };
  recording_origin: "synthetic" | null;
} {
  const label = "the isolated v2 acceptance round's own diagnostic media";
  return {
    meta: { idempotency_key: options.idempotencyKey, correlation_id: options.correlationId },
    project_id: options.projectId,
    candidate_id: options.candidateId,
    source: { kind: "generated", label, uri: null },
    license: { status: "cleared", label, commercial_use: true },
    recording_origin: options.kind === "audio" ? "synthetic" : null,
  };
}

/**
 * The body that publishes one artifact of the project.
 *
 * The closure digest is the one the Host itself recorded for the current
 * intake head: `CreativeProjectAuthority.assertArtifact` refuses an artifact
 * whose `input_digest` is not the closure of the CURRENT intake version.
 */
export function artifactPutBody(options: {
  projectId: string;
  inputDigest: string;
  content: Script | Storyboard;
  inputRefs: readonly Ref[];
  idempotencyKey: string;
  correlationId: string;
}): ArtifactPut {
  return {
    meta: { idempotency_key: options.idempotencyKey, correlation_id: options.correlationId },
    project_id: options.projectId,
    artifact_id: null,
    base_version: 0,
    input_digest: options.inputDigest,
    content: options.content as ArtifactPut["content"],
    input_refs: [...options.inputRefs],
  };
}

/**
 * The brief of the acceptance round, with the registered assets named.
 *
 * The material strategy and the brief have to name the SAME assets and the
 * SAME narration (`assertBriefConsistency`), and every declared rights
 * reference has to resolve to a real registered row whose bytes are still the
 * registered bytes (`CreatedRunFacts.#rights`). The style is carried over
 * unchanged: the style reference of the run is the project's `brief` carrier,
 * and the carrier's style has to equal the SELECTED intake's style.
 */
export function acceptanceBriefWithAssets(base: ShortFilmBrief, assets: readonly {
  readonly asset_id: string;
  readonly kind: "video" | "audio";
  readonly rights_ref: { readonly id: string; readonly version: number; readonly sha256: string };
}[]): ShortFilmBrief {
  const narration = assets.find((asset) => asset.kind === "audio");
  const brief: ShortFilmBrief = structuredClone(base);
  brief.local_asset_ids = assets.map((asset) => asset.asset_id);
  brief.narration_asset_id = narration?.asset_id ?? null;
  brief.content_brief.material_strategy = {
    ...brief.content_brief.material_strategy,
    asset_ids: brief.local_asset_ids,
    narration_asset_id: brief.narration_asset_id,
    rights_refs: assets.map((asset) => ({
      id: asset.rights_ref.id, version: asset.rights_ref.version, sha256: asset.rights_ref.sha256,
    })),
  };
  return brief;
}

export function draftTaskBody(options: {
  projectId: string;
  context: ContextFacts;
  authorized: AuthorizedRun;
  inputRefs: Ref[];
  closureDigest: string;
  idempotencyKey: string;
  correlationId: string;
}): TaskPrepare {
  const task = taskVector();
  task.meta = { idempotency_key: options.idempotencyKey, correlation_id: options.correlationId };
  task.project_id = options.projectId;
  task.kind = "assemble_draft";
  task.input_refs = options.inputRefs;
  task.snapshot_id = options.context.snapshot_id;
  task.base_revision = options.context.project_revision;
  task.source_digest = options.context.source_digest;
  task.render_spec = null;
  task.execution = {
    run_id: options.authorized.run.run_id,
    plan_version: 1,
    step_id: "sample",
    attempt: 1,
    input_digest: options.closureDigest,
    run_scope_digest: options.authorized.scopeDigest,
    authorization_id: options.authorized.grantId,
  };
  return task;
}
