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
const meta=(name:string)=>({idempotency_key:'personal-film-002-'+name.replaceAll('.','-'),correlation_id:'personal-film-002-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-film-development-002-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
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
 const entry=await requestWorkbenchEntry(runtime),ticket=new URL(entry.url).hash.slice('#workbench_ticket='.length);
 const exchange=await fetch(connection.origin+'/api/workbench/session/exchange',{method:'POST',redirect:'error',headers:{Origin:connection.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})});
 if(!exchange.ok)throw Error('UI_EXCHANGE_FAILED');cookie=exchange.headers.get('set-cookie')!.split(';')[0]!;csrf=(await exchange.json()).csrf;
 const old=JSON.parse(await readFile(B+'/real-film-development-001-failed-002.json','utf8'));
 const result=(operation:string)=>old.events.find((e:any)=>e.operation===operation&&!e.isError)?.result;
 const originalRun=result('workflow.run.prepare'),project=result('project.create').project_id;
 // The producer configuration changed. Preserve the failed Run and SOURCE_ONLY
 // tree, cancel it through the real contract, and authorize a new Run in SAME project.
 const previous=await call('workflow.run.read',{project_id:project,run_id:originalRun.run_id});
 if(!['completed','failed','cancelled'].includes(previous.state)){
  const oldGrant=old.events.find((e:any)=>e.path===`/api/agent/v1/projects/${project}/runs/${originalRun.run_id}/authorization`)?.result;
  await call('workflow.run.cancel',{meta:meta('cancel-obsolete-preview-profile'),project_id:project,run_id:originalRun.run_id,expected_plan_version:1,
   run_scope_digest:previous.scope_digest,authorization_id:previous.authorization?.authorization_id??oldGrant.authorization_id});
 }
 let context=await call('context.read',{project_id:project});
 if(context.project_revision!==1)throw Error('AUTHOR_CHANGED_RECONCILE_BEFORE_NEW_RUN');
 const styleRef=context.artifacts.find((r:any)=>r.id.startsWith('brief_'));if(!styleRef)throw Error('MISSING_PUBLIC_BRIEF_REF');
 const intake=await call('intake.read',{intake_id:result('intake.put').intake_id});
 const artifacts=old.events.filter((e:any)=>e.operation==='artifact.put'&&!e.isError).map((e:any)=>e.result);
 const sr=artifacts.find((a:any)=>a.content.kind==='script'),sb=artifacts.find((a:any)=>a.content.kind==='storyboard');
 if(!sr||!sb||sr.input_digest!==sb.input_digest)throw Error('ORIGINAL_ARTIFACTS_UNAVAILABLE');
 const input=sr.input_digest,content=result('content.relay'),board=sb.content;
 const narration=JSON.parse(await readFile(W+'/var/v1-personal/narration-001/receipt.json','utf8'));
 const run=await call('workflow.run.prepare',{meta:meta('run'),project_id:project,intake_decision_id:content.decision_id,template_id:'personal-short-film',template_version:1,input_refs:[sr.ref,sb.ref],input_digest:input,style_ref:styleRef,content_type:'short_film'});
 const auth=await ui(`/api/agent/v1/projects/${project}/runs/${run.run_id}/authorization`,{meta:meta('authorize'),project_id:project,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'});
 const command={project_id:project,run_id:run.run_id,expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};await call('workflow.run.start',{...command,meta:meta('start')});
 const execution={run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:input,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};
 const prep=await call('task.prepare',{meta:meta('assemble'),project_id:project,kind:'assemble_draft',input_refs:[sr.ref,sb.ref],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null});await terminal(project,prep);
 let pkg:any;const end=Date.now()+2100000;while(Date.now()<end){const observation=await call('workflow.read',{project_id:project});const observed=observation.nodes.find((n:any)=>n.node_id==='sample');if(observed&&['failed','unknown','cancelled'].includes(observed.state))throw Error('ACTUAL_PREVIEW_'+observed.state+':'+observed.job_id);const current=await call('workflow.run.read',{project_id:project,run_id:run.run_id});const id=current.gates.find((g:any)=>g.kind==='sample')?.review_package_id;if(id){pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:id});break;}await new Promise(r=>setTimeout(r,2000));}if(!pkg?.impact)throw Error('PREVIEW_TIMEOUT');
 // Automated development exercise only. A real creator makes this decision in the workbench.
 const adopted=await ui(`/api/agent/v1/projects/${project}/runs/${run.run_id}/reviews/${pkg.package_id}/decision`,{meta:meta('review'),project_id:project,run_id:run.run_id,package_id:pkg.package_id,package_version:pkg.version,plan_version:1,input_digest:pkg.input_digest,output_digest:pkg.output_digest,quality_digest:pkg.quality_digest,choice:'accept_and_adopt',impact_id:pkg.impact.impact_id,plan_sha256:pkg.impact.plan_sha256});
 const applied=await call('change.apply',{meta:meta('adopt'),project_id:project,base_revision:context.project_revision,source_digest:context.source_digest,impact_id:pkg.impact.impact_id,approval_id:adopted.approval.approval_id,execution});
 await call('workflow.run.resume',{...command,meta:meta('resume')});context=await call('context.read',{project_id:project});
 const rendered=await call('task.prepare',{meta:meta('render'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution:{...execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});await terminal(project,rendered);
 const delivery=await call('delivery.read',{project_id:project,job_id:rendered.job_id});if(delivery.state!=='ready')throw Error('NO_DELIVERY');
 events.push({result:{project_id:project,run_id:run.run_id,job_id:rendered.job_id,snapshot_id:applied.snapshot_id,frame_count:narration.frame_count,shots:board.shots.length,delivery},scope:'real_media_development_only; browser/change/reopen/second_topic pending'});await save();console.log(JSON.stringify({project_id:project,job_id:rendered.job_id,state:delivery.state,scope:'NOT_V1_ACCEPTANCE'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
