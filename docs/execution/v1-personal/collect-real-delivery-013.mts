/** Collect only the actual ready delivery through the original scoped binary
 * endpoint. No new render, source write or approval. Credentials never recorded. */
import {readFile,writeFile,mkdir,open} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const runtime='/home/administrator/.local/state/narralens-v1-personal-film-001';
const progress=JSON.parse(await readFile(B+'/real-edit-013-progress-resumed.json','utf8'));
const delivery=progress.events.findLast((e:any)=>e.operation==='delivery.read'&&!e.isError)?.result;
if(delivery?.state!=='ready'||!delivery.manifest||delivery.manifest.snapshot_id!==delivery.snapshot_id)throw Error('NO_READY_BOUND_DELIVERY');
const connection=JSON.parse(await readFile(runtime+'/connection.json','utf8'));
const path=`/api/ui/v1/projects/${delivery.project_id}/delivery/${delivery.job_id}/${delivery.download_ref}`;
const response=await fetch(connection.origin+path,{redirect:'error',signal:AbortSignal.timeout(180000),headers:{Origin:connection.origin,Authorization:'Bearer '+connection.token}});
if(!response.ok||!response.body||response.headers.get('content-type')!=='video/mp4')throw Error('DELIVERY_DOWNLOAD_REFUSED');
const root=W+'/var/v1-personal/film-001-evidence';await mkdir(root,{recursive:true});
const output=root+'/final-1080-edit-013.mp4',file=await open(output,'wx',0o600),hash=createHash('sha256');let bytes=0;
const reader=response.body.getReader();
try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>1024**3)throw Error('UNEXPECTED_DELIVERY_SIZE');hash.update(part.value);await file.writeFile(part.value);}await file.sync();}
finally{try{await reader.cancel();}finally{reader.releaseLock();await file.close();}}
const sha256=hash.digest('hex');
if(sha256!==delivery.manifest.media_ref.sha256||response.headers.get('etag')!==`"${sha256}"`||bytes!==Number(response.headers.get('content-length')))throw Error('DELIVERY_BYTES_MISMATCH');
const result={scope:'real Chinese mixed-media developer exercise, NOT human/V1 acceptance',project_id:delivery.project_id,job_id:delivery.job_id,snapshot_id:delivery.snapshot_id,download_status:response.status,output,bytes,sha256,manifest:delivery.manifest};
await writeFile(B+'/real-delivery-success-013.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({state:'downloaded_and_hash_verified',bytes,sha256}));
