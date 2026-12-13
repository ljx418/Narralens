import {expect,it} from 'vitest';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createdProjectFixture} from './helpers/created-project-fixture.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import {creativeInputClosure} from '../../../src/host/creative/creative-closure.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {readTaskFrozenCover} from '../../../src/host/media/project-cover-runtime.js';
import {freezeProjectCover,frozenProjectCoverDocument,frozenProjectCoverDigest,readFrozenProjectCover} from '../../../src/host/media/project-cover-freeze.js';
import {projectCoverBinding} from '../../../src/host/media/project-cover-adoption.js';
import {bindProjectCoverSelection,type ProjectCoverCandidate} from '../../../src/host/media/project-cover-candidate.js';
import {coverCandidateId,coverCandidateSetId} from '../../../src/host/media/cover-candidate-media.js';
import {validateAgentDefinition,validateAgentRouteInput} from '../../../src/contracts/agent-driven-validator.js';
import type {CoverBinding,JobReceipt,TaskPrepare} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面冻结（任务级 `TaskPrepare.cover_binding`）的边界回归。
 *
 * 本文件只写测试：它不开放通用 `task.prepare`，不渲染 79 秒片，不跑浏览器。
 *
 * 这一版的断言是**防御性**的：封面事实是 Host 的内部派生，公开请求带这个字段必须
 * 在任何预约/重放副作用之前被显式拒绝。
 *   1. `task.prepare` 的**正常入口**把任务持久化进 `created_task_input`（真实 legacy
 *      `local-short-film@1` Run，走既有可信 UI 的 `workflow.run.authorize` 路径）；
 *   2. 无封面兼容：没有封面的 Run 仍然走旧链；
 *   3. legacy `cover` 阶段仍然被真实守卫拒绝（零 Job、零持久行）；
 *   4. 跨 Run 的执行身份失败 ⇒ **零新增 Job**；
 *   5. 公开请求带 `cover_binding` ⇒ **入口拒绝**：零新增 Job、零持久行、幂等键仍可用；
 *   6. 跨 Run 的封面事实同样在**入口**被拒 ⇒ 零新增 Job；
 *   7. 持久记录**沿用兼容数据形态**：带 `cover_binding` 的任务输入仍然解码。
 *
 * 覆盖分层：Host（`CreationApplication` 的 `task.prepare` 路由 + 真实处理器 + 真实
 * SQLite）/ Gateway（HTTP `POST /api/agent/v1/projects/:id/tasks`）/ 工作台（浏览器）
 * —— 工作台那一层本票不覆盖，也没有开放通用 `task.prepare`。
 */

const sha=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
const meta=(id:string)=>({idempotency_key:id,correlation_id:id});

/** The size of a real PNG, read from its own IHDR chunk. */
function pngSize(bytes:Uint8Array):{width:number;height:number}{
 const view=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 return {width:view.readUInt32BE(16),height:view.readUInt32BE(20)};
}

/** The private candidate root the Host resolves a frozen cover against. */
const privateCandidateRoot=(createdRoot:string)=>createdRoot+'-cover-candidates';

interface LegacyHost{
 readonly f:Awaited<ReturnType<typeof createdProjectFixture>>;
 readonly post:(path:string,body:unknown,human?:boolean)=>Promise<{status:number;body:any}>;
 readonly get:(path:string)=>Promise<{status:number;body:any}>;
 readonly run:any;
 readonly decision:any;
 readonly grant:any;
 readonly execution:any;
 readonly closure:string;
 readonly script:any;
 readonly board:any;
 readonly assets:any[];
 readonly jobCount:()=>number;
 readonly taskRow:(jobId?:string)=>{job_id:string;request_json:string;principal_id:string}|undefined;
 readonly terminal:(jobId:string,timeoutMs?:number)=>Promise<JobReceipt>;
}

/**
 * A REAL Host with a REAL legacy `local-short-film@1` Run.
 *
 * The project, the commit, the local asset registry, the creative closure, the run,
 * the grant (through the trusted UI channel) and the task store are all the production
 * ones. Only the diagnostic media is synthetic, and it is generated locally.
 */
async function legacyHost():Promise<LegacyHost>{
 const f=await createdProjectFixture({localInputs:true,nativeStage:{width:320,height:180}});
 const inputRoot=join(f.root,'inputs');
 const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error',...args],{windowsHide:true,timeout:60000});
 ff(['-f','lavfi','-i','color=c=0x185a88:s=320x180:r=30:d=20','-threads','1','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',join(inputRoot,'video.mp4')]);
 // The narration must cover the complete draft at 30 fps: three 600-frame shots are
 // 1800 frames, so the registered audio carries exactly that many frames.
 ff(['-f','lavfi','-i','sine=frequency=430:sample_rate=48000:duration=60','-threads','1','-c:a','pcm_s16le',join(inputRoot,'voice.wav')]);
 const ui=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
 const assets:any[]=[];
 for(const [file,kind] of [['video.mp4','video'],['voice.wav','audio']] as const){
  const bytes=await readFile(join(inputRoot,file));
  assets.push(await f.app.localAssets!.import({project_id:f.projectId,idempotency_key:'import-'+kind,relative_path:file,
   expected_sha256:sha(bytes),kind,source:{kind:'generated',label:'Locally generated diagnostic, no creator claim'},
   license:{status:'cleared',label:'Diagnostic fixture only',commercial_use:true},
   recording_origin:kind==='audio'?'synthetic':null,attestation_ref:'diagnostic-'+kind},ui));
 }
 const call=async(path:string,body:unknown,human=false)=>{const response=await f.request(path,body,human);const text=await response.text();return {status:response.status,body:text.length?JSON.parse(text):null};};
 const ok=async(path:string,body:unknown,human=false)=>{const response=await call(path,body,human);if(response.status>=400)throw new Error('Route refused: '+path+' '+response.status+' '+JSON.stringify(response.body));return response.body;};
 const post=(path:string,body:unknown,human=false)=>call(path,body,human);
 const get=(path:string)=>call(path,undefined,false);
 const created=f.app.creation.forProject(f.projectId)!,brief=structuredClone(created.brief);
 brief.local_asset_ids=assets.map(a=>a.asset_id);brief.narration_asset_id=assets[1]!.asset_id;
 Object.assign(brief.content_brief.material_strategy,{asset_ids:brief.local_asset_ids,narration_asset_id:brief.narration_asset_id,
  rights_refs:assets.map(a=>({id:a.rights_ref,version:1,sha256:a.registration_digest}))});
 const intake=await ok('/api/agent/v1/intakes',{meta:meta('update'),intake_id:created.request.intake_id,base_version:1,brief});
 expect(intake.version).toBe(2);
 const repo=new ProductSqliteRepository(f.host.revisions);
 const closure=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,intake.intake_id,intake.version)));
 const script=await ok(`/api/agent/v1/projects/${f.projectId}/artifacts`,{meta:meta('script'),project_id:f.projectId,artifact_id:null,base_version:0,
  input_digest:closure,content:{kind:'script',paragraphs:[{paragraph_id:'p1',text:'本地诊断第一段。'},{paragraph_id:'p2',text:'本地诊断第二段。'},{paragraph_id:'p3',text:'可编辑概念说明。'}]},
  input_refs:[]});
 const board=await ok(`/api/agent/v1/projects/${f.projectId}/artifacts`,{meta:meta('board'),project_id:f.projectId,artifact_id:null,base_version:0,
  input_digest:closure,content:{kind:'storyboard',fps:30,shots:[
   {shot_id:'s1',paragraph_id:'p1',asset_id:assets[0]!.asset_id,duration_frames:600,caption:'第一条诊断字幕',concept_text:'独立可编辑的说明叠层'},
   {shot_id:'s2',paragraph_id:'p2',asset_id:assets[0]!.asset_id,duration_frames:600,caption:'第二条诊断字幕',concept_text:''},
   {shot_id:'s3',paragraph_id:'p3',asset_id:null,duration_frames:600,caption:'概念说明字幕',concept_text:'原生可编辑概念'}]},
  input_refs:[script.ref]});
 const style=await repo.transaction(tx=>{const row=tx.list('artifact_version',{project_id:f.projectId}).find(a=>a.kind==='brief')!;return {id:row.artifact_id,version:row.version,sha256:row.content_digest};});
 const content=await ok('/api/agent/v1/content-decisions',{meta:meta('content'),project_id:f.projectId,intake_id:intake.intake_id,intake_version:intake.version,
  input_digest:closure,request_id:'diagnostic-content',choice:'accept_content',source:'driver_relay',source_message_ref:'automated_diagnostic_not_human_approval'});
 const run=await ok(`/api/agent/v1/projects/${f.projectId}/runs`,{meta:meta('run'),project_id:f.projectId,intake_decision_id:content.decision_id,
  template_id:'local-short-film',template_version:1,input_refs:[script.ref,board.ref],input_digest:closure,style_ref:style,content_type:'short_film'});
 // The trusted UI path: the grant of the run is authorized by the UI channel.
 const grant=await ok(`/api/agent/v1/projects/${f.projectId}/runs/${run.run_id}/authorization`,{meta:meta('authorize'),project_id:f.projectId,
  run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'},true);
 await ok(`/api/agent/v1/projects/${f.projectId}/runs/${run.run_id}/start`,{meta:meta('start'),project_id:f.projectId,run_id:run.run_id,
  expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id});
 const execution={run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:closure,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id};
 const jobCount=()=>Number(f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM job WHERE project_id=?').get(f.projectId))?.n??0);
 const taskRow=(jobId?:string)=>f.host.revisions.compose(db=>db.prepare('SELECT job_id,request_json,principal_id FROM created_task_input WHERE project_id=?'+(jobId?' AND job_id=?':'')+' ORDER BY rowid DESC').get(...(jobId?[f.projectId,jobId]:[f.projectId]))) as {job_id:string;request_json:string;principal_id:string}|undefined;
 const terminal=async(jobId:string,timeoutMs=120000)=>{const end=Date.now()+timeoutMs;let job:JobReceipt=await (await get(`/api/agent/v1/projects/${f.projectId}/jobs/${jobId}`)).body;
  while(Date.now()<end&&!['succeeded','failed','cancelled','attention'].includes(job.state)){await new Promise<void>(done=>setTimeout(done,50));job=await (await get(`/api/agent/v1/projects/${f.projectId}/jobs/${jobId}`)).body;}
  return job;};
 return {f,post,get,run,decision:content,grant,execution,closure,script,board,assets,jobCount,taskRow,terminal};
}

/**
 * A real cover candidate of the fixture's own registered video asset, compiled into
 * the Host's private candidate root.
 *
 * The bytes are a real PNG, the digest is the digest of those bytes and the rights
 * facts are the registered asset's own facts, so the frozen document is the shape the
 * production deriver produces.
 */
async function compileCandidate(h:LegacyHost,runId:string):Promise<{candidate:ProjectCoverCandidate;binding:CoverBinding;root:string;png:Buffer}>{
 const asset=h.assets[0]!;
 const root=privateCandidateRoot(join(h.f.root,'projects'));
 const setId=coverCandidateSetId(h.f.projectId,asset.asset_id,asset.sha256,[3,11]);
 const pngPath=join(root,h.f.projectId,setId,'cover.png');
 await mkdir(join(root,h.f.projectId,setId),{recursive:true});
 execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error','-f','lavfi','-i','color=c=0x8a1c1c:s=320x180:d=1','-frames:v','1',pngPath],{windowsHide:true,timeout:60000});
 const png=await readFile(pngPath);
 const size=pngSize(png);
 const coverId=coverCandidateId(h.f.projectId,asset.asset_id,3,sha(png));
 const candidate:ProjectCoverCandidate={cover_id:coverId,candidate_set_id:setId,project_id:h.f.projectId,source_asset_id:asset.asset_id,
  source_sha256:asset.sha256,frame_index:3,relative_path:`${h.f.projectId}/${setId}/cover.png`,media_type:'image/png',sha256:sha(png),bytes:png.byteLength,
  width:size.width,height:size.height,source:{kind:'derived',label:'Derived from the registered project video',lineage:[asset.asset_id]},
  license:asset.license,rights_ref:asset.rights_ref};
 const selection=bindProjectCoverSelection({candidates:[candidate],project_id:h.f.projectId,candidate_set_id:setId,cover_id:coverId,sha256:candidate.sha256,
  confirmation:{format:'narralens.project-cover-confirmation@1',project_id:h.f.projectId,run_id:runId,principal_id:'owner',answer_ref:'answer_diagnostic',confirmed_at:'2026-12-09T00:00:00.000Z'},
  scope:{run_id:runId,principal_id:'owner'}});
 const frozen=freezeProjectCover({selection,candidate,review_package_id:'pkg_diagnostic',package_version:1,decision_id:'dec_diagnostic',
  confirmation_id:'cnf_diagnostic',action_digest:candidate.sha256});
 return {candidate,binding:{format:'narralens.project-cover-binding@1',document:frozenProjectCoverDocument(frozen),digest:frozenProjectCoverDigest(frozen)},root,png};
}

/** The public task request of one legacy run, with the optional extras of a caller. */
function taskRequest(h:LegacyHost,extra:Record<string,unknown>={}):Record<string,unknown>{
 return {meta:meta('assemble'),project_id:h.f.projectId,kind:'assemble_draft',input_refs:[h.script.ref,h.board.ref],
  snapshot_id:h.f.commit.snapshot_id,base_revision:h.f.commit.revision,source_digest:h.f.commit.source_digest,
  execution:h.execution,render_spec:null,...extra};
}

/** The number of durable task input rows of the fixture's project. */
const taskRows=(h:LegacyHost)=>Number(h.f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?').get(h.f.projectId))?.n??0);

it('the normal task.prepare entry persists the durable task input of a real legacy local-short-film@1 run',async()=>{
 const h=await legacyHost();
 try{
  expect(h.run.workflow.template_id).toBe('local-short-film');
  expect(h.run.scope.template_id).toBe('local-short-film');
  expect(h.run.scope.stage_ids ?? h.run.workflow.stage_ids).toContain('cover');
  expect(h.run.scope_digest).toMatch(/^[a-f0-9]{64}$/);
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,{meta:meta('assemble'),project_id:h.f.projectId,kind:'assemble_draft',
   input_refs:[h.script.ref,h.board.ref],snapshot_id:h.f.commit.snapshot_id,base_revision:h.f.commit.revision,source_digest:h.f.commit.source_digest,
   execution:h.execution,render_spec:null});
  expect(response.status).toBe(202);
  const receipt=response.body as JobReceipt;
  expect(receipt.state).toBe('queued');
  // The durable input is the row the reservation wrote, and it is the row the worker
  // reads back: the receipt's Job and the stored Job are the same Job.
  const row=h.taskRow(receipt.job_id);
  expect(row).toBeTruthy();
  expect(row!.job_id).toBe(receipt.job_id);
  expect(row!.principal_id).toBe('owner');
  const stored=JSON.parse(row!.request_json) as TaskPrepare;
  expect(stored.execution).toEqual(h.execution);
  expect(stored.input_refs).toEqual([h.script.ref,h.board.ref]);
  // No cover was accepted by this run, so the durable input carries no cover fact.
  expect(stored.cover_binding).toBeUndefined();
  // The durable row still decodes against the public definition: the normal old
  // input is a lawful task input and stays one.
  expect(()=>validateAgentDefinition<TaskPrepare>('TaskPrepare',stored)).not.toThrow();
 }finally{await h.f.close();}
},180000);

it('no-cover compatibility: the run without an accepted cover keeps the old chain and delivers',async()=>{
 const h=await legacyHost();
 try{
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,{meta:meta('assemble'),project_id:h.f.projectId,kind:'assemble_draft',
   input_refs:[h.script.ref,h.board.ref],snapshot_id:h.f.commit.snapshot_id,base_revision:h.f.commit.revision,source_digest:h.f.commit.source_digest,
   execution:h.execution,render_spec:null});
  expect(response.status).toBe(202);
  const receipt=response.body as JobReceipt;
  const row=h.taskRow(receipt.job_id)!;
  const stored=JSON.parse(row.request_json) as TaskPrepare;
  // The runtime asks for the cover of THIS task and gets nothing: the old chain.
  expect(readTaskFrozenCover({binding:stored.cover_binding,private_candidate_root:privateCandidateRoot(join(h.f.root,'projects')),
   project_id:stored.project_id,run_id:stored.execution.run_id})).toBeNull();
  const job=await h.terminal(receipt.job_id);
  expect(job.state).toBe('succeeded');
  // The delivered source carries no cover: the assembler never received one.
  const prepared=h.f.host.revisions.compose(db=>db.prepare('SELECT fact_json FROM created_task_prepared WHERE job_id=?').get(receipt.job_id)) as {fact_json:string}|undefined;
  expect(prepared).toBeTruthy();
  expect(JSON.parse(prepared!.fact_json).files.some((file:{relative_path:string})=>file.relative_path.startsWith('cover/'))).toBe(false);
 }finally{await h.f.close();}
},240000);

it('the cover stage of the legacy plan is refused for an assemble_draft without a frozen cover: this Host has no production and the refusal writes no Job',async()=>{
 const h=await legacyHost();
 try{
  const before=h.jobCount();
  const rowsBefore=h.f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?').get(h.f.projectId))?.n;
  // The same legal task, only the step differs: the cover stage of the legacy plan.
  // THE COVER STAGE IS THE CANDIDATE PRODUCTION'S OWN STAGE: a task there that carries
  // NO frozen cover dispatches `change.prepare` (the action the shared guard admits at
  // that stage), so it is no longer refused for the wrong reason.
  //
  // AND IT IS REFUSED BY THE PRODUCTION SWITCH, NOT BY THE GUARD. This fixture's Host
  // was never given a writable purpose root (`cover_candidate_root`), so it has no
  // production at all: the candidate production is switched off, and a switched-off
  // production refuses a NEW request BEFORE the reservation — no Job, no idempotency
  // key, no execution attempt. The refusal is therefore a CAPABILITY refusal here,
  // and the shared guard's own prerequisite (the accepted chapter pack this Run never
  // made) is what refuses the SAME request on a Host whose production IS authorised:
  // that is covered at the public route in `project-cover-gateway-e2e.test.ts`.
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,{meta:meta('cover-assemble'),project_id:h.f.projectId,kind:'assemble_draft',
   input_refs:[h.script.ref,h.board.ref],snapshot_id:h.f.commit.snapshot_id,base_revision:h.f.commit.revision,source_digest:h.f.commit.source_digest,
   execution:{...h.execution,step_id:'cover'},render_spec:null});
  expect(response.status).toBeGreaterThanOrEqual(400);
  // The refusal of a production that is switched off (the public entry answers with its
  // localized text, so only the CODE is asserted here).
  expect(response.body.code).toBe('CAPABILITY_UNAVAILABLE');
  // Zero new Job and zero new durable task input: a refusal writes nothing.
  expect(h.jobCount()).toBe(before);
  expect(h.f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?').get(h.f.projectId))?.n).toBe(rowsBefore);
 }finally{await h.f.close();}
},180000);

it('a cross-Run task.prepare is refused before anything is written: zero new Jobs',async()=>{
 const h=await legacyHost();
 try{
  // A second real legacy run of the same project.
  const repo=new ProductSqliteRepository(h.f.host.revisions);
  const style=await repo.transaction(tx=>{const row=tx.list('artifact_version',{project_id:h.f.projectId}).find(a=>a.kind==='brief')!;return {id:row.artifact_id,version:row.version,sha256:row.content_digest};});
  const second=(await h.post(`/api/agent/v1/projects/${h.f.projectId}/runs`,{meta:meta('run-2'),project_id:h.f.projectId,intake_decision_id:h.decision.decision_id,
   template_id:'local-short-film',template_version:1,input_refs:[h.script.ref,h.board.ref],input_digest:h.closure,style_ref:style,content_type:'short_film'})).body;
  const before=h.jobCount();
  const rowsBefore=h.f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?').get(h.f.projectId))?.n;
  // The execution of the FIRST run, with the run identity of the SECOND one: the
  // binding crosses the runs and the gate has to refuse it.
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,{meta:meta('cross-run'),project_id:h.f.projectId,kind:'assemble_draft',
   input_refs:[h.script.ref,h.board.ref],snapshot_id:h.f.commit.snapshot_id,base_revision:h.f.commit.revision,source_digest:h.f.commit.source_digest,
   execution:{...h.execution,run_id:second.run_id,run_scope_digest:second.scope_digest},render_spec:null});
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(h.jobCount()).toBe(before);
  expect(h.f.host.revisions.compose(db=>db.prepare('SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?').get(h.f.projectId))?.n).toBe(rowsBefore);
 }finally{await h.f.close();}
},180000);

it('a public task.prepare that carries a cover_binding is refused before any side effect: zero new Jobs, zero durable rows',async()=>{
 const h=await legacyHost();
 try{
  const {binding}=await compileCandidate(h,h.run.run_id);
  // The public definition still carries the field, so the refusal cannot be a schema
  // that never knew it: the refusal is the route's own boundary.
  expect(()=>validateAgentRouteInput('task.prepare',taskRequest(h,{cover_binding:binding}))).not.toThrow();
  const before=h.jobCount();
  const rowsBefore=taskRows(h);
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,taskRequest(h,{meta:meta('external-cover'),cover_binding:binding}));
  expect(response.status).toBe(400);
  expect(response.body.code).toBe('INVALID_REQUEST');
  // Zero new Job and zero new durable row: the refusal wrote nothing.
  expect(h.jobCount()).toBe(before);
  expect(taskRows(h)).toBe(rowsBefore);
  // No replay side effect either: the idempotency key of the refused request is
  // still free, so a normal request under the SAME key is accepted.
  const replay=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,taskRequest(h,{meta:meta('external-cover')}));
  expect(replay.status).toBe(202);
  // And the durable input of that normal task carries no cover fact.
  const stored=JSON.parse(h.taskRow((replay.body as JobReceipt).job_id)!.request_json) as TaskPrepare;
  expect(stored.cover_binding).toBeUndefined();
 }finally{await h.f.close();}
},180000);

it('a cross-Run cover fact is refused at the entry as well: zero new Jobs, zero durable rows',async()=>{
 const h=await legacyHost();
 try{
  const {binding}=await compileCandidate(h,'run-of-another-run');
  const before=h.jobCount();
  const rowsBefore=taskRows(h);
  const response=await h.post(`/api/agent/v1/projects/${h.f.projectId}/tasks`,taskRequest(h,{meta:meta('cross-run-cover'),cover_binding:binding}));
  expect(response.status).toBe(400);
  expect(response.body.code).toBe('INVALID_REQUEST');
  // The cross-Run cover fact is refused at the entry: no Job, no durable row.
  expect(h.jobCount()).toBe(before);
  expect(taskRows(h)).toBe(rowsBefore);
 }finally{await h.f.close();}
},180000);

it('the durable record keeps the compatible shape: a task input that carries a cover_binding still decodes',async()=>{
 const h=await legacyHost();
 try{
  const {binding,root}=await compileCandidate(h,h.run.run_id);
  const request=taskRequest(h,{cover_binding:binding}) as unknown as TaskPrepare;
  // The durable decode is the public definition: an OLD row that carries a cover
  // still decodes, because the contract file is unchanged.
  expect(()=>validateAgentDefinition<TaskPrepare>('TaskPrepare',request)).not.toThrow();
  expect(validateAgentDefinition<TaskPrepare>('TaskPrepare',request).cover_binding).toEqual(binding);
  // The shape the internal Host deriver produces is exactly the shape the runtime
  // consumes: the frozen document and its digest, and nothing else.
  const frozen=readFrozenProjectCover({document:binding.document,digest:binding.digest});
  expect(projectCoverBinding(frozen)).toEqual(binding);
  expect(Object.keys(binding).sort()).toEqual(['digest','document','format']);
  expect(readTaskFrozenCover({binding,private_candidate_root:root,project_id:h.f.projectId,run_id:h.run.run_id})).toBeTruthy();
 }finally{await h.f.close();}
},180000);
