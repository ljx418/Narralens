import {readFileSync,writeFileSync} from 'node:fs';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-e`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const token=readFileSync(`${EV}/.session-token`,'utf8').trim();
const origin=facts.origin;
const out={origin,at:new Date().toISOString(),probes:[],settled:{}};

const call=async(name,path,body,{auth=true,originHeader=origin}={})=>{
  const headers={'Content-Type':'application/json'};
  if(originHeader!==null)headers.Origin=originHeader;
  if(auth)headers.Authorization=`Bearer ${token}`;
  const res=await fetch(`${origin}${path}`,{method:'POST',headers,body:JSON.stringify(body)});
  const text=await res.text();
  let parsed=null; try{parsed=JSON.parse(text);}catch{}
  const rec={name,path,http_status:res.status,body:parsed??text.slice(0,600)};
  out.probes.push(rec);
  writeFileSync(`${EV}/probe-${name}.json`,JSON.stringify(rec,null,1));
  console.log(`[${name}] ${res.status} ${text.slice(0,240).replace(/\n/g,' ')}`);
  return rec;
};

// P1 — no session credential at all.
await call('p1-no-credential',facts.urls.legal,facts.requests.legal_3x100,{auth:false});
// P2 — correct credential, wrong (non-loopback) origin.
await call('p2-wrong-origin',facts.urls.legal,facts.requests.legal_3x100,{originHeader:'http://evil.example'});
// P3 — 1.67 s of local material per segment where the recorded segment needs 3.33 s.
await call('p3-neg-short-3x50',facts.urls.short_3x50,facts.requests.short_3x50);
// P4 — a single 3.33 s span on the one-segment proposal (that segment needs 300 frames).
await call('p4-neg-short-p1-100',facts.urls.short_p1_100,facts.requests.short_p1_100);

// P5 — the legal run.
const started=Date.now();
const legal=await call('p5-legal-p3-3x100',facts.urls.legal,facts.requests.legal_3x100);
const materializationId=legal.body?.materialization_id;
const jobId=legal.body?.job_id;
out.legal={job_id:jobId,materialization_id:materializationId,http_status:legal.http_status,
  job_body:legal.body,started_at:new Date(started).toISOString()};
if(legal.http_status!==202||!materializationId)throw new Error('legal materialize did not return 202');

// Every row this round created, settled by the Host's own worker.
const rowsToSettle=out.probes
  .filter(p=>p.http_status===202&&p.body?.materialization_id)
  .map(p=>({probe:p.name,materialization_id:p.body.materialization_id,job_id:p.body.job_id}));
for(const row of rowsToSettle){
  const deadline=Date.now()+240000;
  let last=null;
  const poll=[];
  while(Date.now()<deadline){
    const res=await fetch(`${origin}/api/migration/v1/materializations/${row.materialization_id}`,
      {headers:{Origin:origin,Authorization:`Bearer ${token}`}});
    const text=await res.text();
    let parsed=null; try{parsed=JSON.parse(text);}catch{}
    const jobRes=await fetch(`${origin}/api/jobs/${row.job_id}`,{headers:{Origin:origin,Authorization:`Bearer ${token}`}});
    const jobText=await jobRes.text();
    let job=null; try{job=JSON.parse(jobText);}catch{}
    const snap={at:new Date().toISOString(),materialization_status:res.status,state:parsed?.state,
      blocking_reasons:parsed?.blocking_reasons,job_state:job?.state,job_attempt:job?.attempt,
      job_terminal_reason:job?.terminal_reason};
    poll.push(snap);
    last={materialization:parsed,job};
    if(['ready_for_adoption','failed','stale','attention','cancelled','quarantined'].includes(parsed?.state))break;
    await new Promise(r=>setTimeout(r,1000));
  }
  out.settled[row.probe]={...row,poll,final:last};
  writeFileSync(`${EV}/settled-${row.probe}.json`,JSON.stringify(out.settled[row.probe],null,1));
  console.log(row.probe,'final state',last?.materialization?.state,
    'blocking',JSON.stringify(last?.materialization?.blocking_reasons),
    'job',last?.job?.state,'attempt',last?.job?.attempt);
}
out.elapsed_ms=Date.now()-started;
writeFileSync(`${EV}/materialize-run.json`,JSON.stringify(out,null,1));
console.log('final state',out.settled['p5-legal-p3-3x100']?.final?.materialization?.state,
  'elapsed_ms',out.elapsed_ms);
