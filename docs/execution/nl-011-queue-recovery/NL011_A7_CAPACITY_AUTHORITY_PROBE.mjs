// NL-011-A7/A8 · one persistent local-media budget per database.
//
// The policy this probe checks, and only this policy:
//
//   · the budget of a database is one record; every connection that opens the file reads
//     the same one;
//   · a DECLARATION — the constructor option or the environment — is not an override: a
//     database that already holds a budget keeps it, and a declaration that contradicts
//     it is a configuration mistake that is refused at start-up;
//   · a connection that declares nothing uses the budget of the database, quietly;
//   · the claim transaction reads the budget and the occupancy together, so an
//     adjustment another process made applies to the next claim;
//   · an old database is initialized conservatively, keeps its jobs and its history, and
//     the budget it has already run at takes part in that initialization and nowhere
//     else;
//   · the trusted adjustment is a method of the store: a downgrade does not preempt
//     running work, and an upgrade takes effect for the next claim.
//
// The probe covers the cases the ruling names: two connections over one database, both
// start-up orders, and a re-open. Nothing renders and nothing calls a provider: the
// producers only contribute the durable rows the admission reads.
//
// It prints two lists.
//
//   §1  The policy, asserted. Every observation is checked against what the tree really
//       does: if one of them does not hold, the probe fails (exit 1) and says so.
//
//   §2  The acceptance checklist. Each property is reported as HOLDS or BROKEN.
//
// The exit code is 0 only when every observation of §1 holds AND every property of §2
// holds. The probe is the acceptance gate of the implemented policy: it must exit 0.
//
// 运行目录：仓库根。
// NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { PersistentJobStore } from '../../../src/host/persistent-job-store.js';
import { MaterializationStore } from '../../../src/host/materialize/materialization-store.js';

const NOW = Date.parse('2026-12-08T00:00:00.000Z');
const directories = [];
const open = [];

function databasePath() {
  const directory = mkdtempSync(join(tmpdir(), 'nl011a7-budget-'));
  directories.push(directory);
  return join(directory, 'host.sqlite');
}

/**
 * One connection over one database file.
 *
 * `capacity` is what this connection DECLARES. A connection that declares nothing is
 * opened without the option at all, which is what a Host that was started without a
 * budget in its environment does.
 */
function host(path, capacity) {
  const revisions = new RevisionStore(path, capacity === undefined ? {} : { mediaCapacity: capacity });
  open.push(() => revisions.close());
  return { revisions, jobs: new PersistentJobStore(revisions) };
}

/**
 * A materialize job with the real materialization row behind it.
 *
 * The materialize producer is the cheapest of the four: its committed input is one
 * materialization row, so a case about the budget needs no workflow and no provider.
 */
async function materializeJob(revisions, id) {
  const jobs = new PersistentJobStore(revisions);
  const materializations = new MaterializationStore(revisions);
  const job = jobs.create({ projectId: `p_${id}`, kind: 'materialize', payload: {} });
  await materializations.create({
    materializationId: `mat_${id}`, projectId: `p_${id}`, comparisonId: `cmp_${id}`, proposalId: `prop_${id}`,
    jobId: job.job_id, baseRevision: 1, sourceDigest: 'a'.repeat(64), controlRevision: 0,
    proposalSha256: '', assetInventorySha256: '', rightsDigest: '',
    requestDigest: 'b'.repeat(64), idempotencyKey: `k-${id}`, requestedBindings: [],
  });
  return job.job_id;
}

/** How many local-media jobs this database is running at once. */
function occupancy(revisions) {
  return revisions.compose((db) => Number(db.prepare(
    `SELECT COUNT(*) AS n FROM job WHERE kind IN ('render','materialize','snapshot_publish')
      AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))`).get().n));
}

/** The one record the budget of this database lives in. */
function record(revisions) {
  const row = revisions.compose((db) => db.prepare(
    'SELECT capacity, source, actor FROM host_media_budget WHERE id=1').get());
  if (row === undefined) return null;
  return { capacity: Number(row.capacity), source: String(row.source), actor: String(row.actor) };
}

/** How many budget records this database holds. There is only ever one. */
function recordCount(revisions) {
  return revisions.compose((db) => Number(db.prepare('SELECT COUNT(*) AS n FROM host_media_budget').get().n));
}

/** The smallest budget this database has already been claimed under. */
function durableFloor(revisions) {
  const row = revisions.compose((db) => db.prepare(`SELECT MIN(CASE WHEN json_valid(e.payload_json)
    THEN CAST(json_extract(e.payload_json,'$.media.budget') AS INTEGER) END) AS floor
    FROM job_event e WHERE e.type='running'`).get());
  return row.floor === null || row.floor === undefined ? null : Number(row.floor);
}

/** How many job rows and job events this database holds. */
function rows(revisions) {
  return revisions.compose((db) => ({
    jobs: Number(db.prepare('SELECT COUNT(*) AS n FROM job').get().n),
    events: Number(db.prepare('SELECT COUNT(*) AS n FROM job_event').get().n),
  }));
}

/** Whether an error is the configuration mistake of a declaration that contradicts the record. */
function isConflict(error) {
  return error !== undefined && /HOST_MEDIA_CAPACITY_MISMATCH/.test(String(error));
}

const observations = [];
const observe = (name, holds, detail) => {
  observations.push({ name, holds });
  console.log(`${holds ? 'HOLDS' : 'BROKEN'}  ${name}\n${detail}\n`);
};

const targets = [];
const target = (name, verdict, detail) => {
  targets.push({ name, verdict });
  console.log(`${verdict.padEnd(18)}${name}\n${detail}\n`);
};

// ── §1 · the policy, asserted ────────────────────────────────────────────────────────────

let orderA = null;
let orderB = null;
let reopened = null;
let environment = null;
let oldDatabase = null;
let adjustment = null;

try {
  // ── order A · the permissive connection starts first ──────────────────────────────────
  {
    const path = databasePath();
    const permissive = host(path, 2);
    let refusal = undefined;
    try { host(path, 1); } catch (error) { refusal = error; }
    const quiet = host(path);
    const first = await materializeJob(permissive.revisions, 'a1');
    const second = await materializeJob(permissive.revisions, 'a2');
    const byQuiet = quiet.jobs.claimMedia({ owner: 'cap_quiet', producer: 'materialize', clock: () => NOW });
    const again = quiet.jobs.claimMedia({ owner: 'cap_quiet_again', producer: 'materialize', clock: () => NOW });
    const running = occupancy(permissive.revisions);
    orderA = {
      refusal: isConflict(refusal), record: record(permissive.revisions), quietCapacity: quiet.revisions.mediaCapacity,
      claimed: byQuiet.claimed, again: again.claimed, running, records: recordCount(permissive.revisions),
    };
    observe('1 · order A · the permissive connection starts first', orderA.refusal
      && orderA.record?.capacity === 2 && orderA.records === 1
      && orderA.quietCapacity === 2 && orderA.claimed === true && orderA.again === true && orderA.running === 2, [
      `the connection that declares 2 initializes the record: ${JSON.stringify(orderA.record)}`,
      `the connection that declares 1 is refused   : ${String(orderA.refusal)}`,
      `the connection that declares nothing reads  : ${orderA.quietCapacity}`,
      `the two claims under that budget            : ${orderA.claimed} / ${orderA.again}`,
      `heavy local-media jobs running at once      : ${orderA.running}`,
      `the two jobs are ${first} and ${second}`,
    ].join('\n'));
  }

  // ── order B · the restrictive connection starts first ─────────────────────────────────
  {
    const path = databasePath();
    const restrictive = host(path, 1);
    let refusal = undefined;
    try { host(path, 2); } catch (error) { refusal = error; }
    const quiet = host(path);
    await materializeJob(restrictive.revisions, 'b1');
    await materializeJob(restrictive.revisions, 'b2');
    const byQuiet = quiet.jobs.claimMedia({ owner: 'cap_quiet', producer: 'materialize', clock: () => NOW });
    const again = quiet.jobs.claimMedia({ owner: 'cap_quiet_again', producer: 'materialize', clock: () => NOW });
    const running = occupancy(restrictive.revisions);
    orderB = {
      refusal: isConflict(refusal), record: record(restrictive.revisions), quietCapacity: quiet.revisions.mediaCapacity,
      claimed: byQuiet.claimed, again: again.claimed, running, floor: durableFloor(restrictive.revisions),
    };
    observe('2 · order B · the restrictive connection starts first', orderB.refusal
      && orderB.record?.capacity === 1 && orderB.quietCapacity === 1
      && orderB.claimed === true && orderB.again === false && orderB.running === 1, [
      `the connection that declares 1 initializes the record: ${JSON.stringify(orderB.record)}`,
      `the connection that declares 2 is refused       : ${String(orderB.refusal)}`,
      `the connection that declares nothing reads      : ${orderB.quietCapacity}`,
      `the two claims under that budget                : ${orderB.claimed} / ${orderB.again}`,
      `heavy local-media jobs running at once          : ${orderB.running}`,
      `the smallest budget this database ran at        : ${orderB.floor}`,
    ].join('\n'));
  }

  // ── the re-open · a third connection after the two were closed ─────────────────────────
  {
    const path = databasePath();
    const first = host(path, 1);
    await materializeJob(first.revisions, 'c1');
    await materializeJob(first.revisions, 'c2');
    first.jobs.claimMedia({ owner: 'cap_1', producer: 'materialize', clock: () => NOW });
    // The connection is gone; the database file is all that is left.
    first.revisions.close();

    // A third connection that declares nothing uses the budget of the database.
    const quiet = host(path);
    // A fourth one that declares something else is refused.
    let refusal = undefined;
    try { host(path, 3); } catch (error) { refusal = error; }
    const claim = quiet.jobs.claimMedia({ owner: 'cap_quiet_after_reopen', producer: 'materialize', clock: () => NOW });
    const running = occupancy(quiet.revisions);
    reopened = {
      refusal: isConflict(refusal), declared: quiet.revisions.mediaCapacity, record: record(quiet.revisions),
      refused: claim, running, floor: durableFloor(quiet.revisions),
    };
    observe('3 · the re-open · a third connection on the same file', reopened.refusal
      && reopened.declared === 1 && reopened.record?.capacity === 1
      && reopened.refused.claimed === false && reopened.refused.reason === 'CAPACITY_EXHAUSTED'
      && reopened.refused.capacity === 1 && reopened.running === 1, [
      `the budget the third connection reads          : ${reopened.declared}`,
      `the record the database holds                  : ${JSON.stringify(reopened.record)}`,
      `the connection that declares 3 is refused      : ${String(reopened.refusal)}`,
      `the claim under the budget of the database     : ${JSON.stringify(reopened.refused)}`,
      `heavy local-media jobs running at once         : ${reopened.running}`,
    ].join('\n'));
  }

  // ── the environment is a declaration, like the option ─────────────────────────────────
  {
    const path = databasePath();
    const previous = process.env.NARRALENS_MEDIA_CAPACITY;
    let fresh = undefined;
    let refusal = undefined;
    try {
      process.env.NARRALENS_MEDIA_CAPACITY = '3';
      fresh = host(path);
      const other = databasePath();
      const initialized = host(other, 1);
      try { host(other); } catch (error) { refusal = error; }
      environment = {
        freshCapacity: fresh.revisions.mediaCapacity, freshRecord: record(fresh.revisions),
        initialized: record(initialized.revisions), refusal: isConflict(refusal),
      };
    } finally {
      if (previous === undefined) delete process.env.NARRALENS_MEDIA_CAPACITY;
      else process.env.NARRALENS_MEDIA_CAPACITY = previous;
    }
    observe('4 · the environment is a declaration', environment.refusal
      && environment.freshCapacity === 3 && environment.freshRecord?.capacity === 3
      && environment.freshRecord?.source === 'environment'
      && environment.initialized?.capacity === 1, [
      `the environment initializes a fresh database at  : ${environment.freshCapacity}`,
      `the record it wrote                             : ${JSON.stringify(environment.freshRecord)}`,
      `the record of a database that had one           : ${JSON.stringify(environment.initialized)}`,
      `the environment against that record is refused  : ${String(environment.refusal)}`,
    ].join('\n'));
  }

  // ── an old database · no record, but jobs and history ─────────────────────────────────
  {
    const path = databasePath();
    const f = host(path, 2);
    const job = await materializeJob(f.revisions, 'old1');
    f.jobs.claimMedia({ owner: 'cap_2', producer: 'materialize', clock: () => NOW });
    f.jobs.recordCallback(job, { owner: 'cap_2', attempt: 1 }, { state: 'succeeded' }, new Date(NOW));
    const before = rows(f.revisions);
    const floor = durableFloor(f.revisions);
    // The database as it was before the record existed.
    f.revisions.compose((db) => db.exec('DROP TABLE host_media_budget'));
    f.revisions.close();

    const reopenedOld = host(path);
    const after = rows(reopenedOld.revisions);
    const initialized = record(reopenedOld.revisions);
    const capacity = reopenedOld.revisions.mediaCapacity;
    // The history takes part in the initialization and nowhere else.
    reopenedOld.revisions.setMediaBudget(3);
    const raised = record(reopenedOld.revisions);
    oldDatabase = {
      floor, before, after, initialized, raised, capacity,
    };
    observe('5 · an old database is initialized conservatively', oldDatabase.floor === 2
      && oldDatabase.initialized?.capacity === 1 && oldDatabase.capacity === 1
      && oldDatabase.before.jobs === oldDatabase.after.jobs
      && oldDatabase.before.events === oldDatabase.after.events
      && oldDatabase.raised?.capacity === 3, [
      `the budget the old database ran at              : ${oldDatabase.floor}`,
      `the record the initialization wrote            : ${JSON.stringify(oldDatabase.initialized)}`,
      `the jobs before and after                      : ${oldDatabase.before.jobs} / ${oldDatabase.after.jobs}`,
      `the events before and after                    : ${oldDatabase.before.events} / ${oldDatabase.after.events}`,
      `the record after the trusted adjustment        : ${JSON.stringify(oldDatabase.raised)}`,
    ].join('\n'));
  }

  // ── the trusted adjustment · a downgrade does not preempt, an upgrade waits ────────────
  {
    const path = databasePath();
    const f = host(path, 2);
    // A second connection that was opened BEFORE the adjustment.
    const other = host(path);
    const running = await materializeJob(f.revisions, 'down1');
    const waiting = await materializeJob(f.revisions, 'down2');
    const claimed = other.jobs.claimMedia({ owner: 'cap_2', producer: 'materialize', clock: () => NOW });
    const leaseBefore = f.revisions.readJob(running);
    const adjusted = f.revisions.setMediaBudget(1, { actor: 'operator' });
    const leaseAfter = f.revisions.readJob(running);
    const refused = other.jobs.claimMedia({ owner: 'cap_2_again', producer: 'materialize', clock: () => NOW });
    const upgraded = f.revisions.setMediaBudget(2);
    const afterUpgrade = other.jobs.claimMedia({ owner: 'cap_2_upgraded', producer: 'materialize', clock: () => NOW });
    adjustment = {
      claimed, adjusted, refused, upgraded, afterUpgrade, leaseBefore, leaseAfter,
      runningState: leaseAfter?.state, leaseOwner: leaseAfter?.lease_owner,
    };
    observe('6 · a downgrade does not preempt, an upgrade waits for the authority', claimed.claimed === true
      && adjusted.previous === 2 && adjusted.current === 1
      && leaseAfter?.state === 'running' && leaseAfter?.lease_owner === 'cap_2'
      && refused.claimed === false && refused.reason === 'CAPACITY_EXHAUSTED' && refused.capacity === 1
      && upgraded.current === 2 && afterUpgrade.claimed === true && afterUpgrade.capacity === 2, [
      `the job that was running                       : ${JSON.stringify(leaseBefore?.job_id)}`,
      `the lease after the downgrade                  : ${adjustment.runningState} / ${adjustment.leaseOwner}`,
      `the adjustment                                : ${JSON.stringify(adjusted)}`,
      `the claim after the downgrade                  : ${JSON.stringify(refused)}`,
      `the upgrade                                   : ${JSON.stringify(upgraded)}`,
      `the claim after the upgrade                   : ${JSON.stringify(afterUpgrade)}`,
    ].join('\n'));
  }
} finally {
  for (const close of open.splice(0).reverse()) { try { close(); } catch { /* already closed */ } }
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
}

// ── §2 · the acceptance checklist ────────────────────────────────────────────────────────

console.log('§2 · the acceptance checklist\n');

target('T1 · one budget for every connection over one database',
  orderA.record?.capacity === 2 && orderB.record?.capacity === 1 ? 'HOLDS' : 'BROKEN', [
    `the record of the database of order A          : ${JSON.stringify(orderA.record)}`,
    `the record of the database of order B          : ${JSON.stringify(orderB.record)}`,
    'the ruling wants one record per database, and both orders keep it',
  ].join('\n'));

target('T2 · a declaration that contradicts the record is a configuration mistake',
  orderA.refusal && orderB.refusal && reopened.refusal && environment.refusal ? 'HOLDS' : 'BROKEN', [
    `order A refuses the declaration of 1            : ${orderA.refusal}`,
    `order B refuses the declaration of 2            : ${orderB.refusal}`,
    `the re-open refuses the declaration of 3        : ${reopened.refusal}`,
    `the environment refuses a declaration            : ${environment.refusal}`,
  ].join('\n'));

target('T3 · a connection that declares nothing uses the budget of the database',
  orderA.quietCapacity === 2 && orderB.quietCapacity === 1 && reopened.declared === 1 ? 'HOLDS' : 'BROKEN', [
    `the quiet connection of order A reads           : ${orderA.quietCapacity}`,
    `the quiet connection of order B reads           : ${orderB.quietCapacity}`,
    `the quiet connection of the re-open reads       : ${reopened.declared}`,
    'the ruling wants the value of the database, and no refusal',
  ].join('\n'));

target('T4 · the environment is only a first-time candidate, afterwards a declaration',
  environment.freshRecord?.capacity === 3 && environment.freshRecord?.source === 'environment'
    && environment.refusal ? 'HOLDS' : 'BROKEN', [
    `the record a fresh database got from the environment : ${JSON.stringify(environment.freshRecord)}`,
    `a database that already had one                     : ${JSON.stringify(environment.initialized)}`,
    `the environment against that record is refused      : ${environment.refusal}`,
  ].join('\n'));

target('T5 · the budget in force is read from the database inside the claim transaction',
  orderA.claimed && orderA.again && orderB.claimed && !orderB.again ? 'HOLDS' : 'BROKEN', [
    `two claims under the budget of two                 : ${orderA.claimed} / ${orderA.again}`,
    `two claims under the budget of one                 : ${orderB.claimed} / ${orderB.again}`,
    'the ruling wants the record to decide, in the same transaction as the occupancy',
  ].join('\n'));

target('T6 · an old database is initialized conservatively and keeps its jobs and its history',
  oldDatabase.initialized?.capacity === 1 && oldDatabase.before.jobs === oldDatabase.after.jobs
    && oldDatabase.before.events === oldDatabase.after.events && oldDatabase.raised?.capacity === 3
    ? 'HOLDS' : 'BROKEN', [
    `the budget the old database ran at                : ${oldDatabase.floor}`,
    `the record the initialization wrote                : ${JSON.stringify(oldDatabase.initialized)}`,
    `the jobs before and after                          : ${oldDatabase.before.jobs} / ${oldDatabase.after.jobs}`,
    `the events before and after                        : ${oldDatabase.before.events} / ${oldDatabase.after.events}`,
    `the record after the trusted adjustment            : ${JSON.stringify(oldDatabase.raised)}`,
    'the ruling wants the history to take part in the initialization and nowhere else',
  ].join('\n'));

target('T7 · an explicit downgrade does not preempt, an upgrade waits for the authority',
  adjustment.adjusted?.current === 1 && adjustment.runningState === 'running'
    && adjustment.refused?.reason === 'CAPACITY_EXHAUSTED' && adjustment.afterUpgrade?.capacity === 2
    ? 'HOLDS' : 'BROKEN', [
    `the adjustment                                    : ${JSON.stringify(adjustment.adjusted)}`,
    `the job that was running after it                 : ${adjustment.runningState} / ${adjustment.leaseOwner}`,
    `the claim after the downgrade                      : ${JSON.stringify(adjustment.refused)}`,
    `the claim after the upgrade                       : ${JSON.stringify(adjustment.afterUpgrade)}`,
  ].join('\n'));

// ── the verdict ──────────────────────────────────────────────────────────────────────────

const brokenObservations = observations.filter((observation) => !observation.holds);
const brokenTargets = targets.filter((entry) => entry.verdict === 'BROKEN');

console.log(`§1 · ${observations.length - brokenObservations.length}/${observations.length} observations of the policy hold`);
console.log(`§2 · ${targets.length - brokenTargets.length}/${targets.length} properties of the checklist hold`);
if (brokenObservations.length > 0) {
  console.log(`the tree does not behave as this probe describes: ${brokenObservations.map((entry) => entry.name).join('; ')}`);
}
if (brokenTargets.length > 0) {
  console.log('the checklist is red: the properties above are not satisfied by this tree.');
}
process.exit(brokenObservations.length === 0 && brokenTargets.length === 0 ? 0 : 1);
