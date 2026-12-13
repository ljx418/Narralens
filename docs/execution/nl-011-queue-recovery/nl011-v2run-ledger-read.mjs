import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync('/tmp/nl011-v2run.iwXHIy/runtime/host.sqlite',{readOnly:true});
const names=db.prepare("select name from sqlite_master where type='table' order by name").all().map(r=>r.name);
const out={tables:names.length};
for(const t of names){
  const c=db.prepare(`select count(*) n from "${t}"`).get().n;
  if(c>0) out[t]=c;
}
console.log(JSON.stringify(out,null,1));
for(const t of ['migrated_asset','migration','migration_step','engine_binding','project_state','job','job_event']){
  if(!names.includes(t)) continue;
  const rows=db.prepare(`select * from "${t}"`).all();
  console.log('--- '+t+' ('+rows.length+') ---');
  console.log(JSON.stringify(rows,null,1).slice(0,4000));
}
db.close();
