/** Automated, isolated development exercise. Not human content approval or V1 PASS. */
import { readFile, writeFile } from 'node:fs/promises';
import { styleDigest } from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/host/creative/digest.ts';
import { requestWorkbenchEntry } from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/launcher/workbench-entry.ts';
const runtime='/home/administrator/.local/state/narralens-v1-personal-001';
const evidence='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const connection=JSON.parse(await readFile(runtime+'/connection.json','utf8'));
const origin=connection.origin;
const events:unknown[]=[];
let cookie='',csrf='';
async function call(path:string,body?:unknown,ui=false){
 const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(30000),
 headers:{Origin:origin,...(ui?{Cookie:cookie,'X-Narralens-CSRF':csrf}:{Authorization:'Bearer '+connection.token}),...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const value=await response.json();
 events.push({path,status:response.status,response:value,actor:ui?'automated_ui_exercise_not_human':'driver'});
 if(!response.ok)throw new Error('HTTP_'+response.status+'_'+path);
 return value;
}
const meta=(id:string)=>({idempotency_key:'personal-dev-001-'+id,correlation_id:'personal-dev-001-'+id});
try{
 const outline=JSON.parse(await readFile(evidence+'/acceptance-outline-001.json','utf8'));
 const narration=JSON.parse(await readFile('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/var/v1-personal/narration-001/receipt.json','utf8'));
 const style={style_id:'personal-rough-cut',version:1,visual_direction:'真实素材与可编辑概念卡；AI示意图明确标注',voice_direction:'中文旁白主导，按实际配音长度剪辑',subtitle_direction:'清晰中文字幕；不声称逐字对齐',style_digest:''};
 style.style_digest=styleDigest(style);
 const intake=await call('/api/agent/v1/intakes',{meta:meta('intake'),intake_id:null,base_version:0,brief:{
 topic:'开发验收样片：'+outline.topic,audience:'个人视频创作者',duration_seconds:Math.ceil(narration.frame_count/30),tone:'explanatory',
 local_asset_ids:[],narration_asset_id:null,concept_summary:'自动化开发测试素材，非用户选题批准；用于验证大纲、旁白、混合素材、可编辑工程闭环。',
 content_brief:{script_ref:null,material_strategy:{mode:'authorized_local_only',asset_ids:[],rights_refs:[],narration_asset_id:null,selection_notes:'只使用已有来源和许可记录的本轮候选；本次不读J盘'},style}}});
 const entry=await requestWorkbenchEntry(runtime);
 const ticket=new URL(entry.url).hash.slice('#workbench_ticket='.length);
 const exchange=await fetch(origin+'/api/workbench/session/exchange',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
 headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})});
 if(!exchange.ok)throw Error('WORKBENCH_EXCHANGE_FAILED');
 cookie=exchange.headers.get('set-cookie')!.split(';')[0]!;
 const session=await exchange.json();csrf=session.csrf; // never persist transport secrets
 const decision=await call('/api/agent/v1/intakes/'+intake.intake_id+'/decision',
 {meta:meta('confirm-dev-intake'),intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'},true);
 let job=await call('/api/agent/v1/projects',{meta:meta('project'),intake_id:intake.intake_id,intake_version:intake.version,decision_id:decision.decision_id});
 const end=Date.now()+60000;
 while(['queued','running'].includes(job.state)&&Date.now()<end){await new Promise(r=>setTimeout(r,200));job=await call('/api/agent/v1/projects/'+job.project_id+'/jobs/'+job.job_id);}
 if(job.state!=='succeeded')throw new Error('BOOTSTRAP_NOT_SUCCEEDED');
 await writeFile(evidence+'/first-project-001.json',JSON.stringify({format:'narralens.personal-development-e2e@1',scope:'automated isolated development bootstrap; NOT human approval, NOT full-film adoption',
 runtime,origin,intake_id:intake.intake_id,project_id:job.project_id,bootstrap:job.bootstrap,job,events,headed:'NOT_RUN',human:'NOT_RUN'},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({project_id:job.project_id,state:job.state,snapshot_id:job.snapshot_id,human:'NOT_RUN',scope:'bootstrap_only'}));
}catch(error){
 await writeFile(evidence+'/first-project-failure-001.json',JSON.stringify({error:String(error),events,human:'NOT_RUN'},null,2)+'\n',{flag:'wx'});
 throw error;
}

