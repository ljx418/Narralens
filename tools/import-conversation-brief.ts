/** Fixed NL-002 entry. Owned preparation only unless --runtime explicitly connects an existing Host. */
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MAX_CONVERSATION_BYTES,saveConversationPreparation,importPreparedConversation,type ConversationMode} from '../src/host/creative/conversation-brief-import.js';
import {createHostApplicationPorts} from '../src/mcp/host-application-ports.js';
import {runtimeRoot,readRuntimeConnection} from '../src/host/agent-driven/owned-runtime.js';

export async function runConversationImport(args:readonly string[]){
 if(args.length%2)throw Error('EXPECTED_FLAG_VALUE_PAIRS');
 const flags=new Map<string,string>();
 for(let i=0;i<args.length;i+=2){
  const key=args[i]!,value=args[i+1]!;
  if(!['--input','--store','--mode','--runtime'].includes(key)||flags.has(key)||!value)throw Error('INVALID_IMPORT_ARGUMENTS');
  flags.set(key,value);
 }
 const input=flags.get('--input'),store=flags.get('--store');if(!input||!store)throw Error('INPUT_AND_STORE_REQUIRED');
 if((await stat(input)).size>MAX_CONVERSATION_BYTES)throw Error('INPUT_TOO_LARGE');
 const saved=await saveConversationPreparation(await readFile(input),store,(flags.get('--mode')??'undecided') as ConversationMode);
 const runtime=flags.get('--runtime');
 if(!runtime||!saved.prepared.intake_request)return {state:saved.prepared.intake_request?'PREPARED_ONLY':'WAITING_INPUT',...saved,host_called:false};
 const root=runtimeRoot(runtime),connection=readRuntimeConnection(root);if(!connection)throw Error('INSTANCE_NOT_READY');
 const ports=createHostApplicationPorts({baseUrl:connection.origin,headers:()=>{
  const current=readRuntimeConnection(root);
  if(!current||current.instance_id!==connection.instance_id||current.generation!==connection.generation||current.origin!==connection.origin)throw Error('RECONNECT_REPLACED_INSTANCE');
  return {Authorization:'Bearer '+current.token};
 }});
 return {...saved,...await importPreparedConversation(saved.prepared,ports),host_called:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 void runConversationImport(process.argv.slice(2)).then(result=>process.stdout.write(JSON.stringify(result,null,2)+'\n')).catch(error=>{
  const code=error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'CONVERSATION_IMPORT_FAILED';
  process.stderr.write(code+'\n');process.exitCode=1;
 });
}
