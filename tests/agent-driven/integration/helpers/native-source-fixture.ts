import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {vendorRoot} from './created-project-fixture.js';
import {preparedDraftFixture,waitForCompletedDraft,registryFacts} from './created-draft-fixture.js';
import {canonicalDigest,canonicalJson,contentDigest} from '../../../../src/host/creative/digest.js';
import {CreatedPreparedSourceStore} from '../../../../src/host/agent-driven/created-prepared-source-store.js';
import {CreatedSourceImpactStore} from '../../../../src/host/agent-driven/created-source-impact-store.js';
import {CreatedSourceAdoptionStore} from '../../../../src/host/agent-driven/created-source-adoption-store.js';
import {CreatedSourcePublisher,preparedSourceConsumerGraph} from '../../../../src/host/agent-driven/created-source-publisher.js';
import {CreatedNativeWorkspaceService} from '../../../../src/host/agent-driven/created-native-workspace.js';
import type {NativeCacheProductionLease,NativeServingLifecyclePoint} from '../../../../src/host/agent-driven/created-native-workspace.js';
import {CreatedNativeSourceReader} from '../../../../src/host/agent-driven/created-native-source-reader.js';
import {ImpactStore} from '../../../../src/host/impact/impact-store.js';
import {OperationIdempotencyStore} from '../../../../src/host/projects/operation-idempotency-store.js';
import {computeSourceDigest} from '../../../../src/host/engine/source-digest-v1.js';
import {OPENFILM_UPSTREAM_SHA} from '../../../../src/host/engine/engine-binding-store.js';
import {preparedAdoptionPlanDigest} from '../../../../src/host/agent-driven/created-source-ports.js';
import type {PreparedAdoptionPlanV1} from '../../../../src/host/agent-driven/created-source-ports.js';
import type {CommittedSnapshotAuthority} from '../../../../src/host/agent-driven/committed-snapshot-authority.js';
import type {RetainedNativeDescriptorOps} from '../../../../src/host/agent-driven/retained-native-closure.js';
import type {NativeToolTransport} from '../../../../src/host/agent-driven/created-native-source-reader.js';
import type {NarralensHost} from '../../../../src/host/server.js';
import type {CreationApplication} from '../../../../src/host/agent-driven/creation-application.js';
import type {TrustedCallerContext} from '../../../../src/host/creative/product-repository.js';
import {nativeExpectedApprovalFromPin,nativeExpectedLibraryLoader} from '../../../../src/host/m5/openfilm-native-expected.js';
import type {NativeExpectedBinding} from '../../../../src/host/m5/openfilm-native-expected.js';
import type {ExecutionBinding,ReviewPackage,TaskPrepare} from '../../../../src/contracts/agent-driven-types.js';
import type {Storyboard} from '../../../../src/contracts/agent-driven-types.js';
import type {RevisionStore} from '../../../../src/host/projects/revision-store.js';
import type {ProductSqliteRepository} from '../../../../src/host/agent-driven/product-sqlite-repository.js';
import {snapshotIdFor} from '../../../../src/host/projects/snapshot-store.js';
import type {CreatedTaskStore} from '../../../../src/host/agent-driven/created-task-store.js';
import type {FixedWorkflowService} from '../../../../src/host/creative/fixed-workflow-service.js';
import type {LocalAssetRegistry} from '../../../../src/host/agent-driven/local-asset-registry.js';
import type {PreparedDraftVerifier} from '../../../../src/host/agent-driven/prepared-draft-verifier.js';
import type {Ref} from '../../../../src/contracts/agent-driven-types.js';
import type {TrustedAdoptionAuthority} from '../../../../src/host/creative/product-repository.js';

/** The draft fixture this native fixture is built on: the real workflow side. */
export type DraftFixture=Awaited<ReturnType<typeof preparedDraftFixture>>;

/**
 * The WORKFLOW side of the native fixture's project.
 *
 * A case that needs the review side of THIS project — a cover review along the very
 * Run that adopted the source — needs the task store, the repository, the workflow
 * service, the Run and the owner's trusted session. They are the REAL ones, not
 * copies: the review they carry is a review of this project's own adopted source.
 *
 * The draft fixture's own `close` is NOT part of this view: the native fixture's
 * `close` releases everything, and closing the draft fixture twice would release the
 * same Host twice.
 */
export interface NativeDraftAccess {
 readonly tasks:CreatedTaskStore;
 readonly repository:ProductSqliteRepository;
 readonly workflow:FixedWorkflowService;
 /** The trusted adoption authority of the workflow: the one that registers the
  *  confirmations. A second workflow over the same project has to share it, or the
  *  confirmation identities of the two would collide. */
 readonly adoption:TrustedAdoptionAuthority;
 readonly run:{readonly run_id:string;readonly scope_digest:string;readonly state:string};
 readonly closure:string;
 readonly grant:{readonly authorization_id:string};
 readonly uiCaller:TrustedCallerContext;
 readonly owner:TrustedCallerContext;
 readonly registry:LocalAssetRegistry|undefined;
 readonly verifier:PreparedDraftVerifier;
 readonly script:{readonly ref:Ref};
 readonly storyboard:{readonly ref:Ref};
 readonly projectId:string;
 readonly task:{readonly job_id:string;readonly request:TaskPrepare};
 readonly taskRoot:string;
}

/**
 * The real native-source fixture.
 *
 * It is the real chain and nothing synthetic: the real HTTP bootstrap, the real
 * registered local assets, the real SOURCE_ONLY producer (the pinned native
 * assembler), and the real controlled adoption that commits the rich source. The
 * accepted-review policy is fixture data and says so; it is not a claim that a person
 * reviewed the film.
 */
export interface NativeSourceFixture {
 /** The Host, the project and the committed commit of the rich source. */
 readonly projectId:string;
 readonly revision:number;
 readonly snapshotId:string;
 readonly sourceDigest:string;
 readonly transactionId:string;
 /** The prepared working copy and the ref the Host issued for it. */
 readonly workspace:CreatedNativeWorkspaceService;
 readonly workspaceRef:string;
 readonly workspaceRoot:string;
 readonly generation:number;
 /** The reader, with the approved 015 module and the real authority. */
 readonly reader:CreatedNativeSourceReader;
 /** The binding of one proof of this fixture. */
 readonly binding:NativeExpectedBinding;
 /** The committed source root and the working copy. */
 readonly sourceRoot:string;
 readonly authorRoot:string;
 /** The authority that issued the facts lease, for the foreign-instance cases. */
 readonly authority:CommittedSnapshotAuthority;
 /** The Host, the application and the owner the fixture drives. */
 readonly host:NarralensHost;
 readonly app:CreationApplication;
 readonly owner:TrustedCallerContext;
 /** The private root of the fixture: the tmpdir everything of it lives in. */
 readonly root:string;
 /** The production lease of the issued view.
  *
  * It is the authority to produce inside that view, and it is issued by the real
  * workspace service: a copy of it is not a lease at all. */
 productionLease():NativeCacheProductionLease;
 /** The transaction of the bootstrap commit, which has no created producer. */
 readonly bootstrapTransactionId:string;
 /** The SECOND real Run of the same project and the COMMIT it still owes, when the
  *  fixture was asked for one. The commit is the caller's own moment. */
 readonly second?:{readonly run_id:string;readonly execution:ExecutionBinding;readonly commit:()=>Promise<SecondAdoptionFacts>};
 /** The WORKFLOW side of the same project: the task store, the repository, the
  *  workflow service, the Run the native source was produced under, the owner's
  *  trusted session and the project's own artifacts.
  *
  *  A case that needs the REVIEW side of THIS project (a cover review along the very
  *  Run that adopted the source) needs these handles, and they are the real ones
  *  rather than copies. The fixture's own `close` releases everything, so a case must
  *  not close the draft fixture separately — it is not part of this view. */
 readonly draft:NativeDraftAccess;
 /** Close everything the fixture owns. */
 close():Promise<void>;
}

export interface NativeSourceFixtureOptions {
 /** Diagnostic observer before the real rich-source adoption. Grants no facts. */
 readonly beforeAdoption?:(state:{host:NarralensHost;app:CreationApplication;projectId:string})=>Promise<void>;
 /** Whether the diagnostic video's frames really differ from each other.
  *
  * The default is false: the ordinary diagnostic video is one solid colour, so two
  * positions of it are the SAME picture. A case that needs a frame to be a fact about
  * its position (a cover candidate, for example) asks for frames that differ. */
 readonly distinctVideoFrames?:boolean;
 /** A SECOND real VIDEO asset in the film, and the second shot really shows it.
  *
  * It is OPTIONAL and backward compatible: without it the fixture is exactly what it
  * always was. `shorter` makes the second shot shorter than the first one, `longer`
  * makes it longer, and `tie` makes the two exactly as long. The lengths are moved
  * between the two shots and never added: the total frame count never moves. */
 readonly secondVideoSegment?:'shorter'|'longer'|'tie';
 readonly currentHostGeneration?:()=>number;
 /** The native project id the Host issued for the working copy. */
 readonly nativeProjectId?:string;
 /** A Host-private observation of the reader's own children: the real process and the
  *  real exit of every tool the reader starts and reaps. */
 readonly childEvents?:(event:{readonly kind:'started'|'exited';readonly pid:number;readonly argument:string})=>void;
 /** The Host-private descriptor operations of the working copy's closure, so a case
  *  can observe a release that fails. */
 readonly closureOps?:RetainedNativeDescriptorOps;
 /** A Host-private injection at the transport level of the media tool. */
 readonly toolTransport?:NativeToolTransport;
 /** The Host-private descriptor operations of the PRODUCTION's own closures, so a
  *  case can make the release of a production really fail. */
 readonly productionDescriptorOps?:RetainedNativeDescriptorOps;
 /** The Host-private observation of the serving's own lifecycle: the construction
  *  points and the requests that really reached the serving. It grants nothing. */
 /** The Host-private observation of the serving's own lifecycle.
  *
  *  The points carry their read-only payload in their name: the origin the serving
  *  really listened on, and the path of the request that really reached it. The
  *  observation grants nothing: the facts are re-read after every callback. */
 readonly servingLifecycle?:(point:NativeServingLifecyclePoint)=>void;
 /** The lawful plan WITHOUT a narration: the video clip is then really heard, and
  *  the native's own heard consumer really asks it for a transcript. */
 readonly narration?:boolean;
 /** The diagnostic video carries a real audio track, so the video is really heard.
  *  It is a synthetic local diagnostic, not an authorised film and not a voice. */
 readonly videoWithAudio?:boolean;
 /** Whether the fixture ALSO makes a SECOND real Run of the same project and a
  *  SECOND real commit of it.
  *
  *  The second commit is a real adoption path all the way down: a second Run, a
  *  second assembly of the SAME registered material under a changed plan, a real
  *  publish and a real commit. It is the shape a later commit has, and it is the
  *  only way to reach the "the committed adoption moved" case with real rows. */
 readonly secondRun?:boolean;
}

export async function nativeSourceFixture(options:NativeSourceFixtureOptions={}):Promise<NativeSourceFixture>{
 // The default shape of the fixture is exactly the shape it always had: the same
 // media, the same narration and the same plan.
 const draftOptions=options.narration===false||options.videoWithAudio===true||options.distinctVideoFrames===true||options.secondRun===true||options.secondVideoSegment!==undefined?
  {narration:options.narration??true,videoWithAudio:options.videoWithAudio??false,
   ...(options.distinctVideoFrames===true?{distinctVideoFrames:true}:{}),
   // The SECOND video is OPTIONAL: without it the fixture is exactly what it was.
   ...(options.secondVideoSegment!==undefined?{secondVideoSegment:options.secondVideoSegment}:{}),
   // The second plan is a DIFFERENT plan of the SAME material: three frames move
   // from the first shot to the second one. The TOTAL frame count is untouched on
   // purpose - the narration has to cover the complete draft at 30 fps without
   // trimming (`native-draft-plan.ts`), so a longer second plan would be an
   // invalid draft rather than a second source. The moved frames make the second
   // assembly a genuinely different source, which is what the second commit is.
   ...(options.secondRun===true?{secondStoryboard:(board:Storyboard)=>({...board,
    shots:board.shots.map((shot,index)=>({...shot,duration_frames:shot.duration_frames+(index===0?-3:index===1?3:0)}))})}:{})}:undefined;
 const f=await preparedDraftFixture(undefined,draftOptions);
 const nativeProjectId=options.nativeProjectId??'native-fixture-01';
 let publisher:CreatedSourcePublisher|undefined;
 let service:CreatedNativeWorkspaceService|undefined;
 let reader:CreatedNativeSourceReader|undefined;
 let secondPublisher:CreatedSourcePublisher|undefined;
 try{
  // The real SOURCE_ONLY producer: the worker assembles the native draft with the
  // pinned upstream, from the registered assets.
  f.worker.start();
  const completed=await waitForCompletedDraft(f);
  // The worker stays alive when a SECOND real Run is asked for: the second assembly
  // is done by the same real worker, on the same real Host.
  if(options.secondRun!==true)await f.worker.close();
  if(completed.fact.plan_digest===null)throw Error('The assembly must produce a native plan digest');

  const revisions=f.host.revisions,repo=f.repo,now=new Date(),execution=f.task.request.execution;
  const prepared=new CreatedPreparedSourceStore(revisions),adoptions=new CreatedSourceAdoptionStore(revisions);
  let selection=0;
  const operations=new OperationIdempotencyStore(revisions.compose(db=>db));
  const impacts=new CreatedSourceImpactStore(revisions,new ImpactStore(revisions,operations));
  const metadata=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[0];
  const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[1];
  const graph=preparedSourceConsumerGraph(metadata,draft);
  const registry=registryFacts(f),factDigest=canonicalDigest(completed.fact);
  // The rights of the adoption plan cover EXACTLY the assets the PREPARED SOURCE
  // really holds: the producer stages only the assets it uses (a narration-less
  // plan uses no narration asset), and the publisher compares the plan's rights
  // with exactly those - a plan that claims a right of an asset the source does
  // not hold is a refusal, not a detail. A missing asset fact is refused here too:
  // a right is never invented.
  const usedAssetIds=new Set(metadata.assets.map(asset=>asset.asset_id));
  const usedAssets=registry.filter(asset=>usedAssetIds.has(asset.asset_id));
  if(usedAssets.length!==usedAssetIds.size)throw Error('The prepared source names an asset the registry does not hold');
  const original=await computeSourceDigest({root:f.authorRoot,roots:f.app.creation.sourceFact(f.projectId,f.commit.snapshot_id)!.roots,
   engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});
  const originalFiles=[...original.manifest.files,...original.manifest.assets]
   .map(file=>({relative_path:file.path,bytes:file.size,sha256:file.sha256}));
  const mapping=prepared.register({project_id:f.projectId,job_id:f.task.job_id,request_digest:f.task.request_digest,
   fact_digest:factDigest,execution,base_revision:1,source_digest:f.commit.source_digest,plan_sha256:completed.fact.plan_digest,
   rights_digest:completed.fact.rights_digest,frame_count:metadata.frame_count,fps_numerator:metadata.fps.num,
   fps_denominator:metadata.fps.den,stage_root:completed.root,roots:completed.fact.roots,files:completed.fact.files});
  const hashFor=(path:string)=>completed.fact.files.find(file=>file.relative_path===path)?.sha256??canonicalDigest([]);
  const plan:PreparedAdoptionPlanV1={format:'narralens.prepared-adoption-plan@1',version:1,source_kind:'created_prepared_source',
   project_id:f.projectId,base_revision:1,base_source_digest:f.commit.source_digest,control_revision:0,selection_version:0,
   materialization_id:mapping.prepared_source_id,prepared_fact_digest:factDigest,request_digest:execution.input_digest,
   producer_execution:execution,target_source_digest:completed.fact.source_digest,
   target_snapshot_id:(await import('../../../../src/host/projects/snapshot-store.js')).snapshotIdFor(f.projectId,completed.fact.source_digest),
   roots:mapping.roots,files:mapping.files,
   rights:[...usedAssets].sort((a,b)=>a.rights_ref<b.rights_ref?-1:a.rights_ref>b.rights_ref?1:0)
    .map(asset=>({ref_id:asset.rights_ref,artifact_version:1,sha256:asset.registration_digest})),
   consumer:{consumer_id:'native',project_id:f.projectId,run_id:execution.run_id,graph_digest:canonicalDigest(graph)},
   native_plan:{native_plan_sha256:completed.fact.plan_digest,film_sha256:hashFor('film.html'),
    film_bytes:completed.fact.files.find(file=>file.relative_path==='film.html')!.bytes,
    settings_digest:hashFor('.film/settings.json'),subtitle_style_digest:hashFor('.film/subtitles.json'),
    captions_digest:hashFor(completed.fact.roots.find(root=>root.endsWith('.vtt'))??''),markers_digest:canonicalDigest([])},
   frame_count:metadata.frame_count,fps_numerator:metadata.fps.num,fps_denominator:metadata.fps.den,
   affected_ranges:graph.clips.map(clip=>({start_frame:clip.start_frame,end_frame_exclusive:clip.end_frame_exclusive,clip_id:clip.clip_id})),
   locks_checked:[],engine_upstream_sha:OPENFILM_UPSTREAM_SHA,expires_at:new Date(now.getTime()+900000).toISOString()};
  const planDigest=preparedAdoptionPlanDigest(plan);
  const impactId='imp_'+randomUUID().replaceAll('-','');
  const transactionId='txn_'+randomUUID().replaceAll('-','');
  const approvalId='approval_'+randomUUID().replaceAll('-','');
  const confirmationId='confirm_'+randomUUID().replaceAll('-','');
  const reviewId='review_'+randomUUID().replaceAll('-','');
  const packageId='package_'+randomUUID().replaceAll('-','');
  const applyChange={meta:{idempotency_key:'native-source-fixture',correlation_id:'native-source-fixture'},project_id:f.projectId,
   impact_id:impactId,approval_id:approvalId,base_revision:1,source_digest:plan.base_source_digest,execution};
  const requestDigest=contentDigest(applyChange);
  const impactRequestDigest=canonicalDigest({project_id:f.projectId,impact_id:impactId,execution});
  const impact=impacts.create({impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,
   target_snapshot_id:plan.target_snapshot_id,base_revision:1,source_digest:plan.base_source_digest,control_revision:0,
   engine_upstream_sha:OPENFILM_UPSTREAM_SHA,affected_ranges:plan.affected_ranges,
   affected_consumers:[{kind:'native',id:'native',action:'replace'}],locks_checked:[],rights_digest:completed.fact.rights_digest,
   native_plan_sha256:planDigest,approvals_required:['change.approve'],request_digest:impactRequestDigest,plan,now});
  const pkg:ReviewPackage={project_id:f.projectId,run_id:execution.run_id,plan_version:1,package_id:packageId,version:1,kind:'sample',
   chapter_id:null,input_digest:execution.input_digest,output_digest:completed.fact.source_digest,
   quality_digest:canonicalDigest({fixture:'accepted review policy only'}),parts:(['preview','narration','subtitles','shot_summary','rights_quality'] as const)
    .map(kind=>({kind,artifact_ref:{id:'fixture-'+kind,version:1,sha256:factDigest},download_ref:null})),
   source_shot_ids:[...metadata.clip_ids],selection_reason:'Module fixture; no human review or UI claim',
   allowed_choices:['accept_and_adopt'],
   impact:{impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,base_revision:1,control_revision:0,
    source_digest:plan.base_source_digest,selection_version:0,plan_sha256:planDigest,target_snapshot_id:plan.target_snapshot_id,
    expires_at:plan.expires_at,state:'active',summary:'module fixture'},
   reuse_of_package_id:null,review_url:`/workbench/projects/${f.projectId}/reviews/${reviewId}`,state:'accepted'};
  const packageDigest=canonicalDigest(pkg),actionDigest=planDigest;
  await options.beforeAdoption?.({host:f.host,app:f.app,projectId:f.projectId});
  revisions.beginTransaction({transaction_id:transactionId,project_id:f.projectId,kind:'edit',correlation_id:'native-source-fixture',
   request_json:canonicalJson({operation:'agent.created_source.apply@1',input:applyChange}),request_hash:requestDigest,base_revision:1});
  await repo.transaction(tx=>{
   tx.put('artifact_version',{project_id:f.projectId,artifact_id:packageId,version:1},{project_id:f.projectId,artifact_id:packageId,version:1,
    kind:'chapter',schema_version:1,input_digest:execution.input_digest,content_digest:packageDigest,content_json:pkg,input_refs_json:[],created_at:now.toISOString()});
   tx.put('review_request',{project_id:f.projectId,run_id:execution.run_id,review_id:reviewId},{project_id:f.projectId,run_id:execution.run_id,review_id:reviewId,
    plan_version:1,run_scope_digest:execution.run_scope_digest,gate:'sample',artifact_id:packageId,artifact_version:1,input_digest:execution.input_digest,
    package_digest:packageDigest,state:'accepted',reuse_review_id:null,created_at:now.toISOString()});
   tx.put('trusted_confirmation',{project_id:f.projectId,run_id:execution.run_id,confirmation_id:confirmationId},{project_id:f.projectId,run_id:execution.run_id,
    confirmation_id:confirmationId,review_id:reviewId,input_digest:execution.input_digest,purpose:'change.approve',channel:'trusted_ui',
    authenticated_actor:'owner',session_ref:f.ui.principal.session_ref,action_digest:actionDigest,issued_at:Math.floor(now.getTime()/1000),
    expires_at:Math.floor(now.getTime()/1000)+900});
   tx.put('approval',{project_id:f.projectId,run_id:execution.run_id,approval_id:approvalId},{project_id:f.projectId,run_id:execution.run_id,
    approval_id:approvalId,run_scope_digest:execution.run_scope_digest,confirmation_id:confirmationId,plan_version:1,step_id:execution.step_id,
    attempt:execution.attempt,input_digest:execution.input_digest,change_id:impactId,impact_id:impactId,base_revision:1,control_revision:0,
    action_digest:actionDigest,facts_digest:planDigest,state:'active',expires_at:Math.floor(now.getTime()/1000)+900,consumed_transaction_id:null});
   tx.put('prepared_authorization',{transaction_id:transactionId},{transaction_id:transactionId,project_id:f.projectId,run_id:execution.run_id,
    approval_id:approvalId,facts_digest:planDigest});
   const runKey={project_id:f.projectId,run_id:execution.run_id},run=tx.get('run',runKey)!;
   tx.put('run',runKey,{...run,checkpoint_json:{...run.checkpoint_json,
    workflow_revision:run.checkpoint_json.workflow_revision+1,
    gates:run.checkpoint_json.gates.map(gate=>gate.kind==='sample'?{...gate,state:'accepted' as const,review_package_id:reviewId}:gate)}});
  });
  prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:packageId,package_version:1,receipt_digest:packageDigest});
  adoptions.record({transaction_id:transactionId,project_id:f.projectId,prepared_source_id:mapping.prepared_source_id,impact_id:impactId,
   approval_id:approvalId,plan_sha256:planDigest,facts_digest:planDigest,original_source_digest:plan.base_source_digest,
   target_source_digest:plan.target_source_digest,expected_snapshot_id:plan.target_snapshot_id,native_plan:plan.native_plan,
   original_closure:originalFiles,target_closure:plan.files,stage_root:completed.root,backup_token:'backup_'+transactionId,execution,now});
  for(const [from,to] of [['received','preconditions_checked'],['preconditions_checked','staged'],['staged','validated'],['validated','prepared']] as const)
   revisions.transition(transactionId,from,to);
  publisher=new CreatedSourcePublisher({revisions,authorRoot:f.authorRoot,privateRoot:join(f.root,'publication'),
   snapshots:f.host.snapshots,selection:{currentSelectionVersion:()=>selection},assets:f.registry,tasks:f.tasks,verifier:f.verifier,
   stageDomainRoot:f.taskRoot});
  const publicationInput={project_id:f.projectId,transaction_id:transactionId,prepared_source_id:mapping.prepared_source_id,
   stage_root:completed.root,files:plan.files,original_source_digest:plan.base_source_digest,
   published_source_digest:plan.target_source_digest,target_snapshot_id:plan.target_snapshot_id};
  const proof=await publisher.publish(publicationInput);
  const applied=revisions.commitPreparedCreatedSource({project_id:f.projectId,transaction_id:transactionId,impact_id:impactId,
   approval_id:approvalId,prepared_source_id:mapping.prepared_source_id,execution,idempotency_key:'native-source-fixture',
   request_digest:requestDigest,publication_proof:proof});
  // THE SECOND REAL COMMIT OF THE SAME PROJECT. It is a real Run, a real assembly of
  // the SAME registered material under a changed plan, a real publish and a real
  // commit: the committed adoption of the project really moves, and the project
  // really carries a second lineage.
  const second=options.secondRun===true?await prepareSecondAdoption({f,revisions,repo,now,
   base:{snapshot_id:applied.snapshot_id,source_digest:applied.source_digest,revision:applied.project_revision},
   onPublisher:(created)=>{secondPublisher=created;}}):undefined;

  // The working copy of the committed rich source, and the ref the Host issues for it.
  service=new CreatedNativeWorkspaceService(f.host.revisions,f.app.creation,f.app.committedSnapshots,{root:join(f.root,'native-workspaces'),
   protectedRoots:[join(f.root,'projects'),join(f.root,'snapshots'),vendorRoot],
   ...(options.productionDescriptorOps?{descriptorOps:options.productionDescriptorOps}:{}),
   ...(options.servingLifecycle?{servingLifecycle:options.servingLifecycle}:{})});
  const view=await service.prepare(f.projectId,f.owner);
  // The generation is the service's own fact of the issued view: the caller never
  // states it, and an unregistered ref is never primed.
  const workspaceRef='native-ws-'+randomUUID();
  const registration=service.registerWorkspaceRef(view,workspaceRef,{project_id:f.projectId,principal_id:'owner',
   transaction_id:applied.transaction_id,snapshot_id:view.snapshot_id,source_digest:view.source_digest,revision:view.revision,
   native_project_id:nativeProjectId});

  // The reader with the approved 015 module of this worktree.
  const library=await nativeExpectedLibraryLoader().load(nativeExpectedApprovalFromPin());
  reader=new CreatedNativeSourceReader({authority:f.app.committedSnapshots,workspaces:service,library,
   // The ONE descriptor count of this instance: the two trees of a read and the
   // production of a cache entry draw from the same budget.
   pool:service.descriptorPool,currentHostGeneration:options.currentHostGeneration??(()=>1),
   ...(options.childEvents?{childEvents:options.childEvents}:{}),
   ...(options.closureOps?{closureOps:options.closureOps}:{}),
   ...(options.toolTransport?{toolTransport:options.toolTransport}:{})});
  const binding:NativeExpectedBinding={
   project_id:f.projectId,native_project_id:nativeProjectId,revision:applied.project_revision,snapshot_id:applied.snapshot_id,
   source_digest:applied.source_digest,instance_generation:options.currentHostGeneration?.()??1,selection_version:0,
   workspace:{workspace_ref:workspaceRef,snapshot_id:view.snapshot_id,source_digest:view.source_digest,revision:view.revision},
   // Component-fixture policy only: the session liveness callback of this fixture is
   // the truth of the fixture, not a production session authority. The producer, the
   // source, the rights and the bytes stay real.
   isCurrent:()=>true,
  };
  const sourceRoot=f.host.snapshots.snapshotRoot(f.projectId,applied.snapshot_id);
  const release=async():Promise<void>=>{
   // Every owner is attempted, even when an earlier one failed, and the children are
   // settled before the roots are disposed.
   const failures=await settleAll([
    ()=>reader?.close(),
    ()=>service?.disposeAfterNative(),
    ()=>publisher?.close(),
    ()=>secondPublisher?.close(),
    ()=>f.close(),
   ]);
   if(failures.length>0){
    const failure=new Error('The native source fixture could not release everything');
    Object.defineProperty(failure,'cleanup_errors',{value:failures,enumerable:false,configurable:true});
    throw failure;
   }
  };
  return {
   projectId:f.projectId,revision:applied.project_revision,snapshotId:applied.snapshot_id,sourceDigest:applied.source_digest,
   transactionId:applied.transaction_id,workspace:service,workspaceRef,workspaceRoot:view.source_root.value,generation:registration.generation,
   reader,binding,sourceRoot:join(sourceRoot,'source'),authorRoot:f.authorRoot,authority:f.app.committedSnapshots,
   host:f.host,app:f.app,owner:f.owner,root:f.root,
   bootstrapTransactionId:f.commit.transaction_id,
   draft:{tasks:f.tasks,repository:f.repo,workflow:f.workflow,adoption:f.adoption,run:f.run,closure:f.closure,grant:f.grant,uiCaller:f.uiCaller,
    owner:f.owner,registry:f.registry,verifier:f.verifier,script:f.script,storyboard:f.storyboard,
    projectId:f.projectId,task:f.task,taskRoot:f.taskRoot},
   ...(second!==undefined?{second}:{}),
   productionLease:()=>service!.acquireCacheProductionLease(workspaceRef,{project_id:f.projectId,
    snapshot_id:view.snapshot_id,source_digest:view.source_digest,revision:view.revision,native_project_id:nativeProjectId}),
   close:release,
  };
 }catch(error){
  // A setup failure must not leave a Host, a publisher or a reader running, and it
  // must stay the primary failure with the cleanup failures attached to it.
  const failures=await settleAll([
   ()=>reader?.close(),
   ()=>service?.disposeAfterNative(),
   ()=>publisher?.close(),
   ()=>secondPublisher?.close(),
   ()=>f.close(),
  ]);
  if(failures.length>0&&typeof error==='object'&&error!==null){
   try{Object.defineProperty(error,'cleanup_errors',{value:failures,enumerable:false,configurable:true});}catch{/* the error carries what it can */}
  }
  throw error;
 }
}

/** Attempt every step, even when an earlier one failed, and keep every failure. */
async function settleAll(steps:readonly (()=>Promise<void>|void)[]):Promise<unknown[]>{
 const failures:unknown[]=[];
 for(const step of steps){try{await step();}catch(error){failures.push(error);}}
 return failures;
}

/** What the SECOND real commit of the same project proved. */
export interface SecondAdoptionFacts {
 /** The Run that produced the second adoption. */
 readonly run_id:string;
 /** The producer's own execution: the second lineage. */
 readonly execution:ExecutionBinding;
 readonly transaction_id:string;
 readonly snapshot_id:string;
 readonly source_digest:string;
 readonly revision:number;
 /** The publisher of the second commit, released with the fixture. */
 readonly publisher:CreatedSourcePublisher;
}

/**
 * The SECOND real adoption of the same project, in two phases.
 *
 * Phase one is the SECOND REAL RUN of the same project (a real `prepareRun`, a real
 * `authorizeRun`) and the SECOND REAL ASSEMBLY of the SAME registered material under a
 * changed plan (the same assets, the same bytes, the same rights — only the plan of
 * the shots changes). Phase two is the COMMIT: the real `CreatedSourcePublisher.publish`
 * and the real `commitPreparedCreatedSource`.
 *
 * The commit is a separate call on purpose: a case that needs to see the project
 * BEFORE the second commit (a cover package published against the first adoption) and
 * a case that needs to see it AFTER (the committed adoption really moved) both have to
 * be able to stand on their own side of that commit.
 *
 * Nothing here is written by hand: the second adoption is produced by the same
 * production code as the first one, and the fixture writes no `created_adopted_source_fact`
 * of its own.
 */
async function prepareSecondAdoption(input:{
 readonly f:Awaited<ReturnType<typeof preparedDraftFixture>>;
 readonly revisions:RevisionStore;
 readonly repo:ProductSqliteRepository;
 readonly now:Date;
 readonly base:{readonly snapshot_id:string;readonly source_digest:string;readonly revision:number};
 /** Where the publisher of the second commit is handed to, so the fixture can release it. */
 readonly onPublisher?:(publisher:CreatedSourcePublisher)=>void;
}):Promise<{readonly run_id:string;readonly execution:ExecutionBinding;readonly commit:()=>Promise<SecondAdoptionFacts>}>{
 const f=input.f,revisions=input.revisions,repo=input.repo,now=input.now;
 if(f.secondStoryboard===null)throw Error('The second run needs a second storyboard');
 const prepared=new CreatedPreparedSourceStore(revisions),adoptions=new CreatedSourceAdoptionStore(revisions);
 const operations=new OperationIdempotencyStore(revisions.compose(db=>db));
 const impacts=new CreatedSourceImpactStore(revisions,new ImpactStore(revisions,operations));
 // 1. THE SECOND REAL RUN of the same project.
 const secondRun=await f.workflow.prepareRun({meta:{idempotency_key:'native-source-fixture-run-2',correlation_id:'native-source-fixture-run-2'},
  project_id:f.projectId,intake_decision_id:f.decision.decision_id,template_id:'local-short-film',template_version:1,
  input_refs:[f.script.ref,f.secondStoryboard.ref],input_digest:f.closure,style_ref:f.style,content_type:'short_film'},f.owner);
 const secondGrant=await f.workflow.authorizeRun({meta:{idempotency_key:'native-source-fixture-grant-2',correlation_id:'native-source-fixture-grant-2'},
  project_id:f.projectId,run_id:secondRun.run_id,scope_digest:secondRun.scope_digest,choice:'authorize'},f.uiCaller);
 const secondExecution:ExecutionBinding={run_id:secondRun.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:f.closure,
  run_scope_digest:secondRun.scope_digest,authorization_id:secondGrant.authorization_id};
 // 2. THE SECOND REAL ASSEMBLY of the same material under a changed plan.
 const secondRequest:TaskPrepare={meta:{idempotency_key:'native-source-fixture-task-2',correlation_id:'native-source-fixture-task-2'},
  project_id:f.projectId,kind:'assemble_draft',input_refs:[f.script.ref,f.secondStoryboard.ref],snapshot_id:input.base.snapshot_id,
  base_revision:input.base.revision,source_digest:input.base.source_digest,execution:secondExecution,render_spec:null};
 const secondTask=f.tasks.reserve(secondRequest,'owner',{job_kind:'snapshot_publish',max_attempts:3}).task;
 const completed=await waitForCompletedDraft(f,secondTask.job_id);
 // THE COMMIT of the second source. It is the caller's own moment: a case may stand
 // on either side of it.
 const commit=async():Promise<SecondAdoptionFacts>=>{
 // 3. THE PLAN of the second commit: the same material, another plan.
 // The plan digest is the fact the adoption freezes; a draft without one is not
 // a fact this chain can adopt.
 const secondPlanDigest=completed.fact.plan_digest;
 if(secondPlanDigest===null)throw Error('The second assembly must produce a native plan digest');
 const metadata=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[0];
 const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Parameters<typeof preparedSourceConsumerGraph>[1];
 const graph=preparedSourceConsumerGraph(metadata,draft);
 const registry=registryFacts(f),factDigest=canonicalDigest(completed.fact);
 const usedAssetIds=new Set(metadata.assets.map(asset=>asset.asset_id));
 const usedAssets=registry.filter(asset=>usedAssetIds.has(asset.asset_id));
 if(usedAssets.length!==usedAssetIds.size)throw Error('The prepared source names an asset the registry does not hold');
 // The ORIGINAL of the second commit is the source the first commit really made: the
 // author root really holds it, because the publisher moved it there.
 const original=await computeSourceDigest({root:f.authorRoot,roots:f.app.creation.sourceFact(f.projectId,input.base.snapshot_id)!.roots,
  engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});
 if(original.source_digest!==input.base.source_digest)throw Error('The author root does not hold the committed source');
 const originalFiles=[...original.manifest.files,...original.manifest.assets]
  .map(file=>({relative_path:file.path,bytes:file.size,sha256:file.sha256}));
 const mapping=prepared.register({project_id:f.projectId,job_id:secondTask.job_id,request_digest:secondTask.request_digest,
  fact_digest:factDigest,execution:secondExecution,base_revision:input.base.revision,source_digest:input.base.source_digest,
  plan_sha256:secondPlanDigest,rights_digest:completed.fact.rights_digest,frame_count:metadata.frame_count,
  fps_numerator:metadata.fps.num,fps_denominator:metadata.fps.den,stage_root:completed.root,roots:completed.fact.roots,files:completed.fact.files});
 const hashFor=(path:string)=>completed.fact.files.find(file=>file.relative_path===path)?.sha256??canonicalDigest([]);
 const plan:PreparedAdoptionPlanV1={format:'narralens.prepared-adoption-plan@1',version:1,source_kind:'created_prepared_source',
  project_id:f.projectId,base_revision:input.base.revision,base_source_digest:input.base.source_digest,control_revision:0,selection_version:0,
  materialization_id:mapping.prepared_source_id,prepared_fact_digest:factDigest,request_digest:secondExecution.input_digest,
  producer_execution:secondExecution,target_source_digest:completed.fact.source_digest,
  target_snapshot_id:snapshotIdFor(f.projectId,completed.fact.source_digest),
  roots:mapping.roots,files:mapping.files,
  rights:[...usedAssets].sort((a,b)=>a.rights_ref<b.rights_ref?-1:a.rights_ref>b.rights_ref?1:0)
   .map(asset=>({ref_id:asset.rights_ref,artifact_version:1,sha256:asset.registration_digest})),
  consumer:{consumer_id:'native',project_id:f.projectId,run_id:secondExecution.run_id,graph_digest:canonicalDigest(graph)},
  native_plan:{native_plan_sha256:secondPlanDigest,film_sha256:hashFor('film.html'),
   film_bytes:completed.fact.files.find(file=>file.relative_path==='film.html')!.bytes,
   settings_digest:hashFor('.film/settings.json'),subtitle_style_digest:hashFor('.film/subtitles.json'),
   captions_digest:hashFor(completed.fact.roots.find(root=>root.endsWith('.vtt'))??''),markers_digest:canonicalDigest([])},
  frame_count:metadata.frame_count,fps_numerator:metadata.fps.num,fps_denominator:metadata.fps.den,
  affected_ranges:graph.clips.map(clip=>({start_frame:clip.start_frame,end_frame_exclusive:clip.end_frame_exclusive,clip_id:clip.clip_id})),
  locks_checked:[],engine_upstream_sha:OPENFILM_UPSTREAM_SHA,expires_at:new Date(now.getTime()+900000).toISOString()};
 const planDigest=preparedAdoptionPlanDigest(plan);
 const impactId='imp_'+randomUUID().replaceAll('-',''),transactionId='txn_'+randomUUID().replaceAll('-','');
 const approvalId='approval_'+randomUUID().replaceAll('-',''),confirmationId='confirm_'+randomUUID().replaceAll('-','');
 const reviewId='review_'+randomUUID().replaceAll('-',''),packageId='package_'+randomUUID().replaceAll('-','');
 const applyChange={meta:{idempotency_key:'native-source-fixture-2',correlation_id:'native-source-fixture-2'},project_id:f.projectId,
  impact_id:impactId,approval_id:approvalId,base_revision:input.base.revision,source_digest:plan.base_source_digest,execution:secondExecution};
 const requestDigest=contentDigest(applyChange);
 const impactRequestDigest=canonicalDigest({project_id:f.projectId,impact_id:impactId,execution:secondExecution});
 const impact=impacts.create({impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,
  target_snapshot_id:plan.target_snapshot_id,base_revision:input.base.revision,source_digest:plan.base_source_digest,control_revision:0,
  engine_upstream_sha:OPENFILM_UPSTREAM_SHA,affected_ranges:plan.affected_ranges,
  affected_consumers:[{kind:'native',id:'native',action:'replace'}],locks_checked:[],rights_digest:completed.fact.rights_digest,
  native_plan_sha256:planDigest,approvals_required:['change.approve'],request_digest:impactRequestDigest,plan,now});
 const pkg:ReviewPackage={project_id:f.projectId,run_id:secondExecution.run_id,plan_version:1,package_id:packageId,version:1,kind:'sample',
  chapter_id:null,input_digest:secondExecution.input_digest,output_digest:completed.fact.source_digest,
  quality_digest:canonicalDigest({fixture:'accepted review policy only'}),
  parts:(['preview','narration','subtitles','shot_summary','rights_quality'] as const)
   .map(kind=>({kind,artifact_ref:{id:'fixture-'+kind,version:1,sha256:factDigest},download_ref:null})),
  source_shot_ids:[...metadata.clip_ids],selection_reason:'Module fixture; no human review or UI claim',
  allowed_choices:['accept_and_adopt'],
  impact:{impact_id:impactId,project_id:f.projectId,materialization_id:mapping.prepared_source_id,base_revision:input.base.revision,control_revision:0,
   source_digest:plan.base_source_digest,selection_version:0,plan_sha256:planDigest,target_snapshot_id:plan.target_snapshot_id,
   expires_at:plan.expires_at,state:'active',summary:'module fixture'},
  reuse_of_package_id:null,review_url:`/workbench/projects/${f.projectId}/reviews/${reviewId}`,state:'accepted'};
 const packageDigest=canonicalDigest(pkg);
 revisions.beginTransaction({transaction_id:transactionId,project_id:f.projectId,kind:'edit',correlation_id:'native-source-fixture-2',
  request_json:canonicalJson({operation:'agent.created_source.apply@1',input:applyChange}),request_hash:requestDigest,base_revision:input.base.revision});
 await repo.transaction(tx=>{
  tx.put('artifact_version',{project_id:f.projectId,artifact_id:packageId,version:1},{project_id:f.projectId,artifact_id:packageId,version:1,
   kind:'chapter',schema_version:1,input_digest:secondExecution.input_digest,content_digest:packageDigest,content_json:pkg,input_refs_json:[],created_at:now.toISOString()});
  tx.put('review_request',{project_id:f.projectId,run_id:secondExecution.run_id,review_id:reviewId},{project_id:f.projectId,run_id:secondExecution.run_id,review_id:reviewId,
   plan_version:1,run_scope_digest:secondExecution.run_scope_digest,gate:'sample',artifact_id:packageId,artifact_version:1,input_digest:secondExecution.input_digest,
   package_digest:packageDigest,state:'accepted',reuse_review_id:null,created_at:now.toISOString()});
  tx.put('trusted_confirmation',{project_id:f.projectId,run_id:secondExecution.run_id,confirmation_id:confirmationId},{project_id:f.projectId,run_id:secondExecution.run_id,
   confirmation_id:confirmationId,review_id:reviewId,input_digest:secondExecution.input_digest,purpose:'change.approve',channel:'trusted_ui',
   authenticated_actor:'owner',session_ref:f.ui.principal.session_ref,action_digest:planDigest,issued_at:Math.floor(now.getTime()/1000),
   expires_at:Math.floor(now.getTime()/1000)+900});
  tx.put('approval',{project_id:f.projectId,run_id:secondExecution.run_id,approval_id:approvalId},{project_id:f.projectId,run_id:secondExecution.run_id,
   approval_id:approvalId,run_scope_digest:secondExecution.run_scope_digest,confirmation_id:confirmationId,plan_version:1,step_id:secondExecution.step_id,
   attempt:secondExecution.attempt,input_digest:secondExecution.input_digest,change_id:impactId,impact_id:impactId,base_revision:input.base.revision,control_revision:0,
   action_digest:planDigest,facts_digest:planDigest,state:'active',expires_at:Math.floor(now.getTime()/1000)+900,consumed_transaction_id:null});
  tx.put('prepared_authorization',{transaction_id:transactionId},{transaction_id:transactionId,project_id:f.projectId,run_id:secondExecution.run_id,
   approval_id:approvalId,facts_digest:planDigest});
  const runKey={project_id:f.projectId,run_id:secondExecution.run_id},run=tx.get('run',runKey)!;
  tx.put('run',runKey,{...run,checkpoint_json:{...run.checkpoint_json,
   workflow_revision:run.checkpoint_json.workflow_revision+1,
   gates:run.checkpoint_json.gates.map(gate=>gate.kind==='sample'?{...gate,state:'accepted' as const,review_package_id:reviewId}:gate)}});
 });
 prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:packageId,package_version:1,receipt_digest:packageDigest});
 adoptions.record({transaction_id:transactionId,project_id:f.projectId,prepared_source_id:mapping.prepared_source_id,impact_id:impactId,
  approval_id:approvalId,plan_sha256:planDigest,facts_digest:planDigest,original_source_digest:plan.base_source_digest,
  target_source_digest:plan.target_source_digest,expected_snapshot_id:plan.target_snapshot_id,native_plan:plan.native_plan,
  original_closure:originalFiles,target_closure:plan.files,stage_root:completed.root,backup_token:'backup_'+transactionId,execution:secondExecution,now});
 for(const [from,to] of [['received','preconditions_checked'],['preconditions_checked','staged'],['staged','validated'],['validated','prepared']] as const)
  revisions.transition(transactionId,from,to);
 // 4. THE REAL PUBLISH AND THE REAL COMMIT of the second source.
 const publisher=new CreatedSourcePublisher({revisions,authorRoot:f.authorRoot,privateRoot:join(f.root,'publication-2'),
  snapshots:f.host.snapshots,selection:{currentSelectionVersion:()=>0},assets:f.registry,tasks:f.tasks,verifier:f.verifier,stageDomainRoot:f.taskRoot});
 input.onPublisher?.(publisher);
 const proof=await publisher.publish({project_id:f.projectId,transaction_id:transactionId,prepared_source_id:mapping.prepared_source_id,
  stage_root:completed.root,files:plan.files,original_source_digest:plan.base_source_digest,
  published_source_digest:plan.target_source_digest,target_snapshot_id:plan.target_snapshot_id});
 const applied=revisions.commitPreparedCreatedSource({project_id:f.projectId,transaction_id:transactionId,impact_id:impactId,
  approval_id:approvalId,prepared_source_id:mapping.prepared_source_id,execution:secondExecution,idempotency_key:'native-source-fixture-2',
  request_digest:requestDigest,publication_proof:proof});
 return {run_id:secondExecution.run_id,execution:secondExecution,transaction_id:applied.transaction_id,snapshot_id:applied.snapshot_id,
  source_digest:applied.source_digest,revision:applied.project_revision,publisher};
 };
 return {run_id:secondExecution.run_id,execution:secondExecution,commit};
}
