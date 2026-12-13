import {randomUUID} from 'node:crypto';
import type {RevisionStore} from '../projects/revision-store.js';
import type {PersistentJobStore,LeaseIdentity} from '../persistent-job-store.js';
import type {CreatedTaskStore,TaskReservation} from './created-task-store.js';

/** Actual processors MUST validate Run/rights/live bytes and settle using the existing
 * job + workflow/Coordinator authorities. Scheduler never fabricates a success. */
export interface CreatedTaskProcessor {
 recover():void;
 execute(task:TaskReservation,lease:LeaseIdentity,signal:AbortSignal):Promise<void>;
 failed(task:TaskReservation,lease:LeaseIdentity,error:unknown):Promise<void>;
}
export interface CreatedTaskWorkerOptions {
 readonly capacity?:number;readonly pollMs?:number;readonly leaseMs?:number;
 readonly diagnostic?:(event:{code:string;job_id:string|null})=>void;
 /** R0-M01: the same-database graceful release. On shutdown the worker must return the live
  * lease AND its durable workflow checkpoint to a resumable state in ONE transaction, so a
  * reopened database never shows a queued job that still owns a running checkpoint. The
  * application that owns the workflow authority supplies this composition; without it the
  * worker keeps the legacy lease-only release and the split stays possible. */
 readonly gracefulRelease?:(task:TaskReservation,lease:LeaseIdentity)=>void;
}
/** One scheduler over original durable jobs. The pump never awaits a render: a free
 * slot can start the next job even while another slot is busy. No second queue/DB. */
export class CreatedTaskWorker {
 readonly #owner='created_worker_'+randomUUID().replaceAll('-','');
 readonly #active=new Map<string,{controller:AbortController;done:Promise<void>;lease:LeaseIdentity}>();
 readonly #capacity:number;readonly #leaseMs:number;readonly #pollMs:number;
 #timer:ReturnType<typeof setInterval>|undefined;#closed=false;#pumping=false;#close:Promise<void>|undefined;
 constructor(private readonly revisions:RevisionStore,private readonly tasks:CreatedTaskStore,private readonly jobs:PersistentJobStore,private readonly processor:CreatedTaskProcessor,private readonly options:CreatedTaskWorkerOptions={}){
  this.#capacity=options.capacity??2;this.#leaseMs=options.leaseMs??30000;this.#pollMs=options.pollMs??250;
  if(!Number.isSafeInteger(this.#capacity)||this.#capacity<1||this.#capacity>2||!Number.isSafeInteger(this.#leaseMs)||this.#leaseMs<30||!Number.isSafeInteger(this.#pollMs)||this.#pollMs<1)throw Error('Invalid created task worker configuration');
 }
 start(){if(this.#closed)throw Error('Created task worker is closed');if(this.#timer)return;this.#timer=setInterval(()=>this.drain(),this.#pollMs);this.#timer.unref();this.drain();}
 #diagnostic(code:string,job_id:string|null){
  try{if(this.options.diagnostic){this.options.diagnostic({code,job_id});return;}}catch{/* a broken observer cannot consume a slot */}
  console.error(JSON.stringify({source:'created-task-worker',code,job_id}));
 }
 drain():void {
  if(this.#closed||this.#pumping)return;
  this.#pumping=true;
  try{
   const recovery:unknown=this.processor.recover();
   if(recovery&&typeof (recovery as {then?:unknown}).then==='function'){void Promise.resolve(recovery).catch(()=>{});throw Error('Task recovery must be synchronous');}
   // Cancellation/lease fencing follows the ordinary poll cadence rather than
   // waiting up to a third of a long lease for the renewal heartbeat.
   for(const [jobId,entry] of this.#active){if(!this.jobs.holdsLease(jobId,entry.lease))entry.controller.abort(Error('Task cancelled or lease lost'));}
   const free=this.#capacity-this.#active.size;if(free<=0)return;
   // NL-011-A4: the shared media admission decides which job may start. This worker does
   // not pick its own queue: it asks the one authority that owns the budget, and the
   // global head decides. A refusal is a wait, not a failure — the budget is spent, the
   // head belongs to another producer, or the write lock was busy. The next poll asks
   // again, and the producer keeps its own poll, throttle, settlement and recovery.
   for(let slot=0;slot<free;slot++){
    // The head is read first and then asked for by name. A worker that is already
    // running the head must not take it a second time, and a head that moved in between
    // is refused rather than replaced. Neither narrows the global queue: the head is
    // still the one the admission computes.
    let head:ReturnType<PersistentJobStore['mediaHead']>;
    try{head=this.jobs.mediaHead();}
    catch{this.#diagnostic('TASK_ADMISSION_FAILED',null);break;}
    if(head===undefined)break;
    if(head.producer!=='created_task')break;// another producer's head; its owner takes it
    if(this.#active.has(head.job_id))break;// already running it; do not churn the attempt
    let claim:ReturnType<PersistentJobStore['claimMedia']>;
    try{claim=this.jobs.claimMedia({owner:this.#owner,leaseMs:this.#leaseMs,producer:'created_task',expectJobId:head.job_id});}
    catch{this.#diagnostic('TASK_ADMISSION_FAILED',null);break;}
    if(!claim.claimed)break;
    const id=claim.job_id!;
    try{
     const principal=this.#principalOf(id);
     const task=this.tasks.read(id,principal);
     const job=this.revisions.readJob(id);if(!job||job.lease_owner!==this.#owner||job.state!=='running')throw Error('Acquired task lease disappeared');
     const lease={owner:this.#owner,attempt:job.attempt},controller=new AbortController();
     // Register before entering any processor or observer. Synchronous throws and
     // immediate resolve must still release exactly this registered slot.
     const done=Promise.resolve().then(()=>this.#execute(task,lease,controller)).finally(()=>{this.#active.delete(id);if(!this.#closed)queueMicrotask(()=>this.drain());});
     this.#active.set(id,{controller,done,lease});
    }catch{
     // The lease is already committed. Hand it back, or the slot would stay busy for a
     // task that never starts.
     try{if(this.jobs.holdsLease(id,{owner:this.#owner,attempt:this.revisions.readJob(id)?.attempt??0}))this.jobs.releaseLease(id,this.#owner);}catch{/* the lease expires on its own */}
     this.#diagnostic('TASK_CLAIM_FAILED',id);
    }
   }
  }catch{this.#diagnostic('TASK_QUEUE_READ_FAILED',null);}
  finally{this.#pumping=false;}
 }
 /** The principal that owns a task, read from the producer's own immutable input row. */
 #principalOf(jobId:string):string{
  const row=this.revisions.compose(db=>db.prepare('SELECT principal_id FROM created_task_input WHERE job_id=?').get(jobId));
  if(!row)throw Error('The admitted task has no producer input');
  return String(row.principal_id);
 }
 async #execute(task:TaskReservation,lease:LeaseIdentity,controller:AbortController):Promise<void>{
  const heartbeat=setInterval(()=>{
   try{if(!this.jobs.renewLease(task.job_id,lease,this.#leaseMs))controller.abort(Error('Task lease lost'));}
   catch{controller.abort(Error('Task lease renewal unavailable'));this.#diagnostic('TASK_LEASE_RENEWAL_FAILED',task.job_id);}
  },Math.max(1,Math.floor(this.#leaseMs/3)));heartbeat.unref();
  try{
   if(controller.signal.aborted)throw controller.signal.reason;
   if(!this.jobs.holdsLease(task.job_id,lease))throw Error('Task lease is no longer current');
   await this.processor.execute(task,lease,controller.signal);
   const current=this.revisions.readJob(task.job_id);
   if(current?.lease_owner===lease.owner&&current.attempt===lease.attempt&&(current.state==='cancel_requested'||!this.#closed&&current.state==='running'))throw Error('Task processor returned without durable settlement');
  }catch(error){
   try{
    const before=this.revisions.readJob(task.job_id);
    const ownedCancellation=before?.state==='cancel_requested'&&before.lease_owner===lease.owner&&before.attempt===lease.attempt;
    // Shutdown alone requeues unfinished local work; an actual user cancellation
    // must still converge through its original callback authority before DB close.
    if(!this.#closed||ownedCancellation){
     await this.processor.failed(task,lease,error);
     const after=this.revisions.readJob(task.job_id);
     if(after?.lease_owner===lease.owner&&after.attempt===lease.attempt&&['running','cancel_requested'].includes(after.state))this.#diagnostic('TASK_PROCESSOR_NOT_SETTLED',task.job_id);
    }
   }catch{this.#diagnostic('TASK_FAILURE_SETTLEMENT_FAILED',task.job_id);}
  }finally{
   clearInterval(heartbeat);
   // Closing retains restartable work rather than converting it to success. Release
   // only this live identity; a reclaimed lease or user cancellation stays untouched.
   // The graceful composition also returns the workflow checkpoint to pending inside the
   // SAME transaction, so a reopened database cannot split the two states.
   if(this.#closed){try{
    if(this.options.gracefulRelease)this.options.gracefulRelease(task,lease);
    else if(this.jobs.holdsLease(task.job_id,lease))this.jobs.releaseLease(task.job_id,lease.owner);
   }catch{this.#diagnostic('TASK_SHUTDOWN_RELEASE_FAILED',task.job_id);}}
  }
 }
 close():Promise<void>{
  if(this.#close)return this.#close;
  this.#closed=true;if(this.#timer)clearInterval(this.#timer);this.#timer=undefined;
  for(const running of this.#active.values())running.controller.abort(Error('Created task worker stopping'));
  // The Host must await this before closing SQLite. No five-second detach: media
  // processes/processor cleanup must acknowledge cancellation before DB disposal.
  return this.#close=Promise.allSettled([...this.#active.values()].map(entry=>entry.done)).then(()=>undefined);
 }
 get activeCount(){return this.#active.size;}
}
