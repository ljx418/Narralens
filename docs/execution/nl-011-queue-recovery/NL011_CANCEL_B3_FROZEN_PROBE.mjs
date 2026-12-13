// NL-011 B3 冻结独立探针（逐字取自 NL011_CANCEL_B3_INDEPENDENT_REVIEW.md 的复跑命令）。
// 四个布尔值分别对应独审表里的四个 MAJOR 缺口；任何 true 令进程退出 1。
// 运行目录：仓库根。NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B3_FROZEN_PROBE.mjs
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
const window = new Window({ url: 'http://local.test' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement: h, StrictMode } = await import('react');
const { cleanup, render, fireEvent, screen, waitFor, act } = await import('@testing-library/react');
// 与独审 heredoc 逐字等价；差别只有一处：文件形态下相对路径按脚本所在目录解析，
// 故此处写 '../../../src/app/observation/JobCancelControl.tsx'（同一模块）。
const { JobCancelControl } = await import('../../../src/app/observation/JobCancelControl.tsx');
const vector = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8'))
  .vectors.find(v => v.id === 'definition:JobReceipt:valid').value;
const running = {...vector, job_id:'job-a', project_id:'project-a', state:'running', attempt:1,
  execution:{...vector.execution, run_id:'run-a'}};
const requested = {...running, state:'cancel_requested'};
const cancelled = {...running, state:'cancelled'};
const jobB = {...running, job_id:'job-b'};
function control(port, options={}) {
  return h(JobCancelControl, {projectId:'project-a', runId:'run-a', jobs:[running], cancel:port,
    readBackAttempts:1, readBackTimeoutMs:1000, ...options});
}
const cancelButton = () => screen.getByRole('button', {name:'取消当前作业'});
const readButton = () => screen.queryByRole('button', {name:'对账该作业状态'});
const warning = /对账读取没有拿到答复/;
const pending = /Host 对取消请求的答复：取消已记录/;
const findings = {};

let strictSignal;
render(h(StrictMode, null, control({
  cancel:async ({signal}) => {
    strictSignal=signal;
    if (signal.aborted) throw signal.reason;
    return requested;
  },
  read:async () => cancelled,
})));
await act(async () => fireEvent.click(cancelButton()));
findings.strictModeFirstCancelAlreadyAborted = strictSignal?.aborted === true;
cleanup();

let readCount=0, manualSignal;
render(control({
  cancel:async () => requested,
  read:async ({signal}) => {
    if (++readCount===1) return requested;
    manualSignal=signal;
    return new Promise(() => {});
  },
}, {readBackTimeoutMs:20}));
fireEvent.click(cancelButton());
await screen.findByText(pending);
fireEvent.click(readButton());
await screen.findByText(warning);
findings.manualTimedOutButSignalStillLive = manualSignal?.aborted === false;
cleanup();

let release, reads=0;
const automatic = new Promise(resolve => { release=resolve; });
render(control({cancel:async () => requested,read:async () => ++reads===1 ? automatic : cancelled}));
fireEvent.click(cancelButton());
await screen.findByText(/正在读回该作业的终态/);
if (readButton() && !readButton().disabled) {
  fireEvent.click(readButton());
  await screen.findByText('Host 对取消请求的答复：已取消');
  await act(async () => release(requested));
  findings.terminalDowngradedAndManualActionMissing = Boolean(screen.queryByText(pending)) && !readButton();
} else {
  await act(async () => release(requested));
  findings.terminalDowngradedAndManualActionMissing = false;
}
cleanup();

let aSignal;
const port = {cancel:async () => requested,read:async ({signal}) => {
  aSignal=signal;
  return new Promise(() => {});
}};
const view = render(control(port, {jobs:[running,jobB]}));
fireEvent.click(cancelButton());
await screen.findByText(/正在读回该作业的终态/);
view.rerender(control(port, {jobs:[requested,jobB]}));
findings.activeProjectionPicksBAndDiscardsA = aSignal?.aborted === true &&
  Boolean(screen.queryByText(/作业 job-b/)) && !readButton();
cleanup();

console.log(JSON.stringify(findings));
await window.happyDOM.close();
if (Object.values(findings).some(Boolean)) process.exitCode=1;
