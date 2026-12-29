// One model, independent context per request. Pi can only return a bounded proposal.
import {Agent} from '@earendil-works/pi-agent-core'
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai'
import {getLlama,LlamaChatSession,QwenChatWrapper} from 'node-llama-cpp'
import {createInterface} from 'node:readline'
import {basename} from 'node:path'
import {Type} from 'typebox'
import {statSync} from 'node:fs'
import {createIdleWatchdog,freeVramMiB,preflight,readPressure,waitForVram} from './idle.mjs'
import {SYSTEM_PROMPT,auditAnswer,buildPrompt,errorTag,evidenceText,fallbackAnswer,repairPrompt} from './guard.mjs'
const path=process.env.NARRALENS_GGUF || '/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/qwen3.8/Huihui-Qwen3.8-27B-abliterated-Q4_K.gguf'
const wantsGpu=process.env.NARRALENS_GPU==='cuda'
const modelBytes=statSync(path).size
// Opt-in patience: wait for a genuinely free window instead of losing a short one to start-up.
const waitMs=Math.max(0,Number(process.env.NARRALENS_WAIT_VRAM_MS)||0)
if(wantsGpu&&waitMs>0){
  const waited=await waitForVram({modelBytes,gpu:true,waitMs,log:message=>console.error(message)})
  if(!waited.ok){console.error('refusing to load the model: '+waited.reason);process.exit(1)}
}
const guard=preflight({modelBytes,gpu:wantsGpu,
  freeVramMiB:wantsGpu?freeVramMiB():null,memAvailableBytes:readPressure().memAvailableBytes})
if(!guard.ok){console.error('refusing to load the model: '+guard.reason);process.exit(1)}
const bootedAt=Date.now()
const llama=await getLlama({build:'never',gpu:wantsGpu?'cuda':false,logLevel:process.env.NARRALENS_LOG_LEVEL||'error'})
const engine=await llama.loadModel({modelPath:path})
// Real load time, kept apart from any request timing.
const loadMs=Date.now()-bootedAt
// Report what the loaded file really declares. A missing licence stays null, never a guess.
const info=engine.fileInfo?.metadata??{}
const general=info.general??{}
const arch=general.architecture??null
// GgufMetadata nests architecture keys and keeps dotted licence keys flat.
const archInfo=arch?(info[arch]??{}):{}
const meta={architecture:arch,name:general.name??null,fileType:general.file_type??null,
  contextLength:archInfo.context_length??null,
  license:general.license??null,licenseName:general['license.name']??null,
  licenseLink:general['license.link']??null}
const CONTEXT=Math.max(512,Math.min(Number(process.env.NARRALENS_CONTEXT)||4096,meta.contextLength||4096))
const THREADS=Math.max(1,Number(process.env.NARRALENS_THREADS)||6)
// Diagnostics stay on stderr so the stdout line protocol is unchanged.
console.error('loaded '+basename(path)+' in '+loadMs+' ms, gpu '+llama.gpu+', layers '+engine.gpuLayers+', context '+CONTEXT+', threads '+THREADS)
let served=0
const model={id:basename(path),provider:'local',api:'local',contextWindow:CONTEXT,maxTokens:280,input:['text'],reasoning:false}
const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,total:0,cacheRead:0,cacheWrite:0}}
async function reply(req){
  const start=Date.now()
  const contextStart=Date.now()
  const context=await engine.createContext({contextSize:CONTEXT,threads:THREADS})
  const contextMs=Date.now()-contextStart
  console.error('context ready after '+contextMs+' ms')
  let answer='',first=null,calls=0
  // What the answer asserted beyond the given evidence, and how that was handled.
  const grounding={ok:false,attempts:0,fallback:false,unsupported:[]}
  const tool={name:'review_context',label:'核对范围',description:'Read only current selection',
    parameters:Type.Object({}),execute:async()=>{
      calls++
      return {content:[{type:'text',text:JSON.stringify(req.scope)}],details:{}}
    }}
  const agent=new Agent({initialState:{model,tools:[tool],systemPrompt:SYSTEM_PROMPT},
    streamFn:(_,ctx)=>{
      const stream=createAssistantMessageEventStream()
      const emit=(content,stopReason,errorMessage)=>{
        const m={role:'assistant',api:'local',provider:'local',model:model.id,content,usage,timestamp:Date.now(),stopReason,errorMessage}
        stream.push({type:'start',partial:m})
        stream.push(errorMessage?{type:'error',reason:'error',error:m}:{type:'done',reason:stopReason,message:m})
        stream.end(m)
      }
      if(!calls && ctx.messages.at(-1)?.role!=='toolResult'){
        // Deterministic read before inference. No model-authored side effects.
        emit([{type:'toolCall',name:tool.name,id:'context',arguments:{}}],'toolUse')
      }else{
        try{
          const session=new LlamaChatSession({chatWrapper:new QwenChatWrapper({thoughts:'discourage'}),contextSequence:context.getSequence(),systemPrompt:ctx.systemPrompt})
          const evidence=evidenceText(req)
          const prompt=buildPrompt({mode:req.mode,brief:req.brief,history:req.history,
            scopeText:ctx.messages.at(-1).content[0].text,text:req.text,idea:req.idea})
          session.prompt(prompt,{maxTokens:220,temperature:0.35,onTextChunk:()=>{first??=Date.now()-start}})
            .then(async t=>{
              try{
                let text=t.trim()
                let audit=auditAnswer(text,evidence)
                // What the model itself asserted is kept for the caller even when the
                // delivered answer is repaired or replaced.
                let claimed=audit
                grounding.attempts=1
                if(!audit.ok){
                  // One repair on the same session: no reload, same budget, same evidence.
                  try{
                    const again=await session.prompt(repairPrompt(audit.unsupported),{maxTokens:220,temperature:0.35})
                    const second=again.trim()
                    const secondAudit=auditAnswer(second,evidence)
                    grounding.attempts=2
                    claimed=secondAudit
                    if(second&&secondAudit.ok){text=second;audit=secondAudit}
                  }catch(e){console.error('repair failed: '+errorTag(e))}
                }
                if(!audit.ok){
                  text=fallbackAnswer(req)
                  audit=auditAnswer(text,evidence)
                  grounding.fallback=true
                }
                grounding.ok=audit.ok
                grounding.unsupported=claimed.unsupported
                answer=text
                emit([{type:'text',text:answer}],'stop')
              }catch(e){
                console.error('answer handling failed: '+errorTag(e))
                emit([],'error','inference failed')
              }
            })
            .catch(e=>{console.error('inference failed: '+errorTag(e));emit([],'error','inference failed')})
        }catch(e){
          console.error('session setup failed: '+errorTag(e))
          emit([],'error','inference failed')
        }
      }
      return stream
    }})
  try{
    await agent.prompt(req.text)
    if(!calls || !answer)throw Error('no result')
    const warm=served>0
    served++
    return {gpu:llama.gpu,layers:engine.gpuLayers,answer,model:model.id,license:meta.license,calls,first,
            ms:Date.now()-start,warm,loadMs,contextMs,grounding,metadata:meta}
  }finally{await context.dispose()}
}
const input=createInterface({input:process.stdin})
let idleReason=null
// Idle release: stop taking new lines, let the loop end, then dispose and exit normally.
const watchdog=createIdleWatchdog({onExit:reason=>{idleReason=reason;input.close()}})
watchdog.start()
for await (const line of input){
  watchdog.touch()
  watchdog.begin()
  try{console.log(JSON.stringify(await reply(JSON.parse(line))))}
  catch(e){console.error('request failed: '+errorTag(e));console.log(JSON.stringify({error:errorTag(e)}))}
  finally{watchdog.end()}
}
watchdog.stop()
if(idleReason)console.error('released the model after '+idleReason+' idle')
await llama.dispose()
process.exit(0)
