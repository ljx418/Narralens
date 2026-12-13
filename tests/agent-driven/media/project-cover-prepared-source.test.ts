import {afterEach,describe,expect,it} from 'vitest';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {preparedDraftFixture,waitForCompletedDraft,registryFacts} from '../integration/helpers/created-draft-fixture.js';
import {canonicalDigest,canonicalJson} from '../../../src/host/creative/digest.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {
  ProjectCoverError,
  bindProjectCoverSelection,
  produceProjectCoverCandidates,
  readPreparedSourceCover,
  resolveConfirmedProjectCover,
  type ConfirmedProjectCover,
  type ProjectCoverCandidate,
  type ProjectCoverConfirmation,
  type ProjectCoverResolver,
  type ProjectCoverScope,
  type ProjectCoverSelection,
} from '../../../src/host/media/project-cover-candidate.js';
import {CreatedPreparedSourceStore} from '../../../src/host/agent-driven/created-prepared-source-store.js';
import {CreatedSourceImpactStore} from '../../../src/host/agent-driven/created-source-impact-store.js';
import {CreatedSourceAdoptionStore} from '../../../src/host/agent-driven/created-source-adoption-store.js';
import {CreatedSourcePublisher,preparedSourceConsumerGraph} from '../../../src/host/agent-driven/created-source-publisher.js';
import {ImpactStore} from '../../../src/host/impact/impact-store.js';
import {OperationIdempotencyStore} from '../../../src/host/projects/operation-idempotency-store.js';
import {SnapshotStore,snapshotIdFor} from '../../../src/host/projects/snapshot-store.js';
import {computeSourceDigest} from '../../../src/host/engine/source-digest-v1.js';
import {OPENFILM_UPSTREAM_SHA} from '../../../src/host/engine/engine-binding-store.js';
import {preparedAdoptionPlanDigest,type PreparedAdoptionPlanV1} from '../../../src/host/agent-driven/created-source-ports.js';
import type {NativeDraftCover} from '../../../src/host/render/assembly-ports.js';
import type {ReviewPackage} from '../../../src/contracts/agent-driven-types.js';

/**
 * THE CONFIRMED COVER IN THE PREPARED SOURCE (PROJECT_COVER_CANDIDATE_REPORT §5(b)-(e)).
 *
 * What this file proves, against real production code and real bytes:
 *
 * - the cover is ONE frozen fact: the processor resolves it once before anything is
 *   staged, the staged plan freezes it, and the verifier re-proves that same block;
 * - the cover is NOT registered media: it has no `created_local_asset` row, and its
 *   rights are the rights of the registered asset it was derived from;
 * - the publisher publishes and commits a source whose cover has no registration row,
 *   and the committed snapshot really carries the cover bytes.
 *
 * What this file does NOT prove, and must never be read as proving:
 *
 * - the CONFIRMATION is a fixture fact, not a workbench answer. The real
 *   `narralens.project-cover-confirmation@1` is minted by the intake/answer closure
 *   MAIN owns; the interface and the timing of that wiring are in
 *   `docs/execution/nl-010-services-delivery/PROJECT_COVER_WIRING_NOTE.md`.
 * - no human saw a cover, no UI was exercised, and no OpenFilm render happened.
 * - the media is a synthetic local diagnostic, not an authorised film.
 */
const cleanups:Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});

type Fixture=Awaited<ReturnType<typeof preparedDraftFixture>>;

interface CoverFixture{
  readonly f:Fixture;
  readonly candidateRoot:string;
  readonly resolver:ProjectCoverResolver;
  readonly caller:ReturnType<typeof createTrustedCallerContext>;
  readonly confirmation:ProjectCoverConfirmation;
  readonly scope:ProjectCoverScope;
  readonly candidate:ProjectCoverCandidate;
  readonly selection:ProjectCoverSelection;
  readonly cover:ConfirmedProjectCover;
}

/** The confirmed cover, as the processor's port hands it to the assembler. */
function nativeCover(cover:ConfirmedProjectCover):NativeDraftCover{
  return {project_id:cover.project_id,cover_id:cover.cover_id,candidate_set_id:cover.candidate_set_id,
    source_asset_id:cover.source_asset_id,absolute_path:cover.absolute_path,sha256:cover.sha256,bytes:cover.bytes,
    width:cover.width,height:cover.height,source:cover.source,license:cover.license,rights_ref:cover.rights_ref,
    selection_digest:cover.selection_digest};
}

/**
 * One project with ONE confirmed cover.
 *
 * The cover candidates are really compiled out of the registered video (real frames,
 * real PNG bytes, real digest), the selection is really bound to a candidate set and
 * to a confirmation of the project's own Run scope, and the confirmed cover is really
 * resolved through the registry, so the rights it carries are the rights that are
 * live now.
 */
async function coverFixture():Promise<CoverFixture>{
  let confirmed:ConfirmedProjectCover|null=null;
  const f=await preparedDraftFixture(undefined,{cover:async()=>confirmed?nativeCover(confirmed):null,distinctVideoFrames:true});
  cleanups.push(f.close);
  const caller=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:'cover-source-fixture'});
  const resolver:ProjectCoverResolver={resolve:(project,assetId,who)=>f.registry.resolve(project,assetId,who)};
  const video=registryFacts(f).find(asset=>asset.media.kind==='video');
  if(!video)throw Error('The fixture project has no registered video');
  const candidateRoot=join(f.root,'cover-candidates');await mkdir(candidateRoot,{mode:0o700});
  const candidates=await produceProjectCoverCandidates({resolver,caller,project_id:f.projectId,asset_id:video.asset_id,
    fps:{num:30,den:1},frame_indices:[3,11],private_candidate_root:candidateRoot});
  const candidate=candidates[0]!;
  const scope:ProjectCoverScope={run_id:f.run.run_id,principal_id:'owner'};
  // A FIXTURE confirmation: the shape and the scope are real, the authority behind it
  // belongs to MAIN's intake/answer closure and is not claimed here.
  const confirmation:ProjectCoverConfirmation={format:'narralens.project-cover-confirmation@1',project_id:f.projectId,
    run_id:scope.run_id,principal_id:scope.principal_id,answer_ref:'answer-cover-fixture',confirmed_at:'2026-12-08T00:00:00.000Z'};
  const selection=bindProjectCoverSelection({candidates,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,confirmation,scope});
  const cover=await resolveConfirmedProjectCover({resolver,caller,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot});
  confirmed=cover;
  return {f,candidateRoot,resolver,caller,confirmation,scope,candidate,selection,cover};
}

describe('the confirmed cover in the prepared source',()=>{
  it('freezes ONE cover in the staged plan and re-proves it without a registration row',async()=>{
    const {f,cover}=await coverFixture();
    f.worker.start();
    const completed=await waitForCompletedDraft(f);
    await f.worker.close();
    // The staged plan is the single frozen fact: the verifier rebuilt it from these
    // bytes and accepted it, because the preparation job really succeeded.
    const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Record<string,unknown>;
    const frozen=readPreparedSourceCover(draft);
    expect(frozen).not.toBeNull();
    expect(frozen!.sha256).toBe(cover.sha256);
    expect(frozen!.bytes).toBe(cover.bytes);
    expect(frozen!.source_asset_id).toBe(cover.source_asset_id);
    expect(frozen!.rights_ref).toBe(cover.rights_ref);
    expect(frozen!.selection_digest).toBe(cover.selection_digest);
    expect(frozen!.relative_path).toBe(`cover/cover-${cover.sha256}.png`);
    expect(frozen!.source).toEqual({kind:'derived',label:cover.source.label,lineage:[cover.source_asset_id]});
    // The cover is NOT registered media: it has no registration row of its own, and
    // its rights ride on the registration of the asset it was derived from.
    const registered=registryFacts(f).map(asset=>asset.asset_id);
    expect(registered).toContain(cover.source_asset_id);
    expect(registered).not.toContain(frozen!.asset_id);
    expect(completed.fact.rights_digest).toBe(canonicalDigest([...registryFacts(f)].sort((a,b)=>a.asset_id<b.asset_id?-1:a.asset_id>b.asset_id?1:0)));
    // The bytes are inside the closure and the cover is a root of its own: it is
    // committed with the film, and it never becomes a scene.
    const file=completed.fact.files.find(entry=>entry.relative_path===frozen!.relative_path);
    expect(file?.sha256).toBe(cover.sha256);
    expect(file?.bytes).toBe(cover.bytes);
    expect(completed.fact.roots).toContain(frozen!.relative_path);
    const native=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as {assets:Array<{asset_id:string;path:string}>};
    expect(native.assets.map(asset=>asset.asset_id)).toContain(frozen!.asset_id);
  },120000);

  it('refuses a cover whose source rights moved, before anything is staged',async()=>{
    const {f,candidateRoot,candidate,resolver,caller,confirmation,scope,selection}=await coverFixture();
    // The compiled candidate set carries the licence of the moment it was compiled.
    // The registration that is live now says something else: the rights of the cover
    // source moved, and the cover must not be carried with a stale licence.
    const stored=JSON.parse(await readFile(join(candidateRoot,f.projectId,candidate.candidate_set_id,'covers.json'),'utf8')) as {
      covers:Array<{cover_id:string;license:{status:string;label:string;commercial_use:boolean}}>};
    const entry=stored.covers.find(value=>value.cover_id===candidate.cover_id)!;
    entry.license={status:'cleared',label:'Rights that moved after the candidate was compiled',commercial_use:true};
    const {writeFile}=await import('node:fs/promises');
    await writeFile(join(candidateRoot,f.projectId,candidate.candidate_set_id,'covers.json'),`${JSON.stringify(stored,null,2)}\n`,{mode:0o600});
    await expect(resolveConfirmedProjectCover({resolver,caller,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
      cover_id:candidate.cover_id,sha256:candidate.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot}))
      .rejects.toThrow(ProjectCoverError);
    const error=await resolveConfirmedProjectCover({resolver,caller,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
      cover_id:candidate.cover_id,sha256:candidate.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot})
      .then(()=>null,(reason:unknown)=>reason as ProjectCoverError);
    expect(error?.code).toBe('COVER_RIGHTS_DRIFTED');
  },120000);
});

/**
 * The publication of a source whose cover has no registration row.
 *
 * The adoption facts are written exactly as the production adoption writes them: the
 * real impact, the real approval, the real trusted confirmation and the real
 * transaction. The publisher and the commit are the production ones.
 */
async function publishFixture(){
  const {f,cover}=await coverFixture();
  f.worker.start();
  const completed=await waitForCompletedDraft(f);
  await f.worker.close();
  const revisions=f.host.revisions,repo=f.repo,now=new Date(),execution=f.task.request.execution;
  const prepared=new CreatedPreparedSourceStore(revisions),adoptions=new CreatedSourceAdoptionStore(revisions);
  const operations=new OperationIdempotencyStore(revisions.compose(db=>db));
  const impacts=new CreatedSourceImpactStore(revisions,new ImpactStore(revisions,operations));
  const metadata=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[0];
  const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[1];
  const graph=preparedSourceConsumerGraph(metadata,draft);
  const registry=registryFacts(f),factDigest=canonicalDigest(completed.fact);
  if(completed.fact.plan_digest===null)throw Error('Assembly must produce a native plan digest');
  const planDigestOfSource=completed.fact.plan_digest;
  const original=await computeSourceDigest({root:f.authorRoot,roots:f.app.creation.sourceFact(f.projectId,f.commit.snapshot_id)!.roots,
    engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});
  const originalFiles=[...original.manifest.files,...original.manifest.assets].map(file=>({relative_path:file.path,bytes:file.size,sha256:file.sha256}));
  const mapping=prepared.register({project_id:f.projectId,job_id:f.task.job_id,request_digest:f.task.request_digest,
    fact_digest:factDigest,execution,base_revision:1,source_digest:f.commit.source_digest,plan_sha256:planDigestOfSource,
    rights_digest:completed.fact.rights_digest,frame_count:90,fps_numerator:30,fps_denominator:1,stage_root:completed.root,
    roots:completed.fact.roots,files:completed.fact.files});
  const hashFor=(path:string)=>completed.fact.files.find(file=>file.relative_path===path)?.sha256??canonicalDigest([]);
  const plan:PreparedAdoptionPlanV1={format:'narralens.prepared-adoption-plan@1',version:1,source_kind:'created_prepared_source',
    project_id:f.projectId,base_revision:1,base_source_digest:f.commit.source_digest,control_revision:0,selection_version:0,
    materialization_id:mapping.prepared_source_id,prepared_fact_digest:factDigest,request_digest:execution.input_digest,
    producer_execution:execution,target_source_digest:completed.fact.source_digest,
    target_snapshot_id:snapshotIdFor(f.projectId,completed.fact.source_digest),roots:mapping.roots,files:mapping.files,
    // The cover has no registration row, so it has no entry of its own here: its
    // rights are the rights of the registered asset it was derived from.
    rights:registry.map(asset=>({ref_id:asset.rights_ref,artifact_version:1,sha256:asset.registration_digest})),
    consumer:{consumer_id:'native',project_id:f.projectId,run_id:execution.run_id,graph_digest:canonicalDigest(graph)},
    native_plan:{native_plan_sha256:planDigestOfSource,film_sha256:hashFor('film.html'),
      film_bytes:completed.fact.files.find(file=>file.relative_path==='film.html')!.bytes,settings_digest:hashFor('.film/settings.json'),
      subtitle_style_digest:hashFor('.film/subtitles.json'),captions_digest:hashFor(completed.fact.roots.find(root=>root.endsWith('.vtt'))??''),
      markers_digest:canonicalDigest([])},
    frame_count:90,fps_numerator:30,fps_denominator:1,affected_ranges:graph.clips.map(clip=>({start_frame:clip.start_frame,end_frame_exclusive:clip.end_frame_exclusive,clip_id:clip.clip_id})),
    locks_checked:[],engine_upstream_sha:OPENFILM_UPSTREAM_SHA,expires_at:new Date(now.getTime()+900000).toISOString()};
  const planDigest=preparedAdoptionPlanDigest(plan);
  const transactionId='txn_'+randomUUID().replaceAll('-',''),approvalId='approval_'+randomUUID().replaceAll('-','');
  const confirmationId='confirm_'+randomUUID().replaceAll('-',''),reviewId='review_'+randomUUID().replaceAll('-',''),packageId='package_'+randomUUID().replaceAll('-','');
  const impactId='imp_'+randomUUID().replaceAll('-','');
  const applyChange={meta:{idempotency_key:'cover-apply',correlation_id:'cover-root'},project_id:f.projectId,impact_id:impactId,
    approval_id:approvalId,base_revision:1,source_digest:plan.base_source_digest,execution};
  const requestDigest=canonicalDigest(applyChange);
  const impactRequestDigest=canonicalDigest({project_id:f.projectId,impact_id:impactId,execution});
  const pkg:ReviewPackage={project_id:f.projectId,run_id:execution.run_id,plan_version:1,package_id:packageId,version:1,kind:'sample',
    chapter_id:null,input_digest:execution.input_digest,output_digest:completed.fact.source_digest,
    quality_digest:canonicalDigest({fixture:'accepted review policy only'}),
    parts:(['preview','narration','subtitles','shot_summary','rights_quality'] as const).map(kind=>({kind,artifact_ref:{id:'cover-'+kind,version:1,sha256:factDigest},download_ref:null})),
    source_shot_ids:[...metadata.clip_ids],selection_reason:'Module fixture; no human review or UI claim',allowed_choices:['accept_and_adopt'],
    impact:{impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,base_revision:1,control_revision:0,
      source_digest:plan.base_source_digest,selection_version:0,plan_sha256:planDigest,target_snapshot_id:plan.target_snapshot_id,
      expires_at:plan.expires_at,state:'active',summary:'cover fixture'},
    reuse_of_package_id:null,review_url:`/workbench/projects/${f.projectId}/reviews/${reviewId}`,state:'accepted'};
  const packageDigest=canonicalDigest(pkg);
  // The real impact of this change: the immutable plan, the rights digest of the
  // registered assets, and the consumers that are affected.
  impacts.create({impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,
    target_snapshot_id:plan.target_snapshot_id,base_revision:1,source_digest:plan.base_source_digest,control_revision:0,
    engine_upstream_sha:OPENFILM_UPSTREAM_SHA,affected_ranges:plan.affected_ranges,
    affected_consumers:[{kind:'native',id:'native',action:'replace'}],locks_checked:[],rights_digest:completed.fact.rights_digest,
    native_plan_sha256:planDigest,approvals_required:['change.approve'],request_digest:impactRequestDigest,plan,now});
  revisions.beginTransaction({transaction_id:transactionId,project_id:f.projectId,kind:'edit',correlation_id:'cover-root',
    request_json:canonicalJson({operation:'agent.created_source.apply@1',input:applyChange}),request_hash:requestDigest,base_revision:1});
  await repo.transaction(tx=>{
    tx.put('artifact_version',{project_id:f.projectId,artifact_id:packageId,version:1},{project_id:f.projectId,artifact_id:packageId,version:1,kind:'chapter',schema_version:1,
      input_digest:execution.input_digest,content_digest:packageDigest,content_json:pkg,input_refs_json:[],created_at:now.toISOString()});
    tx.put('review_request',{project_id:f.projectId,run_id:execution.run_id,review_id:reviewId},{project_id:f.projectId,run_id:execution.run_id,review_id:reviewId,
      plan_version:1,run_scope_digest:execution.run_scope_digest,gate:'sample',artifact_id:packageId,artifact_version:1,input_digest:execution.input_digest,package_digest:packageDigest,state:'accepted',reuse_review_id:null,created_at:now.toISOString()});
    tx.put('trusted_confirmation',{project_id:f.projectId,run_id:execution.run_id,confirmation_id:confirmationId},{project_id:f.projectId,run_id:execution.run_id,confirmation_id:confirmationId,
      review_id:reviewId,input_digest:execution.input_digest,purpose:'change.approve',channel:'trusted_ui',authenticated_actor:'owner',session_ref:f.ui.principal.session_ref,
      action_digest:planDigest,issued_at:Math.floor(now.getTime()/1000),expires_at:Math.floor(now.getTime()/1000)+900});
    tx.put('approval',{project_id:f.projectId,run_id:execution.run_id,approval_id:approvalId},{project_id:f.projectId,run_id:execution.run_id,approval_id:approvalId,
      run_scope_digest:execution.run_scope_digest,confirmation_id:confirmationId,plan_version:1,step_id:execution.step_id,attempt:execution.attempt,
      input_digest:execution.input_digest,change_id:impactId,impact_id:impactId,base_revision:1,control_revision:0,action_digest:planDigest,facts_digest:planDigest,
      state:'active',expires_at:Math.floor(now.getTime()/1000)+900,consumed_transaction_id:null});
    tx.put('prepared_authorization',{transaction_id:transactionId},{transaction_id:transactionId,project_id:f.projectId,run_id:execution.run_id,approval_id:approvalId,facts_digest:planDigest});
    const runKey={project_id:f.projectId,run_id:execution.run_id},run=tx.get('run',runKey)!;
    tx.put('run',runKey,{...run,checkpoint_json:{...run.checkpoint_json,workflow_revision:run.checkpoint_json.workflow_revision+1,
      gates:run.checkpoint_json.gates.map(gate=>gate.kind==='sample'?{...gate,state:'accepted' as const,review_package_id:reviewId}:gate)}});
  });
  prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:packageId,package_version:1,receipt_digest:packageDigest});
  adoptions.record({transaction_id:transactionId,project_id:f.projectId,prepared_source_id:mapping.prepared_source_id,impact_id:impactId,
    approval_id:approvalId,plan_sha256:planDigest,facts_digest:planDigest,original_source_digest:plan.base_source_digest,
    target_source_digest:plan.target_source_digest,expected_snapshot_id:plan.target_snapshot_id,native_plan:plan.native_plan,
    original_closure:originalFiles,target_closure:plan.files,stage_root:completed.root,backup_token:'backup_'+transactionId,execution,now});
  for(const [from,to]of [['received','preconditions_checked'],['preconditions_checked','staged'],['staged','validated'],['validated','prepared']] as const)
    revisions.transition(transactionId,from,to);
  const publisher=new CreatedSourcePublisher({revisions,authorRoot:f.authorRoot,privateRoot:join(f.root,'publication'),
    snapshots:new SnapshotStore({snapshotsRoot:join(f.root,'snapshots')}),selection:{currentSelectionVersion:()=>0},assets:f.registry,
    tasks:f.tasks,verifier:f.verifier,stageDomainRoot:f.taskRoot});
  cleanups.push(()=>publisher.close());
  const publicationInput={project_id:f.projectId,transaction_id:transactionId,prepared_source_id:mapping.prepared_source_id,
    stage_root:completed.root,files:plan.files,original_source_digest:plan.base_source_digest,published_source_digest:plan.target_source_digest,
    target_snapshot_id:plan.target_snapshot_id};
  const proof=await publisher.publish(publicationInput);
  const input={project_id:f.projectId,transaction_id:transactionId,impact_id:impactId,approval_id:approvalId,
    prepared_source_id:mapping.prepared_source_id,execution,idempotency_key:'cover-apply',request_digest:requestDigest,publication_proof:proof};
  return {f,completed,plan,cover,publisher,input,publicationInput};
}

describe('publishing a source whose cover has no registration row',()=>{
  it('commits the cover into the snapshot and reopens it as the live author source',async()=>{
    const {f,completed,plan,cover,input}=await publishFixture();
    // The approved plan carries the cover in its closure, and carries NO rights entry
    // for it: the cover is not registered media.
    expect(plan.files.some(file=>file.relative_path===`cover/cover-${cover.sha256}.png`)).toBe(true);
    expect(plan.roots).toContain(`cover/cover-${cover.sha256}.png`);
    expect(plan.rights.map(right=>right.ref_id)).not.toContain(`rights_${cover.sha256}`);
    expect(plan.rights).toHaveLength(2);
    // The publication really happened and the commit really landed.
    const receipt=f.host.revisions.commitPreparedCreatedSource(input);
    expect(receipt).toMatchObject({project_revision:2,transaction_id:input.transaction_id,replayed:false,snapshot_id:plan.target_snapshot_id});
    expect(f.host.revisions.commitPreparedCreatedSource(input)).toEqual({...receipt,replayed:true});
    // REOPEN: the new active commit is the published source, and the cover bytes are
    // really inside it - both in the author tree and in the committed snapshot.
    const active=f.host.revisions.activeCommit(f.projectId)!;
    expect(active.revision).toBe(2);
    expect(active.snapshot_id).toBe(plan.target_snapshot_id);
    const authored=await readFile(join(f.authorRoot,'cover',`cover-${cover.sha256}.png`));
    expect(authored.length).toBe(cover.bytes);
    const snapshotSource=join(f.host.snapshots.snapshotRoot(f.projectId,plan.target_snapshot_id),'source');
    const snapshotted=await readFile(join(snapshotSource,'cover',`cover-${cover.sha256}.png`));
    expect(snapshotted.length).toBe(cover.bytes);
    // The committed source digest is the digest of the tree that carries the cover.
    const digest=await computeSourceDigest({root:f.authorRoot,roots:f.app.creation.sourceFact(f.projectId,active.snapshot_id)!.roots,
      engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});
    expect(digest.source_digest).toBe(plan.target_source_digest);
    expect(completed.fact.rights_digest).toBe(canonicalDigest([...registryFacts(f)].sort((a,b)=>a.asset_id<b.asset_id?-1:a.asset_id>b.asset_id?1:0)));
  },180000);
});
