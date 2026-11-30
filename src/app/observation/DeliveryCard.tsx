import {useEffect,useState,useRef} from 'react';
import type {Delivery} from '../../contracts/agent-driven-types.js';
import type {AgentWorkbenchClient} from '../agent-workbench-client.js';
import type {GatewayApiClient} from '../m5/GatewayApiClient.js';
/** Read the actual final Job. Loading or opening media never approves a project. */
export function DeliveryCard({client,api,jobId}:{client:AgentWorkbenchClient;api:GatewayApiClient;jobId:string}){
 const [delivery,setDelivery]=useState<Delivery|null>(null),[error,setError]=useState(''),[url,setUrl]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const generation=useRef(0);
 useEffect(()=>{const controller=new AbortController();const own=++generation.current;let timer:ReturnType<typeof setTimeout>;
  setDelivery(null);setUrl(null);setBusy(false);setError('');
  const read=async()=>{try{const value=await client.readDelivery(jobId,controller.signal);if(controller.signal.aborted)return;setDelivery(value);setError('');if(value.state==='preparing')timer=setTimeout(()=>void read(),2000);}
   catch(e){if(!controller.signal.aborted){setError(e instanceof Error?e.message:'成片状态读取失败');timer=setTimeout(()=>void read(),5000);}}};void read();
  return()=>{controller.abort();clearTimeout(timer);if(generation.current===own)generation.current++;};
 },[client,jobId]);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 async function load(){if(!delivery?.download_ref||!delivery.manifest||busy)return;const own=generation.current;setBusy(true);setError('');
  try{const media=await api.reviewMedia(delivery.download_ref);if(own!==generation.current)return;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(media.bytes)))).map(n=>n.toString(16).padStart(2,'0')).join('');
   if(hash!==delivery.manifest.media_ref.sha256||media.etag!==`"${hash}"`||media.contentType.split(';')[0]!=='video/mp4')throw Error('成片字节与交付记录不一致');
   if(own===generation.current)setUrl(URL.createObjectURL(new Blob([new Uint8Array(media.bytes)],{type:'video/mp4'})));
  }catch(e){if(own===generation.current)setError(e instanceof Error?e.message:'成片读取失败');}finally{if(own===generation.current)setBusy(false);}
 }
 return <section className="m5-section" aria-label="成片与导出" data-nl-delivery-state={delivery?.state??'loading'}>
  <h3>成片与导出</h3><p role="status">{error||(!delivery?'正在读取真实导出任务…':delivery.state==='ready'?'成片已生成，自动音画与解码检查通过，请审片。':delivery.state==='preparing'?'正在导出与质检，可继续查看工程。':delivery.state==='blocked'?'导出需要处理阻塞，请查看任务详情。':'导出失败，请查看任务详情。')}</p>
  {delivery?.state==='ready'?<><p className="nl-muted">快照 {delivery.snapshot_id} · {delivery.manifest?.render_spec.width}×{delivery.manifest?.render_spec.height} · 个人模板仅用于本地非商用审片；不代表素材已获商用许可。自动检查不代替人工审片。</p>
   {url?<><a href={url} download={`Narralens-${jobId}.mp4`}>保存 MP4</a><details><summary>展开成片预览</summary><video controls muted preload="metadata" src={url} style={{width:'100%'}} /></details></>:<button type="button" disabled={busy} onClick={()=>void load()}>{busy?'读取并校验成片…':'打开成片 / 下载'}</button>}</>:null}
 </section>;
}
