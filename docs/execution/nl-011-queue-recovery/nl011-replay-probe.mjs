import {writeFileSync,readFileSync,readdirSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const origin='http://127.0.0.1:39417';
const token=readFileSync(`${EV}/.session-token`,'utf8').trim();
const headers={Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
const TARGET='of_d1-30s_4179b536';
const SRC_CMP='comparison_0fcb7207_d850_48af_9573_74f17bb62be1';
const CMP_DIR=`${PREP}/repo/var/proposal-comparisons`;
const files=()=>readdirSync(CMP_DIR).sort();

const post=async(name,body)=>{
  const before=files();
  const t0=Date.now();
  const res=await fetch(`${origin}/api/migration/v1/projects/${TARGET}/comparisons/replay`,{method:'POST',headers,body:JSON.stringify(body)});
  const text=await res.text();
  const after=files();
  let parsed=null; try{parsed=JSON.parse(text);}catch{}
  const record={name,request:body,http_status:res.status,elapsed_ms:Date.now()-t0,
    comparison_files_before:before,comparison_files_after:after,
    files_added:after.filter(f=>!before.includes(f)),
    response:parsed??text};
  writeFileSync(`${EV}/replay-${name}.json`,JSON.stringify(record,null,1));
  console.log(`[${name}] HTTP ${res.status} ${res.status<400?'':JSON.stringify(parsed?.error??parsed)}`);
  console.log(`   files added: ${JSON.stringify(record.files_added)}`);
  if(parsed&&parsed.comparison_id) console.log(`   comparison_id=${parsed.comparison_id} replayed=${parsed.replayed} base_revision=${parsed.comparison?.base_revision} selection=${JSON.stringify(parsed.comparison?.selection)} lineage=${JSON.stringify(parsed.lineage)}`);
  return record;
};

const KEY1='nl011-round-c-replay-source-baseline-1';
await post('r1-source-baseline',{format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:2,idempotency_key:KEY1});
await post('r2-same-key-again',{format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:2,idempotency_key:KEY1});
await post('r3-same-key-other-request',{format:'narralens.comparison-replay-request@1.0',source_comparison_id:'comparison_not_a_real_recording',base_revision:2,idempotency_key:KEY1});
await post('r4-wrong-baseline',{format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:99,idempotency_key:'nl011-round-c-replay-wrong-baseline-4'});
await post('r5-target-baseline',{format:'narralens.comparison-replay-request@1.0',source_comparison_id:SRC_CMP,base_revision:1,idempotency_key:'nl011-round-c-replay-target-baseline-5'});
