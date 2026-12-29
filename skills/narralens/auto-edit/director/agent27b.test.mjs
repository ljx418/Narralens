// Real evidence for the local 27B director model. Nothing here is simulated or assumed.
// Usage: node agent27b.test.mjs [--metadata-only]
// The metadata phase reads the GGUF header only. The inference phase really loads the
// model through agent.mjs and fails loudly when it cannot; it never reports a fake pass.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {openSync,readSync,closeSync,statSync,existsSync} from 'node:fs'
import {readdirSync} from 'node:fs'
import {dirname,join,basename} from 'node:path'
import {fileURLToPath} from 'node:url'

const here=dirname(fileURLToPath(import.meta.url))
const MODEL=process.env.NARRALENS_27B_GGUF
  || '/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/qwen3.8/Huihui-Qwen3.8-27B-abliterated-Q4_K.gguf'
const METADATA_ONLY=process.argv.includes('--metadata-only')
const TIMEOUT_MS=Number(process.env.NARRALENS_27B_TIMEOUT_MS||900000)
// Private output stays out of the log unless it is explicitly requested.
const SHOW_ANSWER=process.env.NARRALENS_27B_SHOW_ANSWER==='1'

const FIXED={0:['f32',4],1:['f16',2],2:['q4_0',1],3:['q4_1',1],7:['q8_0',1],8:['q5_0',1],9:['q5_1',1],
  10:['q2_k',1],11:['q3_k_s',1],12:['q3_k_m',1],13:['q3_k_l',1],14:['q4_k_s',1],15:['q4_k_m',1],
  16:['q5_k_s',1],17:['q5_k_m',1],18:['q6_k',1],19:['iq2_xxs',1],20:['iq2_xs',1],21:['q2_k_s',1],
  22:['iq3_xs',1],23:['iq3_xxs',1],24:['iq1_s',1],25:['iq4_nl',1],26:['iq3_s',1],27:['iq2_s',1],
  28:['iq4_xs',1],29:['iq1_m',1],30:['bf16',2]}

function readGguf(file){
  const fd=openSync(file,'r')
  try{
    let pos=0
    const size=statSync(file).size
    let base=-1, buffer=Buffer.alloc(0)
    const read=n=>{
      if(pos+n>size)throw new Error('GGUF header is truncated')
      if(!Number.isSafeInteger(n)||n>16777216)throw new Error('invalid field size')
      if(base<0 || pos+n>base+buffer.length){
        base=pos
        buffer=Buffer.alloc(Math.min(size-base,Math.max(n,262144)))
        if(readSync(fd,buffer,0,buffer.length,pos)!==buffer.length)throw new Error('short read')
      }
      const b=buffer.subarray(pos-base,pos-base+n)
      pos+=n
      return b
    }
    const u32=()=>read(4).readUInt32LE(0)
    const u64=()=>Number(read(8).readBigUInt64LE(0))
    const str=()=>read(u64()).toString('utf8')
    const value=type=>{
      switch(type){
        case 0:return read(1).readUInt8(0)
        case 1:return read(1).readInt8(0)
        case 2:return read(2).readUInt16LE(0)
        case 3:return read(2).readInt16LE(0)
        case 4:return read(4).readUInt32LE(0)
        case 5:return read(4).readInt32LE(0)
        case 6:return read(4).readFloatLE(0)
        case 7:return read(1).readUInt8(0)!==0
        case 8:return str()
        case 10:return Number(read(8).readBigUInt64LE(0))
        case 11:return Number(read(8).readBigInt64LE(0))
        case 12:return read(8).readDoubleLE(0)
        case 9:{
          const element=u32()
          const count=u64()
          if(element===8){
            const sample=[]
            for(let i=0;i<count;i++){const s=str();if(sample.length<4)sample.push(s)}
            return {array:'string',count,sample}
          }
          const width=FIXED[element]?FIXED[element][1]:null
          if(width!==null){pos+=count*width;return {array:FIXED[element][0],count}}
          const sample=[]
          for(let i=0;i<count;i++){const v=value(element);if(sample.length<4)sample.push(v)}
          return {array:'nested',count,sample}
        }
        default:throw new Error('unknown GGUF value type '+type)
      }
    }
    const magic=read(4).toString('latin1')
    if(magic!=='GGUF')throw new Error('not a GGUF file')
    const version=u32()
    const tensors=u64()
    const count=u64()
    const meta={}
    for(let i=0;i<count;i++){
      const key=str()
      meta[key]=value(u32())
    }
    return {version,tensors,count,meta,headerBytes:pos,size}
  }finally{closeSync(fd)}
}

function summary(info){
  const m=info.meta
  const arch=m['general.architecture']??null
  const fileType=m['general.file_type']??null
  return {
    architecture:arch,
    name:m['general.name']??null,
    fileType,
    quantization:fileType===null?null:(FIXED[fileType]?FIXED[fileType][0]:'unknown'),
    quantizationVersion:m['general.quantization_version']??null,
    sizeLabel:m['general.size_label']??null,
    license:m['general.license']??null,
    licenseLink:m['general.license.link']??null,
    contextLength:arch?m[arch+'.context_length']??null:null,
    blockCount:arch?m[arch+'.block_count']??null:null,
    embeddingLength:arch?m[arch+'.embedding_length']??null:null,
    headCount:arch?m[arch+'.head_count']??null:null,
    tokenizerModel:m['tokenizer.ggml.model']??null,
    tensorCount:info.tensors,
    metadataKeys:info.count,
    headerBytes:info.headerBytes,
    fileBytes:info.size,
    version:info.version,
  }
}

function check(ok,message){
  if(!ok)throw new Error(message)
}

function localCard(){
  // A model card next to the file is the only local licence evidence we may read.
  const dir=dirname(MODEL)
  return readdirSync(dir).filter(n=>/readme|licen[cs]e|model.?card/i.test(n))
}

function metadataPhase(){
  check(existsSync(MODEL),'model file is missing: '+MODEL)
  const info=readGguf(MODEL)
  const s=summary(info)
  console.log('metadata '+JSON.stringify(s))
  console.log('localCardFiles '+JSON.stringify(localCard()))
  check(s.version===3,'unexpected GGUF version '+s.version)
  check(typeof s.architecture==='string'&&s.architecture.length>0,'no architecture in metadata')
  check(Number.isFinite(s.fileType),'no general.file_type in metadata')
  check(Number.isFinite(s.contextLength)&&s.contextLength>0,'no context length in metadata')
  check(s.tensorCount>0,'no tensors declared')
  // The licence is reported exactly as stored; absence is a fact, not a pass.
  console.log('license '+JSON.stringify({value:s.license,link:s.licenseLink,
    present:typeof s.license==='string'&&s.license.length>0}))
  return s
}

function inferencePhase(meta){
  const requests=[
    {mode:'food',brief:'合成测试片段，不含私人素材',history:[],
     scope:{selection:'synthetic clip 0s-3s',source:'lavfi'},
     text:'这段素材里能确认发生了什么？只说你有依据的。',idea:false},
    {mode:'food',brief:'合成测试片段，不含私人素材',history:[['用户','只保留能确认的部分']],
     scope:{selection:'synthetic clip 0s-3s',source:'lavfi'},
     text:'给一句中文剪辑建议和一个追问。',idea:false},
  ]
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[join(here,'agent.mjs')],{
      env:{...process.env,NARRALENS_GGUF:MODEL},
      stdio:['pipe','pipe','pipe'],
    })
    const out=[];const err=[]
    let buffer=''
    const lastPhase=()=>err.at(-1)?.trim()||'none'
    const timer=setTimeout(()=>{
      child.kill('SIGKILL')
      // A timeout without the child diagnostics cannot say where the run stopped.
      console.log('timeoutDiagnosis '+JSON.stringify({timeoutMs:TIMEOUT_MS,replies:out.length,lastPhase:lastPhase()}))
      console.log('agentStderrTail '+err.join('').slice(-2000))
      reject(new Error('agent timed out after '+TIMEOUT_MS+' ms, last phase '+lastPhase()))
    },TIMEOUT_MS)
    child.stdout.on('data',chunk=>{
      buffer+=chunk.toString('utf8')
      let index
      while((index=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,index).trim()
        buffer=buffer.slice(index+1)
        if(line)out.push(JSON.parse(line))
        if(out.length===requests.length){clearTimeout(timer);child.stdin.end()}
      }
    })
    const diagnostics=createInterface({input:child.stderr})
    diagnostics.on('line',line=>{
      if(!/^phase [a-z]+ -?\d+ms(?: [a-z][a-zA-Z0-9]{0,23}=(?:-?\d+|true|false))*$/.test(line))return
      err.push(line+'\n')
      if(err.length>64)err.shift()
      console.log(line)
    })
    child.on('error',e=>{clearTimeout(timer);reject(e)})
    child.on('close',code=>{
      clearTimeout(timer)
      if(out.length<requests.length){
        return reject(new Error('agent produced '+out.length+' of '+requests.length+' replies, exit '+code
          +', stderr tail: '+err.join('').slice(-800)))
      }
      resolve({replies:out,exit:code,stderr:err.join('')})
    })
    for(const r of requests)child.stdin.write(JSON.stringify(r)+'\n')
  })
}

const meta=metadataPhase()
if(METADATA_ONLY){
  console.log('metadata-only run, no inference attempted')
  process.exit(0)
}
const started=Date.now()
const {replies,exit,stderr}=await inferencePhase(meta)
console.log('agentExit '+exit+' wallMs '+(Date.now()-started))
if(stderr.trim())console.log('agentStderrTail '+stderr.slice(-400))
// Load time is reported once, apart from the per-request numbers below.
console.log('load '+JSON.stringify({loadMs:replies[0]?.loadMs??null}))
for(const [i,r] of replies.entries()){
  const shown=SHOW_ANSWER?r:{...r,answer:'<redacted>',answerChars:r.answer?.length??0,
    answerSha256:r.answer?createHash('sha256').update(r.answer).digest('hex').slice(0,16):null}
  console.log('reply'+i+' '+JSON.stringify(shown))
  if(r.error)console.log('agentStderrTail '+stderr.slice(-1200))
  check(!r.error,'agent returned an error')
  check(r.model===basename(MODEL),'agent answered with another model: '+r.model)
  check(typeof r.answer==='string'&&r.answer.length>0,'empty answer')
  check(/[\u4e00-\u9fff]/.test(r.answer),'answer is not Chinese')
  check(Number.isFinite(r.first)&&r.first>0,'no first token latency')
  check(Number.isFinite(r.ms)&&r.ms>=r.first,'no total latency')
  check(r.license===(meta.license??null)||typeof r.license==='string','licence field mismatch')
  check(typeof r.gpu==='string','no gpu report')
  // A requested GPU must really be used; falling back to CPU is never silent here.
  if(process.env.NARRALENS_GPU==='cuda'){
    check(r.gpu==='cuda','GPU was requested but the reply reports '+r.gpu)
    check(Number.isFinite(r.layers)&&r.layers>0,'no layer was offloaded to the GPU: '+r.layers)
  }
  // The loaded engine must agree with the header this test read on its own.
  check(r.metadata?.architecture===meta.architecture,'architecture mismatch: '+JSON.stringify(r.metadata))
  check(r.metadata?.fileType===meta.fileType,'file type mismatch: '+JSON.stringify(r.metadata))
  check(r.metadata?.contextLength===meta.contextLength,'context length mismatch: '+JSON.stringify(r.metadata))
  check((r.metadata?.license??null)===(meta.license??null),'licence mismatch: '+JSON.stringify(r.metadata))
  // Load time, context time and cold or warm inference stay separate records.
  check(Number.isFinite(r.loadMs)&&r.loadMs>0,'no measured load time')
  check(r.loadMs===replies[0].loadMs,'load time differs between replies')
  check(Number.isFinite(r.contextMs)&&r.contextMs>=0,'no context time')
  check(r.warm===(i>0),'cold and warm replies are not recorded separately: '+r.warm)
  check(r.grounding?.ok===true,'answer asserts what the evidence does not carry: '+JSON.stringify(r.grounding))
  // A guard fallback is a deterministic answer and must never pass as model inference.
  check(r.source==='model'||r.source==='model-repaired','reply is not a model answer: '+r.source)
  check(r.grounding?.fallback===false,'guard fallback must never pass as a model answer')
  check(Number.isFinite(r.phases?.loadMs)&&r.phases.loadMs>0,'no phase load time')
  check(r.phases.loadMs===replies[0].phases.loadMs,'phase load time differs between replies')
  check(Number.isFinite(r.phases?.contextMs)&&r.phases.contextMs>=0,'no phase context time')
  check(Number.isFinite(r.phases?.firstMs)&&r.phases.firstMs>0,'no phase first token time')
  check(Number.isFinite(r.phases?.inferenceMs)&&r.phases.inferenceMs>=r.phases.firstMs,'no phase inference time')
  check(Number.isFinite(r.phases?.endMs)&&r.phases.endMs>=0,'no phase end time')
  console.log('measured'+i+' '+JSON.stringify({first:r.first,ms:r.ms,contextMs:r.contextMs,gpu:r.gpu,
    layers:r.layers,calls:r.calls,warm:r.warm===true,source:r.source,phases:r.phases,grounding:r.grounding}))
}
console.log('27B inference verified against the real model file')
