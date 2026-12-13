import {it,expect} from 'vitest';import {readFile} from 'node:fs/promises';
import {MemoryProductRepository} from './support/memory-repository.js';
import {assertResearchInputBinding,assertResearchTaskRefs} from '../../../src/host/creative/research-inputs.js';
import {prepareConversationBrief,parseConversationBrief} from '../../../src/host/creative/conversation-brief-import.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import type {ResearchInputs,ResearchBrief,Script,Storyboard} from '../../../src/contracts/agent-driven-types.js';
import {sceneFixture} from '../media/explainer-fixtures.js';
async function fixture(adapt?:(name:string,board:Storyboard)=>void){
 const repo=new MemoryProductRepository();const source='/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/narralens-chat-summary/example-ready.json';
 const brief=prepareConversationBrief(parseConversationBrief(await readFile(source)),'chaptered_research').intake_request!.brief as ResearchBrief;
 brief.local_asset_ids=['sample-audio','first-audio','full-audio'];brief.narration_asset_id='full-audio';
 const paras=[1,2,3].map(i=>({paragraph_id:'p'+i,text:'段落'+i}));const shots=paras.map((p,i)=>({shot_id:'s'+i,paragraph_id:p.paragraph_id,asset_id:null,duration_frames:30,caption:p.text,concept_text:p.text}));
 const roles={} as Pick<ResearchInputs,'sample'|'first_chapter'|'chapters'>;
 for(const [name,count,audio]of [['sample',1,'sample-audio'],['first_chapter',2,'first-audio'],['chapters',3,'full-audio']] as const){
  const script:Script={kind:'script',paragraphs:paras.slice(0,count)},board:Storyboard={kind:'storyboard',fps:30,shots:shots.slice(0,count)};
  adapt?.(name,board);
  const script_ref={id:name+'-script',version:1,sha256:canonicalDigest(script)},storyboard_ref={id:name+'-board',version:1,sha256:canonicalDigest(board)};
  await repo.transaction(tx=>{for(const [ref,doc]of [[script_ref,script],[storyboard_ref,board]] as const)tx.put('artifact_version',{project_id:'project-1',artifact_id:ref.id,version:1},{project_id:'project-1',artifact_id:ref.id,version:1,kind:doc.kind,schema_version:1,input_digest:'a'.repeat(64),content_digest:ref.sha256,content_json:doc,input_refs_json:[],created_at:'2026-12-02'});});
  roles[name]={script_ref,storyboard_ref,narration_asset_id:audio};
 }
 const inputs:ResearchInputs={...roles,first_chapter_paragraph_ids:['p1','p2']};const refs=Object.values(roles).flatMap(r=>[r.script_ref,r.storyboard_ref]);return {repo,brief,inputs,refs};
}
it('binds actual immutable artifacts into prefix sample/first-chapter/full roles',async()=>{
 const f=await fixture();await expect(f.repo.transaction(tx=>assertResearchInputBinding(tx,'project-1',f.brief,f.inputs,f.refs))).resolves.toBeUndefined();
 expect(()=>assertResearchTaskRefs(f.inputs.first_chapter,[f.inputs.first_chapter.script_ref,f.inputs.first_chapter.storyboard_ref])).not.toThrow();
});
function withScenes(name:string,board:Storyboard){
 board.explainer_scenes=board.shots.map((shot,index)=>({...sceneFixture(shot.shot_id,shot.paragraph_id),timing_binding:{
  narration_sha256:canonicalDigest(name+'-audio'),subtitle_cues_sha256:canonicalDigest(name+'-cues'),shot_start_frame:index*30,
 }}));
}
it('allows stage-derived narration/cue hashes while retaining identical visual meaning and timing',async()=>{
 const f=await fixture(withScenes);
 await expect(f.repo.transaction(tx=>assertResearchInputBinding(tx,'project-1',f.brief,f.inputs,f.refs))).resolves.toBeUndefined();
});
it.each(['missing','extra','claim','source','layer','reveal','shot-start','binding-presence','reorder'])(
 'refuses a visually divergent first chapter (%s) despite matching script, shots and cues',async mutation=>{
 const f=await fixture((name,board)=>{
  withScenes(name,board);if(name!=='first_chapter')return;
  const scenes=board.explainer_scenes!,scene=scenes[0]!;
  if(mutation==='missing')scenes.shift();
  if(mutation==='extra'){const extra=structuredClone(scene);extra.scene_id='extra-scene';scenes.push(extra);}
  if(mutation==='claim')scene.claims[0]!.kind='analysis';
  if(mutation==='source')scene.sources[0]!.sha256='b'.repeat(64);
  if(mutation==='layer')scene.layers[0]!.primitives[0]={kind:'rect',x:1000,y:1000,width:50000,height:50000,fill:'#ffffff'};
  if(mutation==='reveal')scene.reveal_steps[0]!.end_frame=29;
  if(mutation==='shot-start')scene.timing_binding!.shot_start_frame=1;
  if(mutation==='binding-presence')delete scene.timing_binding;
  if(mutation==='reorder')scenes.reverse();
 });
 await expect(f.repo.transaction(tx=>assertResearchInputBinding(tx,'project-1',f.brief,f.inputs,f.refs))).rejects.toThrow();
});
it('cannot submit complete film artifacts under the sample or first-chapter task label',async()=>{
 const f=await fixture();for(const role of [f.inputs.sample,f.inputs.first_chapter])expect(()=>assertResearchTaskRefs(role,[f.inputs.chapters.script_ref,f.inputs.chapters.storyboard_ref])).toThrow();
});
it('refuses a whole-film first chapter, a foreign narration asset, extra or substituted immutable refs',async()=>{
 const f=await fixture();
 for(const mutate of [(i:ResearchInputs)=>{i.first_chapter=i.chapters;i.first_chapter_paragraph_ids=['p1','p2','p3'];},(i:ResearchInputs)=>{i.sample.narration_asset_id='foreign-audio';},(i:ResearchInputs)=>{i.sample.script_ref.sha256='0'.repeat(64);}]){
  const inputs=structuredClone(f.inputs);mutate(inputs);
  await expect(f.repo.transaction(tx=>assertResearchInputBinding(tx,'project-1',f.brief,inputs,f.refs))).rejects.toThrow();
 }
 await expect(f.repo.transaction(tx=>assertResearchInputBinding(tx,'project-1',f.brief,f.inputs,[...f.refs,f.refs[0]!]))).rejects.toThrow();
});
