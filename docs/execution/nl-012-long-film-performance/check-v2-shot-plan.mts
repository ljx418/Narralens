import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.ts'
import {checkExplainerScenes,compileExplainerScene} from '../../../src/host/render/explainer-scene-compiler.ts'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const board=JSON.parse(readFileSync(process.argv[2],'utf8')).storyboard_template
validateAgentDefinition('Storyboard',board)
checkExplainerScenes(board)
let at=0
for(const shot of board.shots){
 const scene=board.explainer_scenes.find(s=>s.shot_id===shot.shot_id)
 if(scene){
   if(scene.timing_binding)assert.equal(scene.timing_binding.shot_start_frame,at)
   assert(compileExplainerScene(scene,1920,1080).length>100)
 }
 at+=shot.duration_frames
}
assert.equal(at,39095)
const invalid=structuredClone(board)
invalid.explainer_scenes[0].duration_frames++
assert.throws(()=>checkExplainerScenes(invalid))
const over=structuredClone(board)
while(over.shots.length<129) over.shots.push({...over.shots[0],shot_id:'excess'+over.shots.length})
assert.throws(()=>validateAgentDefinition('Storyboard',over))
console.log('validated',board.shots.length,at,board.explainer_scenes.length)
