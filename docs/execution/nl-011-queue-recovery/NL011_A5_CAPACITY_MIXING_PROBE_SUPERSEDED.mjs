// NL-011-A5 · the media capacity configuration on one database.
//
// Four observations, each printed in its own rendering. Nothing renders and nothing calls
// a provider: the producers only contribute the durable rows the admission reads.
//
//   1. The mixing counterexample. Two Hosts on one database, one configured for one heavy
//      local job and one for two. The permissive Host claims first; the restrictive Host
//      is refused afterwards; and the permissive Host then takes a second slot. The
//      database ends up running two heavy local jobs at once although one of the Hosts on
//      it is configured for one.
//
//   2. The durable floor binds only after a claim. The restrictive Host claims first, and
//      from then on the permissive Host is held to one for ever: raising the configured
//      budget from one to two has no effect on that database, because the budget in force
//      is the smallest one the database has already been claimed under.
//
//   3. The configuration is not on the database. Two Hosts on one file may disagree, and
//      the database holds no record of either value. The only durable trace of a budget is
//      the one written into the payload of a `running` event — the running history, which
//      is a consequence of a claim and not a configuration.
//
//   4. A producer that does not ask. The materialize producer takes its own lease instead
//      of asking the shared admission, so the shared budget is over-spent without anybody
//      being refused — even though materialize is one of the four producers the shared
//      budget is meant to bound.
//
// The probe prints what it observed and exits 0 when every observation is the one the
// independent review describes, and 1 when one of them is not.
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

/** One Host over one database file: a store with its own configured budget. */
function host(path, capacity) {
  const revisions = new RevisionStore(path, { mediaCapacity: capacity });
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

/** Every table this database holds. A configuration would live in one of them. */
function tables(revisions) {
  return revisions.compose((db) => db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all()
    .map((row) => String(row.name)));
}

const findings = [];
const observe = (name, holds, detail) => {
  findings.push({ name, holds, detail });
  console.log(`${holds ? 'HOLDS' : 'BROKEN'}  ${name}\n${detail}\n`);
};

try {
  // ── 1 · the mixing counterexample ────────────────────────────────────────────────────
  {
    const path = databasePath();
    const permissive = host(path, 2);
    const restrictive = host(path, 1);
    const first = await creationJob(permissive.revisions, 'mix-1');
    const second = await creationJob(permissive.revisions, 'mix-2');
    const claimedByPermissive = permissive.jobs.claimMedia({ owner: 'host_capacity_2', producer: 'project_creation', clock: () => NOW });
    const refusedByRestrictive = restrictive.jobs.claimMedia({ owner: 'host_capacity_1', producer: 'project_creation', clock: () => NOW });
    const secondByPermissive = permissive.jobs.claimMedia({ owner: 'host_capacity_2_again', producer: 'project_creation', clock: () => NOW });
    const running = occupancy(permissive.revisions);
    const holds = claimedByPermissive.claimed === true
      && refusedByRestrictive.claimed === false && refusedByRestrictive.reason === 'CAPACITY_EXHAUSTED'
      && secondByPermissive.claimed === true && running === 2;
    observe('1 · the mixing counterexample', holds, [
      `the Host configured for 2 claims first : ${JSON.stringify(claimedByPermissive)}`,
      `the Host configured for 1 is then told : ${JSON.stringify(refusedByRestrictive)}`,
      `the Host configured for 2 claims again: ${JSON.stringify(secondByPermissive)}`,
      `heavy local-media jobs running at once: ${running}`,
      `the two jobs are ${first.job_id} and ${second.job_id}`,
    ].join('\n'));
  }

  // ── 2 · the durable floor binds only after a claim ───────────────────────────────────
  {
    const path = databasePath();
    const restrictive = host(path, 1);
    const permissive = host(path, 2);
    await creationJob(restrictive.revisions, 'floor-1');
    await creationJob(restrictive.revisions, 'floor-2');
    const claimedByRestrictive = restrictive.jobs.claimMedia({ owner: 'host_capacity_1', producer: 'project_creation', clock: () => NOW });
    const refusedPermissive = permissive.jobs.claimMedia({ owner: 'host_capacity_2', producer: 'project_creation', clock: () => NOW });
    // A third Host joins the same database with the budget raised from 1 to 2.
    const raised = host(path, 2);
    const refusedRaised = raised.jobs.claimMedia({ owner: 'host_capacity_2_raised', producer: 'project_creation', clock: () => NOW });
    const floor = durableFloor(restrictive.revisions);
    const holds = claimedByRestrictive.claimed === true
      && refusedPermissive.claimed === false && refusedPermissive.reason === 'CAPACITY_EXHAUSTED'
      && refusedRaised.claimed === false && refusedRaised.reason === 'CAPACITY_EXHAUSTED'
      && floor === 1;
    observe('2 · the durable floor binds only after a claim', holds, [
      `the Host configured for 1 claims first: ${JSON.stringify(claimedByRestrictive)}`,
      `the Host configured for 2 is refused  : ${JSON.stringify(refusedPermissive)}`,
      `a Host raised to 2 is refused as well: ${JSON.stringify(refusedRaised)}`,
      `the budget this database is held to   : ${floor}`,
    ].join('\n'));
  }

  // ── 3 · the configuration is not on the database ─────────────────────────────────────
  {
    const path = databasePath();
    const permissive = host(path, 2);
    const restrictive = host(path, 1);
    const holds = permissive.revisions.mediaCapacity === 2 && restrictive.revisions.mediaCapacity === 1
      && !tables(permissive.revisions).some((name) => /cap|budget|config|setting/i.test(name))
      && durableFloor(permissive.revisions) === null;
    observe('3 · the configuration is not on the database', holds, [
      `the first Host reads its budget as    : ${permissive.revisions.mediaCapacity}`,
      `the second Host reads its budget as   : ${restrictive.revisions.mediaCapacity}`,
      `both are over the same database file  : ${path}`,
      `the tables that database holds        : ${tables(permissive.revisions).join(', ')}`,
      `the durable budget before any claim   : ${durableFloor(permissive.revisions)}`,
      `the budget in force is NARRALENS_MEDIA_CAPACITY, read per process`,
    ].join('\n'));
  }

  // ── 4 · a producer that does not ask ─────────────────────────────────────────────────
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
    const head = single.jobs.mediaHead();
    // The creation producer asks, and spends the only slot of the budget.
    const claimed = single.jobs.claimMedia({ owner: 'creator', producer: 'project_creation', clock: () => NOW });
    // With the budget spent, the materialize job is the head of the shared queue: it is one
    // of the four producers the shared budget is meant to bound.
    const headAfter = single.jobs.mediaHead();
    // The materialize producer asks nobody: it takes its own lease while the budget is
    // already spent.
    const took = single.jobs.acquireLease(materializationJob.job_id, { owner: 'materialize_worker', leaseMs: 60000 });
    // A third producer asks now, and the budget is over-spent.
    const refused = single.jobs.claimMedia({ owner: 'another_creator', producer: 'project_creation', clock: () => NOW });
    const running = occupancy(single.revisions);
    const holds = head !== undefined && head.producer === 'project_creation'
      && claimed.claimed === true
      && headAfter !== undefined && headAfter.producer === 'materialize' && headAfter.job_id === materializationJob.job_id
      && took === true
      && refused.claimed === false && refused.reason === 'CAPACITY_EXHAUSTED'
      && running === 2 && single.revisions.mediaCapacity === 1;
    observe('4 · a producer that does not ask', holds, [
      `the head of the shared queue is        : ${JSON.stringify(head)}`,
      `the creation producer asks and spends : ${JSON.stringify(claimed)}`,
      `the head once the budget is spent     : ${JSON.stringify(headAfter)}`,
      `the materialize producer takes a lease: ${took}`,
      `a third producer asks and is told     : ${JSON.stringify(refused)}`,
      `heavy local-media jobs running at once: ${running}, the budget is ${single.revisions.mediaCapacity}`,
    ].join('\n'));
  }
} finally {
  for (const close of open.splice(0).reverse()) { try { close(); } catch { /* already closed */ } }
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
}

const broken = findings.filter((finding) => !finding.holds);
console.log(`${findings.length - broken.length}/${findings.length} observations hold`);
process.exit(broken.length === 0 ? 0 : 1);
