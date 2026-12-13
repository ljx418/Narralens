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
const meta=(name:string)=>({idempotency_key:'personal-edit-011-'+name.replaceAll('.','-'),correlation_id:'personal-edit-011-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-edit-011-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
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
 const prior=JSON.parse(await readFile(B+'/real-edit-010-progress.json','utf8')),result=prior.events.at(-1).result;
 const project=result.project_id;let run=await call('workflow.run.read',{project_id:project,run_id:result.run_id});
 if(run.state!=='ready'||run.authorization?.state!=='active'||Date.parse(run.authorization.expires_at)<=Date.now())throw Error('NORMAL_UI_AUTHORIZATION_MISSING');
 const command={project_id:project,run_id:run.run_id,expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:run.authorization.authorization_id};
 await call('workflow.run.start',{meta:meta('start'),...command});
 const context=await call('context.read',{project_id:project});if(context.project_revision!==2||context.snapshot_id!==result.original_snapshot_id)throw Error('EDIT_BASE_MOVED');
 const execution={run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:run.scope.input_digest,run_scope_digest:run.scope_digest,authorization_id:run.authorization.authorization_id};
 const task=await call('task.prepare',{meta:meta('assemble'),project_id:project,kind:'assemble_draft',input_refs:[result.script_ref,result.storyboard_ref],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null});await terminal(project,task);
 let pkg:any;for(const end=Date.now()+2100000;Date.now()<end;){const observation=await call('workflow.read',{project_id:project}),node=observation.nodes.find((n:any)=>n.node_id==='sample');if(node&&['failed','unknown','cancelled'].includes(node.state))throw Error('EDIT_PREVIEW_'+node.state);run=await call('workflow.run.read',{project_id:project,run_id:run.run_id});const id=run.gates.find((g:any)=>g.kind==='sample')?.review_package_id;if(id){pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:id});break;}await new Promise(r=>setTimeout(r,2000));}
 if(!pkg?.impact||pkg.state!=='pending')throw Error('REAL_EDIT_REVIEW_NOT_PENDING');
 events.push({result:{project_id:project,run_id:run.run_id,package_id:pkg.package_id,execution,command,expected_original_snapshot:context.snapshot_id},scope:'real edited source and complete preview; pending development UI review; NOT human acceptance'});await save();console.log(JSON.stringify({project_id:project,run_id:run.run_id,package_id:pkg.package_id,state:'REAL_PREVIEW_WAITING_FOR_WORKBENCH_REVIEW'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
