// One model, independent context per request. Pi can only return a bounded proposal.
import {Agent} from '@earendil-works/pi-agent-core'
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai'
import {InsufficientMemoryError,getLlama,LlamaChatSession,QwenChatWrapper} from 'node-llama-cpp'
import {createInterface} from 'node:readline'
import {basename} from 'node:path'
import {Type} from 'typebox'
import {statSync} from 'node:fs'
import {createIdleWatchdog,freeVramMiB,preflight,readPressure,waitForVram} from './idle.mjs'
import {discussionShape,DISCUSSION_PROMPT,SYSTEM_PROMPT,NARRATION_PROMPT,auditAnswer,buildPrompt,errorTag,evidenceText,fallbackAnswer,repairPrompt,wantsNarration,narrationLines} from './guard.mjs'

// Observable phases. A diagnostic line can only carry a whitelisted phase name, one elapsed
// number and numeric or boolean fields, so request text and private output cannot reach a log.
export const PHASES=['boot','wait','load','context','first','inference','repair','fallback','end','idle','release']
export const SLOW_PHASE_MS=30000

export async function openContext(engine,options){
  try{return await engine.createContext(options)}
  catch(error){
    const failure=error instanceof InsufficientMemoryError?'context_memory':'context_setup'
    throw Object.assign(new Error('context'),{failure})
  }
}

export function loadReporter(emit){
  let last=-1
  return fraction=>{
    if(!Number.isFinite(fraction)||fraction<=0||fraction>1)return
    const percent=Math.floor(fraction*100)
    if(percent<=last)return
    last=percent
    emit('studio-load '+percent)
  }
}

export function phaseLine(phase,ms,fields={}){
  const name=PHASES.includes(phase)?phase:'other'
  const parts=[]
  for(const [key,value] of Object.entries(fields??{})){
    if(!/^[a-z][a-zA-Z0-9]{0,23}$/.test(key))continue
    if(typeof value==='boolean')parts.push(key+'='+value)
    else if(typeof value==='number'&&Number.isFinite(value))parts.push(key+'='+Math.round(value))
  }
  const elapsed=typeof ms==='number'&&Number.isFinite(ms)?Math.round(ms):-1
  return 'phase '+name+' '+elapsed+'ms'+(parts.length?' '+parts.join(' '):'')
}

// A guard fallback is a deterministic answer and must never be reported as a model answer.
export function answerSource(grounding={}){
  if(grounding?.fallback===true)return 'fallback'
  return (grounding?.attempts??0)>1?'model-repaired':'model'
}

// Budget the requested context while selecting GPU layers. Do not reserve
// a fixed VRAM margin or turn off the runtime's own memory checks.
export function requestedContext(raw){
  const n=Number(raw)
  return Number.isSafeInteger(n)&&n>0?Math.max(512,n):4096
}

export function modelPlacement(cuda,contextSize,path=''){
  if(!cuda)return {}
  const placement={gpuLayers:{fitContext:{contextSize}}}
  // On WSL, stream weights from mounted Windows volumes instead of
  // faulting a large mapped file while other projects compete for RAM.
  if(process.platform==='linux' && /^\/mnt\/[a-z]\//i.test(path))placement.useMmap=false
  return placement
}

export function startupWait(env){
  // When admission changes during import, reuse this idle process for a
  // bounded wait. Outside the studio, retain immediate refusal by default.
  const raw=env.NARRALENS_WAIT_VRAM_MS ?? (env.NARRALENS_STAGE_EVENTS==='1'?90000:0)
  const ms=Number(raw)
  return Number.isFinite(ms)?Math.max(0,ms):0
}

async function main(){
  const path=process.env.NARRALENS_GGUF || '/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/qwen3.8/Huihui-Qwen3.8-27B-abliterated-Q4_K.gguf'
  const wantsGpu=process.env.NARRALENS_GPU==='cuda'
  const modelBytes=statSync(path).size
  let phase='boot',phaseStart=Date.now()
  const setPhase=next=>{
    phase=next;phaseStart=Date.now()
    if(process.env.NARRALENS_STAGE_EVENTS==='1'&&PHASES.includes(next))console.error('studio-phase '+next)
  }
  // A hung run must say where it hung before the caller kills it.
  const slow=setInterval(()=>console.error(phaseLine(phase,Date.now()-phaseStart,{slow:true})),SLOW_PHASE_MS)
  if(typeof slow.unref==='function')slow.unref()
  // Opt-in patience: wait for a genuinely free window instead of losing a short one to start-up.
  const waitMs=startupWait(process.env)
  if(wantsGpu&&waitMs>0){
    setPhase('wait')
    const waited=await waitForVram({modelBytes,gpu:true,waitMs,stableMs:Math.min(6000,Math.floor(waitMs/4)),
      log:()=>console.error(phaseLine('wait',Date.now()-phaseStart,{polled:true}))})
    if(!waited.ok){console.error('refusing to load the model: '+waited.reason);process.exit(75)}
  }
  const guard=preflight({modelBytes,gpu:wantsGpu,
    freeVramMiB:wantsGpu?freeVramMiB():null,memAvailableBytes:readPressure().memAvailableBytes})
  if(!guard.ok){console.error('refusing to load the model: '+guard.reason);process.exit(wantsGpu?75:76)}
  setPhase('load')
  const bootedAt=Date.now()
  const llama=await getLlama({build:'never',gpu:wantsGpu?'cuda':false,logLevel:process.env.NARRALENS_LOG_LEVEL||'error'})
  const onLoadProgress=process.env.NARRALENS_STAGE_EVENTS==='1'?loadReporter(line=>console.error(line)):undefined
  const requested=requestedContext(process.env.NARRALENS_CONTEXT)
  const engine=await llama.loadModel({modelPath:path,onLoadProgress,...modelPlacement(wantsGpu,requested,path)})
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
  const CONTEXT=Math.max(512,Math.min(requested,meta.contextLength||4096))
  const THREADS=Math.max(1,Number(process.env.NARRALENS_THREADS)||6)
  console.error(phaseLine('load',loadMs,{gpuCuda:llama.gpu==='cuda',layers:engine.gpuLayers,
    context:CONTEXT,threads:THREADS}))
  let served=0
  const model={id:basename(path),provider:'local',api:'local',contextWindow:CONTEXT,maxTokens:280,input:['text'],reasoning:false}
  const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,total:0,cacheRead:0,cacheWrite:0}}
  async function reply(req){
    const start=Date.now()
    const request=served+1
    // 只有 idea 观点选题里明确要求续写或改写旁白，才走口语文案这条路。
    const narration=!!req.idea&&wantsNarration(req.text)
    const shape=discussionShape(req)
    const count=narration?narrationLines(req.text):null
    const budget=narration?280:220
    const phases={loadMs,contextMs:null,firstMs:null,inferenceMs:null,repairMs:null,endMs:null,totalMs:null}
    setPhase('context')
    const contextStart=Date.now()
    const context=await openContext(engine,{contextSize:CONTEXT,threads:THREADS})
    phases.contextMs=Date.now()-contextStart
    console.error(phaseLine('context',phases.contextMs,{request}))
    let answer='',first=null,calls=0
    // What the answer asserted beyond the given evidence, and how that was handled.
    const grounding={ok:false,attempts:0,fallback:false,narration,unsupported:[]}
    const tool={name:'review_context',label:'核对范围',description:'Read only current selection',
      parameters:Type.Object({}),execute:async()=>{
        calls++
        return {content:[{type:'text',text:JSON.stringify(req.scope)}],details:{}}
      }}
    const agent=new Agent({initialState:{model,tools:[tool],systemPrompt:shape?DISCUSSION_PROMPT:narration?NARRATION_PROMPT:SYSTEM_PROMPT},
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
            const prompt=buildPrompt({style:req.style,mode:req.mode,brief:req.brief,history:req.history,
              scopeText:ctx.messages.at(-1).content[0].text,text:req.text,idea:req.idea,discussion:req.discussion})
            setPhase('inference')
            session.prompt(prompt,{maxTokens:budget,temperature:0.35,onTextChunk:()=>{
              if(first===null){
                first=Date.now()-start
                phases.firstMs=first
                setPhase('first')
                console.error(phaseLine('first',first,{request}))
                setPhase('inference')
              }
            }})
              .then(async t=>{
                try{
                  phases.inferenceMs=Date.now()-start
                  console.error(phaseLine('inference',phases.inferenceMs,{request}))
                  let text=t.trim()
                  let audit=auditAnswer(text,evidence,{narration,count,shape})
                  // What the model itself asserted is kept for the caller even when the
                  // delivered answer is repaired or replaced.
                  let claimed=audit
                  grounding.attempts=1
                  if(!audit.ok){
                    // One repair on the same session: no reload, same budget, same evidence.
                    setPhase('repair')
                    const repairStart=Date.now()
                    let repaired=false
                    try{
                      const again=await session.prompt(repairPrompt(audit.unsupported,{narration,count,shape}),{maxTokens:budget,temperature:0.35})
                      const second=again.trim()
                      const secondAudit=auditAnswer(second,evidence,{narration,count,shape})
                      grounding.attempts=2
                      claimed=secondAudit
                      repaired=secondAudit.ok&&!!second
                      if(repaired){text=second;audit=secondAudit}
                    }catch(e){console.error('repair failed: '+errorTag(e))}
                    phases.repairMs=Date.now()-repairStart
                    console.error(phaseLine('repair',phases.repairMs,{request,ok:repaired}))
                  }
                  if(!audit.ok){
                    text=fallbackAnswer(req)
                    // 确定性提示不是口语文案，不套形状合同。
                    audit=auditAnswer(text,evidence)
                    grounding.fallback=true
                    setPhase('fallback')
                    console.error(phaseLine('fallback',0,{request,used:true}))
                  }
                  grounding.ok=audit.ok
                  grounding.unsupported=claimed.unsupported
                  answer=text
                  emit([{type:'text',text:answer}],'stop')
                }catch(e){
                  console.error('response handling failed: '+errorTag(e))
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
    let result=null
    try{
      await agent.prompt(req.text)
      if(!calls || !answer)throw Error('no result')
      const warm=served>0
      served++
      result={gpu:llama.gpu,layers:engine.gpuLayers,answer,model:model.id,license:meta.license,calls,first,
              ms:Date.now()-start,warm,loadMs,contextMs:phases.contextMs,grounding,
              source:answerSource(grounding),metadata:meta}
    }finally{
      setPhase('end')
      const endStart=Date.now()
      try{await context.dispose()}finally{
        phases.endMs=Date.now()-endStart
        console.error(phaseLine('end',phases.endMs,{request}))
      }
    }
    phases.totalMs=Date.now()-start
    setPhase('idle')
    return {...result,phases:{...phases}}
  }
  const input=createInterface({input:process.stdin})
  let idleReason=null
  // Idle release: stop taking new lines, let the loop end, then dispose and exit normally.
  const watchdog=createIdleWatchdog({onExit:reason=>{idleReason=reason;input.close()}})
  watchdog.start()
  setPhase('idle')
  for await (const line of input){
    watchdog.touch()
    watchdog.begin()
    let turnNonce
    try{
      const {turnNonce:id,...input}=JSON.parse(line)
      turnNonce=id
      console.log(JSON.stringify({...await reply(input),turnNonce}))
    }
    catch(e){console.error('request failed: '+errorTag(e));console.log(JSON.stringify({error:['context_memory','context_setup'].includes(e?.failure)?e.failure:'request_failed',turnNonce}))}
    finally{watchdog.end()}
    setPhase('idle')
  }
  watchdog.stop()
  if(idleReason)console.error('released the model after '+idleReason+' idle')
  setPhase('release')
  const releaseStart=Date.now()
  await llama.dispose()
  console.error(phaseLine('release',Date.now()-releaseStart))
  clearInterval(slow)
  process.exit(0)
}

if(process.env.NARRALENS_AGENT_IMPORT_ONLY!=='1')await main()
