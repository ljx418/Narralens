import {useEffect,useState,useRef} from 'react';
import type {Delivery} from '../../contracts/agent-driven-types.js';
import {attachmentTooLargeText} from '../../contracts/delivery-attachment-limit.js';
import type {AgentWorkbenchClient} from '../agent-workbench-client.js';
import {GatewayApiError,MAX_INLINE_REVIEW_BYTES,sha256Hex,type GatewayApiClient} from '../m5/GatewayApiClient.js';
/** Read the actual final Job. Loading or opening media never approves a project. */
export function DeliveryCard({client,api,jobId}:{client:AgentWorkbenchClient;api:GatewayApiClient;jobId:string}){
 const [delivery,setDelivery]=useState<Delivery|null>(null),[error,setError]=useState(''),[url,setUrl]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const [noteBusy,setNoteBusy]=useState(false),[noteError,setNoteError]=useState('');
 const [attachmentBusy,setAttachmentBusy]=useState<string|null>(null),[attachmentError,setAttachmentError]=useState('');
 const [described,setDescribed]=useState<Record<string,{name:string;role:string|null}>>({});
 const generation=useRef(0),noteController=useRef<AbortController|null>(null);
 /** The delivery as it is observed now. A download is checked against this one and
  * not against the value that was on screen when the click was made. */
 const observed=useRef<Delivery|null>(null);
 useEffect(()=>{const controller=new AbortController();const own=++generation.current;let timer:ReturnType<typeof setTimeout>;
  setDelivery(null);observed.current=null;setUrl(null);setBusy(false);setError('');setNoteBusy(false);setNoteError('');
  setAttachmentBusy(null);setAttachmentError('');setDescribed({});
  const read=async()=>{try{const value=await client.readDelivery(jobId,controller.signal);if(controller.signal.aborted)return;setDelivery(value);observed.current=value;setError('');if(value.state==='preparing')timer=setTimeout(()=>void read(),2000);}
   catch(e){if(!controller.signal.aborted){setError(e instanceof Error?e.message:'成片状态读取失败');timer=setTimeout(()=>void read(),5000);}}};void read();
  return()=>{controller.abort();clearTimeout(timer);noteController.current?.abort();noteController.current=null;if(generation.current===own)generation.current++;};
 },[client,jobId]);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 /** The public delivery note. Only the Job id leaves the browser; the Host reads the
  * delivery itself, and a note that arrives after the Job changed is dropped. */
 async function downloadNote(){if(!delivery||delivery.state!=='ready'||noteBusy)return;const own=generation.current;
  noteController.current?.abort();const controller=new AbortController();noteController.current=controller;
  setNoteBusy(true);setNoteError('');
  try{const note=await client.readDeliveryHandoff(jobId,controller.signal);
   if(own!==generation.current||controller.signal.aborted)return;
   const href=URL.createObjectURL(new Blob([note.markdown],{type:'text/markdown;charset=utf-8'}));
   const anchor=document.createElement('a');anchor.href=href;anchor.download=note.filename;document.body.appendChild(anchor);anchor.click();anchor.remove();
   setTimeout(()=>URL.revokeObjectURL(href),0);
  }catch(e){if(own===generation.current&&!controller.signal.aborted)setNoteError(e instanceof Error?e.message:'交付说明读取失败');}
  finally{if(own===generation.current)setNoteBusy(false);}
 }
 /** What a failure of an attachment is said to be.
  *
  * A file beyond the inline bound is not a long film: the wording is the one the
  * delivery note gives for the same reason, so the note and the button say the same
  * thing about the same file. */
 function attachmentErrorText(reason:unknown):string{
  if(reason instanceof GatewayApiError&&reason.code==='INLINE_MEDIA_LIMIT')return attachmentTooLargeText();
  return reason instanceof Error?reason.message:'附件读取失败';
 }
 /** One attachment of this delivery.
  *
  * The browser asks the Host what the attachment is, then fetches the bytes under the
  * reference the Host gave, and checks the length and the digest against the record
  * before it saves anything. A mismatch saves nothing: the file on disk is not what
  * the delivery says it is.
  *
  * The digest takes time, and the delivery may move on while it runs. So the record
  * is checked again before anything is written to disk — against the generation that
  * is current, and against the manifest that is observed now. A file that belongs to a
  * delivery that is no longer the one on screen is not saved. */
 async function downloadAttachment(attachmentId:string){
  if(!delivery||delivery.state!=='ready'||attachmentBusy)return;const own=generation.current;
  setAttachmentBusy(attachmentId);setAttachmentError('');
  try{
   const descriptor=await client.readDeliveryAttachment(jobId,attachmentId);
   if(own!==generation.current)return;
   // The bound is the one the delivery note is written against: a file beyond it is
   // not fetched at all, and it is not called a long film either.
   if(descriptor.bytes>MAX_INLINE_REVIEW_BYTES)throw Error(attachmentTooLargeText());
   const media=await api.reviewMedia(descriptor.ref,undefined,MAX_INLINE_REVIEW_BYTES);
   if(own!==generation.current)return;
   if(media.bytes.length!==descriptor.bytes)throw Error('附件长度与交付记录不一致');
   const hash=await sha256Hex(media.bytes);
   if(own!==generation.current)return;
   if(hash!==descriptor.sha256||media.etag!==`"${descriptor.sha256}"`||media.contentType.split(';')[0]!==descriptor.content_type.split(';')[0])throw Error('附件字节与交付记录不一致');
   // The digest is done and the delivery may have moved on while it ran. The
   // descriptor is checked against what is observed now and against the slot of the
   // manifest the click was made in: the same file, under the same manifest.
   const current=observed.current;
   if(current===null||current.state!=='ready'||current.manifest===null)return;
   if(current.project_id!==descriptor.project_id||current.job_id!==descriptor.job_id||current.job_id!==jobId)return;
   if(current.manifest.delivery_id!==descriptor.delivery_id||current.manifest.snapshot_id!==descriptor.snapshot_id)return;
   const slot=current.manifest.supplement_refs.find(row=>row.id===attachmentId);
   if(slot===undefined||slot.sha256!==descriptor.sha256)return;
   setDescribed(known=>({...known,[attachmentId]:{name:descriptor.name,role:descriptor.role}}));
   const href=URL.createObjectURL(new Blob([new Uint8Array(media.bytes)],{type:descriptor.content_type}));
   const anchor=document.createElement('a');anchor.href=href;anchor.download=descriptor.name;document.body.appendChild(anchor);anchor.click();anchor.remove();
   setTimeout(()=>URL.revokeObjectURL(href),0);
  }catch(e){if(own===generation.current)setAttachmentError(attachmentErrorText(e));}
  finally{if(own===generation.current)setAttachmentBusy(null);}
 }
 async function load(){if(!delivery?.download_ref||!delivery.manifest||busy)return;const own=generation.current;setBusy(true);setError('');
  try{const media=await api.reviewMedia(delivery.download_ref,undefined,MAX_INLINE_REVIEW_BYTES);if(own!==generation.current)return;
   const hash=await sha256Hex(media.bytes);
   if(hash!==delivery.manifest.media_ref.sha256||media.etag!==`"${hash}"`||media.contentType.split(';')[0]!=='video/mp4')throw Error('成片字节与交付记录不一致');
   if(own===generation.current)setUrl(URL.createObjectURL(new Blob([new Uint8Array(media.bytes)],{type:'video/mp4'})));
  }catch(e){if(own===generation.current)setError(e instanceof Error?e.message:'成片读取失败');}finally{if(own===generation.current)setBusy(false);}
 }
 return <section className="m5-section" aria-label="成片与导出" data-nl-delivery-state={delivery?.state??'loading'}>
  <h3>成片与导出</h3><p role="status">{error||(!delivery?'正在读取真实导出任务…':delivery.state==='ready'?'成片已生成，自动格式与解码检查通过，请审片。':delivery.state==='preparing'?'正在导出与质检，可继续查看工程。':delivery.state==='blocked'?'导出需要处理阻塞，请查看任务详情。':'导出失败，请查看任务详情。')}</p>
  {delivery?.state==='ready'?<><p className="nl-muted">快照 {delivery.snapshot_id} · {delivery.manifest?.render_spec.width}×{delivery.manifest?.render_spec.height} · 个人模板仅用于本地非商用审片；不代表素材已获商用许可。自动检查不代替人工审片。</p>
   {url?<><a href={url} download={`Narralens-${jobId}.mp4`}>保存 MP4</a><details><summary>展开成片预览</summary><video controls muted preload="metadata" src={url} style={{width:'100%'}} /></details></>:<button type="button" disabled={busy} onClick={()=>void load()}>{busy?'读取并校验成片…':'打开成片 / 下载'}</button>}
   <p><button type="button" disabled={noteBusy} onClick={()=>void downloadNote()}>{noteBusy?'正在生成交付说明…':'下载交付说明'}</button></p>
   {noteError?<p role="alert">{noteError}</p>:null}
   {delivery.manifest&&delivery.manifest.supplement_refs.length>0?<ul aria-label="交付附件">{delivery.manifest.supplement_refs.map((ref,index)=>{
    const known=described[ref.id];
    return <li key={ref.id}><button type="button" disabled={attachmentBusy!==null} onClick={()=>void downloadAttachment(ref.id)}>{attachmentBusy===ref.id?'正在读取并校验附件…':`附件 ${index+1}`}</button>{known?<span>{known.name}{known.role?` · ${known.role}`:''}</span>:null}</li>;
   })}</ul>:null}
   {attachmentError?<p role="alert">{attachmentError}</p>:null}</>:null}
 </section>;
}
