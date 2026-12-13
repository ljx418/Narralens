// @vitest-environment happy-dom
import {afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {readFile} from 'node:fs/promises';
import {IntakeInbox} from '../../../src/app/observation/IntakeInbox.js';
import {BriefView} from '../../../src/app/observation/content-views.js';
import {prepareConversationBrief,parseConversationBrief} from '../../../src/host/creative/conversation-brief-import.js';
import type {Intake} from '../../../src/contracts/agent-driven-types.js';
const api=vi.hoisted(()=>({readPendingIntakes:vi.fn(),confirmIntake:vi.fn()}));
vi.mock('../../../src/app/intake-client.js',()=>api);
afterEach(()=>{cleanup();vi.clearAllMocks();});
const brief=async()=>prepareConversationBrief(parseConversationBrief(await readFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/inputs/china-us-2040/original-brief.json')),'chaptered_research').intake_request!.brief;
it('shows an unknown duration honestly in both the content view and the pending intake, with no null seconds',async()=>{
 const b=await brief();const view=render(<BriefView brief={b}/>);
 expect(screen.getByText('待规划（未生成声音）')).toBeTruthy();view.unmount();
 api.readPendingIntakes.mockResolvedValue({intakes:[{intake_id:'research-1',version:1,brief:b,brief_sha256:'a'.repeat(64),confirmed:false,next_actions:['confirm_brief'],questions:[],current_answers:[]}],has_more:false});
 render(<IntakeInbox/>);expect(await screen.findByText('待规划（未生成声音）')).toBeTruthy();
 expect(screen.getByText(/制作入口尚未就绪，确认内容不会启动生成/)).toBeTruthy();expect(document.body.textContent).not.toContain('null 秒');
});
it('keeps the confirmation message content-only and does not direct a research user to create an unavailable project',async()=>{
 const item:Intake={intake_id:'research-1',version:1,brief:await brief(),brief_sha256:'a'.repeat(64),confirmed:false,next_actions:['confirm_brief'],questions:[],current_answers:[]};
 api.readPendingIntakes.mockResolvedValue({intakes:[item],has_more:false});api.confirmIntake.mockResolvedValue({});render(<IntakeInbox/>);
 fireEvent.click(await screen.findByRole('button',{name:'确认以上创作内容'}));await waitFor(()=>expect(api.confirmIntake).toHaveBeenCalledTimes(1));
 expect(await screen.findByText(/研究片制作入口尚未就绪，当前不会创建工程/)).toBeTruthy();
 expect(document.body.textContent).not.toContain('请回到 Agent 继续创建工程');
});
