import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-e`;
const origin='http://127.0.0.1:39417';
const TARGET='of_d1-30s_4179b536';
const MIG='mig_97c8152eb5304476a4d8d8a11e13e645';

const sha=(b)=>createHash('sha256').update(b).digest('hex');
const out={origin,target:TARGET,at:new Date().toISOString()};

// --- session (classic: GET /api/session hands out the loopback session token) ---
const session=await fetch(`${origin}/api/session`,{headers:{Origin:origin}});
const sbody=await session.text();
out.session_status=session.status;
const token=JSON.parse(sbody).token;
writeFileSync(`${EV}/.session-token`,token,{mode:0o600});
out.session_token_length=token.length;
const headers={Origin:origin,Authorization:`Bearer ${token}`};

// --- live reads through the normal routes ---
const get=async(name,path)=>{
  const res=await fetch(`${origin}${path}`,{headers});
  const text=await res.text();
  let parsed=null; try{parsed=JSON.parse(text);}catch{}
  writeFileSync(`${EV}/${name}.json`,text);
  console.log(name,res.status,path);
  return {status:res.status,body:parsed??text.slice(0,400)};
};
const history=await get('target-history',`/api/migration/v1/projects/${TARGET}/history`);
const mig=await get('migration-report',`/api/migration/v1/migrations/${MIG}`);
out.history_revision=history.body?.entries?.[0]?.revision;
out.migration_plan_source_revision=mig.body?.plan?.source_revision;

// --- ledger facts (read-only) ---
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const state=db.prepare('select project_id,revision,control_revision,source_digest,updated_at from project_state where project_id=?').get(TARGET);
const commit=db.prepare('select project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at from active_commit where project_id=?').get(TARGET);
const assets=db.prepare('select * from migrated_asset where project_id=? order by asset_id').all(TARGET);
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  counts[t]=db.prepare(`select count(*) n from "${t}"`).get().n;
}
const jobsBefore=db.prepare("select job_id,kind,state,attempt,comparison_id,proposal_id,created_at from job order by created_at").all();
const materializationsBefore=db.prepare("select materialization_id,project_id,job_id,comparison_id,proposal_id,state,comparison_sha256,created_at from materialization order by created_at").all();
db.close();
out.project_state=state;
out.active_commit=commit;
out.assets=assets.map(a=>({asset_id:a.asset_id,target_path:a.target_path,target_sha256:a.target_sha256,
  duration_frames:a.duration_frames,license_json:typeof a.license_json==='string'?JSON.parse(a.license_json):a.license_json}));
out.counts_before=counts;
out.jobs_before=jobsBefore;
out.materializations_before=materializationsBefore;

// --- the target-owned comparison on disk ---
const dir=`${PREP}/repo/var/proposal-comparisons`;
const files=readdirSync(dir).sort();
out.comparison_files=files.map(f=>{
  const raw=readFileSync(`${dir}/${f}`);
  const c=JSON.parse(raw.toString('utf8'));
  return {file:f,sha256:sha(raw),size:raw.length,mtime:statSync(`${dir}/${f}`).mtime.toISOString(),
    comparison_id:c.comparison_id,project_id:c.project_id,base_revision:c.base_revision,
    selection:c.selection,generation_audit:c.generation_audit};
});
const owned=out.comparison_files.filter(f=>f.project_id===TARGET&&f.base_revision===state.revision);
if(owned.length===0)throw new Error('no target-owned comparison found on disk');
const chosen=owned[0];
out.chosen_comparison=chosen;
const raw=readFileSync(`${dir}/${chosen.file}`);
const comparison=JSON.parse(raw.toString('utf8'));
out.comparison_proposals=comparison.proposals.map(p=>({proposal_id:p.proposal_id,
  segments:p.segments.map(s=>({segment_id:s.segment_id,duration_frames:s.duration_frames}))}));
// The fact this round is about: the comparison on disk carries a fractional cost, which
// the frozen contract allows and the legacy canonical rule refused.
out.comparison_total_cost_usd=comparison.generation_audit.total_cost_usd;
out.comparison_total_cost_usd_is_safe_integer=Number.isSafeInteger(comparison.generation_audit.total_cost_usd);

// --- re-hash the bound asset bytes (the inventory does this too) ---
const viewRoot=`${PREP}/repo/var/migrations/${MIG}`;
const asset=out.assets.find(a=>a.asset_id==='asset_visual_baseline');
const assetPath=`${viewRoot}/${asset.target_path}`;
const assetBytes=readFileSync(assetPath);
out.asset_bytes={path:assetPath,sha256:sha(assetBytes),size:assetBytes.length,
  matches_ledger:sha(assetBytes)===asset.target_sha256};

// --- the legal request bodies ---
const p3=comparison.proposals.find(p=>p.proposal_id.endsWith('_3'));
const p2=comparison.proposals.find(p=>p.proposal_id.endsWith('_2'));
const p1=comparison.proposals.find(p=>p.proposal_id.endsWith('_1'));
out.proposal_ids={p1:p1?.proposal_id,p2:p2?.proposal_id,p3:p3?.proposal_id};
const base={
  format:'narralens.materialize-request@1.0',
  comparison_id:comparison.comparison_id,
  base_revision:state.revision,
  expected_source_digest:state.source_digest,
  control_revision:state.control_revision,
  profile:{profile_id:'wave2-proxy-720p30-v1'},
};
const seg=(id,asset_id,a,b)=>({segment_id:id,asset_id,source_start_frame:a,source_end_frame_exclusive:b});
out.requests={
  // legal: proposal 3 = three segments of 100 frames = 3.33 s of the local silent asset each
  legal_3x100:{...base,segment_bindings:[
      seg('segment_3_1','asset_visual_baseline',0,100),
      seg('segment_3_2','asset_visual_baseline',100,200),
      seg('segment_3_3','asset_visual_baseline',200,300)],
    idempotency_key:'nl011-round-e-legal-p3-3x100'},
  // negative: 50-frame spans (1.67 s) on the same proposal
  short_3x50:{...base,segment_bindings:[
      seg('segment_3_1','asset_visual_baseline',0,50),
      seg('segment_3_2','asset_visual_baseline',50,100),
      seg('segment_3_3','asset_visual_baseline',100,150)],
    idempotency_key:'nl011-round-e-neg-p3-3x50'},
  // negative: a single 3.33 s span on the one-segment proposal (which needs 300 frames)
  short_p1_100:{...base,segment_bindings:[seg('segment_1_1','asset_visual_baseline',0,100)],
    idempotency_key:'nl011-round-e-neg-p1-100'},
};
out.urls={
  legal:`/api/migration/v1/projects/${TARGET}/proposals/${p3.proposal_id}/materialize`,
  short_3x50:`/api/migration/v1/projects/${TARGET}/proposals/${p3.proposal_id}/materialize`,
  short_p1_100:`/api/migration/v1/projects/${TARGET}/proposals/${p1.proposal_id}/materialize`,
};
writeFileSync(`${EV}/facts.json`,JSON.stringify(out,null,1));
console.log('target revision',state.revision,'control',state.control_revision);
console.log('comparison total_cost_usd:',out.comparison_total_cost_usd,
  'safe integer:',out.comparison_total_cost_usd_is_safe_integer);
console.log('asset bytes match ledger:',out.asset_bytes.matches_ledger);
console.log('materialization rows before this round:',materializationsBefore.length);
