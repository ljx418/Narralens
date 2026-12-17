// Source-only, no Host mutation. Verify a one-scene change across fresh node processes.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {canonicalDraftJson} from '../../../src/host/render/native-draft-plan.ts';
import {checkExplainerScenes,compileExplainerScene,explainerSourceSidecar} from '../../../src/host/render/explainer-scene-compiler.ts';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.ts';
const [dir,action]=process.argv.slice(2),r=resolve(dir),src=join(r,'source'),delta=join(r,'color-check');
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
const read=(n:string)=>readFileSync(join(src,n),'utf8');
const original=read('draft-plan.json');
const draft=JSON.parse(readFileSync(join(r,'draft.json'),'utf8'));
assert.equal(sha(canonicalDraftJson(JSON.parse(original))),draft.plan_digest);
const plan=JSON.parse(action==='edit'?original:readFileSync(join(delta,action==='verify'?'undo.json':'edited.json'),'utf8'));
const b=plan.storyboard,art=b.explainer_scenes[0].layers[0].primitives[0];
function change(before:string,after:string){
 assert(art.svg.includes(before)&&!art.svg.includes(after));
 art.svg=art.svg.replaceAll(before,after);art.output_sha256=sha(art.svg);
}
if(action==='edit'){
 mkdirSync(delta,{mode:0o700});
 change('#ffcc77','#ffac74');
 writeFileSync(join(delta,'edited.json'),canonicalDraftJson(plan)+'\n');
}else if(action==='undo'){
 change('#ffac74','#ffcc77');writeFileSync(join(delta,'undo.json'),canonicalDraftJson(plan)+'\n');
}else assert(['verify','reopen'].includes(action));
validateAgentDefinition('Storyboard',b);checkExplainerScenes(b);
const changed=[];
for(const scene of b.explainer_scenes){
 const n=b.shots.findIndex(s=>s.shot_id===scene.shot_id)+1;
 const name=String(n).padStart(3,'0')+'.html',page=compileExplainerScene(scene,1920,1080);
 if(page!==read('scenes/'+name)){
  changed.push(name);
  if(action==='edit')writeFileSync(join(delta,name),page);
  else assert.equal(page,readFileSync(join(delta,name),'utf8'));
 }
}
const same=action==='undo'||action==='verify';
assert.deepEqual(changed,same?[]:['003.html']);
if(same){
 assert.equal(canonicalDraftJson(plan)+'\n',original);
 assert.equal(explainerSourceSidecar(b),read('scenes/explainer-sources.json'));
}else{
 const baseline=JSON.parse(original);
 baseline.storyboard.explainer_scenes[0]=b.explainer_scenes[0];
 assert.deepEqual(plan,baseline);
}
console.log(JSON.stringify({action,changed,plan:sha(canonicalDraftJson(plan)),source:draft.plan_digest}));
