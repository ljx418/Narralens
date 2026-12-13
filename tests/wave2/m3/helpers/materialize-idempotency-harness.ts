import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AssetInventoryPort } from "../../../../src/host/projects/asset-inventory-port.js";
import { AssetRegistry } from "../../../../src/host/projects/asset-registry.js";
import { BindingService } from "../../../../src/host/materialize/binding-service.js";
import { DerivedArtifactStore } from "../../../../src/host/materialize/derived-artifact-store.js";
import {
  MaterializationStore,
  type CreateMaterialization,
  type MaterializationCreation,
} from "../../../../src/host/materialize/materialization-store.js";
import { MaterializeService } from "../../../../src/host/materialize/materialize-service.js";
import { MigratedAssetLedger } from "../../../../src/host/projects/migrated-asset-ledger.js";
import { NativePlanBuilder } from "../../../../src/host/materialize/native-plan-builder.js";
import { ProjectCatalog } from "../../../../src/host/projects/project-catalog.js";
import { ProjectResolver } from "../../../../src/host/projects/project-resolver.js";
import { ProxyRenderer } from "../../../../src/host/materialize/proxy-renderer.js";
import { RevisionStore } from "../../../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../../../src/host/persistent-job-store.js";
import { OPENFILM_UPSTREAM_SHA } from "../../../../src/host/engine/engine-binding-store.js";
import { treeDigest } from "../../../../src/host/projects/openfilm-migrator.js";
import type { ProposalComparison } from "../../../../src/contracts/types.js";
import type { MigrationPlanV1 } from "../../../../src/contracts/migration-types.js";
import type { MaterializationV1 } from "../../../../src/contracts/wave2-types.js";

/**
 * A minimal, real host for the materialization request path.
 *
 * Everything here is production code: the same `RevisionStore`, the same
 * `PersistentJobStore`, the same `MaterializationStore`, the same `MaterializeService`,
 * and a project that is really migrated, really bound to OpenFilm and really activated.
 * Nothing renders — the behaviour under test is entirely in the request path — but nothing
 * is stubbed out either, because a stubbed seam is exactly the kind of seam that hides
 * the defect this harness exists to reproduce.
 */

export const SOURCE_ID = "d1-30s";
export const TARGET_ID = "of_d1-30s_abcdef12";
export const MIGRATION_ID = "mig_0001";
export const COMPARISON_ID = "cmp_1";
export const PROPOSAL_ID = "proposal_1";

const dirs: string[] = [];
const stores: RevisionStore[] = [];

/** Closes every store and removes every directory the harness made. */
export async function releaseHarness(): Promise<void> {
  while (stores.length > 0) stores.pop()!.close();
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
}

/**
 * Releases every caller only once all of them have arrived.
 *
 * The point is that the release is decided by the number of arrivals, not by a timer: a
 * sleep would let the machine decide whether the race happened, and a test that passes
 * when the race did not happen proves nothing.
 */
export class Barrier {
  #arrived = 0;
  #released = false;
  #waiting: Array<() => void> = [];
  constructor(private readonly parties: number) {}
  async arrive(): Promise<void> {
    if (this.#released) return;
    this.#arrived += 1;
    if (this.#arrived >= this.parties) {
      this.#released = true;
      for (const release of this.#waiting.splice(0)) release();
      return;
    }
    await new Promise<void>((release) => { this.#waiting.push(release); });
  }
}

/**
 * The materialization store with a seam in front of the write.
 *
 * The barrier waits *before* the transaction is opened, never inside it: the store shares
 * one SQLite connection, so a request parked mid-transaction would keep the write lock
 * and the other request would fail with "cannot start a transaction within a
 * transaction" rather than race for the key. Parking outside the transaction is what
 * makes the two requests genuinely simultaneous at the point where the key is decided.
 *
 * Both write paths are intercepted — `create` (job already created) and `createWithJob`
 * (job created inside the same transaction) — so the same test exercises the old
 * three-write implementation and the fixed one-write implementation.
 */
export class BarrierMaterializationStore extends MaterializationStore {
  #gate: Barrier | undefined;

  constructor(revisions: RevisionStore) {
    super(revisions);
  }

  /** Parks every write until `parties` of them have arrived. */
  arm(parties: number): void {
    this.#gate = new Barrier(parties);
  }

  override async create(input: CreateMaterialization): Promise<MaterializationV1> {
    if (this.#gate !== undefined) await this.#gate.arrive();
    return await super.create(input);
  }

  override async createWithJob(
    input: Omit<CreateMaterialization, "jobId">,
    createJob: () => { job: { job_id: string }; publish: () => void },
  ): Promise<MaterializationCreation> {
    if (this.#gate !== undefined) await this.#gate.arrive();
    return await super.createWithJob(input, createJob);
  }
}

export interface Harness {
  service: MaterializeService;
  jobs: PersistentJobStore;
  materializations: MaterializationStore;
  revisions: RevisionStore;
  /** Parks every materialization write until the given number of them have arrived. */
  barrierAt: (parties: number) => void;
  /** Makes the request throw at `point`, the way a real interruption would. */
  crashAt: (point: "after_job_create") => void;
  /** The job rows in the database, read back from SQLite itself. */
  jobRows: () => Array<{ job_id: string; state: string }>;
  /** The materialization rows in the database, read back from SQLite itself. */
  materializationRows: () => Array<{ materialization_id: string; job_id: string; state: string }>;
}

export async function harness(): Promise<Harness> {
  const base = await mkdtemp(join(tmpdir(), "narralens-m33-idem-"));
  dirs.push(base);
  const sourceRoot = join(base, "source");
  const migrationRoot = join(base, "migrations");
  const targetRoot = join(migrationRoot, MIGRATION_ID);
  await mkdir(join(sourceRoot, "media"), { recursive: true });
  await mkdir(targetRoot, { recursive: true });
  await writeFile(join(sourceRoot, "runs.svrun"), "<svrun/>", "utf8");
  await writeFile(join(sourceRoot, "narration.wav"), "not really audio", "utf8");

  const revisions = new RevisionStore(join(base, "narralens.sqlite"));
  stores.push(revisions);
  const catalog = new ProjectCatalog(new Map([[SOURCE_ID, join(sourceRoot, "narralens.project.json")]]));
  const registry = new AssetRegistry(catalog, { videoFrames: async () => 300 });
  const plan: MigrationPlanV1 = {
    format: "narralens.migration-plan@1.0", migration_id: MIGRATION_ID, idempotency_key: "k",
    request_digest: "6".repeat(64), source_project_id: SOURCE_ID, source_revision: 3,
    source_digest: "5".repeat(64), source_engine: "hypit", target_project_id: TARGET_ID,
    target_engine: "openfilm", target_engine_upstream_sha: OPENFILM_UPSTREAM_SHA,
    identity_map: [{ source_id: "s1", target_id: "shot-001", start_frame: 0, end_frame_exclusive: 600 }],
    features: [], assets: [], subtitles: [], narration: null, validation_steps: [], blocking: [],
    created_at: new Date(0).toISOString(),
  };
  revisions.migrations.create({
    migrationId: MIGRATION_ID, projectId: SOURCE_ID, idempotencyKey: "k",
    requestDigest: "6".repeat(64), plan, sourceSha256Before: await treeDigest(sourceRoot),
  });
  for (const to of ["staged", "validated", "snapshot_published", "committed", "activated", "reported"] as const) {
    revisions.migrations.transition(MIGRATION_ID, revisions.migrations.require(MIGRATION_ID)!.state, to, new Date(0));
  }
  revisions.bindEngine(TARGET_ID, "openfilm", OPENFILM_UPSTREAM_SHA, SOURCE_ID, new Date(0));
  revisions.commitMigrationTarget({
    migrationId: MIGRATION_ID, projectId: TARGET_ID, revision: 4, snapshotId: "snap_1",
    sourceDigest: "5".repeat(64), engine: "openfilm", now: new Date(0),
  });

  const ledger = MigratedAssetLedger.create({ revisions, registry, catalog, migrationRoot });
  const resolver = new ProjectResolver({ catalog, revisions, migrationRoot });
  const inventory = new AssetInventoryPort({ resolver, registry, ledger });
  const artifacts = new DerivedArtifactStore(join(base, "derived"));
  const jobs = new PersistentJobStore(revisions);
  const materializations = new BarrierMaterializationStore(revisions);

  let crash: "after_job_create" | undefined;
  const service = new MaterializeService({
    jobs, materializations, artifacts, resolver, inventory,
    bindings: new BindingService({
      resolver, inventory,
      readComparison: async () => { throw new Error("not used by this test"); },
    }),
    plans: new NativePlanBuilder(),
    proxies: new ProxyRenderer({ artifacts, profile: "wave2-proxy-720p30-v1" }),
    resolveMedia: async () => { throw new Error("not used by this test"); },
    readComparison: async () => { throw new Error("not used by this test"); },
    fault: async (point) => {
      if (crash === point) throw new Error(`CRASH:${point}`);
    },
  });
  const jobRows = (): Array<{ job_id: string; state: string }> => revisions.compose((db) => db.prepare(
    "SELECT job_id, state FROM job ORDER BY created_at, job_id").all())
    .map((row) => ({ job_id: String(row.job_id), state: String(row.state) }));
  const materializationRows = (): Array<{ materialization_id: string; job_id: string; state: string }> =>
    revisions.compose((db) => db.prepare(
      "SELECT materialization_id, job_id, state FROM materialization ORDER BY created_at, materialization_id").all())
      .map((row) => ({
        materialization_id: String(row.materialization_id),
        job_id: String(row.job_id),
        state: String(row.state),
      }));
  return {
    service, jobs, materializations, revisions,
    barrierAt: (parties) => { materializations.arm(parties); },
    crashAt: (point) => { crash = point; },
    jobRows,
    materializationRows,
  };
}

export function comparison(): ProposalComparison {
  return {
    schema_version: "1.0", kind: "narralens.proposal_comparison", comparison_id: COMPARISON_ID,
    project_id: TARGET_ID, base_revision: 4,
    selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 600 },
    intent_sha256: "a".repeat(64), preserve: ["narration"], proposal_count: 1,
    proposals: [{
      proposal_id: PROPOSAL_ID, title: "双镜", summary: "s",
      strategy: { kind: "chronology", rationale: "r" },
      segments: [
        { segment_id: "seg-1", duration_frames: 300, role: "anchor", intent: "i", asset_requirement_ids: [] },
        { segment_id: "seg-2", duration_frames: 300, role: "context", intent: "i", asset_requirement_ids: [] },
      ],
      assets_needed: [], source_refs: [], requires_materialization: true, renderable: false,
      materialization_cost: { status: "unknown", currency: null, amount: null },
    }],
    generation_audit: { stdout_sha256: "b".repeat(64), model_names: [], total_cost_usd: null,
      duration_ms: null, num_turns: null, service_tier: null },
    created_at: new Date(0).toISOString(),
  };
}

export const BINDINGS = [
  { segment_id: "seg-1", asset_id: "asset_0", source_start_frame: 0, source_end_frame_exclusive: 300 },
  { segment_id: "seg-2", asset_id: "asset_1", source_start_frame: 0, source_end_frame_exclusive: 300 },
];

export const digestOf = (bindings: typeof BINDINGS): string =>
  createHash("sha256").update(JSON.stringify(bindings)).digest("hex");

export async function request(h: Harness, options: {
  key?: string; bindings?: typeof BINDINGS;
} = {}): Promise<{ job_id: string; materialization_id: string; replayed: boolean }> {
  const bindings = options.bindings ?? BINDINGS;
  return await h.service.request({
    projectId: TARGET_ID, comparisonId: COMPARISON_ID, proposalId: PROPOSAL_ID,
    baseRevision: 4, sourceDigest: "5".repeat(64), controlRevision: 0,
    bindings, idempotencyKey: options.key ?? "materialize-concurrent-0001",
    requestDigest: digestOf(bindings), comparison: comparison(),
  });
}
