import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import type {TaskPrepare,RenderSpec} from '../../../src/contracts/agent-driven-types.js';
import {RevisionStore} from '../../../src/host/projects/revision-store.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import {CreatedTaskStore} from '../../../src/host/agent-driven/created-task-store.js';
import {CreatedTaskWorker,type CreatedTaskProcessor} from '../../../src/host/agent-driven/created-task-worker.js';
import {CreatedTaskApplication,type CreatedTaskApplicationProcessor} from '../../../src/host/agent-driven/created-task-application.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {ProjectCreationStore} from '../../../src/host/projects/project-creation-store.js';
import {FixedWorkflowService} from '../../../src/host/creative/fixed-workflow-service.js';
import {TestAdoptionAuthority} from '../product/support/fixtures.js';

const vectors=JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8')).vectors as {id:string;value:unknown}[];
const taskVector=structuredClone(vectors.find(v=>v.id==='definition:TaskPrepare:valid')!.value) as TaskPrepare;
const renderSpec=structuredClone(vectors.find(v=>v.id==='definition:RenderSpec:valid')!.value) as RenderSpec;

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(check:()=>boolean){const end=Date.now()+5000;while(!check()&&Date.now()<end)await sleep(10);expect(check()).toBe(true);}
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}

/** Real SQLite, real lease CAS, real created-task journal. Only the reservation authority
 * and the processor are fixture-only; no media, no provider, no render is produced. */
function fixture(){
 const revisions=new RevisionStore(),jobs=new PersistentJobStore(revisions);
 const tasks=new CreatedTaskStore(revisions,{assertAllowed:()=>{},bindStep:()=>{},assertPrepared:()=>{throw Error('no prepared producer');}});
 const reserve=(name:string,kind:'assemble_draft'|'render_snapshot'='assemble_draft')=>{
  const input=structuredClone(taskVector);
  input.meta.idempotency_key=name;input.meta.correlation_id=name;input.execution.run_id=name;
  if(kind==='render_snapshot'){input.kind='render_snapshot';input.render_spec=structuredClone(renderSpec);}
  return tasks.reserve(input,'owner',{job_kind:kind==='render_snapshot'?'render':'snapshot_publish',max_attempts:3}).task;
 };
 const events=(jobId:string)=>revisions.compose(db=>Number(db.prepare('SELECT count(*) AS n FROM job_event WHERE job_id=?').get(jobId)?.n));
 return {revisions,jobs,tasks,reserve,events};
}

it('settles an expired preparation lease during the run-time poll, with no Host restart',async()=>{
 const f=fixture(),draft=f.reserve('runtime-draft'),gate=deferred();
 f.jobs.acquireLease(draft.job_id,{owner:'lost-worker',leaseMs:1,now:new Date(Date.now()-5000)});
 const settled:string[]=[];let executed=0;
 const processor:CreatedTaskProcessor={
  recover:()=>{f.tasks.reapExpired((_db,task,state)=>{settled.push(`${task.job_id}:${state}`);});},
  execute:async(task,lease)=>{executed++;await gate.promise;f.jobs.recordCallback(task.job_id,lease,{state:'succeeded'});},
  failed:async()=>{throw Error('unexpected failure settlement');},
 };
 const worker=new CreatedTaskWorker(f.revisions,f.tasks,f.jobs,processor,{pollMs:10});
 try{
  // Nothing has settled yet: the expired lease is still there, exactly as the Host left it.
  expect(f.revisions.readJob(draft.job_id)).toMatchObject({state:'running',lease_owner:'lost-worker'});
  worker.start();
  await until(()=>executed===1);
  expect(settled).toEqual([`${draft.job_id}:pending`]);
  expect(f.revisions.readJob(draft.job_id)).toMatchObject({state:'running',attempt:2});
  gate.resolve();await until(()=>worker.activeCount===0);
  expect(f.revisions.readJob(draft.job_id)?.state).toBe('succeeded');
 }finally{gate.resolve();await worker.close();f.revisions.close();}
});

it('settles an ownerless cancellation at run time and never requeues it',async()=>{
 const f=fixture(),cancelled=f.reserve('runtime-cancel');let executed=0;
 const settled:string[]=[];
 // A queued job that was never taken: the cancellation has no lease to expire.
 expect(f.jobs.requestCancel(cancelled.job_id).state).toBe('cancel_requested');
 const before=f.events(cancelled.job_id);
 const processor:CreatedTaskProcessor={
  recover:()=>{f.tasks.reapExpired((_db,task,state)=>{settled.push(`${task.job_id}:${state}`);});},
  execute:async()=>{executed++;},
  failed:async()=>{throw Error('unexpected failure settlement');},
 };
 const worker=new CreatedTaskWorker(f.revisions,f.tasks,f.jobs,processor,{pollMs:10});
 try{
  worker.start();
  await until(()=>f.revisions.readJob(cancelled.job_id)?.state==='cancelled');
  expect(settled).toEqual([`${cancelled.job_id}:cancelled`]);
  expect(f.revisions.readJob(cancelled.job_id)).toMatchObject({state:'cancelled',lease_owner:null,lease_expires_at:null});
  expect(f.events(cancelled.job_id)).toBe(before+1);
  await sleep(60);
  // A settled cancellation is never taken again.
  expect(executed).toBe(0);
 }finally{await worker.close();f.revisions.close();}
});

it('records a repeated cancellation once and leaves a settled job alone',()=>{
 const f=fixture(),job=f.reserve('repeat-cancel');
 try{
  expect(f.jobs.requestCancel(job.job_id).state).toBe('cancel_requested');
  const afterFirst=f.events(job.job_id);
  expect(f.jobs.requestCancel(job.job_id).state).toBe('cancel_requested');
  expect(f.events(job.job_id)).toBe(afterFirst);
  // The recovery settles it; a cancellation that arrives afterwards changes nothing.
  f.tasks.reapExpired(()=>{});
  expect(f.revisions.readJob(job.job_id)?.state).toBe('cancelled');
  const afterSettle=f.events(job.job_id);
  expect(f.jobs.requestCancel(job.job_id).state).toBe('cancelled');
  expect(f.events(job.job_id)).toBe(afterSettle);
 }finally{f.revisions.close();}
});

it('separates an already running render from a task that never started',()=>{
 const f=fixture(),render=f.reserve('split-render','render_snapshot'),waiting=f.reserve('split-waiting'),healthy=f.reserve('split-healthy');
 try{
  f.jobs.acquireLease(render.job_id,{owner:'lost-renderer',leaseMs:1,now:new Date(Date.now()-5000)});
  const liveExpiry=Date.now();
  f.jobs.acquireLease(healthy.job_id,{owner:'live-worker',leaseMs:60000});
  const settled:string[]=[];
  const count=f.tasks.reapExpired((_db,task,state)=>{settled.push(`${task.request.execution.run_id}:${state}`);});
  // Only the interrupted render is settled; the live lease and the unstarted task are not.
  expect(count).toBe(1);
  expect(settled).toEqual(['split-render:failed']);
  expect(f.revisions.readJob(render.job_id)).toMatchObject({state:'attention',terminal_reason:'RENDER_INTERRUPTED_RECONCILIATION_REQUIRED',lease_owner:null,lease_expires_at:null});
  // The unobserved renderer is never declared cancelled and never requeued for a retry.
  expect(f.revisions.readJob(waiting.job_id)).toMatchObject({state:'queued',attempt:0,lease_owner:null});
  expect(f.revisions.readJob(healthy.job_id)).toMatchObject({state:'running',lease_owner:'live-worker'});
  expect(f.revisions.readJob(healthy.job_id)!.lease_expires_at).toBeGreaterThan(liveExpiry);
  // A second pass has nothing left to settle.
  expect(f.tasks.reapExpired(()=>{throw Error('nothing may settle twice');})).toBe(0);
 }finally{f.revisions.close();}
});

it('runs the same recovery through the production composition and stops it at close',async()=>{
 const revisions=new RevisionStore(),jobs=new PersistentJobStore(revisions);
 const plain=new CreatedTaskStore(revisions,{assertAllowed:()=>{},bindStep:()=>{},assertPrepared:()=>{throw Error('no prepared producer');}});
 const reserve=(name:string,kind:'assemble_draft'|'render_snapshot'='assemble_draft')=>{
  const input=structuredClone(taskVector);
  input.meta.idempotency_key=name;input.meta.correlation_id=name;input.execution.run_id=name;
  if(kind==='render_snapshot'){input.kind='render_snapshot';input.render_spec=structuredClone(renderSpec);}
  return plain.reserve(input,'owner',{job_kind:kind==='render_snapshot'?'render':'snapshot_publish',max_attempts:3}).task;
 };
 const repository=new ProductSqliteRepository(revisions),authority=new CreativeProjectAuthority(new ProjectCreationStore(revisions));
 const workflow=new FixedWorkflowService({repository,adoption:new TestAdoptionAuthority(),facts:{readProjectFacts:async()=>({project_id:'id1',exists:true,project_revision:1,control_revision:0,source_digest:'a'.repeat(64),snapshot_id:'id1',rights_authorized:true,rights_reason:'fixture eligibility only',capability_available:true,capability_fingerprint:'a'.repeat(64),capability_reason:'fixture producer registration only'})}});
 let recoveries=0,executed=0;const settled:string[]=[];
 let app!:CreatedTaskApplication;
 const processor:CreatedTaskApplicationProcessor={
  recover:()=>{recoveries++;app.tasks.reapExpired((_db,task,state)=>{settled.push(`${task.request.execution.run_id}:${state}`);});},
  execute:async(task,lease)=>{executed++;jobs.recordCallback(task.job_id,lease,{state:'succeeded'});},
  failed:async()=>{throw Error('unexpected failure settlement');},
  assertPrepared:()=>{throw Error('no prepared producer');},
 };
 app=new CreatedTaskApplication({revisions,repository,workflow,authority,jobs,worker:{pollMs:10},createProcessor:()=>processor});
 try{
  const render=reserve('app-render','render_snapshot');
  jobs.acquireLease(render.job_id,{owner:'lost-renderer',leaseMs:1,now:new Date(Date.now()-5000)});
  // The start-up pass settles it, exactly as before NL-011.
  app.recoverBeforeGeneric();
  expect(settled).toEqual(['app-render:failed']);
  expect(revisions.readJob(render.job_id)).toMatchObject({state:'attention',terminal_reason:'RENDER_INTERRUPTED_RECONCILIATION_REQUIRED'});

  // The run-time cycle is the same recovery: no Host restart, no second timer.
  const draft=reserve('app-draft');
  jobs.acquireLease(draft.job_id,{owner:'lost-worker',leaseMs:1,now:new Date(Date.now()-5000)});
  app.start();
  await until(()=>executed===1);
  expect(settled).toEqual(['app-render:failed','app-draft:pending']);
  expect(revisions.readJob(draft.job_id)).toMatchObject({state:'succeeded',attempt:2});

  // After close nothing may settle: the database this recovery writes is closing.
  await app.close();
  const afterClose=recoveries;
  const late=reserve('app-after-close','render_snapshot');
  jobs.acquireLease(late.job_id,{owner:'lost-renderer',leaseMs:1,now:new Date(Date.now()-5000)});
  await sleep(120);
  expect(recoveries).toBe(afterClose);
  expect(revisions.readJob(late.job_id)).toMatchObject({state:'running',lease_owner:'lost-renderer'});
  expect(()=>app.recoverBeforeGeneric()).toThrow('Created task application is closed');
  expect(()=>app.start()).toThrow('Created task application is closed');
 }finally{await app.close().catch(()=>undefined);revisions.close();}
});
