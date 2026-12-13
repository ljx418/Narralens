# PROJECT_COVER_WIRING_NOTE — 封面正式采用的接线映射（§5(a) 与 §5(b–e) 的落点）

> 本文件是**实施者交还 MAIN 的接线说明**，不是外审、不是验收、不是全阶段 PASS 声明。
> 行号取自本轮磁盘字节（HEAD `fe665c32c491d2acc526fa4f05d334e58e436841` + 本票未提交改动）。
> 实施者：Claude（main-integration lane，本票 worker）。

## 0. 一句话

§5(b)(c)(d)(e) 已经在生产代码里接完并跑绿（**单一冻结事实**、**权利从受控活源映射**、
**封面本身不是注册媒体**）；**§5(a) 仍然完全是 MAIN 的**：确认的来源（intake/answer 闭包）
没有被任何合成字段代替，本文件给出**实际接线接口与时点**，以及 MAIN 还需要补的**一处**共享点。

---

## 1. §5(a)：MAIN 必须接的确认来源（实际接口 / 时点）

### 1.1 现状：确认**没有**被伪造

- 本票**没有**新增公共合同、**没有**新增 UI、**没有**改 `creative-service`、**没有**改 schema。
- 确认的形状与范围由封面独占模块核对
  （`src/host/media/project-cover-candidate.ts`：`assertConfirmation` 在 `assertScope`/`bindProjectCoverSelection` 之前，
  `ProjectCoverConfirmation` 定义在 L91-100）。**模块只核对，不生产。**
- 本票的聚焦测试里用的确认是**夹具事实**（`tests/agent-driven/media/project-cover-prepared-source.test.ts`
  的 `coverFixture()`，注释里写明 “A FIXTURE confirmation”）。它证明的是**接线形状**，
  **不证明**真实工作台里有人确认过封面。

### 1.2 时点（三个时刻，顺序不可换）

| 时刻 | 谁做 | 必须成立的事实 |
| --- | --- | --- |
| T1 问答闭包 | MAIN（intake/answer 闭包） | 已有 `Question`/`QuestionAnswer` 机制里，**在选定某个封面候选时**铸出 `narralens.project-cover-confirmation@1` |
| T2 冻结选择 | MAIN（持久化） | 把 `bindProjectCoverSelection` 的产物 `narralens.project-cover-selection@1` **持久化在 Host 自己的库里**（不是客户端文件、不是请求字段） |
| T3 准备时刻 | MAIN（接线 `cover` 端口） | `assemble_draft` 任务**准备时**读回 T2 的冻结选择，解析成 `NativeDraftCover` 交给装配 |

T1 必须在 **Run 已存在之后**：`bindProjectCoverSelection`（L447-503）与 `verifyProjectCoverSelection`（L512-556）
都要求 `confirmation.run_id === scope.run_id` 且 `confirmation.principal_id === scope.principal_id`，
即确认是**对某个 Run 的某个主体**给出的。
T3 必须在 **该 Run 的 `assemble_draft` 任务被准备之前**：`created-draft-processor.ts:159`
在**任何字节落盘之前**调用一次 `cover` 端口，端口拒绝 ⇒ 什么都不留下。

### 1.3 确认的字段（形状已在模块里固定）

```ts
export interface ProjectCoverConfirmation {
  readonly format: 'narralens.project-cover-confirmation@1';
  readonly project_id: string;
  readonly run_id: string;        // 该次问答所属的 intake/Run 范围
  readonly principal_id: string;  // 回答的人
  readonly answer_ref: string;    // 指向那次问答（QuestionAnswer 的引用）
  readonly confirmed_at: string;
}
```

`answer_ref` **必须**指向真实的那次问答答案（`bindProjectCoverSelection` 把它写进冻结选择的
`answer_ref`，`verifyProjectCoverSelection` 再逐字核对一次）。这是「不能用合成字段代替真实确认」的落点：
**没有真实答案 ⇒ 没有 `answer_ref` ⇒ 没有冻结选择 ⇒ 没有封面**。

### 1.4 MAIN 的接线代码（端口已经在生产代码里等着）

`created-draft-processor.ts:40-48` 已经声明了这个端口（**MAIN 的形状，不是实施者的**）：

```ts
/** The ONE confirmed cover of this draft, or null when there is none. ...
 *  The port is MAIN's to wire: it reads the real confirmation and the frozen
 *  selection of the intake/answer closure. */
readonly cover?:(task:TaskReservation)=>Promise<NativeDraftCover|null>;
```

MAIN 接线时的**唯一**正确形状（伪代码，`readFrozenProjectCoverSelection` / `readProjectCoverConfirmation`
是 MAIN 自己选的持久化读法，模块不提供、也不应该提供）：

```ts
const cover = async (task: TaskReservation): Promise<NativeDraftCover | null> => {
  // MAIN 自己的持久化读法：按 (project_id, run_id) 读回**冻结的那一个**选择。
  const selection = await readFrozenProjectCoverSelection(task.request.project_id, task.request.execution.run_id);
  if (selection === null) return null;              // 缺席是普通状态，永远不是门
  const confirmation = await readProjectCoverConfirmation(selection.answer_ref); // 真实问答闭包的事实
  // 这一步会：重读候选集并重新哈希 → 核对冻结选择 → 通过注册表解析**当前活着的**源资产
  //          → 权利与活源不一致时拒绝（COVER_RIGHTS_DRIFTED）。
  return resolveConfirmedProjectCover({
    resolver: registry,                                  // LocalAssetRegistry（现有的）
    caller: createTrustedCallerContext({principal_id:task.principal_id,channel:'authenticated',source:'driver_relay',session_ref:task.job_id}),
    project_id: task.request.project_id,
    candidate_set_id: selection.candidate_set_id,
    cover_id: selection.cover_id,
    sha256: selection.sha256,
    selection, confirmation,
    scope: {run_id:task.request.execution.run_id, principal_id:task.principal_id},
    private_candidate_root: hostPrivateCandidateRoot,     // Host 私有候选根（不来自请求）
  });
};
```

`resolveConfirmedProjectCover` 的返回值 `ConfirmedProjectCover`（L697-711）与
`NativeDraftCover`（`src/host/render/assembly-ports.ts:40-55`）**字段一一相同**（13 个字段），
所以上面**不需要任何字段搬运**，直接返回即可。Host-only 的 `absolute_path` 由模块自己拼
（私有候选根 + 候选 `relative_path`），**不来自请求、也不是注册表的一行**（图片无法登记）。

### 1.5 端口**不许**做的事

- 不许从请求体/任务参数里取封面路径或封面 id（那不是确认）；
- 不许自己造 `narralens.project-cover-confirmation@1`（那会绕过 intake/answer 闭包）；
- 不许在没有冻结选择时「挑最新的一张候选」（模块只认冻结的那一个）；
- 不许把封面的绝对路径写进任何 DTO、事实、名字或消息（它是 Host-only 输入）。

---

## 2. §5(b)(c)(d)(e)：本票已接的落点（磁盘行号）

| §5 | 落点 | 文件:行 | 做了什么 |
| --- | --- | --- | --- |
| (b) | 处理器端口 | `src/host/agent-driven/created-draft-processor.ts:40-48`（声明）、`:159`（调用）、`:161`（进入 `NativeDraftRequest`） | 封面**只解析一次**，在任何字节落盘之前；端口拒绝 ⇒ 不留半成品 |
| (c) | 复核侧 | `src/host/agent-driven/prepared-draft-verifier.ts:216-233`（`#cover`）、`:237-242`（`#coverRequest`）、`:245`、`:251`、`:258-273`（`expectedAssets` 的封面分支 + 计数） | 从**暂存目录里的 `draft-plan.json`** 读回**那一个**冻结封面块，重建 `plan` 时把它**原样**喂回去（`plan_digest` 因此一致）；封面行**不在注册表里**，其行由冻结块给出，字节由暂存文件给出 |
| (d) | 发布侧 | `src/host/agent-driven/created-source-publisher.ts:258-279`（`#registry` 豁免 + 源资产权利证明）、`:335`（读封面块）、`:340`、`:344-352`（几何资产的封面分支）、`:512-513` 与 `:517`（提交前的当前性复核同样带封面） | 封面**豁免**「每个几何资产都要有 `created_local_asset` 行」；它的权利**通过它那份源资产的登记**证明；`rights_digest` 在复核侧与发布侧**一致**（封面不新增权利条目） |
| (e) | 采纳计划 | 计划本身由 `CreatedSourceFactsReader`/变更服务产出；封面**已经在** `roots`、`files`、消费者图（`metadata.assets` 含封面 ⇒ 图摘要含它）里；`rights[]` 保持「一条登记资产一条」 | 封面**不是注册媒体** ⇒ `rights[]` 里没有它，它**搭**源资产的登记 |

新增的共享读法（封面独占模块 `src/host/media/project-cover-candidate.ts`）：

- `readPreparedSourceCover(plan)`（L648-677）：从 native plan 事实里读出**那一个**封面块，或 `null`；
- `registeredAssetIds(assets, cover)`（L684-691）：**必须**有登记行的资产 id（把封面排除掉）；
- `resolveConfirmedProjectCover(...)`（L722-780）：重读候选集 ⇒ 核对冻结选择 ⇒ **权利从当前活着的注册事实取**，不一致即 `COVER_RIGHTS_DRIFTED`（L761-763）。

---

## 3. MAIN 还需要补的**唯一**一处共享点（实施者无所有权，未改）

`src/host/agent-driven/created-source-facts-reader.ts:124`：

```ts
const registry=this.#registry(input.project_id,principal,metadata.assets.map(a=>a.asset_id),input.execution.run_id);
```

带封面的草稿里 `metadata.assets` **含封面**，而封面**没有登记行** ⇒ 这行会以
`changed('Prepared rights are unavailable')` 拒绝。**MAIN 的改法（一行 + 一个 import）**：

```ts
import {readPreparedSourceCover,registeredAssetIds} from '../media/project-cover-candidate.js';
...
const cover=readPreparedSourceCover(draft);   // draft 已经在 L123 读出来了
const registry=this.#registry(input.project_id,principal,registeredAssetIds(metadata.assets,cover),input.execution.run_id);
```

L100（`#current` 里的 `record.registry.map(...)`）**不用改**：`record.registry` 已经是去掉封面的那份。

---

## 4. 证据（命令 / exit / 断言 / 产物）

### 4.1 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 | 无输出（实施者四个文件 0 诊断；上一轮报给协调者的**另一票** `tests/host/media-admission.test.ts` 5 条类型错误已由该票自行修掉） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/project-cover-prepared-source.test.ts` | 0 | **3 passed**（本票新聚焦测试） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/created-draft-processor.test.ts tests/agent-driven/integration/created-draft-mapping.test.ts` | 0 | **9 passed**（共享夹具默认路径回归） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/project-cover-candidate.test.ts tests/agent-driven/media/project-cover-authority.test.ts` | 0 | **19 passed**（上一票封面模块回归，本票改动前后各跑一次，均绿） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/created-source-adoption.test.ts` | 0 | **34 passed**（发布侧回归：本票改了 `#registry` 的封面豁免与 `rights_digest`，该套件全绿 ⇒ 无封面时行为不变；耗时 567s，同机负载 ~7–13） |

### 4.2 三个新用例断言了什么

1. `freezes ONE cover in the staged plan and re-proves it without a registration row`
   —— 真实项目 + 真实注册表（真实 ffmpeg MP4/WAV）+ **真实编译的候选帧**（ffmpeg 抽帧、真实 PNG、真实 sha256）
   + 真实处理器 + 真实复核器：暂存的 `draft-plan.json` 里**只有一个**封面块，字段与解析出的确认封面逐项相等；
   封面 **不在** `registryFacts(f)` 里（没有登记行），源资产在；
   `rights_digest` 等于**注册资产**那份（封面不新增权利条目）；封面字节在闭包里、并且是**自己的一条 root**。
2. `refuses a cover whose source rights moved, before anything is staged`
   —— 把已编译候选集里的 licence 改成与**当前活着的登记**不同的一份（真实改盘上 `covers.json`），
   `resolveConfirmedProjectCover` 以 `COVER_RIGHTS_DRIFTED` 拒绝（权利取自活源，不取陈旧副本）。
3. `commits the cover into the snapshot and reopens it as the live author source`
   —— 真实影响/审批/可信确认/事务 + 真实 `CreatedSourcePublisher` + 真实提交：
   计划里有封面的 `files`/`roots`、**没有**封面的 `rights` 条目；提交后 `project_revision:2`、
   幂等重放 `replayed:true`；**重开**：新的 active commit 就是已发布源，作者树与快照里**真的**有封面 PNG，
   提交后的 `source_digest` 等于计划的目标摘要。

### 4.3 产物 SHA256

```
1c37194fc52f0c498110c375b79168d215ef332ca82fae73474b7746886a4f0a  src/host/media/project-cover-candidate.ts
bd5b6f33163d9e1552431dd787c2688b365c0f512a0750bf04bb6b3a53e8a94a  src/host/agent-driven/created-draft-processor.ts
7161d69e458fd92cb948049745d1156a9d13239df0e81b09ff05b3a6f58d2c07  src/host/agent-driven/prepared-draft-verifier.ts
66ccdbe83b1d6530727e7165f8cc2f4de9fe42e74a7eed6e709a3ab7a012d0fa  src/host/agent-driven/created-source-publisher.ts
ee4e058b8133fe4810dd084d265c83a17d7ff83aae5805085bd5790741cde918  tests/agent-driven/media/project-cover-prepared-source.test.ts
b09a3f7c4a647c012e50dba317116bf65167c7f47ee233a306710ba26c5f9f24  tests/agent-driven/integration/helpers/created-draft-fixture.ts
```

（这六个是**产出文件**当前磁盘字节的摘要；本文件自身的摘要在交还消息里给出，避免自引用。）

### 4.4 共享夹具的两处**加法**改动（默认行为不变）

`tests/agent-driven/integration/helpers/created-draft-fixture.ts`：

- 新增选项 `cover?:(task)=>Promise<NativeDraftCover|null>`：把处理器的封面端口**透传**出来（默认不传 ⇒ 行为与从前逐字节相同）；
- 新增选项 `distinctVideoFrames?:boolean`（默认 false）：默认诊断视频是**纯色**，每一帧都一样；
  需要「帧是位置的事实」的用例（本票的封面候选）才请求**每帧真的不同**的视频。

---

## 5. 明确**不**声称的部分（不声称 = 不越界）

- **不是真实工作台**：本票没有跑过任何工作台 UI，没有真人确认过封面，
  没有走 `creative-service` 的问答闭包；测试里的确认是**夹具事实**（已在测试注释里写明）。
- **没有交付补充件**：`src/host/delivery/**`、`creation-application.ts`、标题权威、Job 调度、
  现有 79 秒包**一个字节都没动**（按票面要求；交付另有票）。
- **没有改公共合同 / schema / 注册表 JSON**（§5(g)）。
- **没有跑长 OpenFilm 套件**，没有重复 K04-c 的大套件（那两次失败按票面要求原样保留）。
- **没有自签外审，没有宣称全阶段 PASS**：本文件只是实施者交还 MAIN 的接线说明与证据。
- L1 边界：本轮证据是**纯本地夹具 + mock 之外的真实本地字节**（真实 ffmpeg、真实注册表、真实发布/提交/重开），
  **不是** L2/L3、不是跨机、不是真实工作台。

---

## 6. 失败与 NOT_RUN（如实记录）

- 本轮中途一次红：`tests/agent-driven/media/project-cover-prepared-source.test.ts` 三个用例首跑全红，
  原因是夹具诊断视频**纯色** ⇒ 两个候选帧不是两张不同的图（`COVER_FRAME_NOT_DISTINCT`）。
  改法是加 `distinctVideoFrames` 选项（不是改生产代码）；改后三例全绿。
- 本轮中途一次红：发布用例首跑报 `Publication fact missing`（publisher `#plan` 读 `created_impact_fact`）。
  原因是**实施者**漏建影响事实（不是生产缺陷）；补上真实 `impacts.create(...)` 后全绿。
- 一次因同机负载（另一票正在跑 OpenFilm 渲染）导致共享夹具 30s 收敛窗口超时，报
  `Fixture creation did not converge`；负载回落后同命令 exit 0。**该失败是机器负载，不是代码**。
- **NOT_RUN**：完整 `vitest` 全量套件；长 OpenFilm 套件；K04-c 大套件（按票面不重复）。
  §5(a) 的真实确认来源（intake/answer 闭包 + 持久化冻结选择 + UI）**未实现**，按票面属 MAIN。
- 本轮**没有**失败遗留项：四个已跑套件（新聚焦测试 3、处理器/映射 9、封面模块 19、发布侧回归 34）全部 exit 0。

### 6.1 共享工作树里**不属于本票**的改动（如实标注，勿算进本票）

`created-draft-processor.ts`、`prepared-draft-verifier.ts`、`created-source-publisher.ts` 三个文件在本票之前
就带着**其它票**的未提交改动（研究期叙述输入、explainer 场景与概念片、字幕时基等）。
本票只加了**封面可选分支**；上面的 diff 里那些行**不是本票的产出**，也不在本票的 SHA 归属范围内
（SHA 是**整文件**当前字节的摘要，因此会随其它票的改动变化，核对时须以本票的 diff 段落为准）。
本票**没有**回退、覆盖或整理任何其它票的改动。
