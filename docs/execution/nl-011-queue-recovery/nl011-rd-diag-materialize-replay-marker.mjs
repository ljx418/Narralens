import {readFileSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const PREP='/tmp/nl011-roundd-diag';
const EV=`${PREP}/evidence/diag`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const token=readFileSync(`${EV}/.session-token`,'utf8').trim();
const origin=facts.origin;

// The Host's own digest of the proposal request that produced the recorded comparison.
// This is the payload digest the replay marker asks a client to carry; the Host records it
// without re-deriving it, and the comparison's own audit carries the stdout digest.
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const sourceJob=db.prepare("select job_id,payload_digest,state,cost_status from job where kind='proposal_comparison'").get();
db.close();

const body={...facts.requests.legal_3x100,
  idempotency_key:'nl011-round-d-legal-p3-with-replay-marker',
  replay:{mode:'RECORDED_PROVIDER_OUTPUT_REPLAY',recorded_payload_sha256:sourceJob.payload_digest}};

const out={at:new Date().toISOString(),source_job:sourceJob,body,
  note:'the request body carries a replay marker; the frozen materialize-request schema has no such key (additionalProperties:false) but the route reads body.replay from the raw body'};
const res=await fetch(`${origin}${facts.urls.legal}`,{method:'POST',
  headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
const text=await res.text();
let parsed=null; try{parsed=JSON.parse(text);}catch{}
out.http_status=res.status;
out.response=parsed??text.slice(0,600);
console.log('POST ->',res.status,text.slice(0,240));
const materializationId=parsed?.materialization_id;
const jobId=parsed?.job_id;
if(res.status===202&&materializationId){
  const started=Date.now();
  const deadline=Date.now()+240000;
  while(Date.now()<deadline){
    const m=await fetch(`${origin}/api/migration/v1/materializations/${materializationId}`,{headers:{Origin:origin,Authorization:`Bearer ${token}`}});
    const mtext=await m.text();
    let mbody=null; try{mbody=JSON.parse(mtext);}catch{}
    const j=await fetch(`${origin}/api/jobs/${jobId}`,{headers:{Origin:origin,Authorization:`Bearer ${token}`}});
    let jbody=null; try{jbody=JSON.parse(await j.text());}catch{}
    out.poll??=[];
    out.poll.push({at:new Date().toISOString(),state:mbody?.state,job_state:jbody?.state});
    if(['ready_for_adoption','failed','stale','attention','cancelled','quarantined'].includes(mbody?.state)){
      out.final_materialization=mbody; out.final_job=jbody; break;
    }
    await new Promise(r=>setTimeout(r,1000));
  }
  out.elapsed_ms=Date.now()-started;
  console.log('final state',out.final_materialization?.state,'job',out.final_job?.state,'elapsed',out.elapsed_ms,'ms');
  console.log('replay field on the row:',JSON.stringify(out.final_materialization?.replay));
}
writeFileSync(`${EV}/materialize-run-2.json`,JSON.stringify(out,null,1));
