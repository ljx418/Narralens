/**
 * NL-009 R2: a render reconciliation refusal reaches the wire with its own readable
 * reason and its own next actions, and every other RUN_GATE_BLOCKED does not move.
 *
 * The refusal is not hand-written here: it is produced by the real settlement authority
 * over a real job database, and it travels through the real `AgentHttpRouter` over a
 * real HTTP request. The five reasons below are the complete closed set the authority
 * can answer with, so this file also proves the router's table covers all of them.
 *
 * The boundary this does NOT cross: the wire envelope is the frozen `Error` definition,
 * nothing is added to it, and the answer carries no pid, path, job identifier or attempt
 * number.
 */
import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { ScopedAgentAuth } from '../../../src/host/agent-driven/scoped-auth.js';
import { AgentHttpRouter } from '../../../src/host/agent-driven/agent-http-router.js';
import { ApplicationDispatcher } from '../../../src/host/agent-driven/application-dispatcher.js';
import { CreatedRenderSettlement } from '../../../src/host/agent-driven/created-render-settlement.js';
import { CREATED_TASK_DDL, type TaskLease, type TaskTransactionDb } from '../../../src/host/agent-driven/created-task-store.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';
import { errorFromHostResponse } from '../../../src/mcp/host-error-mapping.js';
import type { Error as WireError, JobReceipt, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

const PROJECT_ID = 'project-reconciliation';
const RUN_ID = 'run-reconciliation';
const LEASE: TaskLease = { owner: 'worker-1', attempt: 1 };
const GENERATION = 1;
const GENERIC_MESSAGE = '请求未完成，请按当前权限和状态处理';
const GENERIC_ACTIONS = ['read_current_context'];
/** The receipt the stub producer answers with once the authority admits the request. */
const RECEIPT = {
  job_id: 'job-admitted', project_id: PROJECT_ID, state: 'queued', attempt: 0, snapshot_id: 'snapshot-1',
  result_ref: null, next_actions: [], execution: null, bootstrap: null,
} as unknown as JobReceipt;

function helper(lifetimeMs: number): ChildProcess {
  return spawn(process.execPath, ['-e', `setTimeout(()=>{},${lifetimeMs})`], { detached: true, stdio: 'ignore' });
}

/** `otherGate` replaces the settlement producer with a plain gate refusal. */
async function fixture(options: { otherGate?: boolean } = {}) {
  const store = new RevisionStore();
  const db = store.compose((connection) => connection) as unknown as DatabaseSync;
  store.atomic(() => db.exec(CREATED_TASK_DDL));
  const settlement = new CreatedRenderSettlement(store);
  const rows = {
    within: <T>(work: () => T): T => work(),
    prepare: (sql: string) => db.prepare(sql),
  } as unknown as TaskTransactionDb;
  let origin = '';
  const auth = new ScopedAgentAuth(() => origin, Date.now);
  // The producer does what the real reservation gate does first for a render: it asks
  // the settlement authority whether the step is clear, on the caller's own transaction.
  const dispatcher = new ApplicationDispatcher({
    'task.prepare': async (input) => {
      if (options.otherGate === true) throw new ProductError('RUN_GATE_BLOCKED', 'Final quality checks are not all proven');
      const request = input as TaskPrepare;
      settlement.assertClear(rows, { project_id: request.project_id, run_id: request.execution.run_id, step_id: request.execution.step_id });
      return RECEIPT;
    },
  });
  const router = new AgentHttpRouter(auth, () => origin, dispatcher);
  const server = createServer((req, res) => { void router.handle(req, res); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const driver = auth.issue({ principal_id: 'local-user', channel: 'authenticated', expires_at: Date.now() + 60_000 });
  const prepare = async (stepId: string, key: string) => {
    const body: TaskPrepare = {
      meta: { idempotency_key: key, correlation_id: key },
      project_id: PROJECT_ID, kind: 'render_snapshot', input_refs: [], snapshot_id: 'snapshot-1', base_revision: 0,
      source_digest: 'a'.repeat(64),
      execution: { run_id: RUN_ID, plan_version: 1, step_id: stepId, attempt: 2, input_digest: 'a'.repeat(64), run_scope_digest: 'b'.repeat(64), authorization_id: 'grant-1' },
      render_spec: { engine_id: 'openfilm', engine_version: 'pinned', config_digest: 'c'.repeat(64), width: 320, height: 180, fps_numerator: 30, fps_denominator: 1, container: 'mp4', video_codec: 'h264', audio_codec: 'aac' },
    };
    const response = await fetch(`${origin}/api/agent/v1/projects/${PROJECT_ID}/tasks`, {
      method: 'POST',
      headers: { Origin: origin, Authorization: 'Bearer ' + driver.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as WireError & JobReceipt };
  };
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    store.close();
  };
  /** A render job running under the fixture lease, bound to a real process, then parked. */
  const interrupted = (jobId: string, stepId: string, child: ChildProcess | undefined) => {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,cost_status,created_at,updated_at,terminal_reason)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(jobId, PROJECT_ID, 'render', 'a'.repeat(64), 'running', LEASE.owner, Date.now() + 60_000, LEASE.attempt, 3, 'unknown', now, now, '');
    db.prepare(`INSERT INTO created_task_input(job_id,project_id,principal_id,run_id,plan_version,step_id,execution_attempt,request_digest,request_json,stage_token,accepted_json,job_kind,max_attempts,created_at)
      VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)`)
      .run(jobId, PROJECT_ID, 'local-user', RUN_ID, stepId, LEASE.attempt, 'b'.repeat(64), '{}', `token-${jobId}`, '{}', 'render', 3, now);
    if (child) {
      const observed = observeCacheProcessIdentity(child.pid ?? -1);
      expect(observed.presence).toBe('known');
      settlement.recordIntent(rows, { job_id: jobId, lease: LEASE, host_generation: GENERATION });
      settlement.recordProcess(jobId, LEASE, GENERATION, observed.identity!);
    }
    db.prepare("UPDATE job SET state='attention',lease_owner=NULL,lease_expires_at=NULL,terminal_reason='RENDER_INTERRUPTED_RECONCILIATION_REQUIRED' WHERE job_id=?").run(jobId);
  };
  /** A proof row the settlement pass never wrote: this test's own forgery. */
  const forgedProof = (jobId: string, overrides: Record<string, unknown> = {}) => {
    const binding = db.prepare('SELECT * FROM created_render_settlement_process WHERE job_id=?').get(jobId) as Record<string, unknown>;
    const row = {
      job_id: jobId, lease_attempt: LEASE.attempt, pid: Number(binding.pid), lease_owner: String(binding.lease_owner),
      pgid: Number(binding.pgid), sid: Number(binding.sid), start_ticks: Number(binding.start_ticks),
      binding_generation: Number(binding.host_generation), issued_generation: 2,
      settled_at: new Date().toISOString(), proof_digest: 'f'.repeat(64), ...overrides,
    };
    db.prepare(`INSERT INTO created_render_settlement_proof(job_id,lease_attempt,pid,lease_owner,pgid,sid,start_ticks,binding_generation,issued_generation,settled_at,proof_digest)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(row.job_id, row.lease_attempt, row.pid, row.lease_owner, row.pgid, row.sid, row.start_ticks, row.binding_generation, row.issued_generation, row.settled_at, row.proof_digest);
  };
  const bindingOf = (jobId: string) => db.prepare('SELECT * FROM created_render_settlement_process WHERE job_id=?').get(jobId) as Record<string, unknown>;
  return { settlement, prepare, close, interrupted, forgedProof, bindingOf };
}

describe('the render reconciliation refusal on the wire', () => {
  it('answers every settlement reason with its own reason and its own next actions', async () => {
    const f = await fixture();
    const children = [helper(600_000), helper(600_000), helper(600_000), helper(600_000)];
    try {
      f.interrupted('job-unbound', 'step-unbound', undefined);
      f.interrupted('job-missing', 'step-missing', children[0]!);
      f.interrupted('job-foreign', 'step-foreign', children[1]!);
      f.forgedProof('job-foreign', { pgid: Number(f.bindingOf('job-foreign').pgid) + 1 });
      f.interrupted('job-generation', 'step-generation', children[2]!);
      f.forgedProof('job-generation', { binding_generation: GENERATION + 1 });
      f.interrupted('job-damaged', 'step-damaged', children[3]!);
      f.forgedProof('job-damaged');

      const seen = new Set<string>();
      for (const step of ['step-unbound', 'step-missing', 'step-foreign', 'step-generation', 'step-damaged']) {
        const { status, body } = await f.prepare(step, 'render-' + step);
        expect(status).toBe(428);
        expect(body.code).toBe('RUN_GATE_BLOCKED');
        expect(body.http_status).toBe(428);
        expect(body.retryable).toBe(false);
        expect(body.next_actions).toEqual(['reconcile_render_process', 'read_current_context']);
        expect(body.message).not.toBe(GENERIC_MESSAGE);
        expect(body.message.length).toBeGreaterThan(0);
        expect(seen.has(body.message)).toBe(false);
        seen.add(body.message);
        // The envelope is the frozen Error definition and nothing else.
        expect(Object.keys(body).sort()).toEqual(['code', 'correlation_id', 'http_status', 'message', 'next_actions', 'retryable', 'schema_version']);
        // No pid, path, job identifier or attempt number reaches the client: the two
        // fields this change authors carry no digit, no separator and no identifier.
        expect(`${body.message} ${body.next_actions.join(' ')}`).not.toMatch(/job-|[/\\]|\d/u);
      }
      expect(seen.size).toBe(5);
    } finally {
      for (const child of children) child.kill('SIGKILL');
      await f.close();
    }
  }, 120_000);

  it('keeps every other RUN_GATE_BLOCKED exactly as it was', async () => {
    const f = await fixture({ otherGate: true });
    try {
      const { status, body } = await f.prepare('step-other', 'render-other');
      expect(status).toBe(428);
      expect(body.code).toBe('RUN_GATE_BLOCKED');
      expect(body.message).toBe(GENERIC_MESSAGE);
      expect(body.next_actions).toEqual(GENERIC_ACTIONS);
    } finally {
      await f.close();
    }
  }, 60_000);

  it('refuses the unsettled step, then admits the same request once the authority proves it', async () => {
    const f = await fixture();
    const child = helper(600_000);
    try {
      f.interrupted('job-live', 'step-live', child);
      const refused = await f.prepare('step-live', 'render-live');
      expect(refused.status).toBe(428);
      expect(refused.body.next_actions).toEqual(['reconcile_render_process', 'read_current_context']);

      const settled = await f.settlement.reconcile({ issued_generation: GENERATION, terminate: true });
      expect(settled).toEqual([expect.objectContaining({ job_id: 'job-live', settled: true })]);
      const admitted = await f.prepare('step-live', 'render-live');
      expect(admitted.status).toBe(202);
      expect(admitted.body.job_id).toBe('job-admitted');
    } finally {
      child.kill('SIGKILL');
      await f.close();
    }
  }, 120_000);

  it('lets an Agent read the same reason and the same actions through the MCP facade', async () => {
    const f = await fixture();
    const child = helper(600_000);
    try {
      f.interrupted('job-facade', 'step-facade', child);
      const { status, body } = await f.prepare('step-facade', 'render-facade');
      const facade = errorFromHostResponse(status, body, 'facade-correlation');
      expect(facade.code).toBe('RUN_GATE_BLOCKED');
      expect(facade.message).toBe(body.message);
      expect(facade.next_actions).toEqual(['reconcile_render_process', 'read_current_context']);
      expect(facade.retryable).toBe(false);
    } finally {
      child.kill('SIGKILL');
      await f.close();
    }
  }, 120_000);
});
