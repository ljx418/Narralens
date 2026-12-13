/** NL-002 content preparation. No project commit, approval, media execution or new command ledger. */
import Ajv2020 from 'ajv/dist/2020.js';
import schema from '../../../contracts/conversation-video-brief.schema.json' with {type:'json'};
import {mkdir,open,link,unlink,readFile,lstat,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {ApplicationPorts,Brief,ShortFilmBrief,IntakePut} from '../../contracts/agent-driven-types.js';
import {validateAgentRouteInput} from '../../contracts/agent-driven-validator.js';
import {canonicalDigest,canonicalJson,styleDigest} from './digest.js';

const validate = new Ajv2020({strict:true,strictTypes:false,allErrors:true}).compile<ConversationVideoBrief>(schema);
export const MAX_CONVERSATION_BYTES=1024*1024;
export type ConversationMode='undecided'|'short_film'|'chaptered_research';
import type {ConversationVideoBrief} from '../../contracts/conversation-video-brief-types.js';
export type {ConversationVideoBrief} from '../../contracts/conversation-video-brief-types.js';

export class ConversationImportError extends Error {
 constructor(readonly code:string,readonly paths:readonly string[]=[]){super(code);this.name='ConversationImportError';}
}
export interface PreparationIssue {code:string;message:string;blocks_intake:boolean}
export interface PreparedConversation {
 format:'narralens.conversation-preparation@1';content_digest:string;preparation_digest:string;
 mode:ConversationMode;content:ConversationVideoBrief;issues:PreparationIssue[];
 content_approval:'NOT_GRANTED';production_approval:'NOT_GRANTED';intake_request:IntakePut|null;
}
/** Parse only data; never evaluate strings, fetch URLs, infer approval or invent missing facts. */
export function parseConversationBrief(raw:Uint8Array):ConversationVideoBrief {
 if(raw.byteLength>MAX_CONVERSATION_BYTES)throw new ConversationImportError('INPUT_TOO_LARGE');
 let data:unknown;
 try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw).replace(/^\uFEFF/,''));}
 catch{throw new ConversationImportError('INVALID_JSON_OR_UTF8');}
 return validateConversationBrief(data);
}
export function validateConversationBrief(data:unknown):ConversationVideoBrief {
 if(!validate(data))throw new ConversationImportError('INVALID_CONVERSATION_BRIEF',(validate.errors??[]).map(e=>e.instancePath));
 const content=structuredClone(data);
 const ids=content.materials.map(m=>m.id);
 if(new Set(ids).size!==ids.length)throw new ConversationImportError('DUPLICATE_MATERIAL_ID');
 if(content.draft.outline.some(p=>p.material_ids.some(id=>!ids.includes(id))))throw new ConversationImportError('UNKNOWN_MATERIAL_REFERENCE');
 return content;
}
export function prepareConversationBrief(data:unknown,mode:ConversationMode='undecided'):PreparedConversation {
 if(!['undecided','short_film','chaptered_research'].includes(mode))throw new ConversationImportError('INVALID_PRODUCTION_MODE');
 const content=validateConversationBrief(data),content_digest=canonicalDigest(content);
 const preparation_digest=canonicalDigest({adapter:mode==='chaptered_research'?'conversation-research-intake@1':'conversation-import@1',content_digest,mode});
 const issues:PreparationIssue[]=[];
 const issue=(code:string,message:string,blocks_intake:boolean)=>issues.push({code,message,blocks_intake});
 if(!content.title&&!content.intent.central_question)issue('TOPIC_REQUIRED','请补充想讨论的主题或核心问题。',true);
 if(content.intent.target_duration_seconds===null)issue('DURATION_UNDECIDED','尚未确认时长；保留未知值，不代填120秒。',mode!=='chaptered_research');
 if(mode==='chaptered_research')issue('RESEARCH_EXECUTION_UNAVAILABLE','研究内容可以保存和核对；执行模板尚未接线，当前不创建工程或派发制作任务。',false);
 const duration=content.intent.target_duration_seconds;
 if(mode!=='chaptered_research'&&duration!==null&&(duration<60||duration>180))issue('DURATION_OUTSIDE_CURRENT_HOST','保留原时长；不压缩或绕过现有60–180秒合同。',true);
 if(content.materials.some(m=>m.verification==='unverified'||m.verification==='source_provided'))issue('SOURCES_NOT_VERIFIED','导入不等于事实核查；全部材料保留原验证状态。',false);
 if(content.decisions.some(d=>d.status==='unresolved')||content.open_questions.length)issue('CREATIVE_QUESTIONS_OPEN','保留未决事项；后续按内容影响聚合确认。',false);
 let intake_request:IntakePut|null=null;
 if(!issues.some(i=>i.blocks_intake)){
  const style={style_id:'conversation-import',version:1,
   visual_direction:content.constraints.visual_preferences.join('\n')||'画面方向未指定，待内容方案确认。',
   voice_direction:content.constraints.voice_intent||'仅准备声音文本意图；未绑定声音服务。',
   subtitle_direction:'字幕以真实音频测时后对齐；当前未生成字幕。'};
  const shared:Omit<ShortFilmBrief,'duration_seconds'>={topic:content.title??content.intent.central_question!,audience:content.intent.audience??'受众尚未指定',
   tone:'documentary',local_asset_ids:[],narration_asset_id:null,
   concept_summary:content.intent.takeaway??content.intent.central_question??content.title!,
   content_brief:{script_ref:null,material_strategy:{mode:'authorized_local_only',asset_ids:[],rights_refs:[],narration_asset_id:null,
    selection_notes:`完整创作材料保存在内容准备包 ${preparation_digest}；引用链接不是已授权画面；未登记任何资产。`},
    style:{...style,style_digest:styleDigest(style)}}};
  const brief:Brief=mode==='chaptered_research'
   ? {...shared,intake_profile:'chaptered_research',duration_seconds:duration,conversation_content:content,conversation_digest:content_digest}
   : {...shared,duration_seconds:duration!};
  const request:IntakePut={meta:{idempotency_key:preparation_digest,correlation_id:preparation_digest},intake_id:null,base_version:0,brief};
  try{
   const checked=validateAgentRouteInput('intake.put',request);
   if(Buffer.byteLength(JSON.stringify(checked),'utf8')>MAX_CONVERSATION_BYTES)
    issue('HOST_REQUEST_TOO_LARGE','包装后的请求超过Host容量；保留完整原文，不截断或自动发送。',true);
   else intake_request=checked;
  }
  catch{issue('EXISTING_BRIEF_LIMIT','内容字段超出现有简报容量；原文已保留，需章节规划，不静默截断。',true);}
 }
 return {format:'narralens.conversation-preparation@1',content_digest,preparation_digest,mode,content,issues,
  content_approval:'NOT_GRANTED',production_approval:'NOT_GRANTED',intake_request};
}
async function writeImmutable(root:string,name:string,bytes:Uint8Array):Promise<void>{
 const target=join(root,name),temp=join(root,`.${randomUUID()}.tmp`);
 try{
  const f=await open(temp,'wx',0o600);
  try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
  try{await link(temp,target);}
  catch(e){
   if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
   if(!(await lstat(target)).isFile()||!Buffer.from(await readFile(target)).equals(Buffer.from(bytes)))throw new ConversationImportError('PREPARATION_STORAGE_CONFLICT');
  }
 }finally{await unlink(temp).catch(e=>{if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;});}
}
/** Flat owned preparation directory. Raw bytes and all content survive replays/restarts.
 * This is not a second timeline or an authority over production idempotency. */
export async function saveConversationPreparation(raw:Uint8Array,storeRoot:string,mode:ConversationMode='undecided'){
 const prepared=prepareConversationBrief(parseConversationBrief(raw),mode);
 await mkdir(storeRoot,{recursive:true,mode:0o700});const root=await realpath(storeRoot);
 const {createHash}=await import('node:crypto');const raw_sha256=createHash('sha256').update(raw).digest('hex');
 await writeImmutable(root,`raw-${raw_sha256}.json`,raw);
 await writeImmutable(root,`prepared-${prepared.preparation_digest}.json`,Buffer.from(canonicalJson(prepared)+'\n'));
 return {prepared,raw_sha256,raw_file:`raw-${raw_sha256}.json`,prepared_file:`prepared-${prepared.preparation_digest}.json`};
}
/** Uses existing authenticated Agent ports only. No confirm/create/run/apply calls. */
export async function importPreparedConversation(prepared:PreparedConversation,ports:Pick<ApplicationPorts,'intake.put'|'intake.read'>&Partial<Pick<ApplicationPorts,'instance'>>){
 const current=prepareConversationBrief(prepared.content,prepared.mode);
 if(canonicalJson(current)!==canonicalJson(prepared))throw new ConversationImportError('PREPARATION_CHANGED');
 if(!current.intake_request)return {state:'WAITING_INPUT' as const,intake:null,issues:current.issues};
 if(current.mode==='chaptered_research'){
  const instance=ports.instance?await ports.instance(undefined):null;
  if(!instance||!['cp-a0-r4+research-intake-v1','cp-a0-r4+research-v1'].includes(instance.contract_version)||!instance.capabilities.some(c=>c.id==='research_intake'&&c.version===1&&c.state==='available'))
   return {state:'WAITING_HOST' as const,intake:null,issues:[...current.issues,{code:'RESEARCH_INTAKE_UNAVAILABLE',message:'当前Host未报告研究内容保存能力；原包保留，不降级为短片。',blocks_intake:true}]};
 }

 const intake=await ports['intake.put'](current.intake_request);
 const readback=await ports['intake.read']({intake_id:intake.intake_id});
 if(readback.brief_sha256!==intake.brief_sha256||readback.version!==intake.version)throw new ConversationImportError('INTAKE_READBACK_CHANGED');
 return {state:'INTAKE_IMPORTED' as const,intake:readback,issues:current.issues};
}
