import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const EV='/tmp/nl011-v2run.iwXHIy/evidence/round-d';
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const {canonicalJson}=await import('/tmp/nl011-v2run.iwXHIy/repo/src/host/engine/source-digest-v1.ts');
const dir='/tmp/nl011-v2run.iwXHIy/repo/var/proposal-comparisons';
const comparison=JSON.parse(readFileSync(`${dir}/${facts.chosen_comparison.file}`,'utf8'));
const body=facts.requests.legal_3x100;
const db=new DatabaseSync('/tmp/nl011-v2run.iwXHIy/runtime/host.sqlite');
db.exec('BEGIN IMMEDIATE');
try{
  const digest=(await import('node:crypto')).createHash('sha256').update(canonicalJson({
    comparison_id:body.comparison_id,base_revision:body.base_revision,
    expected_source_digest:body.expected_source_digest,bindings:body.segment_bindings})).digest('hex');
  console.log('request_digest',digest);
  let cmpSha='';
  try{cmpSha=canonicalJson(comparison);console.log('comparisonSha256 len',cmpSha.length);}catch(e){console.log('canonicalJson(comparison) THREW',e.message);}
  db.prepare(`INSERT INTO materialization(materialization_id, project_id, job_id, comparison_id, proposal_id, state,
        base_revision, source_digest, control_revision, proposal_sha256, asset_inventory_sha256, rights_digest,
        request_digest, idempotency_key, blocking_json, replay_json, request_json, comparison_sha256,
        created_at, updated_at)
       VALUES(?,?,?,?,?,'queued',?,?,?,?,?,?,?,?,'[]',?,?,?,?,?)`).run(
      'mat_debug0000000000000000000000000000',facts.target,'job_debug',body.comparison_id,
      facts.proposal_ids.p3,body.base_revision,body.expected_source_digest,body.control_revision,
      '','','',digest,'nl011-debug-key',null,canonicalJson({bindings:body.segment_bindings}),cmpSha,
      new Date().toISOString(),new Date().toISOString());
  console.log('insert OK');
}catch(error){
  console.log('INSERT THREW:',error?.constructor?.name,error?.message,error?.code);
  console.log(error?.stack?.split('\n').slice(0,6).join('\n'));
}finally{
  db.exec('ROLLBACK');
  db.close();
}
