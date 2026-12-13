import {expect} from 'vitest';
import {mkdir,readFile,writeFile,readdir,cp} from 'node:fs/promises';
import {writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createdProjectFixture,vendorRoot} from './created-project-fixture.js';
import {LocalAssetRegistry} from '../../../../src/host/agent-driven/local-asset-registry.js';
import {ProductSqliteRepository} from '../../../../src/host/agent-driven/product-sqlite-repository.js';
import {CreativeProjectAuthority} from '../../../../src/host/agent-driven/creative-project-authority.js';
import {CreatedTaskStore,type CreatedTaskPorts, type TaskReservation} from '../../../../src/host/agent-driven/created-task-store.js';
import type {RevisionStore} from '../../../../src/host/projects/revision-store.js';
import {CreatedTaskGate} from '../../../../src/host/agent-driven/created-task-gate.js';
import {PersistentJobStore} from '../../../../src/host/persistent-job-store.js';
import {CreatedTaskWorker} from '../../../../src/host/agent-driven/created-task-worker.js';
import {CreatedDraftTaskProcessor} from '../../../../src/host/agent-driven/created-draft-processor.js';
import {PreparedDraftVerifier} from '../../../../src/host/agent-driven/prepared-draft-verifier.js';
import {CreativeService} from '../../../../src/host/creative/creative-service.js';
import {FixedWorkflowService} from '../../../../src/host/creative/fixed-workflow-service.js';
import {creativeInputClosure} from '../../../../src/host/creative/creative-closure.js';
import {canonicalDigest} from '../../../../src/host/creative/digest.js';
import {createTrustedCallerContext} from '../../../../src/host/creative/trusted-context.js';
import {TestAdoptionAuthority} from '../../product/support/fixtures.js';
import type {Storyboard} from '../../../../src/contracts/agent-driven-types.js';
import type {TaskPrepare} from '../../../../src/contracts/agent-driven-types.js';
import type {CompletedPreparedSourceV1,PreparedReadBindingV1,PreparedAdoptionBindingV1,NativeDraftCover} from '../../../../src/host/render/assembly-ports.js';

const sha=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
const meta=(id:string)=>({idempotency_key:id,correlation_id:id});
/**
 * The optional test shape of the prepared draft.
 *
 * Everything here is OPTIONAL and the default is exactly the behaviour the
 * fixture always had: the same media, the same narration, the same plan.
 *
 * - `narration:false` asks the real producer for a plan WITHOUT a narration. The
 *   pinned assembler and the created-source publisher both support a null
 *   narration, so this is a lawful production input and not a doctored fact. It
 *   matters because a video clip of a narrated plan is MUTED by the assembler,
 *   and a muted clip is not heard at all: the native's own heard consumer never
 *   asks it for a transcript.
 * - `videoWithAudio:true` generates the diagnostic video WITH a real audio track,
 *   so the video is a clip that is really heard. It is still a synthetic local
 *   diagnostic: it is not an authorised Chinese film and not a human voice.
 */
export interface PreparedDraftFixtureOptions{
 /** Whether the plan carries a narration. The default is true. */
 readonly narration?:boolean;
 /** Longer real diagnostic media for recipe hold/reveal integration tests. */
 readonly mediaDurationSeconds?:number;
 /** Whether the diagnostic video carries an audio track. The default is false. */
 readonly videoWithAudio?:boolean;
 /** Whether the diagnostic video's frames really differ from each other. The default
  * is false: the ordinary diagnostic video is one solid colour, so every frame of it
  * is the same picture. A test that needs a frame to be a fact about a position (a
  * cover candidate, for example) asks for a video whose frames really differ. */
 readonly distinctVideoFrames?:boolean;
 /** Before immutable artifact storage; tests exercise the real scene input_ref. */
 readonly storyboard?:(board:Storyboard,context:{narrationSha256:string|null})=>Storyboard;
 /** A SECOND real VIDEO asset, and the second shot really shows it.
  *
  * It is OPTIONAL and backward compatible: without it the fixture is exactly what it
  * always was — the same media, the same narration, the same plan, the same three
  * shots. With it, the film really shows TWO picture assets, and the second shot's
  * length decides which visible clip is the longest one:
  *
  * - `shorter`: the second shot is SHORTER than the first one, so the first video
  *   carries the longest visible clip;
  * - `longer`: the second shot is LONGER than the first one, so the SECOND video
  *   carries the longest visible clip;
  * - `tie`: the two shots are exactly as long, so the two visible clips tie and the
  *   place on the timeline decides.
  *
  * The TOTAL frame count never moves: the narration has to cover the complete draft
  * at 30 fps without trimming, so the lengths are moved between the two shots and
  * never added. */
 readonly secondVideoSegment?:'shorter'|'longer'|'tie';
 /** A SECOND storyboard of the same project, built from the same board.
  *
  * It is the input of a SECOND Run of the same project: the first Run's inputs are
  * frozen, so a later Run needs an artifact of its own to plan against. The same
  * registered assets stay the same assets — only the plan of the shots changes, so
  * the assembled source really differs while the material really does not. */
 readonly secondStoryboard?:(board:Storyboard,context:{narrationSha256:string|null})=>Storyboard;
 /** The processor's cover port. MAIN wires the real confirmation in production; a
  * test that supplies it supplies the ONE confirmed cover of its own project. */
 readonly cover?:(task:TaskReservation)=>Promise<NativeDraftCover|null>;
}
export async function preparedDraftFixture(boundary?:(point:string,task:TaskReservation,context:{host:Awaited<ReturnType<typeof createdProjectFixture>>['host'];root:string;grantId:string})=>Promise<void>,options?:PreparedDraftFixtureOptions){
 const f=await createdProjectFixture();let registry:LocalAssetRegistry|undefined,worker:CreatedTaskWorker|undefined,processor:CreatedDraftTaskProcessor|undefined;
 try{
  const inputRoot=join(f.root,'inputs'),blobRoot=join(f.root,'local-assets'),taskRoot=join(f.root,'tasks');await mkdir(inputRoot,{mode:0o700});
  const seconds=options?.mediaDurationSeconds??3;if(!Number.isSafeInteger(seconds)||seconds<3||seconds>10)throw Error('Invalid diagnostic media duration');
  const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error',...args],{windowsHide:true,timeout:30000});
  if(options?.videoWithAudio===true){
   // The very same picture, with a real audio track beside it: the video is then a
   // clip the native really HEARS.
   ff(['-f','lavfi','-i',`color=c=0x185a88:s=320x180:r=30:d=${seconds}`,'-f','lavfi','-i',`sine=frequency=220:sample_rate=48000:duration=${seconds}`,'-threads','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',join(inputRoot,'video.mp4')]);
  }else if(options?.distinctVideoFrames===true){
   // A video whose frames really differ: every frame carries its own colour, so the
   // frame at a position is a fact about that position and not about the video.
   const frames=seconds*30,raw=join(inputRoot,'video.rgb'),frame=Buffer.alloc(320*180*3),pixels=Buffer.alloc(frame.length*frames);
   for(let index=0;index<frames;index+=1)for(let y=0;y<180;y+=1)for(let x=0;x<320;x+=1){
    const offset=index*frame.length+(y*320+x)*3;
    pixels[offset]=Math.trunc((x*255)/320);pixels[offset+1]=Math.trunc((y*255)/180);pixels[offset+2]=Math.trunc((index*255)/frames);
   }
   writeFileSync(raw,pixels);
   ff(['-f','rawvideo','-pix_fmt','rgb24','-s','320x180','-r','30','-i',raw,'-threads','1','-c:v','libx264','-pix_fmt','yuv420p',join(inputRoot,'video.mp4')]);
   rmSync(raw,{force:true});
  }else{
   ff(['-f','lavfi','-i',`color=c=0x185a88:s=320x180:r=30:d=${seconds}`,'-threads','1','-c:v','libx264','-pix_fmt','yuv420p',join(inputRoot,'video.mp4')]);
  }
  ff(['-f','lavfi','-i',`sine=frequency=430:sample_rate=48000:duration=${seconds}`,'-threads','1','-c:a','pcm_s16le',join(inputRoot,'voice.wav')]);
  registry=new LocalAssetRegistry(f.host.revisions,f.app.creation,{sourceRoot:inputRoot,storageRoot:blobRoot,projectsRoot:join(f.root,'projects'),snapshotsRoot:join(f.root,'snapshots')});
  const ui=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
  const registered=[];for(const [file,kind]of [['video.mp4','video'],['voice.wav','audio']] as const){const bytes=await readFile(join(inputRoot,file));registered.push(await registry.import({project_id:f.projectId,idempotency_key:'import-'+kind,relative_path:file,expected_sha256:sha(bytes),kind,source:{kind:'generated',label:'Test-created local diagnostic media'},license:{status:'cleared',label:'Diagnostic fixture only',commercial_use:true},recording_origin:kind==='audio'?'synthetic':null,attestation_ref:'test-'+kind},ui));}
  // A SECOND real VIDEO, and the second shot really shows it.
  //
  // It is OPTIONAL: without the option the fixture is exactly what it always was. With
  // it, the film really carries TWO picture assets, and the frames of the second video
  // really differ from each other, so a frame of it is a fact about its position.
  const secondVideo=options?.secondVideoSegment===undefined?null:await(async()=>{
   const path=join(inputRoot,'video-2.mp4'),frames=seconds*30,raw=join(inputRoot,'video-2.rgb'),frame=Buffer.alloc(320*180*3),pixels=Buffer.alloc(frame.length*frames);
   for(let index=0;index<frames;index+=1)for(let y=0;y<180;y+=1)for(let x=0;x<320;x+=1){
    const offset=index*frame.length+(y*320+x)*3;
    pixels[offset]=Math.trunc((x*255)/320);pixels[offset+1]=Math.trunc((y*255)/180);pixels[offset+2]=Math.trunc(((frames-index)*255)/frames);
   }
   writeFileSync(raw,pixels);
   ff(['-f','rawvideo','-pix_fmt','rgb24','-s','320x180','-r','30','-i',raw,'-threads','1','-c:v','libx264','-pix_fmt','yuv420p',path]);
   rmSync(raw,{force:true});
   const bytes=await readFile(path);
   return registry!.import({project_id:f.projectId,idempotency_key:'import-video-2',relative_path:'video-2.mp4',expected_sha256:sha(bytes),kind:'video',source:{kind:'generated',label:'Test-created local diagnostic media'},license:{status:'cleared',label:'Diagnostic fixture only',commercial_use:true},recording_origin:null,attestation_ref:'test-video-2'},ui);
  })();
  const repo=new ProductSqliteRepository(f.host.revisions),authority=new CreativeProjectAuthority(f.app.creation),creative=new CreativeService({repository:repo,artifactAuthority:authority.assertArtifact,contentAuthority:authority.assertContent}),created=f.app.creation.forProject(f.projectId)!;
  const brief=structuredClone(created.brief);brief.local_asset_ids=[...registered.map(a=>a.asset_id),...(secondVideo===null?[]:[secondVideo.asset_id])];brief.narration_asset_id=options?.narration===false?null:registered[1]!.asset_id;Object.assign(brief.content_brief.material_strategy,{asset_ids:brief.local_asset_ids,narration_asset_id:brief.narration_asset_id,rights_refs:[...registered.map(a=>({id:a.rights_ref,version:1,sha256:a.registration_digest})),...(secondVideo===null?[]:[{id:secondVideo.rights_ref,version:1,sha256:secondVideo.registration_digest}])]});
  const intake=await creative.putIntake({meta:meta('updated'),intake_id:created.request.intake_id,base_version:1,brief},f.owner);
  const closure=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,intake.intake_id,intake.version)));
  const script=await creative.putArtifact({meta:meta('script'),project_id:f.projectId,artifact_id:null,base_version:0,input_digest:closure,content:{kind:'script',paragraphs:[{paragraph_id:'p1',text:'第一段诊断内容。'},{paragraph_id:'p2',text:'第二段诊断内容。'},{paragraph_id:'p3',text:'原生概念说明。'}]},input_refs:[]},f.owner);
  // The planned captions of a shot need the complete narration source: the pinned
  // plan refuses a narration-less draft that still carries them
  // (`native-draft-plan.ts`: 'Native planned captions currently require the
  // complete narration source'). A narration-less draft therefore has NO planned
  // caption - which is the whole point of that shape: the media is really heard
  // and the native's own consumer really looks for its transcript.
  // The caption of a shot is a required field of the storyboard, and an EMPTY one
  // is how a shot carries no planned caption: the producer's own rule is
  // `!s.caption`, and the empty string is exactly that.
  const plannedCaption=(text:string):{readonly caption:string}=>options?.narration===false?{caption:''}:{caption:text};
  // The two picture shots and their lengths. The TOTAL never moves: the narration has
  // to cover the complete draft at 30 fps without trimming, so the length is moved
  // between the two shots and never added.
  const tie=options?.secondVideoSegment==='tie';
  const firstFrames=(tie?30:options?.secondVideoSegment==='longer'?29:31)+(seconds-3)*30;
  const secondFrames=tie?30:options?.secondVideoSegment==='longer'?31:29;
  const board:Storyboard={kind:'storyboard',fps:30,shots:[
   {shot_id:'s1',paragraph_id:'p1',asset_id:registered[0]!.asset_id,duration_frames:firstFrames,...plannedCaption('第一条诊断字幕。'),concept_text:'与视频独立可编辑的说明叠层'},
   {shot_id:'s2',paragraph_id:'p2',asset_id:secondVideo?.asset_id??registered[0]!.asset_id,duration_frames:secondFrames,...plannedCaption('第二条诊断字幕。'),concept_text:''},
   {shot_id:'s3',paragraph_id:'p3',asset_id:null,duration_frames:30,...plannedCaption('概念说明字幕。'),concept_text:'可编辑概念'}]};
  const storyboard=await creative.putArtifact({meta:meta('storyboard'),project_id:f.projectId,artifact_id:null,base_version:0,input_digest:closure,content:options?.storyboard?options.storyboard(board,{narrationSha256:options?.narration===false?null:registered[1]!.sha256}):board,input_refs:[script.ref]},f.owner);
  // The SECOND storyboard of the same project: the input of a later Run. It is only
  // built when a case asks for it, and it never changes the first Run.
  const secondStoryboard=options?.secondStoryboard===undefined?null:
   await creative.putArtifact({meta:meta('storyboard-2'),project_id:f.projectId,artifact_id:null,base_version:0,input_digest:closure,
    content:options.secondStoryboard(board,{narrationSha256:options?.narration===false?null:registered[1]!.sha256}),input_refs:[script.ref]},f.owner);
  const style=await repo.transaction(tx=>{const row=tx.list('artifact_version',{project_id:f.projectId}).find(a=>a.kind==='brief')!;return {id:row.artifact_id,version:row.version,sha256:row.content_digest};});
  const decision=await creative.relayContentDecision({meta:meta('content'),project_id:f.projectId,intake_id:intake.intake_id,intake_version:intake.version,input_digest:closure,request_id:'request',choice:'accept_content',source:'driver_relay',source_message_ref:'component-confirmation'},f.owner);
  const adoption=new TestAdoptionAuthority();const workflow=new FixedWorkflowService({repository:repo,adoption,facts:{readProjectFacts:async()=>({project_id:f.projectId,exists:true,project_revision:1,control_revision:0,source_digest:f.commit.source_digest,snapshot_id:f.commit.snapshot_id,rights_authorized:true,rights_reason:'fixture eligibility only; actual assets separately verified',capability_available:true,capability_fingerprint:'a'.repeat(64),capability_reason:'fixture producer registration only'})}});
  const run=await workflow.prepareRun({meta:meta('run'),project_id:f.projectId,intake_decision_id:decision.decision_id,template_id:'local-short-film',template_version:1,input_refs:[script.ref,storyboard.ref],input_digest:closure,style_ref:style,content_type:'short_film'},f.owner);
  const grant=await workflow.authorizeRun({meta:meta('grant'),project_id:f.projectId,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'},ui);
  const request:TaskPrepare={meta:meta('task'),project_id:f.projectId,kind:'assemble_draft',input_refs:[script.ref,storyboard.ref],snapshot_id:f.commit.snapshot_id,base_revision:1,source_digest:f.commit.source_digest,execution:{run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:closure,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id},render_spec:null};
  const gate=new CreatedTaskGate(f.host.revisions,repo,authority),ports:CreatedTaskPorts={assertAllowed:gate.assertAllowed,bindStep:(rows,{task,now})=>{const e=task.request.execution;repo.joinTaskTransaction(rows,tx=>workflow.recordStepAttemptInTransaction(tx,{project_id:f.projectId,run_id:e.run_id,plan_version:1,step_id:e.step_id,attempt:e.attempt,grant_id:e.authorization_id,input_digest:e.input_digest,state:'pending',job_id:task.job_id,input_refs:task.request.input_refs,observed_at:now.toISOString()},f.owner));},assertPrepared:(rows,context)=>processor!.assertPrepared(rows,context)};
  const tasks=new CreatedTaskStore(f.host.revisions,ports),verifier=new PreparedDraftVerifier(vendorRoot,{stageDomainRoot:taskRoot,blobPath:asset=>registry!.blobPathForFact(asset)});
  processor=new CreatedDraftTaskProcessor(f.host,tasks,gate,repo,workflow,authority,registry,verifier,{root:taskRoot,vendorRoot,protectedRoots:[join(f.root,'projects'),join(f.root,'snapshots')],width:320,height:180,...(boundary?{boundary:(point,task)=>boundary(point,task,{host:f.host,root:f.root,grantId:grant.authorization_id})}:{}),...(options?.cover?{cover:options.cover}:{})});
  const jobs=f.host.jobs;if(!(jobs instanceof PersistentJobStore))throw Error('Real persistent Host jobs required');
  worker=new CreatedTaskWorker(f.host.revisions,tasks,jobs,processor,{pollMs:10});
  const task=tasks.reserve(request,'owner',{job_kind:'snapshot_publish',max_attempts:3}).task;
  return {...f,registry,worker,processor,verifier,tasks,task,repo,run,taskRoot,grant,workflow,decision,closure,script,storyboard,style,intake,creative,uiCaller:ui,secondStoryboard,adoption,close:async()=>{await worker!.close();await processor!.close();await registry!.close();await f.close();}};
 }catch(e){await worker?.close();await processor?.close();await registry?.close();await f.close();throw e;}
}
type Fixture=Awaited<ReturnType<typeof preparedDraftFixture>>;
/**
 * The parts of a draft fixture that the shared readers need.
 *
 * It is deliberately narrower than the fixture itself: a case that builds its own
 * draft fixture (the cues case does) still has to be able to read a completed
 * source out of it, and a reader that demanded the WHOLE fixture would make that
 * impossible. The fields are the ones the readers really touch.
 */
export interface DraftFixtureView{
 readonly host:{readonly revisions:RevisionStore};
 readonly tasks:CreatedTaskStore;
 readonly task:TaskReservation;
 readonly registry:LocalAssetRegistry|undefined;
 readonly projectId:string;
 readonly taskRoot:string;
}
export function completedSource(f:DraftFixtureView,job_id?:string):CompletedPreparedSourceV1{
 const id=job_id??f.task.job_id;
 const task=f.tasks.read(id,'owner'),fact=f.tasks.readPrepared(id,'owner'),attempt=f.tasks.preparedLeaseAttempt(id,'owner');
 const row=f.host.revisions.compose(db=>db.prepare('SELECT terminal_reason,provider_receipt_json FROM job WHERE job_id=?').get(id)) as {terminal_reason:string;provider_receipt_json:string}|undefined;
 if(!row||!fact||attempt===null)throw Error('The completed preparation is missing');
 const provider=JSON.parse(row.provider_receipt_json) as {kind:string;source_digest:string;stage:string};
 return {format:'narralens.completed-prepared-source@1',project_id:f.projectId,task,producer_attempt:attempt,job:f.tasks.receipt(id,'owner'),
  terminal_reason:row.terminal_reason as 'SOURCE_ONLY',
  provider_receipt:{kind:provider.kind as 'local.native-draft@1',source_digest:provider.source_digest,stage:provider.stage as 'SOURCE_ONLY'},
  fact,root:join(f.taskRoot,task.stage_token,'attempt-'+attempt,'source')};
}
export function readBinding(completed:CompletedPreparedSourceV1,purpose:'impact'|'preview'):PreparedReadBindingV1{
 const execution=completed.task.request.execution;
 return {purpose,project_id:completed.project_id,run_id:execution.run_id,execution,
  prepared_source_id:'prepared_'+completed.fact.source_digest.slice(0,24),prepared_job_id:completed.task.job_id,
  fact_digest:canonicalDigest(completed.fact),base_revision:completed.task.request.base_revision,
  control_revision:0,source_digest:completed.task.request.source_digest,selection_version:0};
}
export function adoptionBinding(completed:CompletedPreparedSourceV1):PreparedAdoptionBindingV1{
 return {...readBinding(completed,'preview'),purpose:'adoption',transaction_id:'txn_'+'1'.repeat(32),impact_id:'imp_'+'2'.repeat(32),
  impact_hash:'3'.repeat(64),plan_sha256:'4'.repeat(64),approval_id:'apr_'+'5'.repeat(32),target_snapshot_id:'snap_'+'6'.repeat(32)};
}
export function registryFacts(f:DraftFixtureView){return f.registry!.list(f.projectId,createTrustedCallerContext({principal_id:'owner',channel:'authenticated',source:'driver_relay',session_ref:f.task.job_id}));}

/** Wait for the actual worker's persisted terminal result; never synthesize success. */
export async function waitForCompletedDraft(f: DraftFixtureView,job_id?:string) {
 const id=job_id??f.task.job_id;
 const end=Date.now()+30000;
 while(!['succeeded','failed','attention','cancelled'].includes(f.host.revisions.readJob(id)!.state)&&Date.now()<end)
  await new Promise<void>(done=>setTimeout(done,20));
 expect(f.tasks.receipt(id,'owner'),JSON.stringify(f.host.revisions.readJob(id))).toMatchObject({state:'succeeded'});
 return completedSource(f,id);
}
