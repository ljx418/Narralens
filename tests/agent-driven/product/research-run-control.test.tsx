// @vitest-environment happy-dom
import {afterEach,it,expect,vi}from 'vitest';
import {cleanup,render,screen,fireEvent,waitFor}from '@testing-library/react';
import {PersonalRunControl}from '../../../src/app/observation/PersonalRunControl.js';
import {AgentWorkbenchClient}from '../../../src/app/agent-workbench-client.js';
import {executionProfile,executionIdentity}from '../../../src/host/creative/execution-profile.js';
import {canonicalDigest}from '../../../src/host/creative/digest.js';
import {validateAgentDefinition}from '../../../src/contracts/agent-driven-validator.js';
import type {WorkflowRun,RunScope}from '../../../src/contracts/agent-driven-types.js';
afterEach(cleanup);
function run(template:'personal-research-film'|'personal-short-film'|'local-short-film'):WorkflowRun{
 const ref={id:'source',version:1,sha256:'a'.repeat(64)},role={script_ref:ref,storyboard_ref:{...ref,id:'board'},narration_asset_id:'voice'};
 const scope={project_id:'project-1',run_id:'run-1',plan_version:1,...executionIdentity(template),input_digest:'a'.repeat(64),
  content_type:template==='personal-research-film'?'chaptered_research':'short_film',style_ref:ref,capability_fingerprint:'b'.repeat(64),
  allowed_actions:['clip.prepare','snapshot.render','qc.inspect','delivery.package','change.prepare','change.apply'],allow_paid:false,allow_external_write:false,allow_runtime_mutation:false,
  ...(template==='personal-research-film'?{research_inputs:{sample:role,first_chapter:role,chapters:role,first_chapter_paragraph_ids:['p1']}}:{})}as RunScope;
 return validateAgentDefinition<WorkflowRun>('WorkflowRun',{project_id:'project-1',run_id:'run-1',plan_version:1,workflow:executionProfile(template).workflow,
  scope,scope_digest:canonicalDigest(scope),authorization:null,state:'ready',gates:[],checkpoint_id:null,observed_at:new Date().toISOString(),next_actions:['authorize_run']});
}
it.each(['personal-research-film','personal-short-film']as const)('real %s button passes through the actual client and validates its matching grant',async template=>{
 const value=run(template);const grant={authorization_id:'grant-1',scope:value.scope,scope_digest:value.scope_digest,principal_id:'owner',decision_id:'decision-1',state:'active',issued_at:new Date().toISOString(),expires_at:new Date(Date.now()+3600000).toISOString(),channel:'trusted_ui'};
 const call=vi.fn(async()=>grant);const client=new AgentWorkbenchClient({call},value.project_id);
 render(<PersonalRunControl client={client}run={value}nowMs={Date.now()}/>);
 fireEvent.click(screen.getByRole('button',{name:'允许 Agent 继续当前制作计划'}));
 await waitFor(()=>expect(call).toHaveBeenCalledTimes(1));
 expect(call.mock.calls[0]).toEqual(['agent.v1','workflow.run.authorize',expect.objectContaining({project_id:value.project_id,run_id:value.run_id,scope_digest:value.scope_digest,choice:'authorize'}),undefined]);
 await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('授权已记录'));
});
it('keeps foreign projects and unsupported legacy templates away from the authorization transport',async()=>{
 const call=vi.fn(async()=>{throw Error('must not reach transport');});const client=new AgentWorkbenchClient({call},'project-1'),meta={idempotency_key:'key',correlation_id:'corr'};
 await expect(client.authorizeRun({...run('personal-research-film'),project_id:'foreign'},meta)).rejects.toThrow('INVALID_RUN_AUTHORIZATION');
 await expect(client.authorizeRun(run('local-short-film'),meta)).rejects.toThrow('INVALID_RUN_AUTHORIZATION');expect(call).not.toHaveBeenCalled();
});
