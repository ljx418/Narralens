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
const events:any[]=[];let sequence=0;
const meta=(name:string)=>({idempotency_key:'personal-swap-001-'+name.replaceAll('.','-'),correlation_id:'personal-swap-001-'+name.replaceAll('.','-')});
const save=async()=>{const path=B+'/real-swap-001-progress.json',temp=path+'.tmp-'+randomUUID();await writeFile(temp,JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n',{flag:'wx'});await rename(temp,path);};
const client=new Client({name:'narralens-personal-development',version:'1.0.0'},{capabilities:{}});
const transport=new StdioClientTransport({command:process.execPath,args:['--import',require.resolve('tsx/esm'),W+'/tools/agent-mcp.ts','--root',runtime],cwd:W,stderr:'pipe',env:{PATH:process.env.PATH!}});
transport.stderr?.on('data',()=>{}); // never log child environment or credentials
async function call(id:string,input:any){const route=registry.routes.find((r:any)=>r.id===id);if(!route?.tool)throw Error('NOT_MCP_TOOL:'+id);
 const result=await client.callTool({name:route.tool,...(input===null?{}:{arguments:input})},undefined,{timeout:120000});
 const value=result.structuredContent;events.push({sequence:++sequence,channel:'real_stdio_mcp',operation:id,isError:result.isError??false,result:value});await save();if(result.isError)throw Error('MCP_'+id+':'+(value as any)?.code);return validateAgentRouteOutput(id,value) as any;}
async function terminal(project:string,job:any){const deadline=Date.now()+3000000;while(Date.now()<deadline){const value=await call('job.read',{project_id:project,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(value.state)){if(value.state!=='succeeded')throw Error('JOB_'+value.state+':'+job.job_id);return value;}await new Promise(r=>setTimeout(r,2000));}throw Error('JOB_TIMEOUT');}
async function signal(name:string,value:any){await writeFile(B+'/real-swap-001-'+name+'.json',JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
const pause=()=>new Promise(r=>setTimeout(r,1000));
try{
 await client.connect(transport);
 const old=JSON.parse(await readFile(B+'/real-topic-003-progress.json','utf8'));
 const value=(id:string)=>old.events.find((e:any)=>e.operation===id&&!e.isError)?.result;
 const project=value('project.create').project_id;
 const original=await call('context.read',{project_id:'project_4e27e06461904a3e852a910a4bf0c1d2'});
 let context=await call('context.read',{project_id:project});if(context.project_revision!==2||context.active_jobs.length)throw Error('SECOND_PROJECT_NOT_IDLE_R2');
 const artifacts=old.events.filter((e:any)=>e.operation==='artifact.put'&&!e.isError).map((e:any)=>e.result),sr=artifacts.find((a:any)=>a.content.kind==='script'),sb=artifacts.find((a:any)=>a.content.kind==='storyboard');
 if(!sr||!sb||!context.artifacts.some((r:any)=>r.id===sb.ref.id&&r.version===sb.ref.version&&r.sha256===sb.ref.sha256))throw Error('ORIGINAL_STORYBOARD_MOVED');
 const response=await client.readResource({uri:'narralens://projects/'+project+'/local-assets?limit=64'});const inventory=JSON.parse(response.contents.find((c:any)=>typeof c.text==='string')!.text as string);
 const from=inventory.items.find((a:any)=>a.source_label==='NASA Johnson / SVS30771 / start0'),to=inventory.items.find((a:any)=>a.source_label==='NASA Johnson / SVS30771 / start35'),voice=inventory.items.find((a:any)=>a.source_label==='Windows SAPI Huihui / second topic measured narration');
 if(!from||!to||!voice||from.sha256===to.sha256||voice.sha256!=='e2e3691760fb9a3b38be52263baff69aa794359d592ffd94c9528559fa48a202')throw Error('REAL_SOURCE_SWAP_OR_VOICE_FACTS_MISSING');
 const board=structuredClone(sb.content),index=board.shots.findIndex((s:any)=>s.asset_id===from.asset_id);if(index<0||board.shots[index].duration_frames>to.media.duration_frames)throw Error('NO_FITTING_SHOT');
 const changed=board.shots[index];changed.asset_id=to.asset_id;
 if(board.shots.filter((s:any,i:number)=>JSON.stringify(s)!==JSON.stringify(sb.content.shots[i])).length!==1||board.shots.reduce((n:number,s:any)=>n+s.duration_frames,0)!==3291)throw Error('NOT_EXACTLY_ONE_VISUAL_CHANGE');
 await signal('difference',{project_id:project,shot_id:changed.shot_id,old_asset:{asset_id:from.asset_id,sha256:from.sha256},new_asset:{asset_id:to.asset_id,sha256:to.sha256},narration_asset_id:voice.asset_id,narration_sha256:voice.sha256,frame_count:3291,caption_script_and_all_other_shots_unchanged:true,baseline_snapshot:context.snapshot_id});
 const updated=await call('artifact.put',{meta:meta('board-v2'),project_id:project,artifact_id:sb.ref.id,base_version:sb.ref.version,input_digest:sr.input_digest,content:board,input_refs:[sr.ref]});if(updated.ref.version!==sb.ref.version+1)throw Error('BOARD_VERSION_NOT_PLUS_ONE');
 const input=sr.input_digest,styleRef=context.artifacts.find((r:any)=>r.id.startsWith('brief_'));if(!styleRef)throw Error('MISSING_STYLE');
 let run=await call('workflow.run.prepare',{meta:meta('run'),project_id:project,intake_decision_id:value('content.relay').decision_id,template_id:'personal-short-film',template_version:1,input_refs:[sr.ref,updated.ref],input_digest:input,style_ref:styleRef,content_type:'short_film'});await signal('project',{project_id:project});await signal('run',{project_id:project,run_id:run.run_id});
 for(const end=Date.now()+300000;Date.now()<end;){run=await call('workflow.run.read',{project_id:project,run_id:run.run_id});if(run.authorization?.state==='active')break;await pause();}if(run.authorization?.state!=='active')throw Error('SWAP_NORMAL_UI_AUTH_REQUIRED');
 const command={project_id:project,run_id:run.run_id,expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:run.authorization.authorization_id};await call('workflow.run.start',{...command,meta:meta('start')});
 const execution={run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:input,run_scope_digest:run.scope_digest,authorization_id:run.authorization.authorization_id};const prep=await call('task.prepare',{meta:meta('assemble'),project_id:project,kind:'assemble_draft',input_refs:[sr.ref,updated.ref],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null});await terminal(project,prep);
 let pkg:any;for(const end=Date.now()+2100000;Date.now()<end;){const observation=await call('workflow.read',{project_id:project});const node=observation.nodes.find((n:any)=>n.node_id==='sample');if(node&&['failed','unknown','cancelled'].includes(node.state))throw Error('SWAP_PREVIEW_'+node.state);run=await call('workflow.run.read',{project_id:project,run_id:run.run_id});const id=run.gates.find((g:any)=>g.kind==='sample')?.review_package_id;if(id){pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:id});if(pkg.state==='accepted'&&pkg.adoption_approval?.state==='active')break;}await pause();}if(!pkg?.impact||pkg.adoption_approval?.state!=='active')throw Error('SWAP_PREVIEW_OR_UI_REVIEW_NOT_READY');
 const applied=await call('change.apply',{meta:meta('adopt'),project_id:project,base_revision:context.project_revision,source_digest:context.source_digest,impact_id:pkg.impact.impact_id,approval_id:pkg.adoption_approval.approval_id,execution});if(applied.project_revision!==3||applied.snapshot_id!==pkg.impact.target_snapshot_id||applied.snapshot_id===context.snapshot_id)throw Error('SWAP_ADOPTION_SNAPSHOT_OR_REVISION_WRONG');await signal('adopted',{project_id:project,snapshot_id:applied.snapshot_id,project_revision:3});
 await call('workflow.run.resume',{...command,meta:meta('resume')});context=await call('context.read',{project_id:project});if(context.project_revision!==3||context.snapshot_id!==applied.snapshot_id)throw Error('SWAP_RENDER_NOT_NEW_COMMITTED_SNAPSHOT');const rendered=await call('task.prepare',{meta:meta('render'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution:{...execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});await terminal(project,rendered);const delivery=await call('delivery.read',{project_id:project,job_id:rendered.job_id});if(delivery.state!=='ready')throw Error('SWAP_DELIVERY_NOT_READY');
 const secondNative=await call('context.read',{project_id:project});if(secondNative.project_revision!==3||secondNative.snapshot_id!==applied.snapshot_id||secondNative.native_sync!=='loaded')throw Error('SWAP_SAVED_NATIVE_ACK_NOT_LOADED');
 const retained=await call('context.read',{project_id:original.project_id});if(retained.project_revision!==original.project_revision||retained.snapshot_id!==original.snapshot_id||retained.source_digest!==original.source_digest)throw Error('FIRST_PROJECT_CHANGED');
 const result={project_id:project,run_id:run.run_id,job_id:rendered.job_id,snapshot_id:applied.snapshot_id,project_revision:3,frame_count:3291,shots:board.shots.length,delivery,original_project_unchanged:true,native_loaded:secondNative.native_sync,native_ack:secondNative.native_ack??null,human:'NOT_RUN'};events.push({result});await save();await signal('ready',result);console.log(JSON.stringify({state:'SWAP_REAL_TOPIC_READY',...result,delivery:undefined}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
