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
const setCookies=typeof ex.headers.getSetCookie==='function'?ex.headers.getSetCookie():[];
const cookie=(setCookies[0]??'').split(';')[0];
out.session={open_status:open.status,exchange_status:ex.status,session_ref:session.session_ref,
  cookie_name:(cookie.split('=')[0]||''),cookie_present:cookie.length>0,csrf_present:typeof session.csrf==='string'&&session.csrf.length>0};
console.log('session:',JSON.stringify(out.session));

const probe=async(name,method,path,headers,body)=>{
  const res=await fetch(`${origin}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const text=await res.text();
  let parsed=null; try{parsed=JSON.parse(text);}catch{}
  out.probes.push({name,method,path,credential:headers.__label??'bearer+origin',http_status:res.status,body:parsed??text.slice(0,400)});
  console.log(`[${name}] ${method} -> ${res.status} ${text.slice(0,220).replace(/\n/g,' ')}`);
};

const replayBody={format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:2,idempotency_key:'nl011-round-c-v2-probe-key-2'};
const bearer={Origin:origin,Authorization:'Bearer '+conn.token,'Content-Type':'application/json'};
const cookieH={Origin:origin,Cookie:cookie,'X-Narralens-CSRF':session.csrf,'Content-Type':'application/json'};
const both={Origin:origin,Authorization:'Bearer '+conn.token,Cookie:cookie,'X-Narralens-CSRF':session.csrf,'Content-Type':'application/json'};
const readB={Origin:origin,Authorization:'Bearer '+conn.token};
const readS={Origin:origin,Cookie:cookie,'X-Narralens-CSRF':session.csrf};

await probe('v2-replay-post-bearer','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,bearer,replayBody);
await probe('v2-replay-post-workbench-session','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,cookieH,replayBody);
await probe('v2-replay-post-bearer+session','POST',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,both,replayBody);
await probe('v2-replay-get-workbench-session','GET',`/api/migration/v1/projects/${TARGET}/comparisons/replay`,readS);
await probe('v2-target-history-workbench-session','GET',`/api/migration/v1/projects/${TARGET}/history`,readS);
await probe('v2-target-history-bearer','GET',`/api/migration/v1/projects/${TARGET}/history`,readB);
await probe('v2-instance-read','GET','/api/agent/v1/instance',readS);

const db=new DatabaseSync(`${PREP}/runtime-v2/host.sqlite`,{readOnly:true});
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  const n=db.prepare(`select count(*) n from "${t}"`).get().n;
  if(n>0) counts[t]=n;
}
out.v2_ledger_non_empty=counts;
console.log('v2 ledger non-empty tables:',JSON.stringify(counts));
db.close();
writeFileSync(`${EV}/v2-check-2.json`,JSON.stringify(out,null,1));
