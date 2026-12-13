import {it,expect} from 'vitest';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {executionProfile,executionIdentity,RESEARCH_PLAN,RESEARCH_PLAN_DIGEST,registeredExecutionPlanMatches} from '../../../src/host/creative/execution-profile.js';
import {guardExecution,type ExecutionGuardFacts} from '../../../src/host/creative/execution-guard.js';
import type {ExecutionBinding,ResearchRunScope,RunGate} from '../../../src/contracts/agent-driven-types.js';
const roles={sample:{script_ref:{id:'sample-script',version:1,sha256:'a'.repeat(64)},storyboard_ref:{id:'sample-board',version:1,sha256:'b'.repeat(64)},narration_asset_id:'sample-voice'},first_chapter:{script_ref:{id:'first-script',version:1,sha256:'a'.repeat(64)},storyboard_ref:{id:'first-board',version:1,sha256:'b'.repeat(64)},narration_asset_id:'first-voice'},chapters:{script_ref:{id:'full-script',version:1,sha256:'a'.repeat(64)},storyboard_ref:{id:'full-board',version:1,sha256:'b'.repeat(64)},narration_asset_id:'full-voice'},first_chapter_paragraph_ids:['p1']};
const scope=()=>validateAgentDefinition<ResearchRunScope>('RunScope',{project_id:'project-1',run_id:'research-1',plan_version:1,...executionIdentity('personal-research-film'),input_digest:'a'.repeat(64),content_type:'chaptered_research',research_inputs:roles,style_ref:{id:'style',version:1,sha256:'b'.repeat(64)},capability_fingerprint:'c'.repeat(64),allowed_actions:['clip.prepare','snapshot.render','qc.inspect','delivery.package','change.prepare','change.apply'],allow_paid:false,allow_external_write:false,allow_runtime_mutation:false});
function current(first:RunGate['state']='pending',stage='chapters'){
 const s=scope(),digest=canonicalDigest(s);const binding:ExecutionBinding={run_id:s.run_id,plan_version:1,step_id:stage,attempt:1,input_digest:s.input_digest,run_scope_digest:digest,authorization_id:'grant-1'};
 const gates:RunGate[]=['definition','sample','first_chapter','chapter_pack'].map(kind=>({gate_id:'gate-'+kind,kind:kind as RunGate['kind'],state:kind==='first_chapter'?first:'accepted',chapter_id:null,review_package_id:null,decision_id:null,input_digest:s.input_digest,output_digest:null,reuse_of_gate_id:null,reason:'unit review facts'}));
 const facts:ExecutionGuardFacts={project_id:s.project_id,run:{run_id:s.run_id,current_plan_version:1,state:'running',scope:s,run_scope_digest:digest},grant:{grant_id:'grant-1',run_scope_digest:digest,principal_id:'owner',state:'active',issued_at:100,expires_at:1000},attempt:{step_id:stage,attempt:1,state:'running',input_digest:s.input_digest,grant_id:'grant-1'},gates,principal_id:'owner',now_epoch_seconds:200};return {binding,facts};
}
it('registers a fixed five-stage digest matching an independently computed golden; legacy plans are distinct',()=>{
 expect(canonicalDigest(RESEARCH_PLAN)).toBe(RESEARCH_PLAN_DIGEST);expect(RESEARCH_PLAN_DIGEST).toBe('1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c');
 const p=executionProfile('personal-research-film');expect(p.workflow.stage_ids).toEqual(['definition','sample','first_chapter','chapters','delivery']);expect(p.gates).not.toContain('cover');expect(()=>validateAgentDefinition('FixedWorkflowVersion',p.workflow)).not.toThrow();
 expect(registeredExecutionPlanMatches(p.plan,scope())).toBe(true);expect(registeredExecutionPlanMatches(executionProfile('personal-short-film').plan,scope())).toBe(false);
 expect(()=>validateAgentDefinition('RunScope',{...scope(),content_type:'short_film'})).toThrow();expect(()=>validateAgentDefinition('RunScope',{...scope(),allow_paid:true})).toThrow();
});
for(const state of ['pending','changes_requested','rejected','stale'] as const)it(`blocks batch chapters when the first chapter is ${state}, despite accepted sample/pack`,()=>{
 const {binding,facts}=current(state);expect(()=>guardExecution(binding,{kind:'action',action:'clip.prepare',stage_id:'chapters'},facts)).toThrowError(expect.objectContaining({code:'RUN_GATE_BLOCKED'}));
});
it('allows batch preparation only with current accepted prerequisites; delivery independently requires the chapter pack',()=>{
 const {binding,facts}=current('accepted');expect(()=>guardExecution(binding,{kind:'action',action:'clip.prepare',stage_id:'chapters'},facts)).not.toThrow();
 const delivery=current('accepted','delivery');delivery.facts.gates.find(g=>g.kind==='chapter_pack')!.state='pending';
 expect(()=>guardExecution(delivery.binding,{kind:'action',action:'snapshot.render',stage_id:'delivery'},delivery.facts)).toThrowError(expect.objectContaining({code:'RUN_GATE_BLOCKED'}));
});
it('refuses research in the old RunPrepare branch and accepts only the new correlated pair',()=>{
 const input={meta:{idempotency_key:'x',correlation_id:'x'},project_id:'project-1',intake_decision_id:'decision-1',template_version:1,input_refs:[{id:'script',version:1,sha256:'a'.repeat(64)}],input_digest:'a'.repeat(64),style_ref:{id:'style',version:1,sha256:'b'.repeat(64)}};
 expect(()=>validateAgentDefinition('RunPrepare',{...input,template_id:'personal-research-film',content_type:'chaptered_research',research_inputs:roles})).not.toThrow();
 expect(()=>validateAgentDefinition('RunPrepare',{...input,template_id:'personal-short-film',content_type:'chaptered_research'})).toThrow();
 expect(()=>validateAgentDefinition('RunPrepare',{...input,template_id:'personal-research-film',content_type:'short_film'})).toThrow();
});
