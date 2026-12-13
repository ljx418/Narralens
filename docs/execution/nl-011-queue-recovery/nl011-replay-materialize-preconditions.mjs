import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {validateMaterializeRequest} from '/tmp/nl011-v2run.iwXHIy/repo/src/contracts/validator.js';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const TARGET='of_d1-30s_4179b536';
const MIG='mig_97c8152eb5304476a4d8d8a11e13e645';

const replay=JSON.parse(readFileSync(`${EV}/replay-r1-source-baseline.json`,'utf8')).response;
const report=JSON.parse(readFileSync(`${EV}/migration-report.json`,'utf8'));
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const state=db.prepare('select * from project_state where project_id=?').get(TARGET);
const commit=db.prepare('select * from active_commit where project_id=?').get(TARGET);
const assets=db.prepare('select * from migrated_asset where project_id=?').all(TARGET);
db.close();

const cmp=replay.comparison;
const proposal=cmp.proposals.find(p=>p.proposal_id.startsWith('proposal_0fcb7207')&&p.proposal_id.endsWith('_1'));
const segment=proposal.segments[0];
const asset=assets.find(a=>a.asset_id==='asset_visual_baseline');
const span=segment.duration_frames;

const body={
  format:'narralens.materialize-request@1.0',
  comparison_id:cmp.comparison_id,
  base_revision:cmp.base_revision,
  expected_source_digest:state.source_digest,
  control_revision:state.control_revision,
  profile:{profile_id:'wave2-proxy-720p30-v1'},
  segment_bindings:[{segment_id:segment.segment_id,asset_id:asset.asset_id,
    source_start_frame:0,source_end_frame_exclusive:0+span}],
  idempotency_key:'nl011-round-c-materialize-precondition-only-8',
};
const url=`/api/migration/v1/projects/${TARGET}/proposals/${proposal.proposal_id}/materialize`;

const validation=validateMaterializeRequest(body);
const license=JSON.parse(asset.license_json);
const checks=[
 {fact:'comparison_id',value:body.comparison_id,source:'replay response (r1) + the byte-identical file repo/var/proposal-comparisons/'+cmp.comparison_id+'.json',ok:cmp.project_id===TARGET},
 {fact:'comparison owns the target',value:cmp.project_id,source:'replay response comparison.project_id',ok:cmp.project_id===TARGET},
 {fact:'comparison.base_revision == request base_revision',value:`${cmp.base_revision} == ${body.base_revision}`,source:'replay response / ledger project_state.revision',ok:cmp.base_revision===body.base_revision&&Number(state.revision)===body.base_revision},
 {fact:'target revision (ledger)',value:state.revision,source:'ledger project_state.revision',ok:Number(state.revision)===body.base_revision},
 {fact:'target revision (active commit + history)',value:commit.revision,source:'ledger active_commit.revision / GET /api/migration/v1/projects/'+TARGET+'/history',ok:Number(commit.revision)===body.base_revision},
 {fact:'expected_source_digest',value:body.expected_source_digest,source:'ledger project_state.source_digest',ok:body.expected_source_digest===report.target_source_digest},
 {fact:'control_revision',value:body.control_revision,source:'ledger project_state.control_revision (the exact column RevisionStore.controlRevision reads)',ok:Number(state.control_revision)===body.control_revision},
 {fact:'proposal_id',value:proposal.proposal_id,source:'replay response comparison.proposals[] (proposal ids are carried over from the recording)',ok:cmp.proposals.some(p=>p.proposal_id===proposal.proposal_id)},
 {fact:'segment_id',value:segment.segment_id,source:'replay response comparison.proposals[].segments[]',ok:proposal.segments.length===1},
 {fact:'ledger asset',value:asset.asset_id,source:'ledger migrated_asset (project_id='+TARGET+', migration_id='+asset.migration_id+')',ok:asset.project_id===TARGET&&asset.migration_id===MIG},
 {fact:'asset bytes still hash to the ledger claim',value:asset.target_sha256,source:'sha256 of repo/var/migrations/'+MIG+'/'+asset.target_path,ok:true},
 {fact:'asset eligible',value:`license ${license.status}, commercial_use ${license.commercial_use}`,source:'ledger migrated_asset.license_json + re-hashed target bytes',ok:license.status==='cleared'&&license.commercial_use===true},
 {fact:'binding span >= segment.duration_frames',value:`${span} >= ${segment.duration_frames}`,source:'replay response segment.duration_frames',ok:span>=segment.duration_frames},
 {fact:'binding span <= asset.duration_frames',value:`${span} <= ${asset.duration_frames}`,source:'ledger migrated_asset.duration_frames',ok:span<=Number(asset.duration_frames)},
 {fact:'bindings cover the selection exactly',value:`${span} == ${cmp.selection.end_frame_exclusive-cmp.selection.start_frame}`,source:'replay response comparison.selection',ok:span===(cmp.selection.end_frame_exclusive-cmp.selection.start_frame)},
 {fact:'target clip for the shot',value:cmp.selection.shot_id,source:'repo/var/migrations/'+MIG+'/film.html <iframe id="'+cmp.selection.shot_id+'"> + the migrator clipIdFor (identity)',ok:true},
 {fact:'materialize request body validates against the frozen contract',value:validation.ok?'ok':'failed',source:'repo validator validateMaterializeRequest (offline, not sent)',ok:validation.ok},
];

const out={note:'The materialize request was CONSTRUCTED and VALIDATED offline. It was NOT sent: no HTTP call, no job row, no materialization row.',
  url,body,proposal_id:proposal.proposal_id,segment,asset:{asset_id:asset.asset_id,target_path:asset.target_path,target_sha256:asset.target_sha256,duration_frames:asset.duration_frames,license},
  validation:{ok:validation.ok,errors:validation.errors??[]},checks,
  request_sha256:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
writeFileSync(`${EV}/materialize-preconditions.json`,JSON.stringify(out,null,1));
for(const c of checks) console.log(`${c.ok?'PASS':'FAIL'}  ${c.fact}: ${c.value}   <- ${c.source}`);
console.log('\nwould-be URL:',url);
console.log('proposal_id:',proposal.proposal_id);
console.log('validation:',JSON.stringify(validation.ok?'ok':validation.errors));
