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
const meta=(name:string)=>({idempotency_key:'personal-film-001-'+name.replaceAll('.','-'),correlation_id:'personal-film-001-'+name.replaceAll('.','-')});
const save=async()=>writeFile(B+'/real-film-development-001-progress.json',JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n');
async function ui(path:string,body?:any){const r=await fetch(connection.origin+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Origin:connection.origin,Cookie:cookie,'X-Narralens-CSRF':csrf,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();events.push({sequence:++sequence,channel:'automated_development_ui_not_human',path,status:r.status,result});await save();if(!r.ok)throw Error('UI_'+r.status+':'+result.code);return result;}
const client=new Client({name:'narralens-personal-development',version:'1.0.0'},{capabilities:{}});
const transport=new StdioClientTransport({command:process.execPath,args:['--import',require.resolve('tsx/esm'),W+'/src/mcp/stdio-main.ts'],cwd:W,stderr:'pipe',env:{PATH:process.env.PATH!,NARRALENS_HOST_URL:connection.origin,NARRALENS_HOST_TOKEN:connection.token}});
transport.stderr?.on('data',()=>{}); // never log child environment or credentials
async function call(id:string,input:any){const route=registry.routes.find((r:any)=>r.id===id);if(!route?.tool)throw Error('NOT_MCP_TOOL:'+id);
 const result=await client.callTool({name:route.tool,...(input===null?{}:{arguments:input})},undefined,{timeout:120000});
 const value=result.structuredContent;events.push({sequence:++sequence,channel:'real_stdio_mcp',operation:id,isError:result.isError??false,result:value});await save();if(result.isError)throw Error('MCP_'+id+':'+(value as any)?.code);return validateAgentRouteOutput(id,value) as any;}
async function terminal(project:string,job:any){const deadline=Date.now()+1200000;while(Date.now()<deadline){const value=await call('job.read',{project_id:project,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(value.state)){if(value.state!=='succeeded')throw Error('JOB_'+value.state+':'+job.job_id);return value;}await new Promise(r=>setTimeout(r,2000));}throw Error('JOB_TIMEOUT');}
try{
 await client.connect(transport);
 const entry=await requestWorkbenchEntry(runtime),ticket=new URL(entry.url).hash.slice('#workbench_ticket='.length);
 const exchange=await fetch(connection.origin+'/api/workbench/session/exchange',{method:'POST',redirect:'error',headers:{Origin:connection.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})});
 if(!exchange.ok)throw Error('UI_EXCHANGE_FAILED');cookie=exchange.headers.get('set-cookie')!.split(';')[0]!;csrf=(await exchange.json()).csrf;
 const outline=JSON.parse(await readFile(B+'/acceptance-outline-001.json','utf8'));
 const narration=JSON.parse(await readFile(W+'/var/v1-personal/narration-001/receipt.json','utf8'));
 const style={style_id:'personal-rough-cut',version:1,visual_direction:'真实素材为示例，AI概念素材明确标注；保留可编辑文字',voice_direction:'中文旁白主导，按实际音频长度剪辑',subtitle_direction:'段落级中文字幕，不声称逐字对齐',style_digest:''};style.style_digest=styleDigest(style);
 let brief={topic: '开发验收样片：'+outline.topic,audience:'个人视频创作者',duration_seconds:Math.ceil(narration.frame_count/30),tone:'explanatory',local_asset_ids:[],narration_asset_id:null,concept_summary:'隔离自动化开发演练，不是用户内容批准。实拍镜头仅作示例，不作为观点事实证据。',content_brief:{script_ref:null,material_strategy:{mode:'authorized_local_only',asset_ids:[],rights_refs:[],narration_asset_id:null,selection_notes:'本轮已下载NASA Johnson公开实拍+本地Comfy概念图/视频+本地SAPI旁白，不读取J盘、不新增外呼。'},style}};
 let intake=await call('intake.put',{meta:meta('intake'),intake_id:null,base_version:0,brief});
 const decision=await ui('/api/agent/v1/intakes/'+intake.intake_id+'/decision',{meta:meta('intake-confirm'),intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'});
 const bootstrap=await call('project.create',{meta:meta('create'),intake_id:intake.intake_id,intake_version:intake.version,decision_id:decision.decision_id});const project=bootstrap.project_id;await terminal(project,bootstrap);
 let context=await call('context.read',{project_id:project});const styleRef=context.artifacts.find((r:any)=>r.id.startsWith('brief_'));if(!styleRef)throw Error('MISSING_PUBLIC_BRIEF_REF');
 const candidates=await ui(`/api/ui/v1/projects/${project}/local-source-files?limit=64`),inventory=await ui(`/api/ui/v1/projects/${project}/local-assets?limit=64`),assets:any[]=[];
 const declarations=[{file:'camera-nasa-001.mp4',source:{kind:'licensed',label:'NASA Johnson, ISS Crew Earth Observations; illustrative footage only',uri:'https://svs.gsfc.nasa.gov/30771/'},license:{status:'cleared',label:'NASA media usage guidelines; credit NASA Johnson; no endorsement',commercial_use:true},recording_origin:null},
 {file:'concept-image-001.mp4',source:{kind:'generated',label:'Local Comfy generated concept image conformed to video',uri:null},license:{status:'cleared',label:'Locally generated development concept; not verified for third-party publication',commercial_use:false},recording_origin:null},
 {file:'concept-video-001.mp4',source:{kind:'generated',label:'Local Comfy H3 generated conceptual video',uri:null},license:{status:'cleared',label:'Locally generated development concept; not verified for third-party publication',commercial_use:false},recording_origin:null},
 {file:'narration-001.wav',source:{kind:'generated',label:'Local Windows SAPI Microsoft Huihui; own development script',uri:null},license:{status:'cleared',label:'Local development narration; not a voice-license certification',commercial_use:false},recording_origin:'synthetic'}];
 for(const d of declarations){const prior=inventory.items.find((a:any)=>a.source_label===d.source.label);if(prior){assets.push(prior);continue;}const candidate=candidates.items.find((c:any)=>c.display_name===d.file);if(!candidate)throw Error('CANDIDATE_MISSING:'+d.file);const {file,...declaration}=d;assets.push(await ui(`/api/ui/v1/projects/${project}/local-assets`,{meta:meta('import-'+file),project_id:project,candidate_id:candidate.candidate_id,...declaration}));}
 brief=structuredClone(brief);Object.assign(brief,{local_asset_ids:assets.map(a=>a.asset_id),narration_asset_id:assets[3].asset_id});Object.assign(brief.content_brief.material_strategy,{asset_ids:assets.map(a=>a.asset_id),rights_refs:assets.map(a=>a.rights_ref),narration_asset_id:assets[3].asset_id});
 intake=await call('intake.put',{meta:meta('update'),intake_id:intake.intake_id,base_version:intake.version,brief});
 const input=canonicalDigest({intake_id:intake.intake_id,intake_version:intake.version,brief_sha256:intake.brief_sha256,questions:[]});
 const script={kind:'script',paragraphs:outline.sections.map((s:any)=>({paragraph_id:s.section_id,text:s.narration}))};const board={kind:'storyboard',fps:30,shots:[] as any[]};
 for(const [i,section]of outline.sections.entries()){const segment=narration.segments.find((n:any)=>n.section_id===section.section_id);if(!segment||segment.text_sha256!==createHash('sha256').update(section.narration).digest('hex'))throw Error('NARRATION_BINDING');
  const visuals=i===0?[{asset_id:assets[2].asset_id,concept_text:''},{asset_id:assets[0].asset_id,concept_text:''}]:i===4?[{asset_id:null,concept_text:section.heading+'：每段只承担一个任务'},{asset_id:assets[0].asset_id,concept_text:''}]:[{asset_id:assets[i===3?1:0].asset_id,concept_text:''}];
  visuals.forEach((v,j)=>board.shots.push({shot_id:'shot_'+section.section_id+'_'+j,paragraph_id:section.section_id,...v,duration_frames:Math.floor(segment.duration_frames/visuals.length)+(j<segment.duration_frames%visuals.length?1:0),caption:section.narration+(v.asset_id===assets[2].asset_id||v.asset_id===assets[1].asset_id?'\nAI 概念示意':'')}));}
 const sr=await call('artifact.put',{meta:meta('script'),project_id:project,artifact_id:null,base_version:0,input_digest:input,content:script,input_refs:[]});const sb=await call('artifact.put',{meta:meta('board'),project_id:project,artifact_id:null,base_version:0,input_digest:input,content:board,input_refs:[sr.ref]});
 const content=await call('content.relay',{meta:meta('content'),project_id:project,intake_id:intake.intake_id,intake_version:intake.version,input_digest:input,request_id:'real-media-development',choice:'accept_content',source:'driver_relay',source_message_ref:'automated_development_not_human_approval'});
 const run=await call('workflow.run.prepare',{meta:meta('run'),project_id:project,intake_decision_id:content.decision_id,template_id:'personal-short-film',template_version:1,input_refs:[sr.ref,sb.ref],input_digest:input,style_ref:styleRef,content_type:'short_film'});
 const auth=await ui(`/api/agent/v1/projects/${project}/runs/${run.run_id}/authorization`,{meta:meta('authorize'),project_id:project,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'});
 const command={project_id:project,run_id:run.run_id,expected_plan_version:1,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};await call('workflow.run.start',{...command,meta:meta('start')});
 const execution={run_id:run.run_id,plan_version:1,step_id:'sample',attempt:1,input_digest:input,run_scope_digest:run.scope_digest,authorization_id:auth.authorization_id};
 const prep=await call('task.prepare',{meta:meta('assemble'),project_id:project,kind:'assemble_draft',input_refs:[sr.ref,sb.ref],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution,render_spec:null});await terminal(project,prep);
 let pkg:any;const end=Date.now()+1200000;while(Date.now()<end){const current=await call('workflow.run.read',{project_id:project,run_id:run.run_id});const id=current.gates.find((g:any)=>g.kind==='sample')?.review_package_id;if(id){pkg=await call('review.read',{project_id:project,run_id:run.run_id,package_id:id});break;}await new Promise(r=>setTimeout(r,2000));}if(!pkg?.impact)throw Error('PREVIEW_TIMEOUT');
 // Automated development exercise only. A real creator makes this decision in the workbench.
 const adopted=await ui(`/api/agent/v1/projects/${project}/runs/${run.run_id}/reviews/${pkg.package_id}/decision`,{meta:meta('review'),project_id:project,run_id:run.run_id,package_id:pkg.package_id,package_version:pkg.version,plan_version:1,input_digest:pkg.input_digest,output_digest:pkg.output_digest,quality_digest:pkg.quality_digest,choice:'accept_and_adopt',impact_id:pkg.impact.impact_id,plan_sha256:pkg.impact.plan_sha256});
 const applied=await call('change.apply',{meta:meta('adopt'),project_id:project,base_revision:context.project_revision,source_digest:context.source_digest,impact_id:pkg.impact.impact_id,approval_id:adopted.approval.approval_id,execution});
 await call('workflow.run.resume',{...command,meta:meta('resume')});context=await call('context.read',{project_id:project});
 const rendered=await call('task.prepare',{meta:meta('render'),project_id:project,kind:'render_snapshot',input_refs:[],snapshot_id:context.snapshot_id,base_revision:context.project_revision,source_digest:context.source_digest,execution:{...execution,step_id:'delivery'},render_spec:null,use_host_render_defaults:true});await terminal(project,rendered);
 const delivery=await call('delivery.read',{project_id:project,job_id:rendered.job_id});if(delivery.state!=='ready')throw Error('NO_DELIVERY');
 events.push({result:{project_id:project,run_id:run.run_id,job_id:rendered.job_id,snapshot_id:applied.snapshot_id,frame_count:narration.frame_count,shots:board.shots.length,delivery},scope:'real_media_development_only; browser/change/reopen/second_topic pending'});await save();console.log(JSON.stringify({project_id:project,job_id:rendered.job_id,state:delivery.state,scope:'NOT_V1_ACCEPTANCE'}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
