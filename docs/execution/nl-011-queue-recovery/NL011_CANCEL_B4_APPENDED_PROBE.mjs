// NL-011 B4 冻结追加独立探针（逐字取自 canonical NL011_CANCEL_B4_INDEPENDENT_REVIEW.md 的复跑 heredoc）。
// 三个布尔值分别对应独审表里 B4 遗留的三条 MAJOR；任何 true 令进程退出 1。
// 运行目录：仓库根。NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_APPENDED_PROBE.mjs
// 与独审 heredoc 的唯一差别：文件形态下动态 import 的相对路径按脚本所在目录解析，
// 故写 '../../../src/app/observation/JobCancelControl.tsx'（同一模块）；readFileSync 仍按 cwd 解析。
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
await waitFor(()=>{if(reads<3)throw Error('the next automatic round has not started');});
results.oldAutomaticLoopAbortsManualDuringDelay=manualSignal?.aborted===true;
cleanup();

const displayPort={cancel:async ({job_id})=>requestedFor(job_id===a.job_id?a:b),
 read:async ({job_id})=>requestedFor(job_id===a.job_id?a:b)};
const surface=render(view(displayPort,{jobs:[a,b]}));
clickCancel();
await screen.findByText(pending);
surface.rerender(view(displayPort,{jobs:[{...a,state:'completed_after_cancel'},b]}));
await screen.findByText(finished);
surface.rerender(view(displayPort,{jobs:null}));
await screen.findByText(pending);
results.outerTerminalRegressesWhenProjectionUnavailable=!screen.queryByText(finished);
surface.rerender(view(displayPort,{jobs:[requested,b]}));
clickCancel();
await waitFor(()=>{if(screen.getAllByRole('button',{name:'对账该作业状态'}).length!==2)
 throw Error('expected two submitted jobs');});
results.twoDifferentReconciliationsHaveIdenticalAccessibleNames=true;
cleanup();

console.log(JSON.stringify(results));
await window.happyDOM.close();
if(Object.values(results).some(Boolean))process.exitCode=1;
