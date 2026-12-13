import {afterEach,describe,expect,it} from 'vitest';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {preparedDraftFixture,waitForCompletedDraft,registryFacts} from '../integration/helpers/created-draft-fixture.js';
import {canonicalDigest,canonicalJson} from '../../../src/host/creative/digest.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {
  ProjectCoverError,
  bindProjectCoverSelection,
  produceProjectCoverCandidates,
  resolveConfirmedProjectCover,
  type ConfirmedProjectCover,
  type ProjectCoverConfirmation,
  type ProjectCoverResolver,
  type ProjectCoverScope,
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
import {CommittedSnapshotAuthority} from '../../../src/host/agent-driven/committed-snapshot-authority.js';
import {buildSupplementChecks} from '../../../src/host/render/render-snapshot.js';
import {runQualityControl} from '../../../src/host/delivery/qc.js';
import {renderSpec,runnerOf} from './support.js';
import type {SnapshotClosure,SnapshotRightsFact} from '../../../src/host/render/ports.js';
import type {NativeDraftCover} from '../../../src/host/render/assembly-ports.js';
import type {ReviewPackage} from '../../../src/contracts/agent-driven-types.js';

/**
 * The rights facts of a snapshot are read as plain strings, because they come from a
 * plan that is stored as data. The closure wants the closed set of statuses. So the
 * fixture narrows them the only honest way: a status this build does not know is a
 * fact it must not paper over, and the fixture refuses to build a closure out of it.
 */
function narrowRightsFact(fact:{readonly asset_id:string;readonly status:string;readonly commercial_use:boolean;readonly ref:string}):SnapshotRightsFact{
  if(fact.status!=='cleared'&&fact.status!=='restricted'&&fact.status!=='unknown'){
    throw new Error(`the snapshot carries a rights status this build does not know: ${fact.status}`);
  }
  return {asset_id:fact.asset_id,status:fact.status as SnapshotRightsFact['status'],commercial_use:fact.commercial_use,ref:fact.ref};
}

/**
 * THE FORMAL READ-BACK OF A COMMITTED COVER (NL010_COVER_PREPARED_INDEPENDENT_REVIEW §1-§2).
 *
 * Two identifiers of the same cover exist and must never be confused:
 *
 * - the CANDIDATE identity `cover_id` is derived from the project, the source asset,
 *   the frame and the PNG digest (`cover-candidate-media.ts`); it is the identity of
 *   the SELECTION, and it is what the frozen selection names;
 * - the TREE identity `asset_id` / `relative_path` is derived from the PNG digest
 *   alone (`native-draft-plan.ts`); it is the name the cover takes inside the native
 *   tree and the file the committed snapshot must carry.
 *
 * The independent review found that the committed snapshot authority demanded the two
 * to be EQUAL and demanded the candidate id to be the PNG digest truncation, so every
 * normally compiled cover raised `REVISION_CONFLICT` on its formal read-back.
 *
 * What this file proves, against real production code and real bytes:
 *
 * - a really compiled candidate (two genuinely different identifiers) is prepared,
 *   published and COMMITTED IN ONE TRANSACTION, and a NEWLY OPENED authority instance
 *   reads the cover back with the FULL selection identity;
 * - a source identity that moved in the private cache is refused at the stage where
 *   the cached set's OWN derived identity is checked (the candidate id and the set
 *   id are derived from the source identity, so a moved source is a set that was
 *   never compiled), before the live registry is read and without moving a fact;
 * - a source digest that moved in the private cache is refused at the same stage;
 * - a registration that is live now but names other bytes is refused at the RESOLVE
 *   stage;
 * - a legal candidate set whose confirmation was given in another scope, or whose
 *   confirmation is another confirmation, is refused by the selection guard.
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
const vendorRoot='/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';
const cleanups:Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});

type Fixture=Awaited<ReturnType<typeof preparedDraftFixture>>;

/** The confirmed cover, as the processor's port hands it to the assembler. */
function nativeCover(cover:ConfirmedProjectCover):NativeDraftCover{
  return {project_id:cover.project_id,cover_id:cover.cover_id,candidate_set_id:cover.candidate_set_id,
    source_asset_id:cover.source_asset_id,absolute_path:cover.absolute_path,sha256:cover.sha256,bytes:cover.bytes,
    width:cover.width,height:cover.height,source:cover.source,license:cover.license,rights_ref:cover.rights_ref,
    selection_digest:cover.selection_digest};
}

interface CoverFixture{
  readonly f:Fixture;
  readonly candidateRoot:string;
  readonly resolver:ProjectCoverResolver;
  readonly caller:ReturnType<typeof createTrustedCallerContext>;
  readonly confirmation:ProjectCoverConfirmation;
  readonly scope:ProjectCoverScope;
  readonly selection:Awaited<ReturnType<typeof bindProjectCoverSelection>>;
  readonly cover:ConfirmedProjectCover;
}

/**
 * One project with ONE confirmed cover, really compiled out of the registered video.
 *
 * The candidates are real frames of a real file, the selection is really bound to a
 * candidate set and to a confirmation of the project's own Run scope, and the confirmed
 * cover is really resolved through the registry.
 */
async function coverFixture():Promise<CoverFixture>{
  let confirmed:ConfirmedProjectCover|null=null;
  const f=await preparedDraftFixture(undefined,{cover:async()=>confirmed?nativeCover(confirmed):null,distinctVideoFrames:true});
  cleanups.push(f.close);
  const caller=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:'cover-authority-fixture'});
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
    run_id:scope.run_id,principal_id:scope.principal_id,answer_ref:'answer-cover-authority-fixture',confirmed_at:'2026-12-08T00:00:00.000Z'};
  const selection=bindProjectCoverSelection({candidates,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,confirmation,scope});
  const cover=await resolveConfirmedProjectCover({resolver,caller,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot});
  confirmed=cover;
  return {f,candidateRoot,resolver,caller,confirmation,scope,selection,cover};
}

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
  const applyChange={meta:{idempotency_key:'cover-authority-apply',correlation_id:'cover-authority-root'},project_id:f.projectId,impact_id:impactId,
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
  impacts.create({impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,
    target_snapshot_id:plan.target_snapshot_id,base_revision:1,source_digest:plan.base_source_digest,control_revision:0,
    engine_upstream_sha:OPENFILM_UPSTREAM_SHA,affected_ranges:plan.affected_ranges,
    affected_consumers:[{kind:'native',id:'native',action:'replace'}],locks_checked:[],rights_digest:completed.fact.rights_digest,
    native_plan_sha256:planDigest,approvals_required:['change.approve'],request_digest:impactRequestDigest,plan,now});
  revisions.beginTransaction({transaction_id:transactionId,project_id:f.projectId,kind:'edit',correlation_id:'cover-authority-root',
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
  for(const [from,to]of[['received','preconditions_checked'],['preconditions_checked','staged'],['staged','validated'],['validated','prepared']] as const)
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
    prepared_source_id:mapping.prepared_source_id,execution,idempotency_key:'cover-authority-apply',request_digest:requestDigest,publication_proof:proof};
  return {f,completed,plan,cover,publisher,input,transactionId};
}

describe('the formal read-back of a committed cover',()=>{
  it('reads the cover of a committed snapshot back with its full selection identity',async()=>{
    const {f,cover,plan,input,transactionId}=await publishFixture();
    // The commit really landed, in ONE transaction, and the snapshot really carries
    // the cover bytes.
    const receipt=f.host.revisions.commitPreparedCreatedSource(input);
    expect(receipt).toMatchObject({project_revision:2,transaction_id:transactionId,replayed:false,snapshot_id:plan.target_snapshot_id});
    // A NEWLY OPENED authority instance over the same revisions, snapshots and
    // creation store: this instance issued no lease before and knows nothing.
    const authority=new CommittedSnapshotAuthority(f.host.revisions,f.host.snapshots,f.app.creation,vendorRoot);
    const lease=await authority.acquireNativeFacts(f.projectId,transactionId,'owner');
    try{
      const facts=lease.facts;
      // The cover is there, and it carries BOTH identities, each in its own role.
      expect(facts.cover).not.toBeNull();
      expect(facts.cover!.cover_id).toBe(cover.cover_id);
      expect(facts.cover!.asset_id).toBe(`cover-${cover.sha256.slice(0,32)}`);
      expect(facts.cover!.source_asset_id).toBe(cover.source_asset_id);
      expect(facts.cover!.candidate_set_id).toBe(cover.candidate_set_id);
      expect(facts.cover!.selection_digest).toBe(cover.selection_digest);
      expect(facts.cover!.sha256).toBe(cover.sha256);
      expect(facts.cover!.relative_path).toBe(`cover/cover-${cover.sha256}.png`);
      // The two identifiers are genuinely DIFFERENT derivations. This is the case the
      // independent review found: the old rule demanded they be equal, and demanded
      // the candidate id be the PNG digest truncation, so this real cover could never
      // be read back.
      expect(facts.cover!.cover_id).not.toBe(facts.cover!.asset_id);
      expect(facts.cover!.cover_id).not.toBe(`cover-${cover.sha256.slice(0,32)}`);
      // The cover bytes are in the committed tree, and the entry says what it is.
      const entry=facts.entries.find(row=>row.relative_path===facts.cover!.relative_path);
      expect(entry?.sha256).toBe(cover.sha256);
      expect(entry?.bytes).toBe(cover.bytes);
      expect(entry?.role).toBe('cover');
      // THE COVER TRAVELS WITH THE DELIVERY. It is a SUPPLEMENT of the closure, so
      // the package selects it, the manifest names it, and the person who receives
      // the package can download it. It is NOT a mandatory supplement: a source
      // without a cover is an ordinary source.
      expect(entry?.kind).toBe('supplement');
      // The rule is ADDITIVE. It classifies ONE file and touches nothing else:
      // exactly one entry is the cover, and every other supplement keeps the
      // classification it always had.
      expect(facts.entries.filter(row=>row.role==='cover').map(row=>row.relative_path)).toEqual([facts.cover!.relative_path]);
      for(const row of facts.entries){
        if(row.relative_path===facts.cover!.relative_path)continue;
        if(row.kind==='supplement')expect(['subtitles','rights']).toContain(row.role);
      }
      // The film's own document, the media and the fonts keep their own kinds: the
      // cover rule did not turn a scene into a supplement.
      expect(facts.entries.find(row=>row.relative_path==='film.html')?.kind).toBe('native_source');
      // The `rights_ref` semantics are untouched: the cover still names the rights
      // fact of its own row, which is the rights chain it inherited from the
      // registered asset it was derived from.
      expect(entry?.rights_ref).toBe(facts.cover!.asset_id);
      expect(facts.rights.some(fact=>fact.asset_id===facts.cover!.asset_id)).toBe(true);
      // The real production selection of the package's supplements picks the cover
      // up, and the bytes it reads are the bytes that were committed.
      const closure:SnapshotClosure={
        project_id:facts.project_id,snapshot_id:facts.snapshot_id,source_digest:facts.source_digest,
        project_revision:facts.project_revision,expected_frames:facts.geometry.frame_count,
        expected_duration_seconds:facts.geometry.frame_count*facts.geometry.fps.den/facts.geometry.fps.num,
        native_root:facts.native_root,native_entry:'film.html',entries:facts.entries,rights:facts.rights.map(narrowRightsFact)};
      const checks=await buildSupplementChecks(closure,facts.native_root);
      const coverCheck=checks.find(check=>check.role==='cover');
      expect(coverCheck?.sha256).toBe(cover.sha256);
      expect(coverCheck?.bytes).toBe(cover.bytes);
      expect(coverCheck?.actual_sha256).toBe(cover.sha256);
      expect(coverCheck?.actual_bytes).toBe(cover.bytes);
      // The cover is IN the collection the package takes, and the quality control
      // judges that very collection: a cover that travels with the package is a
      // cover that PASSES, and only a delivery that carries no cover at all is
      // `not_applicable`.
      const judged=await runQualityControl({media_path:'/tmp/does-not-need-to-exist.mp4',
        delivery_id:'d_0123456789abcdef0123456789abcdef',render_spec:renderSpec(),supplements:checks,
        required_supplements:[],expected_frames:60,expected_duration_seconds:2,runner:runnerOf({}),timeout_ms:1000,signal:undefined});
      expect(judged.items.find(item=>item.id==='cover')?.status).toBe('pass');
      const withoutCover=await runQualityControl({media_path:'/tmp/does-not-need-to-exist.mp4',
        delivery_id:'d_0123456789abcdef0123456789abcdef',render_spec:renderSpec(),
        supplements:checks.filter(check=>check.role!=='cover'),required_supplements:[],expected_frames:60,
        expected_duration_seconds:2,runner:runnerOf({}),timeout_ms:1000,signal:undefined});
      expect(withoutCover.items.find(item=>item.id==='cover')?.status).toBe('not_applicable');
    }finally{lease.release();}
  },180000);
});

/**
 * The durable product rows a refusal must not move.
 *
 * The cover path reads facts and refuses; it never writes. A refusal that changed a
 * row would be a different fact from the one this file claims.
 */
function productRows(f:Fixture):Record<string,number>{
  return f.host.revisions.compose((db)=>{
    const count=(table:string)=>Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n??0);
    return {
      artifact_version:count('cp_a0_artifact_version'),
      review_request:count('cp_a0_review_request'),
      content_decision:count('cp_a0_content_decision'),
      trusted_confirmation:count('cp_a0_trusted_confirmation'),
      run:count('cp_a0_run'),
    };
  });
}

describe('a cover whose source identity moved',()=>{
  it('refuses it at the stage where the identity is read',async()=>{
    const {f,candidateRoot,resolver,caller,confirmation,scope,selection,cover}=await coverFixture();
    const stored=JSON.parse(await readFile(join(candidateRoot,f.projectId,cover.candidate_set_id,'covers.json'),'utf8')) as {
      asset_id:string;source_sha256:string;covers:Array<{cover_id:string;asset_id:string}>};
    const write=async()=>{await writeFile(join(candidateRoot,f.projectId,cover.candidate_set_id,'covers.json'),`${JSON.stringify(stored,null,2)}\n`,{mode:0o600});};
    // Every live read of the registry is counted: a refusal that happens BEFORE the
    // live source is consulted cannot have moved the live source.
    let liveReads=0;
    const counting:ProjectCoverResolver={resolve:async(project,assetId,who)=>{liveReads+=1;return resolver.resolve(project,assetId,who);}};
    const resolveNow=async()=>resolveConfirmedProjectCover({resolver:counting,caller,project_id:f.projectId,candidate_set_id:cover.candidate_set_id,
      cover_id:cover.cover_id,sha256:cover.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot})
      .then(()=>null,(reason:unknown)=>reason as ProjectCoverError);
    const original={asset_id:stored.asset_id,source_sha256:stored.source_sha256};
    // The facts a refusal must leave exactly as they are.
    const selectionBefore=structuredClone(selection);
    const bytesBefore=await readFile(cover.absolute_path);
    const rowsBefore=productRows(f);
    const unchanged=async()=>{
      expect(selection).toEqual(selectionBefore);
      expect(productRows(f)).toEqual(rowsBefore);
      expect(await readFile(cover.absolute_path)).toEqual(bytesBefore);
    };

    // (a) The SOURCE ID of the cache moved: the set still names its own covers, but
    // the source it was compiled from is now another asset.
    //
    // The identity of a candidate is DERIVED from the project, the source asset, the
    // frame and the bytes, and the identity of the SET is derived from the project,
    // the source asset, the source bytes and the frame positions. A cached set whose
    // source identity moved is therefore no longer the set that was compiled, and
    // the EARLIER guard is the one that says so: the set is refused as "not usable"
    // before the selection is even looked at, and before the live registry is read.
    stored.asset_id='asset_of_another_source';
    for(const entry of stored.covers)entry.asset_id='asset_of_another_source';
    await write();
    const movedId=await resolveNow();
    expect(movedId?.code).toBe('COVER_CANDIDATE_INVALID');
    expect(movedId?.message).toContain('The cover candidate set is not usable.');
    expect(liveReads).toBe(0);
    await unchanged();
    // The frozen selection is untouched: it still names the source it was bound to.
    expect(selection.source_asset_id).toBe(original.asset_id);

    // (b) The SOURCE DIGEST of the cache moved: same asset id, other bytes.
    stored.asset_id=original.asset_id;stored.source_sha256='d'.repeat(64);
    for(const entry of stored.covers)entry.asset_id=original.asset_id;
    await write();
    const movedSha=await resolveNow();
    expect(movedSha?.code).toBe('COVER_CANDIDATE_INVALID');
    expect(movedSha?.message).toContain('The cover candidate set is not usable.');
    expect(liveReads).toBe(0);
    await unchanged();

    // (c) The registration that is live NOW names other bytes under the very same
    // asset id: the cache is intact and the source moved after the selection.
    stored.source_sha256=original.source_sha256;
    await write();
    const drifted:ProjectCoverResolver={resolve:async(project,assetId,who)=>{
      liveReads+=1;
      const resolved=await resolver.resolve(project,assetId,who);
      return {absolute_path:resolved.absolute_path,asset:{...resolved.asset,sha256:'e'.repeat(64)}};
    }};
    const live=await resolveConfirmedProjectCover({resolver:drifted,caller,project_id:f.projectId,candidate_set_id:cover.candidate_set_id,
      cover_id:cover.cover_id,sha256:cover.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot})
      .then(()=>null,(reason:unknown)=>reason as ProjectCoverError);
    expect(live?.code).toBe('COVER_RIGHTS_DRIFTED');
    expect(live?.message).toContain('registered source bytes');
    expect(liveReads).toBe(1);
    await unchanged();
  },180000);
});

describe('a legal candidate that was not confirmed',()=>{
  it('refuses it at the selection guard',async()=>{
    const {f,candidateRoot,resolver,caller,confirmation,scope,selection,cover}=await coverFixture();
    let liveReads=0;
    const counting:ProjectCoverResolver={resolve:async(project,assetId,who)=>{liveReads+=1;return resolver.resolve(project,assetId,who);}};
    const resolveNow=async(scopeOverride:ProjectCoverScope,confirmationOverride:ProjectCoverConfirmation)=>
      resolveConfirmedProjectCover({resolver:counting,caller,project_id:f.projectId,candidate_set_id:cover.candidate_set_id,
        cover_id:cover.cover_id,sha256:cover.sha256,selection,confirmation:confirmationOverride,scope:scopeOverride,private_candidate_root:candidateRoot})
        .then(()=>null,(reason:unknown)=>reason as ProjectCoverError);

    // (d1) The candidates are legal and the bytes are the recorded ones, but the
    // confirmation was given in another scope: the OLD selection guard is the one
    // that refuses it, and it refuses before the live registry is read.
    const otherScope:ProjectCoverScope={run_id:'run_of_another_scope',principal_id:scope.principal_id};
    const unconfirmed=await resolveNow(otherScope,confirmation);
    expect(unconfirmed?.code).toBe('COVER_SELECTION_UNCONFIRMED');
    expect(unconfirmed?.message).toContain('not confirmed for this scope');
    expect(liveReads).toBe(0);

    // (d2) Same scope, another confirmation: the selection is not the one that was
    // confirmed.
    const otherConfirmation:ProjectCoverConfirmation={...confirmation,answer_ref:'answer-of-another-closure'};
    const mismatched=await resolveNow(scope,otherConfirmation);
    expect(mismatched?.code).toBe('COVER_SELECTION_UNCONFIRMED');
    expect(mismatched?.message).toContain('not the one that was confirmed');
    expect(liveReads).toBe(0);
  },180000);
});
