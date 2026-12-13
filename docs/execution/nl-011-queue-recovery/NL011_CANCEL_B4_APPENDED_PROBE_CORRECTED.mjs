// NL-011 B4 追加探针的「修正判据」版本。
//
// 夹具、端口、时序与 canonical NL011_CANCEL_B4_INDEPENDENT_REVIEW.md 的 heredoc 逐字相同，
// 只有断言改成「缺陷不在场」。原因见同目录 NL011_CANCEL_B4_APPENDIX_REPORT.md §3：
// 独审 heredoc 的三条判据里有两条是「缺陷在场」的断言（第三条是无条件 `= true`），
// 因此任何正确实现都无法让那个进程退出 0。
//
// 运行目录：仓库根。NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_APPENDED_PROBE_CORRECTED.mjs
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
const window = new Window({ url: 'http://local.test' });
globalThis.window=window;globalThis.document=window.document;globalThis.HTMLElement=window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const { createElement:h }=await import('react');
const { cleanup,render,fireEvent,screen,waitFor}=await import('@testing-library/react');
const { JobCancelControl }=await import('../../../src/app/observation/JobCancelControl.tsx');
const vector=JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8'))
 .vectors.find(v=>v.id==='definition:JobReceipt:valid').value;
const a={...vector,job_id:'job-a',project_id:'project-a',state:'running',attempt:1,
 execution:{...vector.execution,run_id:'run-a'}};
const b={...a,job_id:'job-b'};
const requestedFor=job=>({...job,state:'cancel_requested'});
const requested=requestedFor(a);
function view(port,options={}) {
 return h(JobCancelControl,{projectId:'project-a',runId:'run-a',jobs:[a],cancel:port,
 readBackTimeoutMs:1000,readBackAttempts:1,...options});
}
const clickCancel=()=>fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
const pending=/Host 对取消请求的答复：取消已记录/;
const finished=/Host 对取消请求的答复：取消后结果仍已到达/;
const results={};

// 1 · 旧自动轮询在两轮之间抢回通道并中止手动对账。
// 独审 heredoc 的判据是「等第三次读开始」（缺陷在场）。这里等手动读开始，再等过整个
// 轮次间隔：缺陷在场时第三次读会出现且手动信号被中止；修好之后两者都不发生。
let reads=0,manualSignal;
const racePort={cancel:async()=>requested,read:async ({signal})=>{
 reads+=1;
 if(reads===2){
  manualSignal=signal;
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 }
 return requested;
}};
render(view(racePort,{readBackAttempts:2,readBackDelayMs:180}));
clickCancel();
await screen.findByText(/正在读回该作业的终态/);
fireEvent.click(screen.getByRole('button',{name:'对账该作业状态'}));
await waitFor(()=>{if(reads<2)throw Error('the manual reconciliation has not started');});
await new Promise((resolve)=>setTimeout(resolve,400));
results.oldAutomaticLoopAbortsManualDuringDelay=manualSignal?.aborted===true||reads>2;
cleanup();

// 2 · 外层投影暂不可得时，已确认的同 attempt 终态不得回退。
const displayPort={cancel:async ({job_id})=>requestedFor(job_id===a.job_id?a:b),
 read:async ({job_id})=>requestedFor(job_id===a.job_id?a:b)};
const surface=render(view(displayPort,{jobs:[a,b]}));
clickCancel();
await screen.findByText(pending);
surface.rerender(view(displayPort,{jobs:[{...a,state:'completed_after_cancel'},b]}));
await screen.findByText(finished);
surface.rerender(view(displayPort,{jobs:null}));
await new Promise((resolve)=>setTimeout(resolve,50));
results.outerTerminalRegressesWhenProjectionUnavailable=
 !screen.queryByText(finished)||Boolean(screen.queryByText(pending));
cleanup();

// 3 · 同一 Run 里多个待对账 Job 的按钮必须能按作业分辨。
// 独审 heredoc 的第三段接着第二段的渲染走；那里在缺陷修好之后 job-a 的对账项已因
// 已确认终态而关闭，于是「两个对账项」这个前提本身不再成立。这里另起一个渲染实例，
// 分别提交 A 与 B，留下两个对账项，再比较两个按钮的可访问名称。
const twoPort={cancel:async ({job_id})=>requestedFor(job_id===a.job_id?a:b),
 read:async ({job_id})=>requestedFor(job_id===a.job_id?a:b)};
const two=render(view(twoPort,{jobs:[a,b]}));
clickCancel();
await screen.findByText(pending);
two.rerender(view(twoPort,{jobs:[requested,b]}));
clickCancel();
await waitFor(()=>{if(screen.getAllByRole('button',{name:/对账该作业状态/}).length!==2)
 throw Error('expected two submitted jobs');});
const names=screen.getAllByRole('button',{name:/对账该作业状态/}).map(button=>button.textContent??'');
results.twoDifferentReconciliationsHaveIdenticalAccessibleNames=names.length===2&&names[0]===names[1];
cleanup();

console.log(JSON.stringify(results));
await window.happyDOM.close();
if(Object.values(results).some(Boolean))process.exitCode=1;
