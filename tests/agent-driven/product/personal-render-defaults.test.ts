import { expect,it } from 'vitest';
import { validateAgentDefinition } from '../../../src/contracts/agent-driven-validator.js';
const input={meta:{idempotency_key:'render',correlation_id:'render'},project_id:'project',kind:'render_snapshot',input_refs:[],snapshot_id:'snapshot',
 base_revision:1,source_digest:'a'.repeat(64),execution:{run_id:'run',plan_version:1,step_id:'delivery',attempt:1,input_digest:'b'.repeat(64),run_scope_digest:'c'.repeat(64),authorization_id:'grant'},render_spec:null};
it('requires the explicit pinned-default intent instead of silently accepting an absent RenderSpec',()=>{
 expect(()=>validateAgentDefinition('TaskPrepare',input)).toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,use_host_render_defaults:true})).not.toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,use_host_render_defaults:false})).toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,use_host_render_defaults:true,snapshot_id:null})).toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,use_host_render_defaults:true,kind:'assemble_draft'})).toThrow();
});
it('rejects ambiguous explicit and default configuration, and preserves unknown-field refusal',()=>{
 const spec={engine_id:'openfilm',engine_version:'fixed',config_digest:'d'.repeat(64),width:1920,height:1080,fps_numerator:30,fps_denominator:1,container:'mp4',video_codec:'h264',audio_codec:'aac'};
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,render_spec:spec})).not.toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,render_spec:spec,use_host_render_defaults:true})).toThrow();
 expect(()=>validateAgentDefinition('TaskPrepare',{...input,use_host_render_defaults:true,unaccepted:true})).toThrow();
});

it('advertises the additive personal contract explicitly and refuses an unknown version',()=>{
 const value={instance_id:'instance',generation:1,api_version:'agent.v1',contract_version:'cp-a0-r4+personal-v1',capabilities:[],health:'starting'};
 expect(()=>validateAgentDefinition('Instance',value)).not.toThrow();
 expect(()=>validateAgentDefinition('Instance',{...value,contract_version:'unreviewed'})).toThrow();
});
