/**
 * NL-009 R3: the explicit reconciliation may only signal what it can still attribute.
 *
 * The Host's own exit wait and this explicit pass share ONE authorisation rule
 * (`pinnedTargets`): the recorded leader is verified, the group is enumerated, and the
 * batch of members is accepted only when the kernel STILL names that exact leader after
 * the enumeration. Between those two readings the leader may end and its group number
 * may be reused - and then the enumeration returns the real members of somebody else's
 * group, which a process descriptor would faithfully and wrongly deliver to.
 *
 * Everything here is real except the fault: a real Host database, the real settlement
 * authority, and REAL short-lived processes whose kernel identity is really read. The
 * fault is injected at the observer seam, which is where the production code asks the
 * kernel.
 */
import { expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import { disposeGroupHelpers, sleep, startGroupHelper, stillOurs, type GroupHelper } from './helpers/process-group-helper.js';
import { CreatedRenderSettlement, realRenderProcessObserver, type RenderProcessObserver } from '../../../src/host/agent-driven/created-render-settlement.js';
import { CREATED_TASK_DDL, type TaskLease, type TaskTransactionDb } from '../../../src/host/agent-driven/created-task-store.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';
import type { PinnedSignalTarget } from '../../../src/host/render/pinned-signal.js';

const LEASE: TaskLease = { owner: 'worker-1', attempt: 1 };
const STEP_ID = 'delivery';

interface Fixture {
  readonly db: DatabaseSync;
  readonly rows: TaskTransactionDb;
  readonly settlement: CreatedRenderSettlement;
  readonly projectId: string;
  readonly close: () => Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const f = await createdProjectFixture();
  try {
    const db = f.host.revisions.compose((connection) => connection) as unknown as DatabaseSync;
    if (!db.prepare("SELECT name FROM sqlite_master WHERE name='created_task_input'").get()) {
      f.host.revisions.atomic(() => db.exec(CREATED_TASK_DDL));
    }
    return {
      db,
      rows: { within: <T>(work: () => T): T => work(), prepare: (sql: string) => db.prepare(sql) } as unknown as TaskTransactionDb,
      settlement: new CreatedRenderSettlement(f.host.revisions),
      projectId: f.projectId,
      close: () => f.close(),
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}

/** A render job that is running under the fixture lease, exactly as a live attempt is. */
function runningRenderJob(f: Fixture, jobId: string): void {
  const now = new Date().toISOString();
  f.db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,cost_status,created_at,updated_at,terminal_reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.projectId, 'render', 'a'.repeat(64), 'running', LEASE.owner, Date.now() + 60_000, LEASE.attempt, 3, 'unknown', now, now, '');
  f.db.prepare(`INSERT INTO created_task_input(job_id,project_id,principal_id,run_id,plan_version,step_id,execution_attempt,request_digest,request_json,stage_token,accepted_json,job_kind,max_attempts,created_at)
    VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.projectId, 'owner', 'run-settlement', STEP_ID, LEASE.attempt, 'b'.repeat(64), '{}', `token-${jobId}`, '{}', 'render', 3, now);
}

/** Bind the attempt to the real kernel identity of the helper's leader, then park it. */
function bindAndPark(f: Fixture, jobId: string, helper: GroupHelper): void {
  const observed = observeCacheProcessIdentity(helper.leaderPin.pid);
  expect(observed.presence).toBe('known');
  f.settlement.recordIntent(f.rows, { job_id: jobId, lease: LEASE, host_generation: 1 });
  f.settlement.recordProcess(jobId, LEASE, 1, observed.identity!);
  f.db.prepare("UPDATE job SET state='attention',lease_owner=NULL,lease_expires_at=NULL,terminal_reason='RENDER_INTERRUPTED_RECONCILIATION_REQUIRED' WHERE job_id=?").run(jobId);
}

it('refuses to bind a process to a lease that has already expired', async () => {
  const f = await fixture();
  const helper = await startGroupHelper('ends');
  try {
    runningRenderJob(f, 'job-expired');
    // The lease ran out while the process was still being started: the binding may not
    // be recorded, because nothing would then be able to prove that this process belongs
    // to a live attempt of this job.
    f.db.prepare('UPDATE job SET lease_expires_at=? WHERE job_id=?').run(Date.now() - 1_000, 'job-expired');

    const observed = observeCacheProcessIdentity(helper.leaderPin.pid);
    expect(observed.presence).toBe('known');
    f.settlement.recordIntent(f.rows, { job_id: 'job-expired', lease: LEASE, host_generation: 1 });

    let code: string | undefined;
    try { f.settlement.recordProcess('job-expired', LEASE, 1, observed.identity!); }
    catch (error) { code = (error as { code?: string } | null)?.code; }
    expect(code).toBe('REVISION_CONFLICT');

    // Nothing was bound, so the attempt can never be settled from a process row.
    expect(Number(f.db.prepare('SELECT count(*) AS n FROM created_render_settlement_process WHERE job_id=?').get('job-expired')?.n)).toBe(0);
  } finally {
    await disposeGroupHelpers();
    await f.close();
  }
}, 120_000);

it('never signals a member batch when the leader changed during the group enumeration', async () => {
  const f = await fixture();
  const helper = await startGroupHelper('survives');
  try {
    runningRenderJob(f, 'job-recycled');
    bindAndPark(f, 'job-recycled', helper);

    const addressed: PinnedSignalTarget[] = [];
    let reads = 0;
    const observer: RenderProcessObserver = {
      identity: (pid) => {
        reads += 1;
        // Every second read - the one that happens after the group was enumerated -
        // reports a different process behind the same number.
        if (reads % 2 === 0) {
          return {
            presence: 'known',
            identity: { pid, ppid: 1, pgid: helper.leaderPin.pgid, sid: helper.leaderPin.sid, start_ticks: 1, state: 'S' },
            reason: null,
          };
        }
        return realRenderProcessObserver.identity(pid);
      },
      group: (pgid) => realRenderProcessObserver.group(pgid),
      signalPinned: (target, signal) => { addressed.push(target); return realRenderProcessObserver.signalPinned(target, signal); },
    };

    const outcomes = await f.settlement.reconcile({
      issued_generation: 2, terminate: true, observer, grace_ms: 150, confirm_ms: 200,
    });

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ job_id: 'job-recycled', settled: false });
    // Nothing was addressed at all: not the members, and not the leader.
    expect(addressed).toEqual([]);
    // The descendant in that group was never touched, and the attempt stays unsettled.
    expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
    expect(f.settlement.pending()).toEqual([{ job_id: 'job-recycled', attempt: 1 }]);
  } finally {
    await disposeGroupHelpers();
    await f.close();
  }
}, 120_000);

it('still terminates and proves an attempt whose leader and members stay attributable', async () => {
  const f = await fixture();
  // The member ends on the polite signal. A member that ignored it would keep the group
  // occupied after the leader is gone - and once the leader is gone this pass does not
  // signal anything, which is the refusal the case above proves.
  const helper = await startGroupHelper('ends');
  try {
    runningRenderJob(f, 'job-attributable');
    bindAndPark(f, 'job-attributable', helper);

    const addressed: PinnedSignalTarget[] = [];
    const observer: RenderProcessObserver = {
      identity: (pid) => realRenderProcessObserver.identity(pid),
      group: (pgid) => realRenderProcessObserver.group(pgid),
      signalPinned: (target, signal) => { addressed.push(target); return realRenderProcessObserver.signalPinned(target, signal); },
    };

    const outcomes = await f.settlement.reconcile({
      issued_generation: 2, terminate: true, observer, grace_ms: 300, confirm_ms: 5_000,
    });

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ job_id: 'job-attributable', attempt: 1, settled: true, terminated: true });
    // Both the leader and the member were addressed, each by its own pinned identity.
    expect(addressed.map((target) => target.pid).sort()).toEqual([helper.leaderPin.pid, helper.descendantPid].sort());
    await sleep(50);
    expect(f.settlement.pending()).toEqual([]);
  } finally {
    await disposeGroupHelpers();
    await f.close();
  }
}, 120_000);
