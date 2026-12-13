/**
 * NL-011 · the isolated v2 Host driver · four producers under one budget.
 *
 * MAIN adopted the Host-internal controlled acceptance of
 * `NL011_V2_MATERIALIZE_INTERFACE_DECISION.md` (§「不新增路由的阶段验收」): the external 403
 * stays exactly as it is, no Workbench/HTTP/MCP write operation is registered, and the
 * fourth producer is driven by the Host's own `m5Replay` and `materialize` services inside
 * the test process.
 *
 * One Host, one ledger, one budget:
 *
 *   the Host     the v2 Host, hosted IN THIS PROCESS over the physical SQLite that already
 *                holds the classic migration facts. Its own worker drains its own jobs; its
 *                budget is the one `host_media_budget` row of that database.
 *   producer 1   project_creation  POST /api/agent/v1/projects            (real v2 entry)
 *   producer 2   created_task      POST /api/agent/v1/projects/:id/tasks  (real v2 entry)
 *   producer 3   created_preview   the Host's own preview worker, after a SOURCE_ONLY draft
 *   producer 4   materialize       host.m5Replay.replay(...) → host.materialize.request(...)
 *
 * ── what this revision answers ──────────────────────────────────────────────────────────
 *
 * The previous version of this driver proved only that the four legs can be requested one
 * after another: `budget.length <= 1` and a row count that never went down are true of a
 * round in which nothing ever competed. This revision proves the competition itself.
 *
 *  - ONE REAL HOLDER. A real `project_creation` run takes the only slot of the shared
 *    budget and is parked by the Host's own controlled boundary, right after it took its
 *    lease. The lease is a committed one: the park is placed after the claim's own
 *    transaction, so the ledger shows a running job with a live lease, and the producer's
 *    heartbeat keeps renewing it while it is parked.
 *  - THE OTHERS WAIT. While the holder holds the slot, the preview and the materialization
 *    are asked for their work through their own normal entries, and the round records what
 *    the ledger says about each of them: queued, attempt 0, no lease, no `running` event.
 *  - A CROSS-PRODUCER OVERLAP. The waiters belong to different producers and the holder
 *    belongs to another one, so the competition is between producers and not inside one
 *    producer's own queue.
 *  - AFTER THE RELEASE. The single budget row is still one, the four producers' new jobs
 *    are attributable to their own durable inputs and to their `running` events (the seven
 *    rows that were already in the ledger are excluded), the real occupancy peak stayed at
 *    one, every producer produced its own output, and every job ended where it should.
 *
 * Anything that is missing or that failed is a non-zero exit. A check that could not be
 * run is a failed check, never a green one.
 *
 * ── the beats, and why they are a sequence and not a race ───────────────────────────────
 *
 * The order of the beats is what makes the contention deterministic. All four producers
 * spend the same one slot (`MEDIA_RESOURCE_KINDS` = render / materialize /
 * snapshot_publish), and the head of the global media queue is decided by the durable
 * facts: a project that never took a media job goes before every project that did
 * (`RevisionStore.#orderMediaCandidates`).
 *
 *   1  project A is created. Its own creation job takes the slot, publishes the empty
 *      native draft and settles. Project A has now claimed a media job.
 *   2  project A is COMPOSED, over the Host's own routes: the round's own diagnostic
 *      material is registered over the real local-material routes, the intake is updated
 *      to name it, the content decision is relayed on the agent channel against the new
 *      intake version, and the Script and the Storyboard are published. A project that
 *      holds only its `brief` carrier cannot carry a draft task, and the preview leg
 *      needs a SOURCE_ONLY to turn into a preview job — so this composition is the
 *      difference between four producers and two.
 *   3  project A's draft task is posted, and it TAKES the slot: the ledger is read until
 *      the task's own job is running with a lease. This order is forced by the queue's
 *      own rule — project B's creation job would sort FIRST (project B never claimed a
 *      media job), and a creation job that takes the slot before the task does would
 *      park with it forever, and the task would never settle at all.
 *   4  project B is created while the task still holds the slot. Project B's creation job
 *      is enqueued and waits: it is `queued`, attempt 0, no lease — the first piece of
 *      waiting evidence, taken from the ledger, not asserted.
 *   5  the draft task settles into its SOURCE_ONLY and the Host's own preview worker turns
 *      that completion into the preview render job. Now two jobs are queued: project B's
 *      creation (project B never claimed a media job ⇒ it sorts FIRST) and project A's
 *      preview (project A already claimed ⇒ it sorts later). The creation producer asks
 *      for its own job by name and takes the head: it parks at `after_lease` and HOLDS the
 *      slot. The preview worker asks for its own job, is told the head moved, and waits.
 *   6  the materialization is asked for through the Host's own service. Its job is queued
 *      and waits: the slot is spent.
 *   7  the ledger is read while the holder still holds the slot: the holder is running with
 *      a live lease, and every waiter is queued with attempt 0, no lease and no `running`
 *      event. The waiters belong to two different producers.
 *   8  the holder is released. The waiters converge, one at a time.
 *   9  the ledger is judged, and the COMPOSITION is judged with it: the registered
 *      material, the inputs the task and the run carried, the prepared source the task
 *      produced, the preview that was spawned from that source and the receipt the
 *      preview wrote. A round whose composition is incomplete is a failed round.
 *
 * ── the seams, and the one that is not there ─────────────────────────────────────────────
 *
 * The park uses the production boundary of the project-creation producer
 * (`CreationApplicationOptions.worker.boundary`, the `after_lease` point of
 * `CREATION_WORK_BOUNDARIES`). It is the only pause point the Host exposes that is
 * OUTSIDE the claim's write transaction:
 *
 *   · the admission's own fault points (`MediaAdmissionFaultPoint`) fire INSIDE the
 *     claim transaction (`RevisionStore.claimMediaJob`), so a run parked there holds the
 *     write lock and its lease is not committed — the ledger would not show a holder;
 *   · the created-task chain and the preview worker have no pause point at all, and the
 *     Host builds `MaterializeService` inline (`src/host/server.ts:531`), so the
 *     materialization's own `after_lease` fault is not reachable through the Host.
 *
 * The three producers that wait are therefore waiting for a producer that really holds
 * the slot, and the holder is a producer's own run — not a row the driver wrote.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import { NarralensHost } from "../../../src/host/server.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { ProjectCatalog } from "../../../src/host/projects/project-catalog.js";
import { CreationApplication } from "../../../src/host/agent-driven/creation-application.js";
import { initialInstanceId, runtimeRoot, writePrivateJson } from "../../../src/host/agent-driven/owned-runtime.js";
import { createRoundRoots } from "./nl011-v2-owned-roots.mjs";
import { ServiceHealthRegistry } from "../../../src/launcher/health-registry.js";
import { validateAgentDefinition } from "../../../src/contracts/agent-driven-validator.js";
import { validateMaterializeRequest } from "../../../src/contracts/validator.js";
import { canonicalJson } from "../../../src/host/engine/source-digest-v1.js";
import { styleDigest } from "../../../src/host/creative/digest.js";
import type { Instance, Intake, IntakePut, JobReceipt, ShortFilmBrief } from "../../../src/contracts/agent-driven-types.js";
import type { ComparisonReplayRequestV1 } from "../../../src/contracts/wave3-types.js";
import {
  acceptanceBriefWithAssets, acceptanceScriptContent, acceptanceStoryboardContent, artifactKinds, artifactPutBody,
  boundedIdempotencyKey, buildSegmentBindings, caller, chooseMaterializableProposal, closureDigest,
  contentDecisionBody, draftTaskBody, localAssetRegistrationBody, openSession,
  prepareAuthorizedRun, readContext, refsOfKind, Timeline,
} from "./nl011-v2-isolated-host.js";
import { readProjectLedgerFacts } from "./nl011-v2-project-ledger.js";
import {
  evaluateRound, judgeBudget, judgeCleanup, judgeComposition, judgeContention, judgeMalformedBinding,
  judgeClaimRefusals, judgeMaterializationOutcome, judgeOutputs, judgePeak, judgePreviewReceipts,
  judgePreReleaseRefusals, judgeProducers, judgeRendererIdentity, reconcileEligibleWaiters,
  aggregateRoundVerdicts,
  leasedMediaJobs, mediaOccupancy, newJobsSince, PRODUCERS, projectLedgerObservationProblem,
  runningEventCounts, sameProjectLedger, RENDERER_IDENTITY_SOURCE,
  type ClaimObservation, type ClaimRoundFacts, type ClaimWaiterFacts, type CompositionFacts,
  type HolderLeaseObservation, type LedgerJobRow,
  type MalformedBindingFacts as VerdictMalformedBindingFacts,
  type MaterializationOutcomeFacts, type NativeRendererIdentityFacts, type OccupancySample,
  type OutputObservation, type PreReleaseRefusalGate, type PreReleaseRoundFacts,
  type ProducerName, type ProducerObservation, type ProjectLedgerFacts,
  type ProxyRendererIdentityFacts,
} from "./nl011-v2-materialize-host-verdicts.js";
import {
  ClaimObserver, installClaimObserver, readCurrentHolderLeaseState, readQueuedPreviewIdentity,
  resolveProductionClaimCallSites,
  type HolderLeaseState, type ObservedClaim, type ObservedHolderLease,
} from "./nl011-v2-claim-observer.js";
import {
  readPreviewReceipts,
  type PreviewReceiptCheck,
} from "./nl011-v2-preview-receipts.js";
import {
  selectPreviewForTask,
  type PreviewAnchor,
  type PreviewSelection,
} from "./nl011-v2-preview-selection.js";
import {
  boundedClose, isInside, isProductionRoot, judgeCatalogFixture, judgeDeliveryRoot,
  judgeExecutionClosure, judgeExecutionManifest, judgeIsolatedLedger, judgePinnedFiles, judgePreflight,
  judgeRootContainment, judgeRunnerShim, judgeSecretScan, judgeSourcePin, parseClosure,
  judgeClosureCoverage, judgeClosureIsolation, readSheet, sanitizedPath,
  type AcceptanceSheet, type CatalogEntryFacts, type ClosureEntry, type ExecutionManifestFacts,
  type IsolatedLedgerFacts, type ManifestEntry, type PreflightCheck, type RunnerShimFacts,
} from "./nl011-v2-materialize-host-guards.js";
import {
  collectClosure, REQUIRED_CLOSURE_FILES, REQUIRED_STATIC_PACKAGES,
} from "./nl011-v2-freeze.js";
import {
  MATERIALIZE_FIX_CURRENT,
  MATERIALIZE_FIX_PATHS,
  classifyMaterializeFixDigest,
  describeMaterializeFixState,
} from "./nl011-v2-materialize-fix-identity.js";

/** The copied checkout the driver runs inside. The Host's own roots follow the module
 *  location, so the migrated tree and the recorded comparisons are read from here. */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * The bytes of the classic materialization fix — see `nl011-v2-materialize-fix-identity.ts`.
 *
 * The expectation is the **reviewed current identity**; the round E bytes are kept as a
 * RECORD, and a tree that still carries them is called STALE rather than "different".
 *
 * These digests are a CONSTANT of the driver, not a field of the sheet: the driver hashes
 * the files that are really there and compares them with these. A sheet that carries its
 * own expected value would be compared with itself, and a sheet that was written from a
 * wrong file agrees with itself perfectly — so the sheet's own claim is classified
 * against the same constant, never against itself.
 */

/** The budget of a request: no request of the round may wait longer than this. */
const REQUEST_BUDGET_MS = 30_000;

/** The states a job ends in. A job in one of them is over; a job in none of them is not. */
const TERMINAL_STATES = ["succeeded", "failed", "cancelled", "attention", "completed_after_cancel"] as const;

const PREP = process.env.NL011_PREP_ROOT;
const EXECUTE = process.env.NL011_ACCEPTANCE_EXECUTE === "1";
const PORT = Number(process.env.NL011_V2_PORT ?? "39419");
const DEADLINE_MS = Number(process.env.NL011_ACCEPTANCE_DEADLINE_MS ?? "900000");
const EVIDENCE = process.env.NL011_EVIDENCE_DIR
  ?? (PREP === undefined ? "" : join(PREP, "evidence", "v2-materialize"));

/** The frozen acceptance input sheet. Everything the round needs that is not a fact the
 *  Host can prove for itself is named here, and every field of it is checked before it
 *  is used. The shape and its strict reader live in the guards module, so the thing that
 *  writes the sheet and the thing that reads it cannot drift apart. */
type AcceptanceInputs = AcceptanceSheet;

class Timeout extends Error {
  constructor(readonly label: string) { super(`BOUNDED_WAIT_EXPIRED:${label}`); }
}

/** The bounded wait. Nothing in this driver waits forever. */
class Bounded {
  readonly deadline: number;
  constructor(readonly budgetMs: number) { this.deadline = Date.now() + budgetMs; }
  get remainingMs(): number { return this.deadline - Date.now(); }
  async run<T>(label: string, work: Promise<T>): Promise<T> {
    const remaining = this.remainingMs;
    if (remaining <= 0) throw new Timeout(label);
    let handle: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<never>((_, reject) => {
      handle = setTimeout(() => reject(new Timeout(label)), remaining);
    });
    try { return await Promise.race([work, expiry]); }
    finally { if (handle !== undefined) clearTimeout(handle); }
  }
}

type Call = ReturnType<typeof caller>;

/**
 * One request, bounded.
 *
 * Every request of the round carries a signal, so a Host that stops answering cannot
 * keep the round alive: the request is aborted when its budget runs out, and the abort
 * is an error the round records — never a silence and never a wait that never ends.
 */
async function request(call: (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response>,
  path: string, body: unknown | undefined, budgetMs: number, label: string): Promise<Response> {
  const controller = new AbortController();
  const handle = setTimeout(() => controller.abort(new Error(`REQUEST_ABORTED:${label}`)), Math.max(1, budgetMs));
  handle.unref?.();
  try {
    return await call(path, body, controller.signal);
  } finally { clearTimeout(handle); }
}

/**
 * The signal of one leg of the round.
 *
 * Every request of the round carries a signal, so a Host that stops answering cannot
 * keep the round alive: the request is aborted when its budget runs out, and the abort
 * is an error the round records — never a silence and never a wait that never ends.
 */
function legSignal(bounded: Bounded): { signal: AbortSignal; release: () => void } {
  const controller = new AbortController();
  const handle = setTimeout(() => controller.abort(new Error("REQUEST_ABORTED:leg")),
    Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)));
  handle.unref?.();
  return { signal: controller.signal, release: () => clearTimeout(handle) };
}

/** One request, bounded by what is left of the round's deadline. */
function callBounded(call: Call, path: string, body: unknown | undefined, bounded: Bounded, label: string):
Promise<Response> {
  return request(call, path, body, Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), label);
}

const timeline = new Timeline();
/** The facts the round could not establish. One of them is a failed round. */
const prerequisites: { leg: string; missing: string; detail?: unknown }[] = [];
/** The things the round tried but did not need. They are recorded, and they do not fail it. */
const optional: { leg: string; note: string; detail?: unknown }[] = [];
const missing = (leg: string, what: string, detail?: unknown): void => {
  prerequisites.push({ leg, missing: what, ...(detail === undefined ? {} : { detail }) });
  timeline.mark("prerequisite.missing", { leg, what, ...(detail === undefined ? {} : { detail }) });
};
const noted = (leg: string, note: string, detail?: unknown): void => {
  optional.push({ leg, note, ...(detail === undefined ? {} : { detail }) });
  timeline.mark("optional", { leg, note, ...(detail === undefined ? {} : { detail }) });
};

/** One check of the preflight. `stage` says when it matters: a static check has to hold
 *  before the plan is printed, an execute check has to hold before anything is started.
 *  The shape is the guards module's, so that the rule that refuses the round is the same
 *  rule that the cases can fail. */
type Check = PreflightCheck;

/** The ledger, read read-only from the one physical SQLite. Nothing here writes. */
interface LedgerView {
  jobs: LedgerJobRow[];
  budget: { id: number; capacity: number; source: string }[];
  migrations: { migration_id: string; project_id: string; target_project_id: string; state: string }[];
}

const JOB_COLUMNS = "job_id, kind, project_id, state, attempt, lease_owner, lease_expires_at, created_at, updated_at";

function readLedger(dbPath: string): LedgerView {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const jobs = db.prepare(`SELECT ${JOB_COLUMNS} FROM job ORDER BY created_at`).all() as unknown as LedgerView["jobs"];
    let budget: LedgerView["budget"] = [];
    try { budget = db.prepare("SELECT id, capacity, source FROM host_media_budget").all() as LedgerView["budget"]; }
    catch { budget = []; }
    let migrations: LedgerView["migrations"] = [];
    try {
      migrations = db.prepare(
        "SELECT migration_id, project_id, target_project_id, state FROM migration ORDER BY created_at",
      ).all() as unknown as LedgerView["migrations"];
    } catch { migrations = []; }
    return { jobs, budget, migrations };
  } finally { db.close(); }
}

/** The sha256 of a file. */
function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * One snapshot of the ledger, read inside ONE read transaction.
 *
 * The holder, the waiters and the `running` events have to be read together: read one
 * after another, the ledger moves between the reads and the round compares facts of two
 * different moments — a waiter that had not started yet would look like a waiter that
 * had never started. A deferred read transaction holds ONE snapshot of the database for
 * the whole read, so the three facts belong to one moment.
 *
 * A read that does not come back whole says so. An observation that failed is not an
 * observation that found nothing, and the difference is the difference between a failed
 * round and a green one.
 */
interface LedgerSnapshot {
  readonly complete: boolean;
  readonly error?: string;
  readonly jobs: readonly LedgerJobRow[];
  readonly events: readonly { job_id: string; type: string; created_at: string }[];
  readonly at: string;
}

function readSnapshot(dbPath: string): LedgerSnapshot {
  const at = new Date().toISOString();
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("BEGIN DEFERRED");
    try {
      const jobs = db.prepare(`SELECT ${JOB_COLUMNS} FROM job`).all() as unknown as LedgerJobRow[];
      const events = db.prepare("SELECT job_id, type, created_at FROM job_event ORDER BY event_id")
        .all() as unknown as { job_id: string; type: string; created_at: string }[];
      db.exec("COMMIT");
      return { complete: true, jobs, events, at };
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* the transaction is already gone */ }
      return {
        complete: false, error: error instanceof Error ? error.message : String(error),
        jobs: [], events: [], at,
      };
    }
  } catch (error) {
    return {
      complete: false, error: error instanceof Error ? error.message : String(error),
      jobs: [], events: [], at,
    };
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* already closed */ } }
  }
}

/** The sheet, read strictly. A field that is absent or of the wrong shape stops the round
 *  before anything is started: a half-read sheet is not a frozen input. The strict rule
 *  itself is in the guards module, where it can be failed on purpose. */
function readInputs(): { inputs: AcceptanceInputs | undefined; errors: string[] } {
  if (PREP === undefined) return { inputs: undefined, errors: ["NL011_PREP_ROOT_REQUIRED"] };
  const path = join(PREP, "acceptance-inputs.json");
  if (!existsSync(path)) return { inputs: undefined, errors: [`ACCEPTANCE_INPUT_SHEET_MISSING:${path}`] };
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, "utf8")); }
  catch { return { inputs: undefined, errors: ["ACCEPTANCE_INPUT_SHEET_UNREADABLE"] }; }
  const read = readSheet(raw);
  return { inputs: read.sheet, errors: [...read.errors] };
}

/**
 * The runner shim.
 *
 * The round needs a `claude` that is a local, deterministic program — the repository's own
 * fixture runner — and it must be that program and nothing else. A missing shim STOPS the
 * round: the PATH is never allowed to fall back to a real provider, because a leg that
 * reached a paid service would be a fact about the service and not about this Host.
 *
 * The decision is the guards module's; this function only observes the facts (is the file
 * there, is it the pinned bytes, may it run, what would the PATH answer) and asks.
 */
function resolveRunnerShim(inputs: AcceptanceInputs): { path: string; ok: boolean; detail: string } {
  const pinned = inputs.composition?.runner_shim;
  const pinnedPath = typeof pinned?.path === "string" ? pinned.path : "";
  const pinnedSha = typeof pinned?.sha256 === "string" ? pinned.sha256 : "";
  const there = pinnedPath.length > 0 && existsSync(pinnedPath);
  const observed = there ? sha256(pinnedPath) : null;
  const executable = there ? (statSync(pinnedPath).mode & 0o111) !== 0 : false;
  // The PATH of this process is sanitized: the shim's directory first, and the ordinary
  // system directories after it. The resolution check proves which program wins.
  if (pinnedPath.length > 0) process.env.PATH = sanitizedPath(dirname(pinnedPath));
  const resolved = resolveOnPath("claude");
  const facts: RunnerShimFacts = {
    pinned_path: pinnedPath, pinned_sha256: pinnedSha, observed_sha256: observed,
    executable, resolved_on_path: resolved,
  };
  const verdict = judgeRunnerShim(facts);
  return {
    path: pinnedPath,
    ok: verdict.ok,
    detail: verdict.ok
      ? `the pinned shim answers for claude (${(observed ?? "").slice(0, 12)})`
      : verdict.reasons.join("; "),
  };
}

/** Which file the PATH would run for a command. */
function resolveOnPath(command: string): string | null {
  for (const directory of (process.env.PATH ?? "").split(":")) {
    if (directory.length === 0) continue;
    const candidate = join(directory, command);
    if (existsSync(candidate)) {
      try { if (statSync(candidate).mode & 0o111) return candidate; } catch { /* not a file */ }
    }
  }
  return null;
}

/** Whether a port can be taken right now. The round takes it later; the check is here so
 *  that a busy port is a refused round and not a failed Host. */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const server = createServer();
    server.once("error", () => done(false));
    server.once("listening", () => { server.close(() => done(true)); });
    server.listen(port, "127.0.0.1");
  });
}

/**
 * The entries of the execution manifest, as the file holds them.
 *
 * The manifest is a list of `path<TAB>size<TAB>sha256` lines, one per file of the
 * source, with the paths relative to the source root. A line that does not have that
 * shape is skipped: the manifest is evidence, not an input, and a line the reader does
 * not understand is a line the reader does not rely on.
 */
function parseManifest(path: string): { entries: ManifestEntry[]; error?: string } {
  let text: string;
  try { text = readFileSync(path, "utf8"); }
  catch (error) { return { entries: [], error: error instanceof Error ? error.message : String(error) }; }
  const entries: ManifestEntry[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const size = Number(parts[parts.length - 2]);
    if (!Number.isFinite(size)) continue;
    entries.push({ path: parts.slice(0, parts.length - 2).join("\t"), size, sha256: parts[parts.length - 1] ?? "" });
  }
  return { entries };
}

/**
 * The preflight.
 *
 * Everything here is read-only: the round may not touch a path it was not given, may not
 * take a port that is already taken, may not run without the pinned runner, and may not
 * run on a source that nobody has frozen. The rules are the guards module's; this
 * function observes the facts and asks.
 *
 * Every pin is checked against the ACTUAL bytes: the files of the round's own checkout,
 * the isolated ledger, the catalog descriptor, the runner shim and the execution
 * manifest. A pin that is empty, that is a placeholder, or that names the wrong file is
 * a refusal with its own reason.
 */
async function preflight(inputs: AcceptanceInputs, shim: { path: string; ok: boolean; detail: string }): Promise<Check[]> {
  const checks: Check[] = [];
  const push = (name: string, ok: boolean, stage: Check["stage"], detail: string): void => {
    checks.push({ name, ok, stage, detail });
  };

  push("the acceptance root is a directory",
    existsSync(inputs.acceptance_root) && statSync(inputs.acceptance_root).isDirectory(), "static", inputs.acceptance_root);
  push("the shared SQLite is there", existsSync(inputs.shared_db), "static", inputs.shared_db);
  push("the shared SQLite is inside the acceptance root", isInside(inputs.acceptance_root, inputs.shared_db),
    "static", `${inputs.shared_db} under ${inputs.acceptance_root}`);
  push("the vendor root is there", existsSync(inputs.vendor_root), "static", inputs.vendor_root);
  push("the migrations root is there", existsSync(join(REPO_ROOT, "var", "migrations")),
    "static", join(REPO_ROOT, "var", "migrations"));

  // The acceptance root has to be an ISOLATED root: not a path of this checkout and not
  // the tree this checkout writes into. A root named `var/` would be the production
  // database and delivery area whatever the sheet calls it.
  const productionRoots = [REPO_ROOT, inputs.source_pin.base_root];
  const isProduction = isProductionRoot(inputs.acceptance_root, productionRoots);
  push("the acceptance root is not a production root", !isProduction, "static",
    isProduction ? `${inputs.acceptance_root} is inside ${productionRoots.join(" or ")}` : inputs.acceptance_root);

  // The isolated ledger: the copy the preparation made, verified from its bytes.
  const ledgerFacts: IsolatedLedgerFacts = {
    path: inputs.shared_db,
    pinned_sha256: inputs.composition?.ledger_sha256 ?? "",
    observed_sha256: existsSync(inputs.shared_db) ? sha256(inputs.shared_db) : null,
    inside_acceptance_root: isInside(inputs.acceptance_root, inputs.shared_db),
    acceptance_root_is_production: isProduction,
  };
  const ledgerVerdict = judgeIsolatedLedger(ledgerFacts);
  push("the isolated ledger is the pinned copy", ledgerVerdict.ok, "static",
    ledgerVerdict.ok ? `${ledgerFacts.observed_sha256}` : ledgerVerdict.reasons.join("; "));

  // Every root the round writes has to be inside the place it was given: the acceptance
  // root for the Host's own roots, the preparation root for the evidence.
  const written: [string, string, string][] = [
    ["the snapshots root", join(inputs.acceptance_root, "snapshots"), inputs.acceptance_root],
    ["the adoption staging root", join(inputs.acceptance_root, "adoption-stage"), inputs.acceptance_root],
    ["the derived root", join(inputs.acceptance_root, "derived"), inputs.acceptance_root],
    ["the studio runtime root", join(inputs.acceptance_root, "studio-runtime"), inputs.acceptance_root],
    ["the created projects root", join(inputs.acceptance_root, "projects"), inputs.acceptance_root],
    ["the native workspace root", join(inputs.acceptance_root, "native-workspaces"), inputs.acceptance_root],
    ["the local asset source root", join(inputs.acceptance_root, "local-assets", "source"), inputs.acceptance_root],
    ["the local asset storage root", join(inputs.acceptance_root, "local-assets", "storage"), inputs.acceptance_root],
    ["the driver runtime root", join(inputs.acceptance_root, "driver"), inputs.acceptance_root],
    ["the delivery root", inputs.composition?.delivery_root ?? "", inputs.acceptance_root],
    ["the evidence root", EVIDENCE, PREP ?? ""],
  ];
  const containment = judgeRootContainment(written.map(([name, path, root]) => ({ name, path, root })));
  push("every root the round writes is inside its root", containment.ok, "static",
    containment.ok ? `${written.length} roots` : containment.reasons.join("; "));

  // The delivery root: the round writes finished packages there, and a leftover
  // configuration from an earlier round would point it somewhere the round does not own.
  const configuredDelivery = process.env.NARRALENS_DELIVERY_ROOT ?? null;
  const deliveryRoot = inputs.composition?.delivery_root ?? "";
  const deliveryVerdict = judgeDeliveryRoot({
    configured: configuredDelivery,
    effective: deliveryRoot,
    acceptance_root: inputs.acceptance_root,
    inside_acceptance_root: deliveryRoot.length > 0 && isInside(inputs.acceptance_root, deliveryRoot),
  });
  push("the delivery root is the round's own", deliveryVerdict.ok, "static",
    deliveryVerdict.ok
      ? `${deliveryRoot}${configuredDelivery === null ? " (no leftover configuration)" : ` (the leftover configuration ${configuredDelivery} is inside the isolated root)`}`
      : deliveryVerdict.reasons.join("; "));

  push("the port is free", await portIsFree(PORT), "static", `port ${PORT}`);
  push("the pinned runner shim answers for claude", shim.ok, "static", shim.detail);

  // The catalog is the DEFAULT one: one entry, and the descriptor it names is a fixture
  // of this checkout. The v2 runtime hands its Host an EMPTY catalog, so this composition
  // is stated here instead of being assumed.
  const catalog = inputs.composition?.catalog ?? [];
  const catalogFacts: CatalogEntryFacts[] = catalog.map((entry) => {
    const there = existsSync(entry.descriptor);
    return {
      project_id: entry.project_id, descriptor: entry.descriptor, descriptor_sha256: entry.descriptor_sha256,
      exists: there, observed_sha256: there ? sha256(entry.descriptor) : null,
    };
  });
  const catalogVerdict = judgeCatalogFixture(catalogFacts);
  push("the catalog fixture is the pinned one", catalogVerdict.ok, "static",
    catalogVerdict.ok
      ? catalog.map((entry) => `${entry.project_id} → ${entry.descriptor}`).join(", ")
      : catalogVerdict.reasons.join("; "));

  // The classic materialization fix another lane landed: the comparison identity of a
  // fractional cost is computed outside `canonicalJson`. The round's own copy has to be
  // those bytes, or the materialization leg would be refused for a reason that has
  // nothing to do with this round. The digests are the ones round E froze, and they
  // live in the DRIVER — so the comparison is against the bytes that are really there.
  const fixFiles = MATERIALIZE_FIX_PATHS.map((relative) => ({
    name: relative,
    path: join(REPO_ROOT, relative),
    pinned_sha256: MATERIALIZE_FIX_CURRENT[relative],
    observed_sha256: existsSync(join(REPO_ROOT, relative)) ? sha256(join(REPO_ROOT, relative)) : null,
  }));
  const fixVerdict = judgePinnedFiles(fixFiles);
  // The observed bytes are named in one word: CURRENT (the reviewed identity), STALE
  // (the recorded round E bytes) or TAMPERED (something else). All three are refused;
  // what differs is the REASON, and a reason is what a reader can act on.
  // The verdict NAMES stay as they are: the round's check-line identity is consumed by
  // the R7 PLAN rules, and a rename would change it. What the bytes ARE is said in the
  // reason, which is where a reader can act on it.
  const fixStates = fixFiles.map((file) => describeMaterializeFixState(file.name, file.observed_sha256));
  push("the classic materialization fix bytes are the round E bytes", fixVerdict.ok, "execute",
    fixVerdict.ok
      ? fixStates.join("; ")
      : `${fixStates.join("; ")}; ${fixVerdict.reasons.join("; ")}`);

  // The sheet's own observation of those files has to be the same bytes. A sheet that
  // was written from another tree would agree with itself and disagree with the disk.
  const sheetFix = inputs.composition?.materialize_fix;
  const sheetFixFiles = [
    {
      name: "the comparison identity the sheet observed",
      path: "src/host/materialize/comparison-identity.ts",
      pinned_sha256: MATERIALIZE_FIX_CURRENT["src/host/materialize/comparison-identity.ts"],
      observed_sha256: sheetFix?.comparison_identity_sha256 ?? "",
    },
    {
      name: "the materialize service the sheet observed",
      path: "src/host/materialize/materialize-service.ts",
      pinned_sha256: MATERIALIZE_FIX_CURRENT["src/host/materialize/materialize-service.ts"],
      observed_sha256: sheetFix?.materialize_service_sha256 ?? "",
    },
  ];
  const sheetFixVerdict = judgePinnedFiles(sheetFixFiles);
  // The sheet's own claim is classified against the SAME constant — never against itself.
  // A sheet that reports the historical bytes is STALE; one that reports anything else is
  // TAMPERED; one that reports nothing is MISSING.
  const sheetFixStates = sheetFixFiles.map((file) =>
    `${file.name}: ${classifyMaterializeFixDigest(file.path, file.observed_sha256 || null)}`);
  push("the sheet observed the round E bytes", sheetFixVerdict.ok, "execute",
    sheetFixVerdict.ok
      ? "both files are the reviewed current identity"
      : `${sheetFixStates.join("; ")}; ${sheetFixVerdict.reasons.join("; ")}`);

  // The execution manifest: the list of the source the round was built from. Its file
  // has to be the pinned bytes, and it has to carry the round E digests.
  const manifestPath = inputs.source_pin.manifest_path;
  const manifest = parseManifest(manifestPath);
  const manifestFacts: ExecutionManifestFacts = {
    path: manifestPath,
    pinned_sha256: inputs.source_pin.manifest_sha256,
    observed_sha256: existsSync(manifestPath) ? sha256(manifestPath) : null,
    entries: manifest.entries,
    required: MATERIALIZE_FIX_PATHS.map((relative) => ({ path: relative, sha256: MATERIALIZE_FIX_CURRENT[relative] })),
  };
  const manifestVerdict = judgeExecutionManifest(manifestFacts);
  // What the manifest itself carries for those two files: the reviewed identity, the
  // recorded historical one, or something else.
  const manifestStates = MATERIALIZE_FIX_PATHS.map((relative) => {
    const entry = manifest.entries.find((candidate) => candidate.path === relative);
    return describeMaterializeFixState(relative, entry?.sha256 ?? null);
  });
  push("the execution manifest is the pinned one and carries the round E bytes", manifestVerdict.ok, "execute",
    manifestVerdict.ok
      ? `${manifest.entries.length} entries; ${manifestStates.join("; ")}`
      : `${manifestStates.join("; ")}; ${manifestVerdict.reasons.join("; ")}` + (manifest.error === undefined ? "" : ` (${manifest.error})`));

  // The runtime execution closure: the bytes the round really EXECUTES.
  //
  // The manifest above says which SOURCE the round was built from. This says what it
  // RUNS: the copy's own modules, the dependency packages it loads, the links that decide
  // which copy of a package it gets, the runner shim and the fixture the shim executes,
  // and the Node that loads it all.
  //
  // The closure is RECOMPUTED from the disk and compared with the manifest that was
  // pinned at the preparation. So a copy that changed after the preparation is caught:
  // a changed driver, a changed fixture runner and a changed dependency are three
  // different refusals, each with its own reason.
  const closureRoot = inputs.source_pin.closure_root;
  const closureManifestPath = inputs.source_pin.closure_manifest_path;
  const closureManifestExists = existsSync(closureManifestPath);
  const closurePinnedSha = closureManifestExists ? sha256(closureManifestPath) : null;
  const pinnedClosure = parseClosure(closureManifestExists ? readFileSync(closureManifestPath, "utf8") : "");
  const pinnedRuntime = pinnedClosure.entries.find((entry) => entry.kind === "runtime");
  let observedClosure: readonly ClosureEntry[] = [];
  let closureError: string | undefined;
  if (closureRoot.length === 0 || !existsSync(closureRoot)) {
    closureError = `the closure root is not there (${closureRoot})`;
  } else {
    try {
      observedClosure = collectClosure({
        root: closureRoot,
        shim: { path: inputs.composition?.runner_shim.path ?? "" },
      }).entries;
    } catch (error) {
      closureError = error instanceof Error ? error.message : String(error);
    }
  }
  const closureVerdict = closureError !== undefined
    ? { ok: false, reasons: [`the runtime execution closure could not be collected (${closureError})`] }
    : closurePinnedSha !== inputs.source_pin.closure_manifest_sha256
      ? { ok: false, reasons: [`the runtime execution closure manifest is not the pinned one (${closurePinnedSha} != ${inputs.source_pin.closure_manifest_sha256})`] }
      : judgeExecutionClosure(pinnedClosure.entries, observedClosure);
  push("the runtime execution closure is the pinned one", closureVerdict.ok, "static",
    closureVerdict.ok
      ? `${pinnedClosure.entries.length} entries`
      : closureVerdict.reasons.join("; "));

  // The closure also has to be COMPLETE: it has to carry the round's own modules, the
  // scripts the round copies, the fixture the runner shim executes, the lockfile and the
  // packages, and the Node. A closure that is complete but narrow is still a hole.
  const coverageVerdict = judgeClosureCoverage({
    entries: observedClosure,
    required_files: REQUIRED_CLOSURE_FILES,
    required_packages: REQUIRED_STATIC_PACKAGES,
    required_node_version: pinnedRuntime?.value.split("\t")[0] ?? process.version,
  });
  push("the runtime execution closure covers what the round runs", coverageVerdict.ok, "static",
    coverageVerdict.ok
      ? `${REQUIRED_CLOSURE_FILES.length} files, ${REQUIRED_STATIC_PACKAGES.length} package(s)`
      : coverageVerdict.reasons.join("; "));

  // The closure has to STAY INSIDE the copy. A link that leaves the copy is a link that
  // another lane can move between the last check and the load, and a package that is
  // resolved out of the copy is a package the round does not own. Both are refusals.
  const isolationVerdict = judgeClosureIsolation({ entries: observedClosure, root: closureRoot });
  push("the runtime execution closure stays inside the copy", isolationVerdict.ok, "static",
    isolationVerdict.ok
      ? "every link and every resolved package is inside the copy"
      : isolationVerdict.reasons.join("; "));

  // The source the acceptance root was built from. The bytes are still waiting for an
  // independent acceptance, and an unfrozen source may not carry a round that writes.
  const pinVerdict = judgeSourcePin({
    base_root: inputs.source_pin.base_root,
    manifest_sha256: inputs.source_pin.manifest_sha256,
    independently_frozen: inputs.source_pin.independently_frozen === true,
    frozen_by: inputs.source_pin.frozen_by,
  });
  push("the source pin is frozen by an independent acceptance", pinVerdict.ok, "execute",
    pinVerdict.ok
      ? `frozen_by=${String(inputs.source_pin.frozen_by)}`
      : pinVerdict.reasons.join("; "));

  return checks;
}

/** The plan. It is printed by plan mode and is the same text the receipt carries. */
function plan(inputs: AcceptanceInputs | undefined, checks: Check[], shim: { path: string; ok: boolean; detail: string }): string {
  const lines = [
    "NL-011 · the isolated v2 Host driver · PLAN (nothing was started)",
    "",
    `  checkout        : ${REPO_ROOT}`,
    `  prep root       : ${PREP ?? "(unset)"}`,
    `  shared SQLite   : ${inputs?.shared_db ?? "(from the sheet)"}`,
    `  acceptance root : ${inputs?.acceptance_root ?? "(from the sheet)"}`,
    `  source project  : ${inputs?.source_project_id ?? "(from the sheet)"}`,
    `  target project  : ${inputs?.target_project_id ?? "(from the sheet)"}`,
    `  source compare  : ${inputs?.source_comparison_id ?? "(from the sheet)"}`,
    `  vendor root     : ${inputs?.vendor_root ?? "(from the sheet)"}`,
    `  port            : ${PORT}`,
    `  deadline        : ${DEADLINE_MS} ms`,
    `  evidence        : ${EVIDENCE}`,
    `  runner shim     : ${shim.ok ? shim.path : `(REFUSED) ${shim.detail}`}`,
    "",
    "  the composition of the round (a TEST composition, not a product default):",
    `    catalog          : ${(inputs?.composition?.catalog ?? []).map((entry) => `${entry.project_id} → ${entry.descriptor}`).join(", ")}`,
    `    budget           : ${inputs?.composition?.budget?.rows ?? "?"} row(s), capacity ${inputs?.composition?.budget?.capacity ?? "?"} (${inputs?.composition?.budget?.source ?? "?"})`,
    `    local assets     : ${inputs?.composition?.local_assets?.registered ?? "?"} registered`
      + ` (${(inputs?.composition?.local_assets?.diagnostic_media ?? []).map((entry) => entry.display_name).join(", ") || "none named"})`,
    `    ledger           : ${inputs?.composition?.pre_existing_jobs ?? "?"} pre-existing job rows`,
    `    source pin       : ${inputs?.source_pin?.base_root ?? "?"} (frozen: ${String(inputs?.source_pin?.independently_frozen)})`,
    "",
    "  producer 1  project_creation  POST /api/agent/v1/projects            (real v2 entry)",
    "  producer 2  created_task      POST /api/agent/v1/projects/:id/tasks  (real v2 entry)",
    "  producer 3  created_preview   the Host's own preview worker after a SOURCE_ONLY draft",
    "  producer 4  materialize       host.m5Replay.replay(...) → host.materialize.request(...)",
    "",
    "  the beats:",
    "    1  project A is created and settles",
    "    2  project A's draft task is posted and produces its SOURCE_ONLY",
    "    3  project B is created while the slot is busy: its job waits",
    "    4  project B's creation takes the head and parks after its lease: THE HOLDER",
    "    5  the preview and the materialization wait for the slot",
    "    6  the ledger is read while the holder still holds the slot",
    "    7  the holder is released and the waiters converge",
    "    8  the ledger is judged",
    "",
    "  negative controls: the classic replay and materialize writes still answer 403.",
    "  the boundary of that control: it is the PRODUCT's refusal of the classic write",
    "  paths on a v2 Host. It does NOT prove that a v2 user can materialize — there is no",
    "  such route, and this round does not add one.",
    "",
    "  the preflight:",
    ...checks.map((check) => `    ${check.ok ? "ok  " : "FAIL"} [${check.stage}] ${check.name}: ${check.detail}`),
  ];
  return lines.join("\n");
}

/** The intake of the project_creation producer. It names no local asset: the round needs
 *  a created project with a script and a storyboard, not a media import.
 *
 *  The tag is part of the identity of the key: the two legs of the round send the SAME
 *  brief, so a key that did not name the leg would make the second leg a recall of the
 *  first one. */
function creationIntake(stamp: number, tag: string): IntakePut {
  const style = {
    style_id: "nl011-v2-acceptance-style",
    version: 1,
    visual_direction: "the isolated v2 acceptance round",
    voice_direction: "the isolated v2 acceptance round",
    subtitle_direction: "the isolated v2 acceptance round",
    style_digest: "",
  };
  const brief: ShortFilmBrief = {
    topic: "the isolated v2 acceptance sample",
    audience: "the isolated v2 acceptance round",
    duration_seconds: 79,
    tone: "explanatory",
    local_asset_ids: [],
    narration_asset_id: null,
    concept_summary: "the registered 79 second local sample, reused for the v2 acceptance round",
    content_brief: {
      script_ref: null,
      material_strategy: {
        mode: "authorized_local_only",
        asset_ids: [],
        rights_refs: [],
        narration_asset_id: null,
        selection_notes: "the isolated v2 acceptance round",
      },
      style: { ...style, style_digest: styleDigest(style) },
    },
  };
  return {
    meta: {
      idempotency_key: boundedIdempotencyKey("intake", `intake|${stamp}|${tag}`),
      correlation_id: "nl011-v2-host-creation",
    },
    intake_id: null,
    base_version: 0,
    brief,
  };
}

/** Waits for a job to reach a terminal state, over the v2 job read route.
 *
 *  The route reads the receipts of the CREATED producers only: a creation receipt, a
 *  task receipt and a preview receipt. A materialization job has none of those, so that
 *  route answers `CAPABILITY_UNAVAILABLE` for it — a route that only supports created
 *  jobs must not be used to read a materialization. The materialization is therefore
 *  read from its own read port and from the exact job row of the ledger.
 *
 *  The wait is bounded twice over: the whole wait may not outlast the round's deadline,
 *  and every single request is aborted when its own budget runs out. */
async function waitForJob(call: Call, bounded: Bounded, projectId: string, jobId: string,
  label: string, budgetMs: number): Promise<JobReceipt | undefined> {
  const until = Math.min(Date.now() + budgetMs, bounded.deadline);
  let last: JobReceipt | undefined;
  while (Date.now() < until) {
    let response: Response;
    try {
      response = await request(call, `/api/agent/v1/projects/${projectId}/jobs/${jobId}`, undefined,
        Math.min(REQUEST_BUDGET_MS, bounded.remainingMs), `${label}.poll`);
    } catch (error) {
      timeline.mark("job.poll.aborted", {
        label, job_id: jobId, error: error instanceof Error ? error.message : String(error),
      });
      break;
    }
    if (response.ok) {
      last = await response.json() as JobReceipt;
      if (TERMINAL_STATES.includes(last.state as typeof TERMINAL_STATES[number])) return last;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  timeline.mark("job.wait.expired", { label, job_id: jobId, state: last?.state ?? "unknown" });
  return last;
}

/** The state of a job, read from the ledger. This is the read for a job whose own
 *  producer has no receipt route — the materialization — and it is the read the round
 *  falls back on for every producer whose receipt route refused the job. */
function readJobRow(dbPath: string, jobId: string): LedgerJobRow | undefined {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare(`SELECT ${JOB_COLUMNS} FROM job WHERE job_id=?`).get(jobId) as LedgerJobRow | undefined;
    return row === undefined ? undefined : { ...row };
  } catch { return undefined; }
  finally { db.close(); }
}

/** The settlement of a job: the state, the reason it carries and the error it recorded.
 *  The round's own job reads do not need the reason; a control that watches a refusal
 *  does, because the reason IS the observation. */
function readJobSettlement(dbPath: string, jobId: string):
{ state: string; terminal_reason: string | null; error_json: string | null; lease_owner: string | null } | undefined {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare(
      "SELECT state, terminal_reason, error_json, lease_owner FROM job WHERE job_id=?",
    ).get(jobId) as { state?: string; terminal_reason?: string | null; error_json?: string | null; lease_owner?: string | null } | undefined;
    if (row === undefined) return undefined;
    return {
      state: String(row.state ?? "unknown"),
      terminal_reason: row.terminal_reason ?? null,
      error_json: row.error_json ?? null,
      lease_owner: row.lease_owner ?? null,
    };
  } catch { return undefined; }
  finally { db.close(); }
}

/**
 * Waits for a job to HOLD the shared slot, read from the ledger row of that exact job.
 *
 * A job that holds the slot is `running` and carries a lease. The round needs this
 * observation because the order of the round is FORCED by the queue's own rule: the head
 * of the global media queue is the job of the project that never claimed a media job, so
 * a second creation that is enqueued BEFORE the task has claimed the slot would take
 * the slot itself and the task would never run. The task has to hold the slot FIRST,
 * and this is the read that says it does.
 */
async function waitForJobHoldingSlot(dbPath: string, bounded: Bounded, jobId: string,
  label: string, budgetMs: number): Promise<LedgerJobRow | undefined> {
  const until = Math.min(Date.now() + budgetMs, bounded.deadline);
  let last: LedgerJobRow | undefined;
  while (Date.now() < until) {
    const row = readJobRow(dbPath, jobId);
    if (row !== undefined) {
      last = row;
      if (row.state === "running" && row.lease_owner !== null) {
        timeline.mark("job.holding.slot", { label, job_id: jobId, lease_owner: row.lease_owner });
        return row;
      }
      // A job that already settled never held the slot: the round cannot order itself
      // around a task that is already over, and it says so rather than pretending.
      if (TERMINAL_STATES.includes(row.state as typeof TERMINAL_STATES[number])) {
        timeline.mark("job.settled.before.slot", { label, job_id: jobId, state: row.state });
        return row;
      }
    }
    await new Promise((done) => setTimeout(done, 25));
  }
  timeline.mark("job.wait.expired", { label, job_id: jobId, state: last?.state ?? "unknown" });
  return last;
}

/** Waits for a job to reach a terminal state, read from the ledger row of that exact job. */
async function waitForLedgerJob(dbPath: string, bounded: Bounded, jobId: string,
  label: string, budgetMs: number): Promise<LedgerJobRow | undefined> {
  const until = Math.min(Date.now() + budgetMs, bounded.deadline);
  let last: LedgerJobRow | undefined;
  while (Date.now() < until) {
    const row = readJobRow(dbPath, jobId);
    if (row !== undefined) {
      last = row;
      if (TERMINAL_STATES.includes(row.state as typeof TERMINAL_STATES[number])) return row;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  timeline.mark("job.wait.expired", { label, job_id: jobId, state: last?.state ?? "unknown" });
  return last;
}

/**
 * The park.
 *
 * The project-creation producer's own boundary, at the `after_lease` point. The lease is
 * a committed one and the producer's heartbeat renews it while the run is parked, so the
 * ledger shows a running job with a live lease for as long as the round needs it.
 */
class Park {
  #armed = false;
  #opened = false;
  #waiters: Array<() => void> = [];
  #parked: { job_id: string; project_id: string } | null = null;
  #onParked: (value: { job_id: string; project_id: string }) => void = () => undefined;
  readonly parked = new Promise<{ job_id: string; project_id: string }>((done) => {
    this.#onParked = done;
  });

  arm(): void { this.#armed = true; }
  /** The boundary the Host calls. */
  readonly boundary = async (point: string, reservation: { job_id?: string; project_id?: string }): Promise<void> => {
    if (point !== "after_lease" || !this.#armed) return;
    this.#armed = false;
    const parked = { job_id: String(reservation.job_id ?? ""), project_id: String(reservation.project_id ?? "") };
    this.#parked = parked;
    timeline.mark("holder.parked", parked);
    this.#onParked(parked);
    await new Promise<void>((done) => {
      if (this.#opened) done(); else this.#waiters.push(done);
    });
    timeline.mark("holder.released", parked);
  };
  release(): void {
    this.#opened = true;
    for (const done of this.#waiters.splice(0)) done();
  }
  get parkedJob(): { job_id: string; project_id: string } | null { return this.#parked; }
}

/** The occupancy sampler. It reads the ledger; it never writes it.
 *
 *  The sampler owns the connection it opens, and it CLOSES it: a connection that is
 *  left open keeps a file handle on the ledger of the round and outlives the round.
 *  A sample that could not be read is counted, not swallowed: the peak the round claims
 *  is the peak it SAMPLED, and the samples that failed are part of that claim. */
class Sampler {
  readonly samples: OccupancySample[] = [];
  /** How many samples could not be read. */
  failedSamples = 0;
  #timer: ReturnType<typeof setInterval> | undefined;
  #db: DatabaseSync | undefined;
  constructor(readonly dbPath: string, readonly everyMs = 50) {}
  start(): void {
    const db = new DatabaseSync(this.dbPath, { readOnly: true });
    this.#db = db;
    this.#timer = setInterval(() => {
      try {
        const rows = db.prepare(`SELECT ${JOB_COLUMNS} FROM job`).all() as unknown as LedgerJobRow[];
        this.samples.push({
          at: new Date().toISOString(),
          running_media: mediaOccupancy(rows),
          leased_media: leasedMediaJobs(rows).length,
        });
      } catch {
        // A busy ledger is sampled again in 50 ms, and the failure is counted.
        this.failedSamples += 1;
      }
    }, this.everyMs);
    this.#timer.unref();
  }
  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
    if (this.#db !== undefined) {
      try { this.#db.close(); } catch { /* a closed connection cannot be closed twice */ }
      this.#db = undefined;
    }
  }
}

/**
 * The producer attribution.
 *
 * A job belongs to a producer because the producer's own durable input names it — the
 * same bindings the production candidate rule uses (`RevisionStore.#nextMediaCandidate`),
 * read here for the jobs of this round. The production rule also filters on the state a
 * job must have to be CLAIMABLE; that filter is not part of an attribution, because a job
 * that has been claimed and settled is no longer claimable and is still that producer's
 * job.
 */
function attributeProducers(dbPath: string, jobIds: readonly string[]): Map<ProducerName, string[]> {
  const out = new Map<ProducerName, string[]>(PRODUCERS.map((producer) => [producer, []]));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const query = (sql: string, ...args: SQLInputValue[]): Record<string, unknown>[] => {
    try { return db.prepare(sql).all(...args) as Record<string, unknown>[]; }
    catch { return []; }
  };
  try {
    for (const jobId of jobIds) {
      const job = query("SELECT project_id, kind FROM job WHERE job_id=?", jobId)[0];
      if (job === undefined) continue;
      const projectId = String(job.project_id);
      const kind = String(job.kind);

      const task = query("SELECT project_id, job_kind FROM created_task_input WHERE job_id=?", jobId)[0];
      if (task !== undefined && String(task.project_id) === projectId && String(task.job_kind) === kind) {
        out.get("created_task")!.push(jobId);
        continue;
      }

      const preview = query("SELECT prepared_source_id FROM created_preview_input WHERE job_id=?", jobId)[0];
      if (preview !== undefined && kind === "render") {
        const source = query("SELECT project_id FROM created_prepared_source WHERE prepared_source_id=?",
          String(preview.prepared_source_id))[0];
        if (source !== undefined && String(source.project_id) === projectId) {
          out.get("created_preview")!.push(jobId);
          continue;
        }
      }

      const materializations = query("SELECT project_id FROM materialization WHERE job_id=?", jobId);
      if (materializations.length === 1 && String(materializations[0]!.project_id) === projectId) {
        out.get("materialize")!.push(jobId);
        continue;
      }

      if (kind !== "snapshot_publish") continue;
      const commands = query("SELECT command_id, response_json FROM cp_a0_bootstrap_command WHERE reserved_project_id=?", projectId);
      for (const command of commands) {
        let accepted: { job_id?: unknown } | undefined;
        try { accepted = (JSON.parse(String(command.response_json)) as { accepted?: { job_id?: unknown } }).accepted; }
        catch { continue; }
        if (accepted?.job_id !== jobId) continue;
        const transactions = query(
          "SELECT state, request_json FROM project_transaction WHERE project_id=? AND kind='snapshot_publish'", projectId);
        const matching = transactions.filter((row) => {
          try {
            const envelope = JSON.parse(String(row.request_json)) as { job_id?: unknown; command_id?: unknown };
            return envelope.job_id === jobId && envelope.command_id === String(command.command_id);
          } catch { return false; }
        });
        if (matching.length !== 1) continue;
        out.get("project_creation")!.push(jobId);
        break;
      }
    }
  } finally { db.close(); }
  return out;
}

/**
 * The observer's own record of one invocation, in the shape the verdict reads.
 *
 * Nothing is added and nothing is dropped here: the observer's trace is the evidence,
 * and the verdict decides over it. The holder's lease is carried as it was read —
 * independently, before and after the real call.
 */
function toClaimObservation(entry: ObservedClaim): ClaimObservation {
  const holder = (state: ObservedHolderLease | null): HolderLeaseObservation | null =>
    state === null ? null : {
      job_id: state.job_id, state: state.state, lease_owner: state.lease_owner,
      lease_expires_at: state.lease_expires_at, attempt: state.attempt, at_ms: state.at_ms,
      read_ok: state.read_ok, lease_live: state.lease_live, read_seq: state.read_seq,
    };
  return {
    producer: entry.producer, owner: entry.owner,
    request_job_id: entry.request_job_id, request_identity: entry.request_identity,
    attributed: entry.attributed, call_site: entry.call_site,
    call_site_path: entry.call_site_path,
    claimed: entry.claimed, reason: entry.reason,
    occupied: entry.occupied, capacity: entry.capacity, at_ms: entry.at_ms,
    holder_before: holder(entry.holder_before), holder_after: holder(entry.holder_after),
  };
}

/** The `running` events of the jobs of the round.
 *
 *  A read that failed is reported as a failure. It used to answer an empty list, and an
 *  empty list reads as "no job was ever taken" — which is the opposite of what a failed
 *  read means. */
function readRunningEvents(dbPath: string, jobIds: readonly string[]):
  { rows: { job_id: string; type: string; created_at: string }[]; error?: string } {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db.prepare("SELECT job_id, type, created_at FROM job_event ORDER BY event_id")
      .all() as unknown as { job_id: string; type: string; created_at: string }[];
    const wanted = new Set(jobIds);
    return { rows: rows.filter((row) => wanted.has(row.job_id)) };
  } catch (error) {
    return { rows: [], error: error instanceof Error ? error.message : String(error) };
  } finally { db.close(); }
}

/** One read of the ledger that FAILED. A failed read is never an empty answer. */
interface OutputReadFailure {
  readonly producer: ProducerName;
  readonly what: string;
  readonly error: string;
}

/** The durable output of each producer, read from the ledger.
 *
 *  EVERY READ HERE IS FAIL-CLOSED. The helper used to answer a SQL error with an empty
 *  list, so a query about a column that does not exist read as "the producer produced
 *  nothing" — and the round reported a false negative about a receipt that was really
 *  there (round 10: `created_preview_receipt` has no `job_id`). A query that fails is
 *  now a failure of that producer, it is recorded, and the producer's output is not
 *  there. The preview's receipt is not counted either: it is read through the schema's
 *  own join and VERIFIED by the receipt module. */
function readOutputs(dbPath: string, attributed: Map<ProducerName, string[]>,
  projectId: string | undefined):
{ observations: OutputObservation[]; failures: OutputReadFailure[]; previewChecks: PreviewReceiptCheck[] } {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const failures: OutputReadFailure[] = [];
  const observations: OutputObservation[] = [];
  let previewChecks: PreviewReceiptCheck[] = [];
  try {
    for (const producer of PRODUCERS) {
      const jobs = attributed.get(producer) ?? [];
      try {
        if (producer === "created_preview") {
          // The receipt is read through the schema's own join and verified, not counted.
          const read = readPreviewReceipts(db, jobs, projectId);
          previewChecks = [...read.checks];
          for (const check of read.checks) {
            if (check.read_error !== undefined) {
              failures.push({
                producer,
                what: "the preview receipt could not be read",
                error: check.read_error,
              });
            }
          }
          const verified = read.checks.filter((check) => check.verdict.ok).length;
          const readable = read.checks.length === jobs.length;
          observations.push({
            producer,
            output_present: verified === jobs.length && jobs.length > 0,
            detail: readable
              ? `${verified}/${jobs.length} preview(s) produced a verified receipt`
              : `${read.checks.length}/${jobs.length} preview(s) could be read at all`,
          });
          continue;
        }
        observations.push(readProducerOutput(db, producer, jobs));
      } catch (error) {
        // A read that failed is a failed check, not a green one.
        const failure = error instanceof Error ? error.message : String(error);
        failures.push({ producer, what: "the producer's output could not be read", error: failure });
        observations.push({
          producer,
          output_present: false,
          detail: `the output could not be read (${failure})`,
        });
      }
    }
  } finally { db.close(); }
  return { observations, failures, previewChecks };
}

/** A JSON object, or null when the value is not one. */
function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch { return null; }
}

/** The digest of the preview part of a prepared preview's receipt. */
function previewPartDigest(receipt: Record<string, unknown> | null): string | null {
  const parts = receipt?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (part === null || typeof part !== "object") continue;
    const entry = part as Record<string, unknown>;
    if (entry.slot !== "preview") continue;
    return typeof entry.sha256 === "string" ? entry.sha256 : null;
  }
  return null;
}

/**
 * The renderer identity a prepared preview's receipt carries.
 *
 * The field does not exist today. The receipt of a prepared preview records the artifact
 * it produced and NOTHING about the renderer that produced it — not the Chromium, not
 * the ffmpeg, not their bytes. The shape read here is the CONTRACT the producing side
 * has to implement, and this reader is what will read it once that contract exists.
 *
 * Until then it reads nothing and the native leg stays OPEN: a missing source, named as
 * such, rather than a defect that was observed. Nothing is borrowed from the proxy's
 * record, from a version banner, from the render cache, or from a plan file — the two
 * renderers produced two different artifacts and their identities do not cross.
 */
function readRecordedNativeIdentity(receipt: Record<string, unknown> | null): {
  artifact_sha256: string | null;
  tools: { tool: string; binary_path: string | null; binary_sha256: string | null }[];
} {
  const identity = receipt?.renderer_identity;
  if (identity === null || typeof identity !== "object" || Array.isArray(identity)) {
    return { artifact_sha256: null, tools: [] };
  }
  const record = identity as Record<string, unknown>;
  const tools: { tool: string; binary_path: string | null; binary_sha256: string | null }[] = [];
  const raw = record.tools;
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (entry === null || typeof entry !== "object") continue;
      const tool = entry as Record<string, unknown>;
      tools.push({
        tool: typeof tool.tool === "string" ? tool.tool : "",
        binary_path: typeof tool.binary_path === "string" ? tool.binary_path : null,
        binary_sha256: typeof tool.binary_sha256 === "string" ? tool.binary_sha256 : null,
      });
    }
  }
  return {
    artifact_sha256: typeof record.artifact_sha256 === "string" ? record.artifact_sha256 : null,
    tools,
  };
}

/**
 * A facts object that the reader may fill in field by field.
 *
 * The verdict module's facts are readonly on purpose — they are what a reader hands over,
 * and nothing may rewrite them after the fact. The READER, though, fills them in as it
 * reads, so it builds a mutable copy and hands that over.
 */
type MutableFacts<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The renderer identity of the round, read from the two durable records that can carry it.
 *
 * The PROXY's identity is read from the materialization row: that row holds the proxy and
 * the identity that was persisted with it, atomically, in the same UPDATE — the R4 repair
 * that was independently reviewed. The row is read directly because the Host's public
 * materialization read does not expose the identity: the DTO carries no such field, and
 * this ticket does not change a protected DTO. The digest the round saw through the
 * Host's own read is carried alongside, so the criteria can check that the identity's row
 * and the round's own observation are the same proxy.
 *
 * The NATIVE preview's identity is read from the preview's own receipt, and the receipt
 * has no such field yet, so the leg is OPEN.
 *
 * Nothing is invented here: a value that is not in a record stays null, and the criteria
 * decide what a null means.
 */
function readRendererIdentityFacts(dbPath: string, materializationId: string | undefined,
  previewJobId: string | undefined, roundProxySha256: string | null,
  taskJobId: string | undefined, roundProjectId: string | null): {
    proxy: ProxyRendererIdentityFacts;
    native: NativeRendererIdentityFacts;
  } {
  const proxy: MutableFacts<ProxyRendererIdentityFacts> = {
    materialization_id: materializationId ?? null,
    identity_source: null,
    recorded_profile_id: null,
    recorded_version: null,
    recorded_binary_path: null,
    recorded_binary_sha256: null,
    recorded_artifact_sha256: null,
    round_artifact_sha256: roundProxySha256,
    read_error: null,
  };
  const native: MutableFacts<NativeRendererIdentityFacts> = {
    preview_job_id: previewJobId ?? null,
    task_job_id: taskJobId ?? null,
    round_source_id: null,
    round_source_row_count: 0,
    preview_input_source_id: null,
    round_run_id: null,
    round_project_id: roundProjectId,
    identity_source: null,
    recorded_tools: [],
    recorded_artifact_sha256: null,
    round_artifact_sha256: null,
    receipt_job_id: null,
    receipt_source_id: null,
    receipt_run_id: null,
    receipt_project_id: null,
    read_error: null,
  };
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    // ---- the proxy: the row that carries the proxy AND the identity together ----
    if (materializationId === undefined) {
      proxy.read_error = "the round asked for no materialization";
    } else {
      try {
        const row = db.prepare(
          "SELECT materialization_id, tool_json, proxy_json FROM materialization WHERE materialization_id=?",
        ).get(materializationId) as Record<string, unknown> | undefined;
        if (row === undefined) {
          proxy.read_error = "the round's materialization row was not in the ledger";
        } else {
          proxy.identity_source = RENDERER_IDENTITY_SOURCE.proxy;
          const tool = parseJsonObject(row.tool_json);
          proxy.recorded_profile_id = typeof tool?.profile_id === "string" ? tool.profile_id : null;
          proxy.recorded_version = typeof tool?.version === "string" ? tool.version : null;
          // The exact binary. The record carries a banner today and nothing else; the
          // path and the digest of the binary that really ran are what the record has
          // to carry, and until it does, the leg stays OPEN rather than green.
          proxy.recorded_binary_path = typeof tool?.binary_path === "string" ? tool.binary_path : null;
          proxy.recorded_binary_sha256 = typeof tool?.binary_sha256 === "string" ? tool.binary_sha256 : null;
          const persisted = parseJsonObject(row.proxy_json);
          proxy.recorded_artifact_sha256 = typeof persisted?.sha256 === "string" ? persisted.sha256 : null;
        }
      } catch (error) {
        proxy.read_error = error instanceof Error ? error.message : String(error);
      }
    }
    // ---- the round's own anchor: the source the round's TASK prepared ----
    //
    // The round's source is the source the round's OWN task prepared. It is read from
    // the round's task job and from nothing else — never from the receipt that is
    // being judged, and never from the preview that is being judged. Zero such rows
    // and more than one such row are both refused: the source of a round has to be one
    // thing, and a round that cannot name its own source cannot be judged against it.
    if (taskJobId !== undefined) {
      try {
        const rows = db.prepare("SELECT prepared_source_id FROM created_prepared_source WHERE job_id=?")
          .all(taskJobId) as Record<string, unknown>[];
        const sources = rows
          .map((row) => row.prepared_source_id)
          .filter((value): value is string => typeof value === "string" && value !== "");
        native.round_source_row_count = sources.length;
        native.round_source_id = sources.length === 1 ? sources[0] ?? null : null;
        const task = db.prepare("SELECT run_id FROM created_task_input WHERE job_id=?")
          .get(taskJobId) as Record<string, unknown> | undefined;
        native.round_run_id = task === undefined ? null : String(task.run_id);
      } catch (error) {
        native.read_error = error instanceof Error ? error.message : String(error);
      }
    }
    // ---- the native: the preview's own receipt ----
    if (previewJobId === undefined) {
      native.read_error = native.read_error ?? "the round enqueued no preview job";
    } else {
      try {
        const input = db.prepare("SELECT prepared_source_id FROM created_preview_input WHERE job_id=?")
          .get(previewJobId) as Record<string, unknown> | undefined;
        if (input === undefined) {
          native.read_error = native.read_error ?? "the round's preview input row was not in the ledger";
        } else {
          native.preview_input_source_id = typeof input.prepared_source_id === "string"
            ? input.prepared_source_id
            : null;
          const receipt = db.prepare("SELECT receipt_json FROM created_preview_receipt WHERE prepared_source_id=?")
            .get(String(input.prepared_source_id)) as Record<string, unknown> | undefined;
          if (receipt === undefined) {
            native.read_error = native.read_error ?? "the round's preview receipt row was not in the ledger";
          } else {
            native.identity_source = RENDERER_IDENTITY_SOURCE.native;
            const parsed = parseJsonObject(receipt.receipt_json);
            native.round_artifact_sha256 = previewPartDigest(parsed);
            // The receipt's OWN claims. A join that found this row is not evidence that
            // the row is this round's receipt; the receipt says which job, source, run
            // and project it is about, and those are what is compared. The job it names
            // is the job that PREPARED THE SOURCE — the round's task job — not the
            // preview job, which is a job of its own and is not in the receipt.
            native.receipt_job_id = typeof parsed?.prepared_job_id === "string" ? parsed.prepared_job_id : null;
            native.receipt_source_id = typeof parsed?.prepared_source_id === "string" ? parsed.prepared_source_id : null;
            native.receipt_run_id = typeof parsed?.run_id === "string" ? parsed.run_id : null;
            native.receipt_project_id = typeof parsed?.project_id === "string" ? parsed.project_id : null;
            const recorded = readRecordedNativeIdentity(parsed);
            native.recorded_artifact_sha256 = recorded.artifact_sha256;
            native.recorded_tools = recorded.tools;
          }
        }
      } catch (error) {
        native.read_error = native.read_error ?? (error instanceof Error ? error.message : String(error));
      }
    }
  } finally {
    db.close();
  }
  return { proxy, native };
}

/** The durable output of one producer, read from the ledger. */
function readProducerOutput(db: DatabaseSync, producer: ProducerName,
  jobs: readonly string[]): OutputObservation {
  const query = (sql: string, ...args: SQLInputValue[]): Record<string, unknown>[] =>
    db.prepare(sql).all(...args) as Record<string, unknown>[];
  if (producer === "project_creation") {
    const origins = query("SELECT project_id FROM cp_a0_project_origin WHERE project_id IN ("
      + jobs.map(() => "?").join(",") + ")", ...jobs.map((job) => String(
        query("SELECT project_id FROM job WHERE job_id=?", job)[0]?.project_id ?? "")));
    return {
      producer,
      output_present: origins.length === jobs.length && jobs.length > 0,
      detail: `${origins.length}/${jobs.length} created project(s) carry an origin record`,
    };
  }
  if (producer === "created_task") {
    const sources = query("SELECT job_id FROM created_prepared_source WHERE job_id IN ("
      + jobs.map(() => "?").join(",") + ")", ...jobs);
    return {
      producer,
      output_present: sources.length === jobs.length && jobs.length > 0,
      detail: `${sources.length}/${jobs.length} task(s) produced a prepared source`,
    };
  }
  const materializations = query("SELECT job_id, state FROM materialization WHERE job_id IN ("
    + jobs.map(() => "?").join(",") + ")", ...jobs);
  const usable = materializations.filter((row) => String(row.state) !== "stale");
  return {
    producer,
    output_present: usable.length === jobs.length && jobs.length > 0,
    detail: `${usable.length}/${jobs.length} materialization(s) are not stale (${materializations.map((row) => String(row.state)).join(", ")})`,
  };
}

/**
 * The composition of the round, read from the ledger.
 *
 * Every fact here is a durable fact of the Host's own tables — the registered local
 * material, the task's own input request, the run's own approved inputs, the prepared
 * source the task produced, the preview job that was spawned from it and the receipt the
 * preview wrote. Nothing is asserted by the driver: the driver only reads.
 *
 * The read is FAIL-CLOSED, like the read of the outputs: a query that fails is handed
 * back as a failure with the reason, and the composition of the round is then a
 * composition that could not be established — which fails the round. A query that
 * failed used to answer an empty list, and an empty list reads as "the round registered
 * nothing", which is the opposite of what a failed read means.
 */
function readCompositionFacts(dbPath: string, projectId: string | undefined,
  taskJobId: string | undefined, previewJobId: string | undefined):
{ facts: CompositionFacts; error?: string } {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const query = (sql: string, ...args: SQLInputValue[]): Record<string, unknown>[] =>
    db.prepare(sql).all(...args) as Record<string, unknown>[];
  const one = (sql: string, ...args: SQLInputValue[]): Record<string, unknown> | undefined =>
    db.prepare(sql).get(...args) as Record<string, unknown> | undefined;
  /** The input refs of a stored task request. */
  const readRefs = (json: unknown): { id: string; version: number; sha256: string }[] => {
    if (typeof json !== "string") return [];
    try {
      const parsed = JSON.parse(json) as { input_refs?: { id: string; version: number; sha256: string }[] };
      return Array.isArray(parsed.input_refs) ? parsed.input_refs : [];
    } catch { return []; }
  };

  /** The input refs of the run's own prepared event. */
  const readRunRefs = (json: unknown): { id: string; version: number; sha256: string }[] => {
    if (typeof json !== "string") return [];
    try {
      const parsed = JSON.parse(json) as { payload?: { input_refs?: { id: string; version: number; sha256: string }[] } };
      const refs = parsed.payload?.input_refs;
      return Array.isArray(refs) ? refs : [];
    } catch { return []; }
  };

  /** The kinds of the artifacts the refs name, read from the artifact versions. */
  const kindsOfRefs = (project: string | undefined,
    refs: readonly { id: string; version: number }[]): string[] => {
    if (project === undefined) return [];
    return refs.map((ref) => {
      const row = one(
        "SELECT kind FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=?",
        project, ref.id, ref.version,
      );
      return String(row?.kind ?? "unknown");
    });
  };

  /** The slots of the preview's own receipt. */
  const readReceiptParts = (json: unknown): string[] => {
    if (typeof json !== "string") return [];
    try {
      const parsed = JSON.parse(json) as { parts?: { slot?: string }[] };
      return Array.isArray(parsed.parts) ? parsed.parts.map((part) => String(part.slot)) : [];
    } catch { return []; }
  };

  try {
    // ---- the local material the round registered ----

    const registered = projectId === undefined ? [] : query(
      "SELECT json_extract(fact_json,'$.media.kind') AS kind FROM created_local_asset WHERE project_id=?",
      projectId,
    ).map((row) => String(row.kind));

    // ---- the task's own input request ----
    const taskInput = taskJobId === undefined ? undefined : one(
      "SELECT request_json FROM created_task_input WHERE job_id=?", taskJobId,
    );
    const taskRefs = readRefs(taskInput?.request_json);
    const taskKinds = kindsOfRefs(projectId, taskRefs);

    // ---- the run's own approved inputs ----
    const runEvent = projectId === undefined ? undefined : one(
      "SELECT o.payload_json FROM outbox o JOIN cp_a0_event e ON e.event_id=o.event_id"
      + " WHERE e.project_id=? AND o.topic='workflow.run.prepared' ORDER BY e.event_id DESC LIMIT 1",
      projectId,
    );
    const runRefs = readRunRefs(runEvent?.payload_json);
    const runKinds = kindsOfRefs(projectId, runRefs);

    // ---- the task's own job and its prepared source ----
    const taskJob = taskJobId === undefined ? undefined : one(
      "SELECT state, terminal_reason FROM job WHERE job_id=?", taskJobId,
    );
    const prepared = taskJobId === undefined ? undefined : one(
      "SELECT prepared_source_id, frame_count FROM created_prepared_source WHERE job_id=?", taskJobId,
    );

    // ---- the preview job and its receipt ----
    const previewInput = previewJobId === undefined ? undefined : one(
      "SELECT prepared_source_id FROM created_preview_input WHERE job_id=?", previewJobId,
    );
    const bound = previewInput !== undefined && prepared !== undefined
      && String(previewInput.prepared_source_id) === String(prepared.prepared_source_id);
    const receipt = previewInput === undefined ? undefined : one(
      "SELECT receipt_json FROM created_preview_receipt WHERE prepared_source_id=?",
      String(previewInput.prepared_source_id),
    );
    const parts = readReceiptParts(receipt?.receipt_json);

    return {
      facts: {
        registered_asset_kinds: registered,
        task_input_kinds: taskKinds,
        task_input_count: taskRefs.length,
        run_input_kinds: runKinds,
        task_state: taskJob === undefined ? null : String(taskJob.state),
        task_terminal_reason: taskJob === undefined ? null
          : (taskJob.terminal_reason === null || taskJob.terminal_reason === undefined
            ? null : String(taskJob.terminal_reason)),
        prepared_source_present: prepared !== undefined,
        prepared_source_frame_count: prepared === undefined ? null : Number(prepared.frame_count),
        preview_bound_to_task: bound,
        preview_parent_terminal_reason: taskJob === undefined ? null
          : (taskJob.terminal_reason === null || taskJob.terminal_reason === undefined
            ? null : String(taskJob.terminal_reason)),
        preview_receipt_present: receipt !== undefined,
        preview_receipt_part_kinds: parts,
      },
    };
  } catch (error) {
    // A read that failed is a composition that could not be established, and a
    // composition that could not be established is a failed round.
    const failure = error instanceof Error ? error.message : String(error);
    return {
      facts: {
        registered_asset_kinds: [],
        task_input_kinds: [],
        task_input_count: 0,
        run_input_kinds: [],
        task_state: null,
        task_terminal_reason: null,
        prepared_source_present: false,
        prepared_source_frame_count: null,
        preview_bound_to_task: false,
        preview_parent_terminal_reason: null,
        preview_receipt_present: false,
        preview_receipt_part_kinds: [],
      },
      error: failure,
    };
  } finally { db.close(); }
}

/** Whether the trusted session and the operator secret reached a file of the evidence. */
function scanForSecret(root: string, secrets: readonly string[]): { ok: boolean; hits: string[] } {
  const hits: string[] = [];
  const walk = (path: string): void => {
    let stat;
    try { stat = statSync(path); } catch { return; }
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path)) walk(join(path, entry));
      return;
    }
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024) return;
    let content: string;
    try { content = readFileSync(path, "utf8"); } catch { return; }
    for (const secret of secrets) {
      if (secret.length === 0) continue;
      if (content.includes(secret)) hits.push(path);
    }
  };
  walk(root);
  return { ok: hits.length === 0, hits: [...new Set(hits)] };
}

async function main(): Promise<number> {
  // The lane helper reads the frozen contract vectors from a path relative to the working
  // directory, so the round runs inside the copied checkout.
  process.chdir(REPO_ROOT);
  const { inputs, errors } = readInputs();
  if (inputs === undefined) {
    console.error("The acceptance input sheet is not usable:");
    for (const error of errors) console.error(`  ${error}`);
    console.error(plan(undefined, [], { path: "", ok: false, detail: "no sheet" }));
    return 2;
  }

  // The runner shim comes first: without the pinned local runner the round does not
  // start, and it never falls back to a provider on the PATH.
  const shim = resolveRunnerShim(inputs);
  const checks = await preflight(inputs, shim);
  const staticFailures = checks.filter((check) => check.stage === "static" && !check.ok);
  const executeFailures = checks.filter((check) => check.stage === "execute" && !check.ok);
  const preflightVerdict = judgePreflight(checks, EXECUTE);

  if (!EXECUTE) {
    console.log(plan(inputs, checks, shim));
    console.log("");
    if (staticFailures.length > 0) {
      console.error(`the static preflight has ${staticFailures.length} failure(s): the plan is not sound.`);
      return 2;
    }
    if (executeFailures.length > 0) {
      console.error(`the round would be refused by ${executeFailures.length} execute check(s); they are listed above.`);
    }
    console.log("NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.");
    return 0;
  }

  if (!preflightVerdict.ok) {
    for (const reason of preflightVerdict.reasons) console.error(`REFUSED: ${reason}`);
    return 2;
  }

  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, "inputs.json"), JSON.stringify(inputs, null, 1));
  // The roots the round owns are PRIVATE roots.
  //
  // Production's `runtimeRoot()` refuses a directory that anybody but this user can
  // reach, and it refuses it at the Host's first constructor: the local asset registry
  // asks for its storage root, and the root this driver had created with a plain
  // `mkdirSync` was 0755, so the round was refused with RUNTIME_OWNERSHIP_UNVERIFIED
  // before any producer started. The roots are created through the one helper that
  // makes them private and says what it made.
  createRoundRoots(inputs.acceptance_root);

  const bounded = new Bounded(DEADLINE_MS);
  const driverRoot = runtimeRoot(join(inputs.acceptance_root, "driver"));
  const generation = 1;
  const instanceId = initialInstanceId(driverRoot);
  const operatorSecret = randomBytes(32).toString("base64url");
  const registry = new ServiceHealthRegistry();
  const park = new Park();
  const sampler = new Sampler(inputs.shared_db);
  let listening = false;
  let app: CreationApplication | undefined;
  /** Whether the Host really closed, and what happened when it did. */
  let hostClosed = false;
  let closeDetail = "the Host was never closed";
  /** The agent channel: the credential the v2 runtime issues to its own agent. The
   *  content decision is relayed there, because the trusted UI is refused by design. */
  let agentToken = "";

  // ---- the ephemeral claim observer -------------------------------------------------------
  //
  // The queue snapshot says that work has not started. It does NOT say that anybody ASKED,
  // who asked, or what the answer was — and the Round 9 review matrix is explicit that
  // "a queue snapshot without a claim invocation/result ... fails".
  //
  // So the round observes the real `PersistentJobStore.claimMedia` calls. The observer is
  // installed on the PROTOTYPE, so the producers that are observed are the Host's OWN
  // workers — the ones the Host builds for itself, inside its own composition. It
  // delegates to the real method exactly once per invocation, it reads the holder's lease
  // independently and read-only before and after every call, and it writes NOTHING to the
  // ledger.
  //
  // NOTHING HERE IS A PRODUCTION HOOK: the prototype is put back in the `finally` below
  // and no file under `src/` is touched. A Host that runs in ANOTHER process would need a
  // production change to be observable this way, and that change is deliberately NOT made
  // here — it would have to be designed and reviewed on its own.
  const claimObserver = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(inputs.shared_db),
    // The identity of a request that named no job is resolved from the producer's OWN
    // durable input: the preview worker asks for the slot without naming one, and its
    // identity is the queued `created_preview_input` row.
    resolveIdentity: (request) => request.expectJobId
      ?? (request.producer === "created_preview" ? readQueuedPreviewIdentity(inputs.shared_db) : null),
    // The call has to bind to ONE durable input of the producer it claims, and the round
    // reads that binding from the producers' own durable inputs — the same tables the
    // production candidate rule reads. A request that names a job which is not its own
    // is not that producer's call, and a call that cannot be bound is not attributed.
    bindsToOwnInput: (request, identity) => {
      if (identity === null || identity === "") return false;
      if (request.expectJobId !== undefined && request.expectJobId !== identity) return false;
      try {
        const owners = attributeProducers(inputs.shared_db, [identity]);
        return (owners.get(request.producer) ?? []).includes(identity);
      } catch {
        return false;
      }
    },
    // The allow-list, resolved against THIS checkout: the observer compares the direct
    // caller's canonical path with these, for equality.
    call_sites: resolveProductionClaimCallSites(REPO_ROOT),
    max_entries: 4096,
  });

  /** The job ids the round asked for, and the producer each belongs to. */
  const legJobs: { producer: ProducerName; job_id: string; leg: string }[] = [];
  /** The jobs that were seen waiting for the slot. */
  const waiting: { producer: ProducerName; job_id: string; state: string; attempt: number; lease_owner: string | null; running_events: number }[] = [];
  /** The holder, as the ledger showed it WHILE it held the slot. */
  let holderObservation: {
    job_id: string; producer: ProducerName; state: string; lease_owner: string | null;
    lease_expires_at: number | null; attempt: number; at: string;
  } | null = null;
  /** The materialization the round asked for, and the exact job that carries it. */
  let materializeLeg:
  { job_id: string; materialization_id: string; comparison_id: string; proposal_id: string } | undefined;
  /** The preview job the Host's own worker enqueued from the SOURCE_ONLY. */
  let previewJobId: string | undefined;
  /** The Host, once it is built. */
  let host!: NarralensHost;
  /** Whether the Host was really built. A Host that was never built is never closed. */
  let hostBuilt = false;
  /** The ledger as it was BEFORE the round started. */
  let before!: LedgerView;
  /** The job ids that were already there before the round. */
  const beforeIds = new Set<string>();
  /** When the holder took the one slot, and when the round gave it back. */
  let holderParkedAtMs: number | null = null;
  let holderReleasedAtMs: number | null = null;

  // The observer is EPHEMERAL, and the prototype is patched INSIDE the round's restoring
  // scope: the install, the Host's own construction, the first ledger read and the first
  // evidence writes are all inside this `try`, and the `finally` puts the production
  // prototype back exactly as it was. A fault in any of them — or the normal return —
  // has to restore it; an exception that skipped the restore would leave the production
  // class patched for the rest of the process.
  let restoreClaimObserver: (() => void) | null = null;
  try {
  // The install and the round's FIRST step go through the helper, which puts the
  // prototype back itself if that first step throws. The helper's restore and the
  // `finally` below are the same restore seen twice, and it is idempotent.
  const claimObserverInstall = installClaimObserver(
    PersistentJobStore.prototype,
    claimObserver,
    () => { timeline.mark("claim.observer.installed", { bound: claimObserver.bound }); },
  );
  restoreClaimObserver = claimObserverInstall.restore;
  host = new NarralensHost({
    // The catalog is the default one, so the source project of the migration resolves the
    // way the classic Host resolved it. The v2 runtime hands its Host an EMPTY catalog;
    // the replay's mapping proof needs the source project's shots, so the empty catalog
    // is a breakpoint of this acceptance and not a fact about the round. See the receipt.
    catalog: new ProjectCatalog(),
    dbPath: inputs.shared_db,
    snapshotsRoot: join(inputs.acceptance_root, "snapshots"),
    adoptionStagingRoot: join(inputs.acceptance_root, "adoption-stage"),
    migrationsRoot: join(REPO_ROOT, "var", "migrations"),
    derivedRoot: join(inputs.acceptance_root, "derived"),
    openFilmVendorRoot: inputs.vendor_root,
    isolatedStudioRuntimeRoot: join(inputs.acceptance_root, "studio-runtime", `generation-${generation}`),
    agentApplication: (instance) => {
      app = new CreationApplication(instance, {
        enableResearchProfile: process.env.NARRALENS_ENABLE_RESEARCH_PROFILE === "1",
        createdRoot: join(inputs.acceptance_root, "projects"),
        vendorRoot: inputs.vendor_root,
        nativeWorkspaceRoot: join(inputs.acceptance_root, "native-workspaces"),
        nativeStage: { width: 320, height: 180 },
        workbench: { principalId: "local-owner", operatorSecret },
        instanceGeneration: () => generation,
        // The local asset registry is ASSEMBLED (the created-task and preview chains are
        // only assembled when it exists), and the round DOES register the diagnostic
        // material it names: the created-task and the created-preview chains are real
        // chains of real assets, and a chain that names nothing is a chain that cannot
        // run.
        localAssets: {
          sourceRoot: join(inputs.acceptance_root, "local-assets", "source"),
          storageRoot: join(inputs.acceptance_root, "local-assets", "storage"),
        },
        // The park: the project-creation producer's own boundary.
        worker: { pollMs: 250, boundary: park.boundary },
        // The delivery root is the one the SHEET names. A leftover configuration of an
        // earlier round — an environment variable that points at the formal delivery
        // root — is refused by the preflight and never reaches the Host.
        deliveryRoot: inputs.composition.delivery_root,
        instance: () => validateAgentDefinition<Instance>("Instance", {
          instance_id: instanceId, generation, api_version: "agent.v1",
          contract_version: app?.productionCapabilities().length ? "cp-a0-r4+personal-v1" : "cp-a0-r4",
          capabilities: app?.productionCapabilities() ?? [],
          health: listening ? (app?.productionReadiness().available ? "ready" : "degraded") : "starting",
        }),
        health: () => registry.read(instanceId),
      });
      return app;
    },
  });
  hostBuilt = true;

  before = readLedger(inputs.shared_db);
  writeFileSync(join(EVIDENCE, "jobs-before.json"), JSON.stringify(before, null, 1));
  for (const job of before.jobs) beforeIds.add(job.job_id);

    await bounded.run("host.listen", host.listen(PORT));
    listening = true;
    await writePrivateJson(driverRoot, "workbench-operator.json", {
      format: "narralens.workbench-operator@1",
      instance_id: instanceId, generation, origin: host.origin, token: operatorSecret,
    });
    timeline.mark("host.listening", { origin: host.origin, instance_id: instanceId, generation });

    const sessionLeg = legSignal(bounded);
    let session;
    try {
      session = await bounded.run("session.open", openSession(driverRoot, sessionLeg.signal));
    } finally { sessionLeg.release(); }
    const call = caller(session);
    timeline.mark("session.opened", { origin: session.origin, instance_id: session.operator.instance_id });

    // The agent channel, the same credential the v2 runtime issues to its own agent.
    const credential = app?.auth.issue({
      principal_id: "local-owner", channel: "authenticated", expires_at: Date.now() + 3_600_000,
    });
    if (credential === undefined) {
      missing("channel", "the Host did not assemble its agent channel");
      return prerequisites.length === 0 ? 0 : 1;
    }
    agentToken = credential.token;
    const agentCall = agentCaller(host.origin, agentToken);
    timeline.mark("channel.agent.issued", {
      principal_id: credential.principal.principal_id, channel: credential.principal.channel,
    });

    sampler.start();

    // ---- beat 1: project A ------------------------------------------------------------
    //
    // Project A is created over the real v2 entry. Its own creation job is a
    // `snapshot_publish`, so it takes the shared slot, publishes the empty native draft
    // and settles. Project A has now claimed a media job, which is what puts its later
    // preview BEHIND project B in the queue order.
    const stamp = Date.now();
    const projectA = await createProject(call, bounded, stamp, "a");
    if (projectA === undefined) {
      missing("creation", "project A could not be created");
    } else {
      legJobs.push({ producer: "project_creation", job_id: projectA.job_id, leg: "creation-a" });
      const settledA = await waitForJob(call, bounded, projectA.project_id, projectA.job_id, "creation-a", 300_000);
      timeline.mark("creation.a.settled", { job_id: projectA.job_id, state: settledA?.state ?? "unknown" });
      if (settledA === undefined || settledA.state !== "succeeded") {
        missing("creation", "the creation job of project A did not succeed", { state: settledA?.state ?? "unknown" });
      }
    }

    // ---- beat 2: the composition of project A, and its draft task --------------------------
    //
    // A project that only holds its `brief` carrier cannot carry a draft task: the real
    // created-task route needs a Script and a Storyboard, and the round's own preview leg
    // needs a SOURCE_ONLY to turn into a preview job. So project A is COMPOSED first, over
    // the Host's own routes: the diagnostic material is registered, the intake is updated to
    // name it, the content decision is relayed, and the Script and the Storyboard are
    // published. Then the task is posted over the real v2 entry.
    let taskJobId: string | undefined;
    if (projectA !== undefined) {
      const facts = await composeProjectA(call, bounded, inputs, projectA.project_id, projectA.intakeId, agentCall);
      if (facts === undefined) {
        missing("task", "project A does not hold the facts a real draft task needs");
      } else {
        const first = await postDraftTask(call, bounded, inputs, projectA.project_id, facts, "task-1");
        if (first === undefined) {
          missing("task", "the first draft task was refused");
        } else {
          taskJobId = first.job_id;
          legJobs.push({ producer: "created_task", job_id: first.job_id, leg: "task-1" });
        }
      }
    }

    // ---- beat 2b: the task holds the slot --------------------------------------------------
    //
    // The order of the round is FORCED by the queue's own rule: the head of the global
    // media queue is the job of the project that never claimed a media job. Project B has
    // never claimed one, so its creation job sorts BEFORE the task's own job — and a
    // creation job that takes the slot first parks with it forever, the task never
    // settles, and the preview is never enqueued. The task therefore has to HOLD the slot
    // before project B exists, and this is the read that says it does.
    if (taskJobId !== undefined) {
      const holding = await waitForJobHoldingSlot(inputs.shared_db, bounded, taskJobId, "created_task-1", 120_000);
      if (holding === undefined || holding.state !== "running" || holding.lease_owner === null) {
        missing("task", "the draft task never took the shared slot", {
          job_id: taskJobId, state: holding?.state ?? "unknown",
        });
      }
    }

    // ---- beat 3: project B, while the slot is busy ---------------------------------------
    //
    // Project B is created over the same real entry. Its creation job is enqueued and
    // waits: it is `queued`, attempt 0, no lease. That is the first piece of waiting
    // evidence, and it is read from the ledger rather than asserted.
    //
    // The park is armed HERE and not one beat earlier: the park holds the slot of the
    // producer that reaches it, and the only job that may reach it is project B's own
    // creation job, which cannot be claimed while the task holds the slot.
    park.arm();
    const projectB = await createProject(call, bounded, Date.now() + 1, "b");
    if (projectB === undefined) {
      missing("creation", "project B could not be created");
    } else {
      legJobs.push({ producer: "project_creation", job_id: projectB.job_id, leg: "creation-b" });
      timeline.mark("holder.armed", { job_id: projectB.job_id, project_id: projectB.project_id });
    }

    // The draft task settles into its SOURCE_ONLY; the Host's own preview worker then
    // enqueues the preview render job. The task settles AFTER project B's creation job is
    // queued, so that project B's job is the head of the queue when the preview job
    // appears: the preview worker claims without naming a job, and a head that belongs to
    // another producer is refused to it rather than taken.
    if (taskJobId !== undefined && projectA !== undefined) {
      const settledTask = await waitForJob(call, bounded, projectA.project_id, taskJobId, "created_task-1", 300_000);
      timeline.mark("task.settled", { job_id: taskJobId, state: settledTask?.state ?? "unknown" });
      if (settledTask === undefined || settledTask.state !== "succeeded") {
        missing("task", "the first draft task did not succeed", { state: settledTask?.state ?? "unknown" });
      }
      const settlement = readJobSettlement(inputs.shared_db, taskJobId);
      if (settlement?.terminal_reason !== "SOURCE_ONLY") {
        missing("task", "the draft task did not settle as a source-only preparation",
          { job_id: taskJobId, terminal_reason: settlement?.terminal_reason ?? null });
      }
    }

    // ---- beat 4: the holder --------------------------------------------------------------
    //
    // The project-creation producer takes the head of the global media queue — project B
    // never took a media job, so it sorts before project A — and parks at `after_lease`.
    // The wait for the park is bounded: a producer that never parks is a refused round,
    // not a hung one.
    const parked = await bounded.run("holder.parked", park.parked).catch((error: unknown) => {
      missing("contention", "no producer took the slot and parked", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    });
    // When the round saw the holder take the slot. Every refusal that counts has to
    // happen AFTER this moment and BEFORE the release.
    holderParkedAtMs = Date.now();

    // ---- beat 5: the waiters --------------------------------------------------------------
    //
    // While the slot is held, the remaining producers are asked for their work through
    // their own normal entries, and the ledger is read to see what waiting looks like.
    const materialize = await runMaterializeProducer(host, bounded, inputs);
    if (materialize !== undefined) {
      materializeLeg = materialize;
      legJobs.push({ producer: "materialize", job_id: materialize.job_id, leg: "materialize" });
    }

    // The preview: the Host's own worker enqueued it from the SOURCE_ONLY of the draft
    // task. The round only reads what the Host did with the draft's own completion, and it
    // WAITS for it: the preview worker enqueues on its own cadence, so a single read could
    // miss a job the Host had in fact produced.
    //
    // The selection is ANCHORED to the round's own task: the task's job id and the
    // round's own project id, and from there the task's own source and the preview of
    // that source. A preview of some OTHER task of the same project is not this round's
    // preview, and a task that prepared more than one source is not a preview that can
    // be attributed. Each of those is recorded under its own reason, because they are
    // different facts and the round's verdict reads the reason, not only the count.
    if (taskJobId === undefined || projectA === undefined) {
      missing("preview", "the round's own draft task is not known, so no preview of it can be selected", {
        task_job_id: taskJobId ?? null, project_id: projectA?.project_id ?? null,
      });
    } else {
      const anchor: PreviewAnchor = { task_job_id: taskJobId, project_id: projectA.project_id };
      const selection = await findPreviewJob(inputs.shared_db, bounded, anchor, 120_000);
      if (selection.status === "selected") {
        previewJobId = selection.job_id;
        legJobs.push({ producer: "created_preview", job_id: selection.job_id, leg: "preview" });
      } else if (selection.status === "refused" && selection.reason === "multiple_sources") {
        missing("preview", "the round's own task prepared more than one source, so no preview of it can be attributed", {
          task_job_id: taskJobId, project_id: projectA.project_id, reason: selection.reason,
        });
      } else if (selection.status === "refused" && selection.reason === "project_mismatch") {
        missing("preview", "the round's own task prepared a source that belongs to another project", {
          task_job_id: taskJobId, project_id: projectA.project_id, reason: selection.reason,
        });
      } else if (selection.status === "unreadable") {
        missing("preview", "the ledger could not be read to select the preview of the round's own task", {
          task_job_id: taskJobId, project_id: projectA.project_id, error: selection.error,
        });
      } else {
        missing("preview", "the preview worker did not enqueue a preview job for the SOURCE_ONLY", {
          task_job_id: taskJobId, project_id: projectA.project_id, reason: selection.reason,
        });
      }
    }

    // ---- beat 6: the observation of the contention ------------------------------------------
    //
    // ONE read transaction, ONE moment. The holder, the waiters and the `running` events
    // are read together, so the round does not compare a holder of one moment with the
    // waiters of another. A read that did not come back whole is carried into the
    // verdict as a failure: an observation that failed is not an observation that found
    // nothing.
    const snapshot = readSnapshot(inputs.shared_db);
    const counts = runningEventCounts(snapshot.events);
    const snapshotIds = new Set(snapshot.jobs.map((job) => job.job_id));
    if (parked !== null) {
      const row = snapshot.jobs.find((job) => job.job_id === parked.job_id);
      if (row === undefined) {
        missing("contention", "the holder's job is not in the ledger");
      } else {
        // The producer of the holder is READ from the durable facts, not written down:
        // the holder is whichever producer's own job it is, and the round's own
        // attribution rule is the same rule the production queue uses.
        const owner = attributeProducers(inputs.shared_db, [parked.job_id]);
        const holderProducer = PRODUCERS.find((producer) => (owner.get(producer) ?? []).includes(parked.job_id));
        if (holderProducer === undefined) {
          missing("contention", "the holder's job belongs to no producer of the round",
            { job_id: parked.job_id });
        }
        holderObservation = {
          job_id: row.job_id, producer: holderProducer ?? "project_creation", state: row.state,
          lease_owner: row.lease_owner, lease_expires_at: row.lease_expires_at,
          attempt: row.attempt, at: snapshot.at,
        };
      }
    }
    for (const leg of legJobs) {
      if (!snapshotIds.has(leg.job_id)) continue;
      const row = snapshot.jobs.find((job) => job.job_id === leg.job_id)!;
      if (row.state !== "queued" || row.attempt !== 0 || row.lease_owner !== null) continue;
      waiting.push({
        producer: leg.producer, job_id: leg.job_id, state: row.state, attempt: row.attempt,
        lease_owner: row.lease_owner, running_events: counts.get(leg.job_id) ?? 0,
      });
    }
    writeFileSync(join(EVIDENCE, "contention.json"), JSON.stringify({
      holder: holderObservation, waiting,
      observation: { complete: snapshot.complete, error: snapshot.error ?? null },
      at: snapshot.at,
    }, null, 1));
    timeline.mark("contention.observed", {
      holder: holderObservation,
      waiting: waiting.map((entry) => ({ producer: entry.producer, job_id: entry.job_id })),
    });

    // ---- beat 6b: the REAL refusals, BEFORE the release ------------------------------------
    //
    // The matrix asks for at least two DIFFERENT producer roles to have REALLY asked
    // for the one slot while the holder had it. The round therefore does NOT release the
    // holder on a timer: it WAITS, in a bounded way and while the holder's lease is
    // still live, until the observer has really seen two distinct producer roles
    // refused behind it.
    //
    // The wait is bounded because a producer that never asks is a REFUSED ROUND, not a
    // hung one. A role that never arrives is recorded as a missing prerequisite, and the
    // verdict refuses the round for it.
    //
    // The gate counts only the refusals that are about THIS round's contention: for one
    // of the round's own waiters, made by the producer that owns that waiter, with the
    // shared budget really spent, and with the round's own holder read independently
    // before and after the call, as TWO reads. A refusal for a job the round never saw
    // waiting, a refusal for one of the round's waiters made by another producer, a
    // refusal whose waiter association is ambiguous, a refusal that does not report the
    // budget as spent, and a refusal whose holder reads are missing, carry no read
    // sequence, are one reused read, or name another holder are NOT counted — so the
    // gate stays PENDING for them, and a round that never gets a second qualifying role
    // is a failed round and not a green one.
    const gateFacts: PreReleaseRoundFacts = {
      holder_job_id: holderObservation?.job_id ?? "",
      holder_parked_at_ms: holderParkedAtMs,
      // The round's own waiters WITH the producer that owns each of them: the gate has
      // to be able to refuse a refusal for one of the round's waiters that was made by
      // somebody else.
      waiters: waiting.map((waiter) => ({ job_id: waiter.job_id, producer: waiter.producer })),
    };
    const refusalDeadline = Date.now() + 120_000;
    let gate: PreReleaseRefusalGate = judgePreReleaseRefusals({
      observations: claimObserver.entries.map(toClaimObservation),
      facts: gateFacts,
    });
    while (!gate.ok && Date.now() < refusalDeadline) {
      await new Promise((done) => setTimeout(done, 50));
      gate = judgePreReleaseRefusals({
        observations: claimObserver.entries.map(toClaimObservation),
        facts: gateFacts,
      });
    }
    timeline.mark("claim.refusals.waited", {
      roles: [...gate.roles],
      at_ms: Date.now(),
      observed: claimObserver.entries.length,
      rejected: gate.rejected.length,
    });
    if (!gate.ok) {
      missing("contention", "two distinct producer roles were not refused behind the live holder", {
        roles: [...gate.roles], observed: claimObserver.entries.length, reasons: gate.reasons,
      });
    }

    // ---- beat 7: the release ----------------------------------------------------------------
    //
    // The moment the round gives the one slot back. Every refusal that counts has to
    // have happened BEFORE it, and every waiter has to be taken AFTER it.
    holderReleasedAtMs = Date.now();
    park.release();
    const holder = parked?.job_id;
    if (holder !== undefined && parked !== null) {
      const settledHolder = await waitForJob(call, bounded, parked.project_id, holder, "holder", 300_000);
      timeline.mark("holder.settled", { job_id: holder, state: settledHolder?.state ?? "unknown" });
    }
    // The waiters converge. Each of them is waited for, so the round ends with real
    // terminal states rather than with a snapshot of a running queue.
    //
    // The MATERIALIZE leg is NOT waited for over the agent jobs route. That route carries
    // the receipts of the created producers only, and it answers CAPABILITY_UNAVAILABLE
    // for a materialization — a route that does not serve the job must not be used to
    // read it. Its terminal state is read from the EXACT job row of the ledger, and the
    // materialization itself from the Host's own read port.
    for (const leg of legJobs) {
      if (leg.job_id === holder) continue;
      const row = readJobRow(inputs.shared_db, leg.job_id);
      if (row === undefined) continue;
      if (TERMINAL_STATES.includes(row.state as typeof TERMINAL_STATES[number])) continue;
      if (leg.producer === "materialize") {
        await waitForLedgerJob(inputs.shared_db, bounded, leg.job_id, leg.leg, 300_000);
        continue;
      }
      await waitForJob(call, bounded, row.project_id, leg.job_id, leg.leg, 300_000);
    }

    // ---- the waiters' own after-facts --------------------------------------------------------
    //
    // A waiter is only evidence of contention if the round can show that it REALLY
    // waited and REALLY was taken afterwards: queued with attempt 0 and no lease and no
    // `running` event BEFORE the release, and at least one `running` event AFTER it.
    // The events are read with their own timestamps, so "after the release" is a fact
    // about the ledger and not a claim about the order of two reads.
    const waiterFacts: ClaimWaiterFacts[] = waiting.map((waiter) => {
      const after = readRunningEvents(inputs.shared_db, [waiter.job_id]);
      if (after.error !== undefined) {
        missing("contention", `the waiter's own events could not be read: ${waiter.job_id}`, {
          error: after.error,
        });
      }
      const events = after.rows.filter((row) => row.type === "running");
      const releasedAt = holderReleasedAtMs === null
        ? null
        : new Date(holderReleasedAtMs).toISOString();
      const row = readJobRow(inputs.shared_db, waiter.job_id);
      return {
        producer: waiter.producer,
        job_id: waiter.job_id,
        state_before: waiter.state,
        attempt_before: waiter.attempt,
        lease_owner_before: waiter.lease_owner,
        running_events_before: waiter.running_events,
        running_events_after: events.length,
        running_events_after_release: releasedAt === null
          ? 0
          : events.filter((event) => event.created_at >= releasedAt).length,
        state_after: row?.state ?? "unknown",
      };
    });

    // ---- the eligible waiters' own reconciliation --------------------------------------------
    //
    // The release gate named the waiters whose refusals really counted BEFORE the
    // release. Those waiters have to be REALLY taken after the holder gave the slot
    // back, and they have to be the round's OWN waiters: the gate's waiter and the
    // round's waiter have to be the same waiter. The judge checks the same rule over the
    // same facts; this is the round's own reconciliation, so a waiter that was never
    // taken is a failed round and not a green one.
    const reconciliation = reconcileEligibleWaiters({
      eligible_waiter_job_ids: gate.eligible_waiter_job_ids,
      waiters: waiterFacts,
    });
    for (const reason of reconciliation.reasons) {
      missing("contention", reason);
    }
    timeline.mark("claim.waiters.reconciled", {
      eligible: gate.eligible_waiter_job_ids,
      ok: reconciliation.ok,
      reasons: reconciliation.reasons,
    });

    // ---- the materialization's own outcome ---------------------------------------------------
    //
    // `ready_for_adoption` is a promise about three artefacts, so all three are read:
    // the state of the materialization, its proxy and its lineage. The job row is read
    // too — a materialization that is ready while its job still holds the one media slot
    // would leave the shared budget spent by a job that is over.
    let materializationFacts: MaterializationOutcomeFacts | undefined;
    // The proxy the round read through the Host's OWN read. The renderer identity is
    // read from the same materialization's row, and the criteria check that the two
    // are the same proxy: an identity that belongs to another proxy is not this
    // round's identity.
    let roundProxySha256: string | null = null;
    if (materializeLeg === undefined) {
      missing("materialize", "the round asked for no materialization");
    } else {
      const jobRow = readJobRow(inputs.shared_db, materializeLeg.job_id);
      let materializationState = "unknown";
      let proxyPresent = false;
      let lineageCount = 0;
      let blockingReasons: readonly string[] = ["the materialization could not be read"];
      try {
        const materialization = await bounded.run("materialize.read",
          host.materialize.read(materializeLeg.materialization_id));
        materializationState = materialization.state;
        proxyPresent = materialization.proxy !== null && materialization.proxy !== undefined;
        roundProxySha256 = materialization.proxy === null || materialization.proxy === undefined
          ? null
          : materialization.proxy.sha256;
        lineageCount = materialization.lineage.length;
        blockingReasons = materialization.blocking_reasons;
        writeFileSync(join(EVIDENCE, "materialization.json"), JSON.stringify({
          materialization_id: materialization.materialization_id,
          job_id: materialization.job_id,
          proposal_id: materialization.proposal_id,
          comparison_id: materialization.comparison_id,
          state: materialization.state,
          proxy_present: proxyPresent,
          // The plan's own clips: one per segment, each with its own asset and its own
          // source span — and the ids the lineage then has to carry.
          plan: materialization.native_plan === null || materialization.native_plan === undefined
            ? null
            : {
              format: materialization.native_plan.format,
              total_frames: materialization.native_plan.total_frames,
              plan_sha256: materialization.native_plan.plan_sha256,
              clips: materialization.native_plan.clips.map((clip) => ({
                clip_id: clip.clip_id, segment_id: clip.segment_id, asset_id: clip.asset_id,
                timeline: clip.timeline, source: clip.source,
              })),
              clip_count: materialization.native_plan.clips.length,
            },
          proxy: materialization.proxy ?? null,
          lineage: materialization.lineage,
          blocking_reasons: materialization.blocking_reasons,
          at: new Date().toISOString(),
        }, null, 1));
      } catch (error) {
        missing("materialize", "the materialization could not be read", {
          materialization_id: materializeLeg.materialization_id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      const settled = readLedger(inputs.shared_db);
      materializationFacts = {
        job_id: materializeLeg.job_id,
        materialization_id: materializeLeg.materialization_id,
        job_state: jobRow?.state ?? "unknown",
        materialization_state: materializationState,
        proxy_present: proxyPresent,
        lineage_count: lineageCount,
        blocking_reasons: blockingReasons,
        lease_owner: jobRow?.lease_owner ?? null,
        occupancy_after: mediaOccupancy(settled.jobs),
      };
      timeline.mark("materialize.read", {
        materialization_id: materializeLeg.materialization_id,
        state: materializationState, proxy_present: proxyPresent, lineage: lineageCount,
      });
    }

    // ---- the renderer identity of the round ------------------------------------------------
    //
    // The two renderers are read from their OWN records: the proxy's identity from the
    // materialization row that carries the proxy, the native preview's identity from the
    // preview's own receipt. Neither leg may be satisfied by the other's record — they
    // produced two different artifacts, so their identities do not cross.
    //
    // The criteria are pure and decide what the round observed; they read nothing
    // themselves. The native leg has no source today — a prepared preview's receipt
    // carries no renderer identity field — so it is OPEN, and OPEN blocks the round's
    // success exactly like a REFUSED leg does. That is the boundary this ticket wires:
    // the round cannot end green while one of its two renderers is unnamed.
    const rendererIdentityFacts = readRendererIdentityFacts(
      inputs.shared_db, materializeLeg?.materialization_id, previewJobId, roundProxySha256,
      taskJobId, projectA?.project_id ?? null,
    );
    const rendererIdentityVerdict = judgeRendererIdentity(rendererIdentityFacts);
    timeline.mark("renderer.identity", {
      status: rendererIdentityVerdict.status,
      legs: rendererIdentityVerdict.legs.map((leg) => ({ leg: leg.leg, status: leg.status })),
    });
    writeFileSync(join(EVIDENCE, "renderer-identity.json"), JSON.stringify({
      facts: rendererIdentityFacts,
      verdict: rendererIdentityVerdict,
      at: new Date().toISOString(),
    }, null, 1));

    // ---- the malformed-binding control: ONE binding for a TWO-segment proposal ------------
    //
    // It runs AFTER the round's own materialization has settled, so it cannot disturb the
    // contention the round measured, and it is a control of the BINDING seam: the request
    // is accepted and enqueued as designed, and the async worker refuses it. Its job is
    // NOT one of the round's producers — it is a request the round expects to fail — so
    // it is kept out of the producer attribution below, and its failing row is left in
    // the ledger as evidence.
    let malformedBinding: MalformedBindingFacts | undefined;
    if (materializeLeg === undefined) {
      missing("negative.binding", "the round asked for no materialization to malform");
    } else {
      malformedBinding = await runMalformedBindingNegative(host, bounded, inputs, materializeLeg);
      writeFileSync(join(EVIDENCE, "negative-binding.json"), JSON.stringify(malformedBinding, null, 1));
      timeline.mark("negative.binding", {
        status: malformedBinding.status,
        reason: malformedBinding.reason,
        job_id: malformedBinding.job_id ?? null,
        job_state: malformedBinding.job_state ?? null,
        materialization_state: malformedBinding.materialization_state ?? null,
        project_unchanged: malformedBinding.project_unchanged ?? null,
      });
    }

    // ---- the negative controls: the classic write paths still refuse -----------------------
    const controls = await runNegativeControls(call, bounded, inputs);
    writeFileSync(join(EVIDENCE, "negative-controls.json"), JSON.stringify(controls, null, 1));
    timeline.mark("negative.controls", { verdicts: controls.map((control) => ({ name: control.name, ok: control.ok })) });

    // ---- the evidence --------------------------------------------------------------------------
    sampler.stop();
    const after = readLedger(inputs.shared_db);
    writeFileSync(join(EVIDENCE, "jobs-after.json"), JSON.stringify(after, null, 1));
    writeFileSync(join(EVIDENCE, "budget.json"), JSON.stringify(after.budget, null, 1));
    writeFileSync(join(EVIDENCE, "occupancy-samples.json"), JSON.stringify(sampler.samples, null, 1));
    writeFileSync(join(EVIDENCE, "prerequisites.json"), JSON.stringify(prerequisites, null, 1));
    writeFileSync(join(EVIDENCE, "optional.json"), JSON.stringify(optional, null, 1));

    // The malformed-binding control's job is a request the round expects to be refused:
    // it is not one of the round's producers, so it is kept out of the attribution and of
    // the round's events. Its row stays in the ledger (the evidence is `after.jobs`).
    const newJobs = newJobsSince(beforeIds, after.jobs)
      .filter((job) => job.job_id !== malformedBinding?.job_id);
    const attributed = attributeProducers(inputs.shared_db, newJobs.map((job) => job.job_id));
    const roundEventsRead = readRunningEvents(inputs.shared_db, newJobs.map((job) => job.job_id));
    if (roundEventsRead.error !== undefined) {
      // A read that failed is not a read that found no event. The producers cannot be
      // shown to have been claimed exactly once, and the round says why.
      missing("events", "the `running` events of the round's jobs could not be read",
        { error: roundEventsRead.error });
    }
    const roundEvents = roundEventsRead.rows;
    const observations: ProducerObservation[] = PRODUCERS.map((producer) => ({
      producer,
      job_ids: attributed.get(producer) ?? [],
      expected_terminal_state: "succeeded",
    }));
    const outputsRead = readOutputs(inputs.shared_db, attributed, projectA?.project_id);
    // A read that FAILED is not a read that found nothing. The round says so, and the
    // round is not green.
    for (const failure of outputsRead.failures) {
      missing("outputs", failure.what, { producer: failure.producer, error: failure.error });
    }
    const outputs = outputsRead.observations;
    // The composition of the round: the material it registered, the inputs the task and
    // the run carried, the prepared source the task produced, the preview that was spawned
    // from it and the receipt the preview wrote. It is read from the ledger, never asserted.
    const compositionRead = readCompositionFacts(inputs.shared_db, projectA?.project_id, taskJobId, previewJobId);
    if (compositionRead.error !== undefined) {
      missing("composition", "the composition of the round could not be read",
        { error: compositionRead.error });
    }
    const composition = compositionRead.facts;
    writeFileSync(join(EVIDENCE, "composition.json"), JSON.stringify(composition, null, 1));
    writeFileSync(join(EVIDENCE, "attribution.json"), JSON.stringify({
      pre_existing: before.jobs.length,
      new: newJobs.map((job) => ({ job_id: job.job_id, kind: job.kind, state: job.state })),
      attributed: Object.fromEntries(attributed), observations, outputs,
    }, null, 1));

    const secretScan = scanForSecret(EVIDENCE, [operatorSecret, agentToken, session.operator.token ?? ""]);
    const secretVerdict = judgeSecretScan(secretScan.hits);

    // ---- the REAL claim invocations --------------------------------------------------------
    //
    // The trace the ephemeral observer kept, and the verdict over it. This is the part of
    // the round that the queue snapshot cannot replace: it says that two DIFFERENT
    // producers really asked the shared budget for the one slot while the holder had it,
    // and that the answer they really got was CAPACITY_EXHAUSTED with occupied=1 and
    // capacity=1 — with the holder's lease read independently before and after each of
    // those calls, and each invocation joined to the producer's own durable input.
    //
    // The trace lives OUTSIDE the business tables: it is the observer's memory and this
    // evidence file. Nothing was written to the ledger to produce it.
    const claimObservations: ClaimObservation[] = claimObserver.entries.map(toClaimObservation);
    // The ROUND's own facts: the holder it parked, the window it held the one slot for,
    // and the waiters it saw waiting — with what each of them was claimed by afterwards.
    // A refusal that is not bound to these is not evidence about THIS round.
    const claimFacts: ClaimRoundFacts = {
      holder_job_id: holderObservation?.job_id ?? "",
      holder_lease_owner: holderObservation?.lease_owner ?? null,
      holder_state: holderObservation?.state ?? "",
      holder_lease_expires_at: holderObservation?.lease_expires_at ?? null,
      holder_parked_at_ms: holderParkedAtMs,
      holder_released_at_ms: holderReleasedAtMs,
      waiters: waiterFacts,
    };
    const claimRefusalVerdict = judgeClaimRefusals({
      observations: claimObservations,
      producer_owned_jobs: attributed,
      // The allow-list of the round's own producer modules: a refusal has to name one of
      // them, the module has to belong to the producer the refusal claims, and it has
      // to have been reached through that module's OWN resolved path.
      call_sites: resolveProductionClaimCallSites(REPO_ROOT),
      facts: claimFacts,
    });
    writeFileSync(join(EVIDENCE, "claim-observations.json"), JSON.stringify({
      bound: claimObserver.bound,
      seen: claimObserver.seen,
      dropped: claimObserver.dropped,
      recorded: claimObserver.entries.length,
      producer_owned_jobs: Object.fromEntries(attributed),
      call_sites: resolveProductionClaimCallSites(REPO_ROOT),
      facts: claimFacts,
      verdict: claimRefusalVerdict,
      // The gate the driver waited on BEFORE the release, and the round's own
      // reconciliation of the waiters that gate named.
      release_gate: gate,
      waiter_reconciliation: reconciliation,
      observations: claimObserver.entries,
      at: new Date().toISOString(),
    }, null, 1));
    timeline.mark("claim.observed", {
      seen: claimObserver.seen, recorded: claimObserver.entries.length,
      dropped: claimObserver.dropped, refusals: claimRefusalVerdict.refusals_seen,
      qualifying: claimRefusalVerdict.qualifying, roles: claimRefusalVerdict.refused_roles,
      diagnostics: claimRefusalVerdict.diagnostics.length,
    });

    // ---- the cleanup, before the verdict ----------------------------------------------------
    //
    // The Host is closed with a bound, and the result of that close is part of the
    // verdict: a Host that did not close is still running, so the round is not a green
    // round and the resource ledger may not call it stopped.
    const closed = await boundedClose(() => host.close(), 15_000);
    hostClosed = closed;
    closeDetail = closed ? "the Host closed within 15s" : "the Host did not close within 15s";
    const cleanupVerdict = judgeCleanup(closed, closeDetail);
    timeline.mark("host.closed", { closed_in_time: closed, detail: closeDetail });

    const peakVerdict = judgePeak(sampler.samples, { limit: 1, interval_ms: sampler.everyMs });
    const round = evaluateRound({
      budget: judgeBudget(after.budget),
      peak: peakVerdict,
      contention: holderObservation === null
        ? { ok: false, reasons: ["no holder was pinned"] }
        : judgeContention(holderObservation, waiting, {
          complete: snapshot.complete, error: snapshot.error ?? "",
        }),
      // The real claim invocations: the queue snapshot above says that work has not
      // started, and this says that somebody really ASKED and really was refused.
      claimRefusals: claimRefusalVerdict,
      producers: judgeProducers(observations, newJobs, roundEvents),
      outputs: judgeOutputs(outputs),
      // The preview's own receipt is VERIFIED, not counted: the row's identity, the
      // digest in the row against the digest in the JSON against the digest recomputed
      // from the canonical content, the prepared source and the job the receipt is
      // about, and exactly the five slots with each part's own digest and provenance.
      previewReceipt: judgePreviewReceipts(outputsRead.previewChecks),
      // The composition is a gate of the round, not a note in the evidence: a task
      // without its Script and its Storyboard, or a preview that was not spawned from
      // the task's own source, fails the round.
      composition: judgeComposition(composition),
      materialization: materializationFacts === undefined
        ? { ok: false, reasons: ["the round asked for no materialization to read"] }
        : judgeMaterializationOutcome(materializationFacts),
      // The malformed-binding control is a gate of the round, not a note in the evidence:
      // a control that was not exercised, or that was not refused the way production
      // refuses it, fails the round.
      malformedBinding: malformedBinding === undefined
        ? { ok: false, reasons: ["the round did not run the malformed-binding control"] }
        : judgeMalformedBinding(malformedBinding),
      cleanup: cleanupVerdict,
      classicWritesRefused: controls.every((control) => control.ok),
      secretFreeEvidence: secretVerdict.ok,
      productV2BoundaryStated: true,
    });
    // The round's verdicts, its reasons, its failed names and its exit code come from
    // ONE function, so that what is written into the summary and what the round exits
    // with cannot drift apart. The renderer identity is a gate of the round and not a
    // note in the evidence: a round whose artifacts cannot be traced to the renderer
    // that produced them has not shown what it claims to show. OPEN blocks it exactly
    // like a refusal does, and there is no exception path here.
    const aggregated = aggregateRoundVerdicts({
      round_verdicts: round.verdicts,
      round_failures: round.failures,
      driver_verdicts: {
        every_leg_reached_a_verdict: prerequisites.length === 0,
        the_new_jobs_exclude_the_pre_existing_rows: newJobs.every((job) => !beforeIds.has(job.job_id)),
        the_contention_observation_came_back_whole: snapshot.complete,
      },
      renderer_identity: rendererIdentityVerdict,
    });
    const verdicts = aggregated.verdicts;
    const failures = aggregated.failures;
    writeFileSync(join(EVIDENCE, "summary.json"), JSON.stringify({
      verdicts, failures, prerequisites, optional, budget: after.budget,
      holder: holderObservation, waiting, outputs, secret_scan: secretScan,
      claim_refusals: {
        seen: claimObserver.seen, recorded: claimObserver.entries.length,
        dropped: claimObserver.dropped, bound: claimObserver.bound,
        refusals_seen: claimRefusalVerdict.refusals_seen,
        qualifying: claimRefusalVerdict.qualifying,
        refused_roles: claimRefusalVerdict.refused_roles,
        reasons: claimRefusalVerdict.reasons,
        // The refusals that were NOT evidence, and why. They are kept: a trace that
        // hides them hides something.
        diagnostics: claimRefusalVerdict.diagnostics,
        // The round's own facts about the one slot: the holder, the window, the waiters.
        facts: claimFacts,
      },
      materialization: materializationFacts ?? null,
      // What the round observed about the two renderers, and what the criteria said
      // about it. The facts are kept next to the verdict so that a reader can see which
      // observation produced which refusal, and which of them is still OPEN because the
      // source that would carry it does not exist yet.
      renderer_identity: { facts: rendererIdentityFacts, verdict: rendererIdentityVerdict },
      peak_statement: peakVerdict.statement,
      cleanup: { closed_in_time: closed, detail: closeDetail },
      boundary: "the classic 403 is the product's own refusal of the classic write paths on a v2 Host; it does not prove that a v2 user can materialize",
      at: new Date().toISOString(),
    }, null, 1));
    writeFileSync(join(EVIDENCE, "timeline.jsonl"),
      timeline.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    timeline.mark("round.finished", verdicts);
    const failed = aggregated.failed;
    console.log(JSON.stringify({ verdicts, failed, failures, prerequisites }, null, 1));
    return aggregated.exit_code;
  } catch (error) {
    const expired = error instanceof Timeout;
    timeline.mark("round.aborted", { error: error instanceof Error ? error.message : String(error) });
    writeFileSync(join(EVIDENCE, "timeline.jsonl"),
      timeline.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    console.error(error instanceof Error ? error.message : String(error));
    return expired ? 3 : 1;
  } finally {
    park.release();
    sampler.stop();
    // The observer is EPHEMERAL: the production prototype is put back exactly as it was,
    // so nothing about the Host's own claim path outlives the round. The restore is the
    // one the helper handed over, and it is idempotent.
    restoreClaimObserver?.();
    // The Host is closed with a bound: a stuck worker must not keep the round alive.
    // The close already happened above on the happy path; this is the safety net for the
    // paths that threw, and it reports what really happened either way.
    if (!hostClosed && hostBuilt) {
      hostClosed = await boundedClose(() => host.close(), 15_000);
      closeDetail = hostClosed ? "the Host closed within 15s" : "the Host did not close within 15s";
    }
    writeFileSync(join(EVIDENCE, "resource-ledger.json"), JSON.stringify({
      prep_root: PREP ?? null,
      driver_root: driverRoot,
      shared_db: inputs.shared_db,
      evidence: EVIDENCE,
      port: PORT,
      pid: process.pid,
      vendor_root: inputs.vendor_root,
      runner_shim: shim.path === "" ? null : shim.path,
      credentials_used: "none",
      network_paid_calls: "none",
      host_closed_in_time: hostClosed,
      host_close_detail: closeDetail,
      // `stopped` is what really happened: a Host that did not close is still running.
      stopped: hostClosed,
      at: new Date().toISOString(),
    }, null, 1));
  }
}

/** The facts a real draft task needs: the project's own script, storyboard and brief. */
interface ProjectFacts {
  readonly projectId: string;
  readonly intakeId: string;
  readonly inputRefs: { id: string; sha256: string; version: number }[];
  readonly styleRef: { id: string; sha256: string; version: number };
  readonly closureDigest: string;
  readonly decisionId: string;
}

/** A caller on the agent channel: a bearer credential and no cookie at all. */
type AgentCall = (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response>;

/** One registered local asset, as the Host's own inventory receipt describes it. */
interface RegisteredAsset {
  readonly asset_id: string;
  readonly kind: "video" | "audio";
  readonly sha256: string;
  readonly bytes: number;
  readonly registration_digest: string;
  readonly rights_ref: { readonly id: string; readonly version: number; readonly sha256: string };
}

/**
 * The composition of project A.
 *
 * Round 8 created a project and then EXPECTED it to hold a Script and a
 * Storyboard. The creation path writes exactly one artifact — the `brief`
 * carrier — so the real created-task route had nothing to name, the task was
 * never posted, and the two producers that own the task job and the preview job
 * never existed. The gap was the round's composition, not the Host.
 *
 * The smallest composition that the real route accepts, all of it through the
 * Host's own public and internal production entry points:
 *
 *   1  REGISTER the diagnostic material. The trusted UI lists the safe source
 *      files of the round's own source root and registers the two it selects;
 *      the registry hashes, probes and stores them. A registration needs the
 *      project to be committed, so this happens after the creation settled.
 *   2  UPDATE the intake so that it NAMES those assets: the local asset ids,
 *      the narration asset id and the rights references. The brief's style is
 *      carried over unchanged, because the run's style reference is the
 *      project's `brief` carrier and the carrier's style has to equal the
 *      SELECTED intake's style.
 *   3  RELAY the content decision on the agent channel against the new intake
 *      version, naming the project. The Host's own `input_digest` is the
 *      closure the artifacts and the run have to carry.
 *   4  PUBLISH the Script and then the Storyboard. The storyboard names the
 *      Script as its input, and its shots name the registered video.
 *
 * Nothing here writes a job row, a state row or a preview row: every fact of
 * this composition is a request to the Host.
 */
async function composeProjectA(call: Call, bounded: Bounded, inputs: AcceptanceInputs, projectId: string, intakeId: string,
  agentCall: AgentCall): Promise<ProjectFacts | undefined> {
  const leg = legSignal(bounded);
  const context = await readContext(call, projectId, leg.signal);
  leg.release();
  if (context === undefined) {
    missing("task", "the project context could not be read", { project_id: projectId });
    return undefined;
  }

  // ---- 1 · the diagnostic material, registered over the trusted-UI route ----
  const assets = await registerDiagnosticMedia(call, bounded, inputs, projectId);
  if (assets === undefined) return undefined;

  // ---- 2 · the intake that names the registered material ----
  const updated = await updateIntakeWithAssets(agentCall, bounded, intakeId, assets);
  if (updated === undefined) return undefined;

  // ---- 3 · the content decision, relayed on the agent channel ----
  const decision = await relayContentDecision(agentCall, intakeId, bounded, projectId);
  if (decision === undefined) return undefined;
  if (decision.closureDigest !== updated.closureDigest) {
    missing("content", "the Host's own closure digest differs from the client's recipe of it", {
      host: decision.closureDigest, client: updated.closureDigest,
    });
    return undefined;
  }

  // ---- 4 · the Script and the Storyboard ----
  const published = await publishDraftArtifacts(agentCall, bounded, projectId, decision.closureDigest, assets);
  if (published === undefined) return undefined;

  const artifacts = artifactKinds(inputs.acceptance_root, projectId);
  const script = refsOfKind(artifacts, "script")[0];
  const storyboard = refsOfKind(artifacts, "storyboard")[0];
  const brief = refsOfKind(artifacts, "brief")[0];
  const inputRefs = [script, storyboard].filter((ref): ref is NonNullable<typeof ref> => ref !== undefined);
  if (inputRefs.length !== 2 || brief === undefined) {
    missing("task", "the project does not hold exactly a script and a storyboard, or has no brief carrier", {
      input_refs: inputRefs.length, kinds: artifacts.map((artifact) => artifact.kind),
    });
    return undefined;
  }
  return {
    projectId, intakeId, inputRefs, styleRef: brief,
    closureDigest: decision.closureDigest, decisionId: decision.decisionId,
  };
}

/**
 * The diagnostic material, registered over the real local-material routes.
 *
 * The trusted UI lists the safe source files of the round's own source root
 * (`GET /api/ui/v1/projects/:id/local-source-files`) and registers the one it
 * selected (`POST /api/ui/v1/projects/:id/local-assets`). The route decides the
 * channel, not the body: the listing and the registration are trusted-UI only,
 * and the registration is refused without the session's CSRF proof.
 *
 * The registry hashes the file, probes it with the local media tools and
 * stores the blob itself, so the asset id, the rights reference and the
 * registration digest are all the Host's own facts.
 */
async function registerDiagnosticMedia(call: Call, bounded: Bounded, inputs: AcceptanceInputs,
  projectId: string): Promise<RegisteredAsset[] | undefined> {
  const wanted = inputs.composition?.local_assets?.diagnostic_media ?? [];
  if (wanted.length === 0) {
    missing("assets", "the sheet names no diagnostic media to register");
    return undefined;
  }
  const listing = await callBounded(call, `/api/ui/v1/projects/${projectId}/local-source-files`, undefined,
    bounded, "assets.list");
  if (!listing.ok) {
    missing("assets", "the safe source files could not be listed",
      { status: listing.status, body: (await listing.text()).slice(0, 400) });
    return undefined;
  }
  const files = await listing.json() as {
    items: { candidate_id: string; display_name: string; kind: "video" | "audio"; bytes: number }[];
  };
  const assets: RegisteredAsset[] = [];
  for (const wantedFile of wanted) {
    const selected = files.items.find((item) => item.display_name === wantedFile.display_name);
    if (selected === undefined) {
      missing("assets", "the source root does not carry the diagnostic media the sheet names",
        { display_name: wantedFile.display_name, listed: files.items.map((item) => item.display_name) });
      return undefined;
    }
    if (selected.kind !== wantedFile.kind) {
      missing("assets", "the diagnostic media is not of the kind the sheet names",
        { display_name: wantedFile.display_name, expected: wantedFile.kind, observed: selected.kind });
      return undefined;
    }
    const body = localAssetRegistrationBody({
      projectId,
      candidateId: selected.candidate_id,
      kind: selected.kind,
      idempotencyKey: boundedIdempotencyKey("asset", `asset|${projectId}|${selected.display_name}|${selected.bytes}`),
      correlationId: `nl011-v2-host-asset-${selected.kind}`,
    });
    const registered = await callBounded(call, `/api/ui/v1/projects/${projectId}/local-assets`, body,
      bounded, `assets.register.${selected.kind}`);
    if (!registered.ok) {
      missing("assets", "the diagnostic media was refused",
        { display_name: selected.display_name, status: registered.status, body: (await registered.text()).slice(0, 400) });
      return undefined;
    }
    const receipt = await registered.json() as {
      asset_id: string; sha256: string; bytes: number; registration_digest: string;
      media: { kind: "video" | "audio"; duration_frames: number };
      rights_ref: { id: string; version: number; sha256: string };
    };
    if (wantedFile.duration_frames !== undefined && receipt.media.duration_frames !== wantedFile.duration_frames) {
      missing("assets", "the registered media carries a different frame count than the sheet names",
        {
          display_name: selected.display_name, expected: wantedFile.duration_frames,
          observed: receipt.media.duration_frames,
        });
      return undefined;
    }
    assets.push({
      asset_id: receipt.asset_id, kind: receipt.media.kind, sha256: receipt.sha256, bytes: receipt.bytes,
      registration_digest: receipt.registration_digest, rights_ref: receipt.rights_ref,
    });
    timeline.mark("asset.registered", {
      display_name: selected.display_name, kind: receipt.media.kind, asset_id: receipt.asset_id,
      duration_frames: receipt.media.duration_frames,
    });
  }
  if (assets.length !== wanted.length) {
    missing("assets", "not every diagnostic media of the sheet was registered",
      { expected: wanted.length, registered: assets.length });
    return undefined;
  }
  return assets;
}

/**
 * The intake that names the registered material.
 *
 * The update is a compare-and-set against the intake head, so it names the
 * version it read; the brief it writes differs from the one the creation wrote
 * (the assets are new), so the head really moves and the closure digest moves
 * with it. The style is carried over byte for byte: the run's style reference
 * is the project's `brief` carrier, and the carrier's style has to equal the
 * SELECTED intake's style.
 */
async function updateIntakeWithAssets(agentCall: AgentCall, bounded: Bounded, intakeId: string,
  assets: readonly RegisteredAsset[]): Promise<{ version: number; closureDigest: string } | undefined> {
  const read = await request(agentCall, `/api/agent/v1/intakes/${intakeId}`, undefined,
    Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), "intake.read");
  if (!read.ok) {
    missing("intake", "the intake could not be read for the update",
      { intake_id: intakeId, status: read.status });
    return undefined;
  }
  const intake = await read.json() as Intake;
  const brief = acceptanceBriefWithAssets(intake.brief as ShortFilmBrief, assets);
  const written = await request(agentCall, "/api/agent/v1/intakes", {
    meta: {
      idempotency_key: boundedIdempotencyKey("intake-assets", `intake-assets|${intakeId}|${intake.version}`),
      correlation_id: "nl011-v2-host-intake-assets",
    },
    intake_id: intake.intake_id,
    base_version: intake.version,
    brief,
  }, Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), "intake.put");
  if (written.status !== 200) {
    missing("intake", "the intake that names the registered assets was refused",
      { intake_id: intakeId, status: written.status, body: (await written.text()).slice(0, 400) });
    return undefined;
  }
  const updated = await written.json() as Intake;
  timeline.mark("intake.assets.named", {
    intake_id: updated.intake_id, version: updated.version,
    assets: assets.map((asset) => asset.asset_id),
  });
  return { version: updated.version, closureDigest: closureDigest(updated) };
}

/**
 * The Script and the Storyboard, published over the real artifact route.
 *
 * The storyboard names the Script as its input, because the real authority
 * resolves the shot paragraphs through the Script the storyboard declares
 * (`CreativeProjectAuthority.assertArtifact`). The closure digest is the one
 * the Host itself recorded for the CURRENT intake head.
 */
async function publishDraftArtifacts(agentCall: AgentCall, bounded: Bounded, projectId: string,
  digest: string, assets: readonly RegisteredAsset[]): Promise<{ script: string; storyboard: string } | undefined> {
  const video = assets.find((asset) => asset.kind === "video");
  if (video === undefined) {
    missing("artifacts", "the round registered no VIDEO for the storyboard to show");
    return undefined;
  }
  const script = await putArtifact(agentCall, bounded, projectId, digest, acceptanceScriptContent(), [],
    "script");
  if (script === undefined) return undefined;
  const storyboard = await putArtifact(agentCall, bounded, projectId, digest,
    acceptanceStoryboardContent(video.asset_id), [script], "storyboard");
  if (storyboard === undefined) return undefined;
  timeline.mark("artifacts.published", { project_id: projectId, script: script.id, storyboard: storyboard.id });
  return { script: script.id, storyboard: storyboard.id };
}

/** One artifact, published over the real route. The ref is the Host's own. */
async function putArtifact(agentCall: AgentCall, bounded: Bounded, projectId: string, digest: string,
  content: unknown, inputRefs: readonly { id: string; sha256: string; version: number }[],
  tag: string): Promise<{ id: string; sha256: string; version: number } | undefined> {
  const body = artifactPutBody({
    projectId,
    inputDigest: digest,
    content: content as never,
    inputRefs,
    idempotencyKey: boundedIdempotencyKey("artifact", `artifact|${projectId}|${tag}`),
    correlationId: `nl011-v2-host-${tag}`,
  });
  const published = await request(agentCall, `/api/agent/v1/projects/${projectId}/artifacts`, body,
    Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), `artifact.put.${tag}`);
  if (!published.ok) {
    missing("artifacts", `the ${tag} was refused`,
      { status: published.status, body: (await published.text()).slice(0, 400) });
    return undefined;
  }
  const artifact = await published.json() as { ref: { id: string; sha256: string; version: number } };
  return artifact.ref;
}

/**
 * The content decision, relayed on the Host's own agent channel.
 *
 * A run can only start on an accepted CONTENT decision, and only the agent channel may
 * record one: the trusted UI is refused by design (`CreativeService.relayContentDecision`).
 * The credential is the same one the v2 runtime issues to its own agent
 * (`start-runtime.ts`), so this is a production path and not a written row.
 */
async function relayContentDecision(agentCall: (path: string, body?: unknown, signal?: AbortSignal) => Promise<Response>,
  intakeId: string, bounded: Bounded, projectId?: string): Promise<{ decisionId: string; closureDigest: string } | undefined> {
  const read = await request(agentCall, `/api/agent/v1/intakes/${intakeId}`, undefined,
    Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), "content.intake.read");
  if (!read.ok) {
    missing("content", "the intake could not be read for the content decision",
      { intake_id: intakeId, status: read.status });
    return undefined;
  }
  const intake = await read.json() as Intake;
  const digest = closureDigest(intake);
  // The idempotency key is BUILT by the shared helper, not spelled out here: the
  // frozen contract allows at most 64 characters, and the key this round used to
  // build (`nl011-v2-host-content-<43 char intake id>-<13 digit stamp>`) was 79 —
  // so the validator refused the decision with INVALID_REQUEST before the Host ever
  // looked at it. The helper derives the key from the closure instead of the clock,
  // so it is bounded by construction and a retry is a recall.
  const relayed = await request(agentCall, "/api/agent/v1/content-decisions",
    contentDecisionBody({
      intakeId: intake.intake_id, intakeVersion: intake.version, inputDigest: digest,
      projectId: projectId ?? null,
    }),
    Math.min(REQUEST_BUDGET_MS, Math.max(1, bounded.remainingMs)), "content.decision.relay");
  if (!relayed.ok) {
    missing("content", "the content decision was refused", {
      intake_id: intakeId, status: relayed.status, body: (await relayed.text()).slice(0, 400),
    });
    return undefined;
  }
  const decision = await relayed.json() as { decision_id: string; input_digest: string };
  timeline.mark("content.decision.relayed", {
    intake_id: intakeId, decision_id: decision.decision_id, input_digest: decision.input_digest,
  });
  return { decisionId: decision.decision_id, closureDigest: decision.input_digest };
}

/**
 * The project_creation producer, over its real v2 entry.
 *
 * The intake, the brief confirmation and the creation are three real requests; the
 * creation answers with a job receipt.
 */
async function createProject(call: Call, bounded: Bounded, stamp: number, tag: string):
Promise<{ project_id: string; job_id: string; intakeId: string } | undefined> {
  const intake = creationIntake(stamp, tag);
  const saved = await callBounded(call, "/api/agent/v1/intakes", intake, bounded, `intake.put.${tag}`);
  if (saved.status !== 200) {
    missing("creation", `the intake of project ${tag} was refused`,
      { status: saved.status, body: (await saved.text()).slice(0, 400) });
    return undefined;
  }
  const created = await saved.json() as { intake_id: string; version: number; brief_sha256: string };
  timeline.mark("creation.intake.accepted", { tag, intake_id: created.intake_id });
  const confirmed = await callBounded(call, `/api/agent/v1/intakes/${created.intake_id}/decision`, {
    meta: {
      idempotency_key: boundedIdempotencyKey("confirm", `confirm|${stamp}|${tag}|${created.intake_id}`),
      correlation_id: `nl011-v2-host-creation-${tag}`,
    },
    intake_version: created.version, brief_sha256: created.brief_sha256, choice: "confirm_brief",
  }, bounded, `intake.confirm.${tag}`);
  if (confirmed.status !== 200) {
    missing("creation", `the brief confirmation of project ${tag} was refused`,
      { status: confirmed.status, body: (await confirmed.text()).slice(0, 400) });
    return undefined;
  }
  const decision = await confirmed.json() as { decision_id: string };
  const creation = await callBounded(call, "/api/agent/v1/projects", {
    meta: {
      idempotency_key: boundedIdempotencyKey("create", `create|${stamp}|${tag}|${created.intake_id}`),
      correlation_id: `nl011-v2-host-creation-${tag}`,
    },
    intake_id: created.intake_id, intake_version: created.version, decision_id: decision.decision_id,
  }, bounded, `project.create.${tag}`);
  if (creation.status !== 202) {
    missing("creation", `the creation of project ${tag} was refused`,
      { status: creation.status, body: (await creation.text()).slice(0, 400) });
    return undefined;
  }
  const job = await creation.json() as JobReceipt;
  timeline.mark("creation.enqueued", { tag, job_id: job.job_id, project_id: job.project_id });
  return { project_id: job.project_id, job_id: job.job_id, intakeId: created.intake_id };
}

/** The created_task producer, over its real v2 entry. */
async function postDraftTask(call: Call, bounded: Bounded, inputs: AcceptanceInputs, projectId: string,
  facts: ProjectFacts, tag: string): Promise<{ job_id: string } | undefined> {
  const leg = legSignal(bounded);
  const authorized = await prepareAuthorizedRun(call, projectId, tag, {
    intakeDecisionId: facts.decisionId, inputDigest: facts.closureDigest,
    inputRefs: facts.inputRefs, styleRef: facts.styleRef, templateId: "local-short-film",
    correlationId: `nl011-v2-host-${tag}`,
    signal: leg.signal,
  });
  if (authorized.run === undefined) {
    leg.release();
    missing("task", `the run of ${tag} could not be prepared and authorized`, authorized.refusal);
    return undefined;
  }
  const context = await readContext(call, projectId, leg.signal);
  if (context === undefined) {
    leg.release();
    missing("task", `the context of ${tag} could not be read`);
    return undefined;
  }
  const body = draftTaskBody({
    projectId, context, authorized: authorized.run, inputRefs: facts.inputRefs,
    closureDigest: facts.closureDigest,
    idempotencyKey: boundedIdempotencyKey("task", `task|${tag}|${Date.now()}|${projectId}`),
    correlationId: `nl011-v2-host-${tag}`,
  });
  const accepted = await callBounded(call, `/api/agent/v1/projects/${projectId}/tasks`, body, bounded, `task.post.${tag}`);
  leg.release();
  if (accepted.status !== 202) {
    missing("task", `the task ${tag} was refused`,
      { status: accepted.status, body: (await accepted.text()).slice(0, 400) });
    return undefined;
  }
  const job = await accepted.json() as JobReceipt;
  timeline.mark("task.enqueued", { tag, job_id: job.job_id });
  return { job_id: job.job_id };
}

/**
 * The preview job the Host's own preview worker enqueued from the SOURCE_ONLY of the
 * round's OWN task.
 *
 * The read is a POLL, not a single shot: the preview worker enqueues the preview job
 * on its own cadence, after the draft task settled, so a single read could miss it
 * and the round would report a missing producer that the Host had in fact produced.
 * The poll is bounded twice over — by its own budget and by the round's deadline —
 * and a preview job that never appeared is recorded as a missing prerequisite.
 *
 * The poll waits for ONE state only: the round's own task has its source and the preview
 * of that source has not been enqueued yet. The other states are not waited out, because
 * waiting cannot change them: more than one source, a source of another project, and a
 * ledger that cannot be read are all facts about the ledger, not about the clock. A read
 * that failed is retried inside the budget, but it is REMEMBERED: if the budget runs out
 * while the last read failed, the round reports the failed read and not the absence of a
 * preview, because those are two different facts.
 */
async function findPreviewJob(dbPath: string, bounded: Bounded, anchor: PreviewAnchor,
  budgetMs: number): Promise<PreviewSelection> {
  const until = Math.min(Date.now() + budgetMs, bounded.deadline);
  let last: PreviewSelection = { status: "pending", reason: "no_source_yet" };
  while (Date.now() < until) {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const selection = selectPreviewForTask(db, anchor);
      if (selection.status === "selected") {
        timeline.mark("preview.job.enqueued", {
          job_id: selection.job_id, project_id: anchor.project_id, task_job_id: anchor.task_job_id,
        });
        return selection;
      }
      if (selection.status === "refused") return selection;
      last = selection;
    } finally { db.close(); }
    await new Promise((done) => setTimeout(done, 250));
  }
  return last;
}

/**
 * The fourth producer: the comparison replay and the materialization, called on the Host's
 * own services, inside the test process.
 *
 * The target proof is not asserted by this script, it is proved by the Host: the target is
 * resolved as an activated project, the migration record and its plan are read from the
 * ledger, and the recorded comparison is read through the Host's comparison authority. A
 * fact that does not hold stops the leg and is written down.
 */
async function runMaterializeProducer(host: NarralensHost, bounded: Bounded, inputs: AcceptanceInputs):
Promise<{ job_id: string; materialization_id: string; comparison_id: string; proposal_id: string } | undefined> {
  const target = inputs.target_project_id;
  let view;
  try {
    view = await bounded.run("target.resolve", host.projectResolver.resolveActivated(target));
  } catch (error) {
    missing("materialize", "the target does not resolve as an activated project", {
      target_project_id: target, error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
  const migration = host.revisions.migrations.get(view.migration_id);
  const plan = host.revisions.migrations.plan(view.migration_id);
  if (migration === undefined || plan === undefined) {
    missing("materialize", "the target has no migration record or no stored plan",
      { migration_id: view.migration_id });
    return undefined;
  }
  if (migration.project_id !== inputs.source_project_id || view.migrated_from !== inputs.source_project_id) {
    missing("materialize", "the migration and the sheet disagree about the source project", {
      migration_project_id: migration.project_id, sheet_source_project_id: inputs.source_project_id,
      migrated_from: view.migrated_from,
    });
    return undefined;
  }
  let source;
  try {
    source = await bounded.run("source.comparison.read", host.comparisons.read(inputs.source_comparison_id));
  } catch (error) {
    missing("materialize", "the recorded comparison could not be read", {
      source_comparison_id: inputs.source_comparison_id,
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
  if (source.project_id !== inputs.source_project_id) {
    missing("materialize", "the recorded comparison does not belong to the source project", {
      comparison_project_id: source.project_id, source_project_id: inputs.source_project_id,
    });
    return undefined;
  }
  if (source.base_revision !== plan.source_revision) {
    missing("materialize", "the recorded comparison is older than the migration baseline", {
      comparison_base_revision: source.base_revision, migration_source_revision: plan.source_revision,
    });
    return undefined;
  }
  timeline.mark("materialize.proof", {
    migration_id: view.migration_id, source_revision: plan.source_revision,
    target_revision: view.revision, source_digest: view.source_digest, control_revision: view.control_revision,
  });

  // ---- the settled replay, on the Host's own service -----------------------------------
  const request: ComparisonReplayRequestV1 = {
    format: "narralens.comparison-replay-request@1.0",
    source_comparison_id: inputs.source_comparison_id,
    base_revision: plan.source_revision,
    idempotency_key: inputs.replay_idempotency_key,
  };
  let replay;
  try {
    replay = await bounded.run("replay", host.m5Replay.replay(target, request, "nl011-v2-host-replay"));
  } catch (error) {
    missing("materialize", "the comparison replay was refused", {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
  writeFileSync(join(EVIDENCE, "replay.json"), JSON.stringify({
    request, response: { ...replay, comparison: undefined },
  }, null, 1));
  timeline.mark("materialize.replayed", {
    comparison_id: replay.comparison_id, lineage: replay.lineage, replayed: replay.replayed,
  });

  // ---- the materialization, on the Host's own service -----------------------------------
  const comparison = await host.comparisons.read(replay.comparison_id);
  // The proposal the round materializes: the pinned one when there is one, otherwise the
  // first that CAN become a native plan. A proposal with a single segment cannot — the
  // plan builder refuses a one-clip plan by name — so taking the first proposal of the
  // comparison would prove nothing about the materialization.
  const proposal = chooseMaterializableProposal(comparison.proposals, inputs.proposal_id);
  if (proposal === undefined) {
    missing("materialize", inputs.proposal_id
      ? "the pinned proposal is not in the replayed comparison"
      : "the replayed comparison carries no proposal",
    {
      comparison_id: replay.comparison_id, pinned_proposal_id: inputs.proposal_id ?? null,
      proposals: comparison.proposals.map((entry) => entry.proposal_id),
    });
    return undefined;
  }
  if (proposal.segments.length < 2) {
    missing("materialize", "the proposal carries a single segment, and a native plan needs one clip per segment",
      {
        proposal_id: proposal.proposal_id, segments: proposal.segments.length,
        proposals: comparison.proposals.map((entry) => ({
          proposal_id: entry.proposal_id, segments: entry.segments.length,
        })),
      });
    return undefined;
  }
  const inventory = await host.assetInventory.inventory(target);
  // ONE BINDING PER SEGMENT: production's `BindingService` refuses a request whose
  // bindings do not correspond to the proposal's segments one to one. The round of
  // candidate g bound only the first segment, and the Host answered with its own reason.
  const bindings = buildSegmentBindings(proposal, inventory.assets);
  if (bindings === undefined) {
    missing("materialize", "no eligible migrated asset covers every segment", {
      proposal_id: proposal.proposal_id,
      segments: proposal.segments.map((entry) => ({
        segment_id: entry.segment_id, duration_frames: entry.duration_frames,
      })),
      assets: inventory.assets.map((entry) => ({
        asset_id: entry.asset_id, eligible: entry.eligible, duration_frames: entry.duration_frames,
      })),
    });
    return undefined;
  }
  const body = {
    format: "narralens.materialize-request@1.0" as const,
    comparison_id: replay.comparison_id,
    base_revision: view.revision,
    expected_source_digest: view.source_digest,
    control_revision: view.control_revision,
    profile: { profile_id: "wave2-proxy-720p30-v1" },
    segment_bindings: bindings,
    idempotency_key: inputs.materialize_idempotency_key,
  };
  const parsed = validateMaterializeRequest(body);
  if (!parsed.ok) {
    missing("materialize", "the materialize request does not satisfy the frozen contract",
      { errors: parsed.errors });
    return undefined;
  }
  // The same digest the closed route builds: the request's own facts, canonicalized.
  const requestDigest = createHash("sha256").update(canonicalJson({
    comparison_id: parsed.value.comparison_id,
    base_revision: parsed.value.base_revision,
    expected_source_digest: parsed.value.expected_source_digest,
    bindings: parsed.value.segment_bindings.map((entry) => ({ ...entry })),
  })).digest("hex");
  let created;
  try {
    created = await bounded.run("materialize.request", host.materialize.request({
      projectId: target,
      comparisonId: parsed.value.comparison_id,
      proposalId: proposal.proposal_id,
      baseRevision: parsed.value.base_revision,
      sourceDigest: parsed.value.expected_source_digest,
      controlRevision: parsed.value.control_revision,
      bindings: parsed.value.segment_bindings.map((entry) => ({ ...entry })),
      idempotencyKey: parsed.value.idempotency_key,
      requestDigest,
      comparison,
    }));
  } catch (error) {
    missing("materialize", "the materialization was refused", {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
  writeFileSync(join(EVIDENCE, "materialize.json"), JSON.stringify({
    body, request_digest: requestDigest, answer: created,
    inventory_sha256: inventory.inventory_sha256,
    proposal: {
      proposal_id: proposal.proposal_id,
      pinned: inputs.proposal_id ?? null,
      segments: proposal.segments.map((entry) => ({
        segment_id: entry.segment_id, duration_frames: entry.duration_frames,
      })),
      candidates: comparison.proposals.map((entry) => ({
        proposal_id: entry.proposal_id, segments: entry.segments.length,
      })),
    },
    bindings,
    binding_count: bindings.length,
    segment_count: proposal.segments.length,
  }, null, 1));
  timeline.mark("materialize.requested", {
    job_id: created.job_id, materialization_id: created.materialization_id,
  });
  return {
    job_id: created.job_id, materialization_id: created.materialization_id,
    comparison_id: replay.comparison_id, proposal_id: proposal.proposal_id,
  };
}

/**
 * The negative controls: the classic write paths must still refuse on this Host.
 *
 * The external surface is not changed by this round, so the two classic writes — the
 * comparison replay and the materialization — have to answer 403 on the v2 Host. They are
 * sent with the workbench session, the credential a real client would use.
 *
 * The limit of this control, stated so that it is not read as more than it is: it is the
 * PRODUCT's own refusal of the classic write paths (`src/host/server.ts:998`). It says
 * nothing about a v2 user being able to materialize — there is no such route, and this
 * round does not add one.
 */
/** The project's own ledger facts, for the diff the malformed-binding control shows.
 *
 *  The shape and the policy that reads it live in the verdict module: the observation
 *  carries its own validity, so a row that is missing or a count that could not be read
 *  can never be compared as "the project did not move". */
/** Why the ledger could not be observed on either side of the comparison. */
function projectObservationProblem(before: ProjectLedgerFacts, after: ProjectLedgerFacts): string | null {
  return projectLedgerObservationProblem(before) ?? projectLedgerObservationProblem(after);
}

/** What the malformed-binding control observed.
 *
 *  - `exercised` — the request was enqueued and the ASYNC worker refused it: that is the
 *    control, and the binder's own reason is the observation;
 *  - `not_enqueued` — the request was refused at the door, so nothing was enqueued and
 *    the observation is about the door, not about the binder;
 *  - `skipped` — the premise could not be established (the proposal does not have two
 *    segments, or the target has no eligible asset), so no claim is made about the
 *    product at all. A skipped control is not a failed one, and it is not a green one. */
interface MalformedBindingFacts extends VerdictMalformedBindingFacts {
  readonly proposal_id: string;
  readonly proposal_segments: readonly string[];
  readonly bindings_sent: readonly { segment_id: string; asset_id: string }[];
  readonly request_refused_at_the_door?: { readonly error: string } | undefined;
  readonly job_id?: string | undefined;
  readonly materialization_id?: string | undefined;
  readonly job_error?: string | null | undefined;
  readonly project_before?: ProjectLedgerFacts | undefined;
  readonly project_after?: ProjectLedgerFacts | undefined;
}

/**
 * The malformed-binding control: ONE binding for a TWO-segment proposal.
 *
 * The bindings of a materialization correspond to the proposal's segments one to one, and
 * production says so in its own words: a request that binds a two-segment proposal with
 * one binding is refused by the binder ("The proposal has 2 segment(s) and 1 binding(s);
 * they must correspond one to one"), and one that binds the same segment twice is refused
 * as well ("Segment … is bound more than once").
 *
 * What the control does NOT claim is that a refused request leaves no row behind: the
 * request is accepted and enqueued as designed, and the ASYNC worker is the one that
 * refuses it — so the job settles to `failed`, the materialization row goes `stale` with
 * the binding reason, and the proxy, the plan and the lineage stay empty. What the
 * control does show is that the film is not made: no proxy, no lineage, no plan, and no
 * commit of the project — its revision, its source digest and its control revision are
 * the ones it had before the request.
 */
async function runMalformedBindingNegative(host: NarralensHost, bounded: Bounded, inputs: AcceptanceInputs,
  leg: { job_id: string; materialization_id: string; comparison_id: string; proposal_id: string }):
Promise<MalformedBindingFacts> {
  const target = inputs.target_project_id;
  const before = readProjectLedgerFacts(inputs.shared_db, target);
  const comparison = await bounded.run("negative.comparison.read", host.comparisons.read(leg.comparison_id));
  const proposal = comparison.proposals.find((entry) => entry.proposal_id === leg.proposal_id);
  if (proposal === undefined) {
    const after = readProjectLedgerFacts(inputs.shared_db, target);
    return {
      status: "skipped",
      reason: "the comparison does not carry the proposal the round materialized",
      proposal_id: leg.proposal_id, proposal_segments: [], proposal_segment_count: 0, bindings_sent: [],
      job_state: null, job_terminal_reason: null, job_lease_owner: null, materialization_state: null,
      blocking_reasons: [], proxy_present: null, plan_present: null, lineage_count: null,
      project_before: before, project_after: after,
      project_unchanged: sameProjectLedger(before, after),
      project_observation_problem: projectObservationProblem(before, after),
    };
  }
  const inventory = await bounded.run("negative.inventory.read", host.assetInventory.inventory(target));
  const asset = inventory.assets.find((entry) => entry.eligible);
  const first = proposal.segments[0];
  // The premise of the control: a proposal with at least TWO segments, so that binding
  // only one of them is malformed. A proposal with one segment is not this control.
  if (proposal.segments.length < 2) {
    const after = readProjectLedgerFacts(inputs.shared_db, target);
    return {
      status: "skipped",
      reason: `the materialized proposal has ${proposal.segments.length} segment(s), so a missing binding is not malformed`,
      proposal_id: proposal.proposal_id,
      proposal_segments: proposal.segments.map((entry) => entry.segment_id),
      proposal_segment_count: proposal.segments.length,
      bindings_sent: [],
      job_state: null, job_terminal_reason: null, job_lease_owner: null, materialization_state: null,
      blocking_reasons: [], proxy_present: null, plan_present: null, lineage_count: null,
      project_before: before, project_after: after,
      project_unchanged: sameProjectLedger(before, after),
      project_observation_problem: projectObservationProblem(before, after),
    };
  }
  if (asset === undefined || first === undefined) {
    const after = readProjectLedgerFacts(inputs.shared_db, target);
    return {
      status: "skipped",
      reason: "the target has no eligible asset to bind",
      proposal_id: proposal.proposal_id,
      proposal_segments: proposal.segments.map((entry) => entry.segment_id),
      proposal_segment_count: proposal.segments.length,
      bindings_sent: [],
      job_state: null, job_terminal_reason: null, job_lease_owner: null, materialization_state: null,
      blocking_reasons: [], proxy_present: null, plan_present: null, lineage_count: null,
      project_before: before, project_after: after,
      project_unchanged: sameProjectLedger(before, after),
      project_observation_problem: projectObservationProblem(before, after),
    };
  }
  // THE MALFORMED BINDINGS: the first segment of a proposal that has two.
  const malformed = [{
    segment_id: first.segment_id,
    asset_id: asset.asset_id,
    source_start_frame: 0,
    source_end_frame_exclusive: first.duration_frames,
  }];
  const view = await bounded.run("negative.target.resolve", host.projectResolver.resolveActivated(target));
  const requestDigest = createHash("sha256").update(canonicalJson({
    comparison_id: leg.comparison_id, base_revision: view.revision,
    expected_source_digest: view.source_digest, bindings: malformed,
  })).digest("hex");
  let created;
  try {
    created = await bounded.run("negative.materialize.request", host.materialize.request({
      projectId: target, comparisonId: leg.comparison_id, proposalId: proposal.proposal_id,
      baseRevision: view.revision, sourceDigest: view.source_digest, controlRevision: view.control_revision,
      bindings: malformed,
      idempotencyKey: boundedIdempotencyKey("negative-binding",
        `negative-binding|${Date.now()}|${target}`),
      requestDigest, comparison,
    }));
  } catch (error) {
    // Refused at the door: no job and no materialization row were created. The facts
    // before and after are still compared, because "nothing was enqueued" is a claim
    // about the ledger and not about the binder.
    const after = readProjectLedgerFacts(inputs.shared_db, target);
    return {
      status: "not_enqueued",
      reason: error instanceof Error ? error.message : String(error),
      proposal_id: proposal.proposal_id,
      proposal_segments: proposal.segments.map((entry) => entry.segment_id),
      proposal_segment_count: proposal.segments.length,
      bindings_sent: malformed.map((entry) => ({ segment_id: entry.segment_id, asset_id: entry.asset_id })),
      request_refused_at_the_door: { error: error instanceof Error ? error.message : String(error) },
      job_state: null, job_terminal_reason: null, job_lease_owner: null, materialization_state: null,
      blocking_reasons: [], proxy_present: null, plan_present: null, lineage_count: null,
      project_before: before, project_after: after, project_unchanged: sameProjectLedger(before, after),
      project_observation_problem: projectObservationProblem(before, after),
    };
  }
  // The worker settles it. The row and the event are left in place: a refused request is
  // evidence, and evidence that is cleaned up is not evidence.
  await waitForLedgerJob(inputs.shared_db, bounded, created.job_id, "negative.materialize", 180_000);
  const job = readJobSettlement(inputs.shared_db, created.job_id);
  let materialization;
  try {
    materialization = await bounded.run("negative.materialize.read",
      host.materialize.read(created.materialization_id));
  } catch (error) {
    materialization = undefined;
  }
  const after = readProjectLedgerFacts(inputs.shared_db, target);
  return {
    status: "exercised",
    reason: materialization?.blocking_reasons?.[0] ?? job?.terminal_reason ?? "the worker settled the job",
    proposal_id: proposal.proposal_id,
    proposal_segments: proposal.segments.map((entry) => entry.segment_id),
    proposal_segment_count: proposal.segments.length,
    bindings_sent: malformed.map((entry) => ({ segment_id: entry.segment_id, asset_id: entry.asset_id })),
    job_id: created.job_id,
    materialization_id: created.materialization_id,
    job_state: job?.state ?? "unknown",
    job_terminal_reason: job?.terminal_reason ?? null,
    job_error: job?.error_json ?? null,
    job_lease_owner: job?.lease_owner ?? null,
    materialization_state: materialization?.state ?? "unknown",
    blocking_reasons: materialization?.blocking_reasons ?? [],
    proxy_present: materialization === undefined ? null
      : materialization.proxy !== null && materialization.proxy !== undefined,
    plan_present: materialization === undefined ? null
      : materialization.native_plan !== null && materialization.native_plan !== undefined,
    lineage_count: materialization?.lineage.length ?? 0,
    project_before: before,
    project_after: after,
    project_unchanged: sameProjectLedger(before, after),
    project_observation_problem: projectObservationProblem(before, after),
  };
}

/** The project's own facts, before and after, are compared by the verdict module
 *  (`sameProjectLedger`): the film is not made when the project moved — another
 *  revision, another source, another control revision, a new transaction or a new
 *  snapshot — and a ledger that could not be observed is not an unchanged project. */

async function runNegativeControls(call: Call, bounded: Bounded, inputs: AcceptanceInputs):
Promise<{ name: string; ok: boolean; status: number; body: string }[]> {
  const target = inputs.target_project_id;
  const replay = await callBounded(call, `/api/migration/v1/projects/${target}/comparisons/replay`, {
    format: "narralens.comparison-replay-request@1.0",
    source_comparison_id: inputs.source_comparison_id,
    base_revision: 0,
    idempotency_key: boundedIdempotencyKey("control-replay", `control-replay|${Date.now()}|${target}`),
  }, bounded, "control.replay");
  const materialize = await callBounded(call, `/api/migration/v1/projects/${target}/proposals/control/materialize`, {
    comparison_id: inputs.source_comparison_id,
    base_revision: 0,
    expected_source_digest: "0".repeat(64),
    control_revision: 0,
    segment_bindings: [{
      segment_id: "control", asset_id: "control", source_start_frame: 0, source_end_frame_exclusive: 1,
    }],
    idempotency_key: boundedIdempotencyKey("control-materialize", `control-materialize|${Date.now()}|${target}`),
  }, bounded, "control.materialize");
  const controls = [
    { name: "classic-replay-write-refused", response: replay },
    { name: "classic-materialize-write-refused", response: materialize },
  ];
  return await Promise.all(controls.map(async (control) => ({
    name: control.name,
    ok: control.response.status === 403,
    status: control.response.status,
    body: (await control.response.text()).slice(0, 400),
  })));
}

/** A caller for the agent channel: a bearer credential and no cookie at all. The scoped
 *  auth refuses a request that carries both. The optional signal cancels the request. */
function agentCaller(origin: string, token: string):
(path: string, body?: unknown, signal?: AbortSignal) => Promise<Response> {
  return (path, body, signal) => fetch(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Origin: origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal === undefined ? {} : { signal }),
  });
}

if (!EXECUTE) {
  const { inputs, errors } = readInputs();
  if (inputs === undefined) {
    console.error("The acceptance input sheet is not usable:");
    for (const error of errors) console.error(`  ${error}`);
    console.log(plan(undefined, [], { path: "", ok: false, detail: "no sheet" }));
    process.exitCode = 2;
  } else {
    const shim = resolveRunnerShim(inputs);
    void preflight(inputs, shim).then((checks) => {
      console.log(plan(inputs, checks, shim));
      console.log("");
      const staticFailures = checks.filter((check) => check.stage === "static" && !check.ok);
      if (staticFailures.length > 0) {
        console.error(`the static preflight has ${staticFailures.length} failure(s): the plan is not sound.`);
        process.exitCode = 2;
        return;
      }
      const executeFailures = checks.filter((check) => check.stage === "execute" && !check.ok);
      if (executeFailures.length > 0) {
        console.error(`the round would be refused by ${executeFailures.length} execute check(s); they are listed above.`);
      }
      const verdict = judgePreflight(checks, false);
      if (!verdict.ok) {
        console.error(`the plan is not sound: ${verdict.reasons.join("; ")}`);
        process.exitCode = 2;
        return;
      }
      console.log("NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.");
    });
  }
} else {
  process.exitCode = await main();
}
