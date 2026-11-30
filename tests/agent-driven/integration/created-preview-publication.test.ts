import {CreatedSourcePublisher} from '../../../src/host/agent-driven/created-source-publisher.js';
import {CreatedPreviewWorker} from '../../../src/host/agent-driven/created-preview-worker.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import { expect, it, vi } from 'vitest';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preparedDraftFixture, waitForCompletedDraft } from './helpers/created-draft-fixture.js';
import { CreatedSourceApplication } from '../../../src/host/agent-driven/created-source-application.js';
import { CreatedPreviewReceipts } from '../../../src/host/agent-driven/created-preview-receipts.js';
import { CreatedPreviewBindings } from '../../../src/host/agent-driven/created-preview-bindings.js';
import { PreparedPreviewService, PreparedReviewMediaReaderImpl } from '../../../src/host/render/preview-prepared-source.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import type { PreparedPreviewRequestV1 } from '../../../src/host/render/assembly-ports.js';

/** Real source worker/media/render/review/adoption over one DB. The fixture's
 * initial Run capability eligibility is explicit test support. No production MCP,
 * browser playback, human approval, 60s duration or final-delivery claim. */
it.each([false,true])('renders a real prepared preview with strict approval and safely settles publication failure=%s', async (failPublication) => {
  const f = await preparedDraftFixture();
  let preview: PreparedPreviewService | undefined, source: CreatedSourceApplication | undefined;
  let request: Omit<PreparedPreviewRequestV1, 'format' | 'signal'> | undefined, proof: Awaited<ReturnType<CreatedSourceApplication['facts']['acquire']>> | undefined;
  try {
    f.worker.start(); const completed = await waitForCompletedDraft(f);
    source = new CreatedSourceApplication({ host: f.host, creation: f.app.creation, tasks: f.tasks,
      assets: f.registry, verifier: f.verifier, selection: f.app.nativeObservation.service,
      stageDomainRoot: f.taskRoot, privateRoot: join(f.root, 'publication'), createdRoot: join(f.root, 'projects'),
      sessionGuard: ({ principal_id, session_ref }) => f.app.auth.isPrincipalActive({ principal_id, session_ref, channel: 'trusted_ui', expires_at: 0 }) });
    const mapping = source.prepared.byJob(f.task.job_id)!;
    const input = { project_id: f.projectId, prepared_source_id: mapping.prepared_source_id, execution: f.task.request.execution };
    proof = await source.facts.acquire(input, 'owner');
    request = await source.facts.acquirePreview(input, 'owner', proof);
    expect(request.binding.purpose).toBe('preview'); expect(request.proof.purpose).toBe('preview');
    const objects = join(f.root, 'objects'), workspace = join(f.root, 'preview');
    await mkdir(objects, { mode: 0o700 }); await mkdir(workspace, { mode: 0o700 });
    preview = new PreparedPreviewService(f.verifier, { upstreamRoot: '/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',
      objectRoot: objects, workspaceRoot: workspace, protectedRoots: [f.authorRoot, f.taskRoot, ...f.registry.protectedRoots()],
      width: 320, height: 180, timeoutMs: 120000,
      assertCurrentAuthorAndRights: () => { source!.facts.assertCurrent(input, 'owner', proof!); } });
    const receipt = await preview.preview({ format: 'narralens.prepared-preview-request@1', ...request });
    expect(receipt.frame_count).toBe(90); expect(receipt.parts).toHaveLength(5);
    const receipts = new CreatedPreviewReceipts(f.host.revisions);
    const workflow = new FixedWorkflowService({ repository: f.repo, adoption: source.reviewAuthority });
    const bindings = new CreatedPreviewBindings({ revisions: f.host.revisions, creation: f.app.creation, workflow, receipts });
    receipts.record(receipt);
    expect(receipts.record(receipt)).toEqual(receipt);
    const changed = { ...receipt, frame_count: 91 }; const { receipt_digest: _, ...changedContent } = changed;
    expect(() => receipts.record({ ...changed, receipt_digest: canonicalDigest(changedContent) })).toThrow();
    const parts = CreatedPreviewReceipts.parts(receipt), part = parts.find(p => p.kind === 'preview')!;
    expect(await bindings.currentByReference(f.projectId, part.download_ref!)).toBeNull(); // receipt alone is not publication
    const impact = await source.changes.prepare({ meta: { idempotency_key: 'preview-impact', correlation_id: 'preview-impact' },
      project_id: f.projectId, materialization_id: mapping.prepared_source_id, base_revision: f.commit.revision,
      source_digest: f.commit.source_digest, selection_version: 0, execution: f.task.request.execution }, 'owner');
    const draft = JSON.parse(await readFile(join(completed.root, 'draft-plan.json'), 'utf8'));
    const pkg = await f.repo.transaction(tx => {
      const result = workflow.publishReviewPackageInScope(tx, { project_id: f.projectId, run_id: f.run.run_id,
        package_id: 'review_actual_preview', kind: 'sample', chapter_id: null, input_digest: f.task.request.execution.input_digest,
        output_digest: receipt.source_digest, quality_digest: receipt.parts.find(p => p.slot === 'rights_quality')!.sha256,
        parts, source_shot_ids: draft.storyboard.shots.map((s: { shot_id: string }) => s.shot_id),
        selection_reason: 'Real local diagnostic preview; automated component exercise, not human acceptance',
        allowed_choices: ['accept_and_adopt', 'changes_requested', 'reject'], impact, step_id: 'sample', attempt: 1 }, f.owner);
      source!.prepared.bindPackage({ prepared_source_id: mapping.prepared_source_id, package_id: result.package_id,
        package_version: result.version, receipt_digest: receipt.receipt_digest });
      return result;
    });
    const current = await bindings.currentPart({ project_id: f.projectId, run_id: f.run.run_id, part_kind: 'preview', artifact_ref: part.artifact_ref });
    expect(current?.receipt.receipt_digest).toBe(receipt.receipt_digest);
    expect(await new CreatedPreviewBindings({ revisions: f.host.revisions, creation: f.app.creation, workflow,
      receipts: new CreatedPreviewReceipts(f.host.revisions) }).currentByReference(f.projectId, part.download_ref!)).toEqual(current);
    expect(await bindings.currentByReference('foreign', part.download_ref!)).toBeNull();
    const handle = await new PreparedReviewMediaReaderImpl(objects).open(receipt, current!.object_id);
    try { expect(handle.media_facts).toMatchObject({ kind: 'video', frame_count: 90 }); expect((await handle.read({ offset: 0, length: 32 })).length).toBe(32); }
    finally { await handle.close(); }
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit); // preview/publication never adopts
    await f.verifier.release(request.proof); request = undefined; source.facts.release(proof); proof = undefined;
    const ui = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: f.ui.principal.session_ref });
    const decision = await workflow.decideReview({ meta: { idempotency_key: 'actual-review', correlation_id: 'actual-review' },
      project_id: f.projectId, run_id: f.run.run_id, package_id: pkg.package_id, package_version: pkg.version, plan_version: 1,
      input_digest: pkg.input_digest, output_digest: pkg.output_digest, quality_digest: pkg.quality_digest,
      choice: 'accept_and_adopt', impact_id: impact.impact_id, plan_sha256: impact.plan_sha256 }, ui);
    expect(decision.approval?.approval_id).toBeTruthy();
    if(failPublication){
    const fault=new Error('Observed publisher failure before rename');
    const interrupted=vi.spyOn(CreatedSourcePublisher.prototype,'publish').mockRejectedValueOnce(fault);
    try{
     await expect(source.adoptions.apply({meta:{idempotency_key:'adopt-publish-fault',correlation_id:'adopt-publish-fault'},project_id:f.projectId,base_revision:f.commit.revision,source_digest:f.commit.source_digest,impact_id:impact.impact_id,approval_id:decision.approval!.approval_id,execution:f.task.request.execution},'owner')).rejects.toBe(fault);
    }finally{interrupted.mockRestore();}
    const failed=f.host.revisions.projectTransactions(f.projectId).find(row=>row.correlation_id==='adopt-publish-fault')!;
    expect(failed.state).toBe('aborted');expect(f.host.revisions.recoveryGate(f.projectId,0)).toBe(false);
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
    expect(await f.host.projectResolver.resolveCreated(f.projectId)).toMatchObject({revision:f.commit.revision});
    const count=f.host.revisions.projectTransactions(f.projectId).length;
    await expect(source.adoptions.apply({meta:{idempotency_key:'same-approval-new-attempt',correlation_id:'same-approval-new-attempt'},project_id:f.projectId,base_revision:f.commit.revision,source_digest:f.commit.source_digest,impact_id:impact.impact_id,approval_id:decision.approval!.approval_id,execution:f.task.request.execution},'owner')).rejects.toMatchObject({code:'APPROVAL_REQUIRED'});
    expect(f.host.revisions.projectTransactions(f.projectId)).toHaveLength(count);return;
    }
    const applied = await source.adoptions.apply({ meta: { idempotency_key: 'adopt-preview', correlation_id: 'adopt-preview' },
      project_id: f.projectId, base_revision: f.commit.revision, source_digest: f.commit.source_digest,
      impact_id: impact.impact_id, approval_id: decision.approval!.approval_id, execution: f.task.request.execution }, 'owner');
    expect(applied.project_revision).toBe(f.commit.revision + 1);
    expect(f.host.revisions.activeCommit(f.projectId)?.snapshot_id).toBe(applied.snapshot_id);
    const view=await f.host.projectResolver.resolveNative(f.projectId);await f.host.projections.layoutFor(view);
    const nativeProjection=await f.host.engines.resolve(f.projectId).port.inspect({project_id:f.projectId,engine:'openfilm',source_digest:view.source_digest},{projectId:f.projectId,correlationId:'post-adoption-context',signal:AbortSignal.timeout(20000)});
    expect(nativeProjection.problems).toEqual([]);
    const observed=await f.request('/api/agent/v1/projects/'+f.projectId+'/context');
    const observedBody=await observed.json();expect(observed.status,JSON.stringify(observedBody)).toBe(200);expect(observedBody).toMatchObject({project_revision:applied.project_revision,snapshot_id:applied.snapshot_id,native_sync:'unknown'});
    const committed=f.host.revisions.activeCommit(f.projectId)!;
    const exportClosure=await f.app.committedSnapshots.readerForTransaction(f.projectId,committed.transaction_id,'owner')
      .readSnapshot({project_id:f.projectId,snapshot_id:applied.snapshot_id,source_digest:committed.source_digest});
    expect(exportClosure.entries.filter(e=>e.kind==='supplement').map(e=>e.role).sort()).toEqual(['rights','subtitles']);
    for(const entry of exportClosure.entries.filter(e=>e.kind==='supplement'))
      expect(exportClosure.rights.find(r=>r.ref===entry.rights_ref)).toMatchObject({status:'cleared',commercial_use:true});
    expect(exportClosure.rights.filter(r=>!r.asset_id.startsWith('source_document_'))).toHaveLength(completed.fact.files.filter(file=>/\.(mp4|wav)$/.test(file.relative_path)).length);

    expect(await bindings.currentByReference(f.projectId, part.download_ref!)).not.toBeNull();
    await workflow.cancelRun({ meta: { idempotency_key: 'cancel-test', correlation_id: 'cancel-test' }, project_id: f.projectId,
      run_id: f.run.run_id, expected_plan_version: 1, run_scope_digest: f.run.scope_digest, authorization_id: f.grant.authorization_id }, f.owner);
    expect(await bindings.currentByReference(f.projectId, part.download_ref!)).toBeNull();
  } finally {
    await preview?.close();
    if (request) await f.verifier.release(request.proof);
    if (proof) source?.facts.release(proof);
    await source?.close(); await f.close();
  }
}, 180000);


it('renders while selection changes and captures a fresh strict selection only for final impact',async()=>{
 let selection=0;const f=await preparedDraftFixture();let source:CreatedSourceApplication|undefined,worker:CreatedPreviewWorker|undefined;
 try{
  source=new CreatedSourceApplication({host:f.host,creation:f.app.creation,tasks:f.tasks,assets:f.registry,verifier:f.verifier,
   selection:{currentSelectionVersion:()=>selection},stageDomainRoot:f.taskRoot,privateRoot:join(f.root,'publication'),createdRoot:join(f.root,'projects'),
   sessionGuard:({principal_id,session_ref})=>f.app.auth.isPrincipalActive({principal_id,session_ref,channel:'trusted_ui',expires_at:0})});
  const actualPreview=source.facts.acquirePreview.bind(source.facts);
  vi.spyOn(source.facts,'acquirePreview').mockImplementation(async(input,principal,proof)=>{
   const request=await actualPreview(input,principal,proof);selection++;
   expect(()=>source!.facts.assertCurrent(input,principal,proof)).toThrow();
   expect(()=>source!.facts.assertCurrentPreviewSource(input,principal,proof)).not.toThrow();
   return request;
  });
  const workflow=new FixedWorkflowService({repository:f.repo,adoption:source.reviewAuthority}),jobs=new PersistentJobStore(f.host.revisions);
  worker=new CreatedPreviewWorker({revisions:f.host.revisions,jobs,creation:f.app.creation,source,tasks:f.tasks,verifier:f.verifier,workflow,
   upstreamRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',workspaceRoot:join(f.root,'preview-work'),objectRoot:join(f.root,'objects'),
   protectedRoots:[f.authorRoot,f.taskRoot,...f.registry.protectedRoots()],width:320,height:180,pollMs:10,timeoutMs:120000});
  f.worker.start();await waitForCompletedDraft(f);
  const command={project_id:f.projectId,run_id:f.run.run_id,expected_plan_version:1 as const,run_scope_digest:f.run.scope_digest,authorization_id:f.grant.authorization_id};
  await workflow.startRun({...command,meta:{idempotency_key:'start-preview',correlation_id:'preview'}},f.owner);
  await workflow.pauseRun({...command,meta:{idempotency_key:'pause-preview',correlation_id:'preview'}},f.owner);
  worker.start();expect(worker.exclusions()).toEqual([]); // paused producer does not consume a lease
  await workflow.resumeRun({...command,meta:{idempotency_key:'resume-preview',correlation_id:'preview'}},f.owner);
  let id:string|undefined;
  const deadline=Date.now()+150000;
  while(Date.now()<deadline){
   id=f.host.revisions.compose(db=>db.prepare('SELECT job_id FROM created_preview_input').get()?.job_id as string|undefined);
   if(id&&['succeeded','failed','cancelled','attention'].includes(f.host.revisions.readJob(id)!.state))break;
   await new Promise<void>(done=>setTimeout(done,25));
  }
  expect(id).toBeTruthy();const receipt=worker.receipt(id!,'owner');expect(receipt).toMatchObject({state:'succeeded',result_ref:{version:1}});
  expect(receipt!.execution).toEqual(f.task.request.execution);
  expect(()=>worker!.receipt(id!,'foreign')).toThrow();
  const mapping=source.prepared.byJob(f.task.job_id)!,stored=worker.receipts.read(mapping.prepared_source_id)!;
  expect(selection).toBe(1);const plan=f.host.revisions.compose(db=>db.prepare('SELECT plan_json FROM created_impact_fact ORDER BY rowid DESC LIMIT 1').get());expect(JSON.parse(String(plan!.plan_json)).selection_version).toBe(1);expect(stored.frame_count).toBe(90);expect(stored.parts).toHaveLength(5);
  const bindings=new CreatedPreviewBindings({revisions:f.host.revisions,creation:f.app.creation,workflow,receipts:worker.receipts});
  expect(await bindings.currentByReference(f.projectId,CreatedPreviewReceipts.parts(stored)[0]!.download_ref!)).not.toBeNull();
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  await worker.close();worker=undefined;
  const second=new CreatedPreviewWorker({revisions:f.host.revisions,jobs,creation:f.app.creation,source,tasks:f.tasks,verifier:f.verifier,workflow,
   upstreamRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',workspaceRoot:join(f.root,'preview-work'),objectRoot:join(f.root,'objects'),
   protectedRoots:[f.authorRoot,f.taskRoot,...f.registry.protectedRoots()],width:320,height:180,pollMs:10});
  worker=second;second.start();expect(second.receipt(id!,'owner')).toEqual(receipt);
  expect(f.host.revisions.compose(db=>db.prepare('SELECT count(*) n FROM created_preview_input').get()?.n)).toBe(1);
 }finally{await worker?.close();await source?.close();await f.close();}
},180000);


it('cancels an owned preview Job without publishing a review or changing the author',async()=>{
 const f=await preparedDraftFixture();let source:CreatedSourceApplication|undefined,worker:CreatedPreviewWorker|undefined;
 try{
  source=new CreatedSourceApplication({host:f.host,creation:f.app.creation,tasks:f.tasks,assets:f.registry,verifier:f.verifier,
   selection:f.app.nativeObservation.service,stageDomainRoot:f.taskRoot,privateRoot:join(f.root,'publication'),createdRoot:join(f.root,'projects'),
   sessionGuard:({principal_id,session_ref})=>f.app.auth.isPrincipalActive({principal_id,session_ref,channel:'trusted_ui',expires_at:0})});
  const workflow=new FixedWorkflowService({repository:f.repo,adoption:source.reviewAuthority}),jobs=new PersistentJobStore(f.host.revisions);
  worker=new CreatedPreviewWorker({revisions:f.host.revisions,jobs,creation:f.app.creation,source,tasks:f.tasks,verifier:f.verifier,workflow,
   upstreamRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',workspaceRoot:join(f.root,'preview-work'),objectRoot:join(f.root,'objects'),
   protectedRoots:[f.authorRoot,f.taskRoot,...f.registry.protectedRoots()],width:320,height:180,pollMs:10});
  worker.start();f.worker.start();await waitForCompletedDraft(f);
  let id:string|undefined;const deadline=Date.now()+30000;
  while(Date.now()<deadline){
   id=f.host.revisions.compose(db=>db.prepare('SELECT job_id FROM created_preview_input').get()?.job_id as string|undefined);
   if(id&&f.host.revisions.readJob(id)!.state==='running')break;
   await new Promise<void>(done=>setTimeout(done,10));
  }
  expect(id).toBeTruthy();expect(f.host.revisions.readJob(id!)!.state).toBe('running');
  jobs.requestCancel(id!);
  while(Date.now()<deadline&&f.host.revisions.readJob(id!)!.state==='cancel_requested')await new Promise<void>(done=>setTimeout(done,10));
  expect(worker.receipt(id!,'owner')).toMatchObject({state:'cancelled',result_ref:null});
  await worker.close();worker=undefined;
  const mapping=source.prepared.byJob(f.task.job_id)!;
  expect(source.prepared.packageBinding(mapping.prepared_source_id)).toBeUndefined();
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
 }finally{const failures:unknown[]=[];for(const closer of [()=>worker?.close(),()=>source?.close(),()=>f.close()])try{await closer();}catch(e){failures.push(e);}if(failures.length)throw new AggregateError(failures,'Preview test cleanup failed');}
},90000);

it('persists a real renderer timeout, closes the child, records failed step and permits the next controlled attempt',async()=>{
 const f=await preparedDraftFixture();let source:CreatedSourceApplication|undefined,worker:CreatedPreviewWorker|undefined;
 try{
  source=new CreatedSourceApplication({host:f.host,creation:f.app.creation,tasks:f.tasks,assets:f.registry,verifier:f.verifier,
   selection:f.app.nativeObservation.service,stageDomainRoot:f.taskRoot,privateRoot:join(f.root,'publication'),createdRoot:join(f.root,'projects'),
   sessionGuard:({principal_id,session_ref})=>f.app.auth.isPrincipalActive({principal_id,session_ref,channel:'trusted_ui',expires_at:0})});
  const workflow=new FixedWorkflowService({repository:f.repo,adoption:source.reviewAuthority}),jobs=new PersistentJobStore(f.host.revisions);
  worker=new CreatedPreviewWorker({revisions:f.host.revisions,jobs,creation:f.app.creation,source,tasks:f.tasks,verifier:f.verifier,workflow,
   upstreamRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',workspaceRoot:join(f.root,'preview-work'),objectRoot:join(f.root,'objects'),
   protectedRoots:[f.authorRoot,f.taskRoot,...f.registry.protectedRoots()],width:320,height:180,pollMs:10,timeoutMs:1});
  f.worker.start();await waitForCompletedDraft(f);worker.start();
  let id:string|undefined;const deadline=Date.now()+60000;
  while(Date.now()<deadline){id=f.host.revisions.compose(db=>db.prepare('SELECT job_id FROM created_preview_input').get()?.job_id as string|undefined);
   if(id&&['failed','attention'].includes(f.host.revisions.readJob(id)!.state))break;await new Promise(r=>setTimeout(r,25));}
  expect(id).toBeTruthy();expect(f.host.revisions.readJob(id!)?.state).toBe('failed');
  const raw=f.host.revisions.compose(db=>db.prepare('SELECT provider_receipt_json FROM job WHERE job_id=?').get(id!));
  expect(JSON.parse(String(raw?.provider_receipt_json))).toMatchObject({kind:'local.prepared-preview@1',error_code:'CAPABILITY_UNAVAILABLE',renderer_code:'RENDER_TIMEOUT'});
  expect(f.host.revisions.readJob(f.task.job_id)).toMatchObject({state:'succeeded',terminal_reason:'SOURCE_ONLY'});
  const step=()=>f.repo.transaction(tx=>tx.list('step_attempt',{project_id:f.projectId,run_id:f.run.run_id,step_id:'sample'}).sort((a,b)=>b.attempt-a.attempt)[0]);
  expect(await step()).toMatchObject({state:'failed',attempt:1});
  expect(worker.observe(f.projectId,f.run.run_id,'sample',1,'failed')).toMatchObject({state:'failed',job_id:id});
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  const e=f.task.request.execution;await worker.close();worker=undefined;
  const next=f.tasks.reserve({...f.task.request,meta:{idempotency_key:'retry-after-real-preview-timeout',correlation_id:'retry'},execution:{...e,attempt:2}},'owner',
   {job_kind:f.task.job_kind,max_attempts:f.task.max_attempts});expect(next.task.job_id).not.toBe(f.task.job_id);
  const until=Date.now()+30000;while(Date.now()<until&&f.host.revisions.readJob(next.task.job_id)?.state!=='succeeded')await new Promise(r=>setTimeout(r,25));
  expect(f.host.revisions.readJob(next.task.job_id)?.state).toBe('succeeded');
  // Seed the OLD version's crash gap on the genuine second SOURCE_ONLY preparation.
  // This is fixture setup, not proof of another real renderer timeout. No terminal
  // step is rewound: the real second step is still waiting_user when the old Job fails.
  const mapping=source.prepared.byJob(next.task.job_id)!;expect(mapping).toBeTruthy();
  const old=jobs.create({projectId:f.projectId,kind:'render',payload:{prepared_source_id:mapping.prepared_source_id}});
  f.host.revisions.compose(db=>db.prepare('INSERT INTO created_preview_input(prepared_source_id,job_id,principal_id) VALUES(?,?,?)').run(mapping.prepared_source_id,old.job_id,'owner'));
  expect(jobs.acquireLease(old.job_id,{owner:'legacy-preview-fixture',leaseMs:30000})).toBe(true);
  const oldAttempt=f.host.revisions.readJob(old.job_id)!.attempt;
  jobs.recordCallback(old.job_id,{owner:'legacy-preview-fixture',attempt:oldAttempt},{state:'failed',terminalReason:'PREVIEW_FAILED',providerReceipt:{kind:'local.prepared-preview@1',error_code:'CAPABILITY_UNAVAILABLE'}});
  expect(await step()).toMatchObject({state:'waiting_user',attempt:2});
  worker=new CreatedPreviewWorker({revisions:f.host.revisions,jobs,creation:f.app.creation,source,tasks:f.tasks,verifier:f.verifier,workflow,
   upstreamRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',workspaceRoot:join(f.root,'preview-work'),objectRoot:join(f.root,'objects'),
   protectedRoots:[f.authorRoot,f.taskRoot,...f.registry.protectedRoots()],width:320,height:180,pollMs:10,timeoutMs:1});
  await worker.recoverBeforeGeneric();expect(await step()).toMatchObject({state:'failed',attempt:2});
  const before=await workflow.readRun({project_id:f.projectId,run_id:f.run.run_id},f.owner);await worker.recoverBeforeGeneric();
  expect((await workflow.readRun({project_id:f.projectId,run_id:f.run.run_id},f.owner)).checkpoint_id).toBe(before.checkpoint_id);
  const third=f.tasks.reserve({...f.task.request,meta:{idempotency_key:'retry-after-old-checkpoint-gap',correlation_id:'retry'},execution:{...e,attempt:3}},'owner',
   {job_kind:f.task.job_kind,max_attempts:f.task.max_attempts});expect(third.task.request.execution.attempt).toBe(3);

 }finally{const failures:unknown[]=[];for(const closer of [()=>worker?.close(),()=>source?.close(),()=>f.close()])try{await closer();}catch(e){failures.push(e);}if(failures.length)throw new AggregateError(failures,'Preview test cleanup failed');}
},90000);
