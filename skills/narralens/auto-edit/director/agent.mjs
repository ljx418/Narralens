// One model, independent context per request. Pi can only return a bounded proposal.
import {Agent} from '@earendil-works/pi-agent-core'
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai'
import {getLlama,LlamaChatSession,QwenChatWrapper} from 'node-llama-cpp'
import {createInterface} from 'node:readline'
import {basename} from 'node:path'
import {Type} from 'typebox'
import {createIdleWatchdog} from './idle.mjs'
const path=process.env.NARRALENS_GGUF || '/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/Qwen3.5-4B-Q4_K_M.gguf'
const llama=await getLlama({build:'never',gpu:process.env.NARRALENS_GPU==='cuda'?'cuda':false,logLevel:'error'})
const engine=await llama.loadModel({modelPath:path})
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
let served=0
const model={id:basename(path),provider:'local',api:'local',contextWindow:CONTEXT,maxTokens:280,input:['text'],reasoning:false}
const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,total:0,cacheRead:0,cacheWrite:0}}
async function reply(req){
  const start=Date.now()
  const context=await engine.createContext({contextSize:CONTEXT,threads:THREADS})
  let answer='',first=null,calls=0,detail
  const tool={name:'review_context',label:'核对范围',description:'Read only current selection',
    parameters:Type.Object({}),execute:async()=>{
      calls++
      return {content:[{type:'text',text:JSON.stringify(req.scope)}],details:{}}
    }}
  const agent=new Agent({initialState:{model,tools:[tool],systemPrompt:'你是中文视频编导。只提建议，不能声称看过画面或已执行操作。不要编造经历或数据。'},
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
        const session=new LlamaChatSession({chatWrapper:new QwenChatWrapper({thoughts:'discourage'}),contextSequence:context.getSequence(),systemPrompt:ctx.systemPrompt})
        const focus=({food:'美食或吃播，区分试吃感受、咀嚼现场声和制作细节。',travel:'旅行从见闻与空间关系展开。',walk:'纯漫游保留现场呼吸，不强加冲突。',talking:'口播注意实读和停顿。',script:'脚本围绕人物和场景。',music:'音乐剪辑须有获准音源和实测拍点。'})[req.mode]||''
        const prompt=focus+'创作背景 '+req.brief+'\n最近对话 '+JSON.stringify(req.history)+'\n当前选择 '+ctx.messages.at(-1).content[0].text+'\n用户说 '+req.text+'\n'+(req.idea?'写三句有递进关系的中文视频大纲，开场提问、反例、个人判断。每行一句，不要编号或标签，每句不超过30字。':'给一句具体建议和一个追问，中文80字以内。')
        session.prompt(prompt,{maxTokens:220,temperature:0.35,onTextChunk:()=>{first??=Date.now()-start}})
          .then(t=>{answer=t.trim();emit([{type:'text',text:answer}],'stop')})
          .catch(()=>emit([],'error','inference failed'))
      }
      return stream
    }})
  try{
    await agent.prompt(req.text)
    if(!calls || !answer)throw Error('no result')
    const warm=served>0
    served++
    return {gpu:llama.gpu,layers:engine.gpuLayers,answer,model:model.id,license:meta.license,calls,first,
            ms:Date.now()-start,warm,metadata:meta}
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
  catch(e){console.log(JSON.stringify({error:e.name}))}
  finally{watchdog.end()}
}
watchdog.stop()
if(idleReason)console.error('released the model after '+idleReason+' idle')
await llama.dispose()
process.exit(0)
