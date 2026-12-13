// @vitest-environment happy-dom
import {afterEach,describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {SelectionCoordinator,frameFromNativeSeconds} from '../../../src/app/m5/SelectionCoordinator.js';
import {SelectionStore} from '../../../src/app/m5/stores.js';
import {clipEditPrompt,ClipEditRequestPanel} from '../../../src/app/m5/ClipEditRequestPanel.js';
import {effectiveServiceState} from '../../../src/app/system/SystemControlPanel.js';
import type {CreatedWorkbenchProjection} from '../../../src/contracts/created-workbench.js';
import type {ServiceHealth} from '../../../src/contracts/agent-driven-types.js';
const projection={format:'narralens.created-workbench@1.0',project_id:'project1',revision:7,source_digest:'a'.repeat(64),active_snapshot_id:'b'.repeat(64),fps:{num:30,den:1},clips:[{clip_id:'c1',kind:'page',source_shot_id:null,source_label:null,start_frame:0,end_frame_exclusive:631},{clip_id:'c2',kind:'page',source_shot_id:null,source_label:null,start_frame:631,end_frame_exclusive:1657}]} as unknown as CreatedWorkbenchProjection;
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear();vi.restoreAllMocks();});
describe('one native selection and edit handoff',()=>{
 it('keeps a full clip ref as a nonempty range, independent from the cursor',()=>{const c=new SelectionCoordinator(new SelectionStore());expect(c.selectClip(projection,'c2')?.range).toEqual({start_frame:631,end_frame_exclusive:1657});});
 it.each([{start_frame:800,end_frame_exclusive:800},{start_frame:1700,end_frame_exclusive:1800},{start_frame:NaN,end_frame_exclusive:900},{start_frame:631.1,end_frame_exclusive:900}])('rejects a range that cannot name any clip frame: %j',range=>{const c=new SelectionCoordinator(new SelectionStore());const before=c.selectClip(projection,'c1');expect(c.selectClip(projection,'c2',range)).toBeNull();expect(c.current).toEqual(before);});
 it('clamps a partially intersecting real range',()=>{const c=new SelectionCoordinator(new SelectionStore());expect(c.selectClip(projection,'c2',{start_frame:630,end_frame_exclusive:700})?.range).toEqual({start_frame:631,end_frame_exclusive:700});});
 it.each([[.033,1],[.067,2],[21.033,631],[55.233,1657]])('converts millisecond native observation %s to project frame %s', (seconds,frame)=>expect(frameFromNativeSeconds(seconds,{num:30,den:1})).toBe(frame));
 it('uses rational fps and rejects missing/nonfinite observation rather than inventing frame0',()=>{expect(frameFromNativeSeconds(1.001,{num:30000,den:1001})).toBe(30);for(const x of [undefined,NaN,Infinity,-1])expect(frameFromNativeSeconds(x,{num:30,den:1})).toBeNull();});
 it('attaches current facts automatically, without becoming an approval or execution',()=>{const selection=new SelectionCoordinator(new SelectionStore()).selectClip(projection,'c2');const text=clipEditPrompt(projection,selection,'只强调一个关系','声音不变');expect(text).toContain('图解 2');expect(text).toContain('[631, 1657)');expect(text).toContain('base_revision: 7');expect(text).toContain('不是执行授权或采用批准');expect(clipEditPrompt(projection,{...selection!,snapshot_id:'x'},'修改','')).toBeNull();});
 it('will not copy guessed native selection even when the draft is nonempty',()=>{const c=new SelectionCoordinator(new SelectionStore());render(<ClipEditRequestPanel projection={projection} selection={c.selectClip(projection,'c2')} nativeConfirmed={false}/>);fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'精简图解'}});expect((screen.getByRole('button',{name:'核对并复制修改要求'}) as HTMLButtonElement).disabled).toBe(true);});
 it('preserves each clip draft on switching and restores on reopening the panel',async()=>{const c=new SelectionCoordinator(new SelectionStore()),a=c.selectClip(projection,'c1'),b=c.selectClip(projection,'c2');const v=render(<ClipEditRequestPanel projection={projection} selection={a} nativeConfirmed/>);fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'第一镜草稿'}});v.rerender(<ClipEditRequestPanel projection={projection} selection={b} nativeConfirmed/>);expect((screen.getByLabelText('一句修改要求') as HTMLTextAreaElement).value).toBe('');fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'第二镜草稿'}});v.unmount();render(<ClipEditRequestPanel projection={projection} selection={a} nativeConfirmed/>);expect((screen.getByLabelText('一句修改要求') as HTMLTextAreaElement).value).toBe('第一镜草稿');});
 it('falls back to manual text when clipboard is unavailable, without claiming it was sent',async()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn().mockRejectedValue(Error('denied'))}});render(<ClipEditRequestPanel projection={projection} selection={new SelectionCoordinator(new SelectionStore()).selectClip(projection,'c2')} nativeConfirmed/>);fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'请简化'}});fireEvent.click(screen.getByRole('button',{name:'核对并复制修改要求'}));await waitFor(()=>expect(screen.getByLabelText('可手动复制的修改要求')).toBeTruthy());expect(screen.getByText(/要求尚未发送/)).toBeTruthy();});
 it.each(['version','range','disconnect'])('invalidates manual fallback on same-clip %s changes while keeping the draft',async mode=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn().mockRejectedValue(Error('denied'))}});
  const a=new SelectionCoordinator(new SelectionStore()).selectClip(projection,'c2');
  const v=render(<ClipEditRequestPanel projection={projection} selection={a} nativeConfirmed/>);
  fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'保留我的真实草稿'}});
  fireEvent.click(screen.getByRole('button',{name:'核对并复制修改要求'}));await waitFor(()=>expect(screen.getByLabelText('可手动复制的修改要求')).toBeTruthy());
  const p=mode==='version'?{...projection,revision:8,active_snapshot_id:'c'.repeat(64)}:projection;
  const b={...a!,snapshot_id:p.active_snapshot_id,range:mode==='range'?{start_frame:700,end_frame_exclusive:800}:a!.range};
  v.rerender(<ClipEditRequestPanel projection={p} selection={b} nativeConfirmed={mode!=='disconnect'}/>);
  expect(screen.queryByLabelText('可手动复制的修改要求')).toBeNull();expect((screen.getByLabelText('一句修改要求') as HTMLTextAreaElement).value).toBe('保留我的真实草稿');
 });
 it('ignores a late clipboard rejection after same-clip range changes',async()=>{
  let reject!:(e:Error)=>void;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn(()=>new Promise<void>((_,r)=>{reject=r;}))}});
  const a=new SelectionCoordinator(new SelectionStore()).selectClip(projection,'c2');const v=render(<ClipEditRequestPanel projection={projection} selection={a} nativeConfirmed/>);
  fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'请简化'}});fireEvent.click(screen.getByRole('button',{name:'核对并复制修改要求'}));
  v.rerender(<ClipEditRequestPanel projection={projection} selection={{...a!,range:{start_frame:700,end_frame_exclusive:800}}} nativeConfirmed/>);reject(Error('denied'));
  await new Promise(r=>setTimeout(r,0));expect(screen.queryByLabelText('可手动复制的修改要求')).toBeNull();expect(screen.queryByText(/要求尚未发送/)).toBeNull();
 });
 it('keeps the draft persistence failure visible after the prompt identity changes',async()=>{
  const blocked=vi.fn(()=>{throw Error('blocked');});vi.stubGlobal('localStorage',{getItem:()=>null,setItem:blocked});render(<ClipEditRequestPanel projection={projection} selection={new SelectionCoordinator(new SelectionStore()).selectClip(projection,'c2')} nativeConfirmed/>);fireEvent.change(screen.getByLabelText('一句修改要求'),{target:{value:'不能悄悄丢失的草稿'}});expect(blocked).toHaveBeenCalledOnce();await waitFor(()=>expect(screen.getByText(/浏览器未允许保存本地草稿/)).toBeTruthy());expect((screen.getByLabelText('一句修改要求') as HTMLTextAreaElement).value).toBe('不能悄悄丢失的草稿');
 });
 it('treats expired equality and invalid expiry as unknown',()=>{const now=Date.now();const service={sampled_at:new Date(now-1000).toISOString(),expires_at:new Date(now).toISOString(),state:'ready'} as ServiceHealth;expect(effectiveServiceState(service,now)).toBe('unknown');expect(effectiveServiceState({...service,expires_at:'invalid'},now)).toBe('unknown');});
});
