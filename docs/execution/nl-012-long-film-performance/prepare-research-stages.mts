// Print offline stage inputs. Real registry IDs must replace pending-* before adoption.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.ts'
import {canonicalDraftJson} from '../../../src/host/render/native-draft-plan.ts'
import {checkExplainerScenes} from '../../../src/host/render/explainer-scene-compiler.ts'

const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
const raw=readFileSync(process.argv[2])
const evidence=JSON.parse(readFileSync(new URL('V2_PORT_REPLACEMENTS.json',import.meta.url),'utf8'))
assert.equal(digest(raw),evidence.proof.plan_sha256)
const full=JSON.parse(raw.toString()).storyboard_template
const stages=[]
for(const stage of ['sample','first_chapter','chapters']){
  const base='../nl-005-full-film-continuation/art-rollout-run-01/formal/'
  const load=(kind:string)=>JSON.parse(readFileSync(new URL(base+stage+'-'+kind+'.json',import.meta.url),'utf8'))
  const script=load('script'), old=load('storyboard')
  validateAgentDefinition('Script',script)
  assert.deepEqual(script.paragraphs,JSON.parse(readFileSync(new URL(base+'chapters-script.json',import.meta.url),'utf8')).paragraphs.slice(0,script.paragraphs.length))
  const ids=new Set(script.paragraphs.map(p=>p.paragraph_id))
  const shots=full.shots.filter(s=>ids.has(s.paragraph_id))
  assert.deepEqual(shots,full.shots.slice(0,shots.length))
  const cues=full.subtitle_cues.filter(c=>ids.has(c.paragraph_id))
  assert.deepEqual(cues,old.subtitle_cues)
  const filename=(stage==='chapters'?'full-narration':stage)+'.wav'
  const audio=digest(readFileSync(homedir()+'/.cache/narralens-nl012-v2-shots/'+filename))
  const scenes=full.explainer_scenes.filter(e=>shots.some(s=>s.shot_id===e.shot_id)).map(e=>{
    const previous=old.explainer_scenes.find(x=>x.scene_id===e.scene_id)
    assert.ok(previous)
    assert.deepEqual({...e,timing_binding:previous.timing_binding},previous)
    assert.equal(previous.timing_binding.narration_sha256,audio)
    assert.equal(previous.timing_binding.subtitle_cues_sha256,digest(canonicalDraftJson(cues)))
    assert.equal(previous.timing_binding.shot_start_frame,e.timing_binding.shot_start_frame)
    return previous
  })
  const storyboard={...full,shots,subtitle_cues:cues,explainer_scenes:scenes}
  validateAgentDefinition('Storyboard',storyboard)
  checkExplainerScenes(storyboard)
  const frames=shots.reduce((sum,s)=>sum+s.duration_frames,0)
  assert.equal(frames,old.shots.reduce((sum,s)=>sum+s.duration_frames,0))
  stages.push({stage,filename,audio,frames,script,storyboard})
}
console.log(JSON.stringify({status:'OFFLINE_PENDING_REGISTRATION',stages}))
