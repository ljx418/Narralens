import {spawn} from 'node:child_process';
import type {FileHandle} from 'node:fs/promises';

/** Fixed local HTTPS transport. Curl uses the machine's normal network proxy;
 * -q ignores user curlrc. No shell, redirect, credentials or raw headers/logs.
 * The output is an already-exclusive descriptor, never a caller-supplied path. */
export async function downloadWithLocalCurl(url:URL,file:FileHandle,signal:AbortSignal,max:number){
 if(process.platform!=='linux')throw Error('LOCAL_CURL_TRANSPORT_REQUIRES_WSL');
 signal.throwIfAborted();
 const child=spawn('curl',['-q','--silent','--show-error','--fail','--proto','=https',
  '--max-time','180','--connect-timeout','30','--max-redirs','0','--max-filesize',String(max),
  '--output','/proc/self/fd/3','--write-out','%{http_code}\n%{content_type}\n%{size_download}\n',url.href],
  {stdio:['ignore','pipe','pipe',file.fd],windowsHide:true});
 let metadata='',overflow=false,spawnError=false,killTimer:ReturnType<typeof setTimeout>|undefined;
 const stop=()=>{child.kill('SIGTERM');killTimer??=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');},2000);};
 const closed=new Promise<number|null>(resolve=>{
  child.on('error',()=>{spawnError=true;});child.once('close',code=>resolve(code));
 });
 child.stdout!.on('data',(chunk:Buffer)=>{if(metadata.length+chunk.length>4096){overflow=true;stop();}else metadata+=chunk.toString('utf8');});
 child.stderr!.resume(); // avoid deadlock, never expose local proxy/transport diagnostics
 signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();
 let code:number|null;
 try{code=await closed;}finally{signal.removeEventListener('abort',stop);if(killTimer)clearTimeout(killTimer);}
 signal.throwIfAborted();
 if(code!==0||spawnError||overflow)throw Error('MEDIA_DOWNLOAD_TRANSPORT_FAILED');
 const [status,rawType,downloaded]=metadata.trimEnd().split('\n');
 const contentType=rawType?.split(';')[0]?.trim().toLowerCase();
 if(status!=='200')throw Error('MEDIA_DOWNLOAD_FAILED');
 if(!contentType||!(contentType.startsWith('video/')||contentType.startsWith('image/')||contentType==='application/octet-stream'))throw Error('MEDIA_DOWNLOAD_NOT_BINARY');
 const bytes=(await file.stat()).size;
 if(!bytes||!Number.isSafeInteger(bytes)||bytes>max||Number(downloaded)!==bytes)throw Error('MEDIA_DOWNLOAD_SIZE_MISMATCH');
 await file.sync();return {contentType,bytes};
}
