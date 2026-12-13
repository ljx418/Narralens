import {dirname,join} from 'node:path';
import {openDeliveryMedia} from '../delivery/download.js';
import {DeliveryAuthorisationUnavailable,type DeliveryAuthorisation} from '../delivery/delivery-attachment.js';
import {computeRenderConfigDigest} from '../render/render-profile.js';
import {RENDER_PIN} from '../render/upstream-pin.js';
import type { Delivery, RenderSpec } from '../../contracts/agent-driven-types.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import type { NarralensHost } from '../server.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import { canonicalDigest } from '../creative/digest.js';
import {renderTimeoutForTemplate} from '../creative/research-execution-budget.js';
import { registeredExecutionPlanMatches } from '../creative/execution-profile.js';
import { guardExecution, readGuardFacts } from '../creative/execution-guard.js';
import { createTrustedCallerContext, ProductError } from '../creative/trusted-context.js';
import { SnapshotRenderService } from '../render/render-snapshot.js';
import { NativeRenderer } from '../render/native-renderer.js';
import { realMediaToolRunner, type MediaToolRunner } from '../delivery/qc.js';
import { observeCacheProcessIdentity } from '../../adapters/openfilm/cache-process-supervisor.js';
import { CreatedRenderSettlement, type RenderSettlementOutcome } from './created-render-settlement.js';
import type { DeliveryCommitRequest } from '../render/ports.js';
import { PublishedPackageStore } from '../delivery/published-package-store.js';
import { deliveryTitleFactForExecution, type DeliveryTitleFact } from '../delivery/delivery-title-binding.js';
import { buildDelivery } from '../delivery/manifest.js';
import type { CreatedTaskStore,TaskReservation,TaskLease,RenderedTaskFact,TaskTransactionDb } from './created-task-store.js';
import { renderedDeliveryFact } from './created-task-store.js';
import type { CreatedTaskGate } from './created-task-gate.js';
import type { ProductSqliteRepository } from './product-sqlite-repository.js';
import type { CreativeProjectAuthority } from './creative-project-authority.js';
import type { CommittedSnapshotAuthority } from './committed-snapshot-authority.js';
import type { CreatedTaskProcessor } from './created-task-worker.js';

interface Options {host:NarralensHost;tasks:CreatedTaskStore;gate:CreatedTaskGate;repository:ProductSqliteRepository;
 workflow:FixedWorkflowService;authority:CreativeProjectAuthority;snapshots:CommittedSnapshotAuthority;
 upstreamRoot:string;packageRoot:string;width:number;height:number;timeoutMs?:number;
 /** The settlement authority of the original job database. */
 settlement:CreatedRenderSettlement;
 /** This Host instance's startup generation. */
 hostGeneration?:()=>number;
 /** How often the managed termination looks for an unsettled render. 0 disables the timer. */
 reconcilePollMs?:number;}
interface Proof {job:string;lease:TaskLease;request_digest:string;fact_digest:string;}
/** The facts one authorised read proved.
  *
  * It is the authorisation the attachment chain already uses, with one more fact
  * handed over: the Job receipt this read verified. That receipt is the delivery's own
  * body, and it is where the title the delivery froze at its settlement is written. */
export interface CreatedRenderAuthorisation extends DeliveryAuthorisation{
 /** The Job receipt this read was made from. `null` when the delivery is not ready. */
 readonly job_receipt:unknown|null;}
/** The real render service classified this failure itself. The public code stays
 * CAPABILITY_UNAVAILABLE, so no caller sees a different error; the structured internal
 * reason travels with the error so the settlement can persist it without reading any
 * message text. */
class RenderFailureError extends ProductError {
 constructor(message:string,readonly render_failure_code:string){super('CAPABILITY_UNAVAILABLE',message);}
}
/** The real snapshot render executor. No new Job state, database, renderer, QC or
 * approval. Published bytes become visible only through the original Job receipt. */
export class CreatedRenderProcessor implements CreatedTaskProcessor {
 readonly packages:PublishedPackageStore;
 readonly #proofs=new WeakMap<object,Proof>();readonly #claims=new Set<string>();
 /** The attempts THIS Host instance saw end with an unknown settlement, keyed by
  * `[job_id, attempt]`. An entry is recorded BEFORE the durable park is attempted, so
  * an attempt the settlement authority can never see is still blocked here. */
 readonly #uncertain=new Set<string>();
 #closed=false;
 #reconciling:Promise<RenderSettlementOutcome[]>|undefined;
 #reconcileTimer:ReturnType<typeof setInterval>|undefined;
 constructor(private readonly o:Options){this.packages=new PublishedPackageStore({root:o.packageRoot});
  const poll=o.reconcilePollMs??5000;
  if(Number.isSafeInteger(poll)&&poll>0){this.#reconcileTimer=setInterval(()=>{void this.reconcileRenderProcesses().catch(()=>undefined);},poll);this.#reconcileTimer.unref();}
 }
 #generation():number{const value=Math.floor(this.o.hostGeneration?.()??1);return Number.isSafeInteger(value)&&value>=1?value:1;}
 /** The one place a render process is bound to the job that asked for it. A process
  * whose identity cannot be read is never bound, so it can never be settled later. */
 #bindProcess(task:TaskReservation,lease:TaskLease,generation:number,pid:number):void{
  const observed=observeCacheProcessIdentity(pid);
  if(observed.presence!=='known'||observed.identity===null)throw new ProductError('CAPABILITY_UNAVAILABLE','The renderer process identity could not be observed');
  this.o.settlement.recordProcess(task.job_id,lease,generation,observed.identity);
 }
 /** The probe and the decoder are processes of this attempt too. An unbound media tool
  * is stopped at once and reported as unsettled rather than as an ordinary failure. */
 #qcRunner(task:TaskReservation,lease:TaskLease,generation:number):MediaToolRunner{
  return {run:(tool,args,options)=>realMediaToolRunner.run(tool,args,{...options,on_process:pid=>this.#bindProcess(task,lease,generation,pid)})};
 }
 /** The settlement pass over every render whose settlement is still unknown.
  *
  * The periodic pass is READ-ONLY: it proves the settlement of a renderer that has
  * already ended and refuses everything that is still running or unattributable.
  * Termination is an explicit request (`terminate:true`) and even then a signal is only
  * sent in an iteration that re-read the recorded identity from the kernel and found it
  * unchanged, so a reused group number is never signalled. */
 reconcileRenderProcesses(options:{terminate?:boolean}={}):Promise<RenderSettlementOutcome[]>{
  if(this.#closed)return Promise.resolve([]);
  if(this.#reconciling)return this.#reconciling;
  const run=this.o.settlement.reconcile({issued_generation:this.#generation(),...(options.terminate===true?{terminate:true}:{})})
   .finally(()=>{this.#reconciling=undefined;});
  this.#reconciling=run;return run;
 }
 /** The configured local default is materialized BEFORE reservation. A null
  * client spec is not a request to skip pin/config validation. */
 defaultSpec():RenderSpec{
  const spec:RenderSpec={engine_id:'openfilm',engine_version:RENDER_PIN.upstream_sha,config_digest:'0'.repeat(64),
   width:this.o.width,height:this.o.height,fps_numerator:30,fps_denominator:1,container:'mp4',video_codec:'h264',audio_codec:'aac'};
  spec.config_digest=computeRenderConfigDigest({render_spec:spec,upstream_sha:RENDER_PIN.upstream_sha,worker_sha256:RENDER_PIN.worker_sha256});
  return validateAgentDefinition<RenderSpec>('RenderSpec',spec);
 }
 #caller(task:TaskReservation){return createTrustedCallerContext({principal_id:task.principal_id,channel:'authenticated',source:'driver_relay',session_ref:task.job_id});}
 #progress(rows:TaskTransactionDb,task:TaskReservation,state:'running'|'failed'|'cancelled',now:Date){
  const e=task.request.execution;this.o.repository.joinTaskTransaction(rows,tx=>this.o.workflow.recordStepAttemptInTransaction(tx,
   {project_id:task.request.project_id,run_id:e.run_id,plan_version:1,step_id:e.step_id,attempt:e.attempt,grant_id:e.authorization_id,
    input_digest:e.input_digest,state,job_id:task.job_id,observed_at:now.toISOString()},this.#caller(task)));
 }
 assertRendered=(rows:TaskTransactionDb,context:{task:TaskReservation;fact:RenderedTaskFact;proof:unknown;lease:TaskLease;now:Date}):void=>{
  const {task,fact,lease,proof}=context,owned=proof&&typeof proof==='object'?this.#proofs.get(proof):undefined;
  if(!owned||owned.job!==task.job_id||owned.lease.owner!==lease.owner||owned.lease.attempt!==lease.attempt
   ||owned.request_digest!==task.request_digest||owned.fact_digest!==canonicalDigest(fact)||task.request.kind!=='render_snapshot'
   ||fact.manifest.project_id!==task.request.project_id||fact.manifest.snapshot_id!==task.request.snapshot_id
   ||fact.manifest.source_digest!==task.request.source_digest||canonicalDigest(fact.manifest.render_spec)!==canonicalDigest(task.request.render_spec))
    throw new ProductError('REVISION_CONFLICT','Delivery proof differs from the actual render');
  this.o.authority.assertOwner(task.request.project_id,task.principal_id);
  this.o.repository.joinTaskTransaction(rows,tx=>{
   const e=task.request.execution,run=tx.get('run',{project_id:task.request.project_id,run_id:e.run_id});
   const plan=tx.get('plan_version',{project_id:task.request.project_id,run_id:e.run_id,plan_version:1});
   if(!plan||!registeredExecutionPlanMatches(plan.plan_json,run?.scope_json)||plan.input_digest!==e.input_digest||plan.run_scope_digest!==e.run_scope_digest)
    throw new ProductError('RUN_PLAN_STALE','Final render plan no longer matches its authorization');
  });
 };
 async execute(task:TaskReservation,lease:TaskLease,signal:AbortSignal):Promise<void>{
  if(this.#closed||signal.aborted||task.request.kind!=='render_snapshot'||!task.request.snapshot_id||!task.request.render_spec)
   throw new ProductError('CAPABILITY_UNAVAILABLE','Snapshot render unavailable');
  const generation=this.#generation();
  const commit=this.o.tasks.withRunningTask(task.job_id,lease,(rows,current,now)=>{
   this.o.gate.assertWorker(rows,current,now);this.#progress(rows,current,'running',now);
   // The persisted handshake. It is written inside the live task transaction, before any
   // renderer or media tool exists, so a process can only ever be bound to an attempt
   // that was already durably authorized to own one.
   this.o.settlement.recordIntent(rows,{job_id:current.job_id,lease,host_generation:generation});
   const active=this.o.host.revisions.activeCommit(task.request.project_id);if(!active)throw new ProductError('NOT_FOUND','No committed snapshot');return active;
  });
  const identity=canonicalDigest({job_id:task.job_id,lease});
  const check=async()=>{
   const job=this.o.host.revisions.readJob(task.job_id);
   if(signal.aborted||this.#closed||job?.state==='cancel_requested'||job?.state==='cancelled')return 'cancelled' as const;
   if(job?.state!=='running'||job.lease_owner!==lease.owner||job.attempt!==lease.attempt||job.lease_expires_at===null||job.lease_expires_at<=Date.now())return 'superseded' as const;
   try{await this.o.repository.transaction(tx=>guardExecution(task.request.execution,{kind:'action',stage_id:task.request.execution.step_id,action:'snapshot.render'},
    readGuardFacts(tx,task.request.project_id,task.request.execution,task.principal_id,Math.floor(Date.now()/1000))));return 'proceed' as const;}catch{return 'superseded' as const;}
  };
  const template=await this.o.repository.transaction(tx=>tx.get('run',{project_id:task.request.project_id,run_id:task.request.execution.run_id})?.template_id);
  const service=new SnapshotRenderService({snapshots:this.o.snapshots.readerForTransaction(task.request.project_id,commit.transaction_id,task.principal_id),
   fence:{claimAttempt:async()=>{if(this.#claims.has(identity)||await check()!=='proceed')return false;this.#claims.add(identity);return true;},
    checkAttempt:check,releaseAttempt:async()=>{this.#claims.delete(identity);}},
   commit:{commitReady:request=>this.#commit(task,lease,request,signal)},packages:this.packages,
   qc_runner:this.#qcRunner(task,lease,generation),
   native_renderer:new NativeRenderer({upstream_root:this.o.upstreamRoot,...(this.o.host.revisions.databasePath===':memory:'?{}:{checkpoint_root:join(dirname(this.o.host.revisions.databasePath),'native-render-checkpoints')}),
    on_process:pid=>this.#bindProcess(task,lease,generation,pid)}),upstream_root:this.o.upstreamRoot,hooks:{onBoundary:async()=>{}},
   render_timeout_ms:renderTimeoutForTemplate(template,this.o.timeoutMs)});
  const outcome=await service.render({project_id:task.request.project_id,job_id:task.job_id,snapshot_id:task.request.snapshot_id,
   source_digest:task.request.source_digest,render_spec:task.request.render_spec,execution:task.request.execution,attempt:lease.attempt,
   intended_use:'personal_noncommercial',qc_dispositions:[],required_supplements:['subtitles','rights'],signal});
  if(outcome.requires_reconciliation)this.parkUnsettled(task,lease);
  if(outcome.state!=='ready'){
   console.error(JSON.stringify({source:'created-render-processor',job_id:task.job_id,failure:outcome.failure,qc:outcome.qc_items}));
   throw new RenderFailureError(outcome.failure?.code??'Snapshot render did not produce a delivery',typeof outcome.failure?.code==='string'?outcome.failure.code:'');
  }
 }
 /** Park one attempt whose settlement is unknown.
  *
  * The block is recorded FIRST and the durable park is attempted second: a park that
  * throws, or that silently declines because the lease is already gone, leaves an
  * attempt the settlement authority can never prove, so this Host must stay blocked
  * for it. Only a proof bound to THIS exact job and attempt lifts it. */
 parkUnsettled(task:TaskReservation,lease:TaskLease):never{
  this.#uncertain.add(JSON.stringify([task.job_id,lease.attempt]));
  this.o.tasks.markRenderAttention(task.job_id,lease,(rows,current,now)=>this.#progress(rows,current,'failed',now));
  throw new ProductError('PROVIDER_RESULT_UNKNOWN','Render process settlement is unknown');
 }
 /** The title this delivery proves, frozen at its settlement.
  *
  * The proof is read from the same durable rows the run was authorized against, at the
  * moment the delivery settles. The closure the run was prepared against is located
  * again from the immutable question and answer index, and not from the heads, which may
  * have moved while this delivery was rendering: a delivery made from a run that carried
  * a title freezes that title, and a delivery that carried none freezes that fact too.
  * A read that cannot be made is not a failure of the delivery, and the receipt then
  * carries no title fact at all. */
 async #titleFactOf(task:TaskReservation):Promise<DeliveryTitleFact|null>{
  try{
   return await this.o.repository.transaction(tx=>deliveryTitleFactForExecution(tx,task.request.project_id,task.request.execution));
  }catch{return null;}
 }
 async #commit(task:TaskReservation,lease:TaskLease,request:DeliveryCommitRequest,signal:AbortSignal){
  if(signal.aborted||this.#closed||request.job_id!==task.job_id||canonicalDigest(request.execution)!==canonicalDigest(task.request.execution))throw new ProductError('RUN_PLAN_STALE','Render attempt changed');
  const published=await this.packages.verifyPackage(request.package_id);
  if(!published||published.object_id!==request.object_id||canonicalDigest(published.manifest)!==canonicalDigest(request.manifest))
    throw new ProductError('REVISION_CONFLICT','Published bytes differ from the delivery');
  // The title this delivery proves, read at the moment the delivery settles and frozen
  // into its receipt. A delivery whose own run proved no title freezes that fact as
  // well: the receipt then says "no title" outright, and a later answer of the title
  // question cannot be read back into this delivery.
  const title=await this.#titleFactOf(task);
  const fact=renderedDeliveryFact({manifest:request.manifest,package_id:request.package_id,object_id:request.object_id},title),proof=Object.freeze({});
  this.#proofs.set(proof,{job:task.job_id,lease:{...lease},request_digest:task.request_digest,fact_digest:canonicalDigest(fact)});
  try{
   if(signal.aborted||this.#closed)throw new ProductError('RUN_PLAN_STALE','Render cancelled before commit');
   this.o.tasks.finishRendered(task.job_id,lease,fact,proof,(rows,current,result)=>{
    if(signal.aborted||this.#closed)throw new ProductError('RUN_PLAN_STALE','Render cancelled at commit');
    this.o.repository.joinTaskTransaction(rows,tx=>this.o.workflow.recordTechnicalDeliveryInScope(tx,
     {project_id:current.request.project_id,job_id:current.job_id,execution:current.request.execution,manifest:result.manifest},this.#caller(current)));
   });
  }finally{this.#proofs.delete(proof);}
 }
 recover():void{this.o.tasks.reapExpired((rows,task,state,now)=>this.#progress(rows,task,state==='pending'?'running':state,now));}
 async failed(task:TaskReservation,lease:TaskLease,error:unknown){
  // The render service already produced a structured reason: persist that instead of the
  // generic public code, so the panel shows what actually failed. The reason is read from
  // the typed field only — never parsed out of a message — and the store applies its own
  // safe format. Every other failure keeps the public code it always persisted.
  const code=error instanceof RenderFailureError&&error.render_failure_code.length>0
   ?error.render_failure_code
   :String((error as {code?:unknown})?.code??'INTERNAL_ERROR');
  this.o.tasks.finishFailed(task.job_id,lease,code,(rows,current,state,now)=>this.#progress(rows,current,state,now));
 }
 async read(projectId:string,jobId:string,principal:string):Promise<Delivery>{
  try{return (await this.readAuthorised(projectId,jobId,principal)).delivery;}
  // The internal refusal says the package is not there; the public code is the one it
  // always was, so the route this reader serves does not change.
  catch(error){if(error instanceof DeliveryAuthorisationUnavailable)throw new ProductError('REVISION_CONFLICT','Delivery bytes or binding changed');throw error;}
 }
 /** The delivery, and the internal facts the read that produced it proved.
  *
  * The public `read` is a projection of this. The attachment chain needs the rest of
  * it: the package, the object, the manifest and the file table that THIS read
  * verified, and the identity of the Job receipt the read was made from. They are
  * handed over in the same call, so that an attachment is located from the authority
  * that authorised it and not from a second reading of the published index — an index
  * read by the download reference names a package, and a package names an object, but
  * it cannot say that this object is the one the Job's receipt authorised.
  *
  * The Job receipt itself is handed over as well, because it is the delivery's own body
  * and it carries the title the delivery froze at its settlement. A caller that needs
  * the title reads it from here, from the very receipt this read verified — not from a
  * second query of the Job row, which could by then name another receipt.
  *
  * Nothing else changes: the public projection is the same `Delivery`, the owner is
  * checked twice, the Job has to be `succeeded`, the whole package is verified once
  * here, and the Job receipt has to be the same one when the read ends. */
 async readAuthorised(projectId:string,jobId:string,principal:string):Promise<CreatedRenderAuthorisation>{
  const task=this.o.tasks.read(jobId,principal);this.o.authority.assertOwner(projectId,principal);
  if(task.request.project_id!==projectId||task.request.kind!=='render_snapshot'||!task.request.snapshot_id)throw new ProductError('NOT_FOUND','No such delivery');
  const job=this.o.host.revisions.readJob(jobId)!;
  if(job.state!=='succeeded')return {delivery:buildDelivery({project_id:projectId,snapshot_id:task.request.snapshot_id,job_id:jobId,
   state:['queued','running','cancel_requested'].includes(job.state)?'preparing':job.state==='attention'?'blocked':'failed',artifact_ref:null,qc:job.state==='attention'?'blocked':'pending',download_ref:null,manifest:null}),receipt:null,job_receipt_digest:null,job_receipt:null};
  const row=this.o.host.revisions.compose(db=>db.prepare('SELECT provider_receipt_json FROM job WHERE job_id=?').get(jobId));
  const value=JSON.parse(String(row?.provider_receipt_json));if(value.kind!=='local.snapshot-delivery@1')throw new ProductError('REVISION_CONFLICT','Delivery receipt differs');
  const manifest=validateAgentDefinition<RenderedTaskFact['manifest']>('DeliveryManifest',value.manifest);
  const receipt=await this.packages.verifyPackage(value.package_id);
  // A package that is not there is a different thing from a package that changed, and
  // the attachment service has to be able to say which one it is. The reason travels
  // in the type; the public code of this reader does not change.
  if(!receipt)throw new DeliveryAuthorisationUnavailable('The published package is gone');
  if(receipt.object_id!==value.object_id||canonicalDigest(receipt.manifest)!==canonicalDigest(manifest)
   ||manifest.project_id!==projectId||manifest.snapshot_id!==task.request.snapshot_id||manifest.source_digest!==task.request.source_digest
   ||canonicalDigest(manifest.render_spec)!==canonicalDigest(task.request.render_spec))throw new ProductError('REVISION_CONFLICT','Delivery bytes or binding changed');
  this.o.authority.assertOwner(projectId,principal);
  const after=this.o.host.revisions.compose(db=>db.prepare('SELECT state,provider_receipt_json FROM job WHERE job_id=?').get(jobId));
  if(after?.state!=='succeeded'||after.provider_receipt_json!==row?.provider_receipt_json)throw new ProductError('REVISION_CONFLICT','Delivery changed while it was read');
  return {delivery:buildDelivery({project_id:projectId,snapshot_id:manifest.snapshot_id,job_id:jobId,state:'ready',artifact_ref:manifest.media_ref,qc:'passed',download_ref:manifest.download_ref,manifest}),
   receipt,job_receipt_digest:canonicalDigest(value),job_receipt:value};
 }
 /** The delivery and the Job receipt its read proved, in one read.
  *
  * This is the handoff's way in: the receipt the delivery froze its title in is the
  * very receipt this read verified, and it is handed over with the delivery instead of
  * being looked up again in the Job ledger. The refusal of a missing package keeps the
  * public code it always had, exactly as in `read`. */
 async readWithReceipt(projectId:string,jobId:string,principal:string):Promise<{readonly delivery:Delivery;readonly job_receipt:unknown}>{
  try{
   const authorised=await this.readAuthorised(projectId,jobId,principal);
   return {delivery:authorised.delivery,job_receipt:authorised.job_receipt};
  }
  catch(error){if(error instanceof DeliveryAuthorisationUnavailable)throw new ProductError('REVISION_CONFLICT','Delivery bytes or binding changed');throw error;}
 }
 async openMediaForReference(projectId:string,ref:string,principal:string){
  this.o.authority.assertOwner(projectId,principal);
  const rows=this.o.host.revisions.compose(db=>db.prepare(`SELECT j.job_id FROM job j JOIN created_task_input t ON t.job_id=j.job_id
   WHERE t.project_id=? AND t.principal_id=? AND j.state='succeeded' AND CASE WHEN json_valid(j.provider_receipt_json)
   THEN json_extract(j.provider_receipt_json,'$.kind')='local.snapshot-delivery@1' AND json_extract(j.provider_receipt_json,'$.manifest.download_ref')=? ELSE 0 END`).all(projectId,principal,ref));
  if(rows.length!==1)throw new ProductError('NOT_FOUND','No such delivery');
  const job=String(rows[0]!.job_id),delivery=await this.read(projectId,job,principal);
  if(delivery.state!=='ready'||delivery.download_ref!==ref)throw new ProductError('NOT_FOUND','Delivery not ready');
  const media=await openDeliveryMedia(this.packages,projectId,ref);if(!media)throw new ProductError('NOT_FOUND','Delivery bytes unavailable');
  try{await this.read(projectId,job,principal);return media;}catch(e){await media.close();throw e;}
 }
 /** Whether the render executors may still be offered.
  *
  * This is the GLOBAL answer and it is deliberately narrow: it covers only the attempts
  * THIS instance saw end with an unknown settlement. An attempt recorded here stays
  * blocked until the authority proves THAT exact job and attempt, so two unsettled
  * attempts of this instance still block after one of them is proven.
  *
  * A record this instance never wrote - an earlier generation, another project, an
  * attempt whose binding was never recorded - is NOT a global switch. It stays in the
  * authority's own scanner and is refused by the admission transaction of the same
  * project/run/step and by the workflow's own step checks, while an exact replay is
  * still a historical receipt. The whole-database pending list is never used here.
  *
  * An authority that cannot be read is still a refusal. */
 ready(){
  if(this.#closed)return false;
  try{
   this.o.settlement.healthy();
   for(const key of this.#uncertain){
    const [jobId,attempt]=JSON.parse(key) as [string,number];
    if(!this.o.settlement.isSettled(jobId,attempt))return false;
   }
   return true;
  }catch{return false;}
 }
 /** True while an attempt THIS instance recorded is still unproven. */
 #locallyUnsettled():boolean{
  try{
   for(const key of this.#uncertain){
    const [jobId,attempt]=JSON.parse(key) as [string,number];
    if(!this.o.settlement.isSettled(jobId,attempt))return true;
   }
   return false;
  }catch{return true;}
 }
 close(){this.#closed=true;if(this.#reconcileTimer){clearInterval(this.#reconcileTimer);this.#reconcileTimer=undefined;}
  if(this.#locallyUnsettled())throw new ProductError('PROVIDER_RESULT_UNKNOWN','Render requires process reconciliation');}
}
