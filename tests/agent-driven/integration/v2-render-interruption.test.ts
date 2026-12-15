/** Opt-in isolated Linux Host test. Interrupt only the pinned delivery worker.
 * Replaying the original key and submitting a retry are distinct operations.
 * Cold readback verifies the recovered delivery, not another render. */
import { expect, it } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createdProjectFixture, vendorRoot } from './helpers/created-project-fixture.js';
import { NarralensHost } from '../../../src/host/server.js';
import { ProjectCatalog } from '../../../src/host/projects/project-catalog.js';
import { CreationApplication } from '../../../src/host/agent-driven/creation-application.js';
import { titleCandidateChoices, titleCandidatePrompt, TITLE_CANDIDATE_QUESTION_ID } from '../../../src/contracts/title-candidate-contract.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { validateAgentRouteInput, validateAgentRouteOutput } from '../../../src/contracts/agent-driven-validator.js';
import type { ApplicationPorts, JobReceipt, ReviewPackage, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

const readProc = (pid: number, name: string): string | null => {
  try { return readFileSync(`/proc/${pid}/${name}`, 'utf8'); } catch { return null; }
};

/** The fields of /proc/<pid>/stat that identify a process, in the kernel's order. */
const statFields = (pid: number): { ppid: number; pgid: number; sid: number; start_ticks: number; state: string } | null => {
  const raw = readProc(pid, 'stat');
  if (raw === null) return null;
  const tail = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
  return { state: tail[0]!, ppid: Number(tail[1]), pgid: Number(tail[2]), sid: Number(tail[3]), start_ticks: Number(tail[19]) };
};

const cmdlineOf = (pid: number): string => (readProc(pid, 'cmdline') ?? '').split('\0').join(' ');

const pidsOf = (): number[] => readdirSync('/proc').map((name) => Number(name)).filter((pid) => Number.isInteger(pid) && pid > 1);

it.runIf(process.env.NARRALENS_ISOLATED_INTERRUPT === '1')('interrupts one real render worker once and reads the product\'s own recovery back', async () => {
  // NL-009 LIVE_PROOF_CHECKLIST §4: the workbench itself has to show the waiting
  // state, the failure, the retry and the recovery. The sampling is an explicit
  // opt-in, it is read-only, and it never touches the fault identity, the injection
  // count, the signal or the permission boundary.
  //
  // The workbench entry secret lives in this process's memory only. It is never
  // written to disk, never put on a command line and never logged: the browser
  // receives a single-use ticket through the URL fragment, and that URL is handed to
  // the observer through the environment, never through argv.
  const observe = process.env.NARRALENS_ISOLATED_WORKBENCH_OBSERVE === '1';
  const operatorSecret = randomBytes(32).toString('base64url');
  const observer = resolve('tests/agent-driven/integration/helpers/workbench-panel-observation.py');
  const f = await createdProjectFixture({
    localInputs: true, nativeStage: { width: 320, height: 180 }, title: 'choice',
    ...(observe ? { observedHealth: true, workbench: { principalId: 'owner', operatorSecret } } : {}),
  });
  // The fixture's own credentials live five minutes. This run reads four workbench
  // rounds and renders more than once, so the isolated run issues its own long-lived
  // pair — in memory, on the same principal and the same two channels.
  const driverCredential = f.app.auth.issue({ principal_id: 'owner', channel: 'authenticated', expires_at: Date.now() + 6 * 60 * 60 * 1000 });
  const uiCredential = f.app.auth.issue({ principal_id: 'owner', channel: 'trusted_ui', expires_at: Date.now() + 6 * 60 * 60 * 1000 });
  let reopened: NarralensHost | undefined;
  let closed = false;
  const facts: Record<string, unknown> = {};
  try {
    // ── the read-only workbench sampling ────────────────────────────────────────────
    // One browser and one page at a time, and every round is AWAITED before the test
    // moves on: a sample taken later would show the next state, not this one. Nothing
    // is sampled between the identity verification and the signal.
    type PanelSample = {
      point: string;
      host_run_state: string;
      host_job_state: string;
      exit_code: number | null;
      current_sample: string;
      sample_ready: boolean;
      observed_facts: Record<string, string | null>;
      assertions: Record<string, { expected: string; observed: string | null; matched: boolean; reason: string }>;
      all_expectations_matched: boolean;
      panel_matches_host: boolean;
      clicks: string[];
      authorization_clicked: boolean;
      generation_clicked: boolean;
      error: string | null;
    };
    const panelSamples: PanelSample[] = [];
    // A fresh single-use ticket for every browser: the observer starts a new browser
    // each time, and a ticket is spent by the first one that opens it.
    const mintEntryUrl = async (): Promise<string> => {
      const opened = await fetch(f.host.origin + '/api/workbench/session/open', {
        method: 'POST',
        headers: { Origin: f.host.origin, Authorization: 'Bearer ' + operatorSecret, 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(opened.status, 'the workbench entry could not be opened').toBe(200);
      // The ticket inside this URL never reaches disk, a command line or a log.
      return (await opened.json() as { url: string }).url;
    };
    const samplePanel = async (point: string, hostRunState: string, hostJobState: string): Promise<void> => {
      if (!observe) return;
      facts['workbench_samples'] = panelSamples;
      const url = await mintEntryUrl();
      const expected = point === 'waiting' ? [] : ['--expected-attempt', point === 'failure' ? '1' : '2',
        '--expected-recovery', point === 'failure' ? '首次尝试失败，待处理' : point === 'retry_running' ? '重试进行中：第 2 次尝试，尚无结果' : '恢复完成：第 2 次尝试已成功'];
      if (point === 'failure') expected.push('--expected-step-reason', 'RENDER_EXIT_FAILED');
      const output = join(f.root, 'workbench-observations', point + '.json');
      const outcome = await new Promise<{ code: number | null; stderr: string }>(done => {
        execFile(
          'python3',
          [observer, '--project-id', f.projectId, '--output', output, '--timeout-ms', '45000', '--expected-state', hostRunState, ...expected],
          // The ticket travels in the environment of this one process and nowhere else.
          { env: { ...process.env, NARRALENS_WORKBENCH_OBSERVE_URL: url }, timeout: 300000 },
          (error, _stdout, stderr) => {
            const code = error === null
              ? 0
              : typeof (error as { code?: unknown }).code === 'number'
                ? (error as { code: number }).code
                : 1;
            // A message that could carry a URL is redacted before it is kept.
            done({ code, stderr: String(stderr).slice(0, 2000).replace(/https?:\/\/\S+/g, '<url>') });
          },
        );
      });
      let receipt: Record<string, unknown> | null = null;
      try { receipt = JSON.parse(await readFile(output, 'utf8')) as Record<string, unknown>; } catch { receipt = null; }
      const assertions = (receipt?.assertions ?? {}) as PanelSample['assertions'];
      panelSamples.push({
        point,
        host_run_state: hostRunState,
        host_job_state: hostJobState,
        exit_code: outcome.code,
        current_sample: String(receipt?.current_sample ?? 'UNKNOWN'),
        sample_ready: receipt?.sample_ready === true,
        observed_facts: (receipt?.observed_facts ?? {}) as Record<string, string | null>,
        assertions,
        all_expectations_matched: receipt?.all_expectations_matched === true,
        panel_matches_host: assertions['state']?.matched === true,
        clicks: (receipt?.clicks ?? []) as string[],
        authorization_clicked: receipt?.authorization_clicked === true,
        generation_clicked: receipt?.generation_clicked === true,
        error: outcome.stderr.trim() === '' ? null : outcome.stderr,
      });
      // An observation that could not be made stops this round: the fault is not
      // injected while the operator's own view cannot be read at all.
      if (outcome.code !== 0 || receipt?.current_sample !== 'CURRENT' || !assertions['state']?.matched) {
        throw new Error(`the workbench observation at ${point} could not be made: ${outcome.stderr ?? 'no receipt'}`);
      }
    };

    const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });
    async function call<K extends keyof ApplicationPorts>(id: K, input: Parameters<ApplicationPorts[K]>[0], ui = false): Promise<Awaited<ReturnType<ApplicationPorts[K]>>> {
      return validateAgentRouteOutput(id, await f.app.dispatcher.invoke(id, validateAgentRouteInput(id, input), ui ? uiCredential.principal : driverCredential.principal)) as never;
    }
    async function job(jobId: string, timeout = 300000): Promise<JobReceipt> {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        const response = await fetch(f.host.origin + `/api/agent/v1/projects/${f.projectId}/jobs/${jobId}`, { headers: { Origin: f.host.origin, Authorization: 'Bearer ' + driverCredential.token } });
        expect(response.status).toBe(200);
        const current = await response.json() as JobReceipt;
        if (['succeeded', 'failed', 'cancelled', 'attention'].includes(current.state)) return current;
        await new Promise<void>((done) => setTimeout(done, 50));
      }
      throw new Error('the Job did not converge');
    }

    // ── the same isolated project and the same pipeline the delivery handoff uses ──────
    const ff = (args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { timeout: 60000, windowsHide: true });
    ff(['-f', 'lavfi', '-i', 'color=c=0x185a88:s=320x180:r=30:d=60', '-threads', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(f.root, 'inputs', 'video.mp4')]);
    ff(['-f', 'lavfi', '-i', 'sine=frequency=430:sample_rate=48000:duration=60', '-threads', '1', '-c:a', 'pcm_s16le', join(f.root, 'inputs', 'voice.wav')]);
    // The local asset import needs the trusted caller context, the way the delivery
    // handoff test hands it over.
    const uiCaller = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: uiCredential.principal.session_ref });
    const assets = [];
    for (const [file, kind] of [['video.mp4', 'video'], ['voice.wav', 'audio']] as const) {
      const bytes = readFileSync(join(f.root, 'inputs', file));
      assets.push(await f.app.localAssets!.import({ project_id: f.projectId, idempotency_key: 'import-' + kind, relative_path: file,
        expected_sha256: createHash('sha256').update(bytes).digest('hex'), kind, source: { kind: 'generated', label: 'Locally generated diagnostic, no creator video claim' },
        license: { status: 'cleared', label: 'Self-generated local noncommercial test signal only', commercial_use: false }, recording_origin: kind === 'audio' ? 'synthetic' : null, attestation_ref: 'diagnostic-' + kind }, uiCaller));
    }
    const created = f.app.creation.forProject(f.projectId)!, brief = structuredClone(created.brief);
    brief.duration_seconds = 60; brief.local_asset_ids = assets.map((a) => a.asset_id); brief.narration_asset_id = assets[1]!.asset_id;
    Object.assign(brief.content_brief.material_strategy, { asset_ids: brief.local_asset_ids, narration_asset_id: brief.narration_asset_id,
      rights_refs: assets.map((a) => ({ id: a.rights_ref, version: 1, sha256: a.registration_digest })) });
    const intake = await call('intake.put', { meta: meta('update'), intake_id: created.request.intake_id, base_version: 1, brief });
    const titleQuestion = await call('question.put', { meta: meta('title-question'), intake_id: intake.intake_id,
      expected_intake_version: intake.version, question_id: TITLE_CANDIDATE_QUESTION_ID, expected_question_version: 0,
      input_digest: intake.brief_sha256, prompt: titleCandidatePrompt(intake.brief), kind: 'choice',
      choices: titleCandidateChoices(intake.brief), skip_allowed: true }, true);
    await call('question.answer.ui', { meta: meta('title-answer'), intake_id: intake.intake_id, expected_intake_version: intake.version,
      question_id: titleQuestion.question_id, question_version: titleQuestion.version, input_digest: titleQuestion.input_digest,
      expected_answer_version: 0, action: 'answer_choice', text: null, choice_id: titleQuestion.choices[0]!.choice_id, source_message_ref: null }, true);
    const repo = new ProductSqliteRepository(f.host.revisions), input = await repo.transaction((tx) => canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
    const script = await call('artifact.put', { meta: meta('script'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: input,
      content: { kind: 'script', paragraphs: [{ paragraph_id: 'p1', text: '本地诊断第一段。' }, { paragraph_id: 'p2', text: '本地诊断第二段。' }, { paragraph_id: 'p3', text: '可编辑概念说明。' }] }, input_refs: [] });
    const board = await call('artifact.put', { meta: meta('board'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: input,
      content: { kind: 'storyboard', fps: 30, shots: [{ shot_id: 's1', paragraph_id: 'p1', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第一段诊断字幕', concept_text: '独立可编辑文字' },
        { shot_id: 's2', paragraph_id: 'p2', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第二段诊断字幕', concept_text: '' },
        { shot_id: 's3', paragraph_id: 'p3', asset_id: null, duration_frames: 600, caption: '概念说明', concept_text: '原生可编辑概念' }] }, input_refs: [script.ref] });
    const style = await repo.transaction((tx) => { const row = tx.list('artifact_version', { project_id: f.projectId }).find((a) => a.kind === 'brief')!; return { id: row.artifact_id, version: row.version, sha256: row.content_digest }; });
    const content = await call('content.relay', { meta: meta('content'), project_id: f.projectId, intake_id: intake.intake_id, intake_version: intake.version, input_digest: input,
      request_id: 'diagnostic-content', choice: 'accept_content', source: 'driver_relay', source_message_ref: 'automated_diagnostic_not_human_approval' });
    const run = await call('workflow.run.prepare', { meta: meta('run'), project_id: f.projectId, intake_decision_id: content.decision_id, template_id: 'personal-short-film', template_version: 1,
      input_refs: [script.ref, board.ref], input_digest: input, style_ref: style, content_type: 'short_film' });
    const grant = await call('workflow.run.authorize', { meta: meta('authorize'), project_id: f.projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize' }, true);
    const command = { project_id: f.projectId, run_id: run.run_id, expected_plan_version: 1 as const, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id };
    await call('workflow.run.start', { ...command, meta: meta('start') });
    const execution = { run_id: run.run_id, plan_version: 1 as const, step_id: 'sample', attempt: 1, input_digest: input, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id };
    const prepared = await call('task.prepare', { meta: meta('assemble'), project_id: f.projectId, kind: 'assemble_draft', input_refs: [script.ref, board.ref],
      snapshot_id: f.commit.snapshot_id, base_revision: 1, source_digest: f.commit.source_digest, execution, render_spec: null });
    expect(await job(prepared.job_id)).toMatchObject({ state: 'succeeded' });
    let pkg: ReviewPackage | undefined; const previewEnd = Date.now() + 240000;
    while (Date.now() < previewEnd) {
      const current = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
      const id = current.gates.find((g) => g.kind === 'sample')?.review_package_id;
      if (id) { pkg = await call('review.read', { project_id: f.projectId, run_id: run.run_id, package_id: id }); break; }
      await new Promise<void>((done) => setTimeout(done, 50));
    }
    // The workbench is asked what it really shows while the run waits for a decision.
    const waitingRun = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
    await samplePanel('waiting', waitingRun.state, f.host.revisions.readJob(prepared.job_id)?.state ?? 'unknown');
    const decision = await call('review.decide', { meta: meta('review'), project_id: f.projectId, run_id: run.run_id, package_id: pkg!.package_id, package_version: pkg!.version,
      plan_version: 1, input_digest: pkg!.input_digest, output_digest: pkg!.output_digest, quality_digest: pkg!.quality_digest, choice: 'accept_and_adopt',
      impact_id: pkg!.impact!.impact_id, plan_sha256: pkg!.impact!.plan_sha256 }, true);
    // Native navigation can refresh the reviewed plan's selection binding.
    facts['review_impact_refreshed'] = decision.approval!.impact_id !== pkg!.impact!.impact_id;
    const applied = await call('change.apply', { meta: meta('adopt'), project_id: f.projectId, base_revision: 1, source_digest: f.commit.source_digest,
      impact_id: decision.approval!.impact_id, approval_id: decision.approval!.approval_id, execution });
    await call('workflow.run.resume', { ...command, meta: meta('resume-render') });
    const current = f.host.revisions.activeCommit(f.projectId)!;
    const renderRequest: TaskPrepare = { meta: meta('render'), project_id: f.projectId, kind: 'render_snapshot', input_refs: [], snapshot_id: current.snapshot_id,
      base_revision: current.revision, source_digest: current.source_digest, execution: { ...execution, step_id: 'delivery' }, render_spec: null, use_host_render_defaults: true };
    const render = await call('task.prepare', renderRequest);
    facts['render_job_id'] = render.job_id;
    facts['render_snapshot_id'] = current.snapshot_id;
    facts['render_project_id'] = f.projectId;
    facts['render_attempt'] = 1;

    // ── 1. the dedicated worker, identified by the product's binding AND by its staging ──

    const bindingOf = (): { job_id: string; lease_attempt: number; pid: number; lease_owner: string; pgid: number; sid: number; start_ticks: number } | undefined =>
      f.host.revisions.compose((handle) => handle.prepare('SELECT job_id,lease_attempt,pid,lease_owner,pgid,sid,start_ticks FROM created_render_settlement_process WHERE job_id=?').get(render.job_id) as never);
    let binding: ReturnType<typeof bindingOf> = undefined;
    const bindingDeadline = Date.now() + 120000;
    while (Date.now() < bindingDeadline && binding === undefined) {
      binding = bindingOf();
      if (binding === undefined) await new Promise<void>((done) => setTimeout(done, 25));
    }
    expect(binding, 'the Host did not bind a render process for this Job').toBeDefined();
    const stat = statFields(binding!.pid);
    expect(stat, 'the bound worker is not observable in /proc').not.toBeNull();
    const cmdline = cmdlineOf(binding!.pid);
    facts['worker'] = { pid: binding!.pid, pgid: binding!.pgid, sid: binding!.sid, start_ticks: binding!.start_ticks, lease_owner: binding!.lease_owner, cmdline };
    expect(cmdline, 'the bound worker is not the pinned renderer').toContain('openfilm-render-worker.mjs');
    expect(cmdline, 'the bound worker does not carry this attempt\'s render request').toContain('render-request.json');
    expect(cmdline, 'the bound worker is not inside this fixture\'s own tree').toContain(f.root);
    // The identity the product pinned must be the identity the kernel reports.
    expect(stat!.pgid).toBe(binding!.pgid);
    expect(stat!.sid).toBe(binding!.sid);
    expect(stat!.start_ticks).toBe(binding!.start_ticks);
    // The group holds this renderer's tree and nothing else.
    const members = pidsOf().filter((pid) => statFields(pid)?.pgid === binding!.pgid);
    const foreign = members.filter((pid) => pid !== binding!.pid && !cmdlineOf(pid).includes(f.root));
    expect(foreign, 'the worker group holds a process of another tree').toEqual([]);
    facts['worker_group_members'] = members.length;
    // The parent chain: the worker was started by THIS process (the Host runs in it).
    let ancestor = stat!.ppid; const chain: number[] = [binding!.pid];
    for (let depth = 0; depth < 8 && ancestor > 1; depth += 1) {
      chain.push(ancestor);
      const up = statFields(ancestor);
      if (up === null) break;
      if (ancestor === process.pid) { chain.push(process.pid); break; }
      ancestor = up.ppid;
    }
    facts['worker_parent_chain'] = chain;
    expect(chain, 'the worker was not started by this Host process').toContain(process.pid);
    // The request this worker carries belongs to THIS attempt: it is inside this
    // fixture's own tree, and the file itself names this project's root.
    const requestPath = cmdline.split(' ').find((token) => token.endsWith('render-request.json'))!;
    facts['render_request_path'] = requestPath;
    expect(requestPath, 'the worker does not carry a render request').toBeTruthy();
    expect(requestPath.startsWith(f.root), 'the render request is not inside this fixture').toBe(true);
    const request = JSON.parse(readFileSync(requestPath, 'utf8')) as { kind: string; staging_root: string; project_root: string };
    facts['render_request'] = { kind: request.kind, staging_root: request.staging_root, project_root: request.project_root };
    expect(request.kind).toBe('narralens.native_render_request@1.0');
    expect(request.staging_root.startsWith(f.root), 'the staging root is not this fixture\'s').toBe(true);
    expect(request.project_root.startsWith(f.root), 'the rendered project root is not this fixture\'s').toBe(true);
    // The job and the snapshot this worker belongs to are this project's.
    const jobRow = f.host.revisions.readJob(render.job_id);
    expect(jobRow?.project_id).toBe(f.projectId);
    facts['worker_job_project_id'] = jobRow?.project_id;

    // ── 2. the interruption: once, to this worker only ──────────────────────────────────
    // Re-lock everything immediately before the signal: the identity the product
    // pinned, the job, and the snapshot this attempt belongs to.
    const relock = bindingOf();
    expect(relock, 'the worker binding disappeared before the signal').toBeDefined();
    expect(relock!.pid, 'the bound pid moved before the signal').toBe(binding!.pid);
    expect(relock!.start_ticks, 'the bound start ticks moved before the signal').toBe(binding!.start_ticks);
    expect(relock!.pgid, 'the bound group moved before the signal').toBe(binding!.pgid);
    expect(relock!.sid, 'the bound session moved before the signal').toBe(binding!.sid);
    const jobBefore = f.host.revisions.readJob(render.job_id);
    expect(jobBefore?.project_id, 'the job moved to another project').toBe(f.projectId);
    expect(jobBefore?.state).toBe('running');
    const submitted = f.host.revisions.compose(db => db.prepare(
      'SELECT request_json FROM created_task_input WHERE job_id=? AND execution_attempt=1'
    ).get(render.job_id) as {request_json:string});
    expect(JSON.parse(submitted.request_json)).toMatchObject({
      project_id:f.projectId, snapshot_id:current.snapshot_id, source_digest:current.source_digest,
      execution:renderRequest.execution, kind:'render_snapshot'
    });
    expect(requestPath).toBe(join(request.staging_root,'render-request.json'));
    expect(request.project_root).toBe(join(request.staging_root,'project'));
    expect(request.staging_root.startsWith(f.root+'/')).toBe(true);
    expect(stat!.ppid).toBe(process.pid);
    expect(binding!.lease_attempt).toBe(1);
    expect(members).toContain(binding!.pid);
    facts['before_the_signal'] = { pid: relock!.pid, pgid: relock!.pgid, sid: relock!.sid, start_ticks: relock!.start_ticks, job_state: jobBefore?.state, snapshot_id: current.snapshot_id };
    const killedAt = new Date().toISOString();
    // ONE process, this worker only. The group is observed, never signalled.
    // Hold a pidfd while rechecking kernel identity so PID reuse cannot redirect the signal.
    execFileSync('python3', ['-c', `
import os,signal,sys
pid,group,sid,start=map(int,sys.argv[1:5])
fd=os.pidfd_open(pid)
fields=open(f'/proc/{pid}/stat').read().rsplit(')',1)[1].split()
if [int(fields[i]) for i in (1,2,3,19)] != [os.getppid(),group,sid,start]:
    raise RuntimeError('worker identity changed')
if os.fsencode(sys.argv[5]) not in open(f'/proc/{pid}/cmdline','rb').read().split(bytes(1)):
    raise RuntimeError('worker request changed')
signal.pidfd_send_signal(fd, signal.SIGKILL)
`, String(binding!.pid),String(binding!.pgid),String(binding!.sid),String(binding!.start_ticks),requestPath]);
    const exitDeadline = Date.now() + 30000;
    let gone = false;
    while (Date.now() < exitDeadline) {
      const now = statFields(binding!.pid);
      gone = now === null || now.state === 'Z';
      if (gone) break;
      await new Promise<void>((done) => setTimeout(done, 50));
    }
    facts['interruption'] = { at: killedAt, target_pid: binding!.pid, observed_pgid: binding!.pgid, observed_group_members: members.length, signal: 'SIGKILL', scope: 'the single dedicated worker pid', process_gone: gone };
    expect(gone, 'the interrupted worker is still running').toBe(true);

    // ── 3. the failure read back through the product's own read path ──────────────────
    const failed = await job(render.job_id, 120000);
    facts['failure_read_back'] = { state: failed.state, terminal_reason: (failed as unknown as { terminal_reason?: string }).terminal_reason ?? null };
    // The failure the operator has to be able to see for themselves.
    const failedRun = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
    await samplePanel('failure', failedRun.state, failed.state);
    expect(['failed', 'attention', 'cancelled']).toContain(failed.state);
    // A settlement proof exists only on the ATTENTION path: the reconciler writes it.
    // On the direct FAILED path there is no proof to wait for, and the exit has to be
    // checked against the kernel: the pid AND every member of its group.
    let proof: Record<string, unknown> | undefined;
    if (failed.state === 'attention') {
      const proofDeadline = Date.now() + 180000;
      while (Date.now() < proofDeadline && proof === undefined) {
        proof = f.host.revisions.compose((handle) => handle.prepare('SELECT job_id,lease_attempt,pid,pgid,sid,start_ticks,settled_at,proof_digest FROM created_render_settlement_proof WHERE job_id=?').get(render.job_id) as never);
        if (proof === undefined) await new Promise<void>((done) => setTimeout(done, 250));
      }
      expect(proof, 'the Host did not prove the settlement of the interrupted attempt').toBeDefined();
      expect(proof!.pid).toBe(binding!.pid);
    }
    const remaining = () => pidsOf().filter(pid => statFields(pid)?.pgid === binding!.pgid);
    const deadline = Date.now()+30000;
    while(remaining().length && Date.now()<deadline) await new Promise(done=>setTimeout(done,100));
    const groupLeft = remaining();
    facts['settlement_proof'] = proof ?? null;
    facts['group_after_the_interruption'] = { members_left: groupLeft.length, members: groupLeft };
    // The exit is proven against the kernel, not against an assumption.
    expect(statFields(binding!.pid) === null || statFields(binding!.pid)!.state === 'Z', 'the interrupted worker is still running').toBe(true);
    expect(groupLeft, 'the interrupted worker group still holds a process').toEqual([]);

    // ── 4. the ORIGINAL key with the SAME arguments replays the same Job ───────────────
    const replay = await call('task.prepare', renderRequest);
    expect(replay.job_id, 'the original key did not replay the same Job').toBe(render.job_id);
    facts['replay'] = { job_id: replay.job_id, same_job: replay.job_id === render.job_id };

    // ── 5. a trusted new attempt recovers ─────────────────────────────────────────────
    // The trusted retry is the product's own path: the projection may only offer
    // `retry_failed_step` once the settlement is proven, and the retry runs under a
    // fresh authorization from the workbench.
    const projection = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
    facts['run_actions_after_the_failure'] = projection.next_actions;
    const mayRetry = projection.next_actions.includes('retry_failed_step');
    facts['run_state_after_the_failure'] = projection.state;
    expect(mayRetry).toBe(true);
    const settled = await job(render.job_id);
    expect(settled).toMatchObject({state:'failed',execution:{attempt:1}});
    facts['failure_reason']=f.host.revisions.readJob(render.job_id)?.terminal_reason;
      // A fresh trusted-UI grant for THIS run, and the run must be running under it.
      const retryGrant = await call('workflow.run.authorize', { meta: meta('authorize-retry'), project_id: f.projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize' }, true);
      facts['retry_grant'] = { authorization_id: retryGrant.authorization_id, channel: 'trusted_ui' };
      const retryCommand = { project_id: f.projectId, run_id: run.run_id, expected_plan_version: 1 as const, run_scope_digest: run.scope_digest, authorization_id: retryGrant.authorization_id };
      const running = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
      if (running.state !== 'running') {
        const resumed = await call('workflow.run.resume', { ...retryCommand, meta: meta('resume-retry') });
        expect(resumed.state, 'the run did not resume under the re-authorized grant').toBe('running');
      }
      // The next attempt is submitted ONCE, with a NEW key and the next attempt number.
      // The resume does not create the Job; this does.
    const retryJob = await call('task.prepare', { ...renderRequest, meta: meta('render-retry'), execution: { ...renderRequest.execution, attempt: 2, authorization_id: retryGrant.authorization_id } });
    expect(retryJob.execution).toEqual({...renderRequest.execution,attempt:2,authorization_id:retryGrant.authorization_id});
      facts['retry'] = { job_id: retryJob.job_id, new_job: retryJob.job_id !== render.job_id, attempt: (retryJob as unknown as { execution?: { attempt?: number } }).execution?.attempt, idempotency_key: 'render-retry' };
      // The retry the operator has to be able to see running.
      const retryRun = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
      await samplePanel('retry_running', retryRun.state, f.host.revisions.readJob(retryJob.job_id)?.state ?? 'unknown');
      expect(retryJob.job_id, 'the retry reused the failed Job').not.toBe(render.job_id);
      const retryState = await job(retryJob.job_id, 600000);
      facts['retry_state'] = retryState.state;
      // The recovery the operator has to be able to see.
      const recoveredRun = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
      await samplePanel('recovery', recoveredRun.state, retryState.state);
    expect(retryState.state).toBe('succeeded');
    async function verify(host:NarralensHost, application:CreationApplication) {
      const driver=application.auth.issue({principal_id:'owner',channel:'authenticated',expires_at:Date.now()+300000});
      const headers={Authorization:'Bearer '+driver.token,Origin:host.origin};
      const get=async(path:string)=>{
        const res=await fetch(host.origin+'/api/'+path,{headers});
        expect(res.status,path).toBe(200);
        return res;
      };
      const root='v1/projects/'+f.projectId;
      for(const [id,state] of [[render.job_id,'failed'],[retryJob.job_id,'succeeded']] as const){
        const receipt=await (await get('agent/'+root+'/jobs/'+id)).json();
        expect(receipt).toMatchObject({job_id:id,state});
      }
      const path=root+'/delivery/'+retryJob.job_id;
      const delivery=validateAgentRouteOutput('delivery.read',await (await get('agent/'+path)).json());
      expect(delivery).toMatchObject({state:'ready',qc:'passed',snapshot_id:applied.snapshot_id,job_id:retryJob.job_id});
      expect(delivery.download_ref).toBeTruthy();
      const media=await get('ui/'+path+'/'+delivery.download_ref);
      const bytes=Buffer.from(await media.arrayBuffer());
      const sha=createHash('sha256').update(bytes).digest('hex');
      expect(sha).toBe(delivery.manifest!.media_ref.sha256);
      expect(delivery.manifest!.source_digest).toBe(current.source_digest);
      expect(host.revisions.activeCommit(f.projectId)).toEqual(current);
      return {sha256:sha,bytes:bytes.length,snapshot:delivery.snapshot_id,job:delivery.job_id,qc:delivery.qc};
    }
    const before=await verify(f.host,f.app);
    facts['delivery']=before;
    const root=f.root;
    await f.host.close();
    closed=true;
    let app!: CreationApplication;
    reopened = new NarralensHost({ catalog: new ProjectCatalog(new Map()), dbPath: join(root, 'host.sqlite'), snapshotsRoot: join(root, 'snapshots'),
      adoptionStagingRoot: join(root, 'stage'), migrationsRoot: join(root, 'migrations'), derivedRoot: join(root, 'derived'),
      openFilmVendorRoot: vendorRoot, isolatedStudioRuntimeRoot: join(root, 'studio-runtime'),
      agentApplication: (instance) => app = new CreationApplication(instance, { createdRoot: join(root, 'projects'), vendorRoot, nativeStage: { width: 320, height: 180 }, localAssets: { sourceRoot: join(root, 'inputs'), storageRoot: join(root, 'local-assets') }, worker: { pollMs: 10 } }) });
    await reopened.listen(0);
    const after=await verify(reopened,app);
    expect(after).toEqual(before);
    facts['cold_readback']=after;
    facts['new_render_after_reopen']=false;
    // ── the workbench sampling, collected and checked ─────────────────────────────────
    // The queue is bounded: a browser that cannot be driven must not hold the test
    // open forever, and the receipts it produced are the evidence either way.
    facts['workbench_samples'] = panelSamples;
    if (observe) {
      expect(panelSamples.length, 'the workbench sampling produced fewer than the four rounds').toBe(4);
      for (const sample of panelSamples) {
        expect(sample.exit_code, `the workbench observation at ${sample.point} could not be made: ${sample.error ?? ''}`).not.toBeNull();
        expect(sample.exit_code, `the workbench observation at ${sample.point} could not be made: ${sample.error ?? ''}`).toBe(0);
        // The observer is an observer: it never authorizes, never generates, never
        // retries and never writes to the project.
        expect(sample.authorization_clicked).toBe(false);
        expect(sample.generation_clicked).toBe(false);
        expect(sample.clicks.every(label => label.includes('进入原生剪辑') || label.includes('打开系统面板'))).toBe(true);
        // The cross-check: the panel's own facts against the Host's own state. A panel
        // that was not current when it was read stays unknown; it is never turned into
        // an expected state.
        expect(Object.keys(sample.observed_facts).sort()).toEqual(['attempt', 'recovery', 'state', 'step-reason']);
      }
    }
  } finally {
    console.log('RENDER_INTERRUPTION_FACTS '+JSON.stringify(facts));
    await reopened?.close();
    if(!closed) await f.host.close();
    rmSync(f.root,{recursive:true,force:true});
  }
},1800000);
