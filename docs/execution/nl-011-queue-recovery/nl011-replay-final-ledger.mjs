import {writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,statSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  counts[t]=db.prepare(`select count(*) n from "${t}"`).get().n;
}
const out={
 counts,
 non_empty:Object.fromEntries(Object.entries(counts).filter(([,n])=>n>0)),
 project_state:db.prepare('select project_id,revision,control_revision,source_digest,updated_at from project_state').all(),
 active_commit:db.prepare('select * from active_commit').all(),
 migration:db.prepare('select migration_id,project_id,target_project_id,state,source_sha256_before,target_source_digest,created_at,updated_at from migration').all(),
 migrated_asset:db.prepare('select project_id,asset_id,migration_id,source_path,target_path,target_sha256,duration_frames from migrated_asset').all(),
 job:db.prepare('select job_id,project_id,kind,state,comparison_id,created_at from job').all(),
 materialization:db.prepare('select count(*) n from materialization').get().n,
 operation_idempotency:db.prepare('select project_id,operation_kind,idempotency_key,request_digest,created_at from operation_idempotency').all(),
};
db.close();
const dir=`${PREP}/repo/var/proposal-comparisons`;
out.comparison_files=readdirSync(dir).sort().map(f=>({file:f,size:statSync(`${dir}/${f}`).size,mtime:statSync(`${dir}/${f}`).mtime.toISOString()}));
writeFileSync(`${EV}/ledger-final.json`,JSON.stringify(out,null,1));
console.log(JSON.stringify(out.non_empty));
console.log('materialization rows:',out.materialization);
console.log('comparison files:',JSON.stringify(out.comparison_files.map(f=>f.file)));
console.log('jobs:',JSON.stringify(out.job));
