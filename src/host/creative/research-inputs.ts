/** Immutable input roles, not another timeline: every ref resolves to the existing artifact store. */
import type {Brief,Ref,ResearchInputs,ResearchRunScope,ResearchStageInput,Script,Storyboard} from '../../contracts/agent-driven-types.js';
import type {ProductTransaction} from './product-repository.js';
import {validateAgentDefinition} from '../../contracts/agent-driven-validator.js';
import {canonicalDigest} from './digest.js';
import {ProductError} from './trusted-context.js';
const refuse=()=>new ProductError('INVALID_REQUEST','Research stage inputs do not match the approved first chapter and complete artifacts');
const equal=(a:unknown,b:unknown)=>canonicalDigest(a)===canonicalDigest(b);
export function researchStageInput(scope:ResearchRunScope,stage:string):ResearchStageInput{
 if(!['sample','first_chapter','chapters'].includes(stage))throw new ProductError('CAPABILITY_UNAVAILABLE','This stage does not prepare research source');
 return structuredClone(scope.research_inputs[stage as 'sample'|'first_chapter'|'chapters']);
}
export function assertResearchTaskRefs(stage:ResearchStageInput,refs:readonly Ref[]):void{
 if(refs.length!==2||![stage.script_ref,stage.storyboard_ref].every(ref=>refs.some(value=>equal(ref,value))))throw refuse();
}
export function assertResearchInputBinding(tx:ProductTransaction,project:string,brief:Brief,raw:ResearchInputs,refs:readonly Ref[]):void{
 const inputs=validateAgentDefinition<ResearchInputs>('ResearchInputs',raw);
 if(!('intake_profile' in brief)||inputs.chapters.narration_asset_id!==brief.narration_asset_id)throw refuse();
 const roles=[inputs.sample,inputs.first_chapter,inputs.chapters];
 if(roles.some(role=>!brief.local_asset_ids.includes(role.narration_asset_id)))throw refuse();
 const needed=roles.flatMap(role=>[role.script_ref,role.storyboard_ref]);const keys=new Set(needed.map(canonicalDigest));
 if(refs.length!==keys.size||new Set(refs.map(canonicalDigest)).size!==keys.size||refs.some(ref=>!keys.has(canonicalDigest(ref))))throw refuse();
 const load=<T extends Script|Storyboard>(ref:Ref,kind:T['kind']):T=>{
  const row=tx.get('artifact_version',{project_id:project,artifact_id:ref.id,version:ref.version});
  if(!row||row.kind!==kind||row.content_digest!==ref.sha256||canonicalDigest(row.content_json)!==ref.sha256)throw refuse();
  return validateAgentDefinition<T>(kind==='script'?'Script':'Storyboard',row.content_json);
 };
 const docs=roles.map(role=>({script:load<Script>(role.script_ref,'script'),board:load<Storyboard>(role.storyboard_ref,'storyboard')}));
 const sample=docs[0]!,first=docs[1]!,full=docs[2]!,ids=inputs.first_chapter_paragraph_ids;
 if(!equal(first.script.paragraphs.map(p=>p.paragraph_id),ids)||ids.length>=full.script.paragraphs.length
   ||!equal(first.script.paragraphs,full.script.paragraphs.slice(0,ids.length))
   ||sample.script.paragraphs.length===0||sample.script.paragraphs.length>ids.length
   ||!equal(sample.script.paragraphs,first.script.paragraphs.slice(0,sample.script.paragraphs.length)))throw refuse();
 for(const doc of docs){
  const declared=doc.script.paragraphs.map(p=>p.paragraph_id),used=new Set(doc.board.shots.map(s=>s.paragraph_id));
  if(used.size!==declared.length||declared.some(id=>!used.has(id)))throw refuse();
  const frames=doc.board.shots.reduce((sum,s)=>sum+s.duration_frames,0);
  if(doc.board.subtitle_cues?.some(c=>c.start_frame<0||c.end_frame>frames))throw refuse();
 }
 const subset=(script:Script)=>full.board.shots.filter(s=>script.paragraphs.some(p=>p.paragraph_id===s.paragraph_id));
 if(!equal(first.board.shots,subset(first.script))||!equal(sample.board.shots,subset(sample.script))
   ||!equal(first.board.shots,full.board.shots.slice(0,first.board.shots.length))
   ||!equal(sample.board.shots,first.board.shots.slice(0,sample.board.shots.length)))throw refuse();
 // Independent subtitle cues retain their own cut points. A stage's cues must be
 // precisely the prefix belonging to its script, without shifting another chapter in.
 const cues=(script:Script)=>full.board.subtitle_cues?.filter(c=>script.paragraphs.some(p=>p.paragraph_id===c.paragraph_id));
 if(!equal(first.board.subtitle_cues??null,cues(first.script)??null)||!equal(sample.board.subtitle_cues??null,cues(sample.script)??null))throw refuse();
 // A prefix changes only its narration/cue byte digests. Its visual meaning,
 // reveal timing and absolute shot starts must stay identical to the full film.
 // The assembler independently checks both digests against actual stage bytes.
 const scenes=(board:Storyboard)=>board.explainer_scenes?.map(scene=>{
  const value=structuredClone(scene);
  if(value.timing_binding){
   value.timing_binding.narration_sha256='0'.repeat(64);
   value.timing_binding.subtitle_cues_sha256='0'.repeat(64);
  }
  return value;
 })??[];
 for(const doc of [sample,first]){
  const shots=new Set(doc.board.shots.map(s=>s.shot_id));
  if(!equal(scenes(doc.board),scenes(full.board).filter(scene=>shots.has(scene.shot_id))))throw refuse();
 }
}
