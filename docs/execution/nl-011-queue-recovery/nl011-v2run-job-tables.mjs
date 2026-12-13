import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync('/tmp/nl011-v2run.iwXHIy/runtime/host.sqlite',{readOnly:true});
const names=db.prepare("select name from sqlite_master where type='table' order by name").all().map(r=>r.name);
console.log('all tables ('+names.length+'):',names.join(', '));
for(const t of names){const c=db.prepare(`select count(*) n from "${t}"`).get().n; if(c>0)console.log('rows',t,c);}
for(const t of names.filter(n=>/job|event/i.test(n))){
 const rows=db.prepare(`select * from "${t}"`).all();
 if(rows.length)console.log('--- '+t+' ---\n'+JSON.stringify(rows,null,1).slice(0,2500));
}
db.close();
