/** Isolated development media exercise using real stdio MCP + authenticated UI HTTP.
 * UI confirmations here are automation evidence, NEVER creator/human approval.
 * No direct DB access, no author source edits, no bearer/ticket logging. */
import {readFile,writeFile,mkdir,copyFile,constants,rename} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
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
const meta=(name:string)=>({idempotency_key:'personal-edit-013-'+name.replaceAll('.','-'),correlation_id:'personal-edit-013-'+name.replaceAll('.','-')});
const save=async()=>{const path=B+'/real-edit-013-progress.json',temp=path+'.tmp-'+randomUUID();await writeFile(temp,JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n',{flag:'wx'});await rename(temp,path);};
async function ui(path:string,body?:any){const r=await fetch(connection.origin+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Origin:connection.origin,Cookie:cookie,'X-Narralens-CSRF':csrf,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();events.push({sequence:++sequence,channel:'automated_development_ui_not_human',path,status:r.status,result});await save();if(!r.ok)throw Error('UI_'+r.status+':'+result.code);return result;}
const client=new Client({name:'narralens-personal-development',version:'1.0.0'},{capabilities:{}});
const transport=new StdioClientTransport({command:process.execPath,args:['--import',require.resolve('tsx/esm'),W+'/tools/agent-mcp.ts','--root',runtime],cwd:W,stderr:'pipe',env:{PATH:process.env.PATH!}});
transport.stderr?.on('data',()=>{}); // never log child environment or credentials
async function call(id:string,input:any){const route=registry.routes.find((r:any)=>r.id===id);if(!route?.tool)throw Error('NOT_MCP_TOOL:'+id);
 const result=await client.callTool({name:route.tool,...(input===null?{}:{arguments:input})},undefined,{timeout:120000});
 const value=result.structuredContent;events.push({sequence:++sequence,channel:'real_stdio_mcp',operation:id,isError:result.isError??false,result:value});await save();if(result.isError)throw Error('MCP_'+id+':'+(value as any)?.code);return validateAgentRouteOutput(id,value) as any;}
async function terminal(project:string,job:any){const deadline=Date.now()+3000000;while(Date.now()<deadline){const value=await call('job.read',{project_id:project,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(value.state)){if(value.state!=='succeeded')throw Error('JOB_'+value.state+':'+job.job_id);return value;}await new Promise(r=>setTimeout(r,2000));}throw Error('JOB_TIMEOUT');}
try{
 await client.connect(transport);
 const base=JSON.parse(await readFile(B+'/real-edit012-applied-stable.json','utf8')),project=base.project_id;
 let run=await call('workflow.run.read',{project_id:project,run_id:'run-743dc23e-df14-40e8-bf23-d0fb2ba182d8'});
 const auth=run.authorization;if(auth?.state!=='active'||Date.parse(auth.expires_at)<Date.now()+30*60*1000)throw Error('FRESH_NORMAL_UI_RENEWAL_REQUIRED');
 const context=await call('context.read',{project_id:project});if(context.project_revision!==3||context.snapshot_id!==base.snapshot_id||context.source_digest!==base.source_digest)throw Error('COMMITTED_EDIT_MOVED');
 const command={project_id:project,run_id:run.run_id,expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};
 await call('workflow.run.resume',{...command,meta:meta('resume-failed-delivery')});
 const execution={run_id:run.run_id,plan_version:1,step_id:'delivery',attempt:2,input_digest:run.scope.input_digest,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};
 const job=await call('task.prepare',{meta:meta('retry-render-same-committed-snapshot'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null,use_host_render_defaults:true});await terminal(project,job);
 const delivery=await call('delivery.read',{project_id:project,job_id:job.job_id});if(delivery.state!=='ready')throw Error('EDITED_DELIVERY_NOT_READY');
 const after=await call('context.read',{project_id:project});if(after.project_revision!==3||after.snapshot_id!==base.snapshot_id||after.source_digest!==base.source_digest)throw Error('RETRY_CHANGED_AUTHOR');
 events.push({scope:'same snapshot render retry on actual configured media volume, no re-adoption, NOT human acceptance',result:{project_id:project,run_id:run.run_id,job_id:job.job_id,snapshot_id:base.snapshot_id,source_digest:base.source_digest,project_revision:3,delivery}});await save();console.log(JSON.stringify({project_id:project,job_id:job.job_id,snapshot_id:base.snapshot_id,state:'REAL_EDITED_DELIVERY_READY'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
