import { expect,it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import type { ApplicationPorts,JobReceipt,RenderSpec,ReviewPackage } from '../../../src/contracts/agent-driven-types.js';
import { validateAgentRouteInput,validateAgentRouteOutput } from '../../../src/contracts/agent-driven-validator.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { computeRenderConfigDigest } from '../../../src/host/render/render-profile.js';
import { RENDER_PIN } from '../../../src/host/render/upstream-pin.js';
import { titleCandidateChoices,titleCandidatePrompt,TITLE_CANDIDATE_QUESTION_ID } from '../../../src/contracts/title-candidate-contract.js';

/**
 * The delivery handoff note, read over the real Gateway UI RPC.
 *
 * The delivery is a real one: the registered personal pipeline runs to a published
 * package, and the note is then asked for over `POST /narralens/api/ui/call` with the
 * independent UI cookie and proof the Gateway itself minted — no Host GET, no third
 * alias, and no agent.v1 operation. The media is a 60-second local diagnostic at
 * 320x180 with a sine; it is NOT Chinese narration, a browser or a human acceptance.
 */
it('hands the creator note of a real ready delivery over the real Gateway call, and refuses everything else',async()=>{
 const f=await createdProjectFixture({localInputs:true,nativeStage:{width:320,height:180},title:'choice'});
 const meta=(id:string)=>({idempotency_key:id,correlation_id:id});
 async function call<K extends keyof ApplicationPorts>(id:K,input:Parameters<ApplicationPorts[K]>[0],ui=false):Promise<Awaited<ReturnType<ApplicationPorts[K]>>>{
  return validateAgentRouteOutput(id,await f.app.dispatcher.invoke(id,validateAgentRouteInput(id,input),ui?f.ui.principal:f.driver.principal));
 }
 async function terminal(job:JobReceipt,timeout=240000){const end=Date.now()+timeout;while(Date.now()<end){
  const response=await f.request(`/api/agent/v1/projects/${f.projectId}/jobs/${job.job_id}`);expect(response.status).toBe(200);job=await response.json() as JobReceipt;
  if(['succeeded','failed','cancelled','attention'].includes(job.state))return job;
  await new Promise<void>(done=>setTimeout(done,50));
 }throw new Error('Actual production Job did not converge: '+job.state);}
 try{
  const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error',...args],{timeout:60000,windowsHide:true});
  ff(['-f','lavfi','-i','color=c=0x185a88:s=320x180:r=30:d=60','-threads','1','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',join(f.root,'inputs','video.mp4')]);
  ff(['-f','lavfi','-i','sine=frequency=430:sample_rate=48000:duration=60','-threads','1','-c:a','pcm_s16le',join(f.root,'inputs','voice.wav')]);
  const ui=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
  const assets=[];
  for(const [file,kind]of [['video.mp4','video'],['voice.wav','audio']]as const){const bytes=await readFile(join(f.root,'inputs',file));
   assets.push(await f.app.localAssets!.import({project_id:f.projectId,idempotency_key:'import-'+kind,relative_path:file,
    expected_sha256:createHash('sha256').update(bytes).digest('hex'),kind,source:{kind:'generated',label:'Locally generated diagnostic, no creator video claim'},
    license:{status:'cleared',label:'Self-generated local noncommercial test signal only',commercial_use:false},recording_origin:kind==='audio'?'synthetic':null,attestation_ref:'diagnostic-'+kind},ui));
  }
  const created=f.app.creation.forProject(f.projectId)!,brief=structuredClone(created.brief);
  brief.duration_seconds=60;brief.local_asset_ids=assets.map(a=>a.asset_id);brief.narration_asset_id=assets[1]!.asset_id;
  Object.assign(brief.content_brief.material_strategy,{asset_ids:brief.local_asset_ids,narration_asset_id:brief.narration_asset_id,
   rights_refs:assets.map(a=>({id:a.rights_ref,version:1,sha256:a.registration_digest}))});
  const intake=await call('intake.put',{meta:meta('update'),intake_id:created.request.intake_id,base_version:1,brief});
  // This version is the one the delivery Run will use. Reconfirming a title against
  // the previous brief would be stale because the material strategy above changed.
  const titleQuestion=await call('question.put',{meta:meta('title-question'),intake_id:intake.intake_id,
   expected_intake_version:intake.version,question_id:TITLE_CANDIDATE_QUESTION_ID,expected_question_version:0,
   input_digest:intake.brief_sha256,prompt:titleCandidatePrompt(intake.brief),kind:'choice',
   choices:titleCandidateChoices(intake.brief),skip_allowed:true},true);
  await call('question.answer.ui',{meta:meta('title-answer'),intake_id:intake.intake_id,expected_intake_version:intake.version,
   question_id:titleQuestion.question_id,question_version:titleQuestion.version,input_digest:titleQuestion.input_digest,
   expected_answer_version:0,action:'answer_choice',text:null,choice_id:titleQuestion.choices[0]!.choice_id,source_message_ref:null},true);
  const repo=new ProductSqliteRepository(f.host.revisions),input=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,intake.intake_id,intake.version)));
  const script=await call('artifact.put',{meta:meta('script'),project_id:f.projectId,artifact_id:null,base_version:0,input_digest:input,
   content:{kind:'script',paragraphs:[{paragraph_id:'p1',text:'本地诊断第一段。'},{paragraph_id:'p2',text:'本地诊断第二段。'},{paragraph_id:'p3',text:'可编辑概念说明。'}]},input_refs:[]});
  const board=await call('artifact.put',{meta:meta('board'),project_id:f.projectId,artifact_id:null,base_version:0,input_digest:input,
   content:{kind:'storyboard',fps:30,shots:[{shot_id:'s1',paragraph_id:'p1',asset_id:assets[0]!.asset_id,duration_frames:600,caption:'第一段诊断字幕',concept_text:'独立可编辑文字'},
    {shot_id:'s2',paragraph_id:'p2',asset_id:assets[0]!.asset_id,duration_frames:600,caption:'第二段诊断字幕',concept_text:''},
    {shot_id:'s3',paragraph_id:'p3',asset_id:null,duration_frames:600,caption:'概念说明',concept_text:'原生可编辑概念'}]},input_refs:[script.ref]});
  const style=await repo.transaction(tx=>{const row=tx.list('artifact_version',{project_id:f.projectId}).find(a=>a.kind==='brief')!;return {id:row.artifact_id,version:row.version,sha256:row.content_digest};});
  const content=await call('content.relay',{meta:meta('content'),project_id:f.projectId,intake_id:intake.intake_id,intake_version:intake.version,input_digest:input,
   request_id:'diagnostic-content',choice:'accept_content',source:'driver_relay',source_message_ref:'automated_diagnostic_not_human_approval'});
  const run=await call('workflow.run.prepare',{meta:meta('run'),project_id:f.projectId,intake_decision_id:content.decision_id,template_id:'personal-short-film',template_version:1,
   input_refs:[script.ref,board.ref],input_digest:input,style_ref:style,content_type:'short_film'});
  const grant=await call('workflow.run.authorize',{meta:meta('authorize'),project_id:f.projectId,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'},true);
  const command={project_id:f.projectId,run_id:run.run_id,expected_plan_version:1 as const,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id};
  await call('workflow.run.start',{...command,meta:meta('start')});
  const execution={run_id:run.run_id,plan_version:1 as const,step_id:'sample',attempt:1,input_digest:input,run_scope_digest:run.scope_digest,authorization_id:grant.authorization_id};
  const prepared=await call('task.prepare',{meta:meta('assemble'),project_id:f.projectId,kind:'assemble_draft',input_refs:[script.ref,board.ref],
   snapshot_id:f.commit.snapshot_id,base_revision:1,source_digest:f.commit.source_digest,execution,render_spec:null});
  expect(await terminal(prepared)).toMatchObject({state:'succeeded'});
  let pkg:ReviewPackage|undefined;const previewEnd=Date.now()+240000;
  while(Date.now()<previewEnd){
   const current=await call('workflow.run.read',{project_id:f.projectId,run_id:run.run_id});
   const id=current.gates.find(g=>g.kind==='sample')?.review_package_id;
   if(id){pkg=await call('review.read',{project_id:f.projectId,run_id:run.run_id,package_id:id});break;}
   await new Promise<void>(done=>setTimeout(done,50));
  }
  expect(pkg?.parts).toHaveLength(5);
  const decision=await call('review.decide',{meta:meta('review'),project_id:f.projectId,run_id:run.run_id,package_id:pkg!.package_id,package_version:pkg!.version,
   plan_version:1,input_digest:pkg!.input_digest,output_digest:pkg!.output_digest,quality_digest:pkg!.quality_digest,choice:'accept_and_adopt',
   impact_id:pkg!.impact!.impact_id,plan_sha256:pkg!.impact!.plan_sha256},true);
  const applied=await call('change.apply',{meta:meta('adopt'),project_id:f.projectId,base_revision:1,source_digest:f.commit.source_digest,
   impact_id:pkg!.impact!.impact_id,approval_id:decision.approval!.approval_id,execution});
  await call('workflow.run.resume',{...command,meta:meta('resume-render')});
  const spec:RenderSpec={engine_id:'openfilm',engine_version:RENDER_PIN.upstream_sha,config_digest:'0'.repeat(64),width:320,height:180,
   fps_numerator:30,fps_denominator:1,container:'mp4',video_codec:'h264',audio_codec:'aac'};
  spec.config_digest=computeRenderConfigDigest({render_spec:spec,upstream_sha:RENDER_PIN.upstream_sha,worker_sha256:RENDER_PIN.worker_sha256});
  const current=f.host.revisions.activeCommit(f.projectId)!;
  const render=await call('task.prepare',{meta:meta('render'),project_id:f.projectId,kind:'render_snapshot',input_refs:[],snapshot_id:current.snapshot_id,
   base_revision:current.revision,source_digest:current.source_digest,execution:{...execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});
  expect(await terminal(render)).toMatchObject({state:'succeeded'});

  // The existing delivery read is unchanged, and it is what the note is built from.
  const read=await f.request(`/api/agent/v1/projects/${f.projectId}/delivery/${render.job_id}`);expect(read.status).toBe(200);
  const delivery=validateAgentRouteOutput('delivery.read',await read.json());
  expect(delivery).toMatchObject({state:'ready',qc:'passed',snapshot_id:applied.snapshot_id});

  // The real workbench session, minted by the Gateway for this project only.
  const opened=await f.request('/api/ui/v1/projects/'+f.projectId+'/native-open',{},true);expect(opened.status).toBe(200);
  const link=new URL((await opened.json() as {url:string}).url);
  const exchanged=await fetch(link.origin+'/narralens/session/exchange',{method:'POST',headers:{Origin:link.origin,'Content-Type':'application/json'},
   body:JSON.stringify({ticket:link.hash.slice('#native_ticket='.length)})});expect(exchanged.status).toBe(200);
  const cookies=(exchanged.headers as unknown as {getSetCookie?:()=>string[]}).getSetCookie?.()??[exchanged.headers.get('set-cookie')??''];
  const uiCookie=cookies.find(v=>/^narralens_ui_[0-9a-f]+=/.test(v))!.split(';')[0]!;
  const nativeCookie=cookies.find(v=>/^narralens_native_[0-9a-f]+=/.test(v))!.split(';')[0]!;
  const session=await exchanged.json() as {csrf:string;ui:{format:string;csrf:string}};
  expect(session.ui.format).toBe('narralens.gateway-ui-session@1');
  const uiCall=(payload:unknown,overrides:{origin?:string;cookie?:string|null;proof?:string|null}={})=>{
   const headers:Record<string,string>={Origin:overrides.origin??link.origin,'Content-Type':'application/json'};
   const cookie=overrides.cookie===undefined?uiCookie:overrides.cookie;if(cookie!==null)headers.Cookie=cookie;
   const proof=overrides.proof===undefined?session.ui.csrf:overrides.proof;if(proof!==null)headers['X-Narralens-Workbench-CSRF']=proof;
   return fetch(link.origin+'/narralens/api/ui/call',{method:'POST',headers,body:JSON.stringify(payload)});
  };
  const handoff={surface:'workbench.v1',operation:'delivery.handoff.read',input:{job_id:render.job_id}};

  // 1. The real request succeeds, and what comes back is the note and nothing more.
  const answer=await uiCall(handoff);expect(answer.status).toBe(200);
  const note=await answer.json() as {format:string;project_id:string;job_id:string;snapshot_id:string;delivery_id:string;filename:string;markdown:string;handoff_digest:string};
  expect(note.format).toBe('narralens.delivery-handoff-note@1');
  expect(note.project_id).toBe(f.projectId);expect(note.job_id).toBe(render.job_id);
  expect(note.snapshot_id).toBe(applied.snapshot_id);expect(note.delivery_id).toBe(delivery.manifest!.delivery_id);
  // The title is the exact candidate the trusted workbench answered before brief
  // confirmation; the published delivery's own Run/closure is what makes it eligible.
  expect(titleQuestion.choices[0]?.label).toBeTruthy();
  expect(note.markdown).toContain(`# ${titleQuestion.choices[0]!.label}`);
  expect(note.markdown).toContain('标题来源：创作者自述。');
  expect(note.filename).toBe(`delivery-handoff-${render.job_id}.md`);
  expect(note.handoff_digest).toMatch(/^[a-f0-9]{64}$/);
  expect(Object.keys(note).sort()).toEqual(['delivery_id','filename','format','handoff_digest','job_id','markdown','project_id','snapshot_id']);
  // 2. It is Chinese, it says what can be obtained, and it leaks no path and no token.
  expect(note.markdown).toContain('## 可取得的附件');expect(note.markdown).toContain('## 质检结论');
  expect(note.markdown).toContain('320×180');expect(note.markdown).toContain(note.handoff_digest);
  expect(JSON.stringify(note)).not.toContain(delivery.download_ref!);
  expect(JSON.stringify(note)).not.toContain(f.root);
  expect(note.markdown).not.toContain('Bearer');expect(note.markdown).not.toMatch(/[A-Za-z]:\\/);

  // 3. The same note, asked for twice, is the same note.
  const again=await uiCall(handoff);expect(again.status).toBe(200);
  expect(await again.json()).toEqual(note);

  // 4. No UI authority, no note: the native credential is not a UI credential.
  expect((await uiCall(handoff,{cookie:nativeCookie,proof:session.csrf})).status).toBe(401);
  expect((await uiCall(handoff,{cookie:null})).status).toBe(401);
  expect((await uiCall(handoff,{proof:null})).status).toBe(401);
  expect((await uiCall(handoff,{proof:'0'.repeat(session.ui.csrf.length)})).status).toBe(401);
  expect((await uiCall(handoff,{origin:'http://127.0.0.1:1'})).status).toBe(403);

  // 5. It is not an agent.v1 operation, and it is not any other operation of the surface.
  expect((await uiCall({surface:'agent.v1',operation:'delivery.handoff.read',input:{project_id:f.projectId,job_id:render.job_id}})).status).toBe(400);
  expect((await uiCall({surface:'workbench.v1',operation:'delivery.handoff.write',input:{job_id:render.job_id}})).status).toBe(400);
  expect((await uiCall({surface:'workbench.v1',operation:'delivery.handoff.read',input:{job_id:render.job_id},actor:'someone'})).status).toBe(400);

  // 6. The browser may name the Job and nothing else — no project, no path, no digest.
  expect((await uiCall({...handoff,input:{job_id:render.job_id,project_id:f.projectId}})).status).toBe(400);
  expect((await uiCall({...handoff,input:{job_id:render.job_id,project_id:'another_project'}})).status).toBe(403);
  expect((await uiCall({...handoff,input:{job_id:render.job_id,manifest:delivery.manifest}})).status).toBe(400);
  expect((await uiCall({...handoff,input:{job_id:render.job_id,sha256:delivery.manifest!.media_ref.sha256}})).status).toBe(400);
  expect((await uiCall({...handoff,input:{path:join(f.root,'projects')}})).status).toBe(400);
  expect((await uiCall({...handoff,input:{job_id:'not a job id'}})).status).toBe(400);
  expect((await uiCall({...handoff,input:{}})).status).toBe(400);
  expect((await uiCall({...handoff,input:[]})).status).toBe(400);

  // 7. Nothing is handed over for a Job this session does not own, or that is no delivery.
  for(const job of ['job_of_another_principal',prepared.job_id]){
   const refused=await uiCall({...handoff,input:{job_id:job}});expect(refused.status).toBe(404);
   const body=await refused.json() as {code:string};
   expect(body.code).toBe('NOT_FOUND');expect(JSON.stringify(body)).not.toContain('markdown');
  }
  // A foreign principal never obtains a UI session for this project at all.
  const foreign=f.app.auth.issue({principal_id:'foreign',channel:'trusted_ui',expires_at:Date.now()+60000});
  expect((await fetch(f.host.origin+'/api/ui/v1/projects/'+f.projectId+'/native-open',{method:'POST',headers:{Origin:f.host.origin,
   Cookie:f.app.auth.cookieName+'='+foreign.token,'X-Narralens-CSRF':foreign.csrf!,'Content-Type':'application/json'},body:'{}'})).status).toBe(404);

  // 8. The film is still served the way it always was.
  const download=await fetch(`${f.host.origin}/api/ui/v1/projects/${f.projectId}/delivery/${render.job_id}/${delivery.download_ref}`,
   {headers:{Authorization:'Bearer '+f.driver.token,Origin:f.host.origin,Range:'bytes=0-63'}});
  expect(download.status).toBe(206);expect(download.headers.get('etag')).toBe('"'+delivery.manifest!.media_ref.sha256+'"');
  expect((await download.arrayBuffer()).byteLength).toBe(64);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(current); // reading a note never increments a revision
 }finally{await f.close();}
},600000);
