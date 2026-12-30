// No model, no GPU, no child process. Run with: node phases.test.mjs
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const here=dirname(fileURLToPath(import.meta.url))
// Importing the agent must not load a model, reach the GPU or emit any diagnostic.
const written=[]
const originalError=console.error
console.error=(...args)=>{written.push(args.join(' '))}
process.env.NARRALENS_AGENT_IMPORT_ONLY='1'
const agent=await import('./agent.mjs')
console.error=originalError
const {InsufficientMemoryError}=await import('node-llama-cpp')
for(const [cause,failure] of [[new Error('secret'),'context_setup'],[new InsufficientMemoryError('secret'),'context_memory']]){
  await assert.rejects(agent.openContext({createContext:async()=>{throw cause}},{}),
    e=>e.failure===failure&&!e.message.includes('secret'))
}
for(const raw of [undefined, 'bad', 'Infinity', 0, 1.2])assert.equal(agent.requestedContext(raw),4096)
assert.equal(agent.requestedContext('256'),512)
assert.equal(agent.requestedContext('2048'),2048)
assert.deepEqual(agent.modelPlacement(true,2048),{gpuLayers:{fitContext:{contextSize:2048}}})
assert.deepEqual(agent.modelPlacement(false,4096),{})
const updates=[]
const report=agent.loadReporter(line=>updates.push(line))
for(const v of [NaN,0,-1,1.1,'secret',.154,.159,.13,.72,1])report(v)
assert.deepEqual(updates,['studio-load 15','studio-load 72','studio-load 100'])
for(const line of written){
  assert.ok(!/^(phase |refusing to load|released the model|request failed|inference failed|session setup failed|repair failed|response handling failed)/.test(line),
    'importing the agent emitted a runtime diagnostic: '+line)
}
const {PHASES,SLOW_PHASE_MS,phaseLine,answerSource}=agent
for(const name of ['wait','load','context','first','inference','repair','fallback','end','release'])
  assert.ok(PHASES.includes(name),'missing phase '+name)
assert.equal(SLOW_PHASE_MS,30000)

// A phase line carries a whitelisted name, one elapsed number and numeric or boolean fields only.
assert.equal(phaseLine('load',165459,{gpuCuda:true,layers:66}),'phase load 165459ms gpuCuda=true layers=66')
assert.equal(phaseLine('nonsense',10),'phase other 10ms')
assert.equal(phaseLine('load',Number.NaN),'phase load -1ms')
assert.equal(phaseLine('load',5,null),'phase load 5ms')
assert.equal(phaseLine('load',5,{'私密':1}),'phase load 5ms')
{
  const leaky=phaseLine('load',5,{text:'私密内容',answer:'私密内容',req:'私密内容',prompt:'私密内容',
    scope:'私密内容',brief:'私密内容',history:'私密内容',ok:true})
  assert.ok(!leaky.includes('私密内容'),leaky)
  assert.equal(leaky,'phase load 5ms ok=true')
}
assert.equal(phaseLine('slow',30,{slow:true}),'phase other 30ms slow=true')

// A guard fallback is a deterministic answer and is never reported as a model answer.
assert.equal(answerSource({fallback:true,attempts:2}),'fallback')
assert.equal(answerSource({fallback:false,attempts:2}),'model-repaired')
assert.equal(answerSource({fallback:false,attempts:1}),'model')
assert.equal(answerSource({}),'model')
assert.notEqual(answerSource({fallback:true}),'model')
assert.notEqual(answerSource({fallback:true,attempts:1}),'model-repaired')

// Static guards: no diagnostic line may interpolate request or answer text.
const source=readFileSync(join(here,'agent.mjs'),'utf8')
const diagnostics=source.split('\n').filter(line=>line.includes('console.error'))
assert.ok(diagnostics.length>0,'no diagnostic lines found')
for(const line of diagnostics){
  for(const banned of ['req','answer','prompt','text','scope','brief','history']){
    assert.ok(!new RegExp('\\b'+banned+'\\b').test(line),
      'a diagnostic line may leak '+banned+': '+line.trim())
  }
}
// The reply must say where the answer came from and carry the phase timings.
assert.match(source,/source:answerSource\(grounding\)/)
assert.match(source,/phases:\{\.\.\.phases\}/)
assert.match(source,/export function phaseLine/)
assert.match(source,/NARRALENS_AGENT_IMPORT_ONLY/)

// The evidence test must refuse a fallback answer and must diagnose a timeout.
const evidence=readFileSync(join(here,'agent27b.test.mjs'),'utf8')
assert.match(evidence,/fallback===false/)
assert.match(evidence,/source==='model'/)
assert.match(evidence,/timeoutDiagnosis/)
assert.match(evidence,/lastPhase/)
assert.match(evidence,/NARRALENS_27B_SHOW_ANSWER/)


assert.deepEqual(agent.modelPlacement(false,2048,'/mnt/c/model.gguf'),{})
assert.equal(agent.modelPlacement(true,4096,'/models/a.gguf').useMmap,undefined)
if(process.platform==='linux')assert.equal(agent.modelPlacement(true,4096,'/mnt/D/models/a.gguf').useMmap,false)
assert.equal(agent.startupWait({}),0)
assert.equal(agent.startupWait({NARRALENS_STAGE_EVENTS:'1'}),90000)
assert.equal(agent.startupWait({NARRALENS_STAGE_EVENTS:'1',NARRALENS_WAIT_VRAM_MS:'0'}),0)
assert.equal(agent.startupWait({NARRALENS_WAIT_VRAM_MS:'Infinity'}),0)
console.log('phases.test.mjs: all checks passed')
