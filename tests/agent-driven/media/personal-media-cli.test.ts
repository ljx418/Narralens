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
