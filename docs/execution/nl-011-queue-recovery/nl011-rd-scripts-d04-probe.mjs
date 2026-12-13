import {readFileSync} from 'node:fs';
const EV='/tmp/nl011-v2run.iwXHIy/evidence/round-d';
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const {validateMaterializeRequest}=await import('/tmp/nl011-v2run.iwXHIy/repo/src/contracts/validator.ts');
const body=facts.requests.legal_3x100;
try{
  const parsed=validateMaterializeRequest(body);
  console.log('validator ok:',parsed.ok,parsed.ok?'':JSON.stringify(parsed.errors));
}catch(error){
  console.log('validator THREW:',error?.constructor?.name,error?.message);
  console.log(error?.stack?.split('\n').slice(0,8).join('\n'));
}
