# NL-011 B4 取消控件独立复审

**2026-12-08 · 冻结的四个 B3 时序均已通过。B4 App 工程仍有一个回读次序 MAJOR。** 实现者在 429 后停止，复审批次针对在盘候选。既有 Host 独审范围与 NL-014 人工验收保持各自的证据和边界。

## 冻结用例的结果

| B3 红灯 | B4 独立复跑 |
| --- | --- |
| StrictMode 的第一次取消带已中止的 signal | 关闭。controller 由 effect setup 创建，cleanup 仅中止该次生命周期。 |
| 手动对账超时后底层 transport 仍存活 | 关闭。读请求拥有独立 controller，超时时中止 transport 并完成等待。 |
| 迟到的自动未结算回执覆盖手动终态 | 冻结时序关闭。自动请求已打开时手动取得通道，迟到回执不写入；接受的终态进入控件的 proven 映射。 |
| 外层接着显示 B 就失去 A 对账入口 | 关闭。记录留在同一 project/Run 域，切换当前可取消 Job 只改观察实例。手动操作依原项目和 Job ID 走 `job.read`。 |

A→B→A、卸载信号、已确认取消回执的即时展示和同键未知结果重试也由聚焦控件用例覆盖。M5 仍经既有 `GatewayApiClient.uiCall` 传 signal；`Context.active_jobs` 只保留 `completed_after_cancel` 这一种终态，另外四种须按 Job ID 回读。定位 `src/app/observation/JobCancelControl.tsx:427–483,498–521,532–580,587–631,633–741`、`src/host/agent-driven/project-context-service.ts:53–64`。

## 新诊断确认的遗留

1. **MAJOR · 旧自动轮询可以在两次读之间抢回通道并中止手动对账。** 自动第一轮返回 `cancel_requested`，在 round delay 等待后续读取。用户此时点手动对账，手动读已启动且未返回。旧自动循环醒来只检查观察 token 与生命周期，未检查在等待期间发生的通道换代；它开启第二轮并 abort 了手动信号。现有冻结用例和 M5 负控只覆盖首个自动读仍在等待回包时的 takeover。需要让新手动对账使旧自动**整轮操作**退出，包括等待下一轮的阶段，并补对应定点用例。定位 `JobCancelControl.tsx:331–366,532–548,712–739`。
2. **控件保留终态仍有缺口。** 从 `props.jobs` 观察到的 `completed_after_cancel` 只参与当次渲染，未纳入已确认终态的记录。控件实例保持同一 project/Run、外层列表暂不可得时，经实测会从该终态回退到旧 `cancel_requested`。该反例是控件输入合同；当前 M5 网络失败会卸载整个控件，不能把这条 fixture 说成实测 M5 网络失败又在同一挂载实例回退。相同域内采纳到的终态还应留在该 Job 的记录里。定位 `JobCancelControl.tsx:587–631,748–759`、`src/app/m5/M5Panel.tsx:755–764,1733–1735`。
3. **同一 Run 多个待对账 Job 的按钮无法从可访问名称区分。** 实测分别提交 A/B 并留下两个对账项，两只按钮的可访问名称都是「对账该作业状态」，可见的作业行只有最近事实，DOM 数据属性里的 ID 没有呈现给操作者。定位 `JobCancelControl.tsx:587–602,617–631,774–785`。

另有一项源码边界尚未运行诊断。`job.read` 按 Job ID 返回当前 lease attempt，端口只比对 project/job；`accept` 仍按传入的旧 attempt key 写，却从新回执复制 attempt 字段。若排队快照与回执之间发生领取，记录的 key 与值可能分歧。执行绑定里的 workflow attempt 与租约领取次数分属不同字段，不能用一个简单数值相等规则替两者定权。定位 `JobCancelControl.tsx:174–198,498–518,640–684,717–733`。未用这项观察替代前三个实际复现的结果。

## 独立取证

- 集成树 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。审前后 `src/app/observation/JobCancelControl.tsx` SHA-256 均为 `995e8173f1982c5d5f04ddc7f8baaa86857e8c99d22afc24ee5dd15b96cd8f2a`，测试为 `b750b7c7759ae5054ef281f690f9ae9b4421fd926ebbceef5c11401974ea36bd`。其余 lane 的生产文件、本轮变异脚本均未执行写入。
- 读取集成树的 `NL011_CANCEL_B4_PROBE_BASELINE.txt`、`NL011_CANCEL_B4_PROBE_AFTER.txt` 和 `NL011_CANCEL_B4_MUTATIONS.txt`。同一冻结 probe 从 canonical B3 独审报告抽取运行，四项均 `false`，退出 0。实施日志 M1–M5 各自红，末行恢复 SHA 相符；独审未重新写入变异。
- 执行 `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，**2 文件、33/33，31.14 秒**。另用下列诊断直接加载同一 frozen 控件，三项均为 true，退出 1。依据是 Node、Happy DOM 和受控 port；无真实浏览器、Gateway、渲染或全量测试。仅写本报告。 [B3 冻结诊断](NL011_CANCEL_B3_INDEPENDENT_REVIEW.md)

从集成工作树根目录执行。诊断全在内存中运行。

```bash
NODE_ENV=development node --import tsx --input-type=module <<'NODE'
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
const window = new Window({ url: 'http://local.test' });
globalThis.window=window;globalThis.document=window.document;globalThis.HTMLElement=window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const { createElement:h }=await import('react');
const { cleanup,render,fireEvent,screen,waitFor }=await import('@testing-library/react');
const { JobCancelControl }=await import('./src/app/observation/JobCancelControl.tsx');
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
NODE
```

已复现输出

```json
{"oldAutomaticLoopAbortsManualDuringDelay":true,"outerTerminalRegressesWhenProjectionUnavailable":true,"twoDifferentReconciliationsHaveIdenticalAccessibleNames":true}
```
