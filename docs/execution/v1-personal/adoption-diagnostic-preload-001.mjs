// Local, temporary diagnostics. No business writes/approval, no credential logging.
import {appendFileSync} from 'node:fs';
import {CreatedSourcePublisher} from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/host/agent-driven/created-source-publisher.ts';
import {CreatedSourceAdoptionService} from '/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/host/agent-driven/created-source-adoption-service.ts';
const output='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal/adoption-error-diagnostic-001.jsonl';
const safe=e=>({name:e?.name,code:e?.code,message:e?.message,stack:e?.stack,errors:e?.errors?.map(safe)});
for(const [kind,prototype,method]of [['publisher',CreatedSourcePublisher.prototype,'publish'],['adoption',CreatedSourceAdoptionService.prototype,'apply']]){
 const original=prototype[method];prototype[method]=async function(...args){try{return await original.apply(this,args);}catch(e){appendFileSync(output,JSON.stringify({kind,error:safe(e)})+'\n',{mode:0o600});throw e;}};
}
