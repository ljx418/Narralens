import {it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {durationProbeInput} from '../../../tools/probe-research-duration.js';
import {planNativeDraft} from '../../../src/host/render/native-draft-plan.js';
import {prepareConversationBrief,parseConversationBrief} from '../../../src/host/creative/conversation-brief-import.js';
import {validateAgentDefinition} from '../../../src/contracts/agent-driven-validator.js';

it('the lower-level native plan accepts three real concept clips past the short-film boundary without changing gates',()=>{
 const plan=planNativeDraft(durationProbeInput('/tmp/unused-duration-plan',181));
 expect(plan.totalFrames).toBe(5430);expect(plan.storyboard.shots).toHaveLength(3);expect(plan.storyboard.shots.every(s=>s.asset_id===null&&s.concept_text)).toBe(true);
});
it('a 23-minute pure plan is not represented as 23-minute rendering or Host support',()=>{
 const plan=planNativeDraft(durationProbeInput('/tmp/unused-duration-plan',1380));expect(plan.totalFrames).toBe(41400);
});
it('the unchanged production Brief still refuses a 181-second intake while preparation preserves it',async()=>{
 const data=parseConversationBrief(await readFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/narralens-chat-summary/example-ready.json'));
 const existing=prepareConversationBrief(data).intake_request!.brief;
 expect(()=>validateAgentDefinition('Brief',{...existing,duration_seconds:181})).toThrow();
 data.intent.target_duration_seconds=181;const prepared=prepareConversationBrief(data);
 expect(prepared.content.intent.target_duration_seconds).toBe(181);expect(prepared.intake_request).toBeNull();
});
