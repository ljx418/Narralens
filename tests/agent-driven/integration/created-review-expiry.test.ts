import {it,expect,vi} from 'vitest';
import {join} from 'node:path';
import {preparedDraftFixture,waitForCompletedDraft} from './helpers/created-draft-fixture.js';
import {CreatedSourceApplication} from '../../../src/host/agent-driven/created-source-application.js';
import {preparedReviewPlanCanRebase,type PreparedAdoptionPlanV1} from '../../../src/host/agent-driven/created-source-ports.js';
import {CreatedSourceChangeService} from '../../../src/host/agent-driven/created-source-change-service.js';
import {CreatedRunAuthority} from '../../../src/host/agent-driven/created-run-authority.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {FixedWorkflowService} from '../../../src/host/creative/fixed-workflow-service.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';

// Real prepared source/proofs/one SQLite connection; review part references are explicit
// component fixtures. No preview rendering, real UI or human quality acceptance claim.
it.each([false,true])('rechecks navigation on explicit confirmation (late=%s), preserves immutable media, and commits once',async(late)=>{
 const f=await preparedDraftFixture();let source:CreatedSourceApplication|undefined,authority:CreatedRunAuthority|undefined;
 try{
  f.worker.start();await waitForCompletedDraft(f);await f.worker.close();
  let now=Math.floor(Date.now()/1000),selection=0,refreshes=0,failAfterPrepare=false,moveAfterPrepare=false;
  const facts={host:f.host,authority:new CreativeProjectAuthority(f.app.creation),tasks:f.tasks,assets:f.registry,
   verifier:f.verifier,selection:{currentSelectionVersion:()=>selection},stageDomainRoot:f.taskRoot};
  source=new CreatedSourceApplication({...facts,creation:f.app.creation,privateRoot:join(f.root,'publish'),createdRoot:join(f.root,'projects'),sessionGuard:()=>true});
  const changes=new CreatedSourceChangeService({...facts,prepared:source.prepared,impacts:source.impacts,facts:source.facts,now:()=>new Date(now*1000)});
  authority=new CreatedRunAuthority({prepared:facts,now:()=>now,sessionGuard:()=>true,
   prepareExpiredReview:async(input,principal)=>{refreshes++;const changed=await changes.prepare(input,principal);if(moveAfterPrepare){moveAfterPrepare=false;selection++;}if(failAfterPrepare){failAfterPrepare=false;throw Error("simulated failure after successful fresh preparation");}return changed;}});
  const workflow=new FixedWorkflowService({repository:f.repo,adoption:authority,now:()=>now});
  const mapping=source.prepared.byJob(f.task.job_id)!,execution=f.task.request.execution;
  const impact=await changes.prepare({meta:{idempotency_key:'first-impact',correlation_id:'first-impact'},project_id:f.projectId,
   materialization_id:mapping.prepared_source_id,base_revision:1,source_digest:f.commit.source_digest,selection_version:0,execution},'owner');
  const completed=await waitForCompletedDraft(f);
  const pkg=await workflow.publishReviewPackage({project_id:f.projectId,run_id:f.run.run_id,package_id:'review_expiry',kind:'sample',chapter_id:null,
   input_digest:execution.input_digest,output_digest:completed.fact.source_digest,quality_digest:canonicalDigest('component review fixture'),
   parts:(['preview','narration','subtitles','shot_summary','rights_quality'] as const).map(kind=>({kind,artifact_ref:{id:'fixture-'+kind,version:1,sha256:canonicalDigest(kind)},download_ref:null})),
   source_shot_ids:['shot-1'],selection_reason:'Component fixture, not actual preview or human acceptance',allowed_choices:['accept_and_adopt','reject'],impact,step_id:execution.step_id,attempt:execution.attempt},f.owner);
  source.prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:pkg.package_id,package_version:pkg.version,receipt_digest:canonicalDigest('component fixture')});
  const oldBinding=source.prepared.packageBinding(mapping.prepared_source_id);
  const originalPlan=source.impacts.planFact(impact.impact_id)!.plan as PreparedAdoptionPlanV1;
  expect(preparedReviewPlanCanRebase(originalPlan,{...originalPlan,expires_at:new Date((now+1200)*1000).toISOString()},now)).toBe(false);
  expect(preparedReviewPlanCanRebase(originalPlan,{...originalPlan,selection_version:1},now)).toBe(true);
  expect(preparedReviewPlanCanRebase(originalPlan,{...originalPlan,selection_version:1,base_revision:2},now)).toBe(false);
  const request={meta:{idempotency_key:'decide-expired',correlation_id:'decide-expired'},project_id:f.projectId,run_id:f.run.run_id,package_id:pkg.package_id,
   package_version:1,plan_version:1 as const,input_digest:pkg.input_digest,output_digest:pkg.output_digest,quality_digest:pkg.quality_digest,
   choice:'accept_and_adopt' as const,impact_id:impact.impact_id,plan_sha256:impact.plan_sha256};
  const ui=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
  vi.useFakeTimers({toFake:['Date']});if(late)now+=901;vi.setSystemTime(new Date(now*1000));
  // Reads never mint authority, even after the original impact expired.
  const before=await workflow.readReview({project_id:f.projectId,run_id:f.run.run_id,package_id:pkg.package_id},f.owner);
  expect(before.impact).toEqual(impact);expect(refreshes).toBe(0);
  // Opening the editor advances navigation; changing it AFTER fresh prepare still fails closed.
  selection=1;moveAfterPrepare=true;
  await expect(workflow.decideReview({...request,meta:{idempotency_key:'changed-selection',correlation_id:'changed-selection'}},ui)).rejects.toBeTruthy();
  expect((await workflow.readReview({project_id:f.projectId,run_id:f.run.run_id,package_id:pkg.package_id},f.owner)).state).toBe('pending');
  selection=1;
  await expect(workflow.decideReview({...request,input_digest:'0'.repeat(64)},ui)).rejects.toMatchObject({code:'REVIEW_STALE'});
  failAfterPrepare=true;
  await expect(workflow.decideReview(request,ui)).rejects.toThrow('simulated failure after successful fresh preparation');
  if(late)now+=3601;vi.setSystemTime(new Date(now*1000));
  const finalRequest={...request,meta:{idempotency_key:'explicit-click-after-second-expiry',correlation_id:'explicit-click-after-second-expiry'}};
  const decision=await workflow.decideReview(finalRequest,ui);
  expect(decision.approval?.impact_id).not.toBe(impact.impact_id);
  expect(decision.approval?.plan_sha256).not.toBe(impact.plan_sha256);
  expect((source.impacts.planFact(decision.approval!.impact_id)!.plan as {selection_version:number}).selection_version).toBe(1);
  const reloaded=await workflow.readReview({project_id:f.projectId,run_id:f.run.run_id,package_id:pkg.package_id},f.owner);
  expect(reloaded.impact).toEqual(impact);expect(reloaded.adoption_approval).toEqual(decision.approval);
  expect(source.prepared.packageBinding(mapping.prepared_source_id)).toEqual(oldBinding);
  const artifact=await f.repo.transaction(tx=>tx.get('artifact_version',{project_id:f.projectId,artifact_id:pkg.package_id,version:1}));
  expect(artifact?.content_json).toEqual(pkg);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  expect(await workflow.decideReview(finalRequest,ui)).toEqual(decision); // original request remains replay authority
  await expect(workflow.decideReview({...request,meta:{idempotency_key:'second-decision',correlation_id:'second-decision'}},ui)).rejects.toMatchObject({code:'REVIEW_STALE'});
  const apply={meta:{idempotency_key:'apply-refreshed-review',correlation_id:'apply-refreshed-review'},project_id:f.projectId,
   base_revision:1,source_digest:f.commit.source_digest,impact_id:decision.approval!.impact_id,
   approval_id:decision.approval!.approval_id,execution};
  const applied=await source.adoptions.apply(apply,'owner');expect(applied.project_revision).toBe(2);
  expect((await source.adoptions.apply(apply,'owner')).snapshot_id).toBe(applied.snapshot_id);
  expect(f.host.revisions.activeCommit(f.projectId)?.revision).toBe(2);
 }finally{await authority?.close();await source?.close();await f.close();vi.useRealTimers();}
},120000);
