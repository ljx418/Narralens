// Offline local-review copy only. Never opens the Host, project DB or original for writing.
import {readFileSync,writeFileSync,cpSync,mkdirSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {canonicalDraftJson} from '../../../src/host/render/native-draft-plan.ts';
import {checkExplainerScenes,compileExplainerScene} from '../../../src/host/render/explainer-scene-compiler.ts';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.ts';
import {NativeRenderer} from '../../../src/host/render/native-renderer.ts';
import {verifyRenderPin} from '../../../src/host/render/upstream-pin.ts';
const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
const [input,target]=process.argv.slice(2);
const src=realpathSync(input),root=resolve(target),copy=join(root,'source'),vendor=resolve('vendor/openfilm');
assert.equal(src.split('/').at(-2),'b7be8252eb156c35eaea665988033ef7b0313e169d1c4148d294e680a6059af1');
assert(!root.startsWith(src));mkdirSync(root,{mode:0o700});
const read=(name:string)=>JSON.parse(readFileSync(join(src,name),'utf8'));
const plan=read('draft-plan.json'),meta=read('prepared-native.json'),board=plan.storyboard;
assert.equal(sha(canonicalDraftJson(plan)),meta.plan_digest);
assert.equal(meta.frame_count,1703);
for(const a of meta.assets){
 assert.equal(a.license.status,'cleared');assert.equal(a.license.commercial_use,false);
 assert.equal(sha(readFileSync(join(src,a.path))),a.sha256);
}
import {unitsScene} from './units.mts';
const scene=board.explainer_scenes[0];unitsScene(scene);
validateAgentDefinition('Storyboard',board);checkExplainerScenes(board);
const page=compileExplainerScene(scene,1920,1080);
assert((await verifyRenderPin(vendor)).ok);
cpSync(src,copy,{recursive:true,errorOnExist:true,force:false});
writeFileSync(join(copy,'scenes/003.html'),page);
const fact=canonicalDraftJson(plan);meta.plan_digest=sha(fact);
writeFileSync(join(copy,'draft-plan.json'),fact+'\n');writeFileSync(join(copy,'prepared-native.json'),canonicalDraftJson(meta)+'\n');
console.log('isolated candidate',meta.plan_digest);
const engine=new NativeRenderer({upstream_root:vendor,on_stderr:s=>process.stderr.write(s)});
const result=await engine.render({project_root:copy,native_entry:'film.html',frame_count:1703,out_path:join(root,'review.mp4'),staging_root:root,upstream_root:vendor,width:1920,height:1080,fps:30,timeout_ms:900000,signal:undefined});
writeFileSync(join(root,'render.json'),JSON.stringify(result,null,2));
