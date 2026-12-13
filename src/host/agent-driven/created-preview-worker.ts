import type {ProductTransaction} from '../creative/product-repository.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { JobReceipt, Ref } from '../../contracts/agent-driven-types.js';
import type { RevisionStore } from '../projects/revision-store.js';
import type { LeaseIdentity, PersistentJobStore } from '../persistent-job-store.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import { canonicalDigest } from '../creative/digest.js';
import {renderTimeoutForTemplate} from '../creative/research-execution-budget.js';
import { createTrustedCallerContext, ProductError } from '../creative/trusted-context.js';
import { PreparedPreviewService } from '../render/preview-prepared-source.js';
import type { PreparedPreviewRequestV1 } from '../render/assembly-ports.js';
import type { CreatedSourceApplication } from './created-source-application.js';
import type { CreatedTaskStore } from './created-task-store.js';
import type { PreparedDraftVerifier } from './prepared-draft-verifier.js';
import type { ProjectCreationStore } from '../projects/project-creation-store.js';
import { ProductSqliteRepository } from './product-sqlite-repository.js';
import { CreatedPreviewReceipts } from './created-preview-receipts.js';
import { runtimeRoot } from './owned-runtime.js';
import { matchesFrozenSchemaNamespace } from './agent-schema-definition.js';

const DDL=`CREATE TABLE created_preview_input(
 prepared_source_id TEXT PRIMARY KEY REFERENCES created_prepared_source(prepared_source_id),
 job_id TEXT NOT NULL UNIQUE REFERENCES job(job_id),principal_id TEXT NOT NULL);
 CREATE TRIGGER created_preview_input_no_update BEFORE UPDATE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;
 CREATE TRIGGER created_preview_input_no_delete BEFORE DELETE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;`;
type Input={prepared_source_id:string;job_id:string;principal_id:string};
interface Options {
 revisions:RevisionStore;jobs:PersistentJobStore;creation:ProjectCreationStore;source:CreatedSourceApplication;
 tasks:CreatedTaskStore;verifier:PreparedDraftVerifier;workflow:FixedWorkflowService;
 upstreamRoot:string;workspaceRoot:string;objectRoot:string;protectedRoots:readonly string[];
 researchEnabled?:boolean;width:number;height:number;pollMs?:number;timeoutMs?:number;
}
/** One render slot; the original Job is the ONLY state/lease authority. The adjunct
 * table records immutable input, not a parallel task state. Preview never adopts. */
export class CreatedPreviewWorker {
 readonly receipts:CreatedPreviewReceipts;
 readonly #db:DatabaseSync;readonly #repo:ProductSqliteRepository;
 readonly #owner='preview_worker_'+randomUUID().replaceAll('-','');
 #timer:ReturnType<typeof setInterval>|undefined;#closed=false;#pumping=false;
 #active:{input:Input;lease:LeaseIdentity;controller:AbortController;done:Promise<void>}|undefined;
 #starting:Promise<void>|undefined;#close:Promise<void>|undefined;#fatal:unknown;readonly #leaseMs=30000;
 constructor(private readonly o:Options){
  this.#db=o.revisions.compose(db=>db);this.#repo=new ProductSqliteRepository(o.revisions);
  this.receipts=new CreatedPreviewReceipts(o.revisions);
  if(!this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE name GLOB 'created_preview_input*' LIMIT 1").get())this.#db.exec(DDL);
  else if(!matchesFrozenSchemaNamespace(this.#db,DDL,'created_preview_input'))throw new ProductError('CAPABILITY_UNAVAILABLE','Preview input schema differs');
  runtimeRoot(o.workspaceRoot);runtimeRoot(o.objectRoot);
 }
 start(){if(this.#closed)throw Error('Preview worker closed');if(this.#timer||this.#starting)return;
  this.#starting=(async()=>{await this.recoverBeforeGeneric();if(this.#closed)return;
   this.#timer=setInterval(()=>this.drain(),this.o.pollMs??250);this.#timer.unref();this.drain();
  })().catch(error=>{this.#fatal=error;console.error(JSON.stringify({source:'created-preview-worker',code:'PREVIEW_RECOVERY_FAILED'}));}).finally(()=>{this.#starting=undefined;});
 }
 exclusions():string[]{return this.#db.prepare('SELECT job_id FROM created_preview_input').all().map(r=>String(r.job_id));}
 /** Unknown pre-crash renderer ownership is never assumed dead or resubmitted. A
  * clean close aborts and awaits the owned renderer before returning work to queued. */
 async recoverBeforeGeneric():Promise<void>{
  this.o.revisions.atomic(()=>{
   for(const row of this.#db.prepare(`SELECT j.job_id,j.lease_owner,j.attempt,j.state FROM job j JOIN created_preview_input p ON p.job_id=j.job_id
    WHERE j.state IN ('running','cancel_requested') AND j.lease_expires_at<=?`).all(Date.now())){
    if(this.#active?.input.job_id===row.job_id)continue;
    const changed=this.#db.prepare(`UPDATE job SET state='attention',terminal_reason='PREVIEW_INTERRUPTED_RECONCILIATION_REQUIRED',
     lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE job_id=? AND state=? AND lease_owner=? AND attempt=? AND lease_expires_at<=?`)
     .run(new Date().toISOString(),String(row.job_id),String(row.state),String(row.lease_owner),Number(row.attempt),Date.now());
    if(changed.changes)this.o.revisions.appendJobEvent(String(row.job_id),'attention',new Date().toISOString(),{message:'Interrupted preview requires renderer reconciliation; not automatically retried'},true);
   }
  });
  // A settled failed preview may predate checkpoint propagation. Reconcile once,
  // preserving its failed Job and the successful SOURCE_ONLY parent.
  await this.#repo.transaction(tx=>{
   for(const row of this.#db.prepare("SELECT p.job_id,p.prepared_source_id,p.principal_id FROM created_preview_input p JOIN job j ON j.job_id=p.job_id WHERE j.state='failed' AND j.terminal_reason='PREVIEW_FAILED'").all())
    this.#recordFailedStep(tx,{job_id:String(row.job_id),prepared_source_id:String(row.prepared_source_id),principal_id:String(row.principal_id)});
  });
 }
 #recordFailedStep(tx:ProductTransaction,input:Input){
  const mapping=this.o.source.prepared.read(input.prepared_source_id);if(!mapping||this.o.creation.ownerOf(mapping.project_id)!==input.principal_id)return;
  const task=this.o.tasks.read(mapping.job_id,input.principal_id),e=mapping.execution;
  if(canonicalDigest(task.request.execution)!==canonicalDigest(e)||task.request.project_id!==mapping.project_id)return;
  const parent=this.o.revisions.readJob(mapping.job_id),run=tx.get('run',{project_id:mapping.project_id,run_id:e.run_id});
  const attempts=tx.list('step_attempt',{project_id:mapping.project_id,run_id:e.run_id,step_id:e.step_id});
  const latest=attempts.sort((a,b)=>b.attempt-a.attempt)[0];
  if(!parent||parent.state!=='succeeded'||parent.terminal_reason!=='SOURCE_ONLY'||!run||!['ready','running','waiting_user','paused'].includes(run.state)
   ||!latest||latest.attempt!==e.attempt||latest.state!=='waiting_user'||latest.job_id!==mapping.job_id
   ||latest.input_digest!==e.input_digest||latest.grant_id!==e.authorization_id||run.run_scope_digest!==e.run_scope_digest)return;
  this.o.workflow.recordStepAttemptInTransaction(tx,{project_id:mapping.project_id,run_id:e.run_id,plan_version:1,step_id:e.step_id,attempt:e.attempt,
   grant_id:e.authorization_id,input_digest:e.input_digest,state:'failed',job_id:mapping.job_id,observed_at:new Date().toISOString()},
   createTrustedCallerContext({principal_id:input.principal_id,channel:'authenticated',source:'driver_relay',session_ref:input.job_id}));
 }

 #enqueue():void{
  this.o.revisions.atomic(()=>{
   const candidates=this.#db.prepare(`SELECT s.prepared_source_id,s.project_id,s.job_id,s.execution_json FROM created_prepared_source s
    JOIN job j ON j.job_id=s.job_id LEFT JOIN created_preview_input p ON p.prepared_source_id=s.prepared_source_id
    WHERE p.job_id IS NULL AND j.state='succeeded' AND j.terminal_reason='SOURCE_ONLY' ORDER BY s.created_at LIMIT 20`).all();
   for(const row of candidates){
    const owner=this.o.creation.ownerOf(String(row.project_id));if(!owner)continue;
    const mapping=this.o.source.prepared.read(String(row.prepared_source_id));if(!mapping)continue;
    const run=this.#db.prepare('SELECT state,template_id FROM cp_a0_run WHERE project_id=? AND run_id=?').get(mapping.project_id,mapping.execution.run_id);
    if(!run||!['ready','running','waiting_user'].includes(String(run.state))||(run.template_id==='personal-research-film'&&!this.o.researchEnabled))continue;
    // Only review-producing steps; old multi-chapter plans are not silently collapsed.
    if(!['sample','first_chapter'].includes(mapping.execution.step_id)&&!(mapping.execution.step_id==='chapters'&&run.template_id==='personal-research-film'))continue;
    this.o.tasks.read(mapping.job_id,owner);
    const id='job_'+randomUUID().replaceAll('-',''),now=new Date().toISOString();
    this.o.revisions.createJobRow({job_id:id,project_id:mapping.project_id,kind:'render',payload_digest:canonicalDigest({prepared_source_id:mapping.prepared_source_id}),
     state:'queued',lease_owner:null,lease_expires_at:null,attempt:0,max_attempts:3,cost_status:'unknown',created_at:now,updated_at:now});
    this.#db.prepare('INSERT INTO created_preview_input(prepared_source_id,job_id,principal_id) VALUES(?,?,?)').run(mapping.prepared_source_id,id,owner);
    this.o.revisions.appendJobEvent(id,'queued',now,{message:'Full prepared rough cut queued for review'},true);
   }
  });
 }
 /** NL-011-B2 · a cancelled preview converges in the producer that already owns it.
  *
  * A preview that was cancelled while it was still queued was never claimed: no
  * renderer ever ran, so there is nothing to reconcile and the Job may end
  * `cancelled`. A preview that was already started may have left a renderer behind,
  * so it keeps the `attention` an interrupted preview always needed. No second timer
  * is added: this runs inside the drain that already pumps this producer. */
 #settleCancelledPreviews():void{
  const rows=this.#db.prepare(`SELECT p.job_id,j.attempt,j.lease_expires_at FROM created_preview_input p JOIN job j ON j.job_id=p.job_id
   WHERE j.state='cancel_requested' AND j.lease_owner IS NULL`).all();
  for(const row of rows){
   const job_id=String(row.job_id),attempt=Number(row.attempt),at=new Date().toISOString();
   const expiry=row.lease_expires_at===null?null:Number(row.lease_expires_at);
   this.o.revisions.atomic(()=>{
    if(attempt===0){
     // Never claimed: the existing unowned-cancellation CAS settles it as cancelled.
     if(this.o.revisions.completeUnownedCancellation(job_id,attempt,expiry,new Date(at)))
      this.o.revisions.appendJobEvent(job_id,'cancelled',at,{message:'Queued preview cancelled before it was claimed'},true);
     return;
    }
    // It ran before: the renderer may have left something behind, so it keeps the
    // reconciliation an interrupted preview always needed.
    const changed=this.#db.prepare(`UPDATE job SET state='attention',terminal_reason='PREVIEW_INTERRUPTED_RECONCILIATION_REQUIRED',
     lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE job_id=? AND state='cancel_requested' AND lease_owner IS NULL AND attempt=?`)
     .run(at,job_id,attempt);
    if(changed.changes)this.o.revisions.appendJobEvent(job_id,'attention',at,{message:'Cancelled preview was already started; renderer reconciliation required'},true);
   });
  }
 }
 #input(jobId:string):Input|undefined{
  const row=this.#db.prepare('SELECT * FROM created_preview_input WHERE job_id=?').get(jobId);
  return row?{prepared_source_id:String(row.prepared_source_id),job_id:String(row.job_id),principal_id:String(row.principal_id)}:undefined;
 }
 /** Read-only projection of the actual preview Job; never replaces step authority. */
 observe(project:string,run:string,step:string,attempt:number,stepState?:import('../../contracts/agent-driven-types.js').WorkflowNode['state']):Pick<import('../../contracts/agent-driven-types.js').WorkflowNode,'state'|'reason'|'job_id'>|null{
  const row=this.#db.prepare(`SELECT p.job_id,j.state FROM created_prepared_source s
   LEFT JOIN created_preview_input p ON p.prepared_source_id=s.prepared_source_id LEFT JOIN job j ON j.job_id=p.job_id
   WHERE s.project_id=? AND json_extract(s.execution_json,'$.run_id')=? AND json_extract(s.execution_json,'$.step_id')=?
   AND json_extract(s.execution_json,'$.attempt')=?`).get(project,run,step,attempt);
  if(!row)return null;
  const state=String(row.state??'queued'),job_id=row.job_id?String(row.job_id):null;
  if(state==='succeeded'&&stepState==='failed')return null;
  if(state==='succeeded')return {state:'waiting_user',reason:'完整粗剪已就绪，请审片',job_id}; // called only while the actual step awaits its decision
  return {state:state==='queued'?'pending':state==='running'||state==='cancel_requested'?'running':state==='attention'?'unknown':state==='cancelled'?'cancelled':'failed',
   reason:state==='queued'?'完整粗剪预览排队中':state==='running'?'正在生成完整粗剪预览，完成后再审片':state==='attention'?'预览进程结果需要核对':`preview_${state}`,job_id};
 }
 receipt(jobId:string,principal:string):JobReceipt|null{
  const input=this.#input(jobId);if(!input)return null;
  const mapping=this.o.source.prepared.read(input.prepared_source_id);
  if(input.principal_id!==principal||!mapping||this.o.creation.ownerOf(mapping.project_id)!==principal)throw new ProductError('NOT_FOUND','No such preview Job');
  const job=this.o.revisions.readJob(jobId);if(!job)throw new ProductError('NOT_FOUND','No such preview Job');
  const bound=this.o.source.prepared.packageBinding(input.prepared_source_id);
  let result:Ref|null=null;
  if(bound){const review=this.#db.prepare('SELECT package_digest,artifact_id,artifact_version FROM cp_a0_review_request WHERE project_id=? AND run_id=? AND review_id=?')
   .get(mapping.project_id,mapping.execution.run_id,bound.package_id);if(review)result={id:String(review.artifact_id),version:Number(review.artifact_version),sha256:String(review.package_digest)};}
  return {job_id:jobId,project_id:mapping.project_id,state:job.state,attempt:job.attempt,snapshot_id:null,result_ref:result,
   next_actions:job.state==='succeeded'?['review_rough_cut']:job.state==='attention'?['inspect_preview_failure']:job.state==='failed'?['retry_failed_step']:[],execution:mapping.execution,bootstrap:null};
 }
 execution(jobId:string,principal:string){const receipt=this.receipt(jobId,principal);return receipt?.execution??null;}
 ready():boolean{return !this.#closed&&!this.#fatal;}
 drain():void{
  if(this.#closed||this.#fatal||this.#pumping)return;this.#pumping=true;
  try{
   // A cancelled Run also cancels its auxiliary preview; never leave a ghost
   // queued Job, and let the owned renderer settle its cancellation normally.
   for(const row of this.#db.prepare(`SELECT p.job_id FROM created_preview_input p JOIN job j ON j.job_id=p.job_id
    JOIN created_prepared_source s ON s.prepared_source_id=p.prepared_source_id
    JOIN cp_a0_run r ON r.project_id=s.project_id AND r.run_id=json_extract(s.execution_json,'$.run_id')
    WHERE j.state IN ('queued','running') AND r.state IN ('cancelled','failed')`).all())this.o.jobs.requestCancel(String(row.job_id));
   // A cancelled preview that holds no lease has to reach a terminal state in this
   // same producer cycle: one that was never claimed has nothing to reconcile, and
   // one that was started keeps the renderer reconciliation it always needed.
   this.#settleCancelledPreviews();
   if(this.#active){if(!this.o.jobs.holdsLease(this.#active.input.job_id,this.#active.lease)
    ||!['ready','running','waiting_user'].includes(this.#runState(this.#active.input)))this.#active.controller.abort();return;}
   this.#enqueue();void this.recoverBeforeGeneric().catch(error=>{this.#fatal=error;console.error(JSON.stringify({source:'created-preview-worker',code:'PREVIEW_RECOVERY_FAILED'}));});
   // NL-011-A4: the shared media admission decides which job may start. The preview
   // producer does not run a queue of its own: it asks the one authority that owns the
   // budget, and the global head decides. The admission applies the producer's own
   // eligibility — the prepared source, the live run, the step and the research profile
   // — so a preview nobody can render never takes the head of the queue.
   const claim=this.o.jobs.claimMedia({owner:this.#owner,leaseMs:this.#leaseMs,producer:'created_preview'});
   if(!claim.claimed)return;
   const input=this.#input(claim.job_id!);
   if(!input){try{this.o.jobs.releaseLease(claim.job_id!,this.#owner);}catch{/* the lease expires on its own */}return;}
   const lease={owner:this.#owner,attempt:this.o.revisions.readJob(input.job_id)!.attempt},controller=new AbortController();
   const done=Promise.resolve().then(()=>this.#execute(input,lease,controller)).catch(error=>{this.#fatal=error;console.error(JSON.stringify({source:'created-preview-worker',code:'PREVIEW_CLEANUP_REQUIRED'}));}).finally(()=>{this.#active=undefined;if(!this.#closed)queueMicrotask(()=>this.drain());});
   this.#active={input,lease,controller,done};
  }catch{console.error(JSON.stringify({source:'created-preview-worker',code:'PREVIEW_PUMP_FAILED'}));}
  finally{this.#pumping=false;}
 }
 #runState(input:Input):string{
  const source=this.o.source.prepared.read(input.prepared_source_id);
  const run=source?this.#db.prepare('SELECT state,template_id FROM cp_a0_run WHERE project_id=? AND run_id=?').get(source.project_id,source.execution.run_id):undefined;
  if(run?.template_id==='personal-research-film'&&!this.o.researchEnabled)return 'paused';
  return String(run?.state??'missing');
 }
 #assertLease(input:Input,lease:LeaseIdentity,signal:AbortSignal){
  if(this.#closed||signal.aborted||!this.o.jobs.holdsLease(input.job_id,lease)||!['ready','running','waiting_user'].includes(this.#runState(input)))throw new ProductError('RUN_PLAN_STALE','Preview lease is no longer current');
 }
 async #execute(input:Input,lease:LeaseIdentity,controller:AbortController):Promise<void>{
  const {source,verifier}=this.o;let preview:PreparedPreviewService|undefined;
  let facts:Awaited<ReturnType<CreatedSourceApplication['facts']['acquire']>>|undefined;
  let read:Omit<PreparedPreviewRequestV1,'format'|'signal'>|undefined,settled=false;
  const heartbeat=setInterval(()=>{try{if(!this.o.jobs.renewLease(input.job_id,lease,this.#leaseMs))controller.abort();}catch{controller.abort();}},this.#leaseMs/3);heartbeat.unref();
  try{
   this.#assertLease(input,lease,controller.signal);
   const mapping=source.prepared.read(input.prepared_source_id);if(!mapping)throw new ProductError('NOT_FOUND','Prepared source unavailable');
   const request={project_id:mapping.project_id,prepared_source_id:mapping.prepared_source_id,execution:mapping.execution};
   facts=await source.facts.acquire(request,input.principal_id);read=await source.facts.acquirePreview(request,input.principal_id,facts);
   const draft=JSON.parse(await readFile(join(read.completed.root,'draft-plan.json'),'utf8'));
   const run=this.#db.prepare('SELECT template_id FROM cp_a0_run WHERE project_id=? AND run_id=?').get(mapping.project_id,mapping.execution.run_id);
   preview=new PreparedPreviewService(verifier,{upstreamRoot:this.o.upstreamRoot,workspaceRoot:this.o.workspaceRoot,objectRoot:this.o.objectRoot,
    protectedRoots:this.o.protectedRoots,width:this.o.width,height:this.o.height,timeoutMs:renderTimeoutForTemplate(typeof run?.template_id==='string'?run.template_id:undefined,this.o.timeoutMs),
    assertCurrentAuthorAndRights:()=>{this.#assertLease(input,lease,controller.signal);source.facts.assertCurrentPreviewSource(request,input.principal_id,facts!);}});
   const receipt=await preview.preview({format:'narralens.prepared-preview-request@1',...read,signal:controller.signal});
   // Do not publish until the renderer and its isolated read handles have settled.
   await preview.close();preview=undefined;this.#assertLease(input,lease,controller.signal);
   // Release the render's old selection and capture the current one only when
   // preparing approval. Viewing another clip cannot invalidate an encode.
   await verifier.release(read.proof);read=undefined;
   source.facts.release(facts);facts=undefined;
   facts=await source.facts.acquire(request,input.principal_id);
   const impact=await source.changes.prepare({meta:{idempotency_key:'preview_'+input.job_id,correlation_id:input.job_id},
    project_id:mapping.project_id,materialization_id:mapping.prepared_source_id,base_revision:mapping.base_revision,
    source_digest:mapping.source_digest,selection_version:facts.facts.selection_version,execution:mapping.execution},input.principal_id);
   const caller=createTrustedCallerContext({principal_id:input.principal_id,channel:'authenticated',source:'driver_relay',session_ref:input.job_id});
   await this.#repo.transaction(tx=>{
    this.#assertLease(input,lease,controller.signal);source.facts.assertCurrent(request,input.principal_id,facts!);
    this.receipts.record(receipt);
    const pkg=this.o.workflow.publishReviewPackageInScope(tx,{project_id:mapping.project_id,run_id:mapping.execution.run_id,
     package_id:'review_'+canonicalDigest({prepared:mapping.prepared_source_id}).slice(0,48),kind:mapping.execution.step_id==='chapters'?'chapter_pack':mapping.execution.step_id==='first_chapter'?'first_chapter':'sample',
     // NL-013 D-05: the chapter identity is derived by the Host from the persisted run
     // scope. The producer does not state it.
     chapter_id:null,input_digest:mapping.execution.input_digest,output_digest:receipt.source_digest,
     quality_digest:receipt.parts.find(p=>p.slot==='rights_quality')!.sha256,parts:CreatedPreviewReceipts.parts(receipt),
     source_shot_ids:draft.storyboard.shots.map((shot:{shot_id:string})=>shot.shot_id),
     selection_reason:'完整粗剪：请检视旁白、字幕、镜头及概念说明；确认后才采用到工程。',allowed_choices:['accept_and_adopt','changes_requested','reject'],
     impact,step_id:mapping.execution.step_id,attempt:mapping.execution.attempt},caller);
    source.prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:pkg.package_id,package_version:pkg.version,receipt_digest:receipt.receipt_digest});
    this.#assertLease(input,lease,controller.signal);
    if(!this.o.revisions.completeCallback(input.job_id,lease.owner,lease.attempt,'succeeded','known',JSON.stringify({kind:'local.prepared-preview@1',receipt_digest:receipt.receipt_digest}),'PREVIEW_READY'))throw Error('Preview settlement rejected');
    this.o.revisions.appendJobEvent(input.job_id,'succeeded',new Date().toISOString(),{message:'Full rough cut available for review; source not adopted'},true);
   });settled=true;
  }catch(error){
   // Close first; if cleanup is uncertain, never requeue or pretend the renderer died.
   let cleanupFailed=Boolean(preview?.retainedStaging().length);
   try{await preview?.close();preview=undefined;}catch{cleanupFailed=true;}
   const current=this.o.revisions.readJob(input.job_id);
   if(current?.lease_owner===lease.owner&&current.attempt===lease.attempt){
    if(current.state==='cancel_requested'&&!cleanupFailed){this.o.revisions.atomic(()=>{
     if(this.o.revisions.completeCancelledCallback(input.job_id,lease.owner,lease.attempt))this.o.revisions.appendJobEvent(input.job_id,'cancelled',new Date().toISOString(),{},true);
    });settled=true;}
    else if((this.#closed||this.#runState(input)==='paused')&&!cleanupFailed){/* requeue after proof cleanup below */}
    else {
     const details=error instanceof ProductError?error.details:undefined;
     const renderer=details&&typeof details.renderer_code==='string'&&/^[A-Z0-9_]{1,64}$/.test(details.renderer_code)?details.renderer_code:undefined;
     await this.#repo.transaction(tx=>{
      const state=cleanupFailed?'attention':'failed',reason=cleanupFailed?'PREVIEW_CLEANUP_REQUIRED':'PREVIEW_FAILED';
      const receipt={kind:'local.prepared-preview@1',error_code:error instanceof ProductError?error.code:'PREVIEW_FAILED',...(renderer?{renderer_code:renderer}:{})};
      // completeCallback is the existing transaction-joining CAS. recordCallback
      // owns BEGIN itself and must never be nested inside this checkpoint commit.
      const changed=this.o.revisions.completeCallback(input.job_id,lease.owner,lease.attempt,state,'known',JSON.stringify(receipt),reason);
      if(changed){this.o.revisions.appendJobEvent(input.job_id,state,new Date().toISOString(),{message:reason,...(renderer?{renderer_code:renderer}:{})},true);
       if(!cleanupFailed)this.#recordFailedStep(tx,input);
      }
     });settled=true;
    }
   }
   if(cleanupFailed)throw new ProductError('CAPABILITY_UNAVAILABLE','Preview cleanup requires reconciliation');
  }finally{
   clearInterval(heartbeat);
   await preview?.close();if(read)await verifier.release(read.proof);if(facts)source.facts.release(facts);
   if((this.#closed||this.#runState(input)==='paused')&&!settled&&this.o.jobs.holdsLease(input.job_id,lease))this.o.jobs.releaseLease(input.job_id,lease.owner);
  }
 }
 close():Promise<void>{return this.#close??=(async()=>{this.#closed=true;if(this.#timer)clearInterval(this.#timer);this.#timer=undefined;
  await this.#starting;const active=this.#active;if(active){active.controller.abort();await active.done;}if(this.#fatal)throw this.#fatal;})();}
}
