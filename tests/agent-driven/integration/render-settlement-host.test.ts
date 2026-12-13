/**
 * NL-009 R2: the refusal and its lifting are proven on the REAL assembled Host route.
 *
 * `task.prepare` is invoked through the real dispatcher of a real `CreationApplication`
 * with a real grant, on a project whose source really was assembled, reviewed and
 * adopted. The only thing that is not production is the renderer of the interrupted
 * attempt: it is a trivial detached helper process whose kernel identity is really
 * observed and really recorded.
 *
 * What is asserted is the count of durable rows, not merely an error code: an unsettled
 * step creates no job at all, a settled step creates exactly one, and replaying that
 * request returns the same job without creating another.
 */
import { expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import { CreatedRenderSettlement } from '../../../src/host/agent-driven/created-render-settlement.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';
import { validateAgentRouteInput, validateAgentRouteOutput } from '../../../src/contracts/agent-driven-validator.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { computeRenderConfigDigest } from '../../../src/host/render/render-profile.js';
import { executionProfile } from '../../../src/host/creative/execution-profile.js';
import { RENDER_PIN } from '../../../src/host/render/upstream-pin.js';
import type { ApplicationPorts, JobReceipt, RenderSpec, ReviewPackage, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

const STEP_ID = 'delivery';
const LEASE = { owner: 'worker-1', attempt: 1 } as const;

/**
 * A detached process that stays alive until something kills it.
 *
 * It deliberately has NO wall-clock lifetime of its own. A helper that ends by itself
 * can end between the observation and the reconciliation - the fixture builds a real
 * assembled project first, and under load that alone can outlast any fixed lifetime -
 * and then the attempt has already settled by the time `reconcile` runs, which shows
 * up as a `terminated: false` object mismatch instead of as the fixture fault it is.
 * The test's own timeout is what bounds this process.
 */
function helper(): ChildProcess {
  return spawn(process.execPath, ['-e', 'setInterval(()=>{},60_000)'], { detached: true, stdio: 'ignore' });
}

function codeOf(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

it('refuses an unsettled render on the real task.prepare route, then admits exactly one job and replays it', async () => {
  const f = await createdProjectFixture({ localInputs: true, nativeStage: { width: 320, height: 180 } });
  let child: ChildProcess | undefined;
  /** The kernel identity of this test's own helper, so cleanup can tell it apart. */
  let helperStartTicks: number | null = null;
  const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });
  const db = f.host.revisions.compose((connection) => connection) as unknown as DatabaseSync;
  const jobCount = (): number => Number(db.prepare('SELECT count(*) AS n FROM job').get()?.n);
  async function call<K extends keyof ApplicationPorts>(id: K, input: Parameters<ApplicationPorts[K]>[0], ui = false): Promise<Awaited<ReturnType<ApplicationPorts[K]>>> {
    return validateAgentRouteOutput(id, await f.app.dispatcher.invoke(id, validateAgentRouteInput(id, input), ui ? f.ui.principal : f.driver.principal));
  }
  async function terminal(job: JobReceipt, timeout = 300_000): Promise<JobReceipt> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const response = await f.request(`/api/agent/v1/projects/${f.projectId}/jobs/${job.job_id}`);
      expect(response.status).toBe(200);
      job = await response.json() as JobReceipt;
      if (['succeeded', 'failed', 'cancelled', 'attention'].includes(job.state)) return job;
      await new Promise<void>((done) => { setTimeout(done, 50); });
    }
    throw new Error('the job did not converge: ' + job.state);
  }
  try {
    const ff = (args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { timeout: 120_000, windowsHide: true });
    ff(['-f', 'lavfi', '-i', 'color=c=0x185a88:s=320x180:r=30:d=60', '-threads', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(f.root, 'inputs', 'video.mp4')]);
    ff(['-f', 'lavfi', '-i', 'sine=frequency=430:sample_rate=48000:duration=60', '-threads', '1', '-c:a', 'pcm_s16le', join(f.root, 'inputs', 'voice.wav')]);
    const ui = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: f.ui.principal.session_ref });
    const assets = [];
    for (const [file, kind] of [['video.mp4', 'video'], ['voice.wav', 'audio']] as const) {
      const bytes = await readFile(join(f.root, 'inputs', file));
      assets.push(await f.app.localAssets!.import({
        project_id: f.projectId, idempotency_key: 'import-' + kind, relative_path: file,
        expected_sha256: createHash('sha256').update(bytes).digest('hex'), kind,
        source: { kind: 'generated', label: 'Locally generated diagnostic, no creator video claim' },
        license: { status: 'cleared', label: 'Self-generated local noncommercial test signal only', commercial_use: false },
        recording_origin: kind === 'audio' ? 'synthetic' : null, attestation_ref: 'diagnostic-' + kind,
      }, ui));
    }
    const created = f.app.creation.forProject(f.projectId)!, brief = structuredClone(created.brief);
    brief.duration_seconds = 60; brief.local_asset_ids = assets.map((a) => a.asset_id); brief.narration_asset_id = assets[1]!.asset_id;
    Object.assign(brief.content_brief.material_strategy, { asset_ids: brief.local_asset_ids, narration_asset_id: brief.narration_asset_id, rights_refs: assets.map((a) => ({ id: a.rights_ref, version: 1, sha256: a.registration_digest })) });
    const intake = await call('intake.put', { meta: meta('update'), intake_id: created.request.intake_id, base_version: 1, brief });
    const repo = new ProductSqliteRepository(f.host.revisions);
    const input = await repo.transaction((tx) => canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
    const script = await call('artifact.put', { meta: meta('script'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: input, content: { kind: 'script', paragraphs: [{ paragraph_id: 'p1', text: '本地诊断第一段。' }, { paragraph_id: 'p2', text: '本地诊断第二段。' }, { paragraph_id: 'p3', text: '可编辑概念说明。' }] }, input_refs: [] });
    const board = await call('artifact.put', { meta: meta('board'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: input, content: { kind: 'storyboard', fps: 30, shots: [{ shot_id: 's1', paragraph_id: 'p1', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第一段诊断字幕', concept_text: '独立可编辑文字' }, { shot_id: 's2', paragraph_id: 'p2', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第二段诊断字幕', concept_text: '' }, { shot_id: 's3', paragraph_id: 'p3', asset_id: null, duration_frames: 600, caption: '概念说明', concept_text: '原生可编辑概念' }] }, input_refs: [script.ref] });
    const style = await repo.transaction((tx) => { const row = tx.list('artifact_version', { project_id: f.projectId }).find((a) => a.kind === 'brief')!; return { id: row.artifact_id, version: row.version, sha256: row.content_digest }; });
    const content = await call('content.relay', { meta: meta('content'), project_id: f.projectId, intake_id: intake.intake_id, intake_version: intake.version, input_digest: input, request_id: 'diagnostic-content', choice: 'accept_content', source: 'driver_relay', source_message_ref: 'automated_diagnostic_not_human_approval' });
    const run = await call('workflow.run.prepare', { meta: meta('run'), project_id: f.projectId, intake_decision_id: content.decision_id, template_id: 'personal-short-film', template_version: 1, input_refs: [script.ref, board.ref], input_digest: input, style_ref: style, content_type: 'short_film' });
    const grant = await call('workflow.run.authorize', { meta: meta('authorize'), project_id: f.projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize' }, true);
    const command = { project_id: f.projectId, run_id: run.run_id, expected_plan_version: 1 as const, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id };
    await call('workflow.run.start', { ...command, meta: meta('start') });
    const execution = { run_id: run.run_id, plan_version: 1 as const, step_id: 'sample', attempt: 1, input_digest: input, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id };
    const prepared = await call('task.prepare', { meta: meta('assemble'), project_id: f.projectId, kind: 'assemble_draft', input_refs: [script.ref, board.ref], snapshot_id: f.commit.snapshot_id, base_revision: 1, source_digest: f.commit.source_digest, execution, render_spec: null });
    expect(await terminal(prepared)).toMatchObject({ state: 'succeeded' });
    let pkg: ReviewPackage | undefined;
    const previewEnd = Date.now() + 300_000;
    while (Date.now() < previewEnd) {
      const current = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
      const id = current.gates.find((g) => g.kind === 'sample')?.review_package_id;
      if (id) { pkg = await call('review.read', { project_id: f.projectId, run_id: run.run_id, package_id: id }); break; }
      await new Promise<void>((done) => { setTimeout(done, 50); });
    }
    expect(pkg?.parts).toHaveLength(5);
    const decision = await call('review.decide', { meta: meta('review'), project_id: f.projectId, run_id: run.run_id, package_id: pkg!.package_id, package_version: pkg!.version, plan_version: 1, input_digest: pkg!.input_digest, output_digest: pkg!.output_digest, quality_digest: pkg!.quality_digest, choice: 'accept_and_adopt', impact_id: pkg!.impact!.impact_id, plan_sha256: pkg!.impact!.plan_sha256 }, true);
    const applied = await call('change.apply', { meta: meta('adopt'), project_id: f.projectId, base_revision: 1, source_digest: f.commit.source_digest, impact_id: pkg!.impact!.impact_id, approval_id: decision.approval!.approval_id, execution });
    expect(applied.project_revision).toBe(2);
    await call('workflow.run.resume', { ...command, meta: meta('resume-render') });

    // The interrupted attempt of the delivery step: parked exactly as the lease reaper
    // parks it, with the identity of a real process that is still running.
    const settlement = new CreatedRenderSettlement(f.host.revisions);
    const rows = { within: <T>(work: () => T): T => work(), prepare: (sql: string) => db.prepare(sql) } as never;
    const now = new Date().toISOString();
    const jobId = 'job-interrupted-delivery';
    db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,cost_status,created_at,updated_at,terminal_reason)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(jobId, f.projectId, 'render', 'a'.repeat(64), 'running', LEASE.owner, Date.now() + 60_000, LEASE.attempt, 3, 'unknown', now, now, '');
    db.prepare(`INSERT INTO created_task_input(job_id,project_id,principal_id,run_id,plan_version,step_id,execution_attempt,request_digest,request_json,stage_token,accepted_json,job_kind,max_attempts,created_at)
      VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)`)
      .run(jobId, f.projectId, 'owner', run.run_id, STEP_ID, LEASE.attempt, 'b'.repeat(64), '{}', `token-${jobId}`, '{}', 'render', 3, now);
    // The durable attempt the reaper leaves behind: the step attempt is settled `failed`
    // by `reapExpired`, which is what makes the next attempt number consecutive.
    const after = executionProfile('personal-short-film').plan.stages.find((stage) => stage.id === STEP_ID)?.after ?? [];
    db.prepare(`INSERT INTO cp_a0_step_attempt(project_id,run_id,plan_version,step_id,attempt,run_scope_digest,grant_id,input_digest,dependencies_json,state,job_id,output_artifact_id,output_version,updated_at)
      VALUES(?,?,1,?,?,?,?,?,?,?,?,NULL,NULL,?)`)
      .run(f.projectId, run.run_id, STEP_ID, LEASE.attempt, run.scope_digest, grant.authorization_id, input, JSON.stringify([...after]), 'failed', jobId, now);
    child = helper();
    const observed = observeCacheProcessIdentity(child.pid ?? -1);
    helperStartTicks = observed.identity?.start_ticks ?? null;
    expect(observed.presence).toBe('known');
    settlement.recordIntent(rows, { job_id: jobId, lease: LEASE, host_generation: 1 });
    settlement.recordProcess(jobId, LEASE, 1, observed.identity!);
    db.prepare("UPDATE job SET state='attention',lease_owner=NULL,lease_expires_at=NULL,terminal_reason='RENDER_INTERRUPTED_RECONCILIATION_REQUIRED' WHERE job_id=?").run(jobId);
    expect(settlement.unsettledStep(f.projectId, run.run_id)).toBe(STEP_ID);

    const spec: RenderSpec = { engine_id: 'openfilm', engine_version: RENDER_PIN.upstream_sha, config_digest: '0'.repeat(64), width: 320, height: 180, fps_numerator: 30, fps_denominator: 1, container: 'mp4', video_codec: 'h264', audio_codec: 'aac' };
    spec.config_digest = computeRenderConfigDigest({ render_spec: spec, upstream_sha: RENDER_PIN.upstream_sha, worker_sha256: RENDER_PIN.worker_sha256 });
    const current = f.host.revisions.activeCommit(f.projectId)!;
    const request: TaskPrepare = { meta: meta('render'), project_id: f.projectId, kind: 'render_snapshot', input_refs: [], snapshot_id: current.snapshot_id, base_revision: current.revision, source_digest: current.source_digest, execution: { ...execution, step_id: STEP_ID, attempt: 2 }, render_spec: spec };

    // 1. The unsettled step creates nothing at all.
    const before = jobCount();
    let refused: string | undefined;
    try { await call('task.prepare', request); } catch (error) { refused = codeOf(error); }
    expect(refused).toBe('RUN_GATE_BLOCKED');
    expect(jobCount()).toBe(before);
    expect(db.prepare('SELECT count(*) AS n FROM created_task_input WHERE step_id=? AND run_id=?').get(STEP_ID, run.run_id)?.n).toBe(1);

    // 2. The proof of the managed end of that exact attempt lifts it.
    // The reconciliation terminates the very process this attempt was bound to, so that
    // process must still be the one that was recorded. If it is not, the fixture is at
    // fault and this says so, instead of a later object mismatch that says nothing.
    const alive = observeCacheProcessIdentity(child.pid ?? -1);
    expect(alive.presence).toBe('known');
    expect(alive.identity?.start_ticks).toBe(observed.identity!.start_ticks);
    const settled = await settlement.reconcile({ issued_generation: 2, terminate: true });
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ job_id: jobId, attempt: 1, settled: true, terminated: true });
    expect(settlement.unsettledStep(f.projectId, run.run_id)).toBeNull();

    // 3. Exactly one new job, and the replay of that same request is the same job.
    const receipt = await call('task.prepare', request);
    expect(jobCount()).toBe(before + 1);
    const replay = await call('task.prepare', request);
    expect(replay.job_id).toBe(receipt.job_id);
    expect(jobCount()).toBe(before + 1);
  } finally {
    // Only this test's own helper, and only while the kernel still reports the identity
    // that was recorded: a pid number alone is not an identity, and after the
    // reconciliation the number may already belong to somebody else.
    const pid = child?.pid;
    if (pid !== undefined && helperStartTicks !== null) {
      const still = observeCacheProcessIdentity(pid);
      if (still.presence === 'known' && still.identity?.start_ticks === helperStartTicks) {
        try { child!.kill('SIGKILL'); } catch { /* already gone */ }
      }
    }
    await f.close();
  }
}, 900_000);
