/** Actual transport check of the committed download port, not a license grant. */
import {writeFile} from 'node:fs/promises';
import {downloadPersonalMedia} from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/host/media/personal-download.ts';
const report='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal/download-port-real-004.json';
try{
 const receipt=await downloadPersonalMedia({url:'https://svs.gsfc.nasa.gov/vis/a030000/a030700/a030771/ISS_Crew_Earth_Observations_2160p.mp4',
  source_page:'https://svs.gsfc.nasa.gov/30771/',credit:'NASA Johnson',rights_evidence_ref:'download-nasa-002-existing-official-provenance-not-a-new-rights-grant',
  extension:'mp4',attempt_root:'/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/var/v1-personal/download-port-nasa-004'});
 const matches_prior=receipt.sha256==='7b32ed0d0f6402f2e4cb66343857b86b0863634f95d558ff3e3d0dbfc170299f';
 await writeFile(report,JSON.stringify({status:'TRANSPORT_COMPLETE',matches_prior,receipt,scope:'no registration, no human or V1 PASS'},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({bytes:receipt.bytes,sha256:receipt.sha256,matches_prior}));
}catch(e){await writeFile(report,JSON.stringify({status:'FAILED',message:String(e),cause_code:(e as any)?.cause?.code??null,scope:'failed candidate preserved, no blind retry'},null,2)+'\n',{flag:'wx'});throw e;}
