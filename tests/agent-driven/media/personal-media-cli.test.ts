import {it,expect} from 'vitest';
import {preparePersonalMedia} from '../../../tools/personal-media.js';
import {personalOutlineDigest} from '../../../src/host/creative/personal-outline-plan.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
it('derives outline and creative-input digests through the existing canonical implementations',async()=>{
 const outline={format:'narralens.personal-outline@1' as const,topic:'新主题',version:1,sections:[{section_id:'one',heading:'概念',narration:'这是旁白。',visual_intent:'实际素材'}]};
 expect(await preparePersonalMedia('outline-digest',outline)).toEqual({outline_sha256:personalOutlineDigest(outline)});
 const closure={intake_id:'i1',intake_version:1,brief_sha256:'a'.repeat(64),questions:[{question_id:'q1',question_version:1,answer:{answer_id:'a1',answer_version:2}}]};
 expect(await preparePersonalMedia('creative-digest',closure)).toEqual({input_digest:canonicalDigest(closure)});
});
it('refuses arbitrary commands and injected permission/signal fields before any preparation side effect',async()=>{
 await expect(preparePersonalMedia('shell',{command:'anything'})).rejects.toThrow('UNSUPPORTED_PREPARATION_OPERATION');
 for(const operation of ['download','narrate','visual'])await expect(preparePersonalMedia(operation,{signal:{},approval_id:'forged'})).rejects.toThrow('INVALID_PREPARATION_INPUT');
 await expect(preparePersonalMedia('creative-digest',{anything:true})).rejects.toThrow();
});

it('plans actual personal noncommercial input through the normal command without granting unknown rights',async()=>{
 const outline={format:'narralens.personal-outline@1' as const,topic:'个人旁白粗剪',version:1,sections:[{section_id:'one',heading:'方法',narration:'一段完整的旁白。',visual_intent:'实际素材与可编辑说明'}]};
 const asset=(asset_id:string,kind:'video'|'audio')=>({project_id:'personal1',asset_id,kind,absolute_path:'/unit-only/'+asset_id,sha256:canonicalDigest(asset_id),bytes:100,duration_frames:1800,mime_type:kind==='video'?'video/mp4':'audio/wav',source:{kind:'owned' as const,label:'unit fixture'},license:{status:'cleared' as const,commercial_use:false,label:'personal noncommercial only'},rights_ref:'unit-rights',recording_origin:null});
 const value={outline,approved_outline_sha256:personalOutlineDigest(outline),narration_segments:[{section_id:'one',text_sha256:(await import('../../../src/host/render/native-draft-plan.js')).digestBytes(outline.sections[0]!.narration),duration_frames:1800}],visuals:[{section_id:'one',shot_id:'shot1',asset_id:'visual',concept_text:''}],narration_asset_id:'voice',assets:[asset('visual','video'),asset('voice','audio')],project_id:'personal1',target_root:'/unit-only/new-stage',protected_roots:['/unit-only/assets']};
 const plan=await preparePersonalMedia('plan',value) as typeof value&{intended_use:string};
 expect(plan.intended_use).toBe('personal_noncommercial');expect(plan.assets.every(a=>a.license.commercial_use===false)).toBe(true);
 for(const status of ['unknown','restricted'])await expect(preparePersonalMedia('plan',{...value,assets:value.assets.map(a=>({...a,license:{...a.license,status}}))})).rejects.toThrow(/rights/);
});
