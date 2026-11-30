import { expect,it } from 'vitest';
import { readFile,mkdtemp,rm,statfs } from 'node:fs/promises';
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

/** Real production Host/store/executors/authority/encode/decode/download. The media
 * is a 60-second local diagnostic at 320x180 with a sine, NOT Chinese narration,
 * mixed downloaded/Comfy content, a browser or human V1 acceptance. No fake facts. */
it('uses the operator C-volume store through real preview, adoption, full encode/decode and original ready delivery',async()=>{
 const external=await mkdtemp('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/var/v1-personal/delivery-store-test-');
 const fs=await statfs(external);expect(Number(fs.bavail)*Number(fs.bsize)).toBeGreaterThan(2*1024**3);
 const f=await createdProjectFixture({localInputs:true,nativeStage:{width:320,height:180},deliveryRoot:external});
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
  expect(f.app.productionReadiness()).toMatchObject({available:true});
  expect(f.app.productionCapabilities().map(c=>c.state)).toEqual(['available','available','available','available']);
  const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error',...args],{timeout:60000,windowsHide:true});
  ff(['-f','lavfi','-i','color=c=0x185a88:s=320x180:r=30:d=60','-threads','1','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',join(f.root,'inputs','video.mp4')]);
  ff(['-f','lavfi','-i','sine=frequency=430:sample_rate=48000:duration=60','-threads','1','-c:a','pcm_s16le',join(f.root,'inputs','voice.wav')]);
  const ui=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
  const assets=[];
  for(const [file,kind]of [['video.mp4','video'],['voice.wav','audio']] as const){const bytes=await readFile(join(f.root,'inputs',file));
   assets.push(await f.app.localAssets!.import({project_id:f.projectId,idempotency_key:'import-'+kind,relative_path:file,
    expected_sha256:createHash('sha256').update(bytes).digest('hex'),kind,source:{kind:'generated',label:'Locally generated diagnostic, no creator video claim'},
    license:{status:'cleared',label:'Self-generated local noncommercial test signal only',commercial_use:false},recording_origin:kind==='audio'?'synthetic':null,attestation_ref:'diagnostic-'+kind},ui));
  }
  const created=f.app.creation.forProject(f.projectId)!,brief=structuredClone(created.brief);
  brief.duration_seconds=60;brief.local_asset_ids=assets.map(a=>a.asset_id);brief.narration_asset_id=assets[1]!.asset_id;
  Object.assign(brief.content_brief.material_strategy,{asset_ids:brief.local_asset_ids,narration_asset_id:brief.narration_asset_id,
   rights_refs:assets.map(a=>({id:a.rights_ref,version:1,sha256:a.registration_digest}))});
  const intake=await call('intake.put',{meta:meta('update'),intake_id:created.request.intake_id,base_version:1,brief});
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
  expect(pkg?.parts).toHaveLength(5);expect(pkg?.impact).toBeTruthy();
  const decision=await call('review.decide',{meta:meta('review'),project_id:f.projectId,run_id:run.run_id,package_id:pkg!.package_id,package_version:pkg!.version,
   plan_version:1,input_digest:pkg!.input_digest,output_digest:pkg!.output_digest,quality_digest:pkg!.quality_digest,choice:'accept_and_adopt',
   impact_id:pkg!.impact!.impact_id,plan_sha256:pkg!.impact!.plan_sha256},true);
  const applied=await call('change.apply',{meta:meta('adopt'),project_id:f.projectId,base_revision:1,source_digest:f.commit.source_digest,
   impact_id:pkg!.impact!.impact_id,approval_id:decision.approval!.approval_id,execution});
  expect(applied.project_revision).toBe(2);
  expect((await call('workflow.run.read',{project_id:f.projectId,run_id:run.run_id})).gates.find(g=>g.kind==='adoption')).toMatchObject({state:'accepted',reason:'committed_source_adoption'});
  await call('workflow.run.resume',{...command,meta:meta('resume-render')});
  const spec:RenderSpec={engine_id:'openfilm',engine_version:RENDER_PIN.upstream_sha,config_digest:'0'.repeat(64),width:320,height:180,
   fps_numerator:30,fps_denominator:1,container:'mp4',video_codec:'h264',audio_codec:'aac'};
  spec.config_digest=computeRenderConfigDigest({render_spec:spec,upstream_sha:RENDER_PIN.upstream_sha,worker_sha256:RENDER_PIN.worker_sha256});
  const current=f.host.revisions.activeCommit(f.projectId)!;
  const render=await call('task.prepare',{meta:meta('render'),project_id:f.projectId,kind:'render_snapshot',input_refs:[],snapshot_id:current.snapshot_id,
   base_revision:current.revision,source_digest:current.source_digest,execution:{...execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});
  const finished=await terminal(render);expect(finished).toMatchObject({state:'succeeded',result_ref:{version:1}});
  const response=await f.request(`/api/agent/v1/projects/${f.projectId}/delivery/${render.job_id}`);expect(response.status).toBe(200);
  const delivery=validateAgentRouteOutput('delivery.read',await response.json());expect(delivery).toMatchObject({state:'ready',qc:'passed',snapshot_id:applied.snapshot_id});
  expect(delivery.manifest!.render_spec).toEqual(spec);
  expect(delivery.manifest!.qc.find(q=>q.id==='inputs_rights')?.reason).toContain('commercial permission is NOT certified');
  expect(delivery.manifest!.qc.every(q=>['pass','not_applicable'].includes(q.status))).toBe(true);
  const url=`${f.host.origin}/api/ui/v1/projects/${f.projectId}/delivery/${render.job_id}/${delivery.download_ref}`;
  const download=await fetch(url,{headers:{Authorization:'Bearer '+f.driver.token,Origin:f.host.origin,Range:'bytes=0-63'}});
  expect(download.status).toBe(206);expect(download.headers.get('etag')).toBe('"'+delivery.manifest!.media_ref.sha256+'"');
  expect((await download.arrayBuffer()).byteLength).toBe(64);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(current); // rendering never increments revision
  expect((await call('workflow.run.read',{project_id:f.projectId,run_id:run.run_id})).state).toBe('completed');
 }finally{await f.close();await rm(external,{recursive:true});}
},600000);
