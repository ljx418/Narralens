import {openDeliveryMedia} from '../delivery/download.js';
import {computeRenderConfigDigest} from '../render/render-profile.js';
import {RENDER_PIN} from '../render/upstream-pin.js';
import type { Delivery, RenderSpec } from '../../contracts/agent-driven-types.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import type { NarralensHost } from '../server.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import { canonicalDigest } from '../creative/digest.js';
import { registeredExecutionPlanMatches } from '../creative/execution-profile.js';
import { guardExecution, readGuardFacts } from '../creative/execution-guard.js';
import { createTrustedCallerContext, ProductError } from '../creative/trusted-context.js';
import { SnapshotRenderService } from '../render/render-snapshot.js';
import { NativeRenderer } from '../render/native-renderer.js';
import type { DeliveryCommitRequest } from '../render/ports.js';
import { PublishedPackageStore } from '../delivery/published-package-store.js';
import { buildDelivery } from '../delivery/manifest.js';
import type { CreatedTaskStore,TaskReservation,TaskLease,RenderedTaskFact,TaskTransactionDb } from './created-task-store.js';
import type { CreatedTaskGate } from './created-task-gate.js';
import type { ProductSqliteRepository } from './product-sqlite-repository.js';
import type { CreativeProjectAuthority } from './creative-project-authority.js';
import type { CommittedSnapshotAuthority } from './committed-snapshot-authority.js';
import type { CreatedTaskProcessor } from './created-task-worker.js';

interface Options {host:NarralensHost;tasks:CreatedTaskStore;gate:CreatedTaskGate;repository:ProductSqliteRepository;
 workflow:FixedWorkflowService;authority:CreativeProjectAuthority;snapshots:CommittedSnapshotAuthority;
 upstreamRoot:string;packageRoot:string;width:number;height:number;timeoutMs?:number;}
interface Proof {job:string;lease:TaskLease;request_digest:string;fact_digest:string;}
/** The real snapshot render executor. No new Job state, database, renderer, QC or
 * approval. Published bytes become visible only through the original Job receipt. */
export class CreatedRenderProcessor implements CreatedTaskProcessor {
 readonly packages:PublishedPackageStore;
 readonly #proofs=new WeakMap<object,Proof>();readonly #claims=new Set<string>();
 #uncertain=false;#closed=false;
 constructor(private readonly o:Options){this.packages=new PublishedPackageStore({root:o.packageRoot});}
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
  const commit=this.o.tasks.withRunningTask(task.job_id,lease,(rows,current,now)=>{
   this.o.gate.assertWorker(rows,current,now);this.#progress(rows,current,'running',now);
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
  const service=new SnapshotRenderService({snapshots:this.o.snapshots.readerForTransaction(task.request.project_id,commit.transaction_id,task.principal_id),
   fence:{claimAttempt:async()=>{if(this.#claims.has(identity)||await check()!=='proceed')return false;this.#claims.add(identity);return true;},
    checkAttempt:check,releaseAttempt:async()=>{this.#claims.delete(identity);}},
   commit:{commitReady:request=>this.#commit(task,lease,request,signal)},packages:this.packages,
   native_renderer:new NativeRenderer({upstream_root:this.o.upstreamRoot}),upstream_root:this.o.upstreamRoot,hooks:{onBoundary:async()=>{}},
   ...(this.o.timeoutMs===undefined?{}:{render_timeout_ms:this.o.timeoutMs})});
  const outcome=await service.render({project_id:task.request.project_id,job_id:task.job_id,snapshot_id:task.request.snapshot_id,
   source_digest:task.request.source_digest,render_spec:task.request.render_spec,execution:task.request.execution,attempt:lease.attempt,
   intended_use:'personal_noncommercial',qc_dispositions:[],required_supplements:['subtitles','rights'],signal});
  if(outcome.requires_reconciliation){this.#uncertain=true;
   this.o.tasks.markRenderAttention(task.job_id,lease,(rows,current,now)=>this.#progress(rows,current,'failed',now));
   throw new ProductError('PROVIDER_RESULT_UNKNOWN','Render process settlement is unknown');}
  if(outcome.state!=='ready'){
   console.error(JSON.stringify({source:'created-render-processor',job_id:task.job_id,failure:outcome.failure,qc:outcome.qc_items}));
   throw new ProductError('CAPABILITY_UNAVAILABLE',outcome.failure?.code??'Snapshot render did not produce a delivery');
  }
 }
 async #commit(task:TaskReservation,lease:TaskLease,request:DeliveryCommitRequest,signal:AbortSignal){
  if(signal.aborted||this.#closed||request.job_id!==task.job_id||canonicalDigest(request.execution)!==canonicalDigest(task.request.execution))throw new ProductError('RUN_PLAN_STALE','Render attempt changed');
  const published=await this.packages.verifyPackage(request.package_id);
  if(!published||published.object_id!==request.object_id||canonicalDigest(published.manifest)!==canonicalDigest(request.manifest))
    throw new ProductError('REVISION_CONFLICT','Published bytes differ from the delivery');
  const fact:RenderedTaskFact={manifest:request.manifest,package_id:request.package_id,object_id:request.object_id},proof=Object.freeze({});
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
  this.o.tasks.finishFailed(task.job_id,lease,String((error as {code?:unknown})?.code??'INTERNAL_ERROR'),(rows,current,state,now)=>this.#progress(rows,current,state,now));
 }
 async read(projectId:string,jobId:string,principal:string):Promise<Delivery>{
  const task=this.o.tasks.read(jobId,principal);this.o.authority.assertOwner(projectId,principal);
  if(task.request.project_id!==projectId||task.request.kind!=='render_snapshot'||!task.request.snapshot_id)throw new ProductError('NOT_FOUND','No such delivery');
  const job=this.o.host.revisions.readJob(jobId)!;
  if(job.state!=='succeeded')return buildDelivery({project_id:projectId,snapshot_id:task.request.snapshot_id,job_id:jobId,
   state:['queued','running','cancel_requested'].includes(job.state)?'preparing':job.state==='attention'?'blocked':'failed',artifact_ref:null,qc:job.state==='attention'?'blocked':'pending',download_ref:null,manifest:null});
  const row=this.o.host.revisions.compose(db=>db.prepare('SELECT provider_receipt_json FROM job WHERE job_id=?').get(jobId));
  const value=JSON.parse(String(row?.provider_receipt_json));if(value.kind!=='local.snapshot-delivery@1')throw new ProductError('REVISION_CONFLICT','Delivery receipt differs');
  const manifest=validateAgentDefinition<RenderedTaskFact['manifest']>('DeliveryManifest',value.manifest);
  const receipt=await this.packages.verifyPackage(value.package_id);
  if(!receipt||receipt.object_id!==value.object_id||canonicalDigest(receipt.manifest)!==canonicalDigest(manifest)
   ||manifest.project_id!==projectId||manifest.snapshot_id!==task.request.snapshot_id||manifest.source_digest!==task.request.source_digest
   ||canonicalDigest(manifest.render_spec)!==canonicalDigest(task.request.render_spec))throw new ProductError('REVISION_CONFLICT','Delivery bytes or binding changed');
  this.o.authority.assertOwner(projectId,principal);
  const after=this.o.host.revisions.compose(db=>db.prepare('SELECT state,provider_receipt_json FROM job WHERE job_id=?').get(jobId));
  if(after?.state!=='succeeded'||after.provider_receipt_json!==row?.provider_receipt_json)throw new ProductError('REVISION_CONFLICT','Delivery changed while it was read');
  return buildDelivery({project_id:projectId,snapshot_id:manifest.snapshot_id,job_id:jobId,state:'ready',artifact_ref:manifest.media_ref,qc:'passed',download_ref:manifest.download_ref,manifest});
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
 ready(){return !this.#closed&&!this.#uncertain;}
 close(){this.#closed=true;if(this.#uncertain)throw new ProductError('PROVIDER_RESULT_UNKNOWN','Render requires process reconciliation');}
}
