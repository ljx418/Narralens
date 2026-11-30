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
const meta=(name:string)=>({idempotency_key:'personal-edit-004-'+name.replaceAll('.','-'),correlation_id:'personal-edit-004-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-edit-004-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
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
 const old=JSON.parse(await readFile(B+'/real-film-development-001-progress.json','utf8'));
 const value=(id:string)=>old.events.find((e:any)=>e.operation===id&&!e.isError)?.result;
 const project=value('project.create').project_id;
 const current=await call('context.read',{project_id:project});
 if(current.project_revision!==2||current.snapshot_id!=='7bb2d63af8cad63451ec6a783c138833c816536dae50bd9625c324748c4faefd'||current.active_jobs.length)throw Error('RETAINED_PROJECT_NOT_IDLE_AT_ORIGINAL_REVISION');
 const artifacts=old.events.filter((e:any)=>e.operation==='artifact.put'&&!e.isError).map((e:any)=>e.result);
 const script=artifacts.find((a:any)=>a.content.kind==='script'),original=artifacts.find((a:any)=>a.content.kind==='storyboard');
 if(!script||!original||!current.artifacts.some((r:any)=>r.id===original.ref.id&&r.version===original.ref.version&&r.sha256===original.ref.sha256))throw Error('STORYBOARD_WAS_EDITED_ELSEWHERE');
 const board=structuredClone(original.content);
 const wrap=(text:string)=>text.split(/\r\n?|\n/).flatMap(line=>line.match(/.{1,21}/gu)??[]).join('\n');
 let changedCard=false;
 for(const shot of board.shots){shot.caption=wrap(shot.caption);if(shot.asset_id===null&&shot.concept_text){shot.concept_text='大纲先行\n每段回答一个问题\n画面服务旁白，先审片再细调';changedCard=true;}}
 if(!changedCard)throw Error('ORIGINAL_EDITABLE_CONCEPT_CARD_MISSING');
 board.shots.at(-1).caption+='\n实拍来源：NASA Johnson（示例画面）';
 await mkdir(W+'/var/v1-personal/creator-notes',{recursive:true});
 await writeFile(W+'/var/v1-personal/creator-notes/storyboard-edit-004.json',JSON.stringify(board,null,2)+'\n',{flag:'wx'});
 const updated=await call('artifact.put',{meta:meta('board-v2'),project_id:project,artifact_id:original.ref.id,base_version:original.ref.version,input_digest:script.input_digest,content:board,input_refs:[script.ref]});
 if(updated.ref.version!==original.ref.version+1)throw Error('ARTIFACT_VERSION_NOT_PLUS_ONE');
 const styleRef=current.artifacts.find((r:any)=>r.id.startsWith('brief_'));if(!styleRef)throw Error('ORIGINAL_STYLE_REF_MISSING');
 const run=await call('workflow.run.prepare',{meta:meta('run'),project_id:project,intake_decision_id:value('content.relay').decision_id,template_id:'personal-short-film',template_version:1,input_refs:[script.ref,updated.ref],input_digest:script.input_digest,style_ref:styleRef,content_type:'short_film'});
 const after=await call('context.read',{project_id:project});if(after.project_revision!==2||after.snapshot_id!==current.snapshot_id)throw Error('PREPARATION_CHANGED_AUTHOR');
 events.push({scope:'development request only, no human approval',result:{project_id:project,run_id:run.run_id,original_snapshot_id:current.snapshot_id,original_source_digest:current.source_digest,script_ref:script.ref,storyboard_ref:updated.ref,edited_card:true,edited_caption_layout:true,frames_unchanged:true,next:'normal UI Run authorization'}});await save();
 console.log(JSON.stringify({project_id:project,run_id:run.run_id,state:'READY_FOR_DEVELOPMENT_UI_AUTHORIZATION',human:'NOT_RUN'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
