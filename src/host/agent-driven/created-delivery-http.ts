import type { IncomingMessage,ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import type { ScopedAgentAuth } from './scoped-auth.js';
import type { CreatedRenderProcessor } from './created-render-processor.js';
import { openDeliveryDownload,type DownloadResponse } from '../delivery/download.js';
import { AgentRouteError } from './agent-http-router.js';
import { agentErrorCode } from './agent-error-alias.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import registry from '../../../contracts/agent-driven-a.registry.json' with {type:'json'};
const statuses=new Map(registry.errorMapping.map(r=>[r.code,r.http_status]));
/** Additive owner-scoped binary read. No bearer in URL, no filesystem path and no
 * download until the original Job's actual ready manifest verifies. */
export class CreatedDeliveryHttp {
 constructor(private readonly auth:ScopedAgentAuth,private readonly origin:()=>string,private readonly render:()=>CreatedRenderProcessor|null){}
 async handle(request:IncomingMessage,response:ServerResponse):Promise<boolean>{
  const url=new URL(request.url??'/',this.origin());
  const match=url.pathname.match(/^\/api\/ui\/v1\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/delivery\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/(dl_[A-Za-z0-9_-]{1,60})$/);
  if(!match)return false;let download:DownloadResponse|undefined;
  try{
   if(url.origin!==this.origin()||request.headers.host!==new URL(this.origin()).host)throw new AgentRouteError('ORIGIN_REJECTED');
   let hosts=0;for(let i=0;i<request.rawHeaders.length;i+=2)if(request.rawHeaders[i]!.toLowerCase()==='host')hosts++;
   if(hosts!==1)throw new AgentRouteError('ORIGIN_REJECTED');
   const principal=this.auth.authenticate({method:request.method??'',origin:request.headers.origin,authorization:request.headers.authorization,
    ...(request.headers.cookie?{cookie:request.headers.cookie}:{}),...(request.headers.referer?{referer:request.headers.referer}:{}),
    ...(typeof request.headers['x-narralens-csrf']==='string'?{csrf:request.headers['x-narralens-csrf']}:{}),
    ...(typeof request.headers['sec-fetch-site']==='string'?{secFetchSite:request.headers['sec-fetch-site']}:{}),rawHeaders:request.rawHeaders},'authenticated');
   if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
   if(request.method!=='GET')throw new AgentRouteError('NOT_FOUND');
   if(url.search||request.headers['transfer-encoding']||Number(request.headers['content-length']??0)!==0)throw new AgentRouteError('INVALID_REQUEST');
   const render=this.render();if(!render)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
   const delivery=await render.read(match[1]!,match[2]!,principal.principal_id);
   if(delivery.state!=='ready'||delivery.download_ref!==match[3])throw new AgentRouteError('NOT_FOUND');
   const opened=await openDeliveryDownload(render.packages,{project_id:match[1]!,job_id:match[2]!,download_ref:match[3]!,
    range_header:typeof request.headers.range==='string'?request.headers.range:undefined});
   if(!opened)throw new AgentRouteError('NOT_FOUND');download=opened;
   response.writeHead(opened.status,{...opened.headers,'Content-Disposition':`attachment; filename="Narralens-${delivery.manifest!.delivery_id}.mp4"`,'Referrer-Policy':'no-referrer'});
   if(opened.body)await pipeline(opened.body,response);else response.end();
  }catch(error){
   if(response.headersSent){if(!response.destroyed)response.destroy();}
   else if(!response.destroyed&&!response.writableEnded){
    const mapped=agentErrorCode(error),code=statuses.has(mapped)?mapped:'INTERNAL_ERROR',status=statuses.get(code)!;
    const body=validateAgentDefinition('Error',{schema_version:'agent.v1',correlation_id:'download_'+randomUUID().replaceAll('-',''),code,http_status:status,
     message:'交付文件尚不可读取，请检查当前权限与任务结果',retryable:false,next_actions:['read_current_context']});
    response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(body));
   }
  }finally{await download?.close();}
  return true;
 }
}
