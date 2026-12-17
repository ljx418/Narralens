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
const [input,target,mode='review']=process.argv.slice(2);
assert(['review','recut','explain','footage'].includes(mode));
const src=realpathSync(input),root=resolve(target),copy=join(root,'source'),vendor=resolve('vendor/openfilm');
assert.equal(src.split('/').at(-2),'1e6ecae4c80dc2914d87822eb085ed44b13a2807f02fbe4f27009ff8f1b809d3');
assert(!root.startsWith(src));mkdirSync(root,{mode:0o700});
const read=(name:string)=>JSON.parse(readFileSync(join(src,name),'utf8'));
const plan=read('draft-plan.json'),meta=read('prepared-native.json'),board=plan.storyboard;
assert.equal(sha(canonicalDraftJson(plan)),meta.plan_digest);
assert.equal(meta.frame_count,39095);
for(const a of meta.assets){
 assert.equal(a.license.status,'cleared');assert.equal(a.license.commercial_use,false);
 assert.equal(sha(readFileSync(join(src,a.path))),a.sha256);
}
import {unitsScene} from './units.mts';
import {PinnedNativeDraftAssembler} from '../../../src/host/render/native-draft-assembler.ts';
const scenes=board.explainer_scenes;
assert.equal(scenes.length,14);
unitsScene(scenes[0]);
function edit(n:number,from:string,to:string){
 const svg=scenes[n].layers[0].primitives.find(x=>x.svg);
 assert(svg.svg.includes(from),from);svg.svg=svg.svg.replaceAll(from,to);svg.output_sha256=sha(svg.svg);
}
edit(1,'拿到出货量，能判断技术领先吗？','卖得最多，技术就最强吗？');
edit(2,'收入','油钱');edit(2,'承诺','保养');edit(2,'持续投入','养车打比方');
edit(3,'人少了，产出就一定减少吗？','人少了，产出就一定少吗？');
edit(4,'font-size="32"','font-size="38"');edit(4,'font-size="34"','font-size="38"');
edit(4,'每一条代表一个年龄组  ·  等比例显示各组占本国总人口的比重','每条代表一个年龄组，宽度表示该组占本国总人口的比例');
const bars=scenes[5],art=bars.layers[0].primitives[0];
edit(5,'<rect x="1378"','</g><g id="future"><rect x="1378"');
art.reveal_group_ids.splice(2,0,'future');
bars.reveal_steps.splice(3,0,{...bars.reveal_steps[2],group_id:'future',start_frame:64,end_frame:81});
scenes[6].reveal_steps[1].end_frame=480;
edit(7,'利润怎么分','员工能分多少');
edit(8,'新装备的账，不止交付那一天','装备交付后，每年还要花什么钱？');
edit(9,'两条历史路径，先拆成两个问题','借鉴历史，先问哪两个问题？');
edit(10,'坏消息，能走到决策处吗？','项目没做成，钱还会照拨吗？');
edit(11,'方向错了，能及时调头吗？','项目不奏效，谁能叫停？');
edit(12,'两个风险，能代入同一个数字吗？','同样叫风险，冲击会有多大？');
edit(13,'冲击</text>','局部冲击</text>');
if(mode==='explain'||mode==='footage'){
 const {refinePair}=await import('./explain-pair.mts');
 const locked=structuredClone(scenes);
 refinePair(scenes);
 for(const i of [1,11]){
  locked[i].layers=scenes[i].layers;
  locked[i].reveal_steps=scenes[i].reveal_steps;
 }
 assert.deepEqual(scenes,locked);
}
const cues=board.subtitle_cues;
for(const [a,b] of [[4,5],[7,8]]){
 const u=cues[a],v=cues[b],all=u.text+v.text;
 const boundary=u.text.lastIndexOf('，')+1;
 assert(boundary>0);
 const frame=u.start_frame+Math.round((u.end_frame-u.start_frame)*boundary/u.text.length);
 u.text=all.slice(0,boundary);v.text=all.slice(boundary);u.end_frame=v.start_frame=frame;
}
// Split only measured overflows. Preserve all characters and outer timing.
for(const [i,prefix] of [[362,'我们就把这个最容易'],[277,'不是非得选“全面成功”'],[145,'把总人口直接乘一个'],[136,'在嘴边的“生产率”，'],[8,'也不能因为美国技术强，'],[5,'那它在AI和芯片上的优势，']] as const){
 const c=cues[i];assert(c.text.startsWith(prefix));
 const split=c.start_frame+Math.round((c.end_frame-c.start_frame)*prefix.length/c.text.length);
 assert(Math.min(c.end_frame-split,split-c.start_frame)>=30);
 cues.splice(i,1,{...c,text:prefix,end_frame:split},{...c,cue_id:c.cue_id+'-b',text:c.text.slice(prefix.length),start_frame:split});
}
for(const e of scenes)e.timing_binding.subtitle_cues_sha256=sha(canonicalDraftJson(cues));
// Keys are 1-based shot numbers. Reuse only registered, cleared ranges, from their original start.
const swaps={1:57,4:68,5:59,13:115,15:106,16:65,19:2,20:44,22:10,23:58,24:59,25:38,27:69,28:71,29:93,39:103,40:70,43:30,47:14,52:76,54:102,60:6,61:109,64:68,67:44,73:14,79:76,81:59,86:69,87:30,92:10,95:97,100:102,104:38,107:76,113:106,117:58,118:93,119:68,120:10,123:102,124:69,125:65};
// Preserve the frozen offline review by default. Recut uses one
// registered take per substitution, with original audio and timing unchanged.
if(mode!=='review'){Object.assign(swaps,{66:43,78:102,95:84});Reflect.deleteProperty(swaps,'79');}
// Offline footage pass. Keep care scenes 48/51/56 and regional context 53.
if(mode==='footage')Object.assign(swaps,{42:102,45:14,49:71,58:68,59:38,63:3,64:10,65:77,100:62,108:109,109:6,111:103,112:62,113:93,116:31,122:71});
const originals=structuredClone(board.shots);
const used=new Set([plan.narration_asset_id]);
for(const [k,shot] of board.shots.entries()){
 const donor=swaps[k+1];
 if(donor)shot.asset_id=originals[donor-1].asset_id;
 used.add(shot.asset_id);
}
const assets=plan.assets.filter(a=>used.has(a.asset_id)).map(a=>({...a,absolute_path:join(src,meta.assets.find(t=>t.asset_id===a.asset_id).path)}));
validateAgentDefinition('Storyboard',board);checkExplainerScenes(board);
const draft=await new PinnedNativeDraftAssembler(vendor).prepare({...plan,assets,target_root:copy,protected_roots:[src]});
assert.equal(draft.frame_count,39095);
writeFileSync(join(root,'draft.json'),JSON.stringify(draft));
writeFileSync(join(root,'changes.json'),JSON.stringify({baseline:meta.plan_digest,candidate:draft.plan_digest,swaps},null,2));
console.log(draft.plan_digest);
