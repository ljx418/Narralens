import { describe, expect, it } from 'vitest';
import { validateAgentDefinition } from '../../../src/contracts/agent-driven-validator.js';
import { canonicalDigest, FIXED_PLAN, FIXED_PLAN_EXECUTION_DIGEST } from '../../../src/host/creative/digest.js';
import { executionIdentity, executionProfile, PERSONAL_PLAN, PERSONAL_PLAN_DIGEST, registeredExecutionPlanMatches } from '../../../src/host/creative/execution-profile.js';

const base={project_id:'project',run_id:'run',plan_version:1,input_digest:'a'.repeat(64),content_type:'short_film',
 style_ref:{id:'style',version:1,sha256:'b'.repeat(64)},capability_fingerprint:'c'.repeat(64),
 allowed_actions:['clip.prepare','snapshot.render','qc.inspect','delivery.package','change.prepare','change.apply'],
 allow_paid:false,allow_external_write:false,allow_runtime_mutation:false};

describe('two registered fixed profiles, never a user-defined DAG',()=>{
 it('retains the legacy golden and matches the independently computed personal golden',()=>{
  expect(canonicalDigest(FIXED_PLAN)).toBe(FIXED_PLAN_EXECUTION_DIGEST);
  expect(canonicalDigest(PERSONAL_PLAN)).toBe(PERSONAL_PLAN_DIGEST);
 });
 for(const name of ['local-short-film','personal-short-film']){
  it(`validates the correlated ${name} workflow/scope and refuses crossed authorization`,()=>{
   const profile=executionProfile(name),scope={...base,...executionIdentity(name)};
   expect(()=>validateAgentDefinition('FixedWorkflowVersion',profile.workflow)).not.toThrow();
   expect(()=>validateAgentDefinition('RunScope',scope)).not.toThrow();
   expect(registeredExecutionPlanMatches(profile.plan,scope)).toBe(true);
   const other=executionProfile(name==='local-short-film'?'personal-short-film':'local-short-film');
   expect(registeredExecutionPlanMatches(other.plan,scope)).toBe(false);
   expect(registeredExecutionPlanMatches(profile.plan,{...scope,execution_digest:other.workflow.execution_digest})).toBe(false);
   expect(()=>validateAgentDefinition('RunScope',{...scope,execution_digest:other.workflow.execution_digest})).toThrow();
   expect(()=>validateAgentDefinition('FixedWorkflowVersion',{...profile.workflow,stage_ids:other.workflow.stage_ids})).toThrow();
   expect(()=>validateAgentDefinition('RunScope',{...scope,allow_paid:true})).toThrow();
   const modified=structuredClone(profile.plan);(modified.stages as unknown as Array<{after:string[]}>)[1]!.after=[];
   expect(registeredExecutionPlanMatches(modified,scope)).toBe(false);
  });
 }
 it('cannot mutate the registry or register an arbitrary workflow',()=>{
  const profile=executionProfile('personal-short-film');(profile.plan.stages as unknown as unknown[]).pop();
  expect(executionProfile('personal-short-film').plan.stages).toHaveLength(3);
  expect(()=>executionProfile('arbitrary')).toThrow();
  expect(registeredExecutionPlanMatches(PERSONAL_PLAN,null)).toBe(false);
 });
});
