import type {NativeStudioGrant} from './m5/controlled-studio-access.js';
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ControlledAgentRunner, type ComparisonRunnerInput } from "../adapters/openmontage/controlled-agent-runner.js";
import { ProposalAdapter } from "../adapters/openmontage/proposal-adapter.js";
import { ProposalComparisonAdapter } from "../adapters/openmontage/proposal-comparison-adapter.js";
import { validateAdoptRequest, validateComparisonReplayRequest, validateComparisonReplayResponse,
  validateControlledWriteFailure, validateControlledWriteResponse, validateEditRequest,
  validateEngineResponse, validateHistory, validateHistoryIntent, validateImpactRequest, validateImpactSpec,
  validateLockCreateRequest, validateLockMutationResponse, validateProposalComparisonRequest,
  validateRestoreRequest, validateWorkbenchProjection } from "../contracts/validator.js";
import type { EngineResponse } from "../contracts/engine-types.js";
import type { ApiError, JobEvent, ProjectResponse, ProposalComparisonRequest } from "../contracts/types.js";
import { HttpError, normalizeError } from "./api-error.js";
import { AgentHttpRouter, type AgentDispatcher, type WorkflowRouteDispatch } from "./agent-driven/agent-http-router.js";
import { ScopedAgentAuth } from "./agent-driven/scoped-auth.js";
import { HostDiagnostics } from "./host-diagnostics.js";
import { AssetImportService } from "./assets/asset-import-service.js";
import { JobStore } from "./job-store.js";
import { PersistentJobStore } from "./persistent-job-store.js";
import { ProposalJobLease } from "./proposal-job-lease.js";
import { Outbox } from "./outbox.js";
import { MigrationService } from "./projects/migration-service.js";
import type { MigrationReportV1, RollbackRecord } from "../contracts/migration-types.js";
import { createPinnedOpenFilmUpstream } from "../adapters/openfilm/openfilm-upstream.js";
import { NativeMutationRegistry } from "./engine/native-mutation-registry.js";
import { NativeWriteGateway } from "./engine/native-write-gateway.js";
import { LockService } from "./projects/lock-service.js";
import { ProjectCoordinator, type ResolvedSource } from "./projects/project-coordinator.js";
import { SnapshotStore } from "./projects/snapshot-store.js";
import { ProjectCatalog, type ProjectDescriptor } from "./projects/project-catalog.js";
import { ProjectWriteActor } from "./projects/project-write-actor.js";
import { InMemoryProjectOperationQueue, type ProjectOperationQueue } from "./projects/project-operation-queue.js";
import { RevisionStore } from "./projects/revision-store.js";
import { isAllowedBrowserRequest, tokenMatches } from "./security.js";
import { EngineBindingStore, OPENFILM_UPSTREAM_SHA, upstreamShaFor } from "./engine/engine-binding-store.js";
import { EngineRegistry } from "./engine/engine-registry.js";
import { composeOpenFilmPort, type OpenFilmComposition } from "./engine/openfilm-composition.js";
import type { FailureDiagnostic } from "./host-diagnostics.js";
import { AssetInventoryPort } from "./projects/asset-inventory-port.js";
import { MigratedAssetLedger } from "./projects/migrated-asset-ledger.js";
import { BindingService } from "./materialize/binding-service.js";
import { DerivedArtifactStore } from "./materialize/derived-artifact-store.js";
import { MaterializationStore } from "./materialize/materialization-store.js";
import { ActivatedProjectionService } from "./engine/activated-projection-service.js";
import { OperationIdempotencyStore } from "./projects/operation-idempotency-store.js";
import { ImpactStore } from "./impact/impact-store.js";
import { ImpactService } from "./impact/impact-service.js";
import { MaterializeService } from "./materialize/materialize-service.js";
import { NativePlanBuilder } from "./materialize/native-plan-builder.js";
import { ProxyRenderer } from "./materialize/proxy-renderer.js";
import { validateMaterializeRequest } from "../contracts/validator.js";
import type { ProposalComparison } from "../contracts/types.js";
import { canonicalJson } from "./engine/source-digest-v1.js";
import { ProjectResolver } from "./projects/project-resolver.js";
import { HypitEngineAdapter } from "../adapters/hypit/hypit-engine-adapter.js";
import { HypitReadAdapter } from "../adapters/hypit/hypit-read-adapter.js";
import { AdoptionStore } from "./adoption/adoption-store.js";
import { AuthorSourcePublisher } from "./adoption/author-source-publisher.js";
import { AdoptionCoordinator, type AdoptionFaultBoundary } from "./adoption/adoption-coordinator.js";
import { HistoryStore } from "./history/history-store.js";
import { HistoricalSnapshotResolver } from "./history/historical-snapshot-resolver.js";
import { HistoryCommandTranslator } from "./history/history-command-translator.js";
import { HistoryService } from "./history/history-service.js";
import { RestorePlanner } from "./history/restore-planner.js";
import type { PublishBoundary } from "./adoption/author-source-publisher.js";
import { ComparisonReplayService } from "./m5/comparison-replay-service.js";
import { LockMutationService } from "./m5/lock-mutation-service.js";
import { OpenFilmStudioGateway, type StudioHostService, type StudioOperation } from "./m5/openfilm-studio-gateway.js";
import { OpenFilmStudioSupervisor, type StartedStudio } from "./m5/openfilm-studio-supervisor.js";
import { mediaFilesFor, readPanelAssets } from "./m5/panel-assets.js";
import { STUDIO_HOST_BRIDGE_SCRIPT } from "./m5/studio-host-bridge.js";
import { WorkbenchService } from "./m5/workbench-service.js";
import type { LockCreateRequestV1 } from "../contracts/wave3-types.js";

const bodyLimit = 65_536;

/**
 * Parses the segment bindings a materialize request carries.
 *
 * Rejecting rather than coercing is the point: a client that sends a string where a number
 * belongs gets a 422, not a binding that silently means something else.
 */
/**
 * Refuses a derived root that sits inside a project or a migration tree.
 *
 * Both are author content: a project source closure and a migrated target tree. Writing
 * derived bytes into either changes a source digest and would break the guarantee M3 exists
 * to keep, so it is rejected where the root is chosen.
 */
function assertDerivedRootIsolated(derivedRoot: string, migrationRoot: string,
  catalog: ProjectCatalog): void {
  const inside = (parent: string, child: string): boolean =>
    child === parent || child.startsWith(`${resolve(parent)}${sep}`);
  if (inside(derivedRoot, resolve(migrationRoot)) || inside(migrationRoot, derivedRoot)) {
    throw new Error("DERIVED_ROOT_OVERLAPS_MIGRATION_ROOT");
  }
  for (const projectId of catalog.knownProjectIds()) {
    if (inside(derivedRoot, resolve(catalog.descriptorRoot(projectId)))
      || inside(resolve(catalog.descriptorRoot(projectId)), derivedRoot)) {
      throw new Error(`DERIVED_ROOT_OVERLAPS_PROJECT:${projectId}`);
    }
  }
}

/**
 * Reads a client-declared replay marker and checks it against the comparison it names.
 *
 * The client may claim a replay; it may not invent one. The recorded stdout digest is taken
 * from the comparison's own audit rather than trusted, so a client cannot relabel a live
 * provider call as a replay — and the payload digest, which the client is the only holder
 * of, must be the digest of the draft that was actually replayed.
 */
function parseReplay(value: unknown, comparison: ProposalComparison): {
  recorded_stdout_sha256: string; recorded_payload_sha256: string;
  mode: "RECORDED_PROVIDER_OUTPUT_REPLAY";
} {
  const record = value as Record<string, unknown>;
  const payloadSha = typeof record?.recorded_payload_sha256 === "string" ? record.recorded_payload_sha256 : "";
  if (!/^[a-f0-9]{64}$/u.test(payloadSha)) {
    throw new HttpError(422, "INVALID_REQUEST",
      "recorded_payload_sha256 must be the digest of the replayed draft");
  }
  if (record?.mode !== "RECORDED_PROVIDER_OUTPUT_REPLAY") {
    throw new HttpError(422, "INVALID_REQUEST",
      "a replay must declare mode RECORDED_PROVIDER_OUTPUT_REPLAY");
  }
  return {
    recorded_stdout_sha256: comparison.generation_audit.stdout_sha256,
    recorded_payload_sha256: payloadSha,
    mode: "RECORDED_PROVIDER_OUTPUT_REPLAY",
  };
}

function parseSegmentBindings(value: unknown): Array<{
  segment_id: string; asset_id: string;
  source_start_frame: number; source_end_frame_exclusive: number;
}> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const bindings: Array<{
    segment_id: string; asset_id: string;
    source_start_frame: number; source_end_frame_exclusive: number;
  }> = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const record = entry as Record<string, unknown>;
    if (typeof record.segment_id !== "string" || typeof record.asset_id !== "string") return undefined;
    if (!Number.isSafeInteger(record.source_start_frame)
      || !Number.isSafeInteger(record.source_end_frame_exclusive)) return undefined;
    bindings.push({
      segment_id: record.segment_id, asset_id: record.asset_id,
      source_start_frame: Number(record.source_start_frame),
      source_end_frame_exclusive: Number(record.source_end_frame_exclusive),
    });
  }
  return bindings;
}

/** Where the pinned OpenFilm checkout lives. Composition-time only, never a request field. */
function openfilmVendorRoot(): string {
  return resolve(process.env.NARRALENS_OPENFILM_VENDOR ?? projectRoot, "vendor/openfilm");
}
const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

/**
 * Where a Host's adoption staging trees live, when the composition does not say.
 *
 * It is derived from the *database*, not from the checkout, because the startup sweep removes
 * orphaned staging trees and a sweep must never touch a tree another Host is using. A
 * checkout-level default would give every Host on the machine — including the in-memory
 * ones the test suite starts — the same directory, so one Host's sweep would delete
 * another's in-flight tree. Deriving it from the database path gives:
 *
 * - a root keyed on the database and on nothing else, so it is the *same* after a restart.
 *   That is what lets the sweep reclaim what a crash left behind: a per-process name would
 *   send the next boot looking in a different directory, and every crash would leak a full
 *   copy of the source and its media forever.
 * - a private, per-process root for a Host with an in-memory database, which has no history
 *   to reclaim and must not share a directory with anybody.
 */
export function defaultAdoptionStagingRoot(dbPath: string | undefined): string {
  const base = resolve(projectRoot, "var/adoption-stage");
  if (dbPath === undefined || dbPath === ":memory:" || dbPath === "") {
    // An in-memory database has no history to reclaim, and nothing to key a shared root on.
    return resolve(base, `ephemeral-${process.pid}-${randomBytes(6).toString("hex")}`);
  }
  // A durable database gets a root keyed on the database and on **nothing else**.
  //
  // It has to be the same across restarts, because the startup sweep is what reclaims the
  // staging tree a crash left behind: a per-process name means the next boot looks in a
  // different directory and the orphan — a full copy of the source plus its input media —
  // stays on disk forever, one per crash. An earlier version of this put the process id in
  // the name to isolate two Hosts over one database, and that broke the reclaim it was
  // meant to serve. Two Hosts over one database are not a supported deployment; the
  // architecture is one Host and one database, and the sweep relies on exactly that.
  return resolve(base, createHash("sha256").update(resolve(dbPath)).digest("hex").slice(0, 16));
}

/**
 * The staging root for a Host, derived from the database it actually opened.
 *
 * The parameter the composition used to consult was `dependencies.dbPath`, and the
 * production entry point passes a `revisionStore` instead — so the parameter was undefined
 * in production and every boot got a fresh random directory. That is precisely the case the
 * sweep exists for: a crashed tree has to be reclaimable by the *next* boot, which it
 * cannot be if the next boot looks somewhere else. The store knows its own path, so the
 * derivation asks the store rather than the constructor.
 */
function adoptionStagingRootFor(revisions: RevisionStore, configured: string | undefined): string {
  if (configured !== undefined) return configured;
  return defaultAdoptionStagingRoot(revisions.databasePath);
}

export interface AgentHostApplication {
  readonly auth: ScopedAgentAuth;
  readonly dispatcher: AgentDispatcher;
  readonly workflowRoute?: WorkflowRouteDispatch;
  nativeSourceRootFor?(projectId: string): Promise<string>;
  closeAfterNative?(): Promise<void>;
  /** Separate UI entry, never an Agent tool or a creative approval. */
  handleWorkbenchSession?(request: IncomingMessage, response: ServerResponse): Promise<boolean>;
  /** Decide owned creation journals before generic recovery can quarantine them. */
  recoverBeforeGeneric?(): Promise<void>;
  leaseReaperExclusions?(): readonly string[];
  start?(): void;
  close?(): Promise<void>;
}
interface HostDependencies {
  /** A-mode uses the same Host and DB. Omitted only by the preserved legacy entry. */
  agentApplication?: (host: NarralensHost) => AgentHostApplication;
  catalog?: ProjectCatalog;
  runner?: ControlledAgentRunner;
  proposals?: ProposalAdapter;
  comparisons?: ProposalComparisonAdapter;
  writes?: ProjectWriteActor;
  revisionStore?: RevisionStore;
  operationQueue?: ProjectOperationQueue;
  imports?: AssetImportService;
  engines?: EngineRegistry;
  jobs?: PersistentJobStore | JobStore;
  snapshotsRoot?: string;
  adoptionStagingRoot?: string;
  /** Overrides for tests and for a Host whose working directory is not the repository. */
  migrationsRoot?: string;
  dbPath?: string;
  derivedRoot?: string;
  materializeDrainIntervalMs?: number;
  leaseReapIntervalMs?: number;
  /**
   * NL-011-A. How long one proposal job's lease lasts, and therefore how often this Host
   * renews it. Production keeps the store default of thirty seconds; a fixture shortens it so
   * "the run outlives its lease" is provable in milliseconds instead of half a minute.
   */
  proposalLeaseMs?: number;
  /**
   * NL-011-A4/A8. How many local-media jobs this Host's database may run at once.
   *
   * The budget is a configuration value; the occupancy behind it is derived from the
   * lease facts in the `job` table, so two Hosts on one database share the same budget
   * and a restart does not forget it. One is the default.
   *
   * NL-011-A8: naming it here is a DECLARATION, not an override. A database that already
   * holds a budget keeps it, and a declaration that contradicts it is refused at
   * start-up. A Host that names nothing uses the budget of the database.
   */
  mediaCapacity?: number;
  outboxReplayIntervalMs?: number;
  sessionTtlMs?: number;
  /**
   * M4A. The impact TTL is fifteen minutes from an injected clock, so the clock is a
   * dependency rather than a call to `Date.now()`: a boundary case has to be provable
   * without a fifteen-minute test, and a slow machine must not decide whether a
   * thirty-second-old impact is valid.
   */
  impactClock?: () => Date;
  /** Test-only race seam; see `ImpactServiceDeps.fault`. */
  impactFault?: (point: string) => Promise<void> | void;
  adoptionFault?: (boundary: AdoptionFaultBoundary) => Promise<void> | void;
  adoptionPublishFault?: (boundary: PublishBoundary) => Promise<void> | void;
  /** M4C's crash seams; production composition omits them. */
  historyFault?: (boundary: string) => void;
  /**
   * M5: where the pinned OpenFilm checkout lives.
   *
   * The Studio is started from the same checkout the film seam uses, and never from
   * another revision. The default is the same resolution the OpenFilm composition uses.
   */
  openFilmVendorRoot?: string;
  /** Owned A Studio state; never the operator global OpenFilm home. */
  isolatedStudioRuntimeRoot?: string;
  /** Host-only lifecycle fault/diagnostic seam, never supplied by an HTTP body. */
  studioBeforeGatewayPublish?: (state: { gateway_origin: string; studio_origin: string; film_origin: string; close_native:()=>Promise<void>; gateway_is_listening:()=>boolean }) => Promise<void>;
  /**
   * M5C: the directory the fixture media lives in.
   *
   * The Gateway serves exactly the fixture names from here and nothing else, so the
   * panel can play real media without the Gateway becoming a way to read a directory.
   */
  mediaRoot?: string;
}

export class NarralensHost {
  readonly catalog: ProjectCatalog;
  /** M2.2: durable by default; the in-memory JobStore stays as the legacy implementation. */
  readonly jobs: PersistentJobStore | JobStore;
  readonly outbox: Outbox;
  readonly runner: ControlledAgentRunner;
  readonly proposals: ProposalAdapter;
  readonly comparisons: ProposalComparisonAdapter;
  readonly revisions: RevisionStore;
  readonly writes: ProjectWriteActor;
  readonly operations: ProjectOperationQueue;
  readonly imports: AssetImportService;
  readonly engines: EngineRegistry;
  readonly coordinator: ProjectCoordinator;
  readonly locks: LockService;
  readonly snapshots: SnapshotStore;
  readonly idempotency: OperationIdempotencyStore;
  readonly migrations: MigrationService;
  /**
   * What the pinned OpenFilm composition decided, recorded so a failed capability is
   * diagnosable without re-running verification by hand.
   */
  openFilmComposition: OpenFilmComposition | null = null;
  /**
   * Why composition could not even be attempted, when the failure was something other than
   * "the checkout did not verify". Null means the path was not reached or did not fail.
   */
  openFilmCompositionFailure: string | null = null;
  /** Where migrated copies are built. Composition-time only, never a request field. */
  readonly migrationRoot: string;
  /**
   * W2.0 activation layer (blocker 4).
   *
   * These three exist so a later Wave 2 route has exactly one project authority to bind
   * to. They are composed here, over the *same* `RevisionStore`, `ProjectCatalog` and
   * `migrationRoot` the rest of the Host uses — a second catalog, a second connection or
   * an in-memory map would be a second authority, which is what C-05 rules out.
   */
  readonly projectResolver: ProjectResolver;
  readonly assetLedger: MigratedAssetLedger;
  readonly assetInventory: AssetInventoryPort;
  /** M3's read-only preparation layer. Writes only its own read model and derived artifacts. */
  readonly materializations: MaterializationStore;
  readonly materialize: MaterializeService;
  readonly derivedArtifacts: DerivedArtifactStore;
  /**
   * M4A's three layers, over the same stores as everything above.
   *
   * `projections` is the seam that makes an activated target inspectable after a restart
   * with no test hook; `impacts` owns the additive table and the shared idempotency
   * authority; `impact` computes the authorization. Exactly one of each is composed here,
   * so there is no second store, no second actor and no second timeline.
   */
  readonly projections: ActivatedProjectionService;
  readonly impacts: ImpactStore;
  readonly impact: ImpactService;
  readonly adoptionFacts: AdoptionStore;
  readonly adoption: AdoptionCoordinator;
  /**
   * M4C's history layer, over the same stores as everything above.
   *
   * `historyStore` owns the immutable restore facts and the read model; `historical` proves
   * that a target snapshot is this project's, committed, and on disk; `planner` builds the
   * one canonical difference the impact authorizes and the restore re-derives; `history` is
   * the single orchestration for a controlled restore. Exactly one of each is composed
   * here, so there is no second timeline and no second difference.
   */
  readonly historyStore: HistoryStore;
  readonly historical: HistoricalSnapshotResolver;
  readonly restorePlanner: RestorePlanner;
  readonly historyTranslator: HistoryCommandTranslator;
  readonly history: HistoryService;
  /**
   * M5's layer (Wave 3 `01` §4, `04`).
   *
   * `m5Supervisor` owns the pinned upstream Studio and the Gateway around it; `m5Workbench`
   * is the read model the page draws from; `m5Locks` is the strict-CAS lock mutation path;
   * `m5Replay` copies a recorded comparison onto the target without calling a provider.
   *
   * They are composed over the *same* resolver, projections, engine registry, revisions and
   * idempotency authority the rest of the Host uses. A second resolver or a second
   * idempotency table would be a second authority, which is what Wave 2 ruled out by name.
   */
  readonly m5Supervisor: OpenFilmStudioSupervisor;
  readonly nativeStudioRuntimeRoot: string | undefined;
  readonly m5Workbench: WorkbenchService;
  readonly m5Locks: LockMutationService;
  readonly m5Replay: ComparisonReplayService;
  /** The Gateway, once the Studio has been started. Null until then. */
  #m5Gateway: OpenFilmStudioGateway | null = null;
  /** Injected so impact TTL is testable without waiting fifteen minutes. */
  readonly impactClock: () => Date;
  readonly sessionToken = randomBytes(32).toString("base64url");
  /** Loopback origin once `listen` has bound, used to bind preview descriptors. */
  origin = "";
  readonly sessionExpiresAt: Date;
  readonly diagnostics = { write_actor_execute_count: 0 };
  /**
   * Bounded, Host-side record of failures a client was not allowed to see.
   *
   * See `INFRA-RISK-W2-001`: `normalizeError` correctly hides internal detail from a
   * response, which made an intermittent Host 500 impossible to attribute after the fact.
   * This carries the correlation id, the stage, the error class and a digest of the
   * message — never the message, a path or a stack.
   */
  readonly failures = new HostDiagnostics();
  readonly #controllers = new Map<string, AbortController>();
  /** NL-011-A: one live lease heartbeat per in-flight proposal job of this Host. */
  readonly #proposalLeases = new Map<string, ProposalJobLease>();
  readonly #proposalLeaseMs: number;
  readonly #leaseReapIntervalMs: number;
  readonly #materializeDrainIntervalMs: number;
  #materializeDrainTimer: ReturnType<typeof setInterval> | undefined;
  readonly #outboxReplayIntervalMs: number;
  #stopOutbox: (() => void) | undefined;
  #leaseReaper: ReturnType<typeof setInterval> | undefined;
  #server: Server | undefined;
  #closePromise: Promise<void> | undefined;
  readonly #agentApplication: AgentHostApplication | undefined;
  readonly #openFilmVendorRoot: string;
  readonly #agentRouter: AgentHttpRouter | undefined;
  /**
   * M4C's fault seam, kept so the OpenFilm composition can be given it at listen time.
   *
   * The composition happens in `listen()`, after the constructor, so the seam cannot be
   * handed to it there; it is kept on the instance instead.
   */
  readonly #historyFault: ((boundary: string) => void) | undefined;

  constructor(dependencies: HostDependencies = {}) {
    this.#openFilmVendorRoot = dependencies.openFilmVendorRoot ?? openfilmVendorRoot();
    this.catalog = dependencies.catalog ?? new ProjectCatalog();
    this.runner = dependencies.runner ?? new ControlledAgentRunner({ cwd: projectRoot });
    this.proposals = dependencies.proposals ?? new ProposalAdapter(resolve(projectRoot, "var/proposals"));
    this.comparisons = dependencies.comparisons ?? new ProposalComparisonAdapter(resolve(projectRoot, "var/proposal-comparisons"));
    this.revisions = dependencies.revisionStore ?? new RevisionStore(dependencies.dbPath ?? ":memory:",
      dependencies.mediaCapacity === undefined ? {} : { mediaCapacity: dependencies.mediaCapacity });
    // NL-011-A4/A8/A9: the budget belongs to the database, so every producer of this Host —
    // including the ones that build their own job store over the same connection — is
    // held to the same one. The value the composition names is a DECLARATION: a database
    // that already holds a budget keeps it, and a declaration that contradicts it is a
    // configuration mistake that is refused rather than silently resolved. A Host that
    // names nothing uses the budget of the database.
    //
    // NL-011-A9: when the store is handed in, the criterion is the store's own, and it
    // reads the CURRENT row of the database. The cached value of the store is the value
    // it was opened with — or the last one this connection adjusted — and it is stale as
    // soon as another connection of the same file changes the budget. Judging the
    // declaration by that cached value refuses a declaration that agrees with the
    // database and accepts one that contradicts it.
    if (dependencies.revisionStore !== undefined) {
      dependencies.revisionStore.assertMediaCapacityDeclaration(dependencies.mediaCapacity);
    }
    this.operations = dependencies.operationQueue ?? dependencies.writes?.operations ?? new InMemoryProjectOperationQueue();
    if (dependencies.writes !== undefined && dependencies.operationQueue !== undefined
      && dependencies.writes.operations !== dependencies.operationQueue) throw new Error("HOST_OPERATION_QUEUE_MISMATCH");
    this.writes = dependencies.writes ?? new ProjectWriteActor(this.catalog, this.revisions, undefined, this.operations);
    if (dependencies.imports !== undefined && (dependencies.imports.catalog !== this.catalog
      || dependencies.imports.revisions !== this.revisions || dependencies.imports.operations !== this.operations
      || dependencies.imports.registry !== this.writes.assets)) throw new Error("HOST_IMPORT_DEPENDENCY_MISMATCH");
    // NL-011-A4: one shared local-media budget for every job authority of this Host.
    // The budget lives on the database; the occupancy is derived from the durable lease
    // facts, so the value is a configuration and not a piece of state a second Host could
    // disagree about.
    this.jobs = dependencies.jobs ?? new PersistentJobStore(this.revisions);
    // NL-011-A2: one read entry for every comparison. The settled job row is the
    // authority for a comparison this Host settled; the file answers only for the
    // comparisons that predate that settlement. The comparison route, the materialization
    // path and the M5 replay all read through this adapter, so all of them see the same
    // authority. An in-memory job store has no rows to read, so the file stays the answer.
    this.comparisons.setAuthority({
      readRecorded: async (comparisonId: string) => this.jobs instanceof PersistentJobStore
        ? this.jobs.readRecordedComparison(comparisonId)
        : undefined,
    });
    this.outbox = new Outbox(this.revisions);
    this.imports = dependencies.imports ?? new AssetImportService(this.catalog, this.writes.assets, this.revisions, this.operations);
    this.engines = dependencies.engines ?? defaultEngineRegistry(this);
    for (const [topic, consumer] of [
      ["project.committed", "commit-audit"], ["job.state_changed", "job-sse"],
      ["lock.changed", "lock-audit"], ["recovery.attention", "recovery-audit"],
    ] as const) this.outbox.register(topic, consumer, (_eventId, _payload) => undefined);
    this.locks = new LockService(this.revisions);
    this.snapshots = new SnapshotStore({ snapshotsRoot: dependencies.snapshotsRoot ?? resolve(projectRoot, "var/snapshots") });
    this.coordinator = new ProjectCoordinator({
      queue: this.operations, store: this.revisions, actor: this.writes,
      bindings: this.engines.bindings, engines: this.engines,
      gateway: new NativeWriteGateway(new NativeMutationRegistry()), locks: this.locks,
      snapshots: this.snapshots,
      outbox: this.outbox,
      jobs: this.jobs instanceof PersistentJobStore ? this.jobs : new PersistentJobStore(this.revisions),
      sourceFor: async (projectId) => {
        const resolved = this.engines.resolve(projectId);
        const descriptor = await this.catalog.readDescriptor(projectId);
        return { engine: resolved.engine, engineUpstreamSha: resolved.binding.engine_upstream_sha,
          descriptor, sourceRoot: this.catalog.descriptorRoot(projectId) };
      },
      digestFor: async (source: ResolvedSource) => {
        const resolved = this.engines.resolve(source.descriptor.project_id);
        if (!(resolved.port instanceof HypitEngineAdapter)) {
          throw new HttpError(422, "UNSUPPORTED_EDIT", "Writable snapshot closure is not enabled for this engine");
        }
        return await resolved.port.sourceDigestFor(source.descriptor.project_id, source.descriptor);
      },
    });
    this.migrationRoot = dependencies.migrationsRoot ?? resolve(projectRoot, "var/migrations");
    this.projectResolver = new ProjectResolver({
      catalog: this.catalog, revisions: this.revisions, migrationRoot: this.migrationRoot,
    });
    this.assetLedger = MigratedAssetLedger.create({
      revisions: this.revisions,
      registry: this.imports.registry,
      catalog: this.catalog,
      migrationRoot: this.migrationRoot,
    });
    this.assetInventory = new AssetInventoryPort({
      resolver: this.projectResolver, registry: this.imports.registry, ledger: this.assetLedger,
    });
    this.materializations = new MaterializationStore(this.revisions);
    const derivedRoot = resolve(dependencies.derivedRoot ?? resolve(projectRoot, "var/derived"));
    // NOWRITE is a property of the layout, not of convention. A derived root inside a
    // project would put proxy bytes into author source and change the source closure, so
    // the containment is checked at composition rather than left to every caller.
    assertDerivedRootIsolated(derivedRoot, this.migrationRoot, this.catalog);
    this.derivedArtifacts = new DerivedArtifactStore(derivedRoot);
    this.materialize = new MaterializeService({
      jobs: this.jobs instanceof PersistentJobStore ? this.jobs : new PersistentJobStore(this.revisions),
      materializations: this.materializations,
      artifacts: this.derivedArtifacts,
      resolver: this.projectResolver,
      inventory: this.assetInventory,
      bindings: new BindingService({
        resolver: this.projectResolver,
        inventory: this.assetInventory,
        // The comparison is read from the Host's own staging area for this project. A
        // comparison whose `project_id` is not this target is refused by `BindingService`,
        // never rebound.
        readComparison: (comparisonId) => this.comparisons.read(comparisonId),
      }),
      plans: new NativePlanBuilder(),
      proxies: new ProxyRenderer({ artifacts: this.derivedArtifacts, profile: "wave2-proxy-720p30-v1" }),
      readComparison: (comparisonId) => this.comparisons.read(comparisonId),
      resolveMedia: (projectId, assetId) => this.#targetMediaPath(projectId, assetId),
      targetClipIds: async (projectId, sourceDigest) => {
        const view = await this.projectResolver.resolveActivated(projectId);
        await this.projections.layoutFor(view, `materialize-clips-${projectId}`);
        const resolved = this.engines.resolve(projectId);
        const projection = await resolved.port.inspect({ project_id: projectId, engine: "openfilm",
          source_digest: sourceDigest }, { correlationId: `materialize-clips-${projectId}`, projectId,
          signal: AbortSignal.timeout(20_000) });
        if (projection.problems.length > 0) {
          throw new HttpError(422, "UNSUPPORTED_EDIT", "Target projection is incomplete");
        }
        return projection.clips.filter((clip) => clip.kind !== "sound").map((clip) => clip.clip_id);
      },
      // Materialization outcomes are the Host's business. Without this they were computed
      // and dropped, so a row that went stale or was quarantined had no explanation anywhere.
      onDiagnostic: (entry: FailureDiagnostic) => { this.failures.record(entry); },
    });
    this.migrations = new MigrationService({
      catalog: this.catalog, revisions: this.revisions, bindings: this.engines.bindings,
      // The same ledger instance the Host exposes, so a migration seeds the ledger the
      // asset inventory will later re-verify. Two instances over one connection would be
      // two authorities reading one table.
      ledger: this.assetLedger,
      snapshots: this.snapshots,
      migrationRoot: this.migrationRoot,
      projectRoot: resolve(projectRoot, "var/projects"),
      openfilmUpstreamSha: OPENFILM_UPSTREAM_SHA,
      // Resolution of a migrated copy is `ProjectResolver`'s job, and it derives the root
      // from the migration record rather than being told one. This callback therefore
      // records nothing: W2.0 replaced the old `migratedRoots` map, which was written on
      // every migration and read by nothing, while its own comment claimed it was what kept
      // migrated projects resolvable across a restart. A write-only map whose comment
      // contradicts it is a trap for the next person.
      registerProject: () => undefined,
      verifyStagedProject: async (root) => {
        const upstream = await createPinnedOpenFilmUpstream(openfilmVendorRoot());
        const film = await upstream.readProjectFilm(root);
        if (film.problems.length > 0) {
          throw new HttpError(422, "UNSUPPORTED_EDIT", "MIGRATION_VALIDATION_FAILED: the engine cannot read the staged film");
        }
        const tracks = (film.doc as { tracks?: Array<{ clips?: Array<{ id?: unknown; src?: unknown }> }> }).tracks ?? [];
        const clips = tracks.flatMap((track) => track.clips ?? []);
        // A flattened video clip is not a native editable clip and must not pass. Checked
        // across every track, because that is where such a clip would hide.
        for (const clip of clips) {
          const source = typeof clip.src === "string" ? clip.src : "";
          if (/\.(mp4|mov|webm|mkv)$/iu.test(source)) {
            throw new HttpError(422, "UNSUPPORTED_EDIT", "MIGRATION_VALIDATION_FAILED: flattened video clip");
          }
        }
        // `target_clips` means *visual* shots, one per source shot. The migrated film also
        // carries a narration audio clip, and counting it made the real route abort at
        // validation with "engine reported clips shot-001,shot-002,shot-003,narration". The
        // Wave 1 suite missed this because its harness supplied its own verifier that
        // filtered to the picture track; the production verifier did not.
        //
        // Identity comes from `src`: a picture clip references a page, so it is identified as
        // the clip whose source is not an audio media file. Ordering is the engine's.
        const pictureClips = clips.filter((clip) => {
          const source = typeof clip.src === "string" ? clip.src : "";
          return !/\.(wav|mp3|m4a|aac|flac|ogg)$/iu.test(source);
        });
        const ids = pictureClips.flatMap((clip) => typeof clip.id === "string" ? [clip.id] : []);
        if (ids.length === 0) {
          throw new HttpError(422, "UNSUPPORTED_EDIT", "MIGRATION_VALIDATION_FAILED: no picture clips");
        }
        return ids.map((id, index) => ({
          source_id: id, target_id: id, start_frame: index * 300, end_frame_exclusive: (index + 1) * 300,
        }));
      },
    });
    this.adoptionFacts = new AdoptionStore(this.revisions);
    this.projections = new ActivatedProjectionService({
      revisions: this.revisions, ledger: this.assetLedger, adoption: this.adoptionFacts,
    });
    // One `OperationIdempotencyStore` shared with `MaterializationStore`, so impact and
    // materialize replay against the same table and the same definition of a conflict.
    this.idempotency = new OperationIdempotencyStore(this.revisions.compose((db) => db));
    this.impacts = new ImpactStore(this.revisions, this.idempotency);
    this.impactClock = dependencies.impactClock ?? ((): Date => new Date());
    // M4C's history layer, composed *before* the impact service: the impact's restore arm
    // needs the planner, and the planner needs the projection seam.
    this.historyStore = new HistoryStore(this.revisions);
    this.historical = new HistoricalSnapshotResolver({
      revisions: this.revisions, snapshots: this.snapshots, adoption: this.adoptionFacts,
      ledger: this.assetLedger,
    });
    this.restorePlanner = new RestorePlanner({
      resolver: this.projectResolver, historical: this.historical, engines: this.engines,
      projections: this.projections, inventory: this.assetInventory, ledger: this.assetLedger,
      migrations: this.revisions.migrations,
    });
    this.historyTranslator = new HistoryCommandTranslator({
      history: this.historyStore, resolver: this.projectResolver,
    });
    this.impact = new ImpactService({
      resolver: this.projectResolver, operations: this.operations, engines: this.engines,
      projections: this.projections, materializations: this.materializations,
      materialize: this.materialize, inventory: this.assetInventory, locks: this.locks,
      ledger: this.assetLedger, migrations: this.revisions.migrations,
      impacts: this.impacts, idempotency: this.idempotency,
      planner: this.restorePlanner,
      clock: this.impactClock,
      correlationId: () => randomBytes(8).toString("hex"),
      ...(dependencies.impactFault === undefined ? {} : { fault: dependencies.impactFault }),
    });
    this.history = new HistoryService({
      coordinator: this.coordinator, revisions: this.revisions, idempotency: this.idempotency,
      resolver: this.projectResolver, impact: this.impact, projections: this.projections,
      planner: this.restorePlanner, engines: this.engines,
      gateway: new NativeWriteGateway(new NativeMutationRegistry()), locks: this.locks,
      snapshots: this.snapshots, history: this.historyStore, translator: this.historyTranslator,
      // The publisher's boundaries are injected *per call* by the history service, so the
      // publisher itself carries no fault of its own: a constructor seam would be a second
      // place for the same boundary to live, and the per-call one would silently win.
      publisher: new AuthorSourcePublisher(),
      stagingRoot: adoptionStagingRootFor(this.revisions, dependencies.adoptionStagingRoot),
      ...(dependencies.historyFault === undefined ? {} : { fault: dependencies.historyFault }),
    });
    this.adoption = new AdoptionCoordinator({ coordinator: this.coordinator, revisions: this.revisions,
      idempotency: this.idempotency, resolver: this.projectResolver, materialize: this.materialize,
      impact: this.impact, projections: this.projections, engines: this.engines,
      gateway: new NativeWriteGateway(new NativeMutationRegistry()), locks: this.locks,
      ledger: this.assetLedger, snapshots: this.snapshots, adoption: this.adoptionFacts,
      publisher: new AuthorSourcePublisher({ ...(dependencies.adoptionPublishFault === undefined
        ? {} : { fault: dependencies.adoptionPublishFault }) }),
      stagingRoot: adoptionStagingRootFor(this.revisions, dependencies.adoptionStagingRoot),
      ...(dependencies.adoptionFault === undefined ? {} : { fault: dependencies.adoptionFault }) });
    this.#historyFault = dependencies.historyFault;
    // M5's composition. The Studio is started lazily — the first workbench read needs it —
    // so a Host that is never asked for the workbench never starts an editor.
    this.nativeStudioRuntimeRoot = dependencies.isolatedStudioRuntimeRoot
      ?? (dependencies.agentApplication ? adoptionStagingRootFor(this.revisions, dependencies.adoptionStagingRoot) + "-studio" : undefined);
    this.m5Supervisor = new OpenFilmStudioSupervisor({
      vendorRoot: this.#openFilmVendorRoot,
      managedEditor: !!dependencies.agentApplication,
      ...(this.nativeStudioRuntimeRoot ? { isolatedRuntimeRoot: this.nativeStudioRuntimeRoot } : {}),
      targetRootOf: async (projectId: string) => {
        if (this.#agentApplication) {
          if (!this.#agentApplication.nativeSourceRootFor) throw new HttpError(503, "ENGINE_UNAVAILABLE", "The controlled native source producer is unavailable");
          return this.#agentApplication.nativeSourceRootFor(projectId);
        }
        const view = await this.projectResolver.resolveActivated(projectId);
        return view.source_root.value;
      },
      onStudio: async (studio: StartedStudio) => {
        // A replacement native child must not orphan the previous privileged listeners.
        await this.#m5Gateway?.close();
        if(this.#closePromise)throw new HttpError(503,'ENGINE_UNAVAILABLE','The Host is closing');
        const gateway = new OpenFilmStudioGateway({
          studio,
          controlled:dependencies.agentApplication!==undefined,
          services: this.#studioServices(),
          bridgeScript: STUDIO_HOST_BRIDGE_SCRIPT,
          panelAssets: await readPanelAssets(projectRoot),
          mediaFiles: mediaFilesFor(dependencies.mediaRoot),
        });
        try {
          const origin = await gateway.start();
          await dependencies.studioBeforeGatewayPublish?.({ gateway_origin: origin, studio_origin: studio.origin, film_origin: studio.filmOrigin, close_native:studio.close, gateway_is_listening:()=>gateway.isListening });
          if (this.#closePromise) throw new HttpError(503, "ENGINE_UNAVAILABLE", "The Host is closing");
          this.#m5Gateway = gateway;
          this.m5Supervisor.setGatewayBase(origin);
        } catch (error) { await gateway.close(); throw error; }
      },
    });
    this.m5Workbench = new WorkbenchService({
      resolver: this.projectResolver, projections: this.projections, engines: this.engines,
      revisions: this.revisions, locks: this.locks, history: this.historyStore,
      catalog: this.catalog, supervisor: this.m5Supervisor,
    });
    this.m5Locks = new LockMutationService({
      revisions: this.revisions, idempotency: this.idempotency, queue: this.operations,
      clipsOf: async (projectId: string) => await this.#targetClips(projectId),
      frameCountOf: async (projectId: string) => {
        const view = await this.projectResolver.resolveActivated(projectId);
        return view.frame_count;
      },
    });
    this.m5Replay = new ComparisonReplayService({
      revisions: this.revisions, resolver: this.projectResolver, projections: this.projections,
      engines: this.engines, catalog: this.catalog, comparisons: this.comparisons,
      idempotency: this.idempotency, queue: this.operations,
    });
    this.#leaseReapIntervalMs = dependencies.leaseReapIntervalMs ?? 1_000;
    this.#proposalLeaseMs = dependencies.proposalLeaseMs ?? 30_000;
    if (!Number.isSafeInteger(this.#proposalLeaseMs) || this.#proposalLeaseMs < 30) {
      throw new Error("Invalid proposal lease duration");
    }
    this.#materializeDrainIntervalMs = dependencies.materializeDrainIntervalMs ?? 250;
    this.#outboxReplayIntervalMs = dependencies.outboxReplayIntervalMs ?? 250;
    this.sessionExpiresAt = new Date(Date.now() + (dependencies.sessionTtlMs ?? 3_600_000));
    this.#agentApplication = dependencies.agentApplication?.(this);
    this.#agentRouter = this.#agentApplication === undefined ? undefined
      : new AgentHttpRouter(this.#agentApplication.auth, () => this.origin, this.#agentApplication.dispatcher, this.#agentApplication.workflowRoute);
  }

  async listen(port = 4173): Promise<number> {
    if (this.#server) throw new Error("HOST_ALREADY_LISTENING");
    await this.imports.recoverIncomplete();
    await this.writes.recoverIncomplete();
    await this.comparisons.cleanupStaleTemporaryFiles();
    // A migration interrupted by a crash is decided here, in production, not only in tests:
    // it either completes, stays retryable, or lands in attention. Nothing is guessed.
    // Composed *before* recovery, and the failure is contained.
    //
    // The upstream checkout is the one thing in startup that can fail for reasons outside
    // this process — a missing vendor directory, a drifted commit, a hung `git status`. If
    // it were verified after recovery had already advanced migrations, a throw would leave
    // durable state changed with no listening server and no retry path, and the next start
    // would run recovery against rows it has already moved.
    //
    // Composing first means the worst case is a Host that starts without the OpenFilm
    // capability — which is exactly what `CAPABILITY_NOT_ENABLED` and `ENGINE_UNAVAILABLE`
    // already describe — rather than a Host wedged half-recovered.
    try {
      this.openFilmComposition = await composeOpenFilmPort({
        registry: this.engines, vendorRoot: this.#openFilmVendorRoot,
        ...(this.#historyFault === undefined ? {} : { fault: this.#historyFault }),
      });
    } catch (error) {
      this.openFilmComposition = null;
      this.openFilmCompositionFailure = error instanceof Error ? error.message : String(error);
    }
    // M4A-0: the projection seam learns the concrete adapter only once composition has
    // proved the pinned checkout. Before this line a restarted Host had no way to inspect
    // its own migrated target, because only a test could call `registerLayout()`.
    this.projections.attachRegistrar(this.openFilmComposition?.registrar);
    await this.#agentApplication?.recoverBeforeGeneric?.();
    // M4C's history recovery runs first among the controlled recoveries. A provable prepared
    // restore has to be decided by the module that owns it: the generic journal recovery
    // would move it to `attention` and throw away the evidence that would have let it
    // converge. The adoption recovery runs next, for the same reason, and the generic
    // recovery then handles whatever is left.
    await this.history.recoverOnStart();
    // M4B owns its publication boundary and must decide it before the generic journal
    // recovery can turn the row into recovering/attention and erase the recoverable path.
    await this.adoption.recoverOnStart();
    // A second history pass decides the restore rows the first pass deferred because an
    // *older* controlled row for the same project was still pending. The adoption's
    // recovery has now taken its own rows, so the order the transactions were created in
    // is the order they were decided in.
    await this.history.recoverOnStart({ sweep: false });
    await this.coordinator.recoverOnStart();
    await this.migrations.recover();
    // A migrated copy survives a restart because `ProjectResolver` re-derives it from the
    // migration record on every call. There is nothing to re-seed, and a cache here would be
    // a second authority that could disagree with the record it claims to mirror.
    // M3's worker. Without this a POST returns 202 and the row sits `queued` forever: no
    // scheduler, no poll loop, and nothing in the response that says so.
    const recovery = await this.materialize.recover();
    if (recovery.retried.length > 0 || recovery.quarantined.length > 0 || recovery.ownedElsewhere.length > 0) {
      this.failures.record({
        correlationId: `recover-${this.revisions.compose((db) => db.prepare("SELECT 1 AS ok").get() as unknown as { ok?: number } ? "recover" : "recover")}`,
        stage: "materialize.recover",
        error: new Error(
          `recovered ${recovery.retried.length} retried, ${recovery.quarantined.length} quarantined, ${recovery.ownedElsewhere.length} owned elsewhere`,
        ),
      });
    }
    this.#materializeDrainTimer = setInterval(() => {
      // `drain()` records its own failures through the diagnostic channel; swallowing them
      // here is what made a scheduler that had stopped working indistinguishable from one
      // with nothing to do.
      void this.materialize.drain();
    }, this.#materializeDrainIntervalMs);
    this.#materializeDrainTimer.unref?.();

    this.#stopOutbox = this.outbox.start(this.#outboxReplayIntervalMs);
    if (this.jobs instanceof PersistentJobStore) {
      this.#leaseReaper = setInterval(() => this.jobs instanceof PersistentJobStore
        && this.jobs.reapExpiredLeases(new Date(), new Set(this.#agentApplication?.leaseReaperExclusions?.() ?? [])), this.#leaseReapIntervalMs);
      this.#leaseReaper.unref?.();
    }
    this.#server = createServer((request, response) => { void this.#handle(request, response); });
    await new Promise<void>((resolvePromise, reject) => {
      this.#server!.once("error", reject);
      this.#server!.listen(port, "127.0.0.1", () => resolvePromise());
    });
    const address = this.#server.address();
    if (!address || typeof address === "string") throw new Error("HOST_ADDRESS_UNAVAILABLE");
    this.origin = `http://127.0.0.1:${address.port}`;
    this.#agentApplication?.start?.();
    return address.port;
  }

  close(): Promise<void> {
    return this.#closePromise ??= this.#close();
  }

  async #close(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    await this.#agentApplication?.close?.();
    // Stop in-flight jobs before the store goes away, so a durable job never touches a
    // closed database while it is still running.
    for (const controller of this.#controllers.values()) controller.abort();
    this.#controllers.clear();
    // NL-011-A: no heartbeat may outlive the Host that owns it. A heartbeat left running
    // would keep renewing against a database this close is about to shut.
    for (const lease of this.#proposalLeases.values()) lease.stop();
    this.#proposalLeases.clear();
    this.#stopOutbox?.();
    this.#stopOutbox = undefined;
    if (this.#materializeDrainTimer !== undefined) {
      clearInterval(this.#materializeDrainTimer);
      this.#materializeDrainTimer = undefined;
    }
    // Stop accepting, tell running workers to finish, and wait for a durable ending —
    // before anything closes the database underneath them.
    await this.materialize.shutdown();
    // M5's Gateway is a server of its own, on its own loopback port. It is closed with
    // the Host: a Gateway left listening would keep the Studio and the browser's session
    // alive after the Host that owned them is gone.
    let nativeStopped = false;
    try { await this.m5Supervisor.close(); nativeStopped = true; }
    finally {
      // Quiesce startup callbacks first; otherwise a late callback could publish a
      // Gateway after this field was collected, leaving its two listeners alive.
      const gateway = this.#m5Gateway;
      this.#m5Gateway = null;
      if (gateway !== null) await gateway.close();
      if (nativeStopped) await this.#agentApplication?.closeAfterNative?.();
    }
    if (this.#leaseReaper !== undefined) clearInterval(this.#leaseReaper);
    this.#leaseReaper = undefined;
    if (!server) { this.revisions.close(); return; }
    await new Promise<void>((resolvePromise, reject) => server.close((error) => error ? reject(error) : resolvePromise()));
    await new Promise((resolvePromise) => setImmediate(resolvePromise));
    this.revisions.close();
  }

  /** Host-only, after real owner/committed workspace/native-ID checks. No URL can mint this scope. */
  issueNativeEntry(grant:NativeStudioGrant){
    if(this.#closePromise||!this.#agentApplication||!this.#m5Gateway)throw new HttpError(503,'ENGINE_UNAVAILABLE','The controlled native entry is unavailable');
    return this.#m5Gateway.issueNativeEntry(grant);
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      if (this.#closePromise) throw new HttpError(503, "ENGINE_UNAVAILABLE", "The Host is closing");
      const host = request.headers.host;
      // The new protocol is authenticated by scoped credentials before any old route.
      // Do not fall through to the legacy session bootstrap or bearer authority.
      if (this.#agentRouter && new URL(request.url ?? "/", "http://127.0.0.1").pathname.startsWith("/api/agent/v1/")) {
        return await this.#agentRouter.handle(request, response);
      }
      if (await this.#agentApplication?.handleWorkbenchSession?.(request, response)) return;
      if (request.method === "GET" && request.url && !request.url.startsWith("/api/")) {
        return await serveStatic(request.url, response);
      }
      const origin = Array.isArray(request.headers.origin) ? request.headers.origin[0] : request.headers.origin;
      const referer = Array.isArray(request.headers.referer) ? request.headers.referer[0] : request.headers.referer;
      const secFetchSite = Array.isArray(request.headers["sec-fetch-site"]) ? request.headers["sec-fetch-site"][0] : request.headers["sec-fetch-site"];
      if (!isAllowedBrowserRequest({ ...(origin ? { origin } : {}), ...(host ? { host } : {}), ...(referer ? { referer } : {}), ...(secFetchSite ? { secFetchSite } : {}) })) {
        throw new HttpError(403, "ORIGIN_REJECTED", "Only same-origin loopback requests are allowed");
      }
      const url = new URL(request.url ?? "/", `http://${host}`);
      if (request.method === "GET" && url.pathname === "/api/session") {
        if (this.#agentApplication) {
          this.#authenticate(request);
          return json(response, 200, { mode: "trusted_ui" });
        }
        return json(response, 200, { token: this.sessionToken, expires_at: this.sessionExpiresAt.toISOString() });
      }
      this.#authenticate(request);
      let match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/engine$/);
      if (request.method === "GET" && match?.[1]) return json(response, 200, await this.#engine(match[1]));
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/workbench$/);
      if (request.method === "GET" && match?.[1]) return await this.#workbench(match[1], response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/migrate-copy$/);
      if (request.method === "POST" && match?.[1]) return await this.#migrateCopy(match[1], request, response);
      match = url.pathname.match(
        /^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/proposals\/([A-Za-z0-9_-]+)\/materialize$/,
      );
      if (request.method === "POST" && match?.[1] && match[2]) {
        return await this.#materializeProposal(match[1], match[2], request, response);
      }
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/impact$/);
      if (request.method === "POST" && match?.[1]) return await this.#impact(match[1], request, response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/edits$/);
      if (request.method === "POST" && match?.[1]) return await this.#adoptMaterialization(match[1], request, response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/history$/);
      if (request.method === "GET" && match?.[1]) return await this.#history(match[1], response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/history\/restore$/);
      if (request.method === "POST" && match?.[1]) return await this.#restoreSnapshot(match[1], request, response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/history\/undo$/);
      if (request.method === "POST" && match?.[1]) return await this.#historyIntent(match[1], "undo", response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/history\/redo$/);
      if (request.method === "POST" && match?.[1]) return await this.#historyIntent(match[1], "redo", response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/locks$/);
      if (request.method === "POST" && match?.[1]) return await this.#createLock(match[1], request, response);
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/locks\/([A-Za-z0-9_-]+)$/);
      if (request.method === "DELETE" && match?.[1] && match[2]) {
        return await this.#releaseLock(match[1], match[2], url, response);
      }
      match = url.pathname.match(/^\/api\/migration\/v1\/projects\/([A-Za-z0-9_-]+)\/comparisons\/replay$/);
      if (request.method === "POST" && match?.[1]) return await this.#replayComparison(match[1], request, response);
      match = url.pathname.match(/^\/api\/migration\/v1\/materializations\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match?.[1]) return await this.#readMaterialization(match[1], response);
      match = url.pathname.match(/^\/api\/migration\/v1\/migrations\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match?.[1]) return json(response, 200, this.#migrationReport(match[1]));
      match = url.pathname.match(/^\/api\/migration\/v1\/migrations\/([A-Za-z0-9_-]+)\/rollback$/);
      if (request.method === "POST" && match?.[1]) return json(response, 200, await this.#rollbackMigration(match[1]));
      match = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match?.[1]) return json(response, 200, await this.#project(match[1]));
      match = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]+)\/assets$/);
      if (request.method === "GET" && match?.[1]) return json(response, 200, await this.writes.assets.inventory(match[1]));
      match = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]+)\/assets\/import$/);
      if (request.method === "POST" && match?.[1]) return await this.#importAsset(match[1], request, response);
      match = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]+)\/proposals$/);
      if (request.method === "POST" && match?.[1]) return await this.#createProposal(match[1], request, response);
      match = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]+)\/edits$/);
      if (request.method === "POST" && match?.[1]) return await this.#createEdit(match[1], request, response);
      match = url.pathname.match(/^\/api\/jobs\/(job_[A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match?.[1]) {
        const job = this.jobs.get(match[1]);
        if (!job) throw new HttpError(404, "NOT_FOUND", "Job not found");
        return json(response, 200, job);
      }
      match = url.pathname.match(/^\/api\/jobs\/(job_[A-Za-z0-9_-]+)\/events$/);
      if (request.method === "GET" && match?.[1]) return this.#events(match[1], url, request, response);
      match = url.pathname.match(/^\/api\/jobs\/(job_[A-Za-z0-9_-]+)\/cancel$/);
      if (request.method === "POST" && match?.[1]) return this.#cancel(match[1], response);
      match = url.pathname.match(/^\/api\/proposals\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && match?.[1]) return json(response, 200, await this.proposals.read(match[1]));
      match = url.pathname.match(/^\/api\/proposal-comparisons\/([^/]+)$/);
      if (request.method === "GET" && match?.[1]) {
        const comparison = await this.comparisons.read(match[1]);
        const current = await this.writes.projectState(comparison.project_id);
        if (current.revision !== comparison.base_revision) throw new HttpError(409, "REVISION_CONFLICT", "Project revision has changed");
        return json(response, 200, comparison);
      }
      throw new HttpError(404, "NOT_FOUND", "Route not found");
    } catch (error) {
      const normalized = normalizeError(error);
      const correlationId = normalized.correlationId ?? "unknown";
      // Only unexpected failures are worth a diagnostic. An `HttpError` is an answer the
      // Host meant to give, and recording those would bury the ones that are not.
      if (normalized.status >= 500) {
        this.failures.record({ correlationId, stage: "route", error });
      }
      json(response, normalized.status, normalized.body());
    }
  }

  #authenticate(request: IncomingMessage): void {
    if (this.#agentApplication) {
      // Legacy protocol remains available for trusted UI reads. Its old session bearer
      // cannot create an A-mode permission or bypass an approval/attempt gate.
      if (request.method !== "GET" && request.method !== "HEAD") throw new HttpError(403, "ORIGIN_REJECTED", "Use the controlled project command path");
      try {
        this.#agentApplication.auth.authenticate({
          method: request.method ?? "", origin: request.headers.origin,
          authorization: request.headers.authorization,
          ...(request.headers.cookie ? { cookie: request.headers.cookie } : {}),
          ...(typeof request.headers["x-narralens-csrf"] === "string" ? { csrf: request.headers["x-narralens-csrf"] } : {}),
          ...(request.headers.referer ? { referer: request.headers.referer } : {}),
          ...(typeof request.headers["sec-fetch-site"] === "string" ? { secFetchSite: request.headers["sec-fetch-site"] } : {}),
          rawHeaders: request.rawHeaders,
        }, "trusted_ui");
      } catch {
        throw new HttpError(403, "ORIGIN_REJECTED", "Use the trusted workbench session");
      }
      return;
    }
    if (Date.now() >= this.sessionExpiresAt.getTime()) throw new HttpError(401, "INVALID_SESSION", "Session expired");
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!tokenMatches(token, this.sessionToken)) throw new HttpError(401, "INVALID_SESSION", "Session token is invalid");
  }

  async #createProposal(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const project = await this.#project(projectId);
    const body = await readJson(request);
    const result = validateProposalComparisonRequest(body);
    if (!result.ok) throw new HttpError(400, "INVALID_REQUEST", "Proposal request is invalid", { errors: result.errors });
    if (result.value.base_revision !== project.revision) throw new HttpError(409, "REVISION_CONFLICT", "Project revision has changed");
    if (!project.shots.some((shot) => shot.shot_id === result.value.selection.shot_id && shot.start_frame === result.value.selection.start_frame && shot.end_frame_exclusive === result.value.selection.end_frame_exclusive)) {
      throw new HttpError(400, "INVALID_REQUEST", "Selection is not a registered project shot");
    }
    const job = this.jobs instanceof PersistentJobStore
      ? this.jobs.create({ projectId, kind: "proposal_comparison", payload: result.value })
      : this.jobs.create(projectId);
    const controller = new AbortController();
    this.#controllers.set(job.job_id, controller);
    let lease: { owner: string; attempt: number } | undefined;
    let heartbeat: ProposalJobLease | undefined;
    if (this.jobs instanceof PersistentJobStore) {
      const owner = `host_${randomBytes(12).toString("hex")}`;
      if (!this.jobs.acquireLease(job.job_id, { owner, leaseMs: this.#proposalLeaseMs })) {
        throw new HttpError(500, "TRANSACTION_FAILED", "Created job could not acquire its worker lease");
      }
      lease = { owner, attempt: this.jobs.record(job.job_id)!.attempt };
      // NL-011-A: the run may outlive one lease, so this Host renews its own lease while the
      // runner works and gives the work up the moment the renewal no longer succeeds.
      heartbeat = new ProposalJobLease({ jobs: this.jobs, jobId: job.job_id, lease,
        leaseMs: this.#proposalLeaseMs, controller });
      this.#proposalLeases.set(job.job_id, heartbeat);
      heartbeat.start();
    }
    queueMicrotask(() => { void this.#runJob(job.job_id, project, result.value, controller, lease, heartbeat); });
    json(response, 202, job);
  }

  async #createEdit(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const result = validateEditRequest(body);
    if (!result.ok) throw new HttpError(422, "UNSUPPORTED_EDIT", "Edit request is invalid", { errors: result.errors });
    this.diagnostics.write_actor_execute_count += 1;
    json(response, 200, await this.coordinator.executeEdit(projectId, result.value));
  }

  async #importAsset(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const controller = new AbortController();
    const onClose = (): void => { if (!response.writableEnded) controller.abort(); };
    response.once("close", onClose);
    try {
      const result = await this.imports.importRequest(projectId, request, controller.signal);
      json(response, result.status, result.response);
    } finally { response.off("close", onClose); }
  }


  /**
   * Read-only engine surface opened by M2.1 (`05_API_INTERFACE_SPEC.md` §5).
   * It returns the project's single binding, its capability map and a read-only projection.
   * It never migrates, never writes, and never opens materialize, adopt or impact.
   */
  async #engine(projectId: string): Promise<EngineResponse> {
    const descriptor = await this.catalog.readDescriptor(projectId);
    const resolved = this.engines.resolve(projectId);
    const binding = resolved.binding;
    const expectedSha = upstreamShaFor(resolved.engine);
    if (binding.engine_upstream_sha !== expectedSha) {
      throw new HttpError(423, "PROJECT_ATTENTION_REQUIRED", "Engine binding does not match its pinned upstream");
    }
    const state = await this.writes.projectState(projectId);
    const ctx = { correlationId: randomBytes(8).toString("hex"), projectId, signal: AbortSignal.timeout(10_000) };

    // The comparison baseline is the digest the Host committed, not the digest this request
    // happens to observe. Recomputing the current value and passing it as its own baseline
    // would make an external change undetectable, which is the closure the external review
    // rejected as B-01. Detection and the attention it raises run inside the existing
    // per-project serial boundary, so they cannot interleave with a project write.
    const { projection, capabilities } = await this.operations.run(projectId, async () => {
      const committed = this.revisions.sourceBaseline(projectId).committed;
      const snapshot = { project_id: projectId, engine: resolved.engine, source_digest: committed };
      let read: Awaited<ReturnType<typeof resolved.port.inspect>>;
      try {
        read = await resolved.port.inspect(snapshot, ctx);
      } catch (error) {
        throw this.#externalChange(projectId, descriptor, error);
      }
      const baseline = this.revisions.ensureSourceBaseline(projectId, descriptor.revision, read.source_digest);
      if (baseline !== read.source_digest) {
        // The source moved between reading the baseline and reading the projection.
        throw this.#externalChange(projectId, descriptor,
          new HttpError(409, "SOURCE_CHANGED", "Project source changed while it was being read"));
      }
      return { projection: read, capabilities: await resolved.port.capabilities(snapshot, ctx) };
    });
    // A projection never carries a server filesystem path; the Host binds the preview to
    // its own loopback origin so the client only ever sees a Host address it can call.
    const preview = { ...projection.preview, url: `${this.origin}/api/migration/v1/projects/${projectId}/preview` };
    const response: EngineResponse = {
      format: "narralens.engine-response@1.0",
      project_id: projectId,
      binding,
      capabilities,
      projection: { ...projection, preview, project_revision: state.revision },
    };
    const validated = validateEngineResponse(response);
    if (!validated.ok) throw new HttpError(500, "INTERNAL_ERROR", "Engine response does not satisfy its contract");
    return validated.value;
  }

  /**
   * Turn an adapter's refusal into a durable, visible condition. Attention is raised on the
   * project's own serial boundary; the external bytes are never rewritten and the baseline
   * is never re-sampled, so the condition stays visible until an explicit recovery.
   */
  #externalChange(projectId: string, descriptor: ProjectDescriptor, error: unknown): unknown {
    if (!(error instanceof HttpError) || error.code !== "SOURCE_CHANGED") return error;
    this.revisions.recordExternalSourceChange(projectId, "", descriptor.revision);
    return error;
  }

  /**
   * M2.3 `migrate-copy`: create the migration, run it, and answer with its report.
   * No server path ever crosses this boundary; the only input is an idempotency key.
   */
  /**
   * Where a bound asset's bytes live inside the target.
   *
   * Derived from the ledger row that was proven at bootstrap, then re-checked to be inside
   * the target root. Nothing here accepts a path from a request, and a guess would be the
   * difference between rendering the proposal's media and rendering whatever was on disk.
   */
  async #targetMediaPath(projectId: string, assetId: string): Promise<string> {
    const row = this.assetLedger.assets(projectId).find((candidate) => candidate.asset_id === assetId);
    if (row === undefined) throw new HttpError(422, "MISSING_ASSET", "Asset is not registered for this project", undefined, projectId);
    const view = await this.projectResolver.resolveActivated(projectId);
    const path = resolve(view.source_root.value, row.target_path);
    if (path !== view.source_root.value && !path.startsWith(`${view.source_root.value}/`)) {
      throw new HttpError(403, "ORIGIN_REJECTED", "Asset path escapes the target root", undefined, projectId);
    }
    return path;
  }

  /**
   * M4A: `POST /api/migration/v1/projects/:id/impact`.
   *
   * The route is deliberately thin. Auth, Origin and the body-size ceiling have already run
   * above; the contract is enforced here rather than inside the service, because a service
   * that validates its own input is a service whose validation a caller can skip. Everything
   * else — the project's facts, the graph, the locks, the transaction — belongs to
   * `ImpactService`, and the response is checked against `ImpactSpecV1` before it leaves, so
   * a spec that would not satisfy its own schema is a 500 rather than a client's problem.
   */
  async #impact(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    // The body is validated *as sent*. Rebuilding a known-field-only object here would drop
    // anything extra before `additionalProperties` ever saw it, which would make the
    // contract's central rule — a client may not carry an impact fact — unenforced by
    // exactly the code that exists to enforce it.
    const parsed = validateImpactRequest(await readJson(request));
    if (!parsed.ok) {
      throw new HttpError(400, "INVALID_REQUEST", "The impact request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    const created = await this.impact.create(projectId, parsed.value);
    const validated = validateImpactSpec(created.spec);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The computed impact does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, created.status, validated.value);
  }

  /** M4B's only production author-source write route. */
  async #adoptMaterialization(projectId: string, request: IncomingMessage,
    response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const record = body !== null && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown> : undefined;
    if (record === undefined || typeof record.impact_id !== "string"
      || typeof record.impact_hash !== "string"
      || (record.approval as { confirmed?: unknown } | undefined)?.confirmed !== true) {
      throw new HttpError(428, "IMPACT_REQUIRED",
        "A current impact and explicit confirmation are required before adoption", undefined, projectId);
    }
    const parsed = validateAdoptRequest(body);
    if (!parsed.ok) {
      throw new HttpError(400, "INVALID_REQUEST", "The adoption request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    const committed = await this.adoption.adopt(projectId, parsed.value);
    if (committed.status === "aborted") {
      const failed = validateControlledWriteFailure(committed);
      if (!failed.ok) {
        throw new HttpError(500, "INTERNAL_ERROR", "The controlled write failure does not satisfy its contract",
          { errors: failed.errors.slice(0, 8) }, projectId);
      }
      return json(response, failed.value.error.http_status, failed.value);
    }
    const validated = validateControlledWriteResponse(committed);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The controlled write response does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    this.projections.forget(projectId);
    json(response, 200, validated.value);
  }

  /**
   * M4C's history read model.
   *
   * A read. It cannot move the active pointer and it cannot change a revision, and it says
   * so in the contract: the model carries snapshot *addresses*, never a pointer and never a
   * path.
   */
  async #history(projectId: string, response: ServerResponse): Promise<void> {
    await this.projectResolver.resolveActivated(projectId);
    const model = { format: "narralens.history@1.0" as const, project_id: projectId,
      entries: this.history.history(projectId) };
    const validated = validateHistory(model);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The history model does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  /**
   * M4C's controlled restore.
   *
   * The route is thin on purpose: the contract is enforced here, and everything else —
   * the target's eligibility, the plan, the locks, the rights, the transaction, the
   * publication and the single commit — belongs to `HistoryService`.
   */
  async #restoreSnapshot(projectId: string, request: IncomingMessage,
    response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const record = body !== null && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown> : undefined;
    if (record === undefined || typeof record.impact_id !== "string"
      || typeof record.impact_hash !== "string"
      || (record.approval as { confirmed?: unknown } | undefined)?.confirmed !== true) {
      throw new HttpError(428, "IMPACT_REQUIRED",
        "A current impact and explicit confirmation are required before a restore", undefined, projectId);
    }
    const parsed = validateRestoreRequest(body);
    if (!parsed.ok) {
      throw new HttpError(400, "INVALID_REQUEST", "The restore request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    // A client that disconnects cancels the write — but only up to the publication intent.
    // After that the atomic publication has begun, and the gate's rule is that it converges.
    const controller = new AbortController();
    const onClose = (): void => { if (!response.writableEnded) controller.abort(); };
    response.once("close", onClose);
    let committed;
    try {
      committed = await this.history.restore(projectId, parsed.value, undefined, controller.signal);
    } finally {
      response.off("close", onClose);
    }
    if (committed.status === "aborted") {
      const failed = validateControlledWriteFailure(committed);
      if (!failed.ok) {
        throw new HttpError(500, "INTERNAL_ERROR",
          "The controlled write failure does not satisfy its contract",
          { errors: failed.errors.slice(0, 8) }, projectId);
      }
      return json(response, failed.value.error.http_status, failed.value);
    }
    const validated = validateControlledWriteResponse(committed);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR",
        "The controlled write response does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    this.projections.forget(projectId);
    json(response, 200, validated.value);
  }

  /**
   * The undo and redo translation.
   *
   * It returns a **typed intent** and nothing else: no impact is created, no approval is
   * assumed, and nothing is written. The client still has to ask for an impact with the
   * returned target and then submit an explicit approval, exactly as for any other
   * controlled write. A native undo button that could do more than this would be a bypass.
   */
  async #historyIntent(projectId: string, command: "undo" | "redo",
    response: ServerResponse): Promise<void> {
    const intent = await this.history.intent(projectId, command);
    const validated = validateHistoryIntent(intent);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The history intent does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  // ── M5: the workbench, the locks and the comparison replay ─────────────────────────

  /**
   * M5's read model (Wave 3 `01` §4.1).
   *
   * The route is thin: the seam, the identity rules and the preview replacement all
   * belong to `WorkbenchService`, and the contract check belongs here. What the route
   * adds is the refusal to publish a projection that does not satisfy the contract — a
   * read model with an unknown field is a read model nobody can trust.
   */
  async #workbench(projectId: string, response: ServerResponse): Promise<void> {
    const projection = await this.m5Workbench.workbench(projectId, projectId);
    const validated = validateWorkbenchProjection(projection);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The workbench projection does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  /**
   * M5's lock creation.
   *
   * The contract is enforced at the boundary — a client may not name the owner, may not
   * widen the type or the reason, and may not carry an extra field — and everything else
   * (the range proof, the strict CAS, the outbox row) belongs to `LockMutationService`.
   */
  async #createLock(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const parsed = validateLockCreateRequest(await readJson(request));
    if (!parsed.ok) {
      throw new HttpError(400, "INVALID_REQUEST", "The lock request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    const result = await this.m5Locks.create(projectId, parsed.value, projectId);
    const validated = validateLockMutationResponse(result);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The lock response does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  /**
   * M5's lock release.
   *
   * The base control revision and the idempotency key travel as query parameters: a
   * `DELETE` with a body is not reliably delivered by every client, and a release that
   * silently lost its CAS base would be a release nobody authorized.
   */
  async #releaseLock(projectId: string, lockId: string, url: URL, response: ServerResponse): Promise<void> {
    const base = url.searchParams.get("base_control_revision");
    const key = url.searchParams.get("idempotency_key");
    if (base === null || key === null) {
      throw new HttpError(400, "INVALID_REQUEST",
        "Releasing a lock needs base_control_revision and idempotency_key", undefined, projectId);
    }
    const baseRevision = Number(base);
    if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
      throw new HttpError(400, "INVALID_REQUEST", "base_control_revision must be a non-negative integer",
        undefined, projectId);
    }
    if (key.length < 8 || key.length > 128) {
      throw new HttpError(400, "INVALID_REQUEST", "idempotency_key must be 8 to 128 characters",
        undefined, projectId);
    }
    const result = await this.m5Locks.release(projectId, lockId, baseRevision, key, projectId);
    const validated = validateLockMutationResponse(result);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The lock response does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  /**
   * M5's comparison replay.
   *
   * A copy of a recorded comparison onto the target, with a lineage. It never calls a
   * provider and never changes the source, the revision, the snapshot or the ledger.
   */
  async #replayComparison(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const parsed = validateComparisonReplayRequest(await readJson(request));
    if (!parsed.ok) {
      throw new HttpError(400, "INVALID_REQUEST", "The replay request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    const result = await this.m5Replay.replay(projectId, parsed.value, projectId);
    const validated = validateComparisonReplayResponse(result);
    if (!validated.ok) {
      throw new HttpError(500, "INTERNAL_ERROR", "The replay response does not satisfy its contract",
        { errors: validated.errors.slice(0, 8) }, projectId);
    }
    json(response, 200, validated.value);
  }

  /**
   * The restricted service interface the Gateway calls (`04` §1).
   *
   * The Gateway never reaches the Host's HTTP surface: it calls these two functions
   * inside the Host's own composition, so the browser never holds a Host bearer and the
   * Host's Origin allowlist never has to learn the Gateway's origin.
   */
  #studioServices(): StudioHostService {
    return {
      call: async (input) => await this.#studioOperation(input),
      nativeWrite: async (input) => await this.#studioNativeWrite(input),
    };
  }

  /**
   * The Narralens operations the Gateway may ask for.
   *
   * Each one is the Host's own service, called in the Host's own process: the panel's
   * request never carries a Host bearer, because it never leaves this process. The answers
   * are the Host's own — the same status, the same code, the same contract-checked body
   * the Host's HTTP route would have produced — so the page cannot tell the two apart and
   * cannot be given a different, softer answer.
   */
  async #studioOperation(input: {
    operation: StudioOperation; project_id: string; body?: unknown; correlation_id: string;
  }): Promise<{ status: number; body: unknown }> {
    const projectId = input.project_id;
    const body = (input.body ?? {}) as Record<string, unknown>;
    try {
      if (this.#agentApplication && !["workbench", "inventory", "materialization.read", "history.read"].includes(input.operation)) {
        throw new HttpError(403, "ORIGIN_REJECTED", "Use the controlled project command path");
      }
      switch (input.operation) {
        case "workbench": {
          if (projectId === "") throw new HttpError(400, "INVALID_REQUEST", "The request names no project");
          const projection = await this.m5Workbench.workbench(projectId, input.correlation_id);
          const validated = validateWorkbenchProjection(projection);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The workbench projection does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "comparison.replay": {
          const parsed = validateComparisonReplayRequest(body);
          if (!parsed.ok) {
            throw new HttpError(400, "INVALID_REQUEST", "The replay request does not satisfy its contract",
              { errors: parsed.errors.slice(0, 8) }, projectId);
          }
          const result = await this.m5Replay.replay(projectId, parsed.value, input.correlation_id);
          const validated = validateComparisonReplayResponse(result);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The replay response does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "lock.create": {
          const parsed = validateLockCreateRequest(body);
          if (!parsed.ok) {
            throw new HttpError(400, "INVALID_REQUEST", "The lock request does not satisfy its contract",
              { errors: parsed.errors.slice(0, 8) }, projectId);
          }
          const result = await this.m5Locks.create(projectId, parsed.value, input.correlation_id);
          const validated = validateLockMutationResponse(result);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The lock response does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "lock.release": {
          const lockId = String(body.lock_id ?? "");
          const baseControlRevision = Number(body.base_control_revision);
          const idempotencyKey = String(body.idempotency_key ?? "");
          if (lockId === "" || !Number.isSafeInteger(baseControlRevision) || idempotencyKey.length < 8) {
            throw new HttpError(400, "INVALID_REQUEST",
              "Releasing a lock needs a lock id, a base control revision and an idempotency key",
              undefined, projectId);
          }
          const result = await this.m5Locks.release(projectId, lockId, baseControlRevision, idempotencyKey,
            input.correlation_id);
          const validated = validateLockMutationResponse(result);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The lock response does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "inventory": {
          if (projectId === "") throw new HttpError(400, "INVALID_REQUEST", "The request names no project");
          // The inventory's own contract: safe labels, never a path.
          return { status: 200, body: await this.assetInventory.inventory(projectId) };
        }
        case "materialize": {
          const proposalId = String(body.proposal_id ?? "");
          const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
          if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
            throw new HttpError(400, "INVALID_REQUEST", "idempotency_key must be 8 to 128 characters",
              undefined, projectId);
          }
          const parsed = validateMaterializeRequest({
            format: "narralens.materialize-request@1.0",
            comparison_id: body.comparison_id, base_revision: body.base_revision,
            expected_source_digest: body.expected_source_digest, control_revision: body.control_revision,
            profile: { profile_id: "wave2-proxy-720p30-v1" },
            segment_bindings: body.segment_bindings, idempotency_key: body.idempotency_key,
          });
          if (!parsed.ok) {
            throw new HttpError(422, "INVALID_REQUEST", "The materialize request does not satisfy its contract",
              { errors: parsed.errors.slice(0, 8) }, projectId);
          }
          const bindings = parsed.value.segment_bindings.map((entry) => ({ ...entry }));
          const requestDigest = createHash("sha256").update(canonicalJson({
            comparison_id: parsed.value.comparison_id, base_revision: parsed.value.base_revision,
            expected_source_digest: parsed.value.expected_source_digest, bindings,
          })).digest("hex");
          const comparison = await this.comparisons.read(parsed.value.comparison_id);
          const created = await this.materialize.request({
            projectId, comparisonId: parsed.value.comparison_id, proposalId,
            baseRevision: parsed.value.base_revision, sourceDigest: parsed.value.expected_source_digest,
            controlRevision: parsed.value.control_revision, bindings, idempotencyKey, requestDigest,
            comparison,
          });
          const job = this.jobs.get(created.job_id);
          return { status: 202, body: { ...(job as unknown as Record<string, unknown>),
            materialization_id: created.materialization_id } };
        }
        case "materialization.read": {
          const materializationId = String(body.materialization_id ?? "");
          if (materializationId === "") {
            throw new HttpError(400, "INVALID_REQUEST", "The request names no materialization",
              undefined, projectId);
          }
          return { status: 200, body: await this.materialize.read(materializationId) };
        }
        case "impact": {
          const parsed = validateImpactRequest(body);
          if (!parsed.ok) {
            throw new HttpError(400, "INVALID_REQUEST", "The impact request does not satisfy its contract",
              { errors: parsed.errors.slice(0, 8) }, projectId);
          }
          const created = await this.impact.create(projectId, parsed.value);
          const validated = validateImpactSpec(created.spec);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The computed impact does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: created.status, body: validated.value };
        }
        case "history.read": {
          await this.projectResolver.resolveActivated(projectId);
          const model = { format: "narralens.history@1.0" as const, project_id: projectId,
            entries: this.history.history(projectId) };
          const validated = validateHistory(model);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The history model does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "history.undo":
        case "history.redo": {
          const intent = await this.history.intent(projectId,
            input.operation === "history.undo" ? "undo" : "redo", input.correlation_id);
          const validated = validateHistoryIntent(intent);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The history intent does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          return { status: 200, body: validated.value };
        }
        case "history.restore": {
          if ((body.approval as { confirmed?: unknown } | undefined)?.confirmed !== true) {
            throw new HttpError(428, "IMPACT_REQUIRED",
              "A current impact and explicit confirmation are required before a restore", undefined, projectId);
          }
          const parsed = validateRestoreRequest(body);
          if (!parsed.ok) {
            throw new HttpError(400, "INVALID_REQUEST", "The restore request does not satisfy its contract",
              { errors: parsed.errors.slice(0, 8) }, projectId);
          }
          const committed = await this.history.restore(projectId, parsed.value, input.correlation_id);
          if (committed.status === "aborted") {
            const failed = validateControlledWriteFailure(committed);
            return { status: failed.ok ? failed.value.error.http_status : 500,
              body: failed.ok ? failed.value : committed };
          }
          const validated = validateControlledWriteResponse(committed);
          if (!validated.ok) {
            throw new HttpError(500, "INTERNAL_ERROR", "The controlled write response does not satisfy its contract",
              { errors: validated.errors.slice(0, 8) }, projectId);
          }
          this.projections.forget(projectId);
          return { status: 200, body: validated.value };
        }
      }
    } catch (error) {
      const normalized = normalizeError(error);
      if (normalized.status >= 500) {
        this.failures.record({ correlationId: input.correlation_id, stage: `studio:${input.operation}`, error });
      }
      return { status: normalized.status, body: normalized.body() };
    }
  }

  /**
   * The native writes the Gateway is allowed to make.
   *
   * The open set is exactly the OpenFilm capability map's supported entries, and each one
   * is answered by the *Host's* own controlled path — the adoption goes through the
   * impact and the explicit confirmation, and the undo and the redo produce a typed
   * restore intent and nothing else. The upstream's own edit endpoint is never called, so
   * a raw native operation can never reach the author's source.
   */
  async #studioNativeWrite(input: {
    entry_id: string; project_id: string; body: unknown; correlation_id: string;
  }): Promise<{ status: number; body: unknown }> {
    const projectId = input.project_id;
    if (this.#agentApplication) {
      return { status: 403, body: { code: "ORIGIN_REJECTED", message: "Use the controlled project command path" } };
    }
    if (projectId === "") {
      return { status: 400, body: { code: "INVALID_REQUEST", message: "the request names no project" } };
    }
    if (input.entry_id === "timeline.adopt_materialization") {
      const parsed = validateAdoptRequest(input.body);
      if (!parsed.ok) {
        return { status: 400, body: { code: "INVALID_REQUEST", message: "The adoption request is invalid",
          errors: parsed.errors.slice(0, 8) } };
      }
      const committed = await this.adoption.adopt(projectId, parsed.value);
      if (committed.status === "aborted") {
        const failed = validateControlledWriteFailure(committed);
        return { status: failed.ok ? failed.value.error.http_status : 500, body: failed.ok ? failed.value : committed };
      }
      const validated = validateControlledWriteResponse(committed);
      if (!validated.ok) {
        return { status: 500, body: { code: "INTERNAL_ERROR", message: "The controlled write response is invalid" } };
      }
      this.projections.forget(projectId);
      return { status: 200, body: validated.value };
    }
    if (input.entry_id === "history.restore") {
      const parsed = validateRestoreRequest(input.body);
      if (!parsed.ok) {
        return { status: 400, body: { code: "INVALID_REQUEST", message: "The restore request is invalid",
          errors: parsed.errors.slice(0, 8) } };
      }
      const committed = await this.history.restore(projectId, parsed.value, input.correlation_id);
      if (committed.status === "aborted") {
        const failed = validateControlledWriteFailure(committed);
        return { status: failed.ok ? failed.value.error.http_status : 500, body: failed.ok ? failed.value : committed };
      }
      const validated = validateControlledWriteResponse(committed);
      if (!validated.ok) {
        return { status: 500, body: { code: "INTERNAL_ERROR", message: "The controlled write response is invalid" } };
      }
      this.projections.forget(projectId);
      return { status: 200, body: validated.value };
    }
    if (input.entry_id === "history.undo" || input.entry_id === "history.redo") {
      // An intent and nothing else: no impact is created, no approval is assumed and
      // nothing is written. The client still has to ask for an impact and confirm it.
      const intent = await this.history.intent(projectId, input.entry_id === "history.undo" ? "undo" : "redo");
      return { status: 200, body: intent };
    }
    return { status: 422, body: { code: "UNSUPPORTED_EDIT", message: `${input.entry_id} is not open on OpenFilm` } };
  }

  /** The current target's clips, for M5's lock range proof. */
  async #targetClips(projectId: string): Promise<ReadonlyArray<{
    clip_id: string; start_frame: number; end_frame_exclusive: number;
  }>> {
    const view = await this.projectResolver.resolveActivated(projectId);
    await this.projections.layoutFor(view, `m5-clips-${projectId}`);
    const resolved = this.engines.resolve(projectId);
    const projection = await resolved.port.inspect({ project_id: projectId, engine: "openfilm",
      source_digest: view.source_digest }, { correlationId: `m5-clips-${projectId}`, projectId,
      signal: AbortSignal.timeout(20_000) });
    return projection.clips.map((clip) => ({
      clip_id: clip.clip_id,
      start_frame: clip.frame_range.start_frame,
      end_frame_exclusive: clip.frame_range.end_frame_exclusive,
    }));
  }

  async #materializeProposal(projectId: string, proposalId: string,
    request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request) as {
      comparison_id?: unknown; base_revision?: unknown; expected_source_digest?: unknown;
      control_revision?: unknown; segment_bindings?: unknown; idempotency_key?: unknown;
      replay?: unknown;
    };
    const idempotencyKey = typeof body?.idempotency_key === "string" ? body.idempotency_key : "";
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new HttpError(400, "INVALID_REQUEST", "idempotency_key must be 8 to 128 characters");
    }
    // The frozen body contract is enforced at the boundary: `format`, the profile literal,
    // the digest pattern and the 64-segment ceiling all live there, and a route that parses
    // the body by hand enforces none of them.
    const parsed = validateMaterializeRequest({
      format: "narralens.materialize-request@1.0",
      comparison_id: body?.comparison_id,
      base_revision: body?.base_revision,
      expected_source_digest: body?.expected_source_digest,
      control_revision: body?.control_revision,
      profile: { profile_id: "wave2-proxy-720p30-v1" },
      segment_bindings: body?.segment_bindings,
      idempotency_key: body?.idempotency_key,
    });
    if (!parsed.ok) {
      throw new HttpError(422, "INVALID_REQUEST", "The materialize request does not satisfy its contract",
        { errors: parsed.errors.slice(0, 8) }, projectId);
    }
    const bindings = parsed.value.segment_bindings.map((entry) => ({ ...entry }));
    const requestDigest = createHash("sha256").update(canonicalJson({
      comparison_id: parsed.value.comparison_id, base_revision: parsed.value.base_revision,
      expected_source_digest: parsed.value.expected_source_digest, bindings,
    })).digest("hex");
    const comparison = await this.comparisons.read(parsed.value.comparison_id);
    // PR-01. When a comparison was rebuilt from recorded provider output rather than a new
    // call, the lineage must say so and carry both digests. Without this the evidence could
    // not distinguish a replay from a fresh provider call, which is the forgery C-07 names.
    const replay = body?.replay === undefined || body?.replay === null ? undefined : parseReplay(body.replay, comparison);
    const created = await this.materialize.request({
      projectId, comparisonId: parsed.value.comparison_id, proposalId,
      baseRevision: parsed.value.base_revision, sourceDigest: parsed.value.expected_source_digest,
      controlRevision: parsed.value.control_revision, bindings, idempotencyKey, requestDigest,
      comparison,
      ...(replay === undefined ? {} : { replay }),
    });
    const job = this.jobs.get(created.job_id);
    json(response, 202, {
      ...(job as unknown as Record<string, unknown>),
      materialization_id: created.materialization_id,
    });
  }

  async #readMaterialization(materializationId: string, response: ServerResponse): Promise<void> {
    json(response, 200, await this.materialize.read(materializationId));
  }

  async #migrateCopy(projectId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request) as { idempotency_key?: unknown };
    const idempotencyKey = typeof body?.idempotency_key === "string" ? body.idempotency_key : "";
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new HttpError(400, "INVALID_REQUEST", "idempotency_key must be 8 to 128 characters");
    }
    await this.operations.run(projectId, async () => {
      // Planning and execution share the source project's serial boundary. Without this,
      // two simultaneous first requests can both observe "no plan", create different
      // migration ids for the same target, and only collide after filesystem work begins.
      const plan = await this.migrations.plan({ projectId, idempotencyKey });
      let report;
      try { report = await this.migrations.execute(plan.migration_id); }
      catch (error) {
        // A blocked or crashed migration still has a report worth reading.
        const failed = this.#migrationReport(plan.migration_id);
        if (failed.state === "aborted" || failed.state === "attention" || failed.state === "recovering") {
          json(response, 409, failed);
          return;
        }
        throw error;
      }
      json(response, report.complete ? 200 : 409, report);
    });
  }

  #migrationReport(migrationId: string): MigrationReportV1 {
    if (this.revisions.migrations.get(migrationId) === undefined) {
      throw new HttpError(404, "NOT_FOUND", "Migration not found");
    }
    return this.migrations.report(migrationId);
  }

  async #rollbackMigration(migrationId: string): Promise<RollbackRecord> {
    const existing = this.revisions.migrations.rollback(migrationId);
    // Rollback is idempotent: asking twice returns the same record, never a second action.
    if (existing !== undefined && existing.phase === "verified") return existing;
    return await this.migrations.rollback(migrationId);
  }

  async #project(projectId: string): Promise<ProjectResponse> {
    const project = await this.catalog.read(projectId);
    const state = await this.writes.projectState(projectId);
    let visualFits: ProjectResponse["visual_fits"];
    let visualAssets: ProjectResponse["visual_assets"];
    let availableAssets: ProjectResponse["available_visual_assets"];
    try { visualFits = await this.writes.adapter.visualFits(projectId); } catch { visualFits = undefined; }
    try { visualAssets = await this.writes.adapter.visualAssets(projectId); } catch { visualAssets = undefined; }
    try { availableAssets = await this.writes.assets.list(projectId); } catch { availableAssets = undefined; }
    return { ...project, revision: state.revision, locks: { visual: state.visual_locked },
      ...(visualFits ? { visual_fits: visualFits } : {}), ...(visualAssets ? { visual_assets: visualAssets } : {}),
      ...(availableAssets ? { available_visual_assets: availableAssets } : {}) };
  }

  async #runJob(jobId: string, project: ProjectResponse, request: ProposalComparisonRequest,
    controller: AbortController, lease?: { owner: string; attempt: number },
    leaseHeartbeat?: ProposalJobLease): Promise<void> {
    try {
      if (!(this.jobs instanceof PersistentJobStore)) {
        this.jobs.transition(jobId, "running", { message: "Provider request started" });
      }
      const input: ComparisonRunnerInput = { project: { project_id: project.project_id, revision: project.revision, frame_rate: project.frame_rate, frame_count: project.frame_count }, request,
        fixed_context: { product: "Narralens", output_contract: "narralens.proposal_comparison_draft@1.0", upstream: "OpenMontage", pipeline: "proposal-comparison-only", allowed_source_refs: [] } };
      const output = await this.runner.runComparison(input, controller.signal);
      // NL-011-A: from here on this job is settled exactly once, so no renewal may race the
      // settlement or outlive it.
      leaseHeartbeat?.stop();
      const comparison = this.comparisons.build(output.value, project.project_id, request, output.audit);
      const currentRevision = (await this.writes.projectState(project.project_id)).revision;
      if (currentRevision !== request.base_revision) throw new HttpError(409, "REVISION_CONFLICT", "Project revision has changed");
      const current = this.jobs.get(jobId);
      const cancelled = current?.state === "cancel_requested";
      // Only a live lease of this exact attempt publishes. A cancelled job, a superseded
      // attempt, a reclaimed lease and a foreign owner publish nothing.
      const holds = leaseHeartbeat === undefined ? true : leaseHeartbeat.holds();
      if (this.jobs instanceof PersistentJobStore) {
        if (current === undefined) return; // The database closed or the row is gone: settle nothing.
        if (cancelled) {
          // The work finished after cancellation. M2.2 never writes `completed_after_cancel`
          // again: the job is cancelled and the result is quarantined so nothing downstream
          // can treat it as adoptable.
          this.jobs.recordCallback(jobId, lease!, { state: "cancelled", artifact: comparison,
            message: holds ? "Comparison finished after cancellation" : "Comparison discarded after cancellation" });
        } else {
          // NL-011-A2: the result and the terminal state are one transaction. The
          // comparison becomes readable exactly when the job is settled, and it is
          // settled exactly when this attempt still holds its lease at that moment.
          const receiptJson = this.comparisons.receiptJson(comparison);
          const settled = this.jobs.settleProposalComparison(jobId, lease!, {
            comparisonId: comparison.comparison_id, receiptJson,
            message: `Proposal comparison validated; runner stdout sha256 ${output.raw_sha256}`,
          });
          if (!settled.applied) {
            if (settled.reason === "LEASE_EXPIRED" && current.state === "running") {
              // The lease expired and nothing has reclaimed it yet. This worker publishes
              // nothing and settles nothing; the existing reaper stays the only authority.
              return;
            }
            // A late result of an attempt that no longer owns the job: the original
            // quarantine path decides, and it never promotes this artifact.
            this.jobs.recordCallback(jobId, lease!, { state: "succeeded", costStatus: "unknown", artifact: comparison,
              message: "Comparison arrived after this attempt lost its lease" });
          }
        }
      } else {
        // The legacy in-memory store keeps its original behaviour: it has no lease to
        // lose, and its comparison stays a file.
        await this.comparisons.save(comparison);
        if (cancelled) {
          this.jobs.transition(jobId, "completed_after_cancel", {
            comparison_id: comparison.comparison_id,
            message: "Comparison finished after cancellation",
          });
        } else {
          this.jobs.transition(jobId, "succeeded", {
            comparison_id: comparison.comparison_id,
            message: `Proposal comparison validated; runner stdout sha256 ${output.raw_sha256}`,
          });
        }
      }
    } catch (error) {
      leaseHeartbeat?.stop();
      const current = this.jobs.get(jobId);
      const holds = leaseHeartbeat === undefined ? true : leaseHeartbeat.holds();
      if (current?.state === "cancel_requested" && controller.signal.aborted && error instanceof HttpError && error.code === "RUNNER_TIMEOUT") {
        if (this.jobs instanceof PersistentJobStore) {
          this.jobs.recordCallback(jobId, lease!, { state: "cancelled",
            message: "Runner stopped after cancellation request" });
        } else this.jobs.transition(jobId, "cancelled", { message: "Runner stopped after cancellation request" });
      } else if (this.jobs instanceof PersistentJobStore && (current === undefined || (!holds && current.state === "running"))) {
        // Nothing this worker may settle: the row is gone, or the lease expired and the
        // existing reaper is the authority for it.
        return;
      } else {
        const normalized = normalizeError(error);
        if (normalized.status >= 500) {
          this.failures.record({
            correlationId: normalized.correlationId ?? jobId, stage: "job.worker", error,
          });
        }
        if (this.jobs instanceof PersistentJobStore) {
          this.jobs.recordCallback(jobId, lease!, { state: "failed", error: normalized.body(),
            message: normalized.message });
        } else this.jobs.transition(jobId, "failed", { error: normalized.body(), message: normalized.message });
      }
    } finally {
      leaseHeartbeat?.stop();
      this.#proposalLeases.delete(jobId);
      this.#controllers.delete(jobId);
    }
  }

  #events(jobId: string, url: URL, request: IncomingMessage, response: ServerResponse): void {
    const snapshot = this.jobs.get(jobId);
    if (!snapshot) throw new HttpError(404, "NOT_FOUND", "Job not found");
    const afterValue = url.searchParams.get("after") ?? "0";
    const after = Number.parseInt(afterValue, 10);
    if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, "INVALID_REQUEST", "Invalid event cursor");
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "close" });
    const write = (event: JobEvent): void => { response.write(`id: ${event.event_id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`); };
    for (const event of this.jobs.eventsAfter(jobId, after)) write(event);
    const terminal = new Set(["cancelled", "succeeded", "failed", "attention", "completed_after_cancel"]);
    if (terminal.has(snapshot.state)) { response.end(); return; }
    let unsubscribe = (): void => {};
    const close = (): void => { clearInterval(heartbeat); unsubscribe(); if (!response.writableEnded) response.end(); };
    unsubscribe = this.jobs.subscribe(jobId, (event) => { write(event); if (terminal.has(event.type)) close(); });
    const heartbeat = setInterval(() => { if (!response.writableEnded) response.write(": heartbeat\n\n"); }, 15_000);
    request.once("close", close);
  }

  #cancel(jobId: string, response: ServerResponse): void {
    const current = this.jobs.get(jobId);
    if (!current) throw new HttpError(404, "NOT_FOUND", "Job not found");
    const job = this.jobs.requestCancel(jobId);
    this.#controllers.get(jobId)?.abort();
    const state = job.state === "cancelled" || job.state === "attention" || job.state === "completed_after_cancel"
      ? job.state : "cancel_requested";
    json(response, 200, { job_id: jobId, state });
  }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += value.length;
    if (size > bodyLimit) throw new HttpError(413, "INVALID_REQUEST", "JSON body exceeds 64 KiB");
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new HttpError(400, "INVALID_REQUEST", "Request body is not valid JSON"); }
}

async function serveStatic(pathname: string, response: ServerResponse): Promise<void> {
  const root = resolve(projectRoot, "dist");
  const url = new URL(pathname, "http://127.0.0.1");
  const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const file = resolve(root, requested);
  if (file !== root && !file.startsWith(`${root}${sep}`)) throw new HttpError(404, "NOT_FOUND", "Asset not found");
  try {
    if (!(await stat(file)).isFile()) throw new Error("not file");
  } catch { throw new HttpError(404, "NOT_FOUND", "Asset not found; run the UI build first"); }
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
  response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": extname(file) === ".html" ? "no-store" : "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
  createReadStream(file).pipe(response);
}

function json(response: ServerResponse, status: number, value: unknown): void {
  if (response.headersSent) return;
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(`${JSON.stringify(value)}\n`);
}

/**
 * Default Host composition: one Hypit engine port and the bindings it serves.
 * An OpenFilm port is only present once a pinned upstream checkout is supplied, so a
 * project can never resolve to two engines (AC-001).
 */
function defaultEngineRegistry(host: NarralensHost): EngineRegistry {
  const bindings = new EngineBindingStore(host.revisions);
  // Seeding is idempotent on purpose. The binding is a durable fact with a primary key, and
  // an unconditional `bind` makes a file-backed Host impossible to restart: the second start
  // hits ENGINE_BINDING_ALREADY_EXISTS. That never showed with the in-memory default, which
  // is precisely how a restart bug survives a green suite.
  //
  // Re-binding is still refused: if the row says something else, that is a contradiction to
  // investigate, not something to overwrite.
  const existing = bindings.read("d1-30s");
  if (existing === undefined) {
    bindings.bind("d1-30s", "hypit", { createdAt: "1970-01-01T00:00:00.000Z" });
  } else if (existing.engine !== "hypit") {
    throw new HttpError(500, "TRANSACTION_FAILED", "ENGINE_BINDING_CONTRADICTS_SEED");
  }
  const hypit = new HypitEngineAdapter({
    catalog: host.catalog,
    reader: new HypitReadAdapter(host.catalog),
    writer: host.writes.adapter,
  });
  return new EngineRegistry(bindings, { hypit });
}
