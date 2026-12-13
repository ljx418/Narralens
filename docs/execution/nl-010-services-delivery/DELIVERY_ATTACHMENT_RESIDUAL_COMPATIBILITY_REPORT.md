# NL-010 附件接缝 · 残留兼容（发布收据缺失/不可解析）—— 实现报告（succeeded）

任务：`task_599e0c10a4c6` / dispatch `ctx_21e6aebece9a` / terminal `term_0ed3cf44c8bb98b534831b8de9bd11d8`
· 2026-12-08 · 实现者 Claude Code（Orca worker）
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）

依据（只读，未修改）：
`Narralens/docs/execution/nl-010-services-delivery/NL010_ATTACHMENT_HANDOVER_INDEPENDENT_REVIEW.md`
（结论：R3 的精确对象绑定阻塞已关闭；残留见该文「兼容性与证据边界」第 2 条，第 14 行）。

## 结论

上一票把「首读权威事实直传」闭上时，附件接口多了一处**错误语义变化**（canonical 独审第 14 行已指出）：

- 上一票之前，`#find` 透传生产 reader 的错误。发布收据缺失或不可解析时，reader 抛
  `ProductError('REVISION_CONFLICT','Delivery bytes or binding changed')`，附件接口原样抛出 ⇒
  公开错误码 **REVISION_CONFLICT**，交付说明的理由是既有词表里的 **`packageChanged`**
  （中文「交付包与交付清单已不一致。」）。
- 上一票之后，内部拒绝 `DeliveryAuthorisationUnavailable` 被 `#resolve` 转成附件的
  **NOT_FOUND**，交付说明改说既有词表里的 **`packageUnavailable`**（「已发布的交付包当前不可用。」）。
  公开 `delivery.read` 仍是 REVISION_CONFLICT（reader 的 `read()` 会把它还原），于是**两个公开调用的
  错误码分歧**——这正是 canonical 独审用自己的小诊断确认过的那处分歧。

本票只收这一处兼容残留，**不改** `readAuthorised` 交出的事实、**不改**文件路径绑定、**不扩范围**：

1. **公开错误码还原。** 内部拒绝在附件链路上重新映射为它一直以来的那个错误：
   `ProductError('REVISION_CONFLICT','Delivery bytes or binding changed')`（码与文案都是原行为）。
2. **说明里的理由还原。** 交付说明对这条路径重新使用既有词表里的确切理由 `packageChanged`，
   中文措辞不变（「交付包与交付清单已不一致。」），并**没有**新增任何理由。
3. **不给范围区别。** 内部类型继续区分「包不在了」与「包变了」，但这个区别**不出 Host**：
   未授权/不可见的一方拿到的仍然是唯一的那条属主答案（`ownershipMismatch` / NOT_FOUND），
   连「包是不是还在」都不透露。

生产改动只落在一个文件（`src/host/delivery/delivery-attachment.ts`）的三处：常量、`reasonOfRefusal`、
`#resolve` 的 catch。`created-render-processor.ts` 与 `creation-application.ts` **本票未改**
（reader 仍抛内部拒绝，`readAuthorised` 交出的 `{delivery, receipt, job_receipt_digest}` 一字未动；
`#attachmentService()` 的唯一构造行仍是上一票那一行）。

## 与原行为的对照

| 公开面 | 原行为（上一票之前） | 上一票之后（残留） | 本票之后 |
| --- | --- | --- | --- |
| 附件 `open`/`describe` 的错误码（发布收据缺失或不可解析） | `REVISION_CONFLICT` | `NOT_FOUND` | **`REVISION_CONFLICT`**（还原） |
| 附件错误的文案 | `Delivery bytes or binding changed` | `The published package is gone` | **`Delivery bytes or binding changed`**（还原） |
| 交付说明的理由 | `packageChanged` | `packageUnavailable` | **`packageChanged`**（还原） |
| 交付说明的中文 | 「交付包与交付清单已不一致。」 | 「已发布的交付包当前不可用。」 | **「交付包与交付清单已不一致。」**（未动） |
| 公开 `delivery.read` 的错误码 | `REVISION_CONFLICT` | `REVISION_CONFLICT` | `REVISION_CONFLICT`（未动） |
| 两个公开调用的错误码是否一致 | 一致 | **分歧** | **一致**（还原） |
| 未授权/不可见一方的理由 | `ownershipMismatch` | `ownershipMismatch` | `ownershipMismatch`（未动） |
| `readAuthorised` 交出的事实 | — | `{delivery, receipt, job_receipt_digest}` | 同左（未动） |
| 对象/文件路径绑定 | — | 锚点的 `object_id`/`file` 来自那次核验 | 同左（未动） |

## 改了什么

### `src/host/delivery/delivery-attachment.ts`（唯一改动的生产文件）

- 新增常量 `DELIVERY_CHANGED_MESSAGE`（第 84 行）：`"Delivery bytes or binding changed"`，
  注释写明它是生产 reader 自己的公开文案，附件链路照旧转达。
- `reasonOfRefusal`（第 388 行）：内部拒绝 `DeliveryAuthorisationUnavailable` 由
  `packageUnavailable` 改回 **`packageChanged`**。注释写明这个内部类型带来的更细区分（包不在了 vs 包变了）
  **留在 Host 内部**，不顺手扩给调用方。
- `#resolve` 的 catch（第 432 行）：内部拒绝的公开文案由 `error.message` 改为 `DELIVERY_CHANGED_MESSAGE`
  （原行为的文案）；cause 仍为 `undefined`，所以 `#find` 用 `productErrorOf(packageChanged, …)` 产出
  `ProductError('REVISION_CONFLICT', 'Delivery bytes or binding changed')` —— 与上一票之前的透传逐字相同。
- `DeliveryAuthorisationUnavailable` 的文档注释改写：它现在承载的是**内部**事实，公开面不再因它而分叉。

`ATTACHMENT_UNAVAILABLE_REASONS` 词表、handoff note 的中文措辞表、`creator-handoff.ts`、
`created-render-processor.ts`、`creation-application.ts`、UI/卡片：**本票一字未改**。

### `tests/agent-driven/media/delivery-attachment.test.ts`

- 改写既有用例 `refuses when the package is gone` ⇒ `refuses with the error this path always answered with
  when the package is gone`：断言错误**码** `REVISION_CONFLICT` 与**文案** `Delivery bytes or binding changed`。
- 新增 `refuses with the same error when the published receipt cannot be parsed`：往收据路径写一段不是 JSON 的
  字节（`readReceipt` 因此报「没有收据」），断言同样的码与同样的文案。
- 新增（真实生产接线）`refuses with the error this path always answered with when the published receipt is not
  there`：用真实 `CreatedRenderProcessor` + 真实包仓库 + 真实附件服务，先取到描述符，再删掉发布收据；
  断言公开 `processor.read` 仍是 `Delivery bytes or binding changed`，附件接口是
  `REVISION_CONFLICT` + 同一句文案。
- 新增 `does not tell an unauthorised caller which side of the package boundary it fell on`：收据不在 **且**
  调用者不是属主 ⇒ 公开错误是 `NOT_FOUND`（属主答案），不是 `REVISION_CONFLICT`。
- 上一票的两个「新拒绝」用例保持不变并继续通过：收据改指同字节的另一对象 ⇒
  `REVISION_CONFLICT` / `Delivery bytes or binding changed`；Job 收据在授权与发流前之间被换掉 ⇒
  `open()` 返回 `null`（不发一个字节）。

### `tests/agent-driven/media/creator-handoff-attachments.test.ts`

- 改写 `says the package is gone` ⇒ `says the package and the delivery disagree when the published receipt is
  gone`：理由断言由 `packageUnavailable` 改为 **`packageChanged`**。
- 新增 `says the package and the delivery disagree, in the words it has always used`：直接渲染交付说明，
  断言正文含「交付包与交付清单已不一致。」且**不含**「已发布的交付包当前不可用。」。
- 新增 `does not tell an unauthorised caller which side of the package boundary it fell on`：收据不在且调用者
  不是属主 ⇒ 理由是 `ownershipMismatch`（既不是 `packageChanged` 也不是 `packageUnavailable`）。

## 定向用例

| 用例 | 断言的事实 |
| --- | --- |
| `refuses with the error this path always answered with when the package is gone` | 收据缺失 ⇒ `REVISION_CONFLICT` + 原文案 |
| `refuses with the same error when the published receipt cannot be parsed` | 收据不可解析 ⇒ 同上（与缺失同判） |
| `refuses with the error this path always answered with when the published receipt is not there`（生产接线） | 真实 reader 下两个公开调用的错误码一致 |
| `does not tell an unauthorised caller which side of the package boundary it fell on`（附件 + 说明两处） | 未授权 ⇒ 只有属主答案，不给范围区别 |
| `says the package and the delivery disagree when the published receipt is gone` | 说明里的理由 = `packageChanged` |
| `says the package and the delivery disagree, in the words it has always used` | 说明的中文措辞不变 |
| `refuses when the published receipt names another object than the Job receipt`（上一票） | 新拒绝仍在：同字节异对象 ⇒ `REVISION_CONFLICT` |
| `refuses when the Job receipt is not the receipt the open was authorised by`（上一票） | 新拒绝仍在：换掉 Job 收据 ⇒ `null` |

## 命令与退出码

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts tests/agent-driven/media/creator-handoff-attachments.test.ts tests/agent-driven/product/delivery-attachment-card.test.tsx --maxWorkers=1 --no-file-parallelism` | 3 files / **67 tests passed**（上一票 62 + 本票新增 5） | 0 |
| `pnpm exec tsc --noEmit` | **退出 2**：6 处错误，全部在 `tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts`（NL-011 lane 在写的文件，mtime 23:26，非本票文件、非本票所有） | 2 |
| `pnpm exec tsc --noEmit --project <临时 tsconfig，仅排除上面那个 NL-011 文件>` | 无输出 | 0 |
| 临时 tsconfig | 用完即删（工作树里只留 `tsconfig.json`） | — |

说明：`pnpm exec tsc --noEmit` 的仓库级红灯来自**别的 lane 正在写的文件**，不是本票引入的；本票的五个文件
在错误清单里一条也没有。工作树是共享的：核对期间 `created-render-processor.ts`(23:40:55)、
`creation-application.ts`(23:41:20)、`delivery-title-binding.ts`(23:41:56) 被别的 lane 改动过，
所以本票的最后一次三文件套件复跑（23:43:48）与最后一次 SHA 复核都是在这些改动**之后**做的。

## 红态观测（把映射临时改回上一票之后的行为）

为证明新用例不是空断言，把 `reasonOfRefusal` 与 `#resolve` 的两行临时改回上一票之后的样子后复跑：

- `delivery-attachment.test.ts`：**3 处失败**，均为 `expected 'NOT_FOUND' to be 'REVISION_CONFLICT'`
  （收据缺失、收据不可解析、生产接线收据不在）。
- `creator-handoff-attachments.test.ts`：**1 处失败**（收据不在时的理由不是 `packageChanged`）。
- 两处「未授权」用例在红态下仍通过——它们守的是「仍不给范围区别」，本来就与本票改动无关。

随后把两行改回，最终态 67/67 全绿。

## 产物 SHA256（交还时从磁盘复核）

| 文件 | SHA256 | 本票是否改动 |
| --- | --- | --- |
| `src/host/delivery/delivery-attachment.ts` | `9e036eedc277bd188864bdf755dfbb0d6e850c1d3e79a6db52deda4fb0cfec61` | 是 |
| `tests/agent-driven/media/delivery-attachment.test.ts` | `885f7fb4f36b992b177115e36e0f384f979a12262827579700233e4e10327cb0` | 是 |
| `tests/agent-driven/media/creator-handoff-attachments.test.ts` | `5ca2deaa1eefd516a05043be3ff3dc66754224cb163575199cadae4829da6e62` | 是 |
| `src/host/agent-driven/created-render-processor.ts` | `523d6c3b80d156ea9d2fd8a8065e3b935106ad8ab39b2a5231c3beb62a8997d9` | 否（与上一票报告记录的 `bb60428e…` 不同，是别的 lane 在 23:40:55 改的） |
| `src/host/agent-driven/creation-application.ts` | `bf8b19c8bb1d41920b106398a287481878f0390a01614a493be3d814e0fab4e3` | 否（与上一票报告记录的 `3b35f9e6…` 不同，是别的 lane 在 23:41:20 改的） |

## 失败记录

- 红态观测：见上（3 + 1 处，均为本票新增/改写用例在旧映射下的失败，已复原）。
- 仓库级 `tsc` 退出 2：6 处错误全在 NL-011 lane 的在写文件里，本票未触碰该文件，也未把它改成绿的。
- 本票没有为了求绿改过任何断言的前提：改写的两个既有用例是因为**行为被还原**才改的期望值，
  断言的方向（码 + 文案 + 理由）都是原行为。

## NOT_RUN

- 真实浏览器验收 / renderer / 重渲：**NOT_RUN**（本票明确不跑；历史 79 秒包与浏览器产物沿用前两票，未重取）。
- 仓库宽域测试扫描：**NOT_RUN**（并行 lane 约束，只跑本票的三个定向文件）。
- 真实 Chromium 会话兼容复核：**NOT_RUN**（前两票的实链证据 + 本票源码对照）。
- 公共协议的独立外审与任何阶段的 PASS 判定：**NOT_RUN / 未自签**。

## 与 canonical 建议的一处差异（如实记录）

canonical 独审第 14 行给出的建议是：「保留旧 `REVISION_CONFLICT` 映射，并**把内部原因用于交付说明**」
——即公开错误码还原为 REVISION_CONFLICT，而说明里说「包不可用」。本票按协调员本票指令的
「**与原行为一致**发 REVISION_CONFLICT **以及说明中的 packageChanged 等确切既有理由**」执行：
说明里的理由也还原成原行为的 `packageChanged`（其原文「交付包与交付清单已不一致。」），
没有改成 `packageUnavailable`。理由是「原行为一致」这条指令同时点明了码与说明里的既有理由，
而 canonical 自己也记载了这条路径**以前**的理由就是「包已变化」。
内部类型 `DeliveryAuthorisationUnavailable` 仍然保留，`readAuthorised` 仍抛它——
它承载的更细区分留在 Host 内部，不扩给调用方，也未据此改动 `readAuthorised` 交出的事实。

## 边界声明

以上只是实现方的自述：不是独立外审，也不构成任何阶段的 PASS 判定。
