import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {sceneFixture} from './explainer-fixtures.js';
import {planNativeDraft,canonicalDraftJson,digestBytes} from '../../../src/host/render/native-draft-plan.js';
import type {NativeDraftRequest,NativeDraftAsset} from '../../../src/host/render/assembly-ports.js';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.js';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
function request():NativeDraftRequest{
 const raw='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><path d="M20 20C40 30 60 40 80 50" stroke="#abcdef"/></svg>';
 const scene=sceneFixture();scene.layers[0]!.primitives=[{kind:'svg_group',svg:raw,view_box:'0 0 1920 1080',source_ref:'source1',source_sha256:scene.sources[0]!.sha256,output_sha256:sha(raw),backend:'archify',backend_version:'2.17',license:'MIT',reveal_group_ids:[]}];
 const cues=[{cue_id:'cue1',paragraph_id:'p1',start_frame:1,end_frame:29,text:'实际旁白。'}];
 scene.timing_binding={narration_sha256:sha('actual voice bytes'),shot_start_frame:0,subtitle_cues_sha256:digestBytes(canonicalDraftJson(cues))};
 const audio:NativeDraftAsset={project_id:'project1',asset_id:'voice',absolute_path:'/private/voice.wav',sha256:scene.timing_binding.narration_sha256,bytes:100,duration_frames:30,kind:'audio',mime_type:'audio/wav',source:{kind:'generated',label:'unit diagnostic narration'},license:{status:'cleared',commercial_use:true,label:'unit fixture only'},rights_ref:'rights1',recording_origin:'synthetic'};
 return {project_id:'project1',script:{kind:'script',paragraphs:[{paragraph_id:'p1',text:'实际旁白。'}]},storyboard:{kind:'storyboard',fps:30,shots:[{shot_id:'s1',paragraph_id:'p1',asset_id:null,duration_frames:30,caption:'',concept_text:''}],subtitle_cues:cues,explainer_scenes:[scene]},assets:[audio],narration_asset_id:'voice',target_root:'/private/unused',protected_roots:[],width:1920,height:1080};
}
describe('narration-bound vector motion in the production native plan',()=>{
 it('accepts exact audio bytes, absolute shot start and cue grid',()=>{const r=request();expect(planNativeDraft(r).storyboard.explainer_scenes![0]!.timing_binding).toEqual(r.storyboard.explainer_scenes![0]!.timing_binding);});
 it('rejects a narrated imported vector scene without a timing binding',()=>{const r=request();delete r.storyboard.explainer_scenes![0]!.timing_binding;expect(()=>planNativeDraft(r)).toThrow('requires an audio and cue timing binding');});
 it('rejects replacement audio even when its length and asset id are unchanged',()=>{const r=request();expect(()=>planNativeDraft({...r,assets:[{...r.assets[0]!,sha256:sha('new voice bytes')}]})).toThrow('timing binding is stale');});
 it('rejects a changed valid cue interval against unchanged audio',()=>{const r=request();r.storyboard.subtitle_cues![0]!.start_frame=2;expect(()=>planNativeDraft(r)).toThrow('timing binding is stale');});
 it('rejects a shot shifted later without changing its own duration or audio bytes',()=>{const r=request();r.storyboard.shots.unshift({shot_id:'leading',paragraph_id:'p1',asset_id:null,duration_frames:30,caption:'',concept_text:'leading question'});expect(()=>planNativeDraft({...r,assets:[{...r.assets[0]!,duration_frames:60}]})).toThrow('timing binding is stale');});
 it('allows explicitly reauthoring the motion against a changed cue grid and changes plan digest',()=>{const r=request(),first=planNativeDraft(r).digest;r.storyboard.subtitle_cues![0]!.start_frame=2;r.storyboard.explainer_scenes![0]!.timing_binding!.subtitle_cues_sha256=digestBytes(canonicalDraftJson(r.storyboard.subtitle_cues));expect(planNativeDraft(r).digest).not.toBe(first);});
 it('rejects an audio-bound scene when narration is removed',()=>{const r=request();delete r.storyboard.subtitle_cues;expect(()=>planNativeDraft({...r,assets:[],narration_asset_id:null})).toThrow('timing binding is stale');});
 it('preserves silent imported graphics without inventing an audio binding',()=>{const r=request();delete r.storyboard.subtitle_cues;delete r.storyboard.explainer_scenes![0]!.timing_binding;expect(()=>planNativeDraft({...r,assets:[],narration_asset_id:null})).not.toThrow();});
 it('preserves historical narrated primitive scenes without an imported-vector binding',()=>{const r=request();r.storyboard.explainer_scenes=[sceneFixture()];expect(()=>planNativeDraft(r)).not.toThrow();});
 it.each(['extra','digest','fractional'] as const)('rejects malformed closed binding: %s',kind=>{const scene=request().storyboard.explainer_scenes![0]!,b=scene.timing_binding!;if(kind==='extra')Object.assign(b,{extra:true});if(kind==='digest')b.narration_sha256='not-a-digest';if(kind==='fractional')b.shot_start_frame=.5;expect(()=>validateAgentDefinition('ExplainerScene',scene)).toThrow();});
});
