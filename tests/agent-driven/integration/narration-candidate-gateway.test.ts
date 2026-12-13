import {it,expect,afterEach} from 'vitest';
import {createServer,type Server} from 'node:http';
import {mkdtemp,rm,mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {NarralensHost} from '../../../src/host/server.js';
import {ProjectCatalog} from '../../../src/host/projects/project-catalog.js';
import {CreationApplication} from '../../../src/host/agent-driven/creation-application.js';
import {styleDigest} from '../../../src/host/creative/digest.js';
import {NarrationSubmissionLedgerStore,readNarrationSubmissionState} from '../../../src/host/media/narration-ledger.js';
import {narrationRequestDigest} from '../../../src/host/media/draqiva-narration.js';
import type {IntakePut,Intake,Decision,JobReceipt} from '../../../src/contracts/agent-driven-types.js';

/**
 * `workbench.v1/narration.candidate.prepare` over the REAL Gateway path.
 *
 * The project is a real created project, the UI session is the real independent delegate
 * obtained through the native ticket exchange, and every call travels through
 * `/narralens/api/ui/call`. The voice service is a loopback `node:http` fixture speaking
 * the routes the Draqiva adapter reads, and the audio is a synthetic PCM WAV this file
 * builds: no shared service is started or stopped, no real voice profile is used, no model
 * is downloaded and nothing is rendered.
 */

const vendorRoot='/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';
const MODEL_REVISION='29e01c4e8d000f4bcd70751be16fa94bf3d85a18';
const WORKFLOW_VERSION='cosyvoice3-narration-1';
const VOICE_ID='fixture_voice';
const PURPOSE='narralens-local-narration';
const TEXT='这是一段只用于本机测试的合成旁白文本。';
const OTHER_TEXT='这是另一段只用于本机测试的合成旁白文本。';

const sha256=(value:string|Uint8Array):string=>createHash('sha256').update(value).digest('hex');

/** A complete PCM WAV built here: 16 kHz, mono, 16-bit, 1600 frames (0.1 s). */
function pcmWav(sampleRate=16_000,channels=1,bits=16,frames=1_600):Uint8Array{
 const blockAlign=(channels*bits)/8,dataBytes=frames*blockAlign;
 const buffer=Buffer.alloc(44+dataBytes);
 buffer.write('RIFF',0,'ascii');buffer.writeUInt32LE(36+dataBytes,4);buffer.write('WAVE',8,'ascii');
 buffer.write('fmt ',12,'ascii');buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);
 buffer.writeUInt16LE(channels,22);buffer.writeUInt32LE(sampleRate,24);buffer.writeUInt32LE(sampleRate*blockAlign,28);
 buffer.writeUInt16LE(blockAlign,32);buffer.writeUInt16LE(bits,34);buffer.write('data',36,'ascii');buffer.writeUInt32LE(dataBytes,40);
 for(let index=0;index<dataBytes;index+=1)buffer[44+index]=(index*7)%251;
 return new Uint8Array(buffer);
}

interface ServiceState{
 readonly posts:string[];
 /** The service takes the submission and then drops the connection without answering. */
 dropAfterPost?:boolean;
 /** The service is not listening at all: every connection dies before any answer. */
 refuse?:boolean;
 /** Consumed one status read at a time; `status` is used once it is empty. */
 readonly statusQueue:string[];
 status:string;
 readonly audio:Uint8Array;
 taskId:string;
 readonly promptId:string;
 /** Runs synchronously before a request is answered, so a case can change the Host's
  * state inside a precise window of the real call chain. */
 onRequest?:(path:string)=>void;
}

const servers:Server[]=[];
const roots:string[]=[];
afterEach(async()=>{
 for(const server of servers.splice(0))await new Promise<void>(done=>server.close(()=>done()));
 for(const root of roots.splice(0))await rm(root,{recursive:true,force:true});
});

async function startDraqiva(state:ServiceState):Promise<string>{
 const server=createServer((request,response)=>{
  const path=new URL(request.url??'/','http://127.0.0.1').pathname;
  if(state.refuse){request.socket.destroy();return;}
  state.onRequest?.(path);
  const json=(code:number,body:unknown):void=>{const payload=JSON.stringify(body);response.writeHead(code,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)});response.end(payload);};
  const failure=(code:number,error:string):void=>json(code,{error:{code,message:'never published'}});
  const record=():Record<string,unknown>=>({task_id:state.taskId,prompt_id:state.promptId,voice_id:VOICE_ID,
   workflow_version:WORKFLOW_VERSION,workflow_sha256:sha256('workflow'),model_revision:MODEL_REVISION,
   status:state.status,created_at:'2026-12-08T00:00:00+00:00',error:null,result:null});
  if(request.method==='GET'&&path==='/health'){json(200,{status:'ok',service:'draqiva'});return;}
  if(request.method==='GET'&&path==='/health/comfyui'){
   json(200,{status:'ok',version:'0.3.0',workflow_version:WORKFLOW_VERSION,workflow_sha256:sha256('workflow'),model_revision:MODEL_REVISION});return;}
  if(request.method==='GET'&&path===`/api/v1/voices/${VOICE_ID}`){
   json(200,{voice_id:VOICE_ID,display_name:'Fixture voice',reference_text:'参考文本',authorization_status:'authorized',
    authorization_scope:PURPOSE,reference_sha256:sha256('reference-bytes')});return;}
  if(request.method==='POST'&&path==='/api/v1/voiceover/generate'){
   const chunks:Buffer[]=[];
   request.on('data',(chunk:Buffer)=>chunks.push(chunk));
   request.on('end',()=>{
    state.posts.push(Buffer.concat(chunks).toString('utf8'));
    // The submission was received. The connection dies before any answer is written.
    if(state.dropAfterPost){response.destroy();return;}
    state.status='SUBMITTED';json(202,record());
   });
   return;}
  const task=/^\/api\/v1\/tasks\/([^/]+)(\/result|\/audio)?$/.exec(path);
  if(request.method==='GET'&&task){
   const id=task[1]!,suffix=task[2];
   if(id!==state.taskId){failure(404,'TASK_NOT_FOUND');return;}
   if(!suffix){
    if(state.statusQueue.length)state.status=state.statusQueue.shift() as string;
    json(200,record());return;}
   if(state.status!=='COMPLETED'){failure(409,'TASK_NOT_READY');return;}
   if(suffix==='/result'){
    const frames=(state.audio.byteLength-44)/2;
    json(200,{duration_seconds:frames/16_000,sample_rate:16_000,channels:1,bits_per_sample:16,format:'wav',
     sha256:sha256(state.audio),bytes:state.audio.byteLength,task_id:state.taskId,prompt_id:state.promptId,
     download_url:`/api/v1/tasks/${state.taskId}/audio`});
    return;}
   response.writeHead(200,{'Content-Type':'audio/wav','Content-Length':state.audio.byteLength});
   response.end(Buffer.from(state.audio));return;}
  failure(404,'NOT_FOUND');
 });
 servers.push(server);
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',()=>done()));
 const address=server.address();
 if(!address||typeof address==='string')throw new Error('the fixture did not bind');
 return `http://127.0.0.1:${address.port}`;
}

interface Fixture{
 readonly host:NarralensHost;
 readonly app:CreationApplication;
 readonly projectId:string;
 readonly sourceRoot:string;
 readonly attemptRoot:string;
 readonly state:ServiceState;
 /** A trusted-UI delegate of another principal, for the ownership proofs. */
 readonly otherUi:(path:string,body?:unknown)=>Promise<Response>;
 readonly call:(surface:string,operation:string,input:unknown)=>Promise<Response>;
 /** The same call, with a caller-side signal: the client may lose the answer on purpose. */
 readonly callAbortable:(surface:string,operation:string,input:unknown,signal:AbortSignal)=>Promise<Response>;
 /** The trusted-UI credential the delegate was opened with, so a case can end that session. */
 readonly humanToken:string;
 readonly close:()=>Promise<void>;
}

async function fixture(options:{readonly narration:boolean;readonly state?:ServiceState}):Promise<Fixture>{
 const root=await mkdtemp(join(tmpdir(),'narralens-narration-candidate-'));
 roots.push(root);
 const sourceRoot=join(root,'input'),storageRoot=join(root,'prepared-assets');
 await mkdir(sourceRoot,{mode:0o700});
 const state:ServiceState=options.state??{posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-1',promptId:'prompt-fixture-1'};
 const baseUrl=await startDraqiva(state);
 let app!:CreationApplication;
 const host=new NarralensHost({catalog:new ProjectCatalog(new Map()),dbPath:join(root,'host.sqlite'),snapshotsRoot:join(root,'snapshots'),
  adoptionStagingRoot:join(root,'stage'),migrationsRoot:join(root,'migrations'),derivedRoot:join(root,'derived'),
  openFilmVendorRoot:vendorRoot,isolatedStudioRuntimeRoot:join(root,'studio-runtime'),
  agentApplication:instance=>app=new CreationApplication(instance,{createdRoot:join(root,'projects'),vendorRoot,worker:{pollMs:10},
   localAssets:{sourceRoot,storageRoot},
   ...(options.narration?{narration:{baseUrl,voiceId:VOICE_ID,authorizationPurpose:PURPOSE,modelRevision:MODEL_REVISION,waitBudgetMs:2_000,pollIntervalMs:20}}:{})})});
 await host.listen(0);
 const driver=app.auth.issue({principal_id:'owner',channel:'authenticated',expires_at:Date.now()+300000});
 const human=app.auth.issue({principal_id:'owner',channel:'trusted_ui',expires_at:Date.now()+300000});
 const outsider=app.auth.issue({principal_id:'other',channel:'trusted_ui',expires_at:Date.now()+300000});
 const ui=(path:string,body?:unknown)=>fetch(host.origin+path,{method:body===undefined?'GET':'POST',
  headers:{Origin:host.origin,Cookie:app.auth.cookieName+'='+human.token,'X-Narralens-CSRF':human.csrf!,...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const otherUi=(path:string,body?:unknown)=>fetch(host.origin+path,{method:body===undefined?'GET':'POST',
  headers:{Origin:host.origin,Cookie:app.auth.cookieName+'='+outsider.token,'X-Narralens-CSRF':outsider.csrf!,...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const vectors=JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8')) as {vectors:{id:string;value:unknown}[]};
 const input=structuredClone(vectors.vectors.find(v=>v.id==='definition:IntakePut:valid')!.value) as IntakePut;
 input.intake_id=null;input.base_version=0;input.brief.local_asset_ids=[];input.brief.narration_asset_id=null;
 Object.assign(input.brief.content_brief.material_strategy,{asset_ids:[],narration_asset_id:null,rights_refs:[]});
 input.brief.content_brief.script_ref=null;input.brief.content_brief.style.style_digest=styleDigest(input.brief.content_brief.style);
 const posted=await fetch(host.origin+'/api/agent/v1/intakes',{method:'POST',headers:{Origin:host.origin,Authorization:'Bearer '+driver.token,'Content-Type':'application/json'},body:JSON.stringify(input)});
 if(posted.status!==200)throw new Error('The fixture intake was not accepted');
 const intake=await posted.json() as Intake;
 const confirmed=await ui('/api/agent/v1/intakes/'+intake.intake_id+'/decision',{meta:{idempotency_key:'fixture-confirm',correlation_id:'fixture-confirm'},intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'});
 if(confirmed.status!==200)throw new Error('The fixture confirmation was not accepted');
 const decision=await confirmed.json() as Decision;
 const projectResponse=await fetch(host.origin+'/api/agent/v1/projects',{method:'POST',headers:{Origin:host.origin,Authorization:'Bearer '+driver.token,'Content-Type':'application/json'},body:JSON.stringify({meta:{idempotency_key:'fixture-create',correlation_id:'fixture-create'},intake_id:intake.intake_id,intake_version:intake.version,decision_id:decision.decision_id})});
 if(projectResponse.status!==202)throw new Error('The fixture creation was not accepted');
 let job=await projectResponse.json() as JobReceipt;
 const until=Date.now()+30000;
 while(Date.now()<until&&job.state!=='succeeded'){
  if(['failed','cancelled','attention'].includes(job.state))throw new Error('The fixture creation failed');
  await new Promise(r=>setTimeout(r,20));
  job=await (await fetch(host.origin+'/api/agent/v1/projects/'+job.project_id+'/jobs/'+job.job_id,{headers:{Origin:host.origin,Authorization:'Bearer '+driver.token}})).json() as JobReceipt;
 }
 if(job.state!=='succeeded'||!job.project_id)throw new Error('The fixture creation did not converge');
 const projectId=job.project_id;
 const opened=await ui(`/api/ui/v1/projects/${projectId}/native-open`,{});
 if(opened.status!==200)throw new Error('The fixture native open was refused');
 const entry=new URL((await opened.json() as {url:string}).url);
 const exchanged=await fetch(entry.origin+'/narralens/session/exchange',{method:'POST',headers:{Origin:entry.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket:entry.hash.slice('#native_ticket='.length)})});
 if(exchanged.status!==200)throw new Error('The fixture ticket exchange was refused');
 const grant=await exchanged.json() as {ui?:{csrf:string}};
 if(!grant.ui)throw new Error('The fixture obtained no independent UI delegate');
 const cookie=exchanged.headers.getSetCookie().find(value=>/^narralens_ui_[0-9a-f]+=/.test(value))!.split(';')[0]!;
 const call=(surface:string,operation:string,input_:unknown)=>fetch(entry.origin+'/narralens/api/ui/call',{method:'POST',
  headers:{Origin:entry.origin,Cookie:cookie,'X-Narralens-Workbench-CSRF':grant.ui!.csrf,'Content-Type':'application/json'},
  body:JSON.stringify({surface,operation,input:input_})});
 const callAbortable=(surface:string,operation:string,input_:unknown,signal:AbortSignal)=>fetch(entry.origin+'/narralens/api/ui/call',{method:'POST',
  headers:{Origin:entry.origin,Cookie:cookie,'X-Narralens-Workbench-CSRF':grant.ui!.csrf,'Content-Type':'application/json'},
  body:JSON.stringify({surface,operation,input:input_}),signal});
 return {host,app,projectId,sourceRoot,attemptRoot:join(root,'projects-narration-attempts'),state,otherUi,call,callAbortable,
  humanToken:human.token,
  close:async()=>{await host.close();}};
}

const prepare=(f:Fixture,workUnitId:string,text:string)=>f.call('workbench.v1','narration.candidate.prepare',{work_unit_id:workUnitId,text});
const read=(f:Fixture,workUnitId:string)=>f.call('workbench.v1','narration.candidate.read',{work_unit_id:workUnitId});

/** The exact shape the read-only reconciliation answers with. */
interface StatusBody{format:string;project_id:string;work_unit_id:string;state:string;next_action:string;configuration_generation:string|null}


it('refuses a principal that never owned the project and an owner whose ownership was revoked',async()=>{
 const f=await fixture({narration:true});
 try{
  // Another principal obtains no delegate for this project at all.
  const foreignOpen=await f.otherUi(`/api/ui/v1/projects/${f.projectId}/native-open`,{});
  expect(foreignOpen.status).not.toBe(200);
  // The live delegate is the owner's. Revoking that ownership while the session is open
  // is what the operation's own check must catch: nothing is read from the provider and
  // nothing is published.
  f.host.revisions.compose(db=>{db.prepare('UPDATE cp_a0_bootstrap_command SET principal_id=? WHERE reserved_project_id=?').run('someone-else',f.projectId);});
  const refused=await prepare(f,'narration-unit-owner',TEXT);
  expect(refused.status).toBe(404);
  expect((await refused.json() as {code:string}).code).toBe('NOT_FOUND');
  expect(f.state.posts).toHaveLength(0);
  // A revoked owner loses the local-material listing as well, and the source root itself
  // still holds nothing: no candidate was published.
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect(listed.status).toBe(404);
  expect(await readdir(f.sourceRoot)).toEqual([]);
 }finally{await f.close();}
},180000);

it('stays unavailable when the Host has no narration configuration',async()=>{
 const f=await fixture({narration:false});
 try{
  const refused=await prepare(f,'narration-unit-1',TEXT);
  expect(refused.status).toBe(503);
  expect((await refused.json() as {code:string}).code).toBe('CAPABILITY_UNAVAILABLE');
  // No provider read and nothing published.
  expect(f.state.posts).toHaveLength(0);
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect(listed.status).toBe(200);
  expect((await listed.json() as {items:unknown[]}).items).toEqual([]);
 }finally{await f.close();}
},180000);

it('publishes a receipt-confirmed candidate the existing local-material entry enumerates, replays it and refuses a different request',async()=>{
 const f=await fixture({narration:true});
 try{
  const before=f.host.revisions.activeCommit(f.projectId);
  const first=await prepare(f,'narration-unit-1',TEXT);
  expect(first.status).toBe(200);
  const body=await first.json() as {format:string;project_id:string;work_unit_id:string;state:string;request_sha256:string;replayed_submission:boolean;human_voice_quality_accepted:boolean;next_action:string;candidate:{relative_path:string;sha256:string;bytes:number;duration_seconds:number;kind:string;recording_origin:string}};
  expect(body.format).toBe('narralens.narration-candidate@1');
  expect(body.project_id).toBe(f.projectId);
  expect(body.work_unit_id).toBe('narration-unit-1');
  expect(body.state).toBe('ready');
  expect(body.replayed_submission).toBe(false);
  expect(body.human_voice_quality_accepted).toBe(false);
  expect(body.next_action).toBe('confirm_import');
  expect(body.request_sha256).toMatch(/^[a-f0-9]{64}$/);
  // The location is the one scope predicate's own project-partitioned path.
  expect(body.candidate.relative_path).toBe(`narralens-narration-candidates/${f.projectId}/narration-${body.candidate.sha256}.wav`);
  expect(body.candidate.sha256).toBe(sha256(f.state.audio));
  expect(body.candidate.bytes).toBe(f.state.audio.byteLength);
  expect(body.candidate.duration_seconds).toBeGreaterThan(0);
  expect(body.candidate.kind).toBe('audio');
  expect(body.candidate.recording_origin).toBe('synthetic');
  // The answer carries no absolute path, no reference sample, no credential and no text.
  const raw=JSON.stringify(body);
  expect(raw).not.toContain(f.sourceRoot);
  expect(raw).not.toContain(f.attemptRoot);
  expect(raw).not.toContain('/tmp/');
  expect(raw).not.toContain('reference_sha256');
  expect(raw).not.toContain('token');
  expect(raw).not.toContain(TEXT);
  expect(raw).not.toContain('参考文本');
  // One submission, and the published bytes are the receipt's bytes.
  expect(f.state.posts).toHaveLength(1);
  const published=join(f.sourceRoot,body.candidate.relative_path);
  expect(sha256(await readFile(published))).toBe(body.candidate.sha256);
  const identity=await stat(published,{bigint:true});

  // The existing local-material entry enumerates the candidate for the operator.
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect(listed.status).toBe(200);
  const items=(await listed.json() as {items:Array<{candidate_id:string;display_name:string;kind:string;bytes:number}>}).items;
  expect(items).toHaveLength(1);
  expect(items[0]!.display_name).toBe(body.candidate.relative_path.split('/').at(-1));
  expect(items[0]!.kind).toBe('audio');
  expect(items[0]!.bytes).toBe(body.candidate.bytes);
  expect(items[0]!.candidate_id).toMatch(/^cand_[a-f0-9]{56}$/);
  // A candidate is never adopted: nothing is registered and the brief is not committed.
  const inventory=await f.call('local-assets.v1','asset-inventory.read',{project_id:f.projectId});
  expect(inventory.status).toBe(200);
  expect((await inventory.json() as {items:unknown[]}).items).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(before);

  // The same key and the same text replays: no second submission, no rewritten bytes.
  const second=await prepare(f,'narration-unit-1',TEXT);
  expect(second.status).toBe(200);
  const replay=await second.json() as typeof body;
  expect(replay.state).toBe('ready');
  expect(replay.replayed_submission).toBe(true);
  expect(replay.request_sha256).toBe(body.request_sha256);
  expect(replay.candidate.relative_path).toBe(body.candidate.relative_path);
  expect(replay.candidate.sha256).toBe(body.candidate.sha256);
  expect(f.state.posts).toHaveLength(1);
  const after=await stat(published,{bigint:true});
  expect([after.ino,after.mtimeNs,after.ctimeNs,after.size]).toEqual([identity.ino,identity.mtimeNs,identity.ctimeNs,identity.size]);

  // The same key with a different text is a conflict, never a second submission.
  const conflict=await prepare(f,'narration-unit-1',OTHER_TEXT);
  expect(conflict.status).toBe(409);
  expect((await conflict.json() as {code:string}).code).toBe('IDEMPOTENCY_CONFLICT');
  expect(f.state.posts).toHaveLength(1);

  // The input is exactly the work unit and the text.
  for(const bad of [{work_unit_id:'narration-unit-2'},{text:TEXT},{work_unit_id:'narration-unit-2',text:TEXT,voice_id:'another'},null,[],{work_unit_id:1,text:TEXT},{work_unit_id:'narration-unit-2',text:''}]){
   expect((await f.call('workbench.v1','narration.candidate.prepare',bad)).status).toBe(400);
  }
  expect(f.state.posts).toHaveLength(1);
  // An operation the registry does not name is refused at the Gateway, before any handler.
  expect((await f.call('workbench.v1','narration.candidate.adopt',{work_unit_id:'narration-unit-1'})).status).toBe(400);
 }finally{await f.close();}
},180000);

it('answers pending for an unsettled task and resumes the same work unit without a second submission',async()=>{
 const state:ServiceState={posts:[],statusQueue:['RUNNING','RUNNING','RUNNING'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-2',promptId:'prompt-fixture-2'};
 const f=await fixture({narration:true,state});
 try{
  const pending=await prepare(f,'narration-unit-pending',TEXT);
  expect(pending.status).toBe(200);
  const body=await pending.json() as {state:string;candidate:null;next_action:string;replayed_submission:null;request_sha256:string};
  expect(body.state).toBe('pending');
  expect(body.candidate).toBeNull();
  expect(body.next_action).toBe('resume_same_work_unit');
  expect(body.replayed_submission).toBeNull();
  expect(body.request_sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(state.posts).toHaveLength(1);
  // Nothing was published while the task was unsettled.
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect((await listed.json() as {items:unknown[]}).items).toEqual([]);

  state.statusQueue.length=0;state.status='COMPLETED';
  const resumed=await prepare(f,'narration-unit-pending',TEXT);
  expect(resumed.status).toBe(200);
  const ready=await resumed.json() as {state:string;replayed_submission:boolean;request_sha256:string;candidate:{relative_path:string;sha256:string}};
  expect(ready.state).toBe('ready');
  expect(ready.replayed_submission).toBe(true);
  expect(ready.request_sha256).toBe(body.request_sha256);
  expect(ready.candidate.sha256).toBe(sha256(state.audio));
  // The same work unit was resumed: the service was submitted to exactly once.
  expect(state.posts).toHaveLength(1);
 }finally{await f.close();}
},180000);

it('answers PROVIDER_RESULT_UNKNOWN when the service drops the connection after the POST, and never submits that work unit again',async()=>{
 const state:ServiceState={posts:[],dropAfterPost:true,statusQueue:[],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-3',promptId:'prompt-fixture-3'};
 const f=await fixture({narration:true,state});
 try{
  const first=await prepare(f,'narration-unit-unknown',TEXT);
  expect(first.status).toBe(428);
  const body=await first.json() as {schema_version:string;code:string;http_status:number;message:string;retryable:boolean;next_actions:string[]};
  expect(body.schema_version).toBe('agent.v1');
  expect(body.code).toBe('PROVIDER_RESULT_UNKNOWN');
  expect(body.http_status).toBe(428);
  // The public error marks itself as not automatically retryable, and carries no
  // upstream text, no candidate and no private path.
  expect(body.retryable).toBe(false);
  expect(body.next_actions).toEqual(['open_trusted_workbench']);
  expect(JSON.stringify(body)).not.toContain(TEXT);
  expect(JSON.stringify(body)).not.toContain(f.sourceRoot);
  expect(JSON.stringify(body)).not.toContain(f.attemptRoot);
  expect(JSON.stringify(body)).not.toContain('narration-unit-unknown');
  // The service did receive the submission; nothing was published.
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).toEqual([]);
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect((await listed.json() as {items:unknown[]}).items).toEqual([]);

  // Retrying the SAME work unit is refused the same way: no second POST, no candidate.
  const again=await prepare(f,'narration-unit-unknown',TEXT);
  expect(again.status).toBe(428);
  const repeated=await again.json() as {code:string;retryable:boolean};
  expect(repeated.code).toBe('PROVIDER_RESULT_UNKNOWN');
  expect(repeated.retryable).toBe(false);
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).toEqual([]);
  const inventory=await f.call('local-assets.v1','asset-inventory.read',{project_id:f.projectId});
  expect((await inventory.json() as {items:unknown[]}).items).toEqual([]);

  // A different work unit is a different submission: the unknown outcome is per key.
  const other=await prepare(f,'narration-unit-other',TEXT);
  expect(other.status).toBe(428);
  expect(state.posts).toHaveLength(2);
 }finally{await f.close();}
},180000);

/** The read-only reconciliation, over the same real Gateway path. */

it('reads an unrecorded work unit without contacting the service or writing anything',async()=>{
 const f=await fixture({narration:true});
 try{
  const before=f.host.revisions.activeCommit(f.projectId);
  const answered=await read(f,'narration-unit-never');
  expect(answered.status).toBe(200);
  const body=await answered.json() as StatusBody;
  expect(Object.keys(body).sort()).toEqual(['configuration_generation','format','next_action','project_id','state','work_unit_id']);
  expect(body.format).toBe('narralens.narration-candidate-status@1');
  expect(body.project_id).toBe(f.projectId);
  expect(body.work_unit_id).toBe('narration-unit-never');
  expect(body.state).toBe('unrecorded');
  expect(body.next_action).toBe('restart_same_work_unit');
  expect(body.configuration_generation).toMatch(/^[a-f0-9]{16}$/);
  // No narration content, no binding, no upstream identifier and no private path.
  const raw=JSON.stringify(body);
  expect(raw).not.toContain(TEXT);
  expect(raw).not.toContain(VOICE_ID);
  expect(raw).not.toContain(MODEL_REVISION);
  expect(raw).not.toContain(PURPOSE);
  expect(raw).not.toContain(f.sourceRoot);
  expect(raw).not.toContain(f.attemptRoot);
  // Nothing was asked of the service and nothing was written.
  expect(f.state.posts).toHaveLength(0);
  expect(await readdir(f.sourceRoot)).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(before);

  // The input is exactly the work unit.
  for(const bad of [{work_unit_id:'x',extra:1},{work_unit_id:1},{},null,[],'narration-unit-never']){
   expect((await f.call('workbench.v1','narration.candidate.read',bad)).status).toBe(400);
  }
  expect(f.state.posts).toHaveLength(0);
 }finally{await f.close();}
},180000);

it('reconciles a service that was unreachable before the claim: nothing recorded, so the same key restarts once',async()=>{
 const state:ServiceState={posts:[],refuse:true,statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-4',promptId:'prompt-fixture-4'};
 const f=await fixture({narration:true,state});
 try{
  const refused=await prepare(f,'narration-unit-down',TEXT);
  expect(refused.status).toBe(503);
  const error=await refused.json() as {code:string;message:string};
  expect(error.code).toBe('CAPABILITY_UNAVAILABLE');
  // A configured service that cannot be reached is not a service that is not configured.
  expect(error.message).toContain('[narration_reason=service_unreachable]');
  expect(error.message).not.toContain(TEXT);
  expect(state.posts).toHaveLength(0);

  // Nothing reached the claim, so the record is empty and the same key may restart.
  const answered=await read(f,'narration-unit-down');
  expect(answered.status).toBe(200);
  expect((await answered.json() as StatusBody).state).toBe('unrecorded');

  state.refuse=false;
  const restarted=await prepare(f,'narration-unit-down',TEXT);
  expect(restarted.status).toBe(200);
  expect((await restarted.json() as {state:string}).state).toBe('ready');
  expect(state.posts).toHaveLength(1);
  // The restarted key is now recorded, and it is the same key.
  expect((await (await read(f,'narration-unit-down')).json() as StatusBody).state).toBe('accepted');
 }finally{await f.close();}
},180000);

it('reconciles a connection that died after the POST as awaiting_receipt, and never re-submits it',async()=>{
 const state:ServiceState={posts:[],dropAfterPost:true,statusQueue:[],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-5',promptId:'prompt-fixture-5'};
 const f=await fixture({narration:true,state});
 try{
  const unknown=await prepare(f,'narration-unit-lost',TEXT);
  expect(unknown.status).toBe(428);
  const error=await unknown.json() as {code:string;message:string};
  expect(error.code).toBe('PROVIDER_RESULT_UNKNOWN');
  expect(error.message).toContain('[narration_reason=outcome_unknown]');
  // An unknown outcome never comes with a successor key.
  expect(error.message).not.toContain('narration_successor');
  expect(state.posts).toHaveLength(1);

  // The read-only status may be asked again and again; it never submits anything.
  for(let index=0;index<3;index+=1){
   const answered=await read(f,'narration-unit-lost');
   expect(answered.status).toBe(200);
   const body=await answered.json() as StatusBody;
   expect(body.state).toBe('awaiting_receipt');
   expect(body.next_action).toBe('read_again');
   expect(JSON.stringify(body)).not.toContain('task-fixture-5');
   expect(JSON.stringify(body)).not.toContain(TEXT);
  }
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).toEqual([]);

  // Preparing again is still refused, and no new key is offered.
  const again=await prepare(f,'narration-unit-lost',TEXT);
  expect(again.status).toBe(428);
  expect((await again.json() as {message:string}).message).not.toContain('narration_successor');
  expect(state.posts).toHaveLength(1);
 }finally{await f.close();}
},180000);

it('reads accepted for a recorded task and lets the same key and text resume it',async()=>{
 const state:ServiceState={posts:[],statusQueue:['RUNNING'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-6',promptId:'prompt-fixture-6'};
 const f=await fixture({narration:true,state});
 try{
  const pending=await prepare(f,'narration-unit-accepted',TEXT);
  expect(pending.status).toBe(200);
  expect((await pending.json() as {state:string}).state).toBe('pending');
  expect(state.posts).toHaveLength(1);

  const answered=await read(f,'narration-unit-accepted');
  expect(answered.status).toBe(200);
  const body=await answered.json() as StatusBody;
  expect(body.state).toBe('accepted');
  expect(body.next_action).toBe('resume_same_work_unit');

  // The same key and the same text resume the recorded task; the ledger keeps the POST
  // count at one.
  state.statusQueue.length=0;state.status='COMPLETED';
  const resumed=await prepare(f,'narration-unit-accepted',TEXT);
  expect(resumed.status).toBe(200);
  expect((await resumed.json() as {state:string}).state).toBe('ready');
  expect(state.posts).toHaveLength(1);
 }finally{await f.close();}
},180000);

it('gives a known terminal task a Host-minted successor, and only after the record proves it',async()=>{
 const state:ServiceState={posts:[],statusQueue:['FAILED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-7',promptId:'prompt-fixture-7'};
 const f=await fixture({narration:true,state});
 try{
  const failed=await prepare(f,'narration-unit-failed',TEXT);
  // A recorded task in a known terminal state is not an unknown outcome and not a
  // conflict: the wire code is the frozen capability code, and the safe reason token
  // says which refusal it actually is.
  expect(failed.status).toBe(503);
  const error=await failed.json() as {code:string;message:string};
  expect(error.code).toBe('CAPABILITY_UNAVAILABLE');
  expect(error.message).toContain('[narration_reason=recorded_task_terminal]');
  const successor=/\[narration_successor=(narration-[a-f0-9]{48})\]/.exec(error.message)?.[1];
  expect(successor).toBeDefined();
  expect(state.posts).toHaveLength(1);

  // The old key keeps its record and still answers accepted.
  expect((await (await read(f,'narration-unit-failed')).json() as StatusBody).state).toBe('accepted');
  // The successor key is free: nothing was ever submitted under it.
  expect((await (await read(f,successor!)).json() as StatusBody).state).toBe('unrecorded');

  // The confirmed new attempt uses the same sentence under the minted key.
  state.statusQueue.push('COMPLETED');
  const retried=await prepare(f,successor!,TEXT);
  expect(retried.status).toBe(200);
  expect((await retried.json() as {state:string;replayed_submission:boolean}).replayed_submission).toBe(false);
  expect(state.posts).toHaveLength(2);
 }finally{await f.close();}
},180000);

it('lets exactly one of two concurrent calls submit, and the loser can reconcile',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-8',promptId:'prompt-fixture-8'};
 const f=await fixture({narration:true,state});
 try{
  const [first,second]=await Promise.all([prepare(f,'narration-unit-race',TEXT),prepare(f,'narration-unit-race',TEXT)]);
  const statuses=[first.status,second.status].sort();
  // One call owns the submission; the other is told the outcome is unknown or replays it.
  expect(statuses[0]).toBe(200);
  expect([428,200]).toContain(statuses[1]);
  expect(state.posts).toHaveLength(1);
  // Whatever the loser was told, the read-only record tells the truth.
  const body=await (await read(f,'narration-unit-race')).json() as StatusBody;
  expect(body.state).toBe('accepted');
 }finally{await f.close();}
},180000);

it('keeps the read-only status of one project away from another project',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-9',promptId:'prompt-fixture-9'};
 const f=await fixture({narration:true,state});
 try{
  expect((await prepare(f,'narration-unit-shared',TEXT)).status).toBe(200);
  expect((await (await read(f,'narration-unit-shared')).json() as StatusBody).state).toBe('accepted');
  // The same work unit id recorded for another project is invisible to this delegate.
  const otherLedger=new NarrationSubmissionLedgerStore({revisions:f.host.revisions,project_id:'another-project'});
  expect(otherLedger.claimIntent({format:'narralens.narration-submission-intent@1',work_unit_id:'narration-unit-other',
   provider:'draqiva-cosyvoice3',request_sha256:sha256(TEXT),voice_id:VOICE_ID,voice_reference_sha256:sha256('reference-bytes'),
   model_revision:MODEL_REVISION,workflow_version:WORKFLOW_VERSION,workflow_sha256:sha256('workflow')}).outcome).toBe('claimed');
  otherLedger.recordReceipt({format:'narralens.narration-submission-receipt@1',work_unit_id:'narration-unit-other',
   request_sha256:sha256(TEXT),task_id:'task-other-project',prompt_id:'prompt-other-project',accepted_status:'SUBMITTED',
   accepted_at:'2026-12-08T00:00:00+00:00'});
  const other=await read(f,'narration-unit-other');
  expect(other.status).toBe(200);
  expect((await other.json() as StatusBody).state).toBe('unrecorded');
  expect(state.posts).toHaveLength(1);
 }finally{await f.close();}
},180000);

it('re-checks the authority before the irreversible submission and before the publication',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-10',promptId:'prompt-fixture-10'};
 const f=await fixture({narration:true,state});
 try{
  // The ownership is withdrawn while the Host is still reading the service's facts, which
  // is before the durable claim that gates the upstream POST.
  let revoked=false;
  state.onRequest=(path:string)=>{
   if(revoked||path!=='/health')return;
   revoked=true;
   f.host.revisions.compose(db=>{db.prepare('UPDATE cp_a0_bootstrap_command SET principal_id=? WHERE reserved_project_id=?').run('someone-else',f.projectId);});
  };
  const refused=await prepare(f,'narration-unit-revoked-before',TEXT);
  expect(refused.status).toBe(404);
  expect((await refused.json() as {code:string}).code).toBe('NOT_FOUND');
  // The claim was never taken, so nothing was submitted and nothing was recorded.
  expect(state.posts).toHaveLength(0);
  // The revoked owner can no longer read through the route either, so the record is
  // inspected directly: no claim was ever taken for this work unit.
  expect((await read(f,'narration-unit-revoked-before')).status).toBe(404);
  expect(readNarrationSubmissionState({revisions:f.host.revisions,project_id:f.projectId,work_unit_id:'narration-unit-revoked-before'}))
   .toEqual({state:'unrecorded',request_sha256:null});
 }finally{await f.close();}
},180000);

it('keeps an already-sent task but publishes nothing when the authority is withdrawn before the publication',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-11',promptId:'prompt-fixture-11'};
 const f=await fixture({narration:true,state});
 try{
  let revoked=false;
  state.onRequest=(path:string)=>{
   if(revoked||!path.endsWith('/audio'))return;
   revoked=true;
   f.host.revisions.compose(db=>{db.prepare('UPDATE cp_a0_bootstrap_command SET principal_id=? WHERE reserved_project_id=?').run('someone-else',f.projectId);});
  };
  const refused=await prepare(f,'narration-unit-revoked-before-publish',TEXT);
  expect(refused.status).toBe(404);
  // The task was already sent: its trail is kept and no second submission is possible.
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).toEqual([]);
  const listed=await f.call('local-assets.v1','local-source-files.read',{project_id:f.projectId});
  expect(listed.status).toBe(404);
 }finally{await f.close();}
},180000);

it('stops at the submission when the Gateway session itself goes stale in flight, against a valid-session control',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-12',promptId:'prompt-fixture-12'};
 const f=await fixture({narration:true,state});
 try{
  // The control: the same call with a session that stays current.
  const control=await prepare(f,'narration-unit-session-control',TEXT);
  expect(control.status).toBe(200);
  expect((await control.json() as {state:string}).state).toBe('ready');
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).not.toEqual([]);

  // The session is ended while the Host is still reading the service's facts — before the
  // durable claim that gates the upstream POST. The project authority is untouched, so
  // only the session check can stop this.
  let ended=false;
  state.onRequest=(path:string)=>{
   if(ended||path!=='/health')return;
   ended=true;
   f.app.auth.revoke(f.humanToken);
  };
  const refused=await prepare(f,'narration-unit-session-before',TEXT);
  expect(refused.status).toBe(409);
  expect((await refused.json() as {code:string}).code).toBe('NATIVE_SESSION_STALE');
  // Nothing was submitted and nothing was claimed: the post-call check alone would have
  // answered the same code only after the irreversible POST had already happened.
  expect(state.posts).toHaveLength(1);
  expect(readNarrationSubmissionState({revisions:f.host.revisions,project_id:f.projectId,work_unit_id:'narration-unit-session-before'}))
   .toEqual({state:'unrecorded',request_sha256:null});
 }finally{await f.close();}
},180000);

it('keeps an already-sent task but publishes nothing when the Gateway session goes stale before the link',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-13',promptId:'prompt-fixture-13'};
 const f=await fixture({narration:true,state});
 try{
  let ended=false;
  state.onRequest=(path:string)=>{
   if(ended||!path.endsWith('/audio'))return;
   ended=true;
   f.app.auth.revoke(f.humanToken);
  };
  const refused=await prepare(f,'narration-unit-session-link',TEXT);
  expect(refused.status).toBe(409);
  expect((await refused.json() as {code:string}).code).toBe('NATIVE_SESSION_STALE');
  // The task was already accepted upstream and its receipt is kept; nothing was published.
  expect(state.posts).toHaveLength(1);
  expect(await readdir(f.sourceRoot)).toEqual([]);
  expect(readNarrationSubmissionState({revisions:f.host.revisions,project_id:f.projectId,work_unit_id:'narration-unit-session-link'}))
   .toEqual({state:'accepted',request_sha256:expect.any(String)});
  // Not even the reserved directory was created for a caller whose session is gone.
  expect(await readdir(f.sourceRoot)).toEqual([]);
 }finally{await f.close();}
},180000);

it('separates a changed voice from an ordinary conflict by rebuilding the recorded request',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-14',promptId:'prompt-fixture-14'};
 const f=await fixture({narration:true,state});
 try{
  // A work unit that already belongs to a request made under another voice, for this very
  // sentence. The recorded intent is immutable, so the old request can be rebuilt from it.
  const oldVoice='previous_voice';
  const ledger=new NarrationSubmissionLedgerStore({revisions:f.host.revisions,project_id:f.projectId});
  const recorded=await narrationRequestDigest({voice_id:oldVoice,text:TEXT});
  expect(ledger.claimIntent({format:'narralens.narration-submission-intent@1',work_unit_id:'narration-unit-voice',
   provider:'draqiva-cosyvoice3',request_sha256:recorded,voice_id:oldVoice,voice_reference_sha256:sha256('reference-bytes'),
   model_revision:MODEL_REVISION,workflow_version:WORKFLOW_VERSION,workflow_sha256:sha256('workflow')}).outcome).toBe('claimed');
  ledger.recordReceipt({format:'narralens.narration-submission-receipt@1',work_unit_id:'narration-unit-voice',
   request_sha256:recorded,task_id:'task-under-old-voice',prompt_id:'prompt-under-old-voice',accepted_status:'SUBMITTED',
   accepted_at:'2026-12-08T00:00:00+00:00'});

  // The same sentence under the current voice: the digest moved, so the ledger answers a
  // conflict — and the Host proves from the recorded intent that only the binding changed.
  const changed=await prepare(f,'narration-unit-voice',TEXT);
  expect(changed.status).toBe(409);
  const message=(await changed.json() as {code:string;message:string}).message;
  expect(message).toContain('[narration_reason=authorization_or_binding_refused]');
  const successor=/\[narration_successor=(narration-[a-f0-9]{48})\]/.exec(message)?.[1];
  expect(successor).toBeDefined();
  expect(state.posts).toHaveLength(0);

  // A genuinely different sentence under the same key is an ordinary conflict: no proof,
  // no successor, and the reason says so.
  const other=await prepare(f,'narration-unit-voice',OTHER_TEXT);
  expect(other.status).toBe(409);
  const otherMessage=(await other.json() as {code:string;message:string}).message;
  expect(otherMessage).toContain('[narration_reason=recorded_request_conflict]');
  expect(otherMessage).not.toContain('narration_successor');
  expect(state.posts).toHaveLength(0);
 }finally{await f.close();}
},180000);

it('classifies a publication I/O failure as a publication refusal, never as an unknown outcome',async()=>{
 const state:ServiceState={posts:[],statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-15',promptId:'prompt-fixture-15'};
 const f=await fixture({narration:true,state});
 try{
  // A regular file where the reserved directory must be: every publication step fails.
  await writeFile(join(f.sourceRoot,'narralens-narration-candidates'),'not a directory');
  const refused=await prepare(f,'narration-unit-publication',TEXT);
  expect(refused.status).toBe(503);
  const body=await refused.json() as {code:string;message:string};
  expect(body.code).toBe('CAPABILITY_UNAVAILABLE');
  expect(body.message).toContain('[narration_reason=candidate_publication_refused]');
  expect(body.message).not.toContain('outcome_unknown');
  expect(body.message).not.toContain('narration_successor');
  // The native driver message is never quoted back.
  expect(body.message).not.toContain('ENOTDIR');
  expect(body.message).not.toContain('EEXIST');
  // The task really was accepted upstream and its receipt is kept.
  expect(state.posts).toHaveLength(1);
  expect((await (await read(f,'narration-unit-publication')).json() as StatusBody).state).toBe('accepted');
  expect(await readdir(f.sourceRoot)).toEqual(['narralens-narration-candidates']);
 }finally{await f.close();}
},180000);

it('never treats a task the service cannot show as terminal, and mints no key for it',async()=>{
 const state:ServiceState={posts:[],statusQueue:[],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-16',promptId:'prompt-fixture-16'};
 const f=await fixture({narration:true,state});
 try{
  let moved=false;
  state.onRequest=(path:string)=>{
   if(moved||!path.startsWith('/api/v1/tasks/'))return;
   moved=true;
   // The service no longer shows this task: a 404 proves only that it cannot be read now.
   state.taskId='task-that-moved-away';
  };
  const refused=await prepare(f,'narration-unit-unqueryable',TEXT);
  expect(refused.status).toBe(503);
  const message=(await refused.json() as {code:string;message:string}).message;
  expect(message).toContain('[narration_reason=recorded_task_unqueryable]');
  expect(message).not.toContain('narration_successor');
  expect(message).not.toContain('recorded_task_terminal');
  // The submission really was accepted, and the record still says so.
  expect(state.posts).toHaveLength(1);
  expect((await (await read(f,'narration-unit-unqueryable')).json() as StatusBody).state).toBe('accepted');
 }finally{await f.close();}
},180000);

it('reads an existing record when the narration provider is switched off',async()=>{
 const f=await fixture({narration:false});
 try{
  // A record that already exists must stay reconcilable without any configuration.
  const ledger=new NarrationSubmissionLedgerStore({revisions:f.host.revisions,project_id:f.projectId});
  const digest=sha256(TEXT);
  expect(ledger.claimIntent({format:'narralens.narration-submission-intent@1',work_unit_id:'narration-unit-off',
   provider:'draqiva-cosyvoice3',request_sha256:digest,voice_id:VOICE_ID,voice_reference_sha256:sha256('reference-bytes'),
   model_revision:MODEL_REVISION,workflow_version:WORKFLOW_VERSION,workflow_sha256:sha256('workflow')}).outcome).toBe('claimed');
  ledger.recordReceipt({format:'narralens.narration-submission-receipt@1',work_unit_id:'narration-unit-off',
   request_sha256:digest,task_id:'task-off',prompt_id:'prompt-off',accepted_status:'SUBMITTED',accepted_at:'2026-12-08T00:00:00+00:00'});

  const answered=await read(f,'narration-unit-off');
  expect(answered.status).toBe(200);
  const body=await answered.json() as StatusBody;
  expect(body.state).toBe('accepted');
  expect(body.next_action).toBe('resume_same_work_unit');
  // No configuration, so there is no binding digest to report — and none is invented.
  expect(body.configuration_generation).toBeNull();
  expect(JSON.stringify(body)).not.toContain(VOICE_ID);
  // The unconfigured Host still submits nothing.
  expect((await prepare(f,'narration-unit-off',TEXT)).status).toBe(503);
  expect(f.state.posts).toHaveLength(0);
 }finally{await f.close();}
},180000);

it('covers the first key and the Host successor key in all three record states, and counts every POST',async()=>{
 const state:ServiceState={posts:[],refuse:true,statusQueue:['COMPLETED'],status:'SUBMITTED',audio:pcmWav(),taskId:'task-fixture-17',promptId:'prompt-fixture-17'};
 const f=await fixture({narration:true,state});
 try{
  // --- first key, never reached the Host ---
  const never=await prepare(f,'narration-unit-never-host',TEXT);
  expect(never.status).toBe(503);
  expect((await never.json() as {message:string}).message).toContain('[narration_reason=service_unreachable]');
  expect(state.posts).toHaveLength(0);
  expect((await (await read(f,'narration-unit-never-host')).json() as StatusBody).state).toBe('unrecorded');

  // --- first key, no 202: the submission may or may not have been accepted ---
  state.refuse=false;state.dropAfterPost=true;
  const noReceipt=await prepare(f,'narration-unit-no-202',TEXT);
  expect(noReceipt.status).toBe(428);
  expect(state.posts).toHaveLength(1);
  expect((await (await read(f,'narration-unit-no-202')).json() as StatusBody).state).toBe('awaiting_receipt');

  // --- first key, 202 recorded and the client's answer lost ---
  state.dropAfterPost=false;
  const controller=new AbortController();
  state.onRequest=(path:string)=>{if(path.startsWith('/api/v1/tasks/'))controller.abort();};
  await expect(f.callAbortable('workbench.v1','narration.candidate.prepare',
   {work_unit_id:'narration-unit-answer-lost',text:TEXT},controller.signal)).rejects.toThrow();
  state.onRequest=()=>undefined;
  expect(state.posts).toHaveLength(2);
  expect((await (await read(f,'narration-unit-answer-lost')).json() as StatusBody).state).toBe('accepted');

  // --- a Host successor key, minted from a proved terminal state ---
  state.statusQueue.length=0;state.statusQueue.push('FAILED');state.status='SUBMITTED';
  const failed=await prepare(f,'narration-unit-terminal',TEXT);
  expect(failed.status).toBe(503);
  const successor=/\[narration_successor=(narration-[a-f0-9]{48})\]/.exec((await failed.json() as {message:string}).message)?.[1];
  expect(successor).toBeDefined();
  expect(state.posts).toHaveLength(3);
  expect((await (await read(f,successor!)).json() as StatusBody).state).toBe('unrecorded');

  // --- successor key, never reached the Host ---
  state.refuse=true;
  const successorNever=await prepare(f,successor!,TEXT);
  expect(successorNever.status).toBe(503);
  expect((await successorNever.json() as {message:string}).message).toContain('[narration_reason=service_unreachable]');
  expect(state.posts).toHaveLength(3);
  expect((await (await read(f,successor!)).json() as StatusBody).state).toBe('unrecorded');

  // --- successor key, no 202 ---
  state.refuse=false;state.dropAfterPost=true;
  const successorNoReceipt=await prepare(f,successor!,TEXT);
  expect(successorNoReceipt.status).toBe(428);
  expect(state.posts).toHaveLength(4);
  expect((await (await read(f,successor!)).json() as StatusBody).state).toBe('awaiting_receipt');
  // While it is unaccounted for, the same sentence is refused again: no second POST.
  const again=await prepare(f,successor!,TEXT);
  expect(again.status).toBe(428);
  expect(state.posts).toHaveLength(4);
 }finally{await f.close();}
},180000);
