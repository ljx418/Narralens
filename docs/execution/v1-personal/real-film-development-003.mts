/** Isolated development media exercise using real stdio MCP + authenticated UI HTTP.
 * UI confirmations here are automation evidence, NEVER creator/human approval.
 * No direct DB access, no author source edits, no bearer/ticket logging. */
import {readFile,writeFile,mkdir,copyFile,constants} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const runtime='/home/administrator/.local/state/narralens-v1-personal-film-001';
const require=createRequire(W+'/package.json');
const {Client}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
const {StdioClientTransport}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href);
const {canonicalDigest,styleDigest}=await import(W+'/src/host/creative/digest.ts');
const {requestWorkbenchEntry}=await import(W+'/src/launcher/workbench-entry.ts');
const {validateAgentRouteOutput}=await import(W+'/src/contracts/agent-driven-validator.ts');
const registry=JSON.parse(await readFile(W+'/contracts/agent-driven-a.registry.json','utf8'));
const connection=JSON.parse(await readFile(runtime+'/connection.json','utf8'));
let cookie='',csrf='';const events:any[]=[];let sequence=0;
const meta=(name:string)=>({idempotency_key:'personal-film-003-'+name.replaceAll('.','-'),correlation_id:'personal-film-003-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-film-development-003-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
async function ui(path:string,body?:any){const r=await fetch(connection.origin+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Origin:connection.origin,Cookie:cookie,'X-Narralens-CSRF':csrf,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();events.push({sequence:++sequence,channel:'automated_development_ui_not_human',path,status:r.status,result});await save();if(!r.ok)throw Error('UI_'+r.status+':'+result.code);return result;}
const client=new Client({name:'narralens-personal-development',version:'1.0.0'},{capabilities:{}});
const transport=new StdioClientTransport({command:process.execPath,args:['--import',require.resolve('tsx/esm'),W+'/src/mcp/stdio-main.ts'],cwd:W,stderr:'pipe',env:{PATH:process.env.PATH!,NARRALENS_HOST_URL:connection.origin,NARRALENS_HOST_TOKEN:connection.token}});
transport.stderr?.on('data',()=>{}); // never log child environment or credentials
async function call(id:string,input:any){const route=registry.routes.find((r:any)=>r.id===id);if(!route?.tool)throw Error('NOT_MCP_TOOL:'+id);
 const result=await client.callTool({name:route.tool,...(input===null?{}:{arguments:input})},undefined,{timeout:120000});
 const value=result.structuredContent;events.push({sequence:++sequence,channel:'real_stdio_mcp',operation:id,isError:result.isError??false,result:value});await save();if(result.isError)throw Error('MCP_'+id+':'+(value as any)?.code);return validateAgentRouteOutput(id,value) as any;}
async function terminal(project:string,job:any){const deadline=Date.now()+3000000;while(Date.now()<deadline){const value=await call('job.read',{project_id:project,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(value.state)){if(value.state!=='succeeded')throw Error('JOB_'+value.state+':'+job.job_id);return value;}await new Promise(r=>setTimeout(r,2000));}throw Error('JOB_TIMEOUT');}
try{
 await client.connect(transport);
 const prior=JSON.parse(await readFile(B+'/real-film-development-002-progress.json','utf8'));
 const run=prior.events.find((e:any)=>e.operation==='workflow.run.prepare'&&!e.isError).result;
 const project=run.project_id;let context=await call('context.read',{project_id:project});
 if(context.project_revision!==2||context.snapshot_id!=='7bb2d63af8cad63451ec6a783c138833c816536dae50bd9625c324748c4faefd')throw Error('RETAINED_AUTHOR_MOVED');
 let current=await call('workflow.run.read',{project_id:project,run_id:run.run_id});
 if(current.state!=='running')throw Error('RUN_NOT_RUNNING:'+current.state);
 let authorization=current.authorization;
 if(!authorization||authorization.state!=='active'||Date.parse(authorization.expires_at)<=Date.now()){
  const entry=await requestWorkbenchEntry(runtime),ticket=new URL(entry.url).hash.slice('#workbench_ticket='.length);
  const exchanged=await fetch(connection.origin+'/api/workbench/session/exchange',{method:'POST',redirect:'error',headers:{Origin:connection.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})});
  if(!exchanged.ok)throw Error('UI_EXCHANGE_FAILED');cookie=exchanged.headers.get('set-cookie')!.split(';')[0]!;csrf=(await exchanged.json()).csrf;
  // Development automation only. NOT human approval or ordinary Agent privilege.
  authorization=await ui(`/api/agent/v1/projects/${project}/runs/${run.run_id}/authorization`,{meta:meta('renew-render-scope'),project_id:project,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'});
 }
 const execution={run_id:run.run_id,plan_version:1,step_id:'delivery',attempt:1,input_digest:run.scope.input_digest,run_scope_digest:run.scope_digest,authorization_id:authorization.authorization_id};
 const rendered=await call('task.prepare',{meta:meta('render-existing-adopted'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null,use_host_render_defaults:true});
 await terminal(project,rendered);
 const delivery=await call('delivery.read',{project_id:project,job_id:rendered.job_id});if(delivery.state!=='ready')throw Error('NO_DELIVERY');
 events.push({result:{project_id:project,run_id:run.run_id,job_id:rendered.job_id,snapshot_id:context.snapshot_id,delivery},scope:'real Chinese mixed-media final export; browser edit/reopen/second topic pending; NOT human acceptance'});await save();console.log(JSON.stringify({project_id:project,job_id:rendered.job_id,state:delivery.state,scope:'NOT_V1_ACCEPTANCE'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
