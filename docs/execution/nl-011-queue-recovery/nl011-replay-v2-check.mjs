import {readFileSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const origin='http://127.0.0.1:39418';
const TARGET='of_d1-30s_4179b536';
const SRC_CMP='comparison_0fcb7207_d850_48af_9573_74f17bb62be1';
const conn=JSON.parse(readFileSync(`${PREP}/runtime-v2/connection.json`,'utf8'));
const operator=JSON.parse(readFileSync(`${PREP}/runtime-v2/workbench-operator.json`,'utf8'));
const out={origin,probes:[]};

const open=await fetch(origin+'/api/workbench/session/open',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+operator.token,'Content-Type':'application/json'},body:'{}'});
const openBody=await open.json();
const ticket=new URL(openBody.url).hash.replace('#workbench_ticket=','');
const ex=await fetch(origin+'/api/workbench/session/exchange',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})});
const session=await ex.json();
const cookie=(ex.headers.getSetCookie?.[0]??'').split(';')[0];
out.session={open_status:open.status,exchange_status:ex.status,session_ref:session.session_ref,cookie_present:cookie.length>0,csrf_present:typeof session.csrf==='string'&&session.csrf.length>0};
console.log('workbench session open/exchange:',open.status,ex.status,'cookie',cookie.length>0,'csrf',out.session.csrf_present);

const probe=async(name,method,path,headers,body)=>{
  const res=await fetch(`${origin}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const text=await res.text();
  let parsed=null; try{parsed=JSON.parse(text);}catch{}
  out.probes.push({name,method,path,http_status:res.status,body:parsed??text.slice(0,400)});
  console.log(`[${name}] ${method} ${path} -> ${res.status} ${text.slice(0,200)}`);
};

const replayBody={format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:2,idempotency_key:'nl011-round-c-v2-probe-key'};
const bearer={Origin:origin,Authorization:'Bearer '+conn.token};
const cookieH={Origin:origin,Cookie:cookie,'X-Narralens-CSRF':session.csrf};
const both={Origin:origin,Authorization:'Bearer '+conn.token,Cookie:cookie,'X-Narralens-CSRF':session.csrf};

await probe('v2-instance-read','GET','/api/agent/v1/instance',bearer);
await probe('v2-replay-bearer','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,{...bearer,'Content-Type':'application/json'},replayBody);
await probe('v2-replay-workbench-session','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,{...cookieH,'Content-Type':'application/json'},replayBody);
await probe('v2-replay-bearer+session','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,{...both,'Content-Type':'application/json'},replayBody);
await probe('v2-replay-read','GET',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,bearer);
await probe('v2-target-history','GET',`/api/migration/v1/projects/${TARGET}/history`,bearer);

const db=new DatabaseSync(`${PREP}/runtime-v2/host.sqlite`,{readOnly:true});
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  const n=db.prepare(`select count(*) n from "${t}"`).get().n;
  if(n>0) counts[t]=n;
}
out.v2_ledger_non_empty=counts;
console.log('v2 ledger non-empty tables:',JSON.stringify(counts));
db.close();
writeFileSync(`${EV}/v2-check.json`,JSON.stringify(out,null,1));
