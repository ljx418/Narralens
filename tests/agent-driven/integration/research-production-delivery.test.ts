import {it,expect,vi} from 'vitest';
import {CreatedDraftTaskProcessor} from '../../../src/host/agent-driven/created-draft-processor.js';
import {readFile,writeFile,mkdir} from 'node:fs/promises';import {join} from 'node:path';
import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
import {createdProjectFixture} from './helpers/created-project-fixture.js';
import {createHostApplicationPorts} from '../../../src/mcp/host-application-ports.js';
import {validateAgentRouteOutput} from '../../../src/contracts/agent-driven-validator.js';
import {prepareConversationBrief,parseConversationBrief} from '../../../src/host/creative/conversation-brief-import.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {creativeInputClosure} from '../../../src/host/creative/creative-closure.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import type {ApplicationPorts,JobReceipt,ResearchBrief,ResearchInputs,ReviewPackage,Script,Storyboard,ExecutionBinding} from '../../../src/contracts/agent-driven-types.js';

/** Real HTTP + SQLite + native source + encode/decode, but ALL media and UI
 * confirmations are explicitly test diagnostics. Not the user's voice or human acceptance.
 * 181s is chosen to cross the old 180s boundary, not to claim 23min/1080p performance.
 * Two long renders use the measured low-level ~272s/181s budget plus setup; no old timeout is changed. */
it('enforces input roles and first-chapter review, then delivers a real 181s research snapshot',async()=>{
 const originalFailure=CreatedDraftTaskProcessor.prototype.failed;
 const failed=vi.spyOn(CreatedDraftTaskProcessor.prototype,'failed').mockImplementation(async function(this:CreatedDraftTaskProcessor,task,lease,error){
  await writeFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/nl003-research-execution/task-failure-'+Date.now()+'.json',JSON.stringify({stage:task.request.execution.step_id,error:error instanceof Error?{name:error.name,message:error.message,stack:error.stack}:String(error)},null,2)+'\n');
  return originalFailure.call(this,task,lease,error);
 });
 const f=await createdProjectFixture({enableResearchProfile:true,localInputs:true,nativeStage:{width:320,height:180}});
 const out='/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/nl003-research-execution';
 const logs:{stage:string;at:string}[]=[];const progress=async(stage:string)=>{logs.push({stage,at:new Date().toISOString()});await writeFile(join(out,'diagnostic-progress.json'),JSON.stringify({scope:'SYNTHETIC_ENGINEERING_DIAGNOSTIC_NOT_USER_FILM',events:logs},null,2)+'\n');};
 const driver=f.app.auth.issue({principal_id:'owner',channel:'authenticated',expires_at:Date.now()+1200000});
 const human=f.app.auth.issue({principal_id:'owner',channel:'trusted_ui',expires_at:Date.now()+1200000});
 const ports=createHostApplicationPorts({baseUrl:f.host.origin,headers:()=>({Origin:f.host.origin,Authorization:'Bearer '+driver.token})});
 const ui=createHostApplicationPorts({baseUrl:f.host.origin,headers:()=>({Origin:f.host.origin,Cookie:f.app.auth.cookieName+'='+human.token,'X-Narralens-CSRF':human.csrf!})});
 const meta=(k:string)=>({idempotency_key:'research-'+k,correlation_id:'research-'+k});
 async function call<K extends keyof ApplicationPorts>(id:K,input:Parameters<ApplicationPorts[K]>[0],trusted=false):Promise<Awaited<ReturnType<ApplicationPorts[K]>>>{return validateAgentRouteOutput(id,await (trusted?ui:ports)[id](input as never));}
 async function terminal(job:JobReceipt){const until=Date.now()+600000;while(Date.now()<until){job=await call('job.read',{project_id:job.project_id,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(job.state))return job;await new Promise(r=>setTimeout(r,100));}throw Error('Research diagnostic job did not settle: '+job.state);}
 try{
  await mkdir(out,{recursive:true});await progress('host_ready');
  const instance=await call('instance',undefined);expect(instance.contract_version).toBe('cp-a0-r4+research-v1');expect(instance.capabilities.find(c=>c.id==='research_workflow')?.state).toBe('available');
  const source=parseConversationBrief(await readFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/narralens-chat-summary/example-ready.json'));
  source.title='研究编排工程诊断：首章门与181秒输出';source.intent.target_duration_seconds=181;source.user_voice.positions=[];source.user_voice.experiences=[];
  const prepared=prepareConversationBrief(source,'chaptered_research');const input=prepared.intake_request!;
  const intake=await call('intake.put',input);expect(intake.next_actions).toContain('research_profile_available');
  const confirmed=await call('intake.confirm',{meta:meta('confirm'),intake_id:intake.intake_id,intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'},true);
  const bootstrap=await terminal(await call('project.create',{meta:meta('create'),intake_id:intake.intake_id,intake_version:intake.version,decision_id:confirmed.decision_id}));
  expect(bootstrap.state).toBe('succeeded');const project=bootstrap.project_id;const initial=f.host.revisions.activeCommit(project)!;
  const user=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:human.principal.session_ref});
  const voices=[];
  for(const [name,seconds]of [['sample',1],['first',2],['full',181]] as const){
   const filename='research-'+name+'.wav';execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error','-f','lavfi','-i',`sine=frequency=430:sample_rate=48000:duration=${seconds}`,'-threads','1','-c:a','pcm_s16le',join(f.root,'inputs',filename)],{timeout:60000,windowsHide:true});
   const bytes=await readFile(join(f.root,'inputs',filename));voices.push(await f.app.localAssets!.import({project_id:project,idempotency_key:'research-import-'+name,relative_path:filename,expected_sha256:createHash('sha256').update(bytes).digest('hex'),kind:'audio',source:{kind:'generated',label:'Synthetic local engineering signal, not Chinese narration'},license:{status:'cleared',commercial_use:false,label:'Self-generated diagnostic only'},recording_origin:'synthetic',attestation_ref:'diagnostic-'+name},user));
  }
  const brief=structuredClone(intake.brief) as ResearchBrief;brief.local_asset_ids=voices.map(v=>v.asset_id);brief.narration_asset_id=voices[2]!.asset_id;
  Object.assign(brief.content_brief.material_strategy,{asset_ids:brief.local_asset_ids,narration_asset_id:brief.narration_asset_id,rights_refs:voices.map(v=>({id:v.rights_ref,version:1,sha256:v.registration_digest}))});
  const update=await call('intake.put',{meta:meta('assets'),intake_id:intake.intake_id,base_version:intake.version,brief});
  const repo=new ProductSqliteRepository(f.host.revisions);const digest=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,update.intake_id,update.version)));
  const paragraphs=[{paragraph_id:'p1',text:'小样诊断，不是业务旁白。'},{paragraph_id:'p2',text:'完整首章诊断，等待显式确认。'},{paragraph_id:'p3',text:'首章确认后才允许制作后续章节。'}];
  const shots=paragraphs.map((p,i)=>({shot_id:'shot'+(i+1),paragraph_id:p.paragraph_id,asset_id:null,duration_frames:i<2?30:5370,caption:'',concept_text:p.text}));
  const cues=[{cue_id:'cue1',paragraph_id:'p1',start_frame:0,end_frame:30,text:paragraphs[0]!.text},{cue_id:'cue2',paragraph_id:'p2',start_frame:30,end_frame:60,text:paragraphs[1]!.text},{cue_id:'cue3',paragraph_id:'p3',start_frame:60,end_frame:5430,text:paragraphs[2]!.text}];
  const roleMap={} as Pick<ResearchInputs,'sample'|'first_chapter'|'chapters'>;const refs:import('../../../src/contracts/agent-driven-types.js').Ref[]=[];
  for(const [stage,count,voiceIndex]of [['sample',1,0],['first_chapter',2,1],['chapters',3,2]] as const){
   const script:Script={kind:'script',paragraphs:paragraphs.slice(0,count)},board:Storyboard={kind:'storyboard',fps:30,shots:shots.slice(0,count),subtitle_cues:cues.slice(0,count)};
   const a=await call('artifact.put',{meta:meta(stage+'-script'),project_id:project,artifact_id:null,base_version:0,input_digest:digest,content:script,input_refs:[]});
   const b=await call('artifact.put',{meta:meta(stage+'-board'),project_id:project,artifact_id:null,base_version:0,input_digest:digest,content:board,input_refs:[a.ref]});refs.push(a.ref,b.ref);roleMap[stage]={script_ref:a.ref,storyboard_ref:b.ref,narration_asset_id:voices[voiceIndex]!.asset_id};
  }
  const inputs:ResearchInputs={...roleMap,first_chapter_paragraph_ids:['p1','p2']};
  const style=await repo.transaction(tx=>{const row=tx.list('artifact_version',{project_id:project}).find(r=>r.kind==='brief')!;return {id:row.artifact_id,version:row.version,sha256:row.content_digest};});
  const content=await call('content.relay',{meta:meta('content'),project_id:project,intake_id:update.intake_id,intake_version:update.version,input_digest:digest,request_id:'research-diagnostic-content',choice:'accept_content',source:'driver_relay',source_message_ref:'AUTOMATED_FIXTURE_NOT_REAL_CONTENT_APPROVAL'});
  const run=await call('workflow.run.prepare',{meta:meta('run'),project_id:project,intake_decision_id:content.decision_id,template_id:'personal-research-film',template_version:1,input_refs:refs,input_digest:digest,style_ref:style,content_type:'chaptered_research',research_inputs:inputs});
  expect(run.gates.find(g=>g.kind==='first_chapter')?.state).toBe('pending');
  const grant=await call('workflow.run.authorize',{meta:meta('authorize'),project_id:project,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'},true);
  const command={project_id:project,run_id:run.run_id,expected_plan_version:1 as const,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id};
  await call('workflow.run.start',{...command,meta:meta('start')});
  const binding=(stage:string):ExecutionBinding=>({run_id:run.run_id,plan_version:1,step_id:stage,attempt:1,input_digest:digest,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id});
  const taskInput=(stage:'sample'|'first_chapter'|'chapters',pair=inputs[stage])=>{const c=f.host.revisions.activeCommit(project)!;return {meta:meta('assemble-'+stage),project_id:project,kind:'assemble_draft' as const,input_refs:[pair.script_ref,pair.storyboard_ref],snapshot_id:c.snapshot_id,base_revision:c.revision,source_digest:c.source_digest,execution:binding(stage),render_spec:null};};
  const count=()=>f.host.revisions.compose(db=>Number(db.prepare('SELECT count(*) AS n FROM job').get()!.n));
  const before=count();await expect(call('task.prepare',{...taskInput('chapters'),meta:meta('blocked-batch-initial')})).rejects.toMatchObject({envelope:{code:'RUN_GATE_BLOCKED'}});expect(count()).toBe(before);
  await progress('batch_blocked_before_first_chapter');
  async function prepareAndAdopt(stage:'sample'|'first_chapter'|'chapters'){
   const task=await call('task.prepare',taskInput(stage));expect((await terminal(task)).state).toBe('succeeded');await progress(stage+'_source_prepared');
   let pkg:ReviewPackage|undefined;const end=Date.now()+600000;
   while(Date.now()<end){const current=await call('workflow.run.read',{project_id:project,run_id:run.run_id});const id=current.gates.find(g=>g.kind===(stage==='chapters'?'chapter_pack':stage))?.review_package_id;if(id){pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:id});break;}await new Promise(r=>setTimeout(r,100));}
   expect(pkg?.parts).toHaveLength(5);expect(pkg?.kind).toBe(stage==='chapters'?'chapter_pack':stage);expect(pkg?.impact).toBeTruthy();await progress(stage+'_preview_ready');
   const current=f.host.revisions.activeCommit(project)!;
   const decision=await call('review.decide',{meta:meta(stage+'-review'),project_id:project,run_id:run.run_id,package_id:pkg!.package_id,package_version:pkg!.version,plan_version:1,input_digest:pkg!.input_digest,output_digest:pkg!.output_digest,quality_digest:pkg!.quality_digest,choice:'accept_and_adopt',impact_id:pkg!.impact!.impact_id,plan_sha256:pkg!.impact!.plan_sha256},true);
   const result=await call('change.apply',{meta:meta(stage+'-adopt'),project_id:project,base_revision:current.revision,source_digest:current.source_digest,impact_id:pkg!.impact!.impact_id,approval_id:decision.approval!.approval_id,execution:binding(stage)});expect(result.project_revision).toBe(current.revision+1);await progress(stage+'_adopted');
   await call('workflow.run.resume',{...command,meta:meta(stage+'-resume')});return result;
  }
  await prepareAndAdopt('sample');
  const afterSample=count(),sampleCommit=f.host.revisions.activeCommit(project)!;
  await expect(call('task.prepare',{...taskInput('first_chapter',inputs.chapters),meta:meta('mislabel-full-as-first')})).rejects.toMatchObject({envelope:{code:'INVALID_REQUEST'}});
  await expect(call('task.prepare',{...taskInput('chapters'),meta:meta('blocked-batch-after-sample')})).rejects.toMatchObject({envelope:{code:'RUN_GATE_BLOCKED'}});
  expect(count()).toBe(afterSample);expect(f.host.revisions.activeCommit(project)).toEqual(sampleCommit);await progress('full_film_cannot_be_mislabeled_as_first_chapter');
  await prepareAndAdopt('first_chapter');const final=await prepareAndAdopt('chapters');
  const committed=f.host.revisions.activeCommit(project)!;expect(committed.revision).toBe(initial.revision+3);
  const render=await call('task.prepare',{meta:meta('delivery'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:committed.snapshot_id,base_revision:committed.revision,source_digest:committed.source_digest,execution:binding('delivery'),render_spec:null,use_host_render_defaults:true});
  expect((await terminal(render)).state).toBe('succeeded');const delivered=await call('delivery.read',{project_id:project,job_id:render.job_id});expect(delivered.state).toBe('ready');expect(delivered.snapshot_id).toBe(final.snapshot_id);
  const download=await fetch(`${f.host.origin}/api/ui/v1/projects/${project}/delivery/${render.job_id}/${delivered.download_ref}`,{headers:{Origin:f.host.origin,Authorization:'Bearer '+driver.token}});expect(download.status).toBe(200);const bytes=Buffer.from(await download.arrayBuffer());const video=join(out,'diagnostic-181s.mp4');await writeFile(video,bytes);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,nb_read_frames,r_frame_rate','-show_entries','format=duration','-of','json',video],{encoding:'utf8',timeout:60000,windowsHide:true}));
  const stream=probe.streams.find((s:{codec_type:string})=>s.codec_type==='video');expect(Number(stream.nb_read_frames)).toBe(5430);expect(Number(probe.format.duration)).toBeCloseTo(181,1);expect(stream.width).toBe(320);
  execFileSync('ffmpeg',['-nostdin','-v','error','-i',video,'-f','null','-'],{timeout:60000,windowsHide:true});
  expect((await call('workflow.run.read',{project_id:project,run_id:run.run_id})).state).toBe('completed');expect(f.host.revisions.activeCommit(project)).toEqual(committed);
  await progress('181s_snapshot_delivery_and_full_decode_passed');await writeFile(join(out,'diagnostic-181s-proof.json'),JSON.stringify({scope:'SYNTHETIC_ENGINEERING_DIAGNOSTIC_NOT_USER_FILM',frame_count:5430,duration_seconds:Number(probe.format.duration),width:320,height:180,full_decode:true,sha256:createHash('sha256').update(bytes).digest('hex'),first_chapter_gate_enforced:true,stage_ref_binding_enforced:true,revision_before:initial.revision,revision_after:committed.revision,snapshot_id:committed.snapshot_id,synthetic_audio:true,human_acceptance:false,tests_only_trusted_ui_confirmations:true},null,2)+'\n');
 }finally{failed.mockRestore();await f.close();}
},900000);
