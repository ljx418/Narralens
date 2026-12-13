import {it,expect} from 'vitest';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parseConversationBrief,prepareConversationBrief,importPreparedConversation} from '../../../src/host/creative/conversation-brief-import.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {assertBriefConsistency} from '../../../src/host/creative/creative-service.js';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.js';
import type {ResearchBrief,Decision} from '../../../src/contracts/agent-driven-types.js';
import {NarralensHost} from '../../../src/host/server.js';
import {ProjectCatalog} from '../../../src/host/projects/project-catalog.js';
import {CreationApplication} from '../../../src/host/agent-driven/creation-application.js';
import {createHostApplicationPorts} from '../../../src/mcp/host-application-ports.js';

const source='/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/inputs/china-us-2040/original-brief.json';
const content=async()=>parseConversationBrief(await readFile(source));
const research=async()=>prepareConversationBrief(await content(),'chaptered_research').intake_request!.brief as ResearchBrief;
it('keeps unknown research duration and all original source content, while unprofiled inputs retain the old duration refusal',async()=>{
 const raw=await content(),r=await research();expect(r.duration_seconds).toBeNull();expect(r.conversation_content).toEqual(raw);
 expect(r.conversation_digest).toBe(canonicalDigest(raw));expect(r.narration_asset_id).toBeNull();
 expect(prepareConversationBrief(raw).intake_request).toBeNull();
 const legacy={...r};delete (legacy as Partial<ResearchBrief>).intake_profile;
 expect(()=>validateAgentDefinition('Brief',legacy)).toThrow();
 for(const duration of [0,-1,1.5,86401])expect(()=>validateAgentDefinition('Brief',{...r,duration_seconds:duration})).toThrow();
 expect(()=>validateAgentDefinition('Brief',{...r,intake_profile:'any-new-profile'})).toThrow();
 const {intake_profile,conversation_content,conversation_digest,...short}=r;
 expect(()=>validateAgentDefinition('Brief',{...short,duration_seconds:90})).not.toThrow();
 expect(()=>validateAgentDefinition('Brief',{...short,duration_seconds:181})).toThrow();
 expect(()=>validateAgentDefinition('Brief',{...short,duration_seconds:null})).toThrow();
});
it('accepts an explicitly targeted long research duration without treating it as measured audio',async()=>{
 const data=await content();data.intent.target_duration_seconds=1380;const r=prepareConversationBrief(data,'chaptered_research');
 expect(r.intake_request!.brief.duration_seconds).toBe(1380);expect(r.content.intent.target_duration_seconds).toBe(1380);
 expect(r.production_approval).toBe('NOT_GRANTED');expect(r.content_approval).toBe('NOT_GRANTED');
 expect(r.issues.some(i=>i.code==='RESEARCH_EXECUTION_UNAVAILABLE')).toBe(true);
});
it('checks preserved-source digest, duration and semantic references even on direct Host-shaped input',async()=>{
 const original=await research();
 expect(()=>assertBriefConsistency({...original,conversation_digest:'0'.repeat(64)})).toThrow();
 expect(()=>assertBriefConsistency({...original,duration_seconds:1380})).toThrow();
 const dupe=structuredClone(original);dupe.conversation_content.materials.push({...dupe.conversation_content.materials[0]!,text:'different text but same ID'});dupe.conversation_digest=canonicalDigest(dupe.conversation_content);
 expect(()=>assertBriefConsistency(dupe)).toThrow();
 const dangling=structuredClone(original);dangling.conversation_content.draft.outline=[{heading:'x',point:'x',material_ids:['m-missing']}];dangling.conversation_digest=canonicalDigest(dangling.conversation_content);
 expect(()=>assertBriefConsistency(dangling)).toThrow();
});
it('persists the real package over HTTP/SQLite, replays after restart, exposes it in pending intake and rejects production with zero jobs/projects',async()=>{
 const root=await mkdtemp(join(tmpdir(),'narralens-research-intake-'));
 const vendorRoot='/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';let host:NarralensHost|undefined;
 const start=async()=>{
  let app!:CreationApplication;
  host=new NarralensHost({catalog:new ProjectCatalog(new Map()),dbPath:join(root,'host.sqlite'),snapshotsRoot:join(root,'snapshots'),adoptionStagingRoot:join(root,'stage'),migrationsRoot:join(root,'migrations'),derivedRoot:join(root,'derived'),openFilmVendorRoot:vendorRoot,agentApplication:h=>app=new CreationApplication(h,{createdRoot:join(root,'projects'),vendorRoot,instance:()=>({instance_id:'research-test',generation:1,api_version:'agent.v1',contract_version:'cp-a0-r4',capabilities:[],health:'ready'})})});
  await host.listen(0);const driver=app.auth.issue({principal_id:'research-owner',channel:'authenticated',expires_at:Date.now()+120000}),ui=app.auth.issue({principal_id:'research-owner',channel:'trusted_ui',expires_at:Date.now()+120000});
  const ports=createHostApplicationPorts({baseUrl:host.origin,headers:()=>({Authorization:'Bearer '+driver.token})});
  const request=(path:string,body?:unknown,human=false)=>fetch(host!.origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:host!.origin,...(human?{Cookie:app.auth.cookieName+'='+ui.token,'X-Narralens-CSRF':ui.csrf!}:{Authorization:'Bearer '+driver.token}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {ports,request};
 };
 const counts=()=>host!.revisions.compose(db=>Object.fromEntries(['project_state','job','project_transaction','cp_a0_bootstrap_command','cp_a0_run'].map(t=>[t,Number(db.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n)])));
 try{
  const prepared=prepareConversationBrief(await content(),'chaptered_research');let env=await start();const before=counts();
  const first=await importPreparedConversation(prepared,env.ports);expect(first.state).toBe('INTAKE_IMPORTED');expect(first.intake!.confirmed).toBe(false);expect(first.intake!.brief).toMatchObject({intake_profile:'chaptered_research',duration_seconds:null,conversation_content:prepared.content});
  expect((await importPreparedConversation(prepared,env.ports)).intake).toEqual(first.intake);
  const pending=await env.request('/api/ui/v1/intakes',undefined,true);expect(pending.status).toBe(200);expect((await pending.json()).intakes[0].brief.conversation_content).toEqual(prepared.content);
  const confirm=await env.request(`/api/agent/v1/intakes/${first.intake!.intake_id}/decision`,{meta:{idempotency_key:'research-confirm',correlation_id:'research-confirm'},intake_version:1,brief_sha256:first.intake!.brief_sha256,choice:'confirm_brief'},true);expect(confirm.status).toBe(200);const decision=await confirm.json() as Decision;
  const confirmed=await env.ports['intake.read']({intake_id:first.intake!.intake_id});expect(confirmed.next_actions).toContain('wait_research_profile');expect(confirmed.next_actions).not.toContain('create_project');
  const create=await env.request('/api/agent/v1/projects',{meta:{idempotency_key:'research-create',correlation_id:'research-create'},intake_id:first.intake!.intake_id,intake_version:1,decision_id:decision.decision_id});expect(create.status).toBe(503);expect(JSON.stringify(await create.json())).toContain('CAPABILITY_UNAVAILABLE');expect(counts()).toEqual(before);
  const bad=structuredClone(prepared.intake_request!);bad.meta={idempotency_key:'bad-source',correlation_id:'bad-source'};(bad.brief as ResearchBrief).conversation_digest='0'.repeat(64);
  expect((await env.request('/api/agent/v1/intakes',bad)).status).toBe(400);
  await host!.close();host=undefined;env=await start();const after=await env.ports['intake.read']({intake_id:first.intake!.intake_id});expect(after.brief).toEqual(first.intake!.brief);expect(after.brief_sha256).toBe(first.intake!.brief_sha256);expect(counts()).toEqual(before);
 }finally{if(host)await host.close();await rm(root,{recursive:true,force:true});}
},60000);

it('rejects both old fixed workflows for research content even with an accepted content relay and a unit-fixture project',async()=>{
 const {MemoryProductRepository}=await import('../product/support/memory-repository.js');
 const {TestAdoptionAuthority,TestFactPort,RELAY_CALLER,meta,fixedClock}=await import('../product/support/fixtures.js');
 const {CreativeService}=await import('../../../src/host/creative/creative-service.js');
 const {FixedWorkflowService}=await import('../../../src/host/creative/fixed-workflow-service.js');
 const {creativeInputClosure}=await import('../../../src/host/creative/creative-closure.js');
 const repository=new MemoryProductRepository(),creative=new CreativeService({repository,now:fixedClock});
 const service=new FixedWorkflowService({repository,adoption:new TestAdoptionAuthority(),facts:new TestFactPort(),now:fixedClock});
 const intake=await creative.putIntake({meta:meta('research-intake'),intake_id:null,base_version:0,brief:await research()},RELAY_CALLER);
 const digest=await repository.transaction(tx=>canonicalDigest(creativeInputClosure(tx,intake.intake_id,intake.version)));
 const decision=await creative.relayContentDecision({meta:meta('research-relay'),project_id:null,intake_id:intake.intake_id,intake_version:intake.version,input_digest:digest,request_id:'research-request',choice:'accept_content',source:'driver_relay',source_message_ref:'research-unit-fixture'},RELAY_CALLER);
 for(const template of ['local-short-film','personal-short-film'] as const){
  const ref={id:'unused',version:1,sha256:'a'.repeat(64)};
  await expect(service.prepareRun({meta:meta('run-'+template),project_id:'project-1',intake_decision_id:decision.decision_id,template_id:template,template_version:1,input_refs:[ref],input_digest:digest,style_ref:ref,content_type:'short_film'},RELAY_CALLER)).rejects.toMatchObject({code:'CAPABILITY_UNAVAILABLE',message:'No execution profile is registered for this research intake'});
 }
 expect(await repository.transaction(tx=>tx.list('run',{project_id:'project-1'}))).toEqual([]);
});

it('does not write a research package to a Host without explicit capability negotiation',async()=>{
 const p=prepareConversationBrief(await content(),'chaptered_research');let calls=0;
 const io={'intake.put':async()=>{calls++;throw Error('must not write');},'intake.read':async()=>{calls++;throw Error('must not read');}};
 expect((await importPreparedConversation(p,io)).state).toBe('WAITING_HOST');
 const instance={instance_id:'old-host',generation:1,api_version:'agent.v1' as const,contract_version:'cp-a0-r4' as const,capabilities:[],health:'ready' as const};
 expect((await importPreparedConversation(p,{...io,instance:async()=>instance})).state).toBe('WAITING_HOST');expect(calls).toBe(0);
});

it('checks actual UTF-8 Host envelope size before attempting intake, including preserved content overhead',async()=>{
 const {MAX_CONVERSATION_BYTES}=await import('../../../src/host/creative/conversation-brief-import.js');
 const data=await content();const sample=data.materials[0]!;
 data.materials=Array.from({length:100},(_,i)=>({...sample,id:'m-'+String(i+1).padStart(3,'0'),text:'x'.repeat(9000)}));
 for(const item of data.materials){const remaining=MAX_CONVERSATION_BYTES-100-Buffer.byteLength(JSON.stringify(data));if(remaining<=0)break;item.text+='x'.repeat(Math.min(remaining,12000-item.text.length));}
 const raw=Buffer.from(JSON.stringify(data));expect(raw.byteLength).toBe(MAX_CONVERSATION_BYTES-100);
 const p=prepareConversationBrief(parseConversationBrief(raw),'chaptered_research');
 expect(p.intake_request).toBeNull();expect(p.issues.some(i=>i.code==='HOST_REQUEST_TOO_LARGE'&&i.blocks_intake)).toBe(true);
 expect(p.content).toEqual(data);
});
