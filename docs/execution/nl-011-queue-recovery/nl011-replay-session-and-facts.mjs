import {writeFileSync,readFileSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-c`;
const origin='http://127.0.0.1:39417';
const MIG='mig_97c8152eb5304476a4d8d8a11e13e645';
const TARGET='of_d1-30s_4179b536';
const SRC_CMP='comparison_0fcb7207_d850_48af_9573_74f17bb62be1';

const session=await fetch(`${origin}/api/session`,{headers:{Origin:origin}});
const sbody=await session.text();
console.log('session status',session.status);
const token=JSON.parse(sbody).token;
writeFileSync(`${EV}/.session-token`,token);
console.log('session token length',token.length);

const headers={Origin:origin,Authorization:`Bearer ${token}`};
const get=async(name,path)=>{
  const res=await fetch(`${origin}${path}`,{headers});
  const text=await res.text();
  writeFileSync(`${EV}/${name}.json`,text);
  console.log(name,res.status,path,text.length,'bytes');
  return {status:res.status,text};
};
await get('migration-report',`/api/migration/v1/migrations/${MIG}`);
await get('target-history',`/api/migration/v1/projects/${TARGET}/history`);
await get('source-comparison',`/api/proposal-comparisons/${SRC_CMP}`);
await get('source-project','/api/projects/d1-30s');
await get('target-engine',`/api/migration/v1/projects/${TARGET}/engine`);
