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
const meta=(name:string)=>({idempotency_key:'personal-edit-010-'+name.replaceAll('.','-'),correlation_id:'personal-edit-010-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-edit-010-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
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
 const old=JSON.parse(await readFile(B+'/real-edit-007-progress.json','utf8')),saved=old.events.at(-1).result,project=saved.project_id;
 const previous=await call('workflow.run.read',{project_id:project,run_id:saved.run_id});
 if(!['completed','failed','cancelled'].includes(previous.state))await call('workflow.run.cancel',{meta:meta('cancel-failed-adoption-run'),project_id:project,run_id:previous.run_id,expected_plan_version:1,run_scope_digest:previous.scope_digest,authorization_id:previous.authorization.authorization_id});
 const current=await call('context.read',{project_id:project});
 if(current.project_revision!==2||current.snapshot_id!==saved.original_snapshot_id||current.active_jobs.length)throw Error('ORIGINAL_BASE_NOT_RESTORED');
 const original=JSON.parse(await readFile(B+'/real-film-development-001-progress.json','utf8'));
 const script=original.events.find((e:any)=>e.operation==='artifact.put'&&!e.isError&&e.result.content.kind==='script').result;
 const firstEdit=JSON.parse(await readFile(B+'/real-edit-004-progress.json','utf8'));
 const board=firstEdit.events.find((e:any)=>e.operation==='artifact.put'&&!e.isError).result;
 if(script.ref.sha256!==saved.script_ref.sha256||board.ref.sha256!==saved.storyboard_ref.sha256||!current.artifacts.some((r:any)=>r.id===board.ref.id&&r.version===board.ref.version&&r.sha256===board.ref.sha256))throw Error('CREATIVE_INPUT_MOVED');
 const decision=original.events.find((e:any)=>e.operation==='content.relay'&&!e.isError).result;
 const styleRef=current.artifacts.find((r:any)=>r.id.startsWith('brief_'));if(!styleRef)throw Error('MISSING_STYLE_REF');
 const run=await call('workflow.run.prepare',{meta:meta('new-run'),project_id:project,intake_decision_id:decision.decision_id,template_id:'personal-short-film',template_version:1,input_refs:[script.ref,board.ref],input_digest:script.input_digest,style_ref:styleRef,content_type:'short_film'});
 events.push({result:{project_id:project,run_id:run.run_id,original_snapshot_id:current.snapshot_id,original_source_digest:current.source_digest,script_ref:script.ref,storyboard_ref:board.ref,scope:'same retained project; new legitimate attempt, old failed capture preserved'}});await save();console.log(JSON.stringify({project_id:project,run_id:run.run_id,state:'READY_FOR_NORMAL_UI_AUTHORIZATION'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
