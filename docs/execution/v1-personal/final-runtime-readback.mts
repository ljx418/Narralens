/** Isolated development media exercise using real stdio MCP + authenticated UI HTTP.
 * UI confirmations here are automation evidence, NEVER creator/human approval.
 * No direct DB access, no author source edits, no bearer/ticket logging. */
import {readFile,writeFile,mkdir,copyFile,constants,rename} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const runtime='/home/administrator/.local/state/narralens-v1-personal-film-001';
const require=createRequire(W+'/package.json');
const {Client}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
const {StdioClientTransport}=await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href);
const {canonicalDigest,styleDigest}=await import(W+'/src/host/creative/digest.ts');
const {requestWorkbenchEntry}=await import(W+'/src/launcher/workbench-entry.ts');
const {validateAgentRouteOutput}=await import(W+'/src/contracts/agent-driven-validator.ts');
const registry=JSON.parse(await readFile(W+'/contracts/agent-driven-a.registry.json','utf8'));
const connection=JSON.parse(await readFile(runtime+'/connection.json','utf8'));
const events:any[]=[];let sequence=0;
const meta=(name:string)=>({idempotency_key:'personal-swap-001-'+name.replaceAll('.','-'),correlation_id:'personal-swap-001-'+name.replaceAll('.','-')});
const save=async()=>{const path=B+'/final-runtime-readback-progress.json',temp=path+'.tmp-'+randomUUID();await writeFile(temp,JSON.stringify({format:'personal-real-media-development@1',runtime,scope:'automated development UI; NOT human approval',events},null,2)+'\n',{flag:'wx'});await rename(temp,path);};
const client=new Client({name:'narralens-personal-development',version:'1.0.0'},{capabilities:{}});
const transport=new StdioClientTransport({command:process.execPath,args:['--import',require.resolve('tsx/esm'),W+'/tools/agent-mcp.ts','--root',runtime],cwd:W,stderr:'pipe',env:{PATH:process.env.PATH!}});
transport.stderr?.on('data',()=>{}); // never log child environment or credentials
async function call(id:string,input:any){const route=registry.routes.find((r:any)=>r.id===id);if(!route?.tool)throw Error('NOT_MCP_TOOL:'+id);
 const result=await client.callTool({name:route.tool,...(input===null?{}:{arguments:input})},undefined,{timeout:120000});
 const value=result.structuredContent;events.push({sequence:++sequence,channel:'real_stdio_mcp',operation:id,isError:result.isError??false,result:value});await save();if(result.isError)throw Error('MCP_'+id+':'+(value as any)?.code);return validateAgentRouteOutput(id,value) as any;}
async function terminal(project:string,job:any){const deadline=Date.now()+3000000;while(Date.now()<deadline){const value=await call('job.read',{project_id:project,job_id:job.job_id});if(['succeeded','failed','cancelled','attention'].includes(value.state)){if(value.state!=='succeeded')throw Error('JOB_'+value.state+':'+job.job_id);return value;}await new Promise(r=>setTimeout(r,2000));}throw Error('JOB_TIMEOUT');}
async function signal(name:string,value:any){await writeFile(B+'/real-swap-001-'+name+'.json',JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
const pause=()=>new Promise(r=>setTimeout(r,1000));
try{
 await client.connect(transport);
 const first=JSON.parse(await readFile(B+'/real-delivery-success-013.json','utf8')),second=JSON.parse(await readFile(B+'/real-swap-delivery-success-001.json','utf8'));
 const records=[];
 for(const [delivery,runId]of [[first,'run-743dc23e-df14-40e8-bf23-d0fb2ba182d8'],[second,'run-27565076-c6fe-428d-88f9-6c7021e4e88e']] as const){
  let run:any;for(const end=Date.now()+60000;Date.now()<end;){run=await call('workflow.run.read',{project_id:delivery.project_id,run_id:runId});if(run.state==='completed')break;await pause();}
  if(run.state!=='completed')throw Error('DELIVERY_READY_BUT_WORKFLOW_NOT_COMPLETED');
  const context=await call('context.read',{project_id:delivery.project_id}),workflow=await call('workflow.read',{project_id:delivery.project_id});if(context.project_revision!==3||context.snapshot_id!==delivery.snapshot_id)throw Error('FINAL_COMMITTED_IDENTITY_MOVED');
  records.push({project_id:delivery.project_id,run,context,workflow});
 }
 const health=await call('health.read',null);await writeFile(B+'/final-runtime-readback.json',JSON.stringify({source_sha:execFileSync('git',['rev-parse','HEAD'],{cwd:W,encoding:'utf8'}).trim(),scope:'normal read-only MCP after actual final delivery; NOT human acceptance',records,health,human:'NOT_RUN'},null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({state:'NORMAL_WORKFLOWS_COMPLETED_AND_SNAPSHOTS_CURRENT',projects:records.map(r=>r.project_id)}));
}catch(error){events.push({failure:String(error)});await save();throw error;}finally{await client.close();}
