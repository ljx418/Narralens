import {it,expect} from 'vitest';
import {compilePersonalDraft,compileResearchDraft,personalOutlineDigest,type PersonalDraftInput,type PersonalOutline} from '../../../src/host/creative/personal-outline-plan.js';
import {digestBytes,planNativeDraft} from '../../../src/host/render/native-draft-plan.js';
import {preparePersonalMedia} from '../../../tools/personal-media.js';
/** Pure planning facts; no synthetic diagnostic is described as a recorded user voice. */
function input(frames:number):PersonalDraftInput{
 const sections=Array.from({length:Math.ceil(frames/18000)},(_,i)=>({section_id:'section-'+i,heading:'章节'+i,narration:'第'+i+'段诊断文本。',visual_intent:'原生概念卡'}));
 const outline:PersonalOutline={format:'narralens.personal-outline@1',topic:'工程诊断，不是业务成片',version:1,sections};
 return {outline,approved_outline_sha256:personalOutlineDigest(outline),narration_segments:sections.map((s,i)=>({section_id:s.section_id,text_sha256:digestBytes(s.narration),duration_frames:Math.min(18000,frames-i*18000)})),visuals:sections.map((s,i)=>({shot_id:'shot-'+i,section_id:s.section_id,asset_id:null,concept_text:s.heading})),narration_asset_id:'voice',assets:[{project_id:'research1',asset_id:'voice',kind:'audio',absolute_path:'/unit-only/audio/voice.wav',sha256:digestBytes('voice'),bytes:100,duration_frames:frames,mime_type:'audio/wav',source:{kind:'owned',label:'unit facts only'},license:{status:'cleared',commercial_use:true,label:'unit facts only'},rights_ref:'unit-rights',recording_origin:null}],project_id:'research1',target_root:'/unit-only/stage',protected_roots:['/unit-only/audio']};
}
it('compiles a measured 181 second draft through the research entry while the original short entry still refuses it',async()=>{
 const raw=input(5430);expect(()=>compilePersonalDraft(raw)).toThrow(/60–180/);const native=compileResearchDraft(raw);expect(planNativeDraft(native).totalFrames).toBe(5430);expect(native.intended_use).toBe('personal_noncommercial');
 expect(await preparePersonalMedia('research-plan',raw)).toEqual(native);
});
it('respects the registered upper limit instead of allowing an arbitrary long render',()=>{
 expect(planNativeDraft(compileResearchDraft(input(108000))).totalFrames).toBe(108000);expect(()=>compileResearchDraft(input(108001))).toThrow(/one hour/);
});
it('keeps speech/text/rights checks active and never stretches a short recording to a research budget',()=>{
 const raw=input(5430);const short={...raw,assets:[{...raw.assets[0]!,duration_frames:1800}]};expect(()=>compileResearchDraft(short)).toThrow();
 const base=input(5430);const changed={...base,narration_segments:[{...base.narration_segments[0]!,text_sha256:digestBytes('other text')}]};expect(()=>compileResearchDraft(changed)).toThrow(/different script/);
});
it('plans the 23-minute budget with absolute subtitle cues beyond ten minutes while retaining the short-film refusal',()=>{
 const base=input(41400);let frame=0;const raw={...base,subtitle_cues:base.outline.sections.map((section,i)=>{const start=frame;frame+=base.narration_segments[i]!.duration_frames;return {cue_id:'cue-'+i,paragraph_id:section.section_id,start_frame:start,end_frame:frame,text:section.narration};})};
 expect(planNativeDraft(compileResearchDraft(raw)).totalFrames).toBe(41400);expect(()=>compilePersonalDraft(raw)).toThrow(/60–180/);
 const malformed=structuredClone(raw);malformed.subtitle_cues![2]!.end_frame=108001;expect(()=>compileResearchDraft(malformed)).toThrow();
});
