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
const meta=(name:string)=>({idempotency_key:'personal-edit-012-'+name.replaceAll('.','-'),correlation_id:'personal-edit-012-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-edit-012-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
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
 const prior=JSON.parse(await readFile(B+'/real-edit-011-progress.json','utf8')),saved=prior.events.at(-1).result;
 const project=saved.project_id,run=await call('workflow.run.read',{project_id:project,run_id:saved.run_id});
 const pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:saved.package_id});
 // Approval comes ONLY from the ordinary MCP read, never from browser test output.
 const approval=pkg.adoption_approval;if(pkg.state!=='accepted'||!approval||approval.state!=='active'||Date.parse(approval.expires_at)<=Date.now()||approval.plan_sha256!==pkg.impact?.plan_sha256)throw Error('ORIGINAL_UI_ADOPTION_APPROVAL_NOT_READABLE');
 const before=await call('context.read',{project_id:project});if(before.project_revision!==2||before.snapshot_id!==saved.expected_original_snapshot)throw Error('EDIT_ADOPTION_BASE_MOVED');
 const applied=await call('change.apply',{meta:meta('adopt-from-readback'),project_id:project,base_revision:before.project_revision,source_digest:before.source_digest,impact_id:pkg.impact.impact_id,approval_id:approval.approval_id,execution:saved.execution});
 if(applied.project_revision!==3||applied.snapshot_id!==pkg.impact.target_snapshot_id||applied.snapshot_id===before.snapshot_id)throw Error('EDIT_ADOPTION_FACTS_WRONG');
 await call('workflow.run.resume',{...saved.command,meta:meta('resume')});
 const context=await call('context.read',{project_id:project});if(context.project_revision!==3||context.snapshot_id!==applied.snapshot_id)throw Error('ADOPTED_SOURCE_NOT_CURRENT');
 const job=await call('task.prepare',{meta:meta('render-edited-snapshot'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution:{...saved.execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});await terminal(project,job);
 const delivery=await call('delivery.read',{project_id:project,job_id:job.job_id});if(delivery.state!=='ready')throw Error('EDITED_DELIVERY_NOT_READY');
 events.push({scope:'same project modification via normal workbench decision and MCP approval readback; NOT human acceptance',result:{project_id:project,run_id:run.run_id,job_id:job.job_id,snapshot_id:applied.snapshot_id,source_digest:applied.source_digest,project_revision:3,delivery}});await save();console.log(JSON.stringify({project_id:project,job_id:job.job_id,snapshot_id:applied.snapshot_id,state:'REAL_EDITED_DELIVERY_READY'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
