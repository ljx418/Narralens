// NL-011 B4 追加轮 · 独审第 4 项（「源码边界尚未运行诊断」）的定点诊断。
//
// 场景：`job.read` 按 Job ID 返回当前 lease attempt，而快照与回执之间可能发生领取。
// 这里让 read 回执带 attempt 2（快照是 attempt 1），再看外层投影里同一个 Job 的
// attempt 2 终态在投影暂不可得时是否留下。
//
// 运行目录：仓库根。NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_APPENDIX_ATTEMPT_DIAGNOSTIC.mjs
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
// The lease moved: the read-back answers with the current lease attempt.
const moved={...a,state:'cancel_requested',attempt:2};
const settledMoved={...a,state:'completed_after_cancel',attempt:2};
const port={cancel:async()=>({...a,state:'cancel_requested'}),read:async()=>moved};
function view(jobs){return h(JobCancelControl,{projectId:'project-a',runId:'run-a',jobs,cancel:port,
 readBackTimeoutMs:1000,readBackAttempts:1});}
const facts={};
const fact=()=>document.querySelector('[data-nl-job-answer="state"]')?.textContent??null;
const reconcileButton=()=>screen.queryByRole('button',{name:/对账该作业状态/});

const view_ = render(view([a]));
fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
await screen.findByText(/Host 对取消请求的答复/);
await waitFor(()=>{if(!screen.queryByText(/第 2 次尝试/))throw Error('the read-back has not answered');});
facts.answerAfterTheLeaseMoved=fact();
// The outer observation carries the settled state of the SAME lease attempt.
view_.rerender(view([settledMoved]));
await waitFor(()=>{if(screen.queryAllByText(/取消后结果仍已到达/).length===0)throw Error('the settled state is not shown');});
facts.settledStateShownWhileProjected=fact();
// The outer projection is unavailable for a moment.
view_.rerender(view(null));
await new Promise((resolve)=>setTimeout(resolve,50));
facts.answerWhenTheProjectionIsUnavailable=fact();
facts.reconciliationOfferedWhileTheFactsAreUnknown=reconcileButton()!==null;
// The projection comes back: the operator can still reconcile the Job by hand.
view_.rerender(view([moved]));
facts.reconciliationOfferedWhenTheProjectionIsBack=reconcileButton()!==null;
cleanup();

console.log(JSON.stringify(facts,null,2));
await window.happyDOM.close();
