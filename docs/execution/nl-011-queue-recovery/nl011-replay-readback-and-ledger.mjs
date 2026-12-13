import {writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const origin='http://127.0.0.1:39417';
const token=readFileSync(`${EV}/.session-token`,'utf8').trim();
const headers={Origin:origin,Authorization:`Bearer ${token}`};
const R1=JSON.parse(readFileSync(`${EV}/replay-r1-source-baseline.json`,'utf8'));
const R2=JSON.parse(readFileSync(`${EV}/replay-r2-same-key-again.json`,'utf8'));
const R5=JSON.parse(readFileSync(`${EV}/replay-r5-target-baseline.json`,'utf8'));
const id1=R1.response.comparison_id, id5=R5.response.comparison_id;

const out={};
for(const [label,id] of [['r1',id1],['r5',id5]]){
  const res=await fetch(`${origin}/api/proposal-comparisons/${id}`,{headers});
  const text=await res.text();
  writeFileSync(`${EV}/replayed-comparison-${label}.readback.json`,text);
  console.log(`readback ${label} HTTP ${res.status} bytes=${text.length}`);
  out[label]={http_status:res.status,bytes:text.length};
}

// The file the adapter wrote vs the response body: same bytes?
const filePath=`${PREP}/repo/var/proposal-comparisons/${id1}.json`;
const fileText=readFileSync(filePath,'utf8');
const fileObj=JSON.parse(fileText);
const resObj=R1.response.comparison;
const canon=(v)=>JSON.stringify(v);
const fileMatches=canon(fileObj)===canon(resObj);
console.log('file bytes == response.comparison:',fileMatches);
console.log('file sha256',createHash('sha256').update(fileText).digest('hex'));

// R1 vs R2: the only difference may be the replayed flag.
const r1c=canon(R1.response.comparison), r2c=canon(R2.response.comparison);
console.log('r1.comparison == r2.comparison:',r1c===r2c);
console.log('r1.lineage == r2.lineage:',canon(R1.response.lineage)===canon(R2.response.lineage));
console.log('r1.comparison_id == r2.comparison_id:',R1.response.comparison_id===R2.response.comparison_id);
console.log('r1.replayed',R1.response.replayed,'r2.replayed',R2.response.replayed);

const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  counts[t]=db.prepare(`select count(*) n from "${t}"`).get().n;
}
console.log('ledger non-empty tables:',JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([,n])=>n>0))));
const idem=db.prepare('select project_id,operation_kind,idempotency_key,request_digest,created_at from operation_idempotency order by created_at').all();
console.log('operation_idempotency:',JSON.stringify(idem,null,1));
console.log('project_state:',JSON.stringify(db.prepare('select project_id,revision,control_revision,source_digest from project_state').all()));
console.log('job rows:',JSON.stringify(db.prepare('select job_id,project_id,kind,state,comparison_id from job').all()));
console.log('materialization rows:',db.prepare('select count(*) n from materialization').get().n);
db.close();
writeFileSync(`${EV}/ledger-after-replay.json`,JSON.stringify({counts,idem},null,1));
