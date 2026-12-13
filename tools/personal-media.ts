/** Fixed source-only preparation commands for the personal V1 entry skill.
 * No Host DB, UI credentials, project commit, arbitrary command or approval. */
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {downloadPersonalMedia} from '../src/host/media/personal-download.js';
import {preparePersonalNarration} from '../src/host/media/personal-narration.js';
import {preparePersonalVisual} from '../src/host/media/personal-visual.js';
import {personalOutlineDigest,compilePersonalDraft,compileResearchDraft,type PersonalOutline,type PersonalDraftInput} from '../src/host/creative/personal-outline-plan.js';
import {canonicalDigest} from '../src/host/creative/digest.js';
import {validateAgentDefinition} from '../src/contracts/agent-driven-validator.js';

function exact(value:unknown,allowed:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))throw Error('INVALID_PREPARATION_INPUT');
 return value as Record<string,unknown>;
}
export async function preparePersonalMedia(operation:string,value:unknown,signal?:AbortSignal):Promise<unknown>{
 signal?.throwIfAborted();
 if(operation==='outline-digest')return {outline_sha256:personalOutlineDigest(value as PersonalOutline)};
 if(operation==='creative-digest')return {input_digest:canonicalDigest(validateAgentDefinition('CreativeInputClosure',value))};
 if(operation==='research-plan')return compileResearchDraft(value as PersonalDraftInput);
 if(operation==='plan')return compilePersonalDraft(value as PersonalDraftInput);
 if(operation==='download'){
  exact(value,['url','source_page','credit','rights_evidence_ref','extension','attempt_root']);
  return downloadPersonalMedia({...value as Parameters<typeof downloadPersonalMedia>[0],...(signal?{signal}:{})});
 }
 if(operation==='narrate'){
  exact(value,['outline','approved_outline_sha256','attempt_root']);
  return preparePersonalNarration({...value as Parameters<typeof preparePersonalNarration>[0],...(signal?{signal}:{})});
 }
 if(operation==='visual'){
  exact(value,['source_path','expected_sha256','kind','frame_count','start_seconds','attempt_root','provenance_ref']);
  return preparePersonalVisual({...value as Parameters<typeof preparePersonalVisual>[0],...(signal?{signal}:{})});
 }
 throw Error('UNSUPPORTED_PREPARATION_OPERATION');
}
async function main(){
 const [operation,path,...extra]=process.argv.slice(2);
 if(!operation||!path||extra.length)throw Error('USAGE_PERSONAL_MEDIA_OPERATION_REQUEST_JSON');
 if((await stat(path)).size>128*1024)throw Error('PREPARATION_REQUEST_TOO_LARGE');
 const input=JSON.parse(await readFile(path,'utf8')),controller=new AbortController();
 const stop=()=>controller.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{console.log(JSON.stringify(await preparePersonalMedia(operation,input,controller.signal),null,2));}
 finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))void main().catch(error=>{
 const message=error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'PERSONAL_MEDIA_PREPARATION_FAILED';
 process.stderr.write(message+'\n');process.exitCode=1;
});
