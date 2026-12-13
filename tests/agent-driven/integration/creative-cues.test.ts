import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createdProjectFixture, vendorRoot } from './helpers/created-project-fixture.js';
import { completedSource, readBinding, registryFacts } from './helpers/created-draft-fixture.js';
import { LocalAssetRegistry, type LocalAsset } from '../../../src/host/agent-driven/local-asset-registry.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { CreatedTaskStore, type CreatedTaskPorts, type TaskReservation } from '../../../src/host/agent-driven/created-task-store.js';
import { CreatedTaskGate } from '../../../src/host/agent-driven/created-task-gate.js';
import { PersistentJobStore } from '../../../src/host/persistent-job-store.js';
import { CreatedTaskWorker } from '../../../src/host/agent-driven/created-task-worker.js';
import { CreatedDraftTaskProcessor } from '../../../src/host/agent-driven/created-draft-processor.js';
import { PreparedDraftVerifier } from '../../../src/host/agent-driven/prepared-draft-verifier.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { TestAdoptionAuthority } from '../product/support/fixtures.js';
import { verifyRenderPin } from '../../../src/host/render/upstream-pin.js';
import { computeSourceDigest } from '../../../src/host/engine/source-digest-v1.js';
import { OPENFILM_UPSTREAM_SHA } from '../../../src/host/engine/engine-binding-store.js';
import { PreparedPreviewService, PreparedReviewMediaReaderImpl } from '../../../src/host/render/preview-prepared-source.js';
import { NativeRenderer } from '../../../src/host/render/native-renderer.js';
import type { ProductCollection, ProductRecordKeys, ProductRecords, ProductTransaction } from '../../../src/host/creative/product-repository.js';
import type { TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

/**
 * CREATIVE-CUES-01: the independent cues on the real production path.
 *
 * A real artifact (an immutable Script and Storyboard with subtitle_cues) goes
 * through the real Coordinator, Run authorization, task reservation, the real
 * draft processor, the pinned assembler and the real prepared-source verifier.
 * The cues are then read back by the FIXED UPSTREAM itself, not by our own code.
 *
 * The media are local diagnostic bytes generated for this test: a synthetic
 * picture and a synthetic tone. They are an engineering regression of the
 * wiring. They are not a user film, not a human voice and not a new content or
 * voice acceptance.
 */
const SCRIPT_TEXT = '先看整体。再看细节。';
const SHOT_FRAMES = [300, 600, 900];
const CUES = [
  { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体。' },
  { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
];
const sha = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');
const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });

async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 60000;
  while (!check() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20));
  expect(check()).toBe(true);
}

/** The real fixture, with a cue bearing storyboard as the artifact under test. */
async function cueDraftFixture(shortPreview = false) {
  const f = await createdProjectFixture();
  let registry: LocalAssetRegistry | undefined, worker: CreatedTaskWorker | undefined, processor: CreatedDraftTaskProcessor | undefined;
  try {
    const inputRoot = join(f.root, 'inputs'), blobRoot = join(f.root, 'local-assets'), taskRoot = join(f.root, 'tasks');
    await mkdir(inputRoot, { mode: 0o700 });
    const ff = (args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { windowsHide: true, timeout: 120000 });
    // Sixty seconds of diagnostic picture and tone: 1800 frames at 30fps, the
    // length of the ADR acceptance shape.
    const seconds = shortPreview ? 3 : 60;
    const shotFrames = shortPreview ? [15, 30, 45] : SHOT_FRAMES;
    const cues = shortPreview ? [{ ...CUES[0]!, end_frame: 60 }, { ...CUES[1]!, start_frame: 60, end_frame: 90 }] : CUES;
    ff(['-f', 'lavfi', '-i', 'color=c=0x185a88:s=320x180:r=30:d=' + seconds, '-threads', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(inputRoot, 'video.mp4')]);
    ff(['-f', 'lavfi', '-i', 'sine=frequency=430:sample_rate=48000:duration=' + seconds, '-threads', '1', '-c:a', 'pcm_s16le', join(inputRoot, 'voice.wav')]);
    registry = new LocalAssetRegistry(f.host.revisions, f.app.creation, { sourceRoot: inputRoot, storageRoot: blobRoot, projectsRoot: join(f.root, 'projects'), snapshotsRoot: join(f.root, 'snapshots') });
    const ui = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: f.ui.principal.session_ref });
    const registered: LocalAsset[] = [];
    for (const [file, kind] of [['video.mp4', 'video'], ['voice.wav', 'audio']] as const) {
      const bytes = await readFile(join(inputRoot, file));
      registered.push(await registry.import({ project_id: f.projectId, idempotency_key: 'import-' + kind, relative_path: file, expected_sha256: sha(bytes), kind, source: { kind: 'generated', label: 'Test-created local diagnostic media' }, license: { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true }, recording_origin: kind === 'audio' ? 'synthetic' : null, attestation_ref: 'test-' + kind }, ui));
    }
    const repo = new ProductSqliteRepository(f.host.revisions), authority = new CreativeProjectAuthority(f.app.creation);
    const creative = new CreativeService({ repository: repo, artifactAuthority: authority.assertArtifact, contentAuthority: authority.assertContent });
    const created = f.app.creation.forProject(f.projectId)!;
    const brief = structuredClone(created.brief);
    brief.local_asset_ids = registered.map(a => a.asset_id); brief.narration_asset_id = registered[1]!.asset_id;
    Object.assign(brief.content_brief.material_strategy, { asset_ids: brief.local_asset_ids, narration_asset_id: brief.narration_asset_id, rights_refs: registered.map(a => ({ id: a.rights_ref, version: 1, sha256: a.registration_digest })) });
    const intake = await creative.putIntake({ meta: meta('updated'), intake_id: created.request.intake_id, base_version: 1, brief }, f.owner);
    const creativeClosureDigest = await repo.transaction(tx => canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
    const script = await creative.putArtifact({ meta: meta('script'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: creativeClosureDigest, content: { kind: 'script', paragraphs: [{ paragraph_id: 'main', text: SCRIPT_TEXT }] }, input_refs: [] }, f.owner);
    // The storyboard under test: explicit shot durations, no planned caption and
    // the two independent cues of the ADR acceptance shape.
    const storyboard = await creative.putArtifact({
      meta: meta('storyboard'), project_id: f.projectId, artifact_id: null, base_version: 0, input_digest: creativeClosureDigest,
      content: {
        kind: 'storyboard', fps: 30,
        shots: shotFrames.map((frames, index) => ({ shot_id: ['one', 'two', 'three'][index]!, paragraph_id: 'main', asset_id: registered[0]!.asset_id, duration_frames: frames, caption: '', concept_text: '' })),
        subtitle_cues: cues,
      }, input_refs: [script.ref],
    }, f.owner);
    const style = await repo.transaction(tx => { const row = tx.list('artifact_version', { project_id: f.projectId }).find(a => a.kind === 'brief')!; return { id: row.artifact_id, version: row.version, sha256: row.content_digest }; });
    const decision = await creative.relayContentDecision({ meta: meta('content'), project_id: f.projectId, intake_id: intake.intake_id, intake_version: intake.version, input_digest: creativeClosureDigest, request_id: 'request', choice: 'accept_content', source: 'driver_relay', source_message_ref: 'component-confirmation' }, f.owner);
    const workflow = new FixedWorkflowService({ repository: repo, adoption: new TestAdoptionAuthority(), facts: { readProjectFacts: async () => ({ project_id: f.projectId, exists: true, project_revision: 1, control_revision: 0, source_digest: f.commit.source_digest, snapshot_id: f.commit.snapshot_id, rights_authorized: true, rights_reason: 'fixture eligibility only; actual assets separately verified', capability_available: true, capability_fingerprint: 'a'.repeat(64), capability_reason: 'fixture producer registration only' }) } });
    const run = await workflow.prepareRun({ meta: meta('run'), project_id: f.projectId, intake_decision_id: decision.decision_id, template_id: 'local-short-film', template_version: 1, input_refs: [script.ref, storyboard.ref], input_digest: creativeClosureDigest, style_ref: style, content_type: 'short_film' }, f.owner);
    const grant = await workflow.authorizeRun({ meta: meta('grant'), project_id: f.projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize' }, ui);
    const request: TaskPrepare = { meta: meta('task'), project_id: f.projectId, kind: 'assemble_draft', input_refs: [script.ref, storyboard.ref], snapshot_id: f.commit.snapshot_id, base_revision: 1, source_digest: f.commit.source_digest, execution: { run_id: run.run_id, plan_version: 1, step_id: 'sample', attempt: 1, input_digest: creativeClosureDigest, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id }, render_spec: null };
    const gate = new CreatedTaskGate(f.host.revisions, repo, authority);
    const ports: CreatedTaskPorts = {
      assertAllowed: gate.assertAllowed,
      bindStep: (rows, { task, now }) => { const e = task.request.execution; repo.joinTaskTransaction(rows, tx => workflow.recordStepAttemptInTransaction(tx, { project_id: f.projectId, run_id: e.run_id, plan_version: 1, step_id: e.step_id, attempt: e.attempt, grant_id: e.authorization_id, input_digest: e.input_digest, state: 'pending', job_id: task.job_id, input_refs: task.request.input_refs, observed_at: now.toISOString() }, f.owner)); },
      assertPrepared: (rows, context) => processor!.assertPrepared(rows, context),
    };
    const tasks = new CreatedTaskStore(f.host.revisions, ports);
    const verifier = new PreparedDraftVerifier(vendorRoot, { stageDomainRoot: taskRoot, blobPath: asset => registry!.blobPathForFact(asset) });
    processor = new CreatedDraftTaskProcessor(f.host, tasks, gate, repo, workflow, authority, registry, verifier, { root: taskRoot, vendorRoot, protectedRoots: [join(f.root, 'projects'), join(f.root, 'snapshots')], width: 320, height: 180 });
    const jobs = f.host.jobs; if (!(jobs instanceof PersistentJobStore)) throw Error('Real persistent Host jobs required');
    worker = new CreatedTaskWorker(f.host.revisions, tasks, jobs, processor, { pollMs: 10 });
    const task = tasks.reserve(request, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 }).task;
    return { ...f, registry, worker, processor, verifier, tasks, task, repo, run, taskRoot, grant, creative, authority, creativeClosureDigest, script, storyboard, intake, close: async () => { await worker!.close(); await processor!.close(); await registry!.close(); await f.close(); } };
  } catch (e) { await worker?.close(); await processor?.close(); await registry?.close(); await f.close(); throw e; }
}

it('carries the independent cues from the real artifact through the processor, the assembler and the verifier, and the fixed upstream reads them back', async () => {
  const f = await cueDraftFixture();
  try {
    f.worker.start();
    await until(() => ['succeeded', 'failed', 'attention', 'cancelled'].includes(f.host.revisions.readJob(f.task.job_id)!.state));
    expect(f.tasks.receipt(f.task.job_id, 'owner')).toMatchObject({ state: 'succeeded' });
    const fact = f.tasks.readPrepared(f.task.job_id, 'owner')!;
    const root = join(f.taskRoot, f.task.stage_token, 'attempt-1/source');
    const metadata = JSON.parse(await readFile(join(root, 'prepared-native.json'), 'utf8'));
    // The staged facts carry the new timing basis and the stable subtitle identity.
    expect(metadata.subtitle_timing_basis).toBe('explicit_subtitle_cues');
    expect(metadata.frame_count).toBe(1800);
    const narrationAsset = metadata.assets.find((asset: { media_type: string; path: string }) => asset.media_type.startsWith('audio/'))!;
    // The subtitle file is the transcript beside the narration, under its stable id.
    expect(metadata.subtitles).toEqual([{ subtitle_id: 'storyboard-captions', path: narrationAsset.path.replace(/\.[a-z0-9]+$/, '.vtt') }]);
    // Three editable clips of the film plus its narration: the cues do not add clips.
    expect(metadata.clip_ids).toEqual(['shot-one', 'shot-two', 'shot-three', 'narration']);
    for (const file of fact.files) expect(sha(await readFile(join(root, file.relative_path)))).toBe(file.sha256);

    // The FIXED UPSTREAM reads the film and the cues: its own parser, its own transcript reader.
    const pin = await verifyRenderPin(vendorRoot);
    expect(pin.ok).toBe(true);
    const filmModule = await import(pathToFileURL(resolve(vendorRoot, 'packages/openfilm/src/film-doc.mjs')).href);
    const transcripts = await import(pathToFileURL(resolve(vendorRoot, 'packages/openfilm/studio/server/transcripts.mjs')).href);
    const filmText = await readFile(join(root, 'film.html'), 'utf8');
    const parsed = filmModule.readFilmFile(filmText);
    expect(parsed.problems).toEqual([]);
    const clips = parsed.doc.tracks.flatMap((track: { clips: unknown[] }) => track.clips) as { id: string; at: number; time?: number[] }[];
    expect(clips.map(clip => clip.id)).toEqual(['shot-one', 'shot-two', 'shot-three', 'narration']);
    // The explicit shot durations are the native clips' own lengths: 10s, 20s, 30s.
    const shots = clips.filter(clip => clip.id.startsWith('shot-'));
    expect(shots.map(clip => clip.time![1]! - clip.time![0]!)).toEqual([10, 20, 30]);
    expect(shots.map(clip => clip.at)).toEqual([0, 10, 30]);
    // The upstream reads the transcript beside the narration and finds the two cues.
    const narrationPath = metadata.assets.find((asset: { media_type: string; path: string }) => asset.media_type.startsWith('audio/'))!.path;
    const transcript = await transcripts.readTranscript(root, narrationPath);
    expect(transcript).not.toBeNull();
    expect(transcript!.lines).toHaveLength(2);
    expect(transcript!.lines.map((line: { startMs: number; endMs: number; text: string }) => [line.startMs, line.endMs, line.text])).toEqual([[0, 20000, '先看整体。'], [20000, 60000, '再看细节。']]);
    // The author source of the project is untouched by the preparation.
    expect(await readFile(join(f.authorRoot, 'film.html'))).toEqual(f.authorBytes);
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  } finally { await f.close(); }
}, 240000);

it('refuses a completed source whose subtitle cues were changed under a matching file digest', async () => {
  const f = await cueDraftFixture();
  try {
    f.worker.start();
    await until(() => ['succeeded', 'failed', 'attention', 'cancelled'].includes(f.host.revisions.readJob(f.task.job_id)!.state));
    expect(f.tasks.receipt(f.task.job_id, 'owner')).toMatchObject({ state: 'succeeded' });
    const completed = completedSource(f);
    const metadata = JSON.parse(await readFile(join(completed.root, 'prepared-native.json'), 'utf8'));
    // Change to the other allowed enum, while updating the envelope hashes. Only
    // the exact timing-basis comparison to the actual plan can refuse this fact.
    const metadataPath = join(completed.root, 'prepared-native.json');
    const originalMetadata = await readFile(metadataPath);
    const wrongBasis = Buffer.from(JSON.stringify({ ...metadata, subtitle_timing_basis: 'storyboard_plan' }) + '\n');
    await writeFile(metadataPath, wrongBasis);
    const basisSource = await computeSourceDigest({ root: completed.root, roots: completed.fact.roots, engine: 'openfilm', engineUpstreamSha: OPENFILM_UPSTREAM_SHA });
    const wrongBasisCompleted = { ...completed, fact: { ...completed.fact, files: completed.fact.files.map(file => file.relative_path === 'prepared-native.json' ? { ...file, bytes: wrongBasis.length, sha256: sha(wrongBasis) } : file), source_digest: basisSource.source_digest }, provider_receipt: { ...completed.provider_receipt, source_digest: basisSource.source_digest } };
    await expect(f.verifier.proveForRead(wrongBasisCompleted, readBinding(wrongBasisCompleted, 'preview'), registryFacts(f))).rejects.toThrow();
    await writeFile(metadataPath, originalMetadata);
    const vttPath = metadata.subtitles[0].path;
    const original = await readFile(join(completed.root, vttPath));
    // The same number of bytes with a different cue. The recorded file digest and
    // the source digest are updated with it, so only the verifier's own check of
    // the cues against the artifact can still refuse this source.
    const tampered = Buffer.from(original.toString('utf8').replace('00:00:20.000', '00:00:21.000'), 'utf8');
    expect(tampered.length).toBe(original.length);
    expect(tampered.toString('utf8')).not.toBe(original.toString('utf8'));
    await writeFile(join(completed.root, vttPath), tampered);
    const files = completed.fact.files.map(file => file.relative_path === vttPath ? { ...file, sha256: sha(tampered) } : file);
    const source = await computeSourceDigest({ root: completed.root, roots: completed.fact.roots, engine: 'openfilm', engineUpstreamSha: OPENFILM_UPSTREAM_SHA });
    const doctored = {
      ...completed,
      fact: { ...completed.fact, files, source_digest: source.source_digest },
      provider_receipt: { ...completed.provider_receipt, source_digest: source.source_digest },
    };
    // The binding is the one of this very source, so the only thing that can still
    // refuse the changed cues is the verifier's own comparison with the artifact.
    await expect(f.verifier.proveForRead(doctored, readBinding(doctored, 'preview'), registryFacts(f))).rejects.toThrow();
  } finally { await f.close(); }
}, 240000);

it('refuses a changed cue that rides on an old reference digest, and a new storyboard that rides on the old run authorization', async () => {
  const f = await cueDraftFixture();
  try {
    f.worker.start();
    await until(() => ['succeeded', 'failed', 'attention', 'cancelled'].includes(f.host.revisions.readJob(f.task.job_id)!.state));
    expect(f.tasks.receipt(f.task.job_id, 'owner')).toMatchObject({ state: 'succeeded' });
    // A new immutable version of the storyboard whose cue text changed.
    const changed = await f.creative.putArtifact({
      meta: meta('storyboard-v2'), project_id: f.projectId, artifact_id: f.storyboard.ref.id, base_version: 1, input_digest: f.creativeClosureDigest,
      content: { ...JSON.parse(JSON.stringify(f.storyboard.content)), subtitle_cues: [CUES[0]!, { ...CUES[1]!, text: '再看别的。' }] }, input_refs: [f.script.ref],
    }, f.owner);
    expect(changed.ref.sha256).not.toBe(f.storyboard.ref.sha256);
    // The old artifact is untouched: the confirmed version is still the old one.
    expect(f.storyboard.ref.sha256).toBe(canonicalDigest(f.storyboard.content));

    // Keep the original id/version/SHA and stored content_digest. Inject only a
    // corrupted body at the actual transaction read seam. A stored-digest-only
    // comparison would accept it, so this directly exercises body rehashing.
    await expect(f.repo.transaction(tx => {
      let faultReads = 0;
      const getWithBodyFault = <K extends ProductCollection>(collection: K, key: ProductRecordKeys[K]): ProductRecords[K] | null => {
        const row = tx.get(collection, key);
        if (collection === 'artifact_version' && row && 'content_digest' in row && row.content_digest === f.storyboard.ref.sha256) {
          faultReads += 1;
          expect(row.content_digest).toBe(f.storyboard.ref.sha256);
          return Object.assign(structuredClone(row), { content_json: { ...f.storyboard.content, subtitle_cues: [CUES[0]!, { ...CUES[1]!, text: '再看别的。' }] } });
        }
        return row;
      };
      const faulted = new Proxy(tx, { get(target, key, receiver) { return key === 'get' ? getWithBodyFault : Reflect.get(target, key, receiver); } }) as ProductTransaction;
      try { return f.authority.ref(faulted, f.projectId, f.storyboard.ref); }
      finally { expect(faultReads).toBe(1); }
    })).rejects.toThrow(/reference changed/i);

    const execution = f.task.request.execution;
    // ARM A: the artifact resolution itself refuses the changed cue under the OLD
    // reference digest: the stored content of that version no longer hashes to the
    // claimed one. This is the digest arm, reached inside the authority.
    await expect(f.repo.transaction(tx => f.authority.ref(tx, f.projectId, { ...changed.ref, sha256: f.storyboard.ref.sha256 })))
      .rejects.toThrow(/reference changed/i);
    // ARM B: the gate refuses a task whose input reference is not one of the approved
    // run inputs. A changed cue cannot be carried by a reference the Run never saw.
    const forged: TaskPrepare = { ...f.task.request, meta: meta('forged'), input_refs: [f.script.ref, { ...changed.ref, sha256: f.storyboard.ref.sha256 }] };
    expect(() => f.tasks.reserve(forged, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 })).toThrow(/approved run inputs/i);
    // ARM B: the new storyboard version, a perfectly valid reference, cannot ride on
    // the old Run's input authorization either.
    const unauthorized: TaskPrepare = { ...f.task.request, meta: meta('unauthorized'), input_refs: [f.script.ref, changed.ref] };
    expect(() => f.tasks.reserve(unauthorized, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 })).toThrow(/approved run inputs/i);
    // The confirmed artifact is immutable: the old reference still resolves to the
    // old content, and the authorized preparation is untouched by all of this.
    expect(await f.repo.transaction(tx => f.authority.ref(tx, f.projectId, f.storyboard.ref).namespace)).toBe('artifact');
    expect(f.tasks.receipt(f.task.job_id, 'owner')).toMatchObject({ state: 'succeeded' });
    expect(execution.input_digest).toBe(f.creativeClosureDigest);
  } finally { await f.close(); }
}, 240000);

it('publishes a real independent-cue preview and summary through the production renderer, and refuses changed VTT', async () => {
  const f = await cueDraftFixture(true);
  let service: PreparedPreviewService | undefined;
  try {
    f.worker.start();
    await until(() => ['succeeded', 'failed', 'attention', 'cancelled'].includes(f.host.revisions.readJob(f.task.job_id)!.state));
    expect(f.tasks.receipt(f.task.job_id, 'owner')).toMatchObject({ state: 'succeeded' });
    const completed = completedSource(f), binding = { ...readBinding(completed, 'preview'), purpose: 'preview' as const };
    const objects = join(f.root, 'preview-objects'), workspace = join(f.root, 'preview-workspace');
    await mkdir(objects, { mode: 0o700 }); await mkdir(workspace, { mode: 0o700 });
    const facts = registryFacts(f);
    service = new PreparedPreviewService(f.verifier, { upstreamRoot: vendorRoot, workspaceRoot: workspace, objectRoot: objects, protectedRoots: [f.authorRoot, f.taskRoot, ...f.registry.protectedRoots()], width: 320, height: 180, timeoutMs: 120000, assertCurrentAuthorAndRights: () => {
      expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit); expect(registryFacts(f)).toEqual(facts);
    } });
    const proof = await f.verifier.proveForRead(completed, binding, facts);
    const receipt = await service.preview({ format: 'narralens.prepared-preview-request@1', completed, binding, proof });
    expect(receipt.frame_count).toBe(90);
    expect(receipt.parts.map(p => p.slot)).toEqual(['preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality']);
    const reader = new PreparedReviewMediaReaderImpl(objects);
    const evidence = resolve('docs/execution/creative-cues-v1/evidence', 'real-cue-preview-' + Date.now());
    await mkdir(evidence, { recursive: true });
    for (const part of receipt.parts) {
      const handle = await reader.open(receipt, part.object_id);
      try {
        const bytes = Buffer.from(await handle.read({ offset: 0, length: part.bytes }));
        expect(sha(bytes)).toBe(part.sha256);
        await writeFile(join(evidence, part.slot === 'preview' ? 'preview.mp4' : part.slot === 'subtitles' ? 'subtitles.vtt' : part.slot + '.data'), bytes);
        if (part.slot === 'shot_summary') {
          const summary = JSON.parse(bytes.toString('utf8'));
          expect(summary.shots.map((s: { duration_frames: number }) => s.duration_frames)).toEqual([15, 30, 45]);
          expect(summary.subtitle_cues).toEqual([{ ...CUES[0]!, end_frame: 60 }, { ...CUES[1]!, start_frame: 60, end_frame: 90 }]);
        }
      } finally { await handle.close(); }
    }
    await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
    // The renderer itself (not just the prepared-source proof) rejects a changed
    // transcript in its independent-cue branch before returning a rendered file.
    const metadata = JSON.parse(await readFile(join(completed.root, 'prepared-native.json'), 'utf8'));
    const negative = join(f.root, 'negative-render'); await mkdir(negative, { mode: 0o700 });
    const negativeSource = join(negative, 'project');
    await cp(completed.root, negativeSource, { recursive: true });
    const vtt = join(negativeSource, metadata.subtitles[0].path);
    const original = await readFile(vtt, 'utf8'), changed = original.replace('00:00:02.000', '00:00:02.100');
    expect(changed).not.toBe(original); await writeFile(vtt, changed);
    await expect(new NativeRenderer({ upstream_root: vendorRoot }).render({ project_root: negativeSource, native_entry: 'film.html', frame_count: 90, out_path: join(negative, 'must-not-pass.mp4'), staging_root: negative, upstream_root: vendorRoot, width: 320, height: 180, fps: 30, timeout_ms: 120000, signal: undefined }))
      .rejects.toMatchObject({ code: 'NATIVE_SUBTITLE_PREPARATION_FAILED' });
    expect(await readFile(join(f.authorRoot, 'film.html'))).toEqual(f.authorBytes);
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  } finally { await service?.close(); await f.close(); }
}, 240000);
