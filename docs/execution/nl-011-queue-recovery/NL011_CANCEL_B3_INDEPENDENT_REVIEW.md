# NL-011 B3 取消控件独立复审

**2026-12-08 · App 工程验收保持暂缓。** B3 的一次性观察身份已关闭原来的 A→B→A 迟到回执缺陷，自动回读也有实际超时。独立复现发现四项当前缺口，分别影响 StrictMode 初次操作、手动读取资源释放、同一作业的已知终态和多作业场景的对账。此次范围是 App，B2 已关闭的三项 Host 结论保持有效，人工验收仍在 NL-014。

## 已验证的边界

- scope 中的项目、Run、Job 和 attempt 用于实例变化判定，回到 A 时创建新的对象 token。取消响应、读回和收尾使用 token；原 B2 的迟到首个 A 无法释放第二个 A 的 busy。真实卸载经 effect cleanup 中止正在等待的信号，自动读及延时接收同一实例的中止。已收到的取消回执即时显示，自动回读结束时中止其独立 controller；挂起读不会阻挡页面保留已知的 `cancel_requested`。实现定位 `JobCancelControl.tsx:237–267,308–355,422–460,495–526`，既有测试 `JobCancelControl.test.tsx:233–303`。
- 手动按钮走既有 `agent.v1/job.read`，目标是记下的同一 project/job，按钮本身不会再提交 `job.cancel`。成功回执后隐藏旧取消按钮。首次写入报错后的显式重试仍沿用原服务合同的同一幂等键；这与手动只读对账是两个不同的入口。端口把 signal 作为第四参数传给现有 Gateway transport，未增加请求体字段。实现定位 `JobCancelControl.tsx:171–196,466–484,537–571,603–620`，既有测试 `JobCancelControl.test.tsx:137–151,306–335`。
- M5 的外层数据来自 `Context.active_jobs`。Host 查询排除 `succeeded`、`failed`、`cancelled`、`attention`；五种终态中只有 `completed_after_cancel` 仍能由此投影带来。缺席不能推断终态，前四种须按 ID 回读。采用外层回执时检查同 project/job/attempt。当前采用仅用于展示，当外层回执不再出现时未将该终态保存在控件答复中。定位 `src/host/agent-driven/project-context-service.ts:53–65`、`src/app/m5/M5Panel.tsx:1734`、`JobCancelControl.tsx:365–378,573–579`。

## 已独立复现的缺口

| 严重性 | 场景与结果 | 源码定位 |
| --- | --- | --- |
| MAJOR | App 使用 StrictMode。React 开发版重放 effect 时，第一次 cleanup 中止渲染实例的 controller，第二次 setup 沿用它。第一次用户点击已携带 aborted signal。真实 Gateway 的 fetch 接收该 signal。这是生产入口配置下开发构建可触发的问题；本复现没有使用实际浏览器。 | `src/app/main.tsx:4–11`，`JobCancelControl.tsx:422–460,488–494`，`src/app/m5/GatewayApiClient.ts:118–128` |
| MAJOR | 手动对账挂起后，界面按期恢复，底层 signal 仍然存活。其 `readWithin` 定时器仅解除 await，手动读共享整个 scope 的 controller，重复对账可以留下多个尚挂起的请求。 | `JobCancelControl.tsx:277–295,537–569` |
| MAJOR | 自动回读请求 A 未返回时启动手动回读 B。B 报 `cancelled` 并清除对账，A 的较早 `cancel_requested` 回包随后覆盖这个已知终态。界面退回未结算，且对账按钮已消失。 | `JobCancelControl.tsx:501–514,537–579,612–620` |
| MAJOR | 同一 project/Run 的外层列表有 A、B 两个可取消 Job。点击 A 后，外层返回 A 为 `cancel_requested`、B 仍在运行。选择器跳到 B，覆盖 sticky subject、触发 scope reset、中止 A 的回读并清掉 A 的对账。用户仅更新观察数据便失去对 A 的只读入口。 | `JobCancelControl.tsx:69–81,399–437,445–450` |

验收所需的修复行为是 effect 重放后的首次取消可用，每次读取在自己的期限或生命周期结束时终止传输，同一作业终态不能被较早事实覆盖，以及外层列表新增下一可取消作业时仍能对账已经提交的那一个。观察范围真实改变时仍需保留 B3 现有 token 隔离。 [暂缓记录](CANCEL_SCOPE_REVIEW_HOLD.md)

## 冻结证据与复跑

- 集成工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。审前、既有测试后均核对 `src/app/observation/JobCancelControl.tsx` 的 SHA-256 为 `76e7448a9a9f99cd0d735e44436e084ba9b43d5e60ba592168d101d6ea41d7dd`，`tests/app/JobCancelControl.test.tsx` 为 `a6f9548b1f68355dd58fbfd3db942a93f3d9d55f750377b2e831d5eb8db1228c`，与实施报告相符。
- `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，**2 文件，28/28 通过，53.11 秒**。复用生产控件的下列诊断另外运行，4 项均为 `true`，退出 1。运行环境是 Node 22.22.1、React 19.1.1 和 Happy DOM，使用受控 port 回执，没有重跑真实 Gateway、浏览器、渲染、全量或类型检查。仅写本报告。

下列命令从集成工作树根目录执行。它直接导入冻结控件，四个布尔值分别对应上表。任何 `true` 令进程返回 1。输入场景均在内存运行。

```bash
NODE_ENV=development node --import tsx --input-type=module <<'NODE'
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
const window = new Window({ url: 'http://local.test' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement: h, StrictMode } = await import('react');
const { cleanup, render, fireEvent, screen, waitFor, act } = await import('@testing-library/react');
const { JobCancelControl } = await import('./src/app/observation/JobCancelControl.tsx');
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
NODE
```

已复现输出

```json
{"strictModeFirstCancelAlreadyAborted":true,"manualTimedOutButSignalStillLive":true,"terminalDowngradedAndManualActionMissing":true,"activeProjectionPicksBAndDiscardsA":true}
```
