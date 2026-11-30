/** Read-only local operator verification. No UI credentials, writes or approvals. */
import {readFile,writeFile} from 'node:fs/promises';
import {validateAgentRouteOutput} from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/contracts/agent-driven-validator.ts';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal',root='/home/administrator/.local/state/narralens-v1-personal-film-001';
const original=JSON.parse(await readFile(B+'/real-delivery-success-003.json','utf8')),connection=JSON.parse(await readFile(root+'/connection.json','utf8'));
const headers={Origin:connection.origin,Authorization:'Bearer '+connection.token};
const response=await fetch(connection.origin+`/api/agent/v1/projects/${original.project_id}/delivery/${original.job_id}`,{headers,signal:AbortSignal.timeout(60000)});
if(response.status!==200)throw Error('ORIGINAL_DELIVERY_UNREADABLE');
const delivery=validateAgentRouteOutput('delivery.read',await response.json());
if(delivery.state!=='ready'||delivery.snapshot_id!==original.snapshot_id||delivery.manifest?.media_ref.sha256!==original.sha256)throw Error('ORIGINAL_DELIVERY_CHANGED');
const media=await fetch(connection.origin+`/api/ui/v1/projects/${original.project_id}/delivery/${original.job_id}/${delivery.download_ref}`,{headers:{...headers,Range:'bytes=0-1023'},signal:AbortSignal.timeout(60000)});
const bytes=await media.arrayBuffer();if(media.status!==206||bytes.byteLength!==1024||media.headers.get('etag')!==`"${original.sha256}"`)throw Error('ORIGINAL_BYTES_NOT_SERVED');
await writeFile(B+'/original-delivery-storage-001.json',JSON.stringify({scope:'same original package served through configured C-volume store; no source/revision change',project_id:original.project_id,job_id:original.job_id,snapshot_id:original.snapshot_id,sha256:original.sha256,delivery_state:delivery.state,media_http_status:media.status,range_bytes:bytes.byteLength,etag_matches:true},null,2)+'\n',{flag:'wx'});console.log('ORIGINAL_DELIVERY_STILL_READY_AND_SCOPED_RANGE_VERIFIED');
