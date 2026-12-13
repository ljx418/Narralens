import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-d`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const run=JSON.parse(readFileSync(`${EV}/materialize-run.json`,'utf8'));
const out={at:new Date().toISOString()};

const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  counts[t]=db.prepare(`select count(*) n from "${t}"`).get().n;
}
out.counts_after=counts;
out.counts_before=facts.counts_before;
out.counts_delta={};
for(const k of Object.keys(counts)){const d=counts[k]-(facts.counts_before[k]??0);if(d!==0)out.counts_delta[k]=d;}

out.jobs=db.prepare("select job_id,project_id,kind,state,attempt,max_attempts,proposal_id,comparison_id,terminal_reason,error_json,created_at,updated_at from job order by created_at").all();
const materializeJobs=out.jobs.filter(j=>j.kind==='materialize');
out.job_events={};
for(const job of materializeJobs){
  out.job_events[job.job_id]=db.prepare("select seq,type,payload_json,created_at from job_event where job_id=? order by seq").all(job.job_id);
}
out.materializations=db.prepare("select materialization_id,project_id,job_id,comparison_id,proposal_id,state,base_revision,control_revision,proposal_sha256,asset_inventory_sha256,rights_digest,request_digest,idempotency_key,comparison_sha256,blocking_json,replay_json,plan_json,proxy_json,lineage_json,request_json,created_at,updated_at from materialization order by created_at").all()
  .map(r=>({...r,
    plan_json:r.plan_json===null?null:JSON.parse(r.plan_json),
    proxy_json:r.proxy_json===null?null:JSON.parse(r.proxy_json),
    lineage_json:r.lineage_json===null?null:JSON.parse(r.lineage_json),
    blocking_json:JSON.parse(r.blocking_json),
    replay_json:r.replay_json===null?null:JSON.parse(r.replay_json),
    request_json:JSON.parse(r.request_json)}));
out.operation_idempotency=db.prepare("select project_id,operation_kind,idempotency_key,created_at from operation_idempotency order by created_at").all();
db.close();

// derived artifacts on disk
const derivedRoot=`${PREP}/repo/var/derived`;
const listDir=(dir)=>{
  try{return readdirSync(dir).sort();}catch{return [];}
};
out.derived_tree=[];
for(const kind of listDir(derivedRoot)){
  const kp=`${derivedRoot}/${kind}`;
  if(statSync(kp).isDirectory()){
    for(const f of listDir(kp)){
      const p=`${kp}/${f}`;
      out.derived_tree.push({path:p.replace(`${PREP}/`,''),size:statSync(p).size,
        sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
    }
  }else{
    const p=kp;
    out.derived_tree.push({path:p.replace(`${PREP}/`,''),size:statSync(p).size,
      sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
  }
}

// The legal row, in full, next to the facts it claims to rest on.
const legal=out.materializations.find(m=>m.idempotency_key==='nl011-round-d-legal-p3-3x100');
out.legal_row=legal??null;
if(legal){
  out.legal_checks={
    comparison_owned_by_target:legal.comparison_id===facts.chosen_comparison.comparison_id,
    base_revision_matches_target:legal.base_revision===facts.project_state.revision,
    control_revision_matches_target:legal.control_revision===facts.project_state.control_revision,
    proxy_sha_matches_file:out.derived_tree.some(d=>d.sha256===legal.proxy_json?.sha256),
    plan_sha_present:typeof legal.plan_json?.plan_sha256==='string'&&legal.plan_json.plan_sha256.length===64,
    plan_total_frames:legal.plan_json?.total_frames,
    plan_clips:legal.plan_json?.clips?.map(c=>({clip_id:c.clip_id,segment_id:c.segment_id,asset_id:c.asset_id,
      timeline:c.timeline,source:c.source})),
    lineage:legal.lineage_json,
    blocking:legal.blocking_json,
    replay:legal.replay_json,
  };
}

// Job/attempt/event reconciliation for the legal job.
if(legal){
  const job=out.jobs.find(j=>j.job_id===legal.job_id);
  out.legal_job={job,events:out.job_events[legal.job_id]??[]};
}
writeFileSync(`${EV}/reconcile.json`,JSON.stringify(out,null,1));
console.log('counts delta:',JSON.stringify(out.counts_delta));
console.log('jobs:',JSON.stringify(out.jobs.map(j=>({id:j.job_id,kind:j.kind,state:j.state,attempt:j.attempt,terminal:j.terminal_reason}))));
console.log('materializations:',JSON.stringify(out.materializations.map(m=>({id:m.materialization_id,state:m.state,key:m.idempotency_key,blocking:m.blocking_json}))));
