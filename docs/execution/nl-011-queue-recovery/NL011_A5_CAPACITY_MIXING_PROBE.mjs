// NL-011-A5 · the media capacity configuration on one database — under the NL-011-A8 policy.
//
// This probe used to assert the A5 policy: two Hosts on one database could disagree about
// the budget, the database held no record of it, and the counterexample was that a
// permissive Host kept running two heavy local jobs while a restrictive one existed on
// the same file. NL-011-A8 replaced that policy with a single-row authority
// (`host_media_budget`), so this probe now asserts the SELECTED policy only:
//
//   1. The mixing counterexample is closed. A second connection that declares another
//      budget is refused at start-up with HOST_MEDIA_CAPACITY_MISMATCH; the database
//      keeps one budget; a connection that declares nothing reads that budget.
//
//   2. The configuration IS on the database. There is exactly one row in
//      `host_media_budget`, and every connection over the same file reads it.
//
//   3. The durable floor binds only at the first initialization. An old database — one
//      that has no record but has run media work — is initialized conservatively at the
//      budget it ran at, keeps its jobs and its history, and the history never lowers a
//      claim again.
//
//   4. Every producer is alike. The shared admission refuses the materialize producer
//      exactly as it refuses the others, so no producer can take a slot of its own.
//
// The superseded version of this probe, which asserts the A5 policy, is kept beside it
// as NL011_A5_CAPACITY_MIXING_PROBE_SUPERSEDED.mjs. The A5 observation about a producer
// that does not ask has moved to the A6 acceptance file
// (tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts), because A6
// wired the materialize producer into the shared admission.
//
// The probe prints what it observed and exits 0 when every observation is the one the
// selected policy describes, and 1 when one of them is not.
//
// 运行目录：仓库根。
// NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { PersistentJobStore } from '../../../src/host/persistent-job-store.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import { MaterializationStore } from '../../../src/host/materialize/materialization-store.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { styleDigest } from '../../../src/host/creative/digest.js';
import { enablePersonalTemplateSchema } from '../../../src/host/agent-driven/agent-schema.js';

const NOW = Date.parse('2026-12-08T00:00:00.000Z');
const vectors = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8'));
const directories = [];
const open = [];

function databasePath() {
  const directory = mkdtempSync(join(tmpdir(), 'nl011a5-capacity-'));
  directories.push(directory);
  return join(directory, 'host.sqlite');
}

/** One Host over one database file: a store with the budget it declares, or with none. */
function host(path, capacity) {
  const revisions = new RevisionStore(path, capacity === undefined ? {} : { mediaCapacity: capacity });
  open.push(() => revisions.close());
  revisions.compose((db) => { enablePersonalTemplateSchema(db, path); });
  return { revisions, jobs: new PersistentJobStore(revisions) };
}

/**
 * A project creation, reserved by the real store: the `snapshot_publish` job, the journal
 * transaction and the bootstrap command together. It is a producer the admission accepts.
 */
async function creationJob(revisions, key) {
  const repository = new ProductSqliteRepository(revisions);
  const creative = new CreativeService({ repository, now: () => Math.floor(NOW / 1000) });
  const creation = new ProjectCreationStore(revisions, () => new Date(NOW));
  const caller = createTrustedCallerContext({ principal_id: 'owner', channel: 'authenticated', source: 'driver_relay', session_ref: 'driver' });
  const ui = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'human' });
  const body = structuredClone(vectors.vectors.find((v) => v.id === 'definition:IntakePut:valid').value);
  body.intake_id = null;
  body.base_version = 0;
  body.brief.narration_asset_id = null;
  body.brief.content_brief.material_strategy.narration_asset_id = null;
  body.brief.content_brief.script_ref = null;
  body.brief.content_brief.style.style_digest = styleDigest(body.brief.content_brief.style);
  const intake = await creative.putIntake(body, caller);
  const decision = await creative.confirmIntake({
    meta: { idempotency_key: `confirm-${key}`, correlation_id: `confirm-${key}` },
    intake_id: intake.intake_id, intake_version: intake.version, brief_sha256: intake.brief_sha256,
    choice: 'confirm_brief',
  }, ui);
  const reservation = await creation.reserve({
    meta: { idempotency_key: key, correlation_id: key },
    intake_id: intake.intake_id, intake_version: intake.version, decision_id: decision.decision_id,
  }, 'owner');
  return { job_id: reservation.job_id, project_id: reservation.project_id };
}

/** How many local-media jobs this database is running at once. */
function occupancy(revisions) {
  return revisions.compose((db) => Number(db.prepare(
    `SELECT COUNT(*) AS n FROM job WHERE kind IN ('render','materialize','snapshot_publish')
      AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))`).get().n));
}

/** The budget this database has already been claimed under, read the way the admission reads it. */
function durableFloor(revisions) {
  const row = revisions.compose((db) => db.prepare(`SELECT MIN(CASE WHEN json_valid(e.payload_json)
    THEN CAST(json_extract(e.payload_json,'$.media.budget') AS INTEGER) END) AS floor
    FROM job_event e WHERE e.type='running'`).get());
  return row.floor === null || row.floor === undefined ? null : Number(row.floor);
}

/** Every table this database holds. */
function tables(revisions) {
  return revisions.compose((db) => db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all()
    .map((row) => String(row.name)));
}

/** The one row that holds the budget of this database. */
function record(revisions) {
  return revisions.compose((db) => {
    const row = db.prepare(`SELECT capacity, source, actor FROM host_media_budget WHERE id=1`).get();
    return row === undefined ? null : { capacity: Number(row.capacity), source: String(row.source), actor: String(row.actor) };
  });
}

/** How many rows the budget record has. There is only ever one. */
function recordCount(revisions) {
  return revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM host_media_budget`).get().n));
}

const findings = [];
const observe = (name, holds, detail) => {
  findings.push({ name, holds, detail });
  console.log(`${holds ? 'HOLDS' : 'BROKEN'}  ${name}\n${detail}\n`);
};

try {
  // ── 1 · the mixing counterexample is closed ───────────────────────────────────────────
  {
    const path = databasePath();
    const permissive = host(path, 2);
    let refusal = null;
    try { host(path, 1); } catch (error) { refusal = error; }
    const quiet = host(path, undefined);
    const recordNow = record(permissive.revisions);
    const holds = refusal !== null
      && /HOST_MEDIA_CAPACITY_MISMATCH/.test(String(refusal.message))
      && recordNow !== null && recordNow.capacity === 2
      && quiet.revisions.mediaCapacity === 2
      && occupancy(permissive.revisions) === 0;
    observe('1 · the mixing counterexample is closed', holds, [
      `a second connection that declares 1 is  : ${refusal === null ? 'ACCEPTED' : String(refusal.message)}`,
      `the budget the database holds          : ${JSON.stringify(recordNow)}`,
      `a connection that declares nothing reads: ${quiet.revisions.mediaCapacity}`,
      `heavy local-media jobs running at once : ${occupancy(permissive.revisions)}`,
    ].join('\n'));
  }

  // ── 2 · the configuration is on the database ─────────────────────────────────────────
  {
    const path = databasePath();
    const first = host(path, 2);
    const second = host(path, 2);
    const quiet = host(path, undefined);
    const holds = first.revisions.mediaCapacity === 2 && second.revisions.mediaCapacity === 2
      && quiet.revisions.mediaCapacity === 2
      && recordCount(first.revisions) === 1
      && tables(first.revisions).includes('host_media_budget')
      && durableFloor(first.revisions) === null;
    observe('2 · the configuration is on the database', holds, [
      `the first Host reads its budget as    : ${first.revisions.mediaCapacity}`,
      `the second Host reads its budget as   : ${second.revisions.mediaCapacity}`,
      `a Host that declares nothing reads    : ${quiet.revisions.mediaCapacity}`,
      `the rows the budget record has        : ${recordCount(first.revisions)}`,
      `the record itself                      : ${JSON.stringify(record(first.revisions))}`,
      `the tables that database holds        : ${tables(first.revisions).join(', ')}`,
    ].join('\n'));
  }

  // ── 3 · the floor binds only at the first initialization ─────────────────────────────
  {
    const path = databasePath();
    const roomy = host(path, 2);
    await creationJob(roomy.revisions, 'floor-1');
    await creationJob(roomy.revisions, 'floor-2');
    const claimed = roomy.jobs.claimMedia({ owner: 'host_capacity_2', producer: 'project_creation', clock: () => NOW });
    const floor = durableFloor(roomy.revisions);
    const jobsBefore = roomy.revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM job`).get().n));
    const eventsBefore = roomy.revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM job_event`).get().n));
    // An old database: the record did not exist yet, but the media work did.
    roomy.revisions.compose((db) => { db.exec('DROP TABLE host_media_budget'); });
    const reopened = host(path, undefined);
    const recordNow = record(reopened.revisions);
    const jobsAfter = reopened.revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM job`).get().n));
    const eventsAfter = reopened.revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM job_event`).get().n));
    // The history does not lower a claim: the trusted adjustment is the one that applies.
    reopened.revisions.setMediaBudget(3);
    const second = await creationJob(reopened.revisions, 'floor-3');
    const afterAdjustment = reopened.jobs.claimMedia({ owner: 'host_capacity_3', producer: 'project_creation', clock: () => NOW });
    const holds = claimed.claimed === true && floor === 2
      && recordNow !== null && recordNow.capacity === 1
      && jobsBefore === jobsAfter && eventsBefore === eventsAfter
      && afterAdjustment.claimed === true && afterAdjustment.capacity === 3
      && second.job_id !== undefined;
    observe('3 · the floor binds only at the first initialization', holds, [
      `the budget this database ran at         : ${floor}`,
      `the record the initialization wrote     : ${JSON.stringify(recordNow)}`,
      `the jobs before and after                : ${jobsBefore} / ${jobsAfter}`,
      `the events before and after             : ${eventsBefore} / ${eventsAfter}`,
      `the claim after the trusted adjustment   : ${JSON.stringify(afterAdjustment)}`,
    ].join('\n'));
  }

  // ── 4 · every producer is alike ──────────────────────────────────────────────────────
  {
    const path = databasePath();
    const single = host(path, 1);
    const materializations = new MaterializationStore(single.revisions);
    const materializationJob = single.jobs.create({ projectId: 'zz_materialize', kind: 'materialize', payload: {} });
    await materializations.create({
      materializationId: 'm1', projectId: 'zz_materialize', comparisonId: 'c', proposalId: 'r',
      jobId: materializationJob.job_id, baseRevision: 1, sourceDigest: 'a'.repeat(64),
      controlRevision: 0, proposalSha256: '', assetInventorySha256: '', rightsDigest: '',
      requestDigest: 'b'.repeat(64), idempotencyKey: 'k-m1', requestedBindings: [],
    });
    await creationJob(single.revisions, 'bypass-1');
    // The creation producer asks, and spends the only slot of the budget.
    const claimed = single.jobs.claimMedia({ owner: 'creator', producer: 'project_creation', clock: () => NOW });
    // The materialize producer asks the same admission and is told the same thing.
    const refused = single.jobs.claimMedia({ owner: 'materialize_worker', producer: 'materialize', clock: () => NOW });
    const materializeRow = single.revisions.readJob(materializationJob.job_id);
    const runningEvents = single.revisions.compose((db) => Number(db.prepare(
      `SELECT COUNT(*) AS n FROM job_event WHERE job_id=? AND type='running'`).get(materializationJob.job_id).n));
    const holds = claimed.claimed === true
      && refused.claimed === false && refused.reason === 'CAPACITY_EXHAUSTED'
      && materializeRow !== undefined && materializeRow.state === 'queued'
      && runningEvents === 0
      && occupancy(single.revisions) === 1 && single.revisions.mediaCapacity === 1;
    observe('4 · every producer is alike', holds, [
      `the creation producer asks and spends   : ${JSON.stringify(claimed)}`,
      `the materialize producer asks and is told: ${JSON.stringify(refused)}`,
      `the materialization job is              : ${materializeRow === undefined ? 'gone' : materializeRow.state}`,
      `the running events of that job         : ${runningEvents}`,
      `heavy local-media jobs running at once : ${occupancy(single.revisions)}, the budget is ${single.revisions.mediaCapacity}`,
    ].join('\n'));
  }
} finally {
  for (const close of open.splice(0).reverse()) { try { close(); } catch { /* already closed */ } }
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
}

const broken = findings.filter((finding) => !finding.holds);
console.log(`${findings.length - broken.length}/${findings.length} observations hold`);
process.exit(broken.length === 0 ? 0 : 1);
