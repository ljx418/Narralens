/** Local operator recovery, never an automatic crash retry or a public API. */
import {closeSync,lstatSync,readFileSync,existsSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {RevisionStore} from '../src/host/projects/revision-store.js';
import {acquireRuntimeLock,openRuntimeLock,readRuntimeState,runtimeRoot} from '../src/host/agent-driven/owned-runtime.js';

type Event={time:number;event:string;cache?:string;resource_stop?:string[];reasons?:string[];remaining_owned?:number[];pids?:number[]};
const allowed=new Set(['WSL_MEMORY_RESERVE','WINDOWS_MEMORY_RESERVE','CACHE_GROWTH_LIMIT','OWNED_TREE_RSS_LIMIT','CACHE_DISK_RESERVE','C_DISK_RESERVE','CACHE_SIZE_LIMIT']);
export function verifyObservedStop(events:Event[],root:string,pid:number,startedAt:string,absent:(pid:number)=>boolean){
 const pre=events[0],last=events.at(-1),cleanup=[...events].reverse().find(e=>e.event==='cleanup');
 if(pre?.event!=='preflight'||pre.cache!==join(root,'projects-tasks')||last?.event!=='finished'||!last.resource_stop?.length||last.resource_stop.some(x=>!allowed.has(x))||cleanup?.remaining_owned?.length!==0)throw Error('STOP_PROOF_INCOMPLETE');
 if(!Number.isFinite(last.time)||last.time*1000<Date.parse(startedAt)||!Number.isFinite(cleanup.time)||cleanup.time>last.time)throw Error('STOP_PROOF_TIME');
 const stop=[...events].reverse().find(e=>e.event==='resource_stop');
 if(!stop||JSON.stringify(stop.reasons)!==JSON.stringify(last.resource_stop)||stop.time>cleanup.time)throw Error('STOP_PROOF_INCOMPLETE');
 const reaped=events.filter(e=>e.event==='reaped_adopted').flatMap(e=>e.pids??[]);
 if(!reaped.includes(pid)||!reaped.every(p=>Number.isSafeInteger(p)&&p>0&&absent(p)))throw Error('STOP_PROCESS_NOT_ABSENT');
 return {reasons:last.resource_stop,host_started_at:Date.parse(startedAt),stopped_at:stop.time*1000};
}
export function reconcileObservedPreview(store:RevisionStore,jobId:string,proof:{sha256:string;host_started_at:number;stopped_at:number},apply:boolean,now=new Date()){
 return store.atomic(()=>{
  const db=store.compose(db=>db);
  const row=db.prepare(`SELECT j.*,p.prepared_source_id,s.execution_json,s.project_id source_project,s.job_id parent_id,
   parent.state parent_state,parent.terminal_reason parent_reason FROM job j
   JOIN created_preview_input p ON p.job_id=j.job_id JOIN created_prepared_source s ON s.prepared_source_id=p.prepared_source_id
   JOIN job parent ON parent.job_id=s.job_id WHERE j.job_id=?`).get(jobId);
  if(!row||row.kind!=='render'||row.state!=='running'||typeof row.lease_owner!=='string'||!/^preview_worker_[a-f0-9]{32}$/.test(row.lease_owner)||typeof row.lease_expires_at!=='number'||row.lease_expires_at>now.getTime()||Number(row.attempt)>=Number(row.max_attempts)||row.project_id!==row.source_project||row.parent_state!=='succeeded'||row.parent_reason!=='SOURCE_ONLY')throw Error('PREVIEW_NOT_RECOVERABLE');
  const renewedAt=Date.parse(String(row.updated_at));
  if(!Number.isFinite(renewedAt)||!Number.isFinite(proof.host_started_at)||!Number.isFinite(proof.stopped_at)||proof.host_started_at>renewedAt||renewedAt>proof.stopped_at||Number(row.lease_expires_at)<proof.stopped_at||proof.stopped_at>now.getTime())throw Error('LEASE_NOT_BOUND_TO_OBSERVED_STOP');
  const execution=JSON.parse(String(row.execution_json));
  const run=db.prepare('SELECT state FROM cp_a0_run WHERE project_id=? AND run_id=?').get(String(row.project_id),execution.run_id);
  if(!run||!['running','waiting_user'].includes(String(run.state)))throw Error('RUN_NOT_ACTIVE');
  for(const table of ['created_preview_receipt','created_prepared_source_package'])if(db.prepare(`SELECT 1 FROM ${table} WHERE prepared_source_id=?`).get(String(row.prepared_source_id)))throw Error('PREVIEW_ALREADY_PUBLISHED');
  if(db.prepare('SELECT 1 FROM impact WHERE reference_id=?').get(String(row.prepared_source_id)))throw Error('PREVIEW_IMPACT_EXISTS');
  const result={job_id:jobId,prepared_source_id:String(row.prepared_source_id),attempt:Number(row.attempt),lease_expires_at:Number(row.lease_expires_at),proof_sha256:proof.sha256,applied:apply};
  if(apply){
   if(!store.requeueExpiredObservedLease(jobId,row.lease_owner,Number(row.attempt),Number(row.lease_expires_at),now))throw Error('LEASE_CAS_LOST');
   store.appendJobEvent(jobId,'queued',now.toISOString(),{message:'Operator reconciled observed resource stop; previous owner reaped; same input, attempts preserved; proof sha256='+proof.sha256},true);
  }
  return result;
 });
}
function main(){
 const [rootArg,logArg,jobId,flag]=process.argv.slice(2);
 if(!rootArg||!logArg||!jobId||!/^job_[a-f0-9]{32}$/.test(jobId??'')||(flag!==undefined&&flag!=='--apply'))throw Error('Usage: ROOT GUARD_LOG JOB_ID [--apply]; default dry run');
 const root=runtimeRoot(rootArg),fd=openRuntimeLock(root);
 try{
  if(!acquireRuntimeLock(fd))throw Error('HOST_LOCK_HELD');
  const old=readRuntimeState(root);if(!old||existsSync('/proc/'+old.pid))throw Error('HOST_NOT_ABSENT');
  const log=resolve(logArg),st=lstatSync(log);
  if(!st.isFile()||st.isSymbolicLink()||realpathSync(log)!==log||st.size>8*1024*1024)throw Error('INVALID_STOP_LOG');
  const bytes=readFileSync(log),events=bytes.toString('utf8').trim().split('\n').map(line=>JSON.parse(line) as Event);
  const observed=verifyObservedStop(events,root,old.pid,old.started_at,pid=>!existsSync('/proc/'+pid));
  const dbPath=join(root,'host.sqlite');if(!lstatSync(dbPath).isFile()||realpathSync(dbPath)!==dbPath)throw Error('DATABASE_ALIAS');
  const store=new RevisionStore(dbPath);
  try{console.log(JSON.stringify(reconcileObservedPreview(store,jobId,{...observed,sha256:createHash('sha256').update(bytes).digest('hex')},flag==='--apply')));}
  finally{store.close();}
 }finally{closeSync(fd);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
