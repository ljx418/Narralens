import {registeredExecutionPlanMatches} from '../creative/execution-profile.js';
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { MigrationStore } from "./migration-store.js";
import { prepareStartupConnection, withStartupTransaction } from "./sqlite-startup-seam.js";
import { JOB_TABLE_DDL, migrateJobKind } from "./job-kind-migration.js";
import { TERMINAL_JOB_STATES } from "../job-defaults.js";
import type { ApiError, AssetImportResponse, EditResponse, JobEvent, JobState } from "../../contracts/types.js";
import type { ControlledWriteFailureResponseV1, ControlledWriteResponseV1 } from "../../contracts/wave2-types.js";
import { HttpError } from "../api-error.js";
import {
  PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES, proposalComparisonFromReceipt,
} from "../proposal-comparison-receipt.js";
import { verifyOrInsertProjectionFact } from "../adoption/adoption-store.js";
import { assertPreparedAdoptionPlan, preparedAdoptionPlanDigest, samePreparedReviewEffect, preparedReviewPlanCanRebase, type PreparedAdoptionPlanV1,
  isCreatedSourceApplyTransaction, type CommitPreparedCreatedSourceInput, type CreatedSourceCommitScope } from "../agent-driven/created-source-ports.js";
import type { Applied, ReviewPackage } from "../../contracts/agent-driven-types.js";
import { validateAgentDefinition } from "../../contracts/agent-driven-validator.js";
import { canonicalDigest, canonicalJson } from "../creative/digest.js";
import { ProductSqliteRepository } from "../agent-driven/product-sqlite-repository.js";
import { OperationIdempotencyStore } from "./operation-idempotency-store.js";
import {
  assertMediaCapacity, mediaCapacityConflict, mediaCapacityDeclaration,
  isSqliteBusyError, MATERIALIZATION_CONSUMABLE_STATES, MEDIA_ADMISSION_DEFAULT_CAPACITY, MEDIA_RESOURCE_KINDS,
  PREVIEW_CONSUMABLE_RUN_STATES, PREVIEW_CONSUMABLE_STEP_IDS, PREVIEW_RESEARCH_STEP_ID,
  researchProfileEnabled,
  RESEARCH_TEMPLATE_ID,
  type MediaAdmissionFaultPoint, type MediaAdmissionOutcome, type MediaCapacityDeclaration, type MediaProducer,
} from "../media-admission.js";
import { snapshotIdFor } from "./snapshot-store.js";
import { computeCreatedImpactHash, type CreatedImpactSpecV1 } from "../agent-driven/created-source-impact-store.js";
import { CreatedSourceAdoptionStore } from "../agent-driven/created-source-adoption-store.js";
import { assertCreatedPublicationForCommit } from "../agent-driven/created-source-publisher.js";
import { ProjectCreationStore, validateCreatedSourceFact, type CreatedSourceFact } from './project-creation-store.js';
import { creativeInputClosure } from '../creative/creative-closure.js';
import { guardExecution, readGuardFacts, readNarrowEffectFacts } from '../creative/execution-guard.js';
import { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import { createTrustedCallerContext } from '../creative/trusted-context.js';

/* ── the created-source commit scope ───────────────────────────────────────────────────── */

/**
 * The live state of one created-source commit scope.
 *
 * The scope is a capability, and a capability is identified by identity rather than by
 * shape: the entry lives in a module-private map, so an object that merely has the
 * right fields is not a scope. It is bound to the store that opened it, to the exact
 * connection that opened it, and to the project and transaction of the commit.
 */
interface CreatedSourceScopeEntry {
  readonly owner: RevisionStore;
  readonly db: DatabaseSync;
  readonly project_id: string;
  readonly transaction_id: string;
  live: boolean;
  poisoned: boolean;
  fault: unknown;
}

/**
 * The live scopes of this process.
 *
 * Module-private on purpose. A shared module that could open a scope would be a shared
 * module anybody could open one in, and a scope that authorises joining a transaction
 * is not something a request may carry.
 */
function decodeCreatedCommitReplay(value: unknown): Applied {
  if (!value || typeof value !== 'object' || !('format' in value) || value.format !== 'agent.idempotency@1'
    || !('response' in value)) throw new Error('CREATED_COMMIT_REPLAY_ENVELOPE_INVALID');
  return validateAgentDefinition<Applied>('Applied', value.response);
}

const liveCreatedSourceScopes = new WeakMap<object, CreatedSourceScopeEntry>();

class CreatedSourceScope implements CreatedSourceCommitScope {
  readonly #entry: CreatedSourceScopeEntry;

  constructor(entry: CreatedSourceScopeEntry) {
    this.#entry = entry;
    Object.freeze(this);
  }

  get project_id(): string { return this.#entry.project_id; }

  get transaction_id(): string { return this.#entry.transaction_id; }

  /**
   * Records that the joined work failed.
   *
   * The failure is remembered rather than only thrown, so the outer transaction rolls
   * back even when a caller swallows the error and carries on.
   */
  poison(error: unknown): void {
    this.#entry.poisoned = true;
    this.#entry.fault = error;
  }

  get poisoned(): boolean { return this.#entry.poisoned; }
}

/**
 * The repository's validation of a commit scope.
 *
 * Three things have to hold, and all three are about identity: the scope was opened by
 * this exact store, it is bound to this exact connection, and it is still live. A scope
 * from another store, a scope from another database and a scope whose transaction has
 * already ended are all refused, and so is an object that only looks like one.
 */
export function isLiveCreatedSourceCommitScope(
  scope: unknown,
  owner: RevisionStore,
  db: DatabaseSync,
): boolean {
  if (typeof scope !== "object" || scope === null) return false;
  const entry = liveCreatedSourceScopes.get(scope);
  if (entry === undefined) return false;
  return entry.live && entry.owner === owner && entry.db === db;
}

/** Abort the real owning transaction after a rejected join, including a cross-store
 * join. Never invoke a caller-controlled poison method on an untrusted object. */
export function poisonLiveCreatedSourceCommitScope(scope:unknown,error:unknown):void {
  if(!scope||typeof scope!=='object')return;
  const entry=liveCreatedSourceScopes.get(scope);
  if(entry?.live){entry.poisoned=true;entry.fault=error;}
}


export type JournalState = "prepared" | "source_validated" | "metadata_committed" | "aborted" | "compensated" | "attention";

export interface JournalRecord {
  transaction_id: string;
  project_id: string;
  correlation_id: string;
  state: JournalState;
  request_json: string;
  request_hash: string;
  base_revision: number;
  authoring_id: string;
  before_fit: string;
  target_fit: string;
  source_before: string;
  run_before: string;
  narration_before: string;
  semantic_before: string;
  source_path: string;
  source_expected: string;
  studio_revision_before: number;
  compensation_attempt: number;
  manifest_sha?: string;
}

export type ProjectTransactionState =
  "received" | "preconditions_checked" | "staged" | "validated" | "prepared" | "committed"
  | "aborted" | "recovering" | "attention";

export type ProjectTransactionKind = "edit" | "asset_import" | "lock" | "history" | "snapshot_publish";

export interface ProjectTransactionRow {
  transaction_id: string; project_id: string; state: ProjectTransactionState; kind: ProjectTransactionKind;
  correlation_id: string; request_json: string; request_hash: string; base_revision: number;
  source_digest_before: string; source_digest_after: string; snapshot_id: string;
  error_code: string; terminal_reason: string; created_at: string; updated_at: string;
}

export type BeginTransactionInput = Pick<ProjectTransactionRow,
  "transaction_id" | "project_id" | "kind" | "correlation_id" | "request_json" | "request_hash" | "base_revision">
  & { createdAt?: Date | undefined };

export interface JobRow {
  job_id: string; project_id: string; kind: string; payload_digest: string; state: JobState;
  lease_owner: string | null; lease_expires_at: number | null; attempt: number; max_attempts: number;
  cost_status: "unknown" | "known";
  proposal_id: string | null; comparison_id: string | null; error_json: string | null;
  quarantined_artifact_json: string | null; quarantined_receipt_json: string | null;
  created_at: string; updated_at: string; terminal_reason: string;
}

export interface JobEventRecord {
  event_id: number; job_id: string; seq: number; type: JobState; at: string;
  message?: string; proposal_id?: string; comparison_id?: string; error?: { code: string; message: string };
}

function jobRow(row: Record<string, unknown>): JobRow {
  return {
    job_id: String(row.job_id), project_id: String(row.project_id), kind: String(row.kind),
    payload_digest: String(row.payload_digest), state: String(row.state) as JobState,
    lease_owner: row.lease_owner === null || row.lease_owner === undefined ? null : String(row.lease_owner),
    lease_expires_at: row.lease_expires_at === null || row.lease_expires_at === undefined ? null : Number(row.lease_expires_at),
    attempt: Number(row.attempt), max_attempts: Number(row.max_attempts),
    cost_status: String(row.cost_status) as "unknown" | "known",
    proposal_id: row.proposal_id === null || row.proposal_id === undefined ? null : String(row.proposal_id),
    comparison_id: row.comparison_id === null || row.comparison_id === undefined ? null : String(row.comparison_id),
    error_json: row.error_json === null || row.error_json === undefined ? null : String(row.error_json),
    quarantined_artifact_json: row.quarantined_artifact_json === null || row.quarantined_artifact_json === undefined
      ? null : String(row.quarantined_artifact_json),
    quarantined_receipt_json: row.quarantined_receipt_json === null || row.quarantined_receipt_json === undefined
      ? null : String(row.quarantined_receipt_json),
    created_at: String(row.created_at), updated_at: String(row.updated_at),
    terminal_reason: String(row.terminal_reason ?? ""),
  };
}

export interface EngineLockRecord {
  lock_id: string; project_id: string; lock_type: string; scope: string; target_id: string;
  start_frame: number; end_frame_exclusive: number; owner: string; reason: string;
  control_revision: number; active: boolean;
  /** When the lock was taken. M5's public lock carries it; the Wave 2 read model did not. */
  created_at: string;
}

function engineLock(row: Record<string, unknown>): EngineLockRecord {
  return {
    lock_id: String(row.lock_id), project_id: String(row.project_id), lock_type: String(row.lock_type),
    scope: String(row.scope), target_id: String(row.target_id ?? ""),
    start_frame: Number(row.start_frame), end_frame_exclusive: Number(row.end_frame_exclusive),
    owner: String(row.owner ?? ""), reason: String(row.reason ?? ""),
    control_revision: Number(row.control_revision), active: Boolean(row.active),
    created_at: String(row.created_at ?? ""),
  };
}

export interface EngineBindingRecord {
  project_id: string; engine: string; engine_upstream_sha: string;
  binding_version: number; created_at: string; migrated_from: string | null;
}

export interface AdoptionLedgerRow {
  asset_id: string; migration_id: string; source_project_id: string;
  source_manifest_sha256: string; source_path: string; target_path: string;
  source_sha256: string; target_sha256: string; duration_frames: number;
  media_type: string; source_json: string; license_json: string;
}

export interface AdoptionProjectionFactInput {
  migration_id: string; engine_upstream_sha: string; roots_json: string;
  subtitles_json: string; frame_count: number;
}

const FORWARD = ["preconditions_checked", "staged", "validated", "prepared", "committed"] as const;
const ABORTABLE = ["received", "preconditions_checked", "staged", "validated", "prepared"] as const;
const RECOVERABLE_FROM = ["received", "preconditions_checked", "staged"] as const;

const TRANSITION_KEYS: readonly string[] = [
  ...FORWARD.map((to, index): string => `${index === 0 ? "received" : FORWARD[index - 1]}->${to}`),
  ...ABORTABLE.flatMap((from): string[] => [`${from}->aborted`, `${from}->attention`]),
];

/** Every legal predecessor/successor pair. Nothing outside this map may be written. */
export const ALLOWED_TRANSITIONS: Readonly<Record<string, true>> = Object.freeze(
  Object.fromEntries(TRANSITION_KEYS.map((key): [string, true] => [key, true])));

const JOURNAL_COLUMNS = {
  edit_journal: ["transaction_id", "project_id", "correlation_id", "state", "request_json", "request_hash",
    "base_revision", "authoring_id", "before_fit", "target_fit", "source_before", "run_before",
    "narration_before", "semantic_before", "source_path", "source_expected", "studio_revision_before",
    "compensation_attempt", "manifest_sha", "error_code", "created_at", "updated_at"],
  asset_import_journal: ["transaction_id", "project_id", "correlation_id", "idempotency_key", "request_hash",
    "state", "asset_id", "bytes_sha", "manifest_before_sha", "manifest_after_sha", "manifest_before_json",
    "manifest_after_json", "bytes_created", "response_status", "response_json", "error_code", "created_at", "updated_at"],
} as const;

function projectTransaction(row: Record<string, unknown>): ProjectTransactionRow {
  return {
    transaction_id: String(row.transaction_id), project_id: String(row.project_id),
    state: String(row.state) as ProjectTransactionState, kind: String(row.kind) as ProjectTransactionKind,
    correlation_id: String(row.correlation_id ?? ""), request_json: String(row.request_json ?? ""),
    request_hash: String(row.request_hash ?? ""), base_revision: Number(row.base_revision ?? 0),
    source_digest_before: String(row.source_digest_before ?? ""),
    source_digest_after: String(row.source_digest_after ?? ""),
    snapshot_id: String(row.snapshot_id ?? ""), error_code: String(row.error_code ?? ""),
    terminal_reason: String(row.terminal_reason ?? ""),
    created_at: String(row.created_at), updated_at: String(row.updated_at),
  };
}

export type AssetImportJournalState = "prepared" | "bytes_installed" | "manifest_published"
  | "committed" | "aborted" | "compensated" | "attention";

export interface AssetImportJournalRecord {
  transaction_id: string;
  project_id: string;
  correlation_id: string;
  idempotency_key: string;
  request_hash: string;
  state: AssetImportJournalState;
  asset_id: string;
  bytes_sha: string;
  manifest_before_sha: string;
  manifest_after_sha: string;
  manifest_before_json: string;
  manifest_after_json: string;
  bytes_created: boolean;
  response_status?: number;
  response_json?: string;
  error_code?: string;
}

export class RevisionStore {
  readonly #db: DatabaseSync;
  /** The path this store was opened on; `":memory:"` for an in-memory database. */
  readonly databasePath: string;
  /** M2.3 migration facts live in this same database, never a second one. */
  readonly migrations: MigrationStore;
  /**
   * NL-011-A4 · the one local-media budget of this database.
   *
   * The budget belongs to the database, not to a job store: every producer of a Host —
   * including the ones that build their own `PersistentJobStore` over the same
   * connection — reads it from here, so they cannot drift apart. A call may lower it for
   * one claim; it may never raise it.
   *
   * NL-011-A8 · the value is the one the database record holds, not one this process
   * decided: the record is the authority and the claim transaction reads it again, so an
   * adjustment that another process made is the one that applies.
   */
  #mediaCapacity: number;
  /**
   * NL-011-A8 · what this connection said about the budget when it was opened.
   *
   * A declaration is only compared with the record when there is one: a connection that
   * said nothing uses the value of the database and is never a configuration mistake.
   */
  readonly #mediaCapacityDeclaration: MediaCapacityDeclaration;
  /**
   * NL-011-A4 · whether this database's Host may execute research production.
   *
   * The research profile is a Host capability. A research job that no instance of this
   * Host can execute must not take the head of the global media queue, where it would
   * block every other producer.
   */
  readonly #mediaResearchEnabled: boolean;

  constructor(path = ":memory:", options: {
    /**
     * NL-011-A8 · what this connection declares about the budget.
     *
     * It is a declaration, not an override: a database that already holds a budget keeps
     * it, and a declaration that contradicts it is refused at start-up. A connection that
     * declares nothing uses the value of the database.
     */
    readonly mediaCapacity?: number;
    /** Overrides the Host's research profile capability. */
    readonly mediaResearchEnabled?: boolean;
  } = {}) {
    // NL-011-A9T: the pure validation happens BEFORE the database is opened. A
    // declaration that cannot be used is refused while there is still nothing on disk:
    // opening the file first would create it, and a refusal after that would leave the
    // handle of the connection it opened behind. The file and the descriptor are side
    // effects of a start-up that was refused — they are not evidence of a Host.
    this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);
    this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();
    this.#db = new DatabaseSync(path);
    // The path this store was opened on, so a composition can derive its own storage from
    // the database it actually uses rather than from a constructor parameter that the
    // production entry point may not pass. The M4B staging root depends on that: deriving
    // it from a parameter production leaves unset gave every boot a fresh directory, and the
    // crash sweep could never reclaim anything.
    this.databasePath = path;
    // NL-011-A8: the declaration is settled before anything is written, so an unusable
    // number is refused before the database is touched at all. NL-011-A9T moved that
    // settlement in front of the connection, so it happens before anything exists.
    // NL-011-A9 · the start-up seam. Everything the schema needs may take a lock, so
    // the bounded busy timeout is configured FIRST: a connection that configures it last
    // has no protection while its first CREATE TABLE runs, and that is exactly the
    // window in which two processes cold-starting the same file collide. A start-up that
    // fails closes the connection it opened, so a refused start-up leaves no handle
    // behind on the database file.
    let initialized: { readonly migrations: MigrationStore; readonly mediaCapacity: number };
    try {
      initialized = this.#initializeSchema();
    } catch (error) {
      try { this.#db.close(); } catch { /* the database is already gone */ }
      throw error;
    }
    this.migrations = initialized.migrations;
    this.#mediaCapacity = initialized.mediaCapacity;
  }

  /**
   * The schema of this database, and the budget it settles.
   *
   * Everything in here may take a lock, so it runs behind the start-up seam: the bounded
   * busy timeout is already configured, and the journal mode has been made. The order
   * inside is the order of the facts — the tables first, the budget last, because the
   * budget of an old database is read from the history those tables carry.
   */
  #initializeSchema(): { readonly migrations: MigrationStore; readonly mediaCapacity: number } {
    prepareStartupConnection(this.#db);
    // NL-011-A9T: the schema is ONE write transaction. The check for a missing column and
    // the statement that adds it are one decision, and the write lock is what makes it
    // one: two processes that cold-start the same file must not both see a missing
    // column and both add it. The two statements that follow the schema each open a
    // transaction of their own — the job-kind migration and the first initialization of
    // the budget — so they run after this one has been closed, and no transaction is ever
    // nested inside another.
    const migrations = withStartupTransaction(this.#db, () => {
      const store = new MigrationStore(this.#db);
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS project_state (
          project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,
          attention INTEGER NOT NULL DEFAULT 0,
          source_digest TEXT NOT NULL DEFAULT '',
          source_digest_observed TEXT NOT NULL DEFAULT '',
          source_digest_detected_at TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL,
          -- NL-011-A9T: the two columns an old database may not have are part of the
          -- definition from now on, so a FRESH database needs no ALTER at all. Only a
          -- database that predates them reaches the ALTER path — and that path runs under
          -- the write lock, so two processes cannot both add the same column.
          attention_reason TEXT NOT NULL DEFAULT '',
          control_revision INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS edit_journal (
          transaction_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, correlation_id TEXT NOT NULL,
          state TEXT NOT NULL, request_json TEXT NOT NULL, request_hash TEXT NOT NULL,
          base_revision INTEGER NOT NULL, authoring_id TEXT NOT NULL, before_fit TEXT NOT NULL,
          target_fit TEXT NOT NULL, source_before TEXT NOT NULL, run_before TEXT NOT NULL,
          narration_before TEXT NOT NULL, semantic_before TEXT NOT NULL, source_path TEXT NOT NULL,
          source_expected TEXT NOT NULL, studio_revision_before INTEGER NOT NULL,
          compensation_attempt INTEGER NOT NULL DEFAULT 0, manifest_sha TEXT NOT NULL DEFAULT '', error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS edit_idempotency (
          project_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL,
          response_json TEXT NOT NULL, PRIMARY KEY(project_id, idempotency_key)
        );
        CREATE TABLE IF NOT EXISTS revision_event (
          project_id TEXT NOT NULL, revision INTEGER NOT NULL, transaction_id TEXT NOT NULL,
          changed INTEGER NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL,
          PRIMARY KEY(project_id, revision, transaction_id)
        );
        CREATE TABLE IF NOT EXISTS asset_import_journal (
          transaction_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, correlation_id TEXT NOT NULL,
          idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL, state TEXT NOT NULL,
          asset_id TEXT NOT NULL, bytes_sha TEXT NOT NULL, manifest_before_sha TEXT NOT NULL,
          manifest_after_sha TEXT NOT NULL, manifest_before_json TEXT NOT NULL, manifest_after_json TEXT NOT NULL,
          bytes_created INTEGER NOT NULL DEFAULT 0, response_status INTEGER, response_json TEXT,
          error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          UNIQUE(project_id, idempotency_key)
        );
        CREATE TABLE IF NOT EXISTS host_identity (
          id INTEGER PRIMARY KEY CHECK (id = 1), actor_uuid TEXT NOT NULL, created_at TEXT NOT NULL
        );
        -- NL-011-A8: the one local-media budget of this database. One row, always id 1:
        -- the budget belongs to the database, so every producer that opens this file reads
        -- the same one. The source column says how the value got there (which declaration,
        -- or the trusted adjustment), the actor column says who adjusted it.
        CREATE TABLE IF NOT EXISTS host_media_budget (
          id INTEGER PRIMARY KEY CHECK (id = 1), capacity INTEGER NOT NULL, source TEXT NOT NULL,
          actor TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
        );
      `);
      this.#addMissingColumns();
      // M2.2 durable layer. One database, no second revision scale, no second timeline.
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS project_transaction (
          transaction_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, state TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('edit','asset_import','lock','history','snapshot_publish')),
          correlation_id TEXT NOT NULL DEFAULT '', request_json TEXT NOT NULL DEFAULT '{}',
          request_hash TEXT NOT NULL DEFAULT '', base_revision INTEGER NOT NULL DEFAULT 0,
          source_digest_before TEXT NOT NULL DEFAULT '', source_digest_after TEXT NOT NULL DEFAULT '',
          snapshot_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
          terminal_reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS project_transaction_by_project
          ON project_transaction (project_id, created_at);
        CREATE TABLE IF NOT EXISTS snapshot (
          snapshot_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, source_digest TEXT NOT NULL,
          engine TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS active_commit (
          project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, snapshot_id TEXT NOT NULL,
          source_digest TEXT NOT NULL, engine TEXT NOT NULL, transaction_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS project_lock (
          lock_id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
          lock_type TEXT NOT NULL CHECK (lock_type IN ('visual','narration','duration')),
          scope TEXT NOT NULL CHECK (scope IN ('project','shot')),
          target_id TEXT NOT NULL DEFAULT '', start_frame INTEGER NOT NULL DEFAULT 0,
          end_frame_exclusive INTEGER NOT NULL DEFAULT 0, owner TEXT NOT NULL DEFAULT '',
          reason TEXT NOT NULL DEFAULT '', control_revision INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS project_lock_by_project ON project_lock (project_id, active);
        -- The job definition is shared with the forward migration, so a fresh database and a
        -- migrated one cannot drift apart: error_json is carried here so GET /api/jobs/:id
        -- keeps the error the legacy in-memory store returned.
        ${JOB_TABLE_DDL.replace("CREATE TABLE job (", "CREATE TABLE IF NOT EXISTS job (")};
        CREATE TABLE IF NOT EXISTS job_event (
          event_id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, seq INTEGER NOT NULL,
          type TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL,
          UNIQUE (job_id, seq)
        );
        CREATE TABLE IF NOT EXISTS outbox (
          event_id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, project_id TEXT NOT NULL DEFAULT '',
          payload_json TEXT NOT NULL, created_at TEXT NOT NULL, delivered_at TEXT,
          attempts INTEGER NOT NULL DEFAULT 0, terminal_reason TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS outbox_delivery (
          event_id INTEGER NOT NULL, consumer TEXT NOT NULL, delivered_at TEXT NOT NULL,
          PRIMARY KEY (event_id, consumer)
        );
        -- M2.1 put this in its own file; M2.2 folds it into the one database.
        CREATE TABLE IF NOT EXISTS engine_binding (
          project_id TEXT PRIMARY KEY, engine TEXT NOT NULL CHECK (engine IN ('hypit','openfilm')),
          engine_upstream_sha TEXT NOT NULL, binding_version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL, migrated_from TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS engine_binding_single_active
          ON engine_binding (project_id) WHERE project_id IS NOT NULL;
      `);
      return store;
    });
    // W2.0's one permitted table migration runs *after* the tables exist, so a brand-new
    // database is already at version 2 by construction and a legacy one is migrated in
    // place. Running it before creation is what left fresh databases on the old CHECK.
    // It throws rather than repairing itself if a recorded migration cannot be verified.
    // It runs OUTSIDE the start-up transaction: it opens a transaction of its own, and a
    // transaction inside a transaction is refused by SQLite.
    migrateJobKind(this.#db, this.databasePath);
    // NL-011-A8: the budget of this database is settled last, so it can read the history
    // an old database carries and so a second process that opens the same file at the
    // same time finds one record instead of two.
    const mediaCapacity = this.#initializeMediaBudget(this.#mediaCapacityDeclaration);
    return { migrations, mediaCapacity };
  }

  /**
   * The columns an old database may not have.
   *
   * NL-011-A9T: this runs inside the start-up transaction, so the check and the `ALTER`
   * that follows it are one decision. A process that finds the column already there
   * does not add it again, and a process that adds it does so while it holds the write
   * lock — so two processes that cold-start the same old file cannot both add the same
   * column and one of them fail with "duplicate column name".
   *
   * The check compares the names as SQLite reports them, and the statement that acts on
   * the answer is the same statement it always was. Nothing here swallows an error: a
   * column that cannot be added is raised as it was raised before.
   */
  #addMissingColumns(): void {
    const columns = this.#db.prepare("PRAGMA table_info(edit_journal)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "manifest_sha")) {
      this.#db.exec("ALTER TABLE edit_journal ADD COLUMN manifest_sha TEXT NOT NULL DEFAULT ''");
    }
    const stateColumns = this.#db.prepare("PRAGMA table_info(project_state)").all() as Array<{ name: string }>;
    // Text columns and the counter are added separately: control_revision takes part in
    // comparisons, so it must be INTEGER and must never be stored as TEXT (M2.2 plan §2).
    for (const column of ["source_digest", "source_digest_observed", "source_digest_detected_at",
      "attention_reason"]) {
      if (!stateColumns.some((existing) => existing.name === column)) {
        this.#db.exec(`ALTER TABLE project_state ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
      }
    }
    if (!stateColumns.some((existing) => existing.name === "control_revision")) {
      this.#db.exec("ALTER TABLE project_state ADD COLUMN control_revision INTEGER NOT NULL DEFAULT 0");
    }
  }

  /**
   * The local-media budget of this database.
   *
   * Every producer of a Host reads it from the database, so a producer that builds its own
   * job store over the same connection cannot quietly run with a different budget.
   *
   * NL-011-A8: this is the value the database record holds, not one this process decided.
   * A claim reads the record again inside its own transaction, so an adjustment another
   * process made applies to the next claim even while this value is still the old one.
   */
  get mediaCapacity(): number { return this.#mediaCapacity; }

  /**
   * NL-011-A8 · the trusted adjustment of this database's local-media budget.
   *
   * This is the only way to change the budget of a database that already holds one. It
   * is a method of the store and nothing else: there is no HTTP route, no CLI command and
   * no environment variable that reaches it, so the amount cannot be changed by a request
   * that arrives from outside the Host.
   *
   * What it does, and what it deliberately does not do:
   *
   * - It writes the one record. Nothing else is touched: a downgrade never cancels,
   *   preempts or takes back a job that is already running, and an upgrade never starts
   *   one. The work that is running keeps running.
   * - It refuses a budget it cannot use: a number that is not a positive integer is a
   *   configuration mistake, not a value to be rounded into something that looks
   *   deliberate.
   * - It takes effect for the claims that follow the update. The claim reads the record
   *   inside its own transaction, so the next claim after the adjustment is committed
   *   sees the new budget — and no claim before it does.
   */
  setMediaBudget(capacity: number, options: { readonly actor?: string } = {}):
    { readonly previous: number; readonly current: number } {
    const value = assertMediaCapacity(capacity);
    const adjusted = this.atomic(() => {
      const previous = this.#readMediaBudget() ?? MEDIA_ADMISSION_DEFAULT_CAPACITY;
      this.#db.prepare(`INSERT INTO host_media_budget(id,capacity,source,actor,updated_at)
        VALUES(1,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET capacity=excluded.capacity, source=excluded.source,
          actor=excluded.actor, updated_at=excluded.updated_at`)
        .run(value, "trusted_adjustment", options.actor ?? "", new Date().toISOString());
      return { previous, current: value };
    });
    this.#mediaCapacity = adjusted.current;
    return adjusted;
  }

  /**
   * NL-011-A9 · the start-up criterion of an explicit declaration, on the current record.
   *
   * A Host that is given an already open store must judge its explicit declaration
   * (the `mediaCapacity` option) by the row the database holds NOW — not by the value
   * this connection cached when it was opened, and not by the value another connection
   * may have written since. The getter `mediaCapacity` is such a cached value: a
   * connection that was opened at capacity 2 keeps reporting 2 after another
   * connection of the same file has adjusted the budget to 1, and judging the
   * declaration by that cached value refuses a declaration of 1 as a contradiction of
   * a budget of 2 that no longer exists, and accepts a declaration of 2 that the
   * database no longer holds.
   *
   * So the criterion lives here, in the store, where the row is read: the same method
   * serves a store that opens the database itself and a store that was handed in. A
   * declaration of nothing is never a contradiction: the database's own budget is
   * used then.
   */
  assertMediaCapacityDeclaration(capacity: number | undefined): void {
    if (capacity === undefined) return;
    const value = assertMediaCapacity(capacity);
    const persisted = this.#readMediaBudget() ?? MEDIA_ADMISSION_DEFAULT_CAPACITY;
    if (persisted !== value) throw mediaCapacityConflict(value, persisted, "option");
  }

  /** Whether this database's Host may execute research production. */
  get mediaResearchEnabled(): boolean { return this.#mediaResearchEnabled; }

  /**
   * Composes a store over *this* connection.
   *
   * Wave 2 adds stores that must live in the same database. Handing out the handle rather
   * than letting each store open its own is what keeps "one SQLite, one revision scale"
   * true by construction instead of by review; `tests/wave2` asserts that no other
   * production module constructs a `DatabaseSync`.
   */
  compose<T>(factory: (db: DatabaseSync) => T): T { return factory(this.#db); }

  atomic<T>(operation: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /**
   * Runs `work` inside this store's own transaction and hands it the live scope of that
   * transaction.
   *
   * The scope exists only for the synchronous call it was opened for. It is bound to
   * this store, to this connection and to the project and transaction named here, and it
   * stops being live the moment the transaction ends — so a scope that is kept and used
   * later authorises nothing.
   *
   * A failure inside the joined work is remembered on the scope as well as thrown, so a
   * caller that swallows the error still cannot commit a half-written transaction.
   */
  #withCreatedSourceCommitScope<T>(
    projectId: string,
    transactionId: string,
    work: (scope: CreatedSourceCommitScope) => T,
  ): T {
    return this.atomic(() => {
      const entry: CreatedSourceScopeEntry = {
        owner: this,
        db: this.#db,
        project_id: projectId,
        transaction_id: transactionId,
        live: true,
        poisoned: false,
        fault: undefined,
      };
      const scope = new CreatedSourceScope(entry);
      liveCreatedSourceScopes.set(scope, entry);
      try {
        const result = work(scope);
        if (result && typeof (result as { then?: unknown }).then === "function") {
          void Promise.resolve(result).catch(() => {});
          throw new Error("CREATED_COMMIT_ASYNC_SCOPE_REJECTED");
        }
        if (entry.poisoned) throw entry.fault;
        return result;
      } finally {
        entry.live = false;
        liveCreatedSourceScopes.delete(scope);
      }
    });
  }

  /** The closed created-source commit. No caller receives a transaction capability. */
  commitPreparedCreatedSource(input: CommitPreparedCreatedSourceInput): Applied {
    const keys = ['project_id', 'transaction_id', 'impact_id', 'approval_id', 'prepared_source_id',
      'execution', 'idempotency_key', 'request_digest', 'publication_proof'].sort();
    if (!input || typeof input !== 'object' || Object.keys(input).sort().join(',') !== keys.join(','))
      throw new Error('CREATED_COMMIT_INPUT_REJECTED');
    validateAgentDefinition('ExecutionBinding', input.execution);
    if (!/^[a-f0-9]{64}$/.test(input.request_digest) || !input.idempotency_key)
      throw new Error('CREATED_COMMIT_INPUT_REJECTED');
    const repo = new ProductSqliteRepository(this);
    const commands = new OperationIdempotencyStore(this.#db);
    const now = new Date(), seconds = Math.floor(now.getTime() / 1000);
    let at = now.toISOString();
    const operation = 'agent.v1:change.apply';
    return this.#withCreatedSourceCommitScope(input.project_id, input.transaction_id, scope => {
      function fail(message: string): never { throw new Error(`CREATED_COMMIT_${message}`); }
      const same = (a: unknown, b: unknown): boolean => canonicalDigest(a) === canonicalDigest(b);
      const row = (sql: string, ...values: SQLInputValue[]): Record<string, unknown> => {
        const found = this.#db.prepare(sql).get(...values);
        if (!found) return fail('FACT_MISSING');
        return found;
      };
      const remembered = commands.recall(input.project_id, operation, input.idempotency_key);
      if (remembered) {
        commands.assertSameRequest(remembered, input.request_digest, operation, input.project_id);
        if (remembered.transaction_id !== input.transaction_id) fail('REPLAY_TRANSACTION_MISMATCH');
        const committed = this.projectTransaction(input.transaction_id);
        if (!committed || committed.state !== 'committed' || committed.project_id !== input.project_id)
          fail('REPLAY_NOT_COMMITTED');
        const envelope: unknown = JSON.parse(remembered.response_json);
        const response = decodeCreatedCommitReplay(envelope);
        if (response.project_id !== input.project_id || response.transaction_id !== input.transaction_id
          || response.snapshot_id !== committed.snapshot_id || response.source_digest !== committed.source_digest_after)
          fail('REPLAY_RESPONSE_MISMATCH');
        return { ...response, replayed: true };
      }
      const transaction = this.projectTransaction(input.transaction_id);
      if (!transaction || !isCreatedSourceApplyTransaction(transaction) || transaction.project_id !== input.project_id || transaction.state !== 'prepared'
        || transaction.request_hash !== input.request_digest) fail('TRANSACTION_MISMATCH');
      const adoption = row('SELECT * FROM created_adoption_fact WHERE transaction_id=?', input.transaction_id);
      if (adoption.project_id !== input.project_id || adoption.impact_id !== input.impact_id
        || adoption.approval_id !== input.approval_id || adoption.prepared_source_id !== input.prepared_source_id
        || !same(JSON.parse(String(adoption.execution_json)), input.execution)) fail('ADOPTION_MISMATCH');
      const impactRow = row('SELECT * FROM impact WHERE impact_id=?', input.impact_id);
      const planRow = row('SELECT * FROM created_impact_fact WHERE impact_id=?', input.impact_id);
      const plan = assertPreparedAdoptionPlan(JSON.parse(String(planRow.plan_json)) as PreparedAdoptionPlanV1);
      const digest = preparedAdoptionPlanDigest(plan);
      const impact = JSON.parse(String(impactRow.canonical_json)) as CreatedImpactSpecV1;
      if (computeCreatedImpactHash(impact) !== impactRow.impact_hash || impact.project_id !== input.project_id
        || impact.operation !== 'adopt_prepared_source' || impact.materialization_id !== input.prepared_source_id
        || impact.native_plan_sha256 !== digest || impactRow.project_id !== input.project_id
        || impactRow.operation !== 'adopt_prepared_source' || impactRow.reference_id !== input.prepared_source_id
        || impactRow.state !== 'active' || Date.parse(String(impactRow.expires_at)) <= now.getTime()
        || impact.expires_at !== plan.expires_at || impactRow.expires_at !== plan.expires_at
        || digest !== planRow.plan_sha256 || digest !== adoption.plan_sha256 || digest !== adoption.facts_digest
        || planRow.prepared_source_id !== input.prepared_source_id || plan.project_id !== input.project_id
        || plan.materialization_id !== input.prepared_source_id || !same(plan.producer_execution, input.execution)
        || plan.base_revision !== transaction.base_revision || plan.base_source_digest !== adoption.original_source_digest
        || plan.target_source_digest !== adoption.target_source_digest || plan.target_snapshot_id !== adoption.expected_snapshot_id
        || snapshotIdFor(input.project_id, plan.target_source_digest) !== plan.target_snapshot_id
        || !same(plan.files, JSON.parse(String(adoption.target_closure_json)))) fail('PLAN_MISMATCH');
      const state = row('SELECT * FROM project_state WHERE project_id=?', input.project_id);
      const active = this.activeCommit(input.project_id);
      if (!active || active.engine !== 'openfilm' || active.revision !== plan.base_revision
        || active.source_digest !== plan.base_source_digest || Number(state.revision) !== plan.base_revision
        || state.source_digest !== plan.base_source_digest || Number(state.control_revision) !== plan.control_revision
        || Number(state.attention) !== 0) fail('BASE_MOVED');
      const pending = this.#db.prepare("SELECT transaction_id FROM project_transaction WHERE project_id=? AND transaction_id<>? AND state IN ('prepared','recovering','attention') LIMIT 1")
        .get(input.project_id, input.transaction_id);
      if (pending) fail('OTHER_TRANSACTION_PENDING');
      const prepared = row('SELECT * FROM created_prepared_source WHERE prepared_source_id=?', input.prepared_source_id);
      if (prepared.project_id !== input.project_id || prepared.fact_digest !== plan.prepared_fact_digest
        || Number(prepared.base_revision) !== plan.base_revision || prepared.source_digest !== plan.base_source_digest
        || !same(JSON.parse(String(prepared.execution_json)), input.execution)
        || !same(JSON.parse(String(prepared.files_json)), plan.files)
        || !same(JSON.parse(String(prepared.roots_json)), plan.roots)
        || prepared.rights_digest !== impact.rights_digest || prepared.rights_digest !== impactRow.rights_digest) fail('PREPARED_MAPPING_MISMATCH');
      // The publisher owns this opaque proof and rechecks actual backup, complete target,
      // durable snapshot and current selection synchronously. No callback comes from input.
      const publication = assertCreatedPublicationForCommit(input.publication_proof, this, {
        project_id: input.project_id, transaction_id: input.transaction_id,
        prepared_source_id: input.prepared_source_id, target_snapshot_id: plan.target_snapshot_id,
        original_source_digest: plan.base_source_digest, published_source_digest: plan.target_source_digest,
        selection_version: plan.selection_version,
      });
      return repo.joinCreatedSourceCommit(scope, tx => {
        const execution = input.execution;
        const run = tx.get('run', { project_id: input.project_id, run_id: execution.run_id });
        const grant = tx.get('execution_grant', { project_id: input.project_id, run_id: execution.run_id, grant_id: execution.authorization_id });
        const approval = tx.get('approval', { project_id: input.project_id, run_id: execution.run_id, approval_id: input.approval_id });
        const stepKey = { project_id: input.project_id, run_id: execution.run_id, plan_version: 1 as const, step_id: execution.step_id, attempt: execution.attempt };
        const step = tx.get('step_attempt', stepKey);
        const fixed = tx.get('plan_version',{project_id:input.project_id,run_id:execution.run_id,plan_version:1});
        if(!fixed||fixed.input_digest!==execution.input_digest||fixed.run_scope_digest!==execution.run_scope_digest
          ||!registeredExecutionPlanMatches(fixed.plan_json,run?.scope_json)) fail('FIXED_PLAN_CHANGED');
        const currentAttempt = tx.list('step_attempt', {project_id:input.project_id,run_id:execution.run_id,step_id:execution.step_id})
          .reduce((highest, entry) => Math.max(highest, entry.attempt), 0);
        if (!run || !grant || !approval || !step || !['ready','running','waiting_user'].includes(run.state)
          || run.current_plan_version !== 1 || run.run_scope_digest !== execution.run_scope_digest
          || canonicalDigest(run.scope_json) !== execution.run_scope_digest
          || grant.state !== 'active' || grant.run_scope_digest !== execution.run_scope_digest
          || grant.allow_paid !== 0 || grant.allow_external !== 0 || !run.scope_json.allowed_actions.includes('change.apply')
          || run.scope_json.project_id !== input.project_id || run.scope_json.run_id !== execution.run_id
          || run.scope_json.input_digest !== execution.input_digest || run.scope_json.allow_paid
          || run.scope_json.allow_external_write || run.scope_json.allow_runtime_mutation
          || grant.grant_id !== step.grant_id || step.job_id !== prepared.job_id || step.input_digest !== execution.input_digest
          || step.run_scope_digest !== execution.run_scope_digest || currentAttempt !== execution.attempt
          || !['running','waiting_user'].includes(step.state)) fail('EXECUTION_STALE');
        if (approval.state !== 'active' || approval.expires_at <= seconds || approval.impact_id !== input.impact_id
          || approval.base_revision !== plan.base_revision || approval.control_revision !== plan.control_revision
          || approval.facts_digest !== digest || approval.run_scope_digest !== execution.run_scope_digest
          || approval.plan_version !== execution.plan_version || approval.step_id !== execution.step_id
          || approval.attempt !== execution.attempt || approval.input_digest !== execution.input_digest
          || approval.action_digest !== digest || approval.consumed_transaction_id !== null) fail('APPROVAL_STALE');
        const confirmation = tx.get('trusted_confirmation', {project_id:input.project_id,run_id:execution.run_id,confirmation_id:approval.confirmation_id});
        const grantConfirmation = tx.get('trusted_confirmation', {project_id:input.project_id,run_id:execution.run_id,confirmation_id:grant.confirmation_id});
        const authorization = tx.get('prepared_authorization', {transaction_id:input.transaction_id});
        if (!confirmation || !grantConfirmation || confirmation.channel !== 'trusted_ui'
          || confirmation.purpose !== 'change.approve' || confirmation.expires_at <= seconds
          || confirmation.action_digest !== approval.action_digest || confirmation.input_digest !== execution.input_digest
          || confirmation.authenticated_actor !== grant.principal_id || confirmation.issued_at > seconds
          || grantConfirmation.issued_at > seconds || grantConfirmation.action_digest !== execution.run_scope_digest
          || grantConfirmation.purpose !== 'run.authorize' || grantConfirmation.channel !== 'trusted_ui'
          || grantConfirmation.expires_at !== grant.expires_at || grantConfirmation.issued_at >= grantConfirmation.expires_at
          || grantConfirmation.input_digest !== execution.input_digest
          || grantConfirmation.authenticated_actor !== grant.principal_id || !authorization
          || authorization.project_id !== input.project_id || authorization.run_id !== execution.run_id
          || authorization.approval_id !== input.approval_id || authorization.facts_digest !== digest) fail('CONFIRMATION_STALE');
        if (!confirmation.review_id) fail('REVIEW_MISSING');
        const review = tx.get('review_request', {project_id:input.project_id,run_id:execution.run_id,review_id:confirmation.review_id});
        if (!review || review.state !== 'accepted' || review.input_digest !== execution.input_digest
          || review.run_scope_digest !== execution.run_scope_digest) fail('REVIEW_STALE');
        const bound = row('SELECT * FROM created_prepared_source_package WHERE prepared_source_id=?', input.prepared_source_id);
        if (bound.package_id !== review.artifact_id || Number(bound.package_version) !== review.artifact_version) fail('PACKAGE_MISMATCH');
        const packageArtifact = tx.get('artifact_version', {project_id:input.project_id,artifact_id:review.artifact_id,version:review.artifact_version});
        if (!packageArtifact || packageArtifact.content_digest !== review.package_digest || canonicalDigest(packageArtifact.content_json)!==review.package_digest) fail('PACKAGE_STALE');
        const pkg=validateAgentDefinition<ReviewPackage>('ReviewPackage',packageArtifact.content_json);
        if(pkg.project_id!==input.project_id||pkg.run_id!==execution.run_id||pkg.package_id!==review.artifact_id
          ||pkg.version!==review.artifact_version||pkg.input_digest!==execution.input_digest
          ||!pkg.impact||pkg.impact.materialization_id!==input.prepared_source_id) fail('PACKAGE_IMPACT_MISMATCH');
        if(pkg.impact!.impact_id===input.impact_id){
          if(pkg.impact!.plan_sha256!==digest)fail('PACKAGE_IMPACT_MISMATCH');
        }else{
          // The review media remains immutable. Only a newly and explicitly approved
          // equivalent whole-project plan may replace its expired preparation plan.
          const oldRow=row('SELECT * FROM created_impact_fact WHERE impact_id=?',pkg.impact!.impact_id);
          const oldPlan=assertPreparedAdoptionPlan(JSON.parse(String(oldRow.plan_json)) as PreparedAdoptionPlanV1);
          if(preparedAdoptionPlanDigest(oldPlan)!==pkg.impact!.plan_sha256
            ||!preparedReviewPlanCanRebase(oldPlan,plan,confirmation.issued_at))fail('PACKAGE_IMPACT_MISMATCH');
        }
        // Full-project source replacement affects all three lock dimensions. Refuse an
        // active relevant lock; actual consumers remain explicitly in the immutable plan.
        if (this.activeLocks(input.project_id).some(lock => lock.active)) fail('TARGET_LOCKED');
        assertCreatedPublicationForCommit(input.publication_proof, this, {
          project_id:input.project_id,transaction_id:input.transaction_id,prepared_source_id:input.prepared_source_id,
          target_snapshot_id:plan.target_snapshot_id,original_source_digest:plan.base_source_digest,
          published_source_digest:plan.target_source_digest,selection_version:plan.selection_version,
        });
        // Disk/FD verification and BEGIN IMMEDIATE can cross an expiry. The final
        // decision uses a fresh Host clock after the last synchronous world check.
        const assertLiveAuthority = (clock: Date): void => {
          const seconds=Math.floor(clock.getTime()/1000);
          if(!Number.isFinite(clock.getTime())||clock.getTime()>=Date.parse(impact.expires_at)
            ||clock.getTime()>=Date.parse(plan.expires_at)||seconds>=approval.expires_at
            ||seconds>=confirmation.expires_at||seconds<confirmation.issued_at
            ||seconds<grantConfirmation.issued_at)fail('AUTHORITY_EXPIRED_AT_COMMIT');
        };
        assertLiveAuthority(new Date());
        // Re-read the current intake, including question/answer heads, inside the
        // same final transaction. A published source or approval never freezes the
        // user's ability to change the brief, nor grants permission to ignore it.
        const creation = new ProjectCreationStore(this).forProject(input.project_id);
        if (!creation || creation.state !== 'committed') fail('CREATION_MISSING');
        const intakeHead = tx.get('intake_head', {intake_id:creation.request.intake_id});
        if (!intakeHead || canonicalDigest(creativeInputClosure(tx,creation.request.intake_id,intakeHead.current_version))!==execution.input_digest)
          fail('CREATIVE_INPUT_CHANGED');
        // Closure traversal can itself cross expiry; the common guard must see
        // the current clock too, rather than the pre-traversal authorization time.
        assertLiveAuthority(new Date());
        const guardFacts=readGuardFacts(tx,input.project_id,execution,grant.principal_id,Math.floor(Date.now()/1000));
        const narrow=readNarrowEffectFacts(tx,{project_id:input.project_id,run_id:execution.run_id,
          package_id:review.review_id,approval_id:input.approval_id,impact_id:input.impact_id},id=>{
            const current=this.#db.prepare('SELECT state FROM impact WHERE impact_id=? AND project_id=?').get(id,input.project_id);
            return current?.state==='active'?'active':undefined;
          });
        guardExecution(execution,{kind:'approved_prepared_adoption',package_id:review.review_id,
          impact_id:input.impact_id,approval_id:input.approval_id},{...guardFacts,narrow});
        // The common gate also traverses durable rows. Linearize consumption only
        // after ALL validation, with one last fresh clock immediately before CAS.
        const commitNow=new Date();assertLiveAuthority(commitNow);
        at=commitNow.toISOString();
        const changed = this.#db.prepare("UPDATE project_state SET revision=revision+1,source_digest=?,updated_at=? WHERE project_id=? AND revision=? AND source_digest=? AND CAST(control_revision AS INTEGER)=? AND attention=0")
          .run(plan.target_source_digest,at,input.project_id,plan.base_revision,plan.base_source_digest,plan.control_revision);
        if (Number(changed.changes)!==1) fail('PROJECT_CAS');
        tx.put('approval',{project_id:input.project_id,run_id:execution.run_id,approval_id:input.approval_id},
          {...approval,state:'consumed',consumed_transaction_id:input.transaction_id});
        if (Number(this.#db.prepare("UPDATE impact SET state='consumed',updated_at=? WHERE impact_id=? AND project_id=? AND state='active' AND impact_hash=?")
          .run(at,input.impact_id,input.project_id,impactRow.impact_hash as string).changes)!==1) fail('IMPACT_CAS');
        const snapshot = this.snapshotRow(plan.target_snapshot_id);
        if (snapshot && (snapshot.project_id!==input.project_id || snapshot.source_digest!==plan.target_source_digest || snapshot.engine!=='openfilm')) fail('SNAPSHOT_CONFLICT');
        if (!snapshot) this.#db.prepare("INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at) VALUES(?,?,?,'openfilm',?)")
          .run(plan.target_snapshot_id,input.project_id,plan.target_source_digest,at);
        const geometryText=canonicalJson(publication.geometry), geometryDigest=canonicalDigest(publication.geometry);
        const oldGeometry=this.#db.prepare('SELECT fact_json,fact_sha256 FROM created_source_fact WHERE project_id=? AND snapshot_id=?').get(input.project_id,plan.target_snapshot_id);
        if (oldGeometry && (oldGeometry.fact_sha256!==geometryDigest || oldGeometry.fact_json!==geometryText)) fail('GEOMETRY_CONFLICT');
        if (!oldGeometry) this.#db.prepare('INSERT INTO created_source_fact(project_id,snapshot_id,fact_json,fact_sha256) VALUES(?,?,?,?)')
          .run(input.project_id,plan.target_snapshot_id,geometryText,geometryDigest);
        const provenance = new CreatedSourceAdoptionStore(this);
        provenance.insertOrVerifySourceFact({fact:{format:'narralens.created-source-fact@1',project_id:input.project_id,
          transaction_id:input.transaction_id,prepared_source_id:input.prepared_source_id,impact_id:input.impact_id,
          approval_id:input.approval_id,snapshot_id:plan.target_snapshot_id,source_digest:plan.target_source_digest,
          plan_sha256:digest,facts_digest:digest,revision:plan.base_revision+1,execution,created_at:at},now:commitNow});
        this.#db.prepare("INSERT INTO active_commit(project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at) VALUES(?,?,?,?,'openfilm',?,?) ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision,snapshot_id=excluded.snapshot_id,source_digest=excluded.source_digest,engine=excluded.engine,transaction_id=excluded.transaction_id,created_at=excluded.created_at")
          .run(input.project_id,plan.base_revision+1,plan.target_snapshot_id,plan.target_source_digest,input.transaction_id,at);
        // Advance the existing attempt/checkpoint/event projection together using
        // its original writer, never a second manual workflow state machine.
        new FixedWorkflowService({repository:repo}).recordStepAttemptInTransaction(tx,{
          project_id:input.project_id,run_id:execution.run_id,plan_version:1,step_id:execution.step_id,
          attempt:execution.attempt,grant_id:grant.grant_id,input_digest:execution.input_digest,
          state:'succeeded',job_id:step.job_id,observed_at:at,
        },createTrustedCallerContext({principal_id:grant.principal_id,channel:'authenticated',
          source:'driver_relay',session_ref:grantConfirmation.session_ref}));
        new FixedWorkflowService({repository:repo}).recordSourceAdoptionInScope(tx,{project_id:input.project_id,execution,
          approval_id:input.approval_id,transaction_id:input.transaction_id,snapshot_id:plan.target_snapshot_id},
          createTrustedCallerContext({principal_id:grant.principal_id,channel:'authenticated',source:'driver_relay',session_ref:grantConfirmation.session_ref}));
        const response: Applied = {project_id:input.project_id,transaction_id:input.transaction_id,project_revision:plan.base_revision+1,
          snapshot_id:plan.target_snapshot_id,source_digest:plan.target_source_digest,replayed:false};
        // Same shared command authority and envelope as every Agent operation.
        commands.record({projectId:input.project_id,operationKind:operation,idempotencyKey:input.idempotency_key,requestDigest:input.request_digest,transactionId:input.transaction_id,now:commitNow,
          response:{format:'agent.idempotency@1',receipt:{operation:'change.apply',idempotency_key:input.idempotency_key,request_digest:input.request_digest,principal_id:grant.principal_id,project_id:input.project_id,correlation_id:transaction.correlation_id},response}});
        this.enqueueOutbox('project.committed',input.project_id,JSON.stringify({project_id:input.project_id,transaction_id:input.transaction_id,revision:response.project_revision,snapshot_id:response.snapshot_id}),commitNow);
        this.transition(input.transaction_id,'prepared','committed',{snapshot_id:plan.target_snapshot_id,source_digest_after:plan.target_source_digest},commitNow);
        return response;
      });
    });
  }

  // ── M2.2: one authoritative transaction machine, predecessor-checked everywhere ───────

  /**
   * The only place `project_transaction.state` is written. The predecessor is part of the
   * WHERE clause, so a racing or stale writer cannot both succeed and no caller can write a
   * state without naming where it came from (M2.2 plan §3).
   */
  transition(transactionId: string, from: ProjectTransactionState, to: ProjectTransactionState,
    patch: Partial<Pick<ProjectTransactionRow, "error_code" | "terminal_reason" | "snapshot_id"
      | "source_digest_before" | "source_digest_after">> = {}, now = new Date()): ProjectTransactionRow {
    if (ALLOWED_TRANSITIONS[`${from}->${to}`] !== true) throw new Error(`INVALID_TRANSITION:${from}->${to}`);
    const at = now.toISOString();
    // Only named columns are written: a stage that does not mention one must not blank a
    // value an earlier stage recorded.
    const named = Object.entries(patch).filter(([, value]) => value !== undefined);
    const assignments = ["state=?", ...named.map(([column]) => `${column}=?`), "updated_at=?"];
    this.#db.prepare(`UPDATE project_transaction SET ${assignments.join(",")}
      WHERE transaction_id=? AND state=?`)
      .run(to, ...named.map(([, value]) => value as SQLInputValue), at, transactionId, from);
    const changed = Number((this.#db.prepare("SELECT changes() AS n").get() as { n: number }).n);
    if (changed !== 1) throw new Error(`INVALID_TRANSITION:${from}->${to}`);
    return this.projectTransaction(transactionId)!;
  }

  /** The only writer of `recovering`; online `transition()` cannot reach it. */
  markRecovering(transactionId: string, terminalReason = "CRASH_RECOVERY_REQUIRED", now = new Date()): ProjectTransactionRow {
    this.#db.prepare(`UPDATE project_transaction SET state='recovering', terminal_reason=?, updated_at=?
      WHERE transaction_id=? AND state IN (${RECOVERABLE_FROM.map((state) => `'${state}'`).join(",")})`)
      .run(terminalReason, now.toISOString(), transactionId);
    const changed = Number((this.#db.prepare("SELECT changes() AS n").get() as { n: number }).n);
    if (changed !== 1) throw new Error("INVALID_TRANSITION:->recovering");
    return this.projectTransaction(transactionId)!;
  }

  beginTransaction(row: BeginTransactionInput): ProjectTransactionRow {
    const at = (row.createdAt ?? new Date()).toISOString();
    this.#db.prepare(`INSERT INTO project_transaction(
      transaction_id, project_id, state, kind, correlation_id, request_json, request_hash, base_revision,
      source_digest_before, source_digest_after, snapshot_id, error_code, terminal_reason, created_at, updated_at)
      VALUES(?,?,'received',?,?,?,?,?,'','','','','',?,?)`)
      .run(row.transaction_id, row.project_id, row.kind, row.correlation_id, row.request_json,
        row.request_hash, row.base_revision, at, at);
    return this.projectTransaction(row.transaction_id)!;
  }

  projectTransaction(transactionId: string): ProjectTransactionRow | undefined {
    const row = this.#db.prepare("SELECT * FROM project_transaction WHERE transaction_id=?").get(transactionId);
    return row === undefined ? undefined : projectTransaction(row as Record<string, unknown>);
  }

  projectTransactions(projectId: string): ProjectTransactionRow[] {
    return (this.#db.prepare("SELECT * FROM project_transaction WHERE project_id=? ORDER BY created_at")
      .all(projectId) as Array<Record<string, unknown>>).map(projectTransaction);
  }

  /** Called only by the `preconditions_checked` phase, inside its transaction. */
  openJournal(table: "edit_journal" | "asset_import_journal", values: readonly SQLInputValue[]): void {
    if (table !== "edit_journal" && table !== "asset_import_journal") throw new Error(`JOURNAL_TABLE_UNKNOWN:${table}`);
    const placeholders = values.map(() => "?").join(",");
    this.#db.prepare(`INSERT OR IGNORE INTO ${table} (${JOURNAL_COLUMNS[table].join(",")}) VALUES(${placeholders})`).run(...values);
  }

  /**
   * Advance a journal state with an explicit predecessor predicate. `from` may be a list
   * because existing code legitimately reaches some states from more than one predecessor —
   * notably the no-change edit, which commits straight from `prepared`.
   */
  advanceJournal(table: "edit_journal" | "asset_import_journal", id: string, from: readonly string[], to: string,
    patch: Readonly<Record<string, string | number | null | undefined>> = {}, now = new Date()): void {
    if (table !== "edit_journal" && table !== "asset_import_journal") throw new Error(`JOURNAL_TABLE_UNKNOWN:${table}`);
    const columns = Object.keys(patch);
    const assignments = ["state=?", ...columns.map((column) => `${column}=?`), "updated_at=?"];
    const placeholders = from.map(() => "?").join(",");
    this.#db.prepare(`UPDATE ${table} SET ${assignments.join(",")} WHERE transaction_id=? AND state IN (${placeholders})`)
      .run(to, ...columns.map((column) => patch[column] ?? ""), now.toISOString(), id, ...from);
    const changed = Number((this.#db.prepare("SELECT changes() AS n").get() as { n: number }).n);
    if (changed !== 1) throw new Error(`INVALID_JOURNAL_TRANSITION:${table}:${from.join("|")}->${to}`);
  }

  /**
   * The single attention predicate, shared by `state()` and the request gate so the two can
   * never disagree about whether a project is writable (M2.2 plan §8).
   */
  recoveryGate(projectId: string, initialRevision: number,
    ignoredTransactionIds?: string | readonly string[]): boolean {
    void initialRevision;
    const row = this.#db.prepare("SELECT attention FROM project_state WHERE project_id=?").get(projectId) as { attention?: number } | undefined;
    const ignored = ignoredTransactionIds === undefined
      ? [] : (typeof ignoredTransactionIds === "string" ? [ignoredTransactionIds] : [...ignoredTransactionIds]);
    return Boolean(row?.attention) || this.#projectHasPending(projectId, ignored);
  }

  attentionReason(projectId: string): string {
    const row = this.#db.prepare("SELECT attention_reason FROM project_state WHERE project_id=?").get(projectId) as { attention_reason?: string } | undefined;
    const reason = row?.attention_reason ?? "";
    return reason === "" ? "UNKNOWN" : reason;
  }

  controlRevision(projectId: string, initialRevision: number): number {
    this.ensureProject(projectId, initialRevision);
    const row = this.#db.prepare("SELECT control_revision FROM project_state WHERE project_id=?").get(projectId) as { control_revision?: string };
    return Number(row.control_revision ?? 0);
  }

  bumpControlRevision(projectId: string, initialRevision: number, now = new Date()): number {
    this.ensureProject(projectId, initialRevision);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare("UPDATE project_state SET control_revision=CAST(control_revision AS INTEGER)+1, updated_at=? WHERE project_id=?")
        .run(now.toISOString(), projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
    return this.controlRevision(projectId, initialRevision);
  }

  // ── commit pointer, outbox, leases and recovery queries (M2.2 §4/§6/§7/§8) ───────────

  /**
   * The one commit. Revision, the active commit record, the idempotency entry and the
   * outbox row move together; anything that fails rolls the whole thing back, so a reader
   * can never see a revision whose pointer was not published.
   */
  commitWithPointer(input: {
    transactionId: string; projectId: string; revision: number; snapshotId: string;
    sourceDigestAfter: string; engine: string; idempotencyKey: string; requestHash: string; response: EditResponse;
    outboxTopic: string; outboxPayload: string; now?: Date;
  }): void {
    const now = input.now ?? new Date();
    const at = now.toISOString();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare(`UPDATE project_state SET revision=?, source_digest=?,
        source_digest_observed='', source_digest_detected_at='', updated_at=? WHERE project_id=?`)
        .run(input.revision, input.sourceDigestAfter, at, input.projectId);
      this.#db.prepare(`INSERT INTO snapshot(snapshot_id, project_id, source_digest, engine, created_at)
        VALUES(?,?,?,?,?) ON CONFLICT(snapshot_id) DO NOTHING`)
        .run(input.snapshotId, input.projectId, input.sourceDigestAfter, input.engine, at);
      this.#db.prepare(`INSERT INTO active_commit(project_id, revision, snapshot_id, source_digest, engine, transaction_id, created_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET
          revision=excluded.revision, snapshot_id=excluded.snapshot_id,
          source_digest=excluded.source_digest, engine=excluded.engine,
          transaction_id=excluded.transaction_id, created_at=excluded.created_at`)
        .run(input.projectId, input.revision, input.snapshotId, input.sourceDigestAfter,
          input.engine, input.transactionId, at);
      this.#db.prepare("INSERT OR IGNORE INTO edit_idempotency(project_id, idempotency_key, request_hash, response_json) VALUES(?,?,?,?)")
        .run(input.projectId, input.idempotencyKey, input.requestHash, JSON.stringify(input.response));
      this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES(?,?,?,?)")
        .run(input.outboxTopic, input.projectId, input.outboxPayload, at);
      this.transition(input.transactionId, "prepared", "committed", {
        snapshot_id: input.snapshotId, source_digest_after: input.sourceDigestAfter,
      }, now);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /**
   * NL-010's gate-neutral cover supplement commit. This is deliberately a narrow
   * `snapshot_publish` commit, not an EditResponse and not a Run/task transition.
   * The producer has already built and published the immutable content-addressed
   * snapshot. This transaction atomically makes that snapshot current, registers its
   * immutable created-source fact, records the idempotent receipt and outbox event,
   * and commits the existing project transaction.
   */
  commitCoverSupplement(input: {
    readonly transaction_id: string;
    readonly project_id: string;
    readonly run_id: string;
    readonly previous_revision: number;
    readonly expected_source_digest: string;
    readonly expected_control_revision: number;
    readonly snapshot_id: string;
    readonly source_digest_after: string;
    readonly source_fact: CreatedSourceFact;
    readonly idempotency_key: string;
    readonly request_digest: string;
    readonly now?: Date;
    readonly fault?: (point: string) => void;
  }): Readonly<Record<string, unknown>> {
    const fact = validateCreatedSourceFact(input.source_fact);
    const at = (input.now ?? new Date()).toISOString();
    const fault = (point: string) => input.fault?.(point);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      fault("before_verify_transaction");
      const transaction = this.#db.prepare(`SELECT project_id,kind,state,base_revision,request_hash,request_json
        FROM project_transaction WHERE transaction_id=?`).get(input.transaction_id) as Record<string, unknown> | undefined;
      if (!transaction || transaction.project_id !== input.project_id || transaction.kind !== "snapshot_publish"
        || transaction.state !== "prepared" || Number(transaction.base_revision) !== input.previous_revision
        || transaction.request_hash !== input.request_digest) throw new Error("COVER_SUPPLEMENT_TRANSACTION_MISMATCH");
      let request: Record<string, unknown>;
      try { request = JSON.parse(String(transaction.request_json)) as Record<string, unknown>; }
      catch { throw new Error("COVER_SUPPLEMENT_REQUEST_MALFORMED"); }
      const coverBinding = request.cover_binding as Record<string, unknown> | undefined;
      let coverDocument: Record<string, unknown> | undefined;
      try { coverDocument = JSON.parse(String(coverBinding?.document)) as Record<string, unknown>; }
      catch { throw new Error("COVER_SUPPLEMENT_BINDING_MALFORMED"); }
      if (request.format !== "narralens.cover-supplement-request@1"
        || request.project_id !== input.project_id || request.run_id !== input.run_id
        || request.base_revision !== input.previous_revision
        || request.base_source_digest !== input.expected_source_digest
        || request.target_snapshot_id !== input.snapshot_id
        || request.target_source_digest !== input.source_digest_after
        || request.idempotency_key !== input.idempotency_key
        || request.base_snapshot_id !== this.activeCommit(input.project_id)?.snapshot_id
        || !coverBinding || coverBinding.format !== "narralens.project-cover-binding@1"
        || typeof coverBinding.document !== "string" || typeof coverBinding.digest !== "string"
        || canonicalDigest(coverDocument) !== coverBinding.digest
        || coverDocument.project_id !== input.project_id || coverDocument.run_id !== input.run_id
        || typeof request.producer_lineage_digest !== "string"
        || !/^[a-f0-9]{64}$/.test(request.producer_lineage_digest)
        || input.snapshot_id !== snapshotIdFor(input.project_id, input.source_digest_after)
        || canonicalDigest(request.source_fact) !== canonicalDigest(fact)) {
        throw new Error("COVER_SUPPLEMENT_REQUEST_FACT_MISMATCH");
      }
      fault("after_verify_transaction");

      const state = this.#db.prepare(`UPDATE project_state SET revision=revision+1,source_digest=?,
        source_digest_observed='',source_digest_detected_at='',updated_at=?
        WHERE project_id=? AND revision=? AND source_digest=? AND control_revision=? AND attention=0`)
        .run(input.source_digest_after, at, input.project_id, input.previous_revision,
          input.expected_source_digest, input.expected_control_revision);
      if (Number(state.changes) !== 1) throw new Error("COVER_SUPPLEMENT_PROJECT_CAS_FAILED");
      fault("after_project_state");

      const priorSnapshot = this.#db.prepare("SELECT project_id,source_digest,engine FROM snapshot WHERE snapshot_id=?")
        .get(input.snapshot_id) as Record<string, unknown> | undefined;
      if (priorSnapshot === undefined) {
        this.#db.prepare(`INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at)
          VALUES(?,?,?,'openfilm',?)`).run(input.snapshot_id, input.project_id, input.source_digest_after, at);
      } else if (priorSnapshot.project_id !== input.project_id || priorSnapshot.source_digest !== input.source_digest_after
        || priorSnapshot.engine !== "openfilm") throw new Error("COVER_SUPPLEMENT_SNAPSHOT_CONFLICT");
      fault("after_snapshot");

      const existingFact = this.#db.prepare(`SELECT fact_json,fact_sha256 FROM created_source_fact
        WHERE project_id=? AND snapshot_id=?`).get(input.project_id, input.snapshot_id) as Record<string, unknown> | undefined;
      if (existingFact === undefined) {
        this.#db.prepare("INSERT INTO created_source_fact(project_id,snapshot_id,fact_json,fact_sha256) VALUES(?,?,?,?)")
          .run(input.project_id, input.snapshot_id, canonicalJson(fact), canonicalDigest(fact));
      } else if (existingFact.fact_sha256 !== canonicalDigest(fact)
        || canonicalDigest(validateCreatedSourceFact(JSON.parse(String(existingFact.fact_json)) as CreatedSourceFact)) !== canonicalDigest(fact)) {
        throw new Error("COVER_SUPPLEMENT_SOURCE_FACT_CONFLICT");
      }
      fault("after_source_fact");

      const active = this.#db.prepare(`UPDATE active_commit SET revision=?,snapshot_id=?,source_digest=?,engine='openfilm',
        transaction_id=?,created_at=? WHERE project_id=? AND revision=? AND snapshot_id=? AND source_digest=? AND engine='openfilm'`)
        .run(input.previous_revision + 1, input.snapshot_id, input.source_digest_after, input.transaction_id, at,
          input.project_id, input.previous_revision, String(request.base_snapshot_id), input.expected_source_digest);
      if (Number(active.changes) !== 1) throw new Error("COVER_SUPPLEMENT_ACTIVE_CAS_FAILED");
      fault("after_active_commit");

      const existingKey = this.#db.prepare(`SELECT request_digest FROM operation_idempotency
        WHERE project_id=? AND operation_kind='controlled_write.cover_supplement' AND idempotency_key=?`)
        .get(input.project_id, input.idempotency_key) as { request_digest?: unknown } | undefined;
      if (existingKey !== undefined) throw new Error(existingKey.request_digest === input.request_digest
        ? "COVER_SUPPLEMENT_IDEMPOTENCY_RACE" : "COVER_SUPPLEMENT_IDEMPOTENCY_CONFLICT");
      const outbox = this.#db.prepare(`INSERT INTO outbox(topic,project_id,payload_json,created_at)
        VALUES('project.committed',?,?,?)`).run(input.project_id, canonicalJson({ project_id: input.project_id,
        transaction_id: input.transaction_id, revision: input.previous_revision + 1,
        snapshot_id: input.snapshot_id, operation: "personal_cover_supplement" }), at);
      const receipt = Object.freeze({ format: "narralens.cover-supplement-receipt@1", status: "committed",
        project_id: input.project_id, run_id: input.run_id, transaction_id: input.transaction_id,
        previous_revision: input.previous_revision, project_revision: input.previous_revision + 1,
        snapshot_id: input.snapshot_id, source_digest: input.source_digest_after,
        outbox_event_id: Number(outbox.lastInsertRowid) });
      this.#db.prepare(`INSERT INTO operation_idempotency(project_id,operation_kind,idempotency_key,request_digest,
        response_json,transaction_id,created_at) VALUES(?,'controlled_write.cover_supplement',?,?,?,?,?)`)
        .run(input.project_id, input.idempotency_key, input.request_digest, JSON.stringify(receipt), input.transaction_id, at);
      fault("after_outbox_and_idempotency");

      const moved = this.#db.prepare(`UPDATE project_transaction SET state='committed',snapshot_id=?,
        source_digest_after=?,updated_at=? WHERE transaction_id=? AND project_id=? AND kind='snapshot_publish' AND state='prepared'`)
        .run(input.snapshot_id, input.source_digest_after, at, input.transaction_id, input.project_id);
      if (Number(moved.changes) !== 1) throw new Error("COVER_SUPPLEMENT_TRANSACTION_CAS_FAILED");
      fault("after_transaction_commit");
      this.#db.exec("COMMIT");
      return receipt;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /** Read the original Host receipt for one exact cover supplement key.
   *
   * A caller may use this before opening another project transaction. The digest is
   * checked by the caller against its freshly reconstructed Host request; this method
   * deliberately returns the stored digest and response together so the two cannot
   * come from separate reads.
   */
  coverSupplementIdempotency(projectId: string, key: string): {
    readonly request_digest: string;
    readonly response: Readonly<Record<string, unknown>>;
    readonly transaction_id: string;
    readonly transaction: Readonly<{ state: ProjectTransactionState; request_json: string;
      snapshot_id: string | null; source_digest_after: string | null }>;
  } | undefined {
    const row = this.#db.prepare(`SELECT o.request_digest,o.response_json,o.transaction_id,
        t.state,t.request_json,t.snapshot_id,t.source_digest_after
      FROM operation_idempotency o JOIN project_transaction t
        ON t.transaction_id=o.transaction_id AND t.project_id=o.project_id
      WHERE o.project_id=? AND o.operation_kind='controlled_write.cover_supplement' AND o.idempotency_key=?`)
      .get(projectId, key) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    let response: unknown;
    try { response = JSON.parse(String(row.response_json)); }
    catch { throw new Error('COVER_SUPPLEMENT_IDEMPOTENCY_RECEIPT_MALFORMED'); }
    if (response === null || typeof response !== 'object' || Array.isArray(response)
      || typeof row.request_digest !== 'string' || typeof row.transaction_id !== 'string'
      || typeof row.state !== 'string' || typeof row.request_json !== 'string') {
      throw new Error('COVER_SUPPLEMENT_IDEMPOTENCY_RECEIPT_MALFORMED');
    }
    return { request_digest: row.request_digest, response: response as Readonly<Record<string, unknown>>,
      transaction_id: row.transaction_id, transaction: Object.freeze({ state: row.state as ProjectTransactionState,
        request_json: row.request_json, snapshot_id: typeof row.snapshot_id === 'string' ? row.snapshot_id : null,
        source_digest_after: typeof row.source_digest_after === 'string' ? row.source_digest_after : null }) };
  }

  /**
   * Record why a transaction was left where it was, without moving it.
   *
   * The write is predecessor-guarded like every other state write here: the caller names
   * the state it expects to find, and a row that has moved is not touched. A transaction
   * that was skipped with no reason recorded is a row nobody can act on, and an
   * unconditional update would be exactly the "read then write" the state machine forbids.
   */
  noteTransactionOutcome(transactionId: string, expectedState: ProjectTransactionState,
    errorCode: string, terminalReason: string, now = new Date()): void {
    const at = now.toISOString();
    this.#db.prepare(`UPDATE project_transaction SET error_code=?, terminal_reason=?, updated_at=?
      WHERE transaction_id=? AND state=?`).run(errorCode, terminalReason, at, transactionId, expectedState);
  }

  /**
   * M4B's one authoritative database commit. Every business fact, the real outbox id and
   * the replay response become visible together, or none do.
   */
  commitAdoption(input: {
    transactionId: string; projectId: string; previousRevision: number;
    expectedSourceDigest: string; expectedControlRevision: number;
    snapshotId: string; sourceDigestAfter: string; impactId: string; impactHash: string;
    idempotencyKey: string; requestDigest: string; projection: AdoptionProjectionFactInput;
    ledgerRows: readonly AdoptionLedgerRow[]; now?: Date;
  }): ControlledWriteResponseV1 {
    const at = (input.now ?? new Date()).toISOString();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const fact = this.#db.prepare(`SELECT 1 AS present FROM adoption_transaction_fact
        WHERE transaction_id=? AND snapshot_id=? AND staged_source_digest=?`).get(
        input.transactionId, input.snapshotId, input.sourceDigestAfter) as { present?: number } | undefined;
      if (fact?.present !== 1) throw new Error("ADOPTION_PREPARED_FACT_MISMATCH");
      const state = this.#db.prepare(`UPDATE project_state SET revision=revision+1, source_digest=?,
        source_digest_observed='', source_digest_detected_at='', updated_at=?
        WHERE project_id=? AND revision=? AND source_digest=? AND control_revision=? AND attention=0`)
        .run(input.sourceDigestAfter, at, input.projectId, input.previousRevision,
          input.expectedSourceDigest, input.expectedControlRevision);
      if (Number(state.changes) !== 1) throw new Error("ADOPTION_PROJECT_CAS_FAILED");

      const impact = this.#db.prepare(`UPDATE impact SET state='consumed', updated_at=?
        WHERE impact_id=? AND project_id=? AND impact_hash=? AND state='active'`)
        .run(at, input.impactId, input.projectId, input.impactHash);
      if (Number(impact.changes) !== 1) throw new Error("ADOPTION_IMPACT_CAS_FAILED");

      this.#db.prepare(`INSERT INTO snapshot(snapshot_id, project_id, source_digest, engine, created_at)
        VALUES(?,?,?,'openfilm',?) ON CONFLICT(snapshot_id) DO NOTHING`)
        .run(input.snapshotId, input.projectId, input.sourceDigestAfter, at);
      // The one insert, with its validation, inside this transaction. A second copy of the
      // statement is how the checks came to exist without ever running.
      //
      // **Inserted or verified, not blindly inserted.** M4C made a second adoption of the
      // *same* content reachable — restore the old closure and adopt the same materialization
      // again — and the content address is the same, so the projection fact for that
      // snapshot id already exists. A plain INSERT would fail on the primary key and take
      // the whole commit with it, which is the one outcome a restore-and-re-adopt must not
      // have. A second writer that proves the *same* content may proceed; one that proves
      // different content rolls the commit back.
      verifyOrInsertProjectionFact(this.#db, { project_id: input.projectId, snapshot_id: input.snapshotId,
        migration_id: input.projection.migration_id, source_digest: input.sourceDigestAfter,
        engine_upstream_sha: input.projection.engine_upstream_sha,
        roots: JSON.parse(input.projection.roots_json) as string[],
        subtitles: JSON.parse(input.projection.subtitles_json) as Array<{ subtitle_id: string; path: string }>,
        frame_count: input.projection.frame_count, transaction_id: input.transactionId });
      for (const row of input.ledgerRows) {
        this.#db.prepare(`INSERT INTO migrated_asset(project_id, asset_id, migration_id, source_project_id,
          source_manifest_sha256, source_path, target_path, source_sha256, target_sha256,
          duration_frames, media_type, source_json, license_json, created_at, provenance)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'adoption')`).run(input.projectId, row.asset_id, row.migration_id,
          row.source_project_id, row.source_manifest_sha256, row.source_path, row.target_path,
          row.source_sha256, row.target_sha256, row.duration_frames, row.media_type,
          row.source_json, row.license_json, at);
      }
      this.#db.prepare(`INSERT INTO active_commit(project_id, revision, snapshot_id, source_digest,
        engine, transaction_id, created_at) VALUES(?,?,?,?,'openfilm',?,?)
        ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision, snapshot_id=excluded.snapshot_id,
        source_digest=excluded.source_digest, engine=excluded.engine,
        transaction_id=excluded.transaction_id, created_at=excluded.created_at`)
        .run(input.projectId, input.previousRevision + 1, input.snapshotId,
          input.sourceDigestAfter, input.transactionId, at);
      const outbox = this.#db.prepare(`INSERT INTO outbox(topic, project_id, payload_json, created_at)
        VALUES('project.committed',?,?,?)`).run(input.projectId, JSON.stringify({
        project_id: input.projectId, transaction_id: input.transactionId,
        revision: input.previousRevision + 1, snapshot_id: input.snapshotId,
        operation: "adopt_materialization",
      }), at);
      const response: ControlledWriteResponseV1 = {
        format: "narralens.controlled-write-response@1.0", transaction_id: input.transactionId,
        project_id: input.projectId, operation: "adopt_materialization",
        previous_revision: input.previousRevision, new_revision: input.previousRevision + 1,
        snapshot_id: input.snapshotId, source_digest: input.sourceDigestAfter,
        outbox_event_id: Number(outbox.lastInsertRowid), status: "committed",
      };
      this.#db.prepare(`INSERT INTO operation_idempotency(project_id, operation_kind, idempotency_key,
        request_digest, response_json, transaction_id, created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(input.projectId, "controlled_write.adopt_materialization", input.idempotencyKey,
          input.requestDigest, JSON.stringify(response), input.transactionId, at);
      const transaction = this.#db.prepare(`UPDATE project_transaction SET state='committed',
        source_digest_after=?, snapshot_id=?, updated_at=? WHERE transaction_id=? AND project_id=? AND state='prepared'`)
        .run(input.sourceDigestAfter, input.snapshotId, at, input.transactionId, input.projectId);
      if (Number(transaction.changes) !== 1) throw new Error("ADOPTION_TRANSACTION_CAS_FAILED");
      this.#db.exec("COMMIT");
      return response;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /**
   * M4C's one authoritative database commit.
   *
   * The order is the gate's order: the immutable fact is verified, the project state is
   * compare-and-set to revision+1, the impact is consumed, the snapshot and the projection
   * fact are inserted or verified exactly, the active pointer moves, the outbox row is
   * written, the response is stored against the idempotency key, and the transaction is
   * marked committed — all inside one `BEGIN IMMEDIATE`.
   *
   * Two properties matter beyond the order:
   *
   * - **The result snapshot id may equal the target's.** Content addressing means restoring
   *   identical bytes produces an identical id, and fabricating a second id for identical
   *   content would break the property the whole store rests on. So the snapshot row and
   *   the projection fact are *inserted or verified*, never blindly inserted: a second
   *   writer that proves the same content may proceed, and one that proves different
   *   content rolls the whole transaction back.
   * - **Nothing is caught and written afterwards.** A failure anywhere rolls back; there is
   *   no path that commits half of this and repairs it later.
   */
  commitHistoryRestore(input: {
    transactionId: string; projectId: string; previousRevision: number;
    expectedSourceDigest: string; expectedControlRevision: number;
    snapshotId: string; sourceDigestAfter: string; impactId: string; impactHash: string;
    idempotencyKey: string; requestDigest: string; projection: AdoptionProjectionFactInput;
    restorePlanSha256: string; now?: Date;
  }, fault?: (point: string) => void): ControlledWriteResponseV1 {
    const at = (input.now ?? new Date()).toISOString();
    // The fault seam fires before and after every statement of this one transaction.
    //
    // The gate asks for "each statement of the database transaction, before and after", and
    // that is the only way to know that a fault in the middle rolls the *whole* thing
    // back: the row it had already written has to disappear with the rest. A seam around
    // the transaction as a whole would not tell us that.
    const statement = (name: string, phase: "before" | "after"): void => {
      fault?.(`${phase}_db_statement:${name}`);
    };
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      statement("verify_fact", "before");
      const fact = this.#db.prepare(`SELECT 1 AS present FROM history_restore_fact
        WHERE transaction_id=? AND result_snapshot_id=? AND staged_source_digest=?
        AND restore_plan_sha256=? AND impact_hash=?`).get(
        input.transactionId, input.snapshotId, input.sourceDigestAfter,
        input.restorePlanSha256, input.impactHash) as { present?: number } | undefined;
      if (fact?.present !== 1) throw new Error("HISTORY_PREPARED_FACT_MISMATCH");
      statement("verify_fact", "after");
      statement("project_state", "before");
      const state = this.#db.prepare(`UPDATE project_state SET revision=revision+1, source_digest=?,
        source_digest_observed='', source_digest_detected_at='', updated_at=?
        WHERE project_id=? AND revision=? AND source_digest=? AND control_revision=? AND attention=0`)
        .run(input.sourceDigestAfter, at, input.projectId, input.previousRevision,
          input.expectedSourceDigest, input.expectedControlRevision);
      if (Number(state.changes) !== 1) throw new Error("HISTORY_PROJECT_CAS_FAILED");
      statement("project_state", "after");
      statement("impact", "before");
      const impact = this.#db.prepare(`UPDATE impact SET state='consumed', updated_at=?
        WHERE impact_id=? AND project_id=? AND impact_hash=? AND state='active'`)
        .run(at, input.impactId, input.projectId, input.impactHash);
      if (Number(impact.changes) !== 1) throw new Error("HISTORY_IMPACT_CAS_FAILED");
      statement("impact", "after");
      statement("snapshot", "before");

      const snapshot = this.#db.prepare(`SELECT project_id, source_digest FROM snapshot WHERE snapshot_id=?`)
        .get(input.snapshotId) as { project_id?: string; source_digest?: string } | undefined;
      if (snapshot === undefined) {
        this.#db.prepare(`INSERT INTO snapshot(snapshot_id, project_id, source_digest, engine, created_at)
          VALUES(?,?,?,'openfilm',?)`).run(input.snapshotId, input.projectId, input.sourceDigestAfter, at);
      } else if (snapshot.project_id !== input.projectId || snapshot.source_digest !== input.sourceDigestAfter) {
        // The same content address already names a different closure. That is a
        // contradiction, not a no-op, and it rolls the whole commit back.
        throw new Error("HISTORY_SNAPSHOT_MISMATCH");
      }
      statement("snapshot", "after");
      statement("projection_fact", "before");
      verifyOrInsertProjectionFact(this.#db, { project_id: input.projectId, snapshot_id: input.snapshotId,
        migration_id: input.projection.migration_id, source_digest: input.sourceDigestAfter,
        engine_upstream_sha: input.projection.engine_upstream_sha,
        roots: JSON.parse(input.projection.roots_json) as string[],
        subtitles: JSON.parse(input.projection.subtitles_json) as Array<{ subtitle_id: string; path: string }>,
        frame_count: input.projection.frame_count, transaction_id: input.transactionId });
      statement("projection_fact", "after");
      statement("active_commit", "before");

      this.#db.prepare(`INSERT INTO active_commit(project_id, revision, snapshot_id, source_digest,
        engine, transaction_id, created_at) VALUES(?,?,?,?,'openfilm',?,?)
        ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision, snapshot_id=excluded.snapshot_id,
        source_digest=excluded.source_digest, engine=excluded.engine,
        transaction_id=excluded.transaction_id, created_at=excluded.created_at`)
        .run(input.projectId, input.previousRevision + 1, input.snapshotId,
          input.sourceDigestAfter, input.transactionId, at);
      statement("active_commit", "after");
      statement("outbox", "before");
      const outbox = this.#db.prepare(`INSERT INTO outbox(topic, project_id, payload_json, created_at)
        VALUES('project.committed',?,?,?)`).run(input.projectId, JSON.stringify({
        project_id: input.projectId, transaction_id: input.transactionId,
        revision: input.previousRevision + 1, snapshot_id: input.snapshotId,
        operation: "restore_snapshot",
      }), at);
      statement("outbox", "after");
      statement("idempotency", "before");
      const response: ControlledWriteResponseV1 = {
        format: "narralens.controlled-write-response@1.0", transaction_id: input.transactionId,
        project_id: input.projectId, operation: "restore_snapshot",
        previous_revision: input.previousRevision, new_revision: input.previousRevision + 1,
        snapshot_id: input.snapshotId, source_digest: input.sourceDigestAfter,
        outbox_event_id: Number(outbox.lastInsertRowid), status: "committed",
      };
      this.#db.prepare(`INSERT INTO operation_idempotency(project_id, operation_kind, idempotency_key,
        request_digest, response_json, transaction_id, created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(input.projectId, "controlled_write.restore_snapshot", input.idempotencyKey,
          input.requestDigest, JSON.stringify(response), input.transactionId, at);
      statement("idempotency", "after");
      statement("transaction", "before");
      const transaction = this.#db.prepare(`UPDATE project_transaction SET state='committed',
        source_digest_after=?, snapshot_id=?, updated_at=? WHERE transaction_id=? AND project_id=? AND state='prepared'`)
        .run(input.sourceDigestAfter, input.snapshotId, at, input.transactionId, input.projectId);
      if (Number(transaction.changes) !== 1) throw new Error("HISTORY_TRANSACTION_CAS_FAILED");
      statement("transaction", "after");
      this.#db.exec("COMMIT");
      return response;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /** Abort an unpublished restore and bind its public failure to the sole replay key. */
  abortHistoryRestore(input: { transactionId: string; projectId: string; idempotencyKey: string;
    requestDigest: string; httpStatus: 409 | 422 | 423 | 428 | 500; code: ApiError["code"];
    message: string; details?: unknown; now?: Date }): ControlledWriteFailureResponseV1 {
    const row = this.projectTransaction(input.transactionId);
    if (row === undefined || row.project_id !== input.projectId
      || !["received", "preconditions_checked", "staged", "validated", "prepared"].includes(row.state)) {
      throw new Error("HISTORY_ABORT_PREDECESSOR_MISMATCH");
    }
    const at = (input.now ?? new Date()).toISOString();
    const response: ControlledWriteFailureResponseV1 = {
      format: "narralens.controlled-write-failure@1.0", transaction_id: input.transactionId,
      project_id: input.projectId, operation: "restore_snapshot",
      previous_revision: row.base_revision, new_revision: row.base_revision,
      source_digest: row.source_digest_before, status: "aborted",
      error: { http_status: input.httpStatus, code: input.code, message: input.message,
        ...(input.details === undefined ? {} : { details: input.details }) },
    };
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const moved = this.#db.prepare(`UPDATE project_transaction SET state='aborted', error_code=?,
        terminal_reason=?, updated_at=? WHERE transaction_id=? AND state=?`).run(
        input.code, input.message, at, input.transactionId, row.state);
      if (Number(moved.changes) !== 1) throw new Error("HISTORY_ABORT_CAS_FAILED");
      this.#db.prepare(`INSERT INTO operation_idempotency(project_id, operation_kind, idempotency_key,
        request_digest, response_json, transaction_id, created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(input.projectId, "controlled_write.restore_snapshot", input.idempotencyKey,
          input.requestDigest, JSON.stringify(response), input.transactionId, at);
      this.#db.exec("COMMIT");
      return response;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /** Abort an unpublished M4B write and bind its public failure to the sole replay key. */
  abortAdoption(input: { transactionId: string; projectId: string; idempotencyKey: string;
    requestDigest: string; httpStatus: 409 | 422 | 423 | 428 | 500; code: ApiError["code"];
    message: string; details?: unknown; now?: Date }): ControlledWriteFailureResponseV1 {
    const row = this.projectTransaction(input.transactionId);
    if (row === undefined || row.project_id !== input.projectId
      || !["received", "preconditions_checked", "staged", "validated", "prepared"].includes(row.state)) {
      throw new Error("ADOPTION_ABORT_PREDECESSOR_MISMATCH");
    }
    const at = (input.now ?? new Date()).toISOString();
    const response: ControlledWriteFailureResponseV1 = {
      format: "narralens.controlled-write-failure@1.0", transaction_id: input.transactionId,
      project_id: input.projectId, operation: "adopt_materialization",
      previous_revision: row.base_revision, new_revision: row.base_revision,
      source_digest: row.source_digest_before, status: "aborted",
      error: { http_status: input.httpStatus, code: input.code, message: input.message,
        ...(input.details === undefined ? {} : { details: input.details }) },
    };
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const moved = this.#db.prepare(`UPDATE project_transaction SET state='aborted', error_code=?,
        terminal_reason=?, updated_at=? WHERE transaction_id=? AND state=?`).run(
        input.code, input.message, at, input.transactionId, row.state);
      if (Number(moved.changes) !== 1) throw new Error("ADOPTION_ABORT_CAS_FAILED");
      this.#db.prepare(`INSERT INTO operation_idempotency(project_id, operation_kind, idempotency_key,
        request_digest, response_json, transaction_id, created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(input.projectId, "controlled_write.adopt_materialization", input.idempotencyKey,
          input.requestDigest, JSON.stringify(response), input.transactionId, at);
      this.#db.exec("COMMIT");
      return response;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  /**
   * One snapshot row, by id.
   *
   * M4C reads it to decide whether a target belongs to this project. The row is written by
   * the three commits that publish a snapshot and by nothing else, so its presence is the
   * first half of "this content was committed at some point".
   */
  snapshotRow(snapshotId: string): { snapshot_id: string; project_id: string; source_digest: string;
    engine: string; created_at: string } | undefined {
    const row = this.#db.prepare("SELECT * FROM snapshot WHERE snapshot_id=?").get(snapshotId) as
      Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    return {
      snapshot_id: String(row.snapshot_id), project_id: String(row.project_id),
      source_digest: String(row.source_digest), engine: String(row.engine),
      created_at: String(row.created_at),
    };
  }

  /**
   * Whether a snapshot was actually committed, as opposed to merely written.
   *
   * A snapshot row can exist without any committed write naming it — a publish that
   * succeeded and whose database commit then failed leaves exactly that. Such a snapshot is
   * an orphan: its bytes are on disk, nothing points at it, and M4C must not restore it.
   *
   * Two things can commit a snapshot: a controlled write that reached `committed`, and a
   * migration that published the target copy and activated it.
   */
  snapshotIsCommitted(projectId: string, snapshotId: string): boolean {
    const transaction = this.#db.prepare(`SELECT 1 AS present FROM project_transaction
      WHERE project_id=? AND snapshot_id=? AND state='committed' LIMIT 1`).get(projectId, snapshotId);
    if (transaction !== undefined) return true;
    const migration = this.#db.prepare(`SELECT 1 AS present FROM migration
      WHERE target_project_id=? AND target_snapshot_id=? AND state IN ('reported','activated','committed')
      LIMIT 1`).get(projectId, snapshotId);
    return migration !== undefined;
  }

  /** The single pointer a reader resolves. Undefined means the project has never committed. */
  activeCommit(projectId: string): { project_id: string; revision: number; snapshot_id: string;
    source_digest: string; engine: string; transaction_id: string; created_at: string } | undefined {
    const row = this.#db.prepare("SELECT * FROM active_commit WHERE project_id=?").get(projectId) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    return {
      project_id: String(row.project_id), revision: Number(row.revision), snapshot_id: String(row.snapshot_id),
      source_digest: String(row.source_digest), engine: String(row.engine),
      transaction_id: String(row.transaction_id), created_at: String(row.created_at),
    };
  }

  enqueueOutbox(topic: string, projectId: string, payload: string, now = new Date()): number {
    const result = this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES(?,?,?,?)")
      .run(topic, projectId, payload, now.toISOString());
    return Number(result.lastInsertRowid);
  }

  pendingOutboxCount(): number {
    return Number((this.#db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE delivered_at IS NULL").get() as { n: number }).n);
  }

  /**
   * Every outbox *row*, delivered or not.
   *
   * `pendingOutboxCount` counts the rows nobody has delivered yet, which is a different
   * question: a test that wants to know whether a write produced an event has to count
   * the rows, because the delivery interval may have marked them delivered in between.
   */
  outboxRowCount(topic?: string): number {
    const row = topic === undefined
      ? this.#db.prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number }
      : this.#db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE topic=?").get(topic) as { n: number };
    return Number(row.n);
  }

  undeliveredOutbox(limit = 100): Array<{ event_id: number; topic: string; project_id: string;
    payload_json: string; attempts: number }> {
    return (this.#db.prepare(`SELECT event_id, topic, project_id, payload_json, attempts FROM outbox
      WHERE delivered_at IS NULL ORDER BY event_id LIMIT ?`).all(limit) as Array<Record<string, unknown>>)
      .map((row) => ({
        event_id: Number(row.event_id), topic: String(row.topic), project_id: String(row.project_id),
        payload_json: String(row.payload_json), attempts: Number(row.attempts),
      }));
  }

  consumerAlreadySaw(eventId: number, consumer: string): boolean {
    return this.#db.prepare("SELECT 1 AS seen FROM outbox_delivery WHERE event_id=? AND consumer=?")
      .get(eventId, consumer) !== undefined;
  }

  /**
   * Returns true when this was the first delivery for that consumer. The event is closed
   * only once `expectedConsumers` distinct consumers have acknowledged it — counting rows
   * alone would never close a one-consumer event.
   */
  recordDelivery(eventId: number, consumer: string, expectedConsumers: number, now = new Date()): boolean {
    if (this.consumerAlreadySaw(eventId, consumer)) return false;
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare("INSERT OR IGNORE INTO outbox_delivery(event_id, consumer, delivered_at) VALUES(?,?,?)")
        .run(eventId, consumer, now.toISOString());
      this.#db.prepare("UPDATE outbox SET attempts=attempts+1 WHERE event_id=?").run(eventId);
      const acknowledged = Number((this.#db.prepare(
        "SELECT COUNT(*) AS n FROM outbox_delivery WHERE event_id=?").get(eventId) as { n: number }).n);
      if (expectedConsumers <= 0) {
        this.#db.prepare("UPDATE outbox SET delivered_at=? WHERE event_id=?").run(now.toISOString(), eventId);
      } else if (acknowledged >= expectedConsumers) {
        this.#db.prepare("UPDATE outbox SET delivered_at=? WHERE event_id=?").run(now.toISOString(), eventId);
      }
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
    return true;
  }

  countOutboxAttempt(eventId: number): void {
    this.#db.prepare("UPDATE outbox SET attempts=attempts+1 WHERE event_id=?").run(eventId);
  }

  outboxAttempts(eventId: number): number {
    return Number((this.#db.prepare("SELECT attempts FROM outbox WHERE event_id=?").get(eventId) as { attempts: number }).attempts);
  }

  /**
   * Give up on an event after the attempt ceiling. The row is closed with the reason so
   * the condition is auditable; it is never deleted, and the commit it came from stands.
   */
  abandonOutbox(eventId: number, reason: string, now = new Date()): void {
    this.#db.prepare("UPDATE outbox SET delivered_at=?, terminal_reason=? WHERE event_id=?")
      .run(now.toISOString(), reason, eventId);
  }

  /** Why an event was closed without every consumer seeing it; empty when normal. */
  outboxClosedReason(eventId: number): string {
    const row = this.#db.prepare("SELECT terminal_reason FROM outbox WHERE event_id=?").get(eventId) as { terminal_reason?: string };
    return row?.terminal_reason ?? "";
  }

  /** Leases whose owner stopped reporting. Running jobs never become succeeded here. */
  expireStaleLeases(now = new Date()): number {
    const result = this.#db.prepare(`UPDATE job SET lease_owner=NULL, lease_expires_at=NULL
      WHERE state='running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`).run(now.getTime());
    return Number(result.changes);
  }

  incompleteTransactions(): ProjectTransactionRow[] {
    return (this.#db.prepare(`SELECT * FROM project_transaction
      WHERE state IN ('received','preconditions_checked','staged','validated','prepared','attention') ORDER BY created_at`)
      .all() as Array<Record<string, unknown>>).map(projectTransaction);
  }

  projectsInAttention(): string[] {
    return (this.#db.prepare("SELECT project_id FROM project_state WHERE attention=1 ORDER BY project_id")
      .all() as Array<{ project_id: string }>).map((row) => row.project_id);
  }

  // ── jobs, leases and events (M2.2 §6) ───────────────────────────────────────────────

  createJobRow(row: {
    job_id: string; project_id: string; kind: string; payload_digest: string; state: string;
    lease_owner: string | null; lease_expires_at: number | null; attempt: number;
    max_attempts: number; cost_status: "unknown" | "known"; created_at: string; updated_at: string;
  }): void {
    this.#db.prepare(`INSERT INTO job(
      job_id, project_id, kind, payload_digest, state, lease_owner, lease_expires_at,
      attempt, max_attempts, cost_status, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(row.job_id, row.project_id, row.kind, row.payload_digest, row.state, row.lease_owner,
        row.lease_expires_at, row.attempt, row.max_attempts, row.cost_status, row.created_at, row.updated_at);
  }

  /**
   * Safe during shutdown: a job may still be in flight when the Host closes, and a read
   * against a closed handle must report "gone" rather than crash the process.
   */
  readJob(jobId: string): JobRow | undefined {
    try {
      const row = this.#db.prepare("SELECT * FROM job WHERE job_id=?").get(jobId) as Record<string, unknown> | undefined;
      return row === undefined ? undefined : jobRow(row);
    } catch (error) {
      if (String(error).includes("database is not open")) return undefined;
      throw error;
    }
  }

  /** Compare-and-set: only a queued job with no live lease can be taken. */
  tryAcquireLease(jobId: string, owner: string, now: number, expiresAt: number): boolean {
    const result = this.#db.prepare(`UPDATE job SET state='running', lease_owner=?, lease_expires_at=?,
      attempt=attempt+1, updated_at=? WHERE job_id=? AND state='queued'
      AND (lease_owner IS NULL OR lease_expires_at IS NULL OR lease_expires_at<=?)`)
      .run(owner, expiresAt, new Date(now).toISOString(), jobId, now);
    return Number(result.changes) === 1;
  }

  /**
   * NL-011-A4 · take one local-media job, if the budget allows it.
   *
   * The capacity check, the global candidate choice, the lease compare-and-set and the
   * `running` event are one write transaction. Two Host processes on the same database
   * therefore cannot both take the last slot: the second one re-reads the occupancy after
   * the first one committed and refuses.
   *
   * The queue is global. Every producer of this database competes for the same head, and
   * the head is chosen from the durable facts of all of them; a producer that does not own
   * the head is told to wait instead of being handed a narrower queue of its own. That is
   * what makes the project rotation real: the project that ran longest ago comes first,
   * whichever producer happens to poll first.
   *
   * A refusal leaves the job exactly as it was — `queued`, no event — so the producer's
   * existing scheduling loop tries again later. Nothing here preempts a job that is
   * already running, and nothing here settles one: the producer keeps its own recovery
   * and settlement paths per kind.
   */
  claimMediaJob(input: {
    readonly owner: string;
    readonly leaseMs: number;
    /** The millisecond clock, read inside the transaction, after the write lock. */
    readonly clock: () => number;
    /** The producer that is asking. The global head decides, not the caller. */
    readonly producer: MediaProducer;
    /** The job the caller read as the head. A head that moved is refused, not replaced. */
    readonly expectJobId?: string;
    /** A budget that may only lower this database's configured one. */
    readonly requestedCapacity?: number;
    readonly fault?: (point: MediaAdmissionFaultPoint) => void;
  }): { readonly outcome: MediaAdmissionOutcome; readonly event?: JobEventRecord } {
    try {
      return this.atomic(() => {
        const capacity = this.#effectiveMediaCapacity(input.requestedCapacity);
        const occupied = this.#mediaOccupancy();
        if (occupied >= capacity) {
          return { outcome: { claimed: false, job_id: null, producer: null,
            reason: "CAPACITY_EXHAUSTED", occupied, capacity, head_job_id: null } };
        }
        const head = this.#nextMediaCandidate();
        if (head === undefined) {
          return { outcome: { claimed: false, job_id: null, producer: null,
            reason: "NO_ELIGIBLE_CANDIDATE", occupied, capacity, head_job_id: null } };
        }
        if (input.expectJobId !== undefined && head.job_id !== input.expectJobId) {
          // The head the caller read is not the head any more. Nothing is taken: a
          // caller never receives a job it did not ask for by name.
          return { outcome: { claimed: false, job_id: null, producer: head.producer,
            reason: "HEAD_MOVED", occupied, capacity, head_job_id: head.job_id } };
        }
        if (head.producer !== input.producer) {
          // The head belongs to another producer. The caller waits; its owner takes it on
          // its own next poll. Narrowing the queue here would let a fast producer starve
          // the project that has been waiting longest.
          return { outcome: { claimed: false, job_id: head.job_id, producer: head.producer,
            reason: "NOT_YOURS", occupied, capacity, head_job_id: head.job_id } };
        }
        // The clock is read after the write lock is held: a lock wait must not eat the
        // lease the caller is about to receive.
        const now = input.clock();
        const expiresAt = now + input.leaseMs;
        input.fault?.("before_lease");
        const acquired = this.tryAcquireLease(head.job_id, input.owner, now, expiresAt);
        if (!acquired) {
          return { outcome: { claimed: false, job_id: head.job_id, producer: head.producer,
            reason: "LEASE_NOT_ACQUIRED", occupied, capacity, head_job_id: head.job_id } };
        }
        input.fault?.("after_lease");
        const event = this.appendJobEvent(head.job_id, "running", new Date(now).toISOString(),
          { message: `Lease acquired by ${input.owner}`,
            media: { budget: capacity, producer: head.producer } }, true);
        return { outcome: { claimed: true, job_id: head.job_id, producer: head.producer,
          reason: "CLAIMED", occupied, capacity, head_job_id: head.job_id }, event };
      });
    } catch (error) {
      // Contention is not a failure. The write lock could not be taken within the busy
      // timeout, so nothing was read and nothing was written: the caller retries on its
      // own poll cadence, and no job becomes failed or attention.
      if (isSqliteBusyError(error)) {
        // Nothing was read and nothing was written. The budget is reported as the record
        // holds it, not as this process last saw it.
        return { outcome: { claimed: false, job_id: null, producer: null,
          reason: "LOCK_BUSY", occupied: null,
          capacity: this.#readMediaBudget() ?? this.#mediaCapacity, head_job_id: null } };
      }
      throw error;
    }
  }

  /**
   * The head of the global media queue, read without taking anything.
   *
   * This is a read of the same durable facts the claim reads, not a second queue: no
   * state, no table, no timer. A producer uses it to decide whether it should even ask
   * for a lease — a worker that is already running the head must not take it a second
   * time — and then names the job it saw in `claimMedia`, so a head that moved in
   * between is refused rather than replaced.
   */
  mediaHead(): { readonly job_id: string; readonly producer: MediaProducer } | undefined {
    return this.#nextMediaCandidate();
  }

  /**
   * The budget that is actually in force for one decision.
   *
   * Two numbers decide it, and the smallest wins: the budget the database record holds
   * and the budget the caller asked for (which may only lower it).
   *
   * NL-011-A8: the record is read here, inside the claim's own write transaction, so the
   * budget and the occupancy are read together. A budget that was adjusted between two
   * claims is therefore the one that applies to the next one, and a budget that was
   * adjusted while this transaction was open cannot slip in beside the occupancy it was
   * compared with.
   */
  #effectiveMediaCapacity(requested: number | undefined): number {
    const persisted = this.#readMediaBudget() ?? MEDIA_ADMISSION_DEFAULT_CAPACITY;
    return Math.min(persisted, requested ?? persisted);
  }

  /**
   * The budget this database holds, read from the one record it keeps.
   *
   * `null` means the database has no record yet — which is the state of an old database
   * that was created before the record existed.
   */
  #readMediaBudget(): number | null {
    const row = this.#db.prepare("SELECT capacity FROM host_media_budget WHERE id=1")
      .get() as { capacity?: number } | undefined;
    const value = row?.capacity;
    return value === null || value === undefined ? null : Number(value);
  }

  /**
   * NL-011-A8 · the first initialization of the budget of this database.
   *
   * The record is the authority, so this runs exactly once per database: the first
   * connection that opens it writes the row, and every later connection reads it.
   *
   * - A connection that declared nothing uses the record as it is.
   * - A connection that declared a budget and the record holds another one is a
   *   configuration mistake, and the start-up is refused. A process may not change the
   *   amount of a database implicitly, and it may not run against a value it did not
   *   declare either.
   * - The first initialization of an OLD database — one that has no record but has run
   *   media work — is conservative: the budget it has already run at is the smallest
   *   budget it may be given, so the initial value is the smaller of the candidate and
   *   that history. The history takes part in the initialization and nowhere else.
   *
   * NL-011-A9: the history is consulted ONLY by the connection that really performs the
   * first write. A connection that finds a record — the one it read before the write
   * lock, or the one another process committed in the meantime — compares its
   * declaration with that record exactly, and the history never lowers a value that is
   * already persisted. Comparing the declaration with the conservative candidate
   * instead of with the record is what let the loser of the race start: on an old
   * database the candidate and the record are often the same number, so the
   * contradiction between the declaration and the record went unnoticed.
   */
  #initializeMediaBudget(declaration: MediaCapacityDeclaration): number {
    // The common case is a database that already holds a budget: it is read, not
    // written, so opening a store does not take the write lock of a running Host.
    const existing = this.#readMediaBudget();
    if (existing !== null) {
      if (declaration.declared && declaration.value !== existing) {
        throw mediaCapacityConflict(declaration.value, existing, declaration.source);
      }
      return existing;
    }
    return this.atomic(() => {
      // NL-011-A9: the record is read again INSIDE the write lock. The read above may
      // have found nothing while another process committed the record in the meantime,
      // and the decision may only be taken on the row as it is under the lock.
      const record = this.#readMediaBudget();
      if (record !== null) {
        // The record is the authority and it is there: the declaration is compared with
        // it exactly. The history does not take part — it may lower the first write of
        // a database, never a value that is already persisted.
        if (declaration.declared && declaration.value !== record) {
          throw mediaCapacityConflict(declaration.value, record, declaration.source);
        }
        return record;
      }
      // This connection really is the first one to write the record of this database,
      // so the history may lower the candidate: an old database is never given a budget
      // larger than the one it has already run at. Nothing is persisted yet, so there
      // is nothing for a declaration to contradict.
      const floor = this.#mediaBudgetFloor();
      const initial = floor === null ? declaration.value : Math.min(declaration.value, floor);
      this.#db.prepare(`INSERT OR IGNORE INTO host_media_budget(id,capacity,source,actor,updated_at)
        VALUES(1,?,?,?,?)`)
        .run(initial, declaration.source, "", new Date().toISOString());
      const written = this.#readMediaBudget();
      if (written === null) throw new Error("HOST_MEDIA_BUDGET_MISSING");
      return written;
    });
  }

  /**
   * The smallest budget this database has already been claimed under.
   *
   * The budget in force is written into the payload of every media claim event, so the
   * floor is durable: a second Host process on the same database reads it after a
   * restart. Events that are not media claims carry no budget and do not constrain it.
   *
   * NL-011-A8: this is the history of the database, not its configuration. It is read
   * once, when the budget is initialized for the first time, and it never lowers a claim.
   */
  #mediaBudgetFloor(): number | null {
    const row = this.#db.prepare(`SELECT MIN(CASE WHEN json_valid(e.payload_json)
      THEN CAST(json_extract(e.payload_json,'$.media.budget') AS INTEGER) END) AS floor
      FROM job_event e WHERE e.type='running'`).get() as { floor?: number | null } | undefined;
    const value = row?.floor;
    return value === null || value === undefined ? null : Number(value);
  }

  /**
   * How many local-media jobs this database is already running.
   *
   * Derived from the lease facts in `job`, never from a counter in memory: a `running`
   * job holds the resource, and a `cancel_requested` job that still holds a lease keeps
   * holding it until the producer finishes or the existing recovery path takes it back.
   * A cancelled job with no lease holds nothing, and a queued job pending cancellation is
   * not claimable either.
   */
  #mediaOccupancy(): number {
    const kinds = MEDIA_RESOURCE_KINDS.map(() => "?").join(",");
    const row = this.#db.prepare(`SELECT COUNT(*) AS n FROM job
      WHERE kind IN (${kinds})
        AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))`)
      .get(...MEDIA_RESOURCE_KINDS) as { n?: number } | undefined;
    return Number(row?.n ?? 0);
  }

  /**
   * The next job this database may run, chosen from the durable facts of every producer.
   *
   * A job qualifies only when the Job row and the committed facts of exactly one producer
   * agree: that producer wrote the input, the project matches, the job kind matches, and
   * the run the work belongs to is still alive. A queued job nobody can consume — an old
   * orphan, a work item of a finished run, a job whose producer facts disagree — is left
   * alone, so it never takes the head of the global queue. Two producers claiming one job
   * is refused rather than guessed at.
   */
  #nextMediaCandidate():
    { readonly job_id: string; readonly producer: MediaProducer } | undefined {
    const rows = this.#db.prepare(`SELECT job_id, project_id, kind, created_at FROM job
      WHERE state='queued' AND kind IN (${MEDIA_RESOURCE_KINDS.map(() => "?").join(",")})`)
      .all(...MEDIA_RESOURCE_KINDS) as Array<Record<string, unknown>>;
    const eligible: Array<{ job_id: string; project_id: string; created_at: string; producer: MediaProducer }> = [];
    for (const row of rows) {
      const jobId = String(row.job_id);
      const projectId = String(row.project_id);
      const kind = String(row.kind);
      const owners: MediaProducer[] = [];
      if (this.#isCreatedTaskCandidate(jobId, projectId, kind)) owners.push("created_task");
      if (this.#isCreatedPreviewCandidate(jobId, projectId, kind)) owners.push("created_preview");
      if (this.#isMaterializeCandidate(jobId, projectId, kind)) owners.push("materialize");
      if (this.#isProjectCreationCandidate(jobId, projectId, kind)) owners.push("project_creation");
      if (owners.length !== 1) continue;
      eligible.push({ job_id: jobId, project_id: projectId, created_at: String(row.created_at), producer: owners[0]! });
    }
    if (eligible.length === 0) return undefined;
    return this.#orderMediaCandidates(eligible);
  }

  /**
   * The created-task producer's own facts.
   *
   * The input row is the reservation the workflow made, and it is what the producer's own
   * candidate query joins with the queued job. The reserved kind is the kind the job row
   * carries, so a job that changed its kind under the producer is not taken by it.
   *
   * Nothing else is required. The producer settles a task it turns out not to be able to
   * execute, so a task of a run that is gone still has an owner here: refusing it in the
   * admission would strand it in the queue instead.
   *
   * The one exception is the research template. A Host without the research profile can
   * never execute such a task, and work that no instance of this Host can execute must not
   * hold the head of the global queue. The preview producer applies the same rule.
   */
  #isCreatedTaskCandidate(jobId: string, projectId: string, kind: string): boolean {
    if (!this.#tableExists("created_task_input")) return false;
    const input = this.#db.prepare(`SELECT project_id, run_id, job_kind FROM created_task_input WHERE job_id=?`)
      .get(jobId) as Record<string, unknown> | undefined;
    if (!input) return false;
    if (String(input.project_id) !== projectId || String(input.job_kind) !== kind) return false;
    if (!this.#tableExists("cp_a0_run")) return true;
    const run = this.#db.prepare(`SELECT template_id FROM cp_a0_run WHERE project_id=? AND run_id=?`)
      .get(projectId, String(input.run_id)) as Record<string, unknown> | undefined;
    if (!run) return true;
    return String(run.template_id) !== RESEARCH_TEMPLATE_ID || this.#mediaResearchEnabled;
  }

  /**
   * The created-preview producer's own facts.
   *
   * The input row alone is not enough: the preview belongs to a prepared source, and the
   * prepared source belongs to a run. The run must still be in a state the producer itself
   * renders in, the step must be one the producer renders, and the research profile must
   * be available for a research run — the same rules its own candidate query applies, read
   * here from the committed facts instead of from the caller's memory.
   *
   * A preview that fails any of them is work nobody can do. It must not take the head of
   * the global queue: the producer would take it, find it unusable and hand it back, and
   * the queue would stand still for ever.
   */
  #isCreatedPreviewCandidate(jobId: string, projectId: string, kind: string): boolean {
    if (kind !== "render") return false;
    if (!this.#tableExists("created_preview_input") || !this.#tableExists("created_prepared_source")
      || !this.#tableExists("cp_a0_run")) return false;
    const input = this.#db.prepare(`SELECT prepared_source_id FROM created_preview_input WHERE job_id=?`)
      .get(jobId) as Record<string, unknown> | undefined;
    if (!input) return false;
    const source = this.#db.prepare(`SELECT project_id, execution_json FROM created_prepared_source WHERE prepared_source_id=?`)
      .get(String(input.prepared_source_id)) as Record<string, unknown> | undefined;
    if (!source || String(source.project_id) !== projectId) return false;
    let execution: { run_id?: unknown; step_id?: unknown };
    try { execution = JSON.parse(String(source.execution_json)) as { run_id?: unknown; step_id?: unknown }; }
    catch { return false; }
    const runId = typeof execution.run_id === "string" ? execution.run_id : "";
    if (runId === "") return false;
    const run = this.#db.prepare(`SELECT state, template_id FROM cp_a0_run WHERE project_id=? AND run_id=?`)
      .get(projectId, runId) as Record<string, unknown> | undefined;
    if (!run) return false;
    if (!(PREVIEW_CONSUMABLE_RUN_STATES as readonly string[]).includes(String(run.state))) return false;
    const research = String(run.template_id) === RESEARCH_TEMPLATE_ID;
    if (research && !this.#mediaResearchEnabled) return false;
    const stepId = typeof execution.step_id === "string" ? execution.step_id : "";
    if ((PREVIEW_CONSUMABLE_STEP_IDS as readonly string[]).includes(stepId)) return true;
    return research && stepId === PREVIEW_RESEARCH_STEP_ID;
  }

  /**
   * The materialize producer's own facts.
   *
   * `materialization.job_id` is not unique in an old database, so more than one row for a
   * job is an ambiguity: the job is refused instead of being resolved by taking the
   * first row that happens to match.
   */
  #isMaterializeCandidate(jobId: string, projectId: string, kind: string): boolean {
    if (kind !== "materialize") return false;
    if (!this.#tableExists("materialization")) return false;
    const rows = this.#db.prepare(`SELECT project_id, state FROM materialization WHERE job_id=?`)
      .all(jobId) as Array<Record<string, unknown>>;
    if (rows.length !== 1) return false;
    const row = rows[0]!;
    if (String(row.project_id) !== projectId) return false;
    return (MATERIALIZATION_CONSUMABLE_STATES as readonly string[]).includes(String(row.state));
  }

  /**
   * The direct project-creation path.
   *
   * `ProjectCreationStore` reserves the `snapshot_publish` job, the journal transaction
   * and the bootstrap command itself, so this job has no `created_task_input` row and
   * must never be given one. The binding is read from those three records: the command
   * owns the project, its accepted receipt names this job, and the journal transaction
   * of that command names the same job. A snapshot job without that binding is not
   * claimable by anybody.
   */
  #isProjectCreationCandidate(jobId: string, projectId: string, kind: string): boolean {
    if (kind !== "snapshot_publish") return false;
    if (!this.#tableExists("cp_a0_bootstrap_command") || !this.#tableExists("project_transaction")) return false;
    const commands = this.#db.prepare(`SELECT command_id, state, response_json FROM cp_a0_bootstrap_command WHERE reserved_project_id=?`)
      .all(projectId) as Array<Record<string, unknown>>;
    if (commands.length !== 1) return false;
    const command = commands[0]!;
    if (!(["reserved", "staging"] as readonly string[]).includes(String(command.state))) return false;
    let accepted: { job_id?: unknown } | undefined;
    try { accepted = (JSON.parse(String(command.response_json)) as { accepted?: { job_id?: unknown } }).accepted; }
    catch { return false; }
    if (!accepted || accepted.job_id !== jobId) return false;
    const transactions = this.#db.prepare(`SELECT state, request_json FROM project_transaction WHERE project_id=? AND kind='snapshot_publish'`)
      .all(projectId) as Array<Record<string, unknown>>;
    const matching = transactions.filter((row) => {
      try {
        const envelope = JSON.parse(String(row.request_json)) as { job_id?: unknown; command_id?: unknown };
        return envelope.job_id === jobId && envelope.command_id === String(command.command_id);
      } catch { return false; }
    });
    if (matching.length !== 1) return false;
    return (["received", "preconditions_checked", "staged", "validated", "prepared"] as readonly string[])
      .includes(String(matching[0]!.state));
  }

  /**
   * Order the candidates: by project rotation first, then by enqueue order.
   *
   * The rotation comes from the durable claim events. A project that never took a media
   * job goes before every project that did; after that the project that ran longest ago
   * goes next. Inside one project the order is the persistent enqueue moment and then the
   * job id, which is the only ordering the durable facts can prove.
   */
  #orderMediaCandidates(candidates: Array<{ job_id: string; project_id: string; created_at: string; producer: MediaProducer }>):
    { readonly job_id: string; readonly producer: MediaProducer } | undefined {
    const lastClaim = this.#mediaProjectLastClaim();
    const byProject = new Map<string, typeof candidates>();
    for (const item of candidates) {
      const list = byProject.get(item.project_id) ?? [];
      list.push(item);
      byProject.set(item.project_id, list);
    }
    const projects = [...byProject.keys()].sort((a, b) => {
      const left = lastClaim.get(a) ?? null;
      const right = lastClaim.get(b) ?? null;
      if (left === null && right === null) return a < b ? -1 : a > b ? 1 : 0;
      if (left === null) return -1;
      if (right === null) return 1;
      if (left !== right) return left < right ? -1 : 1;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    for (const project of projects) {
      const list = byProject.get(project)!;
      list.sort((x, y) => {
        if (x.created_at !== y.created_at) return x.created_at < y.created_at ? -1 : 1;
        return x.job_id < y.job_id ? -1 : x.job_id > y.job_id ? 1 : 0;
      });
      const first = list[0];
      if (first !== undefined) return { job_id: first.job_id, producer: first.producer };
    }
    return undefined;
  }

  /**
   * When each project last took a media job, from the durable claim events.
   *
   * The `running` event is written inside the same transaction as the lease, so it is the
   * record of a claim that actually happened. Its `event_id` is the durable insertion
   * order of this database: a timestamp is not, because two claims can share a
   * millisecond and a clock can move backwards.
   */
  #mediaProjectLastClaim(): Map<string, number | null> {
    const kinds = MEDIA_RESOURCE_KINDS.map(() => "?").join(",");
    const rows = this.#db.prepare(`SELECT j.project_id AS project_id, MAX(e.event_id) AS last_claim
      FROM job_event e JOIN job j ON j.job_id=e.job_id
      WHERE e.type='running' AND j.kind IN (${kinds}) GROUP BY j.project_id`)
      .all(...MEDIA_RESOURCE_KINDS) as Array<Record<string, unknown>>;
    const claims = new Map<string, number | null>();
    for (const row of rows) {
      const last = row.last_claim === null || row.last_claim === undefined ? null : Number(row.last_claim);
      claims.set(String(row.project_id), last);
    }
    return claims;
  }

  /** Whether this database has the named table. A producer's table may not exist yet. */
  #tableExists(name: string): boolean {
    return this.#db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?")
      .get(name) !== undefined;
  }

  /**
   * Compare-and-set lease renewal.
   *
   * Every predicate matters and each one has bitten: `state='running'` so a terminal or
   * cancelled job cannot be resurrected, `lease_owner=?` so a different worker cannot keep
   * a lease alive, and `attempt=?` so an owner whose attempt was superseded cannot renew —
   * a worker that lost its lease and was requeued comes back with the *same* owner name and
   * would otherwise hold the lease forever. The expiry is extended from now, not from the
   * old value, so a renewal cannot resurrect an already-expired lease.
   */
  renewLease(jobId: string, owner: string, attempt: number, now: number, expiresAt: number): boolean {
    const result = this.#db.prepare(`UPDATE job SET lease_expires_at=?, updated_at=?
      WHERE job_id=? AND state='running' AND lease_owner=? AND attempt=? AND lease_expires_at>?`)
      // Epoch milliseconds, matching every other lease timestamp in this table. Writing an
      // ISO string here puts TEXT into an INTEGER-affinity column, and every later numeric
      // comparison against it then succeeds vacuously.
      .run(expiresAt, new Date(now).toISOString(), jobId, owner, attempt, now);
    return Number(result.changes) === 1;
  }

  /**
   * Whether this worker still holds an unexpired lease. Called at every boundary where a
   * late worker could otherwise publish something nobody can attribute.
   */
  holdsLease(jobId: string, owner: string, attempt: number, now: number): boolean {
    const row = this.#db.prepare(`SELECT 1 FROM job
      WHERE job_id=? AND state='running' AND lease_owner=? AND attempt=? AND lease_expires_at>?`)
      .get(jobId, owner, attempt, now);
    return row !== undefined;
  }

  releaseLease(jobId: string, owner: string, now: number): boolean {
    const result = this.#db.prepare(`UPDATE job SET state='queued', lease_owner=NULL, lease_expires_at=NULL, updated_at=?
      WHERE job_id=? AND lease_owner=? AND state='running'`)
      .run(new Date(now).toISOString(), jobId, owner);
    return Number(result.changes) === 1;
  }

  /** Recover only the exact expired running lease observed inside the caller's transaction. */
  requeueExpiredObservedLease(jobId: string, owner: string | null, attempt: number,
    expectedExpiry: number, now = new Date()): boolean {
    const result = this.#db.prepare(`UPDATE job SET state='queued', lease_owner=NULL,
      lease_expires_at=NULL, updated_at=? WHERE job_id=? AND state='running'
      AND lease_owner IS ? AND attempt=? AND lease_expires_at=? AND lease_expires_at<=?`)
      .run(now.toISOString(), jobId, owner, attempt, expectedExpiry, now.getTime());
    return Number(result.changes) === 1;
  }

  /** An orphan cancel has no callback owner. Never settle a different attempt/expiry. */
  completeUnownedCancellation(jobId: string, attempt: number,
    expectedExpiry: number | null, now = new Date()): boolean {
    const result = this.#db.prepare(`UPDATE job SET state='cancelled', lease_owner=NULL,
      lease_expires_at=NULL, updated_at=? WHERE job_id=? AND state='cancel_requested'
      AND lease_owner IS NULL AND attempt=? AND lease_expires_at IS ?
      AND (lease_expires_at IS NULL OR lease_expires_at<=?)`)
      .run(now.toISOString(), jobId, attempt, expectedExpiry, now.getTime());
    return Number(result.changes) === 1;
  }

  expiredLeases(now: number): Array<{ job_id: string; project_id: string; state: JobState;
    attempt: number; max_attempts: number }> {
    return (this.#db.prepare(`SELECT job_id, project_id, state, attempt, max_attempts FROM job
      WHERE state IN ('running','cancel_requested') AND lease_expires_at IS NOT NULL
      AND lease_expires_at<=? ORDER BY job_id`)
      .all(now) as Array<{ job_id: string; project_id: string; state: JobState;
        attempt: number; max_attempts: number }>);
  }

  /**
   * Take a lease nobody is holding any more. Returns it to `queued` while attempts remain so
   * another worker can pick it up; the caller turns exhaustion into attention. A reclaimed
   * job is never `succeeded` and never silently retried past its ceiling.
   */
  reclaimLease(jobId: string, requeue: boolean, now = new Date()): boolean {
    const result = this.#db.prepare(`UPDATE job SET lease_owner=NULL, lease_expires_at=NULL,
      state=?, updated_at=? WHERE job_id=? AND state IN ('running','cancel_requested')`)
      .run(requeue ? "queued" : "attention", now.toISOString(), jobId);
    return Number(result.changes) === 1;
  }

  setJobState(jobId: string, state: JobState, at: string, terminalReason = "",
    links: { proposal_id?: string; comparison_id?: string; error_json?: string } = {}): void {
    // The result identifiers and the error live on the job so GET /api/jobs/:id keeps
    // returning exactly what the legacy in-memory store returned (AC-019).
    //
    // NL-011 · a terminal job holds NO lease. The lease is the one thing that says
    // "this worker owns this job"; a job that can never move again has no owner. A
    // terminal row that kept its lease looked busy to every reader that counts leases,
    // and the reaper never saw it: `expiredLeases` only looks at `running` and
    // `cancel_requested`, so a stale lease on a `failed` job was permanent.
    // `cancel_requested` is NOT terminal: the worker that holds the lease still has to
    // settle that cancellation, so its lease stays until it does.
    const terminal = TERMINAL_JOB_STATES.has(state);
    this.#db.prepare(`UPDATE job SET state=?, terminal_reason=?, updated_at=?,
      proposal_id=COALESCE(?, proposal_id), comparison_id=COALESCE(?, comparison_id),
      error_json=COALESCE(?, error_json),
      lease_owner=CASE WHEN ? THEN NULL ELSE lease_owner END,
      lease_expires_at=CASE WHEN ? THEN NULL ELSE lease_expires_at END
      WHERE job_id=?`)
      .run(state, terminalReason, at, links.proposal_id ?? null, links.comparison_id ?? null,
        links.error_json ?? null, terminal ? 1 : 0, terminal ? 1 : 0, jobId);
  }

  /** Only a running job may be finalised; returns false when it moved on underneath us. */
  completeCallback(jobId: string, owner: string, attempt: number, state: JobState, costStatus: "unknown" | "known",
    providerReceipt: string, terminalReason: string, comparisonId?: string, error?: ApiError,
    now = new Date()): boolean {
    const result = this.#db.prepare(`UPDATE job SET state=?, cost_status=?, provider_receipt_json=?,
      terminal_reason=?, comparison_id=COALESCE(?, comparison_id), error_json=COALESCE(?, error_json),
      lease_owner=NULL, lease_expires_at=NULL, updated_at=?
      WHERE job_id=? AND state='running' AND lease_owner=? AND attempt=?`)
      .run(state, costStatus, providerReceipt, terminalReason, comparisonId ?? null,
        error === undefined ? null : JSON.stringify(error), now.toISOString(), jobId, owner, attempt);
    return Number(result.changes) === 1;
  }

  completeCancelledCallback(jobId: string, owner: string, attempt: number, now = new Date()): boolean {
    const result = this.#db.prepare(`UPDATE job SET state='cancelled', lease_owner=NULL,
      lease_expires_at=NULL, updated_at=? WHERE job_id=? AND state='cancel_requested'
      AND lease_owner=? AND attempt=?`).run(now.toISOString(), jobId, owner, attempt);
    return Number(result.changes) === 1;
  }

  /**
   * NL-011-A2 · settle a proposal job and record its comparison in one transaction.
   *
   * The comparison is the job's result and the job's terminal state is the only thing
   * that makes a result readable. Writing them apart leaves two windows that both end in
   * a lie: a result that is readable while its job is still running, and a job that says
   * `succeeded` while its result is missing. So both are written here, in one write
   * transaction, and the result becomes readable exactly when the job is settled.
   *
   * Every predicate is checked against the row as it is at this moment, never against a
   * value the caller read earlier:
   *
   * - `state='running'`: a cancelled, reclaimed or already terminal job is never revived;
   * - `kind`: only a proposal job is settled by this method; every other kind keeps the
   *   lifecycle its own settlement already had;
   * - `lease_owner` and `attempt`: a superseded attempt or a foreign worker never wins;
   * - `lease_expires_at > now`: an expired lease is not a lease.
   *
   * The clock starts *inside* the transaction, after the write lock is held. A lease that
   * expired while this call was waiting for the lock is expired now, and the settlement
   * is refused — which is the whole point of checking here rather than before.
   */
  settleProposalComparison(input: {
    readonly jobId: string;
    readonly owner: string;
    readonly attempt: number;
    readonly kind: string;
    readonly comparisonId: string;
    readonly receiptJson: string;
    readonly costStatus: "unknown" | "known";
    readonly terminalReason: string;
    readonly message: string;
  }): { applied: boolean; reason: string; event?: JobEventRecord } {
    // The receipt is bounded. A result that does not fit is refused, never truncated: a
    // truncated comparison is a different comparison, and publishing one under the same
    // identifier would be a lie. The check is on the input, so it happens before the
    // write lock is taken.
    if (Buffer.byteLength(input.receiptJson, "utf8") > PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES) {
      return { applied: false, reason: "RECEIPT_TOO_LARGE" };
    }
    return this.atomic<{ applied: boolean; reason: string; event?: JobEventRecord }>(() => {
      const now = new Date();
      const row = this.#db.prepare(
        "SELECT state, kind, lease_owner, attempt, lease_expires_at FROM job WHERE job_id=?")
        .get(input.jobId) as Record<string, unknown> | undefined;
      if (row === undefined) return { applied: false, reason: "JOB_MISSING" };
      if (String(row.kind) !== input.kind) return { applied: false, reason: "KIND_MISMATCH" };
      if (String(row.state) !== "running") return { applied: false, reason: "STATE_NOT_RUNNING" };
      if (row.lease_owner === null || String(row.lease_owner) !== input.owner) {
        return { applied: false, reason: "OWNER_MISMATCH" };
      }
      if (Number(row.attempt) !== input.attempt) return { applied: false, reason: "ATTEMPT_MISMATCH" };
      const expiresAt = row.lease_expires_at === null || row.lease_expires_at === undefined
        ? null : Number(row.lease_expires_at);
      if (expiresAt === null || expiresAt <= now.getTime()) return { applied: false, reason: "LEASE_EXPIRED" };
      const changed = this.#db.prepare(`UPDATE job SET state='succeeded', cost_status=?, provider_receipt_json=?,
        terminal_reason=?, comparison_id=COALESCE(?, comparison_id), lease_owner=NULL, lease_expires_at=NULL,
        updated_at=? WHERE job_id=? AND state='running' AND lease_owner=? AND attempt=? AND lease_expires_at>?`)
        .run(input.costStatus, input.receiptJson, input.terminalReason, input.comparisonId,
          now.toISOString(), input.jobId, input.owner, input.attempt, now.getTime());
      if (Number(changed.changes) !== 1) return { applied: false, reason: "RACE_LOST" };
      const event = this.appendJobEvent(input.jobId, "succeeded", now.toISOString(),
        { message: input.message, comparison_id: input.comparisonId }, true);
      return { applied: true, reason: "SETTLED", event };
    });
  }

  /**
   * The comparison a settled job recorded, or `undefined` when no settled job owns it.
   *
   * This is the durable read authority for a comparison. A row that carries another
   * kind's receipt, or a receipt written by an older Host, carries no comparison and
   * answers `undefined` — it never answers with a partial result.
   */
  readRecordedProposalComparison(comparisonId: string): unknown | undefined {
    const row = this.#db.prepare(
      "SELECT provider_receipt_json FROM job WHERE comparison_id=? AND state='succeeded' ORDER BY updated_at DESC, rowid DESC LIMIT 1")
      .get(comparisonId) as { provider_receipt_json?: unknown } | undefined;
    if (row === undefined) return undefined;
    const raw = row.provider_receipt_json;
    if (typeof raw !== "string") return undefined;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return undefined; }
    return proposalComparisonFromReceipt(parsed);
  }

  quarantine(jobId: string, artifact: string, receipt: string, now = new Date()): void {
    this.#db.prepare(`UPDATE job SET quarantined_artifact_json=?, quarantined_receipt_json=?, updated_at=?
      WHERE job_id=?`).run(artifact, receipt, now.toISOString(), jobId);
  }

  appendJobEvent(jobId: string, type: JobState, at: string,
    extra: { message?: string; proposal_id?: string; comparison_id?: string; error?: unknown;
      /** NL-011-A4 · the budget in force when a media claim was taken. Durable, so a
       * second Host process on the same database reads the same budget. */
      media?: { readonly budget: number; readonly producer: string } } = {},
    withinTransaction = false): JobEventRecord {
    if (!withinTransaction) this.#db.exec("BEGIN IMMEDIATE");
    try {
      const next = Number((this.#db.prepare(
        "SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM job_event WHERE job_id=?").get(jobId) as { next: number }).next);
      const payload = { message: extra.message, proposal_id: extra.proposal_id,
        comparison_id: extra.comparison_id, error: extra.error, media: extra.media };
      const result = this.#db.prepare(
        "INSERT INTO job_event(job_id, seq, type, payload_json, created_at) VALUES(?,?,?,?,?)")
        .run(jobId, next, type, JSON.stringify(payload), at);
      if (!withinTransaction) this.#db.exec("COMMIT");
      // Assign rather than spread, so an absent optional is absent rather than undefined.
      const record: JobEventRecord = {
        event_id: Number(result.lastInsertRowid), job_id: jobId, seq: next, type, at,
      };
      if (extra.message !== undefined) record.message = extra.message;
      if (extra.proposal_id !== undefined) record.proposal_id = extra.proposal_id;
      if (extra.comparison_id !== undefined) record.comparison_id = extra.comparison_id;
      if (extra.error !== undefined) record.error = extra.error as ApiError;
      return record;
    } catch (error) {
      if (!withinTransaction) this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  jobEventsAfter(jobId: string, after: number, limit: number): JobEventRecord[] {
    return (this.#db.prepare(
      "SELECT * FROM job_event WHERE job_id=? AND seq > ? ORDER BY seq LIMIT ?").all(jobId, after, limit) as Array<Record<string, unknown>>)
      .map((row) => {
        const payload = JSON.parse(String(row.payload_json)) as {
          message?: string; proposal_id?: string; comparison_id?: string; error?: JobEventRecord["error"];
        };
        return {
          event_id: Number(row.event_id), job_id: String(row.job_id), seq: Number(row.seq),
          type: String(row.type) as JobState, at: String(row.created_at),
          ...(payload.message === undefined ? {} : { message: payload.message }),
          ...(payload.proposal_id === undefined ? {} : { proposal_id: payload.proposal_id }),
          ...(payload.comparison_id === undefined ? {} : { comparison_id: payload.comparison_id }),
          ...(payload.error === undefined ? {} : { error: payload.error }),
        };
      });
  }

  // ── locks (M2.2 §5) ────────────────────────────────────────────────────────────────

  upsertLock(row: {
    lock_id: string; project_id: string; lock_type: string; scope: string; target_id: string;
    start_frame: number; end_frame_exclusive: number; owner: string; reason: string;
    control_revision: number; active: boolean; created_at: string; updated_at: string;
  }): void {
    this.#db.prepare(`INSERT INTO project_lock(
      lock_id, project_id, lock_type, scope, target_id, start_frame, end_frame_exclusive,
      owner, reason, control_revision, active, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(row.lock_id, row.project_id, row.lock_type, row.scope, row.target_id, row.start_frame,
        row.end_frame_exclusive, row.owner, row.reason, row.control_revision, row.active ? 1 : 0,
        row.created_at, row.updated_at);
  }

  /**
   * The installation's persistent actor identity (04 §4).
   *
   * A lock owner is an *installation*, not a process. M5's V1 is a single-operator model,
   * and an owner that changed on every restart would make every lock a stranger's, so the
   * row is created once and never rotated.
   *
   * The UUID is never published: the API exposes a fixed label instead, so the identity is
   * durable without being a credential. The row lives in the project's own database — one
   * database, one authority — and is created on first use, which for a desktop install is
   * the install itself.
   */
  hostIdentity(now = new Date()): string {
    const existing = this.#db.prepare("SELECT actor_uuid FROM host_identity WHERE id=1").get() as
      { actor_uuid?: unknown } | undefined;
    if (existing !== undefined && typeof existing.actor_uuid === "string" && existing.actor_uuid !== "") {
      return existing.actor_uuid;
    }
    this.#db.prepare("INSERT OR IGNORE INTO host_identity(id, actor_uuid, created_at) VALUES(1,?,?)")
      .run(randomUUID(), now.toISOString());
    const row = this.#db.prepare("SELECT actor_uuid FROM host_identity WHERE id=1").get() as { actor_uuid: string };
    return row.actor_uuid;
  }

  /**
   * M5's strict control-revision CAS for a lock mutation (04 §4).
   *
   * `createLockWithControlRevision` above only ever moves the counter forward, which is
   * right for an internal change and wrong for a client-driven mutation: two clients that
   * read the same control revision must not both succeed. So the comparison, the lock
   * row, the `+1` and the `lock.changed` outbox row are one `BEGIN IMMEDIATE`, and a
   * stale base changes nothing at all.
   *
   * This method does not open a transaction of its own: the caller owns it, because the
   * idempotency response has to land in the same commit (04 §4).
   */
  createLockWithControlRevisionCas(row: {
    lock_id: string; project_id: string; lock_type: string; scope: string; target_id: string;
    start_frame: number; end_frame_exclusive: number; owner: string; reason: string;
    created_at: string; updated_at: string;
  }, baseControlRevision: number): number {
    this.#requireProjectRow(row.project_id);
    const current = this.#currentControlRevision(row.project_id);
    if (current !== baseControlRevision) {
      throw new HttpError(409, "REVISION_CONFLICT",
        "The control revision has moved since the request was prepared",
        { expected_control_revision: baseControlRevision, current_control_revision: current });
    }
    this.#db.prepare(
      "UPDATE project_state SET control_revision=CAST(control_revision AS INTEGER)+1, updated_at=? WHERE project_id=?",
    ).run(row.updated_at, row.project_id);
    const controlRevision = current + 1;
    this.upsertLock({ ...row, control_revision: controlRevision, active: true });
    this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES('lock.changed',?,?,?)")
      .run(row.project_id, JSON.stringify({ project_id: row.project_id, lock_id: row.lock_id,
        active: true, control_revision: controlRevision }), row.updated_at);
    return controlRevision;
  }

  /**
   * The release half of the strict CAS. Same shape as the create half, and the same
   * guarantee: a stale base revision leaves the lock, the counter and the outbox alone.
   */
  deactivateLockWithControlRevisionCas(lockId: string, baseControlRevision: number,
    now = new Date()): number {
    const lock = this.readLock(lockId);
    if (lock === undefined) throw new HttpError(404, "NOT_FOUND", "Lock not found");
    this.#requireProjectRow(lock.project_id);
    const at = now.toISOString();
    const current = this.#currentControlRevision(lock.project_id);
    if (current !== baseControlRevision) {
      throw new HttpError(409, "REVISION_CONFLICT",
        "The control revision has moved since the request was prepared",
        { expected_control_revision: baseControlRevision, current_control_revision: current });
    }
    this.#db.prepare(
      "UPDATE project_state SET control_revision=CAST(control_revision AS INTEGER)+1, updated_at=? WHERE project_id=?",
    ).run(at, lock.project_id);
    this.deactivateLock(lockId, now);
    const controlRevision = current + 1;
    this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES('lock.changed',?,?,?)")
      .run(lock.project_id, JSON.stringify({ project_id: lock.project_id, lock_id: lockId,
        active: false, control_revision: controlRevision }), at);
    return controlRevision;
  }

  #currentControlRevision(projectId: string): number {
    const row = this.#db.prepare("SELECT control_revision FROM project_state WHERE project_id=?").get(projectId) as
      { control_revision?: unknown } | undefined;
    return Number(row?.control_revision ?? 0);
  }

  /**
   * The project must already exist.
   *
   * The old `ensureProject` call would *create* a project row as a side effect of a lock
   * mutation, which would make a CAS failure leave a row behind — and a row for a project
   * nobody activated is exactly the kind of orphan state M5 must not create. So the CAS
   * refuses a project it cannot find.
   */
  #requireProjectRow(projectId: string): void {
    const row = this.#db.prepare("SELECT 1 AS present FROM project_state WHERE project_id=?").get(projectId) as
      { present?: unknown } | undefined;
    if (row === undefined) {
      throw new HttpError(404, "NOT_FOUND", "Project not found", undefined, projectId);
    }
  }

  createLockWithControlRevision(row: {
    lock_id: string; project_id: string; lock_type: string; scope: string; target_id: string;
    start_frame: number; end_frame_exclusive: number; owner: string; reason: string;
    created_at: string; updated_at: string;
  }, initialRevision: number): number {
    this.ensureProject(row.project_id, initialRevision);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare("UPDATE project_state SET control_revision=control_revision+1, updated_at=? WHERE project_id=?")
        .run(row.updated_at, row.project_id);
      const controlRevision = this.controlRevision(row.project_id, initialRevision);
      this.upsertLock({ ...row, control_revision: controlRevision, active: true });
      this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES('lock.changed',?,?,?)")
        .run(row.project_id, JSON.stringify({ project_id: row.project_id, lock_id: row.lock_id,
          active: true, control_revision: controlRevision }), row.updated_at);
      this.#db.exec("COMMIT");
      return controlRevision;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  deactivateLockWithControlRevision(lockId: string, initialRevision: number, now = new Date()): number {
    const lock = this.readLock(lockId);
    if (lock === undefined) throw new HttpError(404, "NOT_FOUND", "Lock not found");
    this.ensureProject(lock.project_id, initialRevision);
    const at = now.toISOString();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare("UPDATE project_state SET control_revision=control_revision+1, updated_at=? WHERE project_id=?")
        .run(at, lock.project_id);
      this.deactivateLock(lockId, now);
      const controlRevision = this.controlRevision(lock.project_id, initialRevision);
      this.#db.prepare("INSERT INTO outbox(topic, project_id, payload_json, created_at) VALUES('lock.changed',?,?,?)")
        .run(lock.project_id, JSON.stringify({ project_id: lock.project_id, lock_id: lockId,
          active: false, control_revision: controlRevision }), at);
      this.#db.exec("COMMIT");
      return controlRevision;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  deactivateLock(lockId: string, now = new Date()): void {
    this.#db.prepare("UPDATE project_lock SET active=0, updated_at=? WHERE lock_id=? AND active=1")
      .run(now.toISOString(), lockId);
  }

  readLock(lockId: string): EngineLockRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM project_lock WHERE lock_id=?").get(lockId) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : engineLock(row);
  }

  activeLocks(projectId: string): EngineLockRecord[] {
    return (this.#db.prepare("SELECT * FROM project_lock WHERE project_id=? AND active=1 ORDER BY created_at")
      .all(projectId) as Array<Record<string, unknown>>).map(engineLock);
  }

  // ── engine bindings (folded in from the M2.1 store so there is one database) ──────────

  bindEngine(projectId: string, engine: string, engineUpstreamSha: string, migratedFrom: string | null,
    createdAt: string | Date = new Date()): void {
    const at = typeof createdAt === "string" ? createdAt : createdAt.toISOString();
    this.#db.prepare(`INSERT INTO engine_binding(
      project_id, engine, engine_upstream_sha, binding_version, created_at, migrated_from)
      VALUES(?,?,?,1,?,?)`).run(projectId, engine, engineUpstreamSha, at, migratedFrom);
  }

  readEngineBinding(projectId: string): EngineBindingRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM engine_binding WHERE project_id=?").get(projectId) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    return {
      project_id: String(row.project_id), engine: String(row.engine),
      engine_upstream_sha: String(row.engine_upstream_sha), binding_version: Number(row.binding_version),
      created_at: String(row.created_at),
      migrated_from: row.migrated_from === null || row.migrated_from === undefined ? null : String(row.migrated_from),
    };
  }

  allEngineBindings(): EngineBindingRecord[] {
    return (this.#db.prepare("SELECT project_id FROM engine_binding ORDER BY project_id").all() as Array<{ project_id: string }>)
      .map((row) => this.readEngineBinding(row.project_id))
      .filter((binding): binding is EngineBindingRecord => binding !== undefined);
  }

  /**
   * The committed source digest for a project, recorded once and never re-sampled.
   *
   * A read must compare the current source against THIS value. Recording the current value
   * as its own comparison baseline would make an external change undetectable, which is the
   * failure mode the external review raised as B-01. The baseline is what M2.2's commit
   * record will own; here it is established when the project is first registered.
   */
  ensureSourceBaseline(projectId: string, initialRevision: number, digest: string): string {
    this.ensureProject(projectId, initialRevision);
    const row = this.#db.prepare("SELECT source_digest FROM project_state WHERE project_id=?").get(projectId) as { source_digest?: string };
    const existing = row.source_digest ?? "";
    if (existing !== "") return existing;
    this.#db.prepare("UPDATE project_state SET source_digest=?, updated_at=? WHERE project_id=? AND source_digest=''")
      .run(digest, new Date().toISOString(), projectId);
    const committed = this.#db.prepare("SELECT source_digest FROM project_state WHERE project_id=?").get(projectId) as { source_digest: string };
    return committed.source_digest;
  }

  /**
   * Record an out-of-band source change and raise attention in one transaction. The
   * committed baseline is left untouched so the condition stays visible until recovery.
   */
  recordExternalSourceChange(projectId: string, observedDigest: string, initialRevision: number): void {
    this.ensureProject(projectId, initialRevision);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare(`UPDATE project_state
        SET attention=1, source_digest_observed=?, source_digest_detected_at=?, updated_at=?
        WHERE project_id=?`).run(observedDigest, new Date().toISOString(), new Date().toISOString(), projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  sourceBaseline(projectId: string): { committed: string; observed: string; detected_at: string } {
    const row = this.#db.prepare("SELECT source_digest, source_digest_observed, source_digest_detected_at FROM project_state WHERE project_id=?")
      .get(projectId) as Record<string, unknown> | undefined;
    if (!row) return { committed: "", observed: "", detected_at: "" };
    return { committed: String(row.source_digest ?? ""), observed: String(row.source_digest_observed ?? ""),
      detected_at: String(row.source_digest_detected_at ?? "") };
  }

  ensureProject(projectId: string, initialRevision: number): void {
    this.#db.prepare("INSERT OR IGNORE INTO project_state(project_id, revision, updated_at) VALUES(?,?,?)")
      .run(projectId, initialRevision, new Date().toISOString());
  }

  state(projectId: string, initialRevision: number,
    ignoredTransactionId?: string): { revision: number; visual_locked: boolean; attention: boolean } {
    this.ensureProject(projectId, initialRevision);
    const row = this.#db.prepare("SELECT revision, visual_locked FROM project_state WHERE project_id=?").get(projectId) as Record<string, unknown>;
    // The attention predicate lives in one place; the request gate and this read cannot drift.
    return { revision: Number(row.revision), visual_locked: Boolean(row.visual_locked),
      attention: this.recoveryGate(projectId, initialRevision, ignoredTransactionId) };
  }

  setVisualLock(projectId: string, initialRevision: number, locked: boolean): void {
    this.ensureProject(projectId, initialRevision);
    this.#db.prepare("UPDATE project_state SET visual_locked=?, updated_at=? WHERE project_id=?")
      .run(locked ? 1 : 0, new Date().toISOString(), projectId);
  }

  idempotent(projectId: string, key: string, requestHash: string): EditResponse | undefined {
    const row = this.idempotencyEntry(projectId, key);
    if (!row) return undefined;
    if (row.request_hash !== requestHash) throw new HttpError(409, "IDEMPOTENCY_KEY_CONFLICT", "The idempotency key was used for a different edit");
    return row.response;
  }

  idempotencyEntry(projectId: string, key: string): { request_hash: string; response: EditResponse } | undefined {
    const row = this.#db.prepare("SELECT request_hash, response_json FROM edit_idempotency WHERE project_id=? AND idempotency_key=?").get(projectId, key) as Record<string, unknown> | undefined;
    return row ? { request_hash: String(row.request_hash), response: JSON.parse(String(row.response_json)) as EditResponse } : undefined;
  }

  prepare(record: JournalRecord, idempotencyKey: string, initialRevision: number): EditResponse | undefined {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.ensureProject(record.project_id, initialRevision);
      const cached = this.idempotent(record.project_id, idempotencyKey, record.request_hash);
      if (cached) { this.#db.exec("COMMIT"); return cached; }
      const state = this.state(record.project_id, initialRevision, record.transaction_id);
      if (state.attention) throw new HttpError(423, "PROJECT_ATTENTION_REQUIRED", "The project requires transaction recovery");
      if (state.visual_locked) throw new HttpError(423, "TARGET_LOCKED", "The visual target is locked");
      if (state.revision !== record.base_revision) throw new HttpError(409, "REVISION_CONFLICT", "Project revision has changed");
      const now = new Date().toISOString();
      this.#db.prepare(`INSERT INTO edit_journal(
        transaction_id,project_id,correlation_id,state,request_json,request_hash,base_revision,authoring_id,
        before_fit,target_fit,source_before,run_before,narration_before,semantic_before,source_path,source_expected,studio_revision_before,
        compensation_attempt,manifest_sha,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(record.transaction_id, record.project_id, record.correlation_id, "prepared", record.request_json,
          record.request_hash, record.base_revision, record.authoring_id, record.before_fit, record.target_fit,
          record.source_before, record.run_before, record.narration_before, record.semantic_before, record.source_path, record.source_expected,
          record.studio_revision_before, 0, record.manifest_sha ?? "", now, now);
      this.#db.exec("COMMIT");
      return undefined;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  markSourceValidated(transactionId: string, sourceExpected?: string, now = new Date()): void {
    this.#state(transactionId, "source_validated", now);
    if (sourceExpected !== undefined) {
      this.#db.prepare("UPDATE edit_journal SET source_expected=?, updated_at=? WHERE transaction_id=?")
        .run(sourceExpected, now.toISOString(), transactionId);
    }
  }
  markMetadataCommitted(transactionId: string): void { this.#state(transactionId, "metadata_committed"); }
  markAborted(transactionId: string): void { this.#state(transactionId, "aborted"); }
  markCompensated(transactionId: string): void { this.#state(transactionId, "compensated"); }

  nextCompensationAttempt(transactionId: string): number {
    this.#db.prepare("UPDATE edit_journal SET compensation_attempt=compensation_attempt+1, updated_at=? WHERE transaction_id=?")
      .run(new Date().toISOString(), transactionId);
    const row = this.#db.prepare("SELECT compensation_attempt FROM edit_journal WHERE transaction_id=?").get(transactionId) as Record<string, unknown>;
    return Number(row.compensation_attempt);
  }

  markAttention(projectId: string, transactionId: string, errorCode: string, reason?: string, now = new Date()): void {
    const at = now.toISOString();
    // Attention can be raised before anything else has registered the project; without
    // this the UPDATE below would silently match nothing and the condition would be lost.
    this.ensureProject(projectId, 0);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      // The journal row is the actor's; an external change may be detected before any
      // transaction exists. The project flag must be set either way, so a missing or
      // already-terminal row is tolerated rather than rejected.
      const current = this.journal(transactionId);
      if (current !== undefined && current.state !== "attention"
        && ["prepared", "source_validated", "metadata_committed", "aborted", "compensated"].includes(current.state)) {
        this.advanceJournal("edit_journal", transactionId,
          ["prepared", "source_validated", "metadata_committed", "aborted", "compensated"],
          "attention", { error_code: errorCode }, now);
      }
      const detail = reason === undefined || reason === "" ? errorCode : reason;
      this.#db.prepare("UPDATE project_state SET attention=1, attention_reason=?, updated_at=? WHERE project_id=?")
        .run(detail === "" ? "UNKNOWN" : detail, at, projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  prepareAssetImport(record: AssetImportJournalRecord, initialRevision: number): { status: number; response: AssetImportResponse } | undefined {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.ensureProject(record.project_id, initialRevision);
      const existing = this.assetImportIdempotent(record.project_id, record.idempotency_key, record.request_hash);
      if (existing !== undefined) { this.#db.exec("COMMIT"); return existing; }
      const state = this.state(record.project_id, initialRevision);
      if (state.attention) throw new HttpError(423, "PROJECT_ATTENTION_REQUIRED", "The project requires transaction recovery");
      const now = new Date().toISOString();
      this.#db.prepare(`INSERT INTO asset_import_journal(
        transaction_id,project_id,correlation_id,idempotency_key,request_hash,state,asset_id,bytes_sha,
        manifest_before_sha,manifest_after_sha,manifest_before_json,manifest_after_json,bytes_created,
        created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(record.transaction_id, record.project_id, record.correlation_id, record.idempotency_key,
          record.request_hash, "prepared", record.asset_id, record.bytes_sha, record.manifest_before_sha,
          record.manifest_after_sha, record.manifest_before_json, record.manifest_after_json,
          record.bytes_created ? 1 : 0, now, now);
      this.#db.exec("COMMIT");
      return undefined;
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  assetImportIdempotent(projectId: string, key: string, requestHash: string): { status: number; response: AssetImportResponse } | undefined {
    const existing = this.#db.prepare("SELECT request_hash,state,response_status,response_json FROM asset_import_journal WHERE project_id=? AND idempotency_key=?")
      .get(projectId, key) as Record<string, unknown> | undefined;
    if (existing === undefined) return undefined;
    if (String(existing.request_hash) !== requestHash) {
      throw new HttpError(409, "IDEMPOTENCY_KEY_CONFLICT", "The idempotency key was used for a different asset import");
    }
    if (existing.state === "committed" && typeof existing.response_status === "number" && typeof existing.response_json === "string") {
      return { status: existing.response_status, response: JSON.parse(existing.response_json) as AssetImportResponse };
    }
    throw new HttpError(409, "IDEMPOTENCY_KEY_CONFLICT", "The asset import is incomplete and requires recovery");
  }

  markAssetImportBytesInstalled(transactionId: string, created: boolean, now = new Date()): void {
    this.#assetImportStep(transactionId, ["prepared"], "bytes_installed", { bytes_created: created ? 1 : 0 }, now);
  }

  /**
   * Route an asset-import step through the predecessor-checked helper while preserving the
   * error this subsystem has always raised, so the D4.2.1 contract tests keep asserting the
   * same thing they always did.
   */
  #assetImportStep(transactionId: string, from: readonly string[], to: string,
    patch: Readonly<Record<string, string | number | null | undefined>>, now: Date): void {
    try { this.advanceJournal("asset_import_journal", transactionId, from, to, patch, now); }
    catch (error) {
      if (String(error).includes("INVALID_JOURNAL_TRANSITION")) throw new Error("INVALID_ASSET_IMPORT_TRANSITION");
      throw error;
    }
  }

  markAssetImportManifestPublished(transactionId: string, now = new Date()): void {
    this.#assetImportStep(transactionId, ["bytes_installed"], "manifest_published", {}, now);
  }

  commitAssetImport(transactionId: string, status: number, response: AssetImportResponse, now = new Date()): void {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.assetImportJournal(transactionId);
      if (current?.state !== "manifest_published") {
        throw new Error("INVALID_ASSET_IMPORT_TRANSITION");
      }
      this.advanceJournal("asset_import_journal", transactionId, ["manifest_published"], "committed",
        { response_status: status, response_json: JSON.stringify(response) }, now);
      const row = this.#db.prepare("SELECT project_id FROM asset_import_journal WHERE transaction_id=?").get(transactionId) as { project_id?: string } | undefined;
      if (row?.project_id !== undefined && !this.#projectHasPending(row.project_id)) {
        this.#db.prepare("UPDATE project_state SET attention=0,updated_at=? WHERE project_id=?")
          .run(new Date().toISOString(), row.project_id);
      }
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  markAssetImportAborted(transactionId: string): void { this.#assetImportState(transactionId, "aborted", ["prepared", "bytes_installed"]); }
  markAssetImportCompensated(transactionId: string): void {
    this.#assetImportState(transactionId, "compensated", ["bytes_installed", "manifest_published", "attention"]);
  }

  markAssetImportAttention(projectId: string, transactionId: string, errorCode: string,
    reason?: string, now = new Date()): void {
    const at = now.toISOString();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.assetImportJournal(transactionId);
      if (current === undefined || current.project_id !== projectId
        || !["prepared", "bytes_installed", "manifest_published", "attention"].includes(current.state)) {
        throw new Error("INVALID_ASSET_IMPORT_TRANSITION");
      }
      if (current.state !== "attention") {
        this.advanceJournal("asset_import_journal", transactionId,
          ["prepared", "bytes_installed", "manifest_published"], "attention", { error_code: errorCode }, now);
      }
      const detail = reason === undefined || reason === "" ? errorCode : reason;
      this.#db.prepare("UPDATE project_state SET attention=1,attention_reason=?,updated_at=? WHERE project_id=?")
        .run(detail === "" ? "UNKNOWN" : detail, at, projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  incompleteAssetImports(): AssetImportJournalRecord[] {
    return (this.#db.prepare("SELECT * FROM asset_import_journal WHERE state IN ('prepared','bytes_installed','manifest_published','attention') ORDER BY created_at")
      .all() as Array<Record<string, unknown>>).map(assetImportRecord);
  }

  assetImportJournal(transactionId: string): AssetImportJournalRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM asset_import_journal WHERE transaction_id=?").get(transactionId) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : assetImportRecord(row);
  }

  commit(record: JournalRecord, idempotencyKey: string, response: EditResponse, now = new Date()): void {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.#db.prepare("SELECT revision FROM project_state WHERE project_id=?").get(record.project_id) as Record<string, unknown>;
      if (Number(current.revision) !== response.previous_revision) throw new HttpError(409, "REVISION_CONFLICT", "Project revision changed during commit");
      this.#db.prepare("UPDATE project_state SET revision=?, updated_at=? WHERE project_id=?")
        .run(response.new_revision, new Date().toISOString(), record.project_id);
      const responseJson = JSON.stringify(response);
      this.#db.prepare("INSERT INTO edit_idempotency(project_id,idempotency_key,request_hash,response_json) VALUES(?,?,?,?)")
        .run(record.project_id, idempotencyKey, record.request_hash, responseJson);
      this.#db.prepare("INSERT INTO revision_event(project_id,revision,transaction_id,changed,response_json,created_at) VALUES(?,?,?,?,?,?)")
        .run(record.project_id, response.new_revision, record.transaction_id, response.changed ? 1 : 0, responseJson, new Date().toISOString());
      this.advanceJournal("edit_journal", record.transaction_id, ["prepared", "source_validated"],
        "metadata_committed", {}, now);
      if (!this.#projectHasPending(record.project_id)) this.#db.prepare("UPDATE project_state SET attention=0, updated_at=? WHERE project_id=?")
        .run(new Date().toISOString(), record.project_id);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  incomplete(): JournalRecord[] {
    return this.#db.prepare("SELECT * FROM edit_journal WHERE state IN ('prepared','source_validated','attention') ORDER BY created_at")
      .all().map((row) => row as unknown as JournalRecord);
  }

  journal(transactionId: string): (JournalRecord & { error_code?: string }) | undefined {
    return this.#db.prepare("SELECT * FROM edit_journal WHERE transaction_id=?").get(transactionId) as unknown as (JournalRecord & { error_code?: string }) | undefined;
  }

  /**
   * M2.3 rollback: stop new writes for a project and quarantine what is in flight.
   * Returns the ids of the jobs that were moved to attention, so the rollback record can
   * name them instead of quietly dropping them.
   */
  stopWritesFor(projectId: string, at: string): string[] {
    const pending = (this.#db.prepare(
      "SELECT job_id FROM job WHERE project_id=? AND state IN ('queued','running','cancel_requested')")
      .all(projectId) as Array<{ job_id: string }>);
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      for (const job of pending) {
        this.#db.prepare(`UPDATE job SET state='attention', lease_owner=NULL, lease_expires_at=NULL,
          terminal_reason='QUARANTINED_FOR_ROLLBACK', updated_at=? WHERE job_id=?`).run(at, job.job_id);
      }
      this.#db.prepare("UPDATE project_state SET attention=1, attention_reason=?, updated_at=? WHERE project_id=?")
        .run("ROLLED_BACK_WRITES_STOPPED", at, projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
    return pending.map((job) => job.job_id);
  }

  /**
   * M2.3 activation: the new project's single active commit, its engine binding and its
   * committed source baseline, all in one transaction. The source project's rows are not
   * touched by this statement.
   */
  commitMigrationTarget(input: {
    migrationId: string; projectId: string; revision: number; snapshotId: string;
    sourceDigest: string; engine: string; now?: Date;
  }): void {
    const at = (input.now ?? new Date()).toISOString();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db.prepare("INSERT INTO project_state(project_id, revision, updated_at) VALUES(?,?,?) ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision, updated_at=excluded.updated_at")
        .run(input.projectId, input.revision, at);
      this.#db.prepare("INSERT INTO snapshot(snapshot_id, project_id, source_digest, engine, created_at) VALUES(?,?,?,?,?) ON CONFLICT(snapshot_id) DO NOTHING")
        .run(input.snapshotId, input.projectId, input.sourceDigest, input.engine, at);
      this.#db.prepare(`INSERT INTO active_commit(project_id, revision, snapshot_id, source_digest, engine, transaction_id, created_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET
          revision=excluded.revision, snapshot_id=excluded.snapshot_id,
          source_digest=excluded.source_digest, engine=excluded.engine,
          transaction_id=excluded.transaction_id, created_at=excluded.created_at`)
        .run(input.projectId, input.revision, input.snapshotId, input.sourceDigest, input.engine,
          input.migrationId, at);
      this.#db.prepare("UPDATE project_state SET source_digest=?, updated_at=? WHERE project_id=?")
        .run(input.sourceDigest, at, input.projectId);
      this.#db.exec("COMMIT");
    } catch (error) { this.#db.exec("ROLLBACK"); throw error; }
  }

  close(): void { this.#db.close(); }

  #state(transactionId: string, state: JournalState, now = new Date()): void {
    this.advanceJournal("edit_journal", transactionId, ["prepared", "source_validated"], state, {}, now);
    if (["metadata_committed", "aborted", "compensated"].includes(state)) {
      const row = this.#db.prepare("SELECT project_id FROM edit_journal WHERE transaction_id=?").get(transactionId) as { project_id?: string } | undefined;
      if (row?.project_id !== undefined) {
        if (!this.#projectHasPending(row.project_id)) this.#db.prepare("UPDATE project_state SET attention=0, updated_at=? WHERE project_id=?")
          .run(new Date().toISOString(), row.project_id);
      }
    }
  }

  #assetImportState(transactionId: string, state: AssetImportJournalState, allowed: AssetImportJournalState[],
    now = new Date()): void {
    const current = this.assetImportJournal(transactionId);
    if (current === undefined || !allowed.includes(current.state)) throw new Error("INVALID_ASSET_IMPORT_TRANSITION");
    this.#assetImportStep(transactionId, allowed, state, {}, now);
    if (["committed", "aborted", "compensated"].includes(state)) {
      const row = this.#db.prepare("SELECT project_id FROM asset_import_journal WHERE transaction_id=?").get(transactionId) as { project_id?: string } | undefined;
      if (row?.project_id !== undefined && !this.#projectHasPending(row.project_id)) {
        this.#db.prepare("UPDATE project_state SET attention=0,updated_at=? WHERE project_id=?")
          .run(new Date().toISOString(), row.project_id);
      }
    }
  }

  /**
   * Whether the project has work in flight that a write must wait for.
   *
   * `ignoredTransactionIds` names the transactions the caller is *about to resolve*. It is a
   * set rather than one id because a recovery that owns several of a project's rows would
   * otherwise be blocked by its own siblings — and a recovery that is blocked by its own
   * rows can never resolve them.
   */
  #projectHasPending(projectId: string, ignoredTransactionIds?: readonly string[]): boolean {
    const edit = this.#db.prepare("SELECT 1 AS present FROM edit_journal WHERE project_id=? AND state IN ('prepared','source_validated','attention') LIMIT 1").get(projectId);
    const asset = this.#db.prepare("SELECT 1 AS present FROM asset_import_journal WHERE project_id=? AND state IN ('prepared','bytes_installed','manifest_published','attention') LIMIT 1").get(projectId);
    const ignored = ignoredTransactionIds ?? [];
    const transaction = ignored.length === 0
      ? this.#db.prepare(`SELECT 1 AS present FROM project_transaction WHERE project_id=?
          AND state NOT IN ('committed','aborted') LIMIT 1`).get(projectId)
      : this.#db.prepare(`SELECT 1 AS present FROM project_transaction WHERE project_id=?
          AND transaction_id NOT IN (${ignored.map(() => "?").join(",")})
          AND state NOT IN ('committed','aborted') LIMIT 1`).get(projectId, ...ignored);
    return Boolean(edit) || Boolean(asset) || Boolean(transaction);
  }
}

function assetImportRecord(row: Record<string, unknown>): AssetImportJournalRecord {
  return {
    transaction_id: String(row.transaction_id), project_id: String(row.project_id), correlation_id: String(row.correlation_id),
    idempotency_key: String(row.idempotency_key), request_hash: String(row.request_hash), state: String(row.state) as AssetImportJournalState,
    asset_id: String(row.asset_id), bytes_sha: String(row.bytes_sha), manifest_before_sha: String(row.manifest_before_sha),
    manifest_after_sha: String(row.manifest_after_sha), manifest_before_json: String(row.manifest_before_json),
    manifest_after_json: String(row.manifest_after_json), bytes_created: Boolean(row.bytes_created),
    ...(typeof row.response_status === "number" ? { response_status: row.response_status } : {}),
    ...(typeof row.response_json === "string" ? { response_json: row.response_json } : {}),
    ...(typeof row.error_code === "string" ? { error_code: row.error_code } : {}),
  };
}
