# NL-010 标题 Host 权威独立复审 R2

**2026-12-08 · 三项原修复分项验证通过，标题整体暂不签收。** 同 ID 外来标签、按版本冻结和普通 bearer 重放已按预期收口。独立诊断复现了两个可达缺口，分别是未结算标题先被确认锁住，以及新版简报继承旧版编辑草稿。现有具名夹具也没有实际创建 Workflow Run，因此活跃旧 Run 的保护仍需定点证据。

## 已关闭的原发现

- **外来同 ID 候选。** 新鲜 prepare 在事务内由持久 Brief 派生，校验历史题目与当前版本及输入摘要的绑定，以及 prompt、顺序、ID、label 和可跳过状态。非同源旧题在当前未确认版追加正式题目版本，历史记录保留，旧题答案不会继承。新 answer 路径同样拒绝非同源题，读回为待确认，工作台不显示旧题标签。同源旧题可被新可信答复复用。定位 `src/host/creative/creative-service.ts:406–499,703–747`、`src/host/creative/title-authority.ts:150–190,285–318`、`src/contracts/title-candidate-contract.ts:163–173`、`src/app/observation/TitleCandidateEntry.tsx:50–56`。
- **锁按确切简报版本。** 标题 prepare 和 answer 在各自写事务里读取同一 intake/version 的确认行，已确认版本拒绝新写，新版仍可准备标题。Host 测试从已确认 v1 保存新 brief，再建 v2 标题，核对 v1 闭包、旧题和答案版本保持。普通题确认后仍沿现有协议。定位 `src/host/creative/title-authority.ts:120–141`、`src/host/creative/creative-service.ts:413,700,1202–1208`、`tests/agent-driven/product/title-authority-host.test.ts:384–423,629–697`。
- **原工作台写/答的普通 bearer 重放。** protected question 的 put 守卫在字节摘要和 replay 前，普通 answer 路由的受控 ID 守卫以及 UI answer 的 trusted UI 守卫也先于 replay。真实回环 HTTP 夹具用现行 `AgentHttpRouter`、`ScopedAgentAuth`、dispatch 和 SQLite，同一主体 cookie/CSRF 成功，普通 bearer 精确重放返回 403，普通题保持幂等。工作台生产的 `intake-client.ts` 也发这组直连 Host 路由。夹具直接挂载 Agent 路由，未启动名为 `OpenFilmStudioGateway` 的另一服务，也没有真实浏览器。定位 `src/host/creative/creative-service.ts:342–363,609–625,656–684`、`src/app/intake-client.ts:58–85`、`src/host/server.ts:729–731,881–883`、`tests/agent-driven/integration/title-candidate-gateway.test.ts:48–105,109–247`。

## 两项独立复现

1. **MAJOR · 标题准备先提交时，确认可以冻结仍然 open 的标题。** 真回环 HTTP 和真实 SQLite 对同一版验证了两种事务提交顺序。prepare→confirm 时两次成功，读回简报已确认但标题仍 open，此后可信 skip 返回 `TARGET_LOCKED`；confirm→prepare 则按预期拒绝新题。诊断有意依次提交给同一数据库，覆盖竞争的两种串行落点。生产 `confirmIntake` 在确认事务内只核版本和 brief 摘要等字段，目前不核对受保护标题是否已有效结算。工作台的父确认按钮按上次加载的 questions 判断，子标题准备的 busy 不参与父按钮禁用。创建工程在服务器端拒绝任何未答的 closure question，故该状态可以卡住创建。修复应在确认事务对受保护标题的 open 状态做一致裁定，标题缺席仍可确认，让创作者对已准备标题作答或主动跳过。普通题协议和按确切版本冻结均可保持。定位 `src/host/creative/creative-service.ts:259–308,413,694–700`、`src/app/observation/IntakeInbox.tsx:23–29,49–52`、`src/host/projects/project-creation-store.ts:332–352`。
2. **MAJOR · 同一简报 ID 的新版沿用旧版标题草稿。** 用上述真实回环 HTTP 得到同 intake 的 v1 与 v2，真实 React 控件在 Happy DOM 中编辑 v1 的候选和手填，随后保持组件实例切换到 v2，两项旧草稿仍显示。生产 Inbox 以 intake ID 作为 React key，候选 draft key 只有 question version 和 choice ID，新版 q1 的固定 choice ID 会与旧版相同，手填也无版本身份。用户在新版可误把旧编辑值当作当前候选交给 Host，且因和新版 label 不同而按手填发布语义记录。修复应按 intake/version/brief digest 隔离草稿和异步操作。定位 `src/app/observation/IntakeInbox.tsx:41–50`、`src/app/observation/TitleCandidateEntry.tsx:60–100,114–122`。

## 活跃旧 Run 与 handoff

现有 `title-frozen-run-closure.test.ts` 使用真实 Host、项目 bootstrap 和文件，验证标题写入被拒后 `created.closure_digest`、活动提交和 `film.html` 不动。该用例及 `createdProjectFixture` 均未执行 `workflow.run.prepare` 或读取 `run/plan_version` 行，也没有在冻结版注入历史同 ID 题。因此只签收项目 bootstrap 证据，未签收已有 Workflow Run 的动态回归。后续可用真实、无渲染的 Run fixture，在旧 Run 已保存 definition gate 及 plan 后准备新版标题，再逐项比对旧 Run 的 gate、plan 和输入摘要。定位 `tests/agent-driven/integration/title-frozen-run-closure.test.ts:29–105`、`tests/agent-driven/integration/helpers/created-project-fixture.ts:15–45`。

交付层应从真实 ready render Job 的不可变预留进入，核 project、snapshot、Job execution、Run scope 与确切 plan，再用 definition gate 的 content decision 找到 intake/version 和当时的 closure digest。只有整份闭包可重读且摘要相符时，才按其中的精确 question/answer 版本查标题，同时对照原确认、owner、可信来源、answer 文本约束与当前事实。当前 `readTitleFact({intake_id})` 读最新 brief；传显式版本给事务 helper 也仍读取该版本的可变 heads，而闭包摘要不会列出当时的版本指针。未来准备 Run 可在同事务保存供重读的闭包或确切标题事实；旧交付缺乏可重读且可验证的不可变绑定时，继续现有默认标题。来源校验在发布前还须补上 question 的持久输入摘要、answer 的精确版本/ID 及列/JSON/source/principal 对照、可信来源前置到 skip 判定，以及旧自由文本长度。现有 handoff 仍走自己的 `titleOf`，没有读取受控标题。定位 `src/host/creative/creative-closure.ts:23–94`、`src/host/creative/fixed-workflow-service.ts:321–358,422–468`、`src/host/creative/title-authority.ts:270–369`、`src/host/creative/creative-service.ts:640–652`、`src/host/delivery/creator-handoff.ts:317,475`。

## 独立证据

- 集成树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。复跑前后十个源码/测试文件 SHA-256 同实施收据第 2 节。实施报告位于集成树 `docs/execution/nl-010-services-delivery/TITLE_HOST_AUTHORITY_REVIEW_ROUND_REPORT.md`。 [上轮独审](NL010_TITLE_INDEPENDENT_REVIEW.md)
- 一次聚焦运行 `pnpm exec vitest run tests/agent-driven/product/title-authority-host.test.ts tests/agent-driven/integration/title-candidate-gateway.test.ts tests/agent-driven/integration/title-frozen-run-closure.test.ts --maxWorkers=1`，**3 文件、25/25，33.94 秒**。以下额外独立诊断使用 in-memory SQLite、回环 HTTP 和 Happy DOM，退出 1，三项红灯和一项反序对照均为 true。未修改生产文件、真实 Job/Run 或既有测试，未跑浏览器、全量或渲染，只写本报告。

从集成工作树根目录执行以下诊断。它使用临时的内存库，不接触已发布项目。

```bash
NODE_ENV=development node --import tsx --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { RevisionStore } from './src/host/projects/revision-store.ts';
import { ProductSqliteRepository } from './src/host/agent-driven/product-sqlite-repository.ts';
import { CreativeService } from './src/host/creative/creative-service.ts';
import { ScopedAgentAuth } from './src/host/agent-driven/scoped-auth.ts';
import { AgentHttpRouter } from './src/host/agent-driven/agent-http-router.ts';
import { ApplicationDispatcher, creativeHandlers } from './src/host/agent-driven/application-dispatcher.ts';
import { titleCandidateChoices, titleCandidatePrompt, TITLE_CANDIDATE_QUESTION_ID as titleId } from './src/contracts/title-candidate-contract.ts';
import { styleDigest } from './src/host/creative/digest.ts';

const store = new RevisionStore();
const service = new CreativeService({ repository: new ProductSqliteRepository(store) });
let origin = '';
const auth = new ScopedAgentAuth(() => origin, Date.now);
const router = new AgentHttpRouter(auth, () => origin, new ApplicationDispatcher(creativeHandlers(service)));
const server = createServer((request, response) => void router.handle(request, response));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
origin = 'http://127.0.0.1:' + server.address().port;
const driver = auth.issue({ principal_id:'title-probe', channel:'authenticated', expires_at:Date.now()+60_000 });
const ui = auth.issue({ principal_id:'title-probe', channel:'trusted_ui', expires_at:Date.now()+60_000 });
const meta = key => ({idempotency_key:key, correlation_id:key});
const base = '/api/agent/v1/intakes';
const titlePath = intake => base + '/' + intake.intake_id + '/questions';
const call = async (path, body, trusted=true) => {
  const proof = trusted
    ? {Cookie:auth.cookieName+'='+ui.token, 'X-Narralens-CSRF':ui.csrf}
    : {Authorization:'Bearer '+driver.token};
  const response = await fetch(origin+path, {
    method:body===undefined?'GET':'POST',
    headers:{Origin:origin, ...proof, ...(body===undefined?{}:{'Content-Type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  return {status:response.status, body:await response.json()};
};
const vector = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8'))
  .vectors.find(v=>v.id==='definition:IntakePut:valid').value;
const prepare = (intake,key) => call(titlePath(intake), {
  meta:meta(key),intake_id:intake.intake_id,expected_intake_version:intake.version,question_id:titleId,
  expected_question_version:0,input_digest:intake.brief_sha256,prompt:titleCandidatePrompt(intake.brief),
  kind:'choice',choices:titleCandidateChoices(intake.brief),skip_allowed:true,
});
const confirm = (intake,key) => call(base+'/'+intake.intake_id+'/decision', {
  meta:meta(key),intake_id:intake.intake_id,intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief',
});
const fresh = async key => {
  const input=structuredClone(vector);
  input.intake_id=null;input.base_version=0;input.meta=meta(key);
  input.brief.content_brief.style.style_digest=styleDigest(input.brief.content_brief.style);
  const result=await call(base,input,false);
  assert.equal(result.status,200);
  return result.body;
};
const read = async intake => {
  const result=await call(base+'/'+intake.intake_id,undefined);
  assert.equal(result.status,200);
  return result.body;
};
const findings = {};
try {
  const first=await fresh('probe-prepare-before-confirm');
  const prepared=await prepare(first,'probe-prepare-first');
  assert.equal(prepared.status,200);
  const oldUiIntake=await read(first);
  assert.equal(oldUiIntake.questions[0].state,'open');
  // These are the two possible SQLite serialization orders for legitimate UI actions.
  const confirmed=await confirm(first,'probe-confirm-second');
  if(confirmed.status===200) {
    const answer=await call(titlePath(first)+'/'+titleId+'/ui-answers',{
      meta:meta('probe-answer-after-confirm'),intake_id:first.intake_id,expected_intake_version:first.version,
      question_id:titleId,question_version:prepared.body.version,input_digest:first.brief_sha256,
      expected_answer_version:0,action:'skip',text:null,choice_id:null,source_message_ref:null,
    });
    const readback=await read(first);
    findings.prepareThenConfirmLeavesUnanswerableTitle=answer.body.code==='TARGET_LOCKED' &&
      readback.confirmed===true && readback.questions[0].state==='open';
  } else findings.prepareThenConfirmLeavesUnanswerableTitle=false;

  const second=await fresh('probe-confirm-before-prepare');
  assert.equal((await confirm(second,'probe-confirm-first')).status,200);
  const refused=await prepare(second,'probe-prepare-second');
  assert.equal(refused.body.code,'TARGET_LOCKED');
  findings.confirmThenPreparePreservesVersionLock=true;

  const moved=await call(base,{
    ...structuredClone(vector),meta:meta('probe-new-version'),intake_id:first.intake_id,base_version:first.version,
    brief:{...first.brief,topic:'两份不同的简报'},
  },false);
  assert.equal(moved.status,200);
  assert.equal(moved.body.version,first.version+1);
  const q2=await prepare(moved.body,'probe-prepare-new-version');
  assert.equal(q2.status,200);
  assert.equal(q2.body.version,1);
  const newUiIntake=await read(moved.body);
  const window=new Window({url:origin});
  globalThis.window=window;globalThis.document=window.document;globalThis.HTMLElement=window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const {createElement:h}=await import('react');
  const {render,screen,fireEvent,cleanup}=await import('@testing-library/react');
  const {TitleCandidateEntry}=await import('./src/app/observation/TitleCandidateEntry.tsx');
  const view=render(h(TitleCandidateEntry,{intake:oldUiIntake}));
  fireEvent.change(screen.getByRole('textbox',{name:'标题候选 title-1'}),{target:{value:'旧版候选草稿'}});
  fireEvent.change(screen.getByRole('textbox',{name:'自己写标题'}),{target:{value:'旧版手填草稿'}});
  view.rerender(h(TitleCandidateEntry,{intake:newUiIntake}));
  findings.newBriefInheritsOldCandidateDraft=screen.getByRole('textbox',{name:'标题候选 title-1'}).value==='旧版候选草稿';
  findings.newBriefInheritsOldCustomDraft=screen.getByRole('textbox',{name:'自己写标题'}).value==='旧版手填草稿';
  cleanup();
  await window.happyDOM.close();
  console.log(JSON.stringify(findings));
  if(findings.prepareThenConfirmLeavesUnanswerableTitle||
      findings.newBriefInheritsOldCandidateDraft||findings.newBriefInheritsOldCustomDraft) process.exitCode=1;
} finally {
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  store.close();
}
NODE
```

已复现输出

```json
{"prepareThenConfirmLeavesUnanswerableTitle":true,"confirmThenPreparePreservesVersionLock":true,"newBriefInheritsOldCandidateDraft":true,"newBriefInheritsOldCustomDraft":true}
```
