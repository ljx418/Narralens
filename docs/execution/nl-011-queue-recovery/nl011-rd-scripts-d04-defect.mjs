import {readFileSync,writeFileSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-d`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const {canonicalJson}=await import(`${PREP}/repo/src/host/engine/source-digest-v1.ts`);
const comparison=JSON.parse(readFileSync(`${PREP}/repo/var/proposal-comparisons/${facts.chosen_comparison.file}`,'utf8'));

const nonInteger=[];
const walk=(value,path)=>{
  if(typeof value==='number'){if(!Number.isSafeInteger(value))nonInteger.push({path,value});return;}
  if(value&&typeof value==='object'){for(const [k,v] of Object.entries(value))walk(v,path?`${path}.${k}`:k);}
};
walk(comparison,'');

const out={at:new Date().toISOString(),
  comparison_file:facts.chosen_comparison.file,
  comparison_id:comparison.comparison_id,
  production_call_site:'src/host/materialize/materialize-service.ts:242  comparisonSha256: canonicalJson(input.comparison),',
  non_integer_numbers_in_comparison:nonInteger};
try{
  canonicalJson(comparison);
  out.canonical_json_threw=false;
}catch(error){
  out.canonical_json_threw=true;
  out.error_name=error?.constructor?.name;
  out.error_message=error?.message;
  out.stack_head=String(error?.stack??'').split('\n').slice(0,4);
}
const schema=JSON.parse(readFileSync('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/contracts/proposal-comparison.schema.json','utf8'));
out.contract_allows_total_cost_usd=schema.properties.generation_audit.properties.total_cost_usd;
out.canonical_json_rule='src/host/engine/source-digest-v1.ts:101-104  a number that is not a safe integer throws CANONICAL_NON_INTEGER';
writeFileSync(`${EV}/defect-comparison-digest.json`,JSON.stringify(out,null,1));
console.log(JSON.stringify(out,null,1));
