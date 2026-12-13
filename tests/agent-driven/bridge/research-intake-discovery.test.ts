import {it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {contractDefinitionSchema} from '../../../src/mcp/tool-schemas.js';
import {FACADE_SUPPORTED_CONTRACTS} from '../../../src/mcp/mcp-server.js';
import {parseConversationBrief,prepareConversationBrief} from '../../../src/host/creative/conversation-brief-import.js';
it('expands the actual MCP intake tool schema and validates both the legacy and new research payloads',async()=>{
 const schema=contractDefinitionSchema('IntakePut');expect(JSON.stringify(schema)).not.toContain('"$ref"');
 const ajv=new Ajv2020({strict:true});addFormats(ajv);const check=ajv.compile(schema as object);
 const base='/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1';
 const research=prepareConversationBrief(parseConversationBrief(await readFile(base+'/inputs/china-us-2040/original-brief.json')),'chaptered_research').intake_request!;
 expect(check(research)).toBe(true);
 const short=prepareConversationBrief(parseConversationBrief(await readFile(base+'/narralens-chat-summary/example-ready.json'))).intake_request!;
 expect(check(short)).toBe(true);expect(check({...short,brief:{...short.brief,duration_seconds:null}})).toBe(false);
 expect(FACADE_SUPPORTED_CONTRACTS).toContain('cp-a0-r4+research-intake-v1');
});

it('uses an actual MCP transport to refuse old/missing-capability Hosts before put and accept the explicit research capability',async()=>{
 const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
 const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
 const {createMcpServer}=await import('../../../src/mcp/mcp-server.js');
 const {canonicalDigest}=await import('../../../src/host/creative/digest.js');
 const input=prepareConversationBrief(parseConversationBrief(await readFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/inputs/china-us-2040/original-brief.json')),'chaptered_research').intake_request!;
 for(const mode of ['old','missing-capability','new'] as const){
  let writes=0;
  const instance={instance_id:'mcp-research-host',generation:1,api_version:'agent.v1',contract_version:mode==='old'?'cp-a0-r4':'cp-a0-r4+research-intake-v1',capabilities:mode==='new'?[{id:'research_intake',version:1,state:'available',reason:'content_only'}]:[],health:'ready'};
  const ports={instance:async()=>instance,'intake.put':async()=>{writes++;return {intake_id:'research-1',version:1,brief:input.brief,brief_sha256:canonicalDigest(input.brief),confirmed:false,next_actions:['confirm_brief'],questions:[],current_answers:[]};}};
  const server=createMcpServer({ports:ports as unknown as import('../../../src/contracts/agent-driven-types.js').ApplicationPorts});
  const client=new Client({name:'research-test',version:'1.0.0'},{capabilities:{}});const [a,b]=InMemoryTransport.createLinkedPair();
  try{
   await Promise.all([client.connect(a),server.connect(b)]);
   const tools=await client.listTools();expect(tools.tools.some(t=>t.name==='narralens_intake_put')).toBe(true);
   const result=await client.callTool({name:'narralens_intake_put',arguments:input});
   if(mode==='new'){expect(result.isError).toBeFalsy();expect(writes).toBe(1);}
   else {expect(result.isError).toBe(true);expect(writes).toBe(0);}
  }finally{await client.close();await server.close();}
 }
});

it('refuses research run dispatch on an intake-only or unavailable Host with zero workflow writes',async()=>{
 const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');const {createMcpServer}=await import('../../../src/mcp/mcp-server.js');
 const {contractDefinitionSchema}=await import('../../../src/mcp/tool-schemas.js');
 const roles=Object.fromEntries(['sample','first_chapter','chapters'].map(stage=>[stage,{script_ref:{id:stage+'-script',version:1,sha256:'a'.repeat(64)},storyboard_ref:{id:stage+'-board',version:1,sha256:'b'.repeat(64)},narration_asset_id:stage+'-voice'}]));
 const input={meta:{idempotency_key:'workflow-test',correlation_id:'workflow-test'},project_id:'project-1',intake_decision_id:'decision-1',template_id:'personal-research-film',template_version:1,input_refs:[{id:'script',version:1,sha256:'a'.repeat(64)}],input_digest:'a'.repeat(64),style_ref:{id:'style',version:1,sha256:'b'.repeat(64)},content_type:'chaptered_research',research_inputs:{...roles,first_chapter_paragraph_ids:['p1']}};
 const ajv=new Ajv2020({strict:true});addFormats(ajv);const check=ajv.compile(contractDefinitionSchema('RunPrepare'));expect(check(input)).toBe(true);expect(check({...input,surprise:true})).toBe(false);
 for(const mode of ['intake-only','missing','unavailable'] as const){
  let writes=0;const instance={instance_id:'mcp-research-host',generation:1,api_version:'agent.v1',contract_version:mode==='intake-only'?'cp-a0-r4+research-intake-v1':'cp-a0-r4+research-v1',capabilities:mode==='unavailable'?[{id:'research_workflow',version:1,state:'unavailable',reason:'operator_disabled'}]:[],health:'ready'};
  const ports={instance:async()=>instance,'workflow.run.prepare':async()=>{writes++;throw Error('must not dispatch');}};
  const server=createMcpServer({ports:ports as unknown as import('../../../src/contracts/agent-driven-types.js').ApplicationPorts});const client=new Client({name:'research-workflow-test',version:'1.0.0'},{capabilities:{}});const [a,b]=InMemoryTransport.createLinkedPair();
  try{await Promise.all([client.connect(a),server.connect(b)]);const result=await client.callTool({name:'narralens_workflow_run_prepare',arguments:input});expect(result.isError).toBe(true);expect(writes).toBe(0);}finally{await client.close();await server.close();}
 }
});
