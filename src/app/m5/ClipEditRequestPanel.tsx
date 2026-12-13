import {useEffect,useRef,useState} from 'react';
import type {NativeWorkbenchProjection} from '../../contracts/created-workbench.js';
import type {SelectionContext} from './stores.js';

type Clip=NativeWorkbenchProjection['clips'][number];
export function clipLabel(projection:NativeWorkbenchProjection,clip:Clip):string {
 const name=({page:'图解',video:'实景',sound:'声音',image:'图片'} as Record<string,string>)[clip.kind]??'镜头';
 const number=projection.clips.filter(c=>c.kind===clip.kind).findIndex(c=>c.clip_id===clip.clip_id)+1;
 return clip.source_label||`${name} ${number}`;
}
/** A plain-language handoff to the driving Agent, never an execution/approval DTO. */
export function clipEditPrompt(projection:NativeWorkbenchProjection,selection:SelectionContext|null,intent:string,keep:string):string|null {
 const clip=projection.clips.find(c=>c.clip_id===selection?.clip_id);
 if(!selection||!clip||!intent.trim()||selection.project_id!==projection.project_id||selection.snapshot_id!==projection.active_snapshot_id
  ||selection.range.start_frame<clip.start_frame||selection.range.end_frame_exclusive>clip.end_frame_exclusive||selection.range.end_frame_exclusive<=selection.range.start_frame)return null;
 const seconds=(frame:number)=>(frame*projection.fps.den/projection.fps.num).toFixed(2);
 return `请局部修改当前工程的${clipLabel(projection,clip)}（${seconds(selection.range.start_frame)}–${seconds(selection.range.end_frame_exclusive)}秒）。\n修改要求：${intent.trim()}\n保持不变：${keep.trim()||'未提及内容及其他镜头保持不变。'}\n\n自动附带的定位依据（无需用户填写）：\nproject_id: ${projection.project_id}\nbase_revision: ${projection.revision}\nsnapshot_id: ${projection.active_snapshot_id}\nsource_digest: ${projection.source_digest}\nclip_id: ${clip.clip_id}\nframe_range: [${selection.range.start_frame}, ${selection.range.end_frame_exclusive})\n\n请先读取当前工程与原生选区核对上述依据；若已变化，重新确认范围。沿用现有候选→影响核对→工作台确认→Coordinator采用→重开→导出流程。此文本只是修改要求，不是执行授权或采用批准。`;
}
interface Draft {intent:string;keep:string;snapshot:string}
export function ClipEditRequestPanel({projection,selection,nativeConfirmed,nativeProblem}:{projection:NativeWorkbenchProjection;selection:SelectionContext|null;nativeConfirmed:boolean;nativeProblem?:string}){
 const clip=projection.clips.find(c=>c.clip_id===selection?.clip_id);const key=clip?`narralens.m5.clip-draft:${projection.project_id}:${clip.clip_id}`:'';
 const [draft,setDraft]=useState<Draft>({intent:'',keep:'',snapshot:''}),[message,setMessage]=useState(''),[fallback,setFallback]=useState<string|null>(null),[storageWarning,setStorageWarning]=useState('');const identity=useRef('');const [loadedKey,setLoadedKey]=useState('');
 useEffect(()=>{setMessage('');setFallback(null);setStorageWarning('');let next:Draft={intent:'',keep:'',snapshot:projection.active_snapshot_id};
  try{const saved=JSON.parse((key?localStorage.getItem(key):null)||'null') as Partial<Draft>|null;if(saved&&typeof saved.intent==='string'&&typeof saved.keep==='string'&&typeof saved.snapshot==='string')next=saved as Draft;}catch{/* A corrupt/blocked browser cache is not a project error. */}
  setDraft(next);setLoadedKey(key);
 },[key]);
 const change=(field:'intent'|'keep',value:string)=>{const next={...(loadedKey===key?draft:{intent:'',keep:'',snapshot:projection.active_snapshot_id}),[field]:value,snapshot:projection.active_snapshot_id};setDraft(next);setMessage('');setFallback(null);try{localStorage.setItem(key,JSON.stringify(next));setStorageWarning('');}catch{setStorageWarning('浏览器未允许保存本地草稿；当前输入仍保留在此页。');}};
 const prompt=loadedKey===key?clipEditPrompt(projection,selection,draft.intent,draft.keep):null;
 const handoffIdentity=JSON.stringify([prompt,nativeConfirmed]);identity.current=handoffIdentity;
 useEffect(()=>{setMessage('');setFallback(null);},[handoffIdentity]);
 const copy=async()=>{if(!prompt||!nativeConfirmed)return;const own=identity.current;try{if(!navigator.clipboard?.writeText)throw Error('CLIPBOARD_UNAVAILABLE');await navigator.clipboard.writeText(prompt);if(identity.current===own)setMessage('已复制。粘贴给当前驱动 Agent；这里只交接要求，不执行生成或自动采用。');}catch{if(identity.current===own){setFallback(prompt);setMessage('剪贴板不可用，请从下面手动复制；要求尚未发送。');}}};
 return <section className="m5-section m5-clip-edit" aria-label="修改选中镜头" data-nl-clip-edit={nativeConfirmed?'confirmed':'awaiting_native'}>
  <h3>修改选中镜头</h3>
  {!clip?<p>先在镜头列表或原生时间轴选择一镜，再写修改要求。</p>:<>
   <p>{clipLabel(projection,clip)} · {(clip.start_frame*projection.fps.den/projection.fps.num).toFixed(2)}–{(clip.end_frame_exclusive*projection.fps.den/projection.fps.num).toFixed(2)} 秒</p>
   {!nativeConfirmed?<p role="status">{nativeProblem??'正在等待原生版本与选区确认；未确认时不能交接猜测的范围。可重选，或在原生时间轴选择镜头；长时间未确认请从入口重开。'}</p>:null}
   {draft.snapshot&&draft.snapshot!==projection.active_snapshot_id?<p role="note">保留了旧版本草稿，请核对当前镜头；复制时会附带当前版本，Agent仍须重新核对。</p>:null}
   <label>一句修改要求<textarea aria-label="一句修改要求" value={loadedKey===key?draft.intent:''} onChange={e=>change('intent',e.target.value)} placeholder="例如：这一镜只突出关键关系，减少同时出现的元素。" /></label>
   <label>保持不变（可选）<textarea aria-label="保持不变" value={loadedKey===key?draft.keep:''} onChange={e=>change('keep',e.target.value)} placeholder="例如：旁白、字幕和其他镜头保持不变。" /></label>
   <button type="button" disabled={!nativeConfirmed||!prompt} onClick={()=>void copy()}>核对并复制修改要求</button>
   <p className="nl-muted">粘贴到正在驱动本项目的 Agent 对话。草稿按镜头保存在当前工作台入口；刷新本页可保留，重启工作台或更换浏览器前请先复制。版本和定位信息自动附带；候选仍回工作台确认。</p>
   {storageWarning?<p role="status">{storageWarning}</p>:null}
   {message?<p role="status">{message}</p>:null}
   {fallback?<label>可手动复制的修改要求<textarea aria-label="可手动复制的修改要求" readOnly value={fallback} onFocus={e=>e.currentTarget.select()} /></label>:null}
  </>}
 </section>;
}
