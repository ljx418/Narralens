# NL-010 附件接缝 · 精确收据与对象身份绑定 —— 实现报告（succeeded）

任务：`task_6c506f9f737b` / dispatch `ctx_8bd9cc6834bd` · 2026-12-08 · 实现者 Claude Code（Orca worker）
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）

依据（只读，未修改）：
`Narralens/docs/execution/nl-010-services-delivery/NL010_ATTACHMENT_R2_INDEPENDENT_REVIEW.md` 的唯一残余
「剩余 · 精确收据和对象身份」（该文第 17 行）与同段的处方（第 19 行）。

## 结论

R2 指出的缺口是：首次授权的 `object_id` 与文件名没有进入锚点，`resolvePackageFile` 第三次读到的收据
只被用来解析路径，其 `object_id` 从未与获授权的对象比较；开 fd 后的 Job 重核只能证明「当时权威中的 Job 与
包」自洽，不能证明这个 fd 的来源就是那份收据指定的对象。

本票把这条链闭合并把开口收到接缝内：

1. **授权即定位。** 锚点现在带着首次授权读到的 `object_id` 与该 entry 的文件名；打开的文件**只**在这个对象
   目录里定位，路径不再由任何一次新读的收据解析。
2. **收据一致才继续。** 打开前仍再读一次收据，但它必须与锚点在 package / **object** / 清单 / ref / 文件名 /
   摘要 / 长度上逐项一致，否则拒绝（不服务）。
3. **不再重复整包 hash。** 打开路径不再调用 `verifyPackage`（它会把整包每个文件再哈希一遍）。整包校验由
   授权它的生产 reader 完成（`created-render-processor.ts:203` → `packages.verifyPackage(value.package_id)`）；
   打开路径只对自己要服务的那一个文件做同 fd 摘要。

未改：`creation-application.ts`（接线）、`created-render-processor.ts`（生产 reader）、title/handoff 渲染、
UI/卡片、其他票的文件。未启 Chromium、未启 renderer、未重渲、未接外网。

## 绑定链（本票核实过的推导）

| 环节 | 事实 | 位置 |
| --- | --- | --- |
| Job 收据 | `provider_receipt_json` 里带 `package_id` / `object_id` / `manifest` | `created-render-processor.ts:194–211` |
| 生产 reader | 读 Job 收据 → `verifyPackage(value.package_id)` → 要求 `receipt.object_id === value.object_id`、清单摘要相同；返回前再核 owner、Job `succeeded`、收据未变 | `created-render-processor.ts:194–211` |
| package_id ⇄ download_ref | `deriveDownloadRef(pkg_X) = dl_X`，`resolveDownloadRef(dl_X) → pkg_X`，互逆；发布时清单的 `download_ref` 就是由该 `package_id` 派生的 | `package-layout.ts:88–100`、`render-snapshot.ts:128–133`、`published-package-store.ts:543–551` |
| 附件接缝的收据读 | 附件按 `download_ref` 解析到发布收据，再要求该收据的清单摘要 == 生产 reader 交回的清单摘要 ⇒ 这份收据就是 Job 收据授权的那一份，其 `object_id` 就是被授权的对象 | `delivery-attachment.ts:330–357` |
| 定位 | 打开的文件 = 授权对象目录内、锚点记录的文件名；字节须等于锚点摘要 | `download.ts:360–380`、`published-package-store.ts:542–566` |
| 发流前 | 再走一次生产 reader（属主、Job succeeded、原始收据身份） | `delivery-attachment.ts:578–588`（既有，本票未改） |

## 改了什么

### `src/host/delivery/download.ts`

- `PackageFileAnchor`（第 290 行）新增两个字段：
  `object_id`（首次授权读到的收据所指的对象）与 `file`（该 entry 在对象里的文件名）。
- `openVerifiedPackageFile`（第 338 行）拆成两条路径：
  - **有锚点** → `openAnchoredPackageFile`（第 360 行）：
    1. `store.readReceipt(packageId)` 再读一次收据（只读 JSON，不哈希任何文件）；
    2. 逐项比对：`package_id`/`ref_id` 与调用参数一致；`receipt.object_id === anchor.object_id`；
       清单摘要一致；清单确实引用该 ref；entry 的 `file`/`sha256`/`bytes` 与锚点一致；
    3. `store.resolveObjectFile(anchor.object_id, anchor.file)` —— **路径只来自被授权的对象**；
    4. 同 fd 摘要/身份检查（复用）。
    这一条路径**不再调用 `verifyPackage`**，整包不会被第二次哈希。
  - **无锚点**（`openDeliveryMedia` 等既有调用方）→ 行为与改前一致：先整包校验，再解析路径。
- 新的 `openVerifiedFile`（第 382 行）承接原来的同 fd 逻辑（`O_NOFOLLOW`、size、摘要、dev/ino/size/mtimeNs/
  ctimeNs 指纹前后一致、分块读前后再核），两条路径共用，改动后逐字保留。

### `src/host/delivery/delivery-attachment.ts`

- `ResolvedDelivery` 新增 `object_id`（第 267–268 行）；`#resolve`（第 330 行）把
  `resolved.receipt.object_id` 带出来（第 354 行）——这就是**同一次授权**读到的收据所指的对象。
- `#find`（第 475 行）构造锚点时带上 `object_id: resolved.object_id` 与 `file: entry.file`（第 498–509 行）。
- 注释同步说明「文件是在被授权的对象里打开的」。

### `src/host/delivery/published-package-store.ts`

- 新增 `resolveObjectFile(objectId, fileName)`（第 542–566 行）：只把「对象 id + 文件名」变成路径，
  沿用 store 自己的纯名规则与包含性检查；**不读收据**。
  （该文件另有其他票的未提交改动，`quarantineStaging` 等，与本票无关，本票只加了这一段。）

### `tests/agent-driven/media/delivery-attachment.test.ts`

（该文件是上一票遗留的未跟踪文件，本票在其上改动。）

- `SwappingStore` 的缝从「`verifyPackage` 时换收据」改为「**第 N 次读收据时**换收据」（`arm(swap, at)`），
  因为打开路径不再整包校验；`at=2` 即「授权那次读」与「打开前的一致性那次读」之间的窗口。
- 新增 `CountingStore`（数整包校验次数）。
- 新增 `swapObject()`：只把收据的 `object_id` 换成另一个对象，其余（文件、摘要、清单）一律不动；
  新增 `copyObject()`：在 store 的 objects 目录下造一份**字节完全相同、inode 不同**的第二个对象。

## 定点测试

| 用例 | 断言的是什么 |
| --- | --- |
| `refuses a receipt that names another object, even when the bytes are the same ones`（第 580 行） | 收据在授权与打开之间改指另一个对象（**字节完全相同**）⇒ 打开被拒；同时该包在新收据下仍是好包（`verifyPackage` 非空），两个对象的 inode 不同 ⇒ 拒绝来自对象身份，不是包坏了；去掉锚点的同一次读仍能服务字节 ⇒ 这个缺口是真实的 |
| `opens the file of the object the authorisation named, and refuses every other`（第 625 行） | 锚点指向授权对象 ⇒ 正常服务；锚点的 `object_id`/`file`/`sha256`/`bytes` 任一不同 ⇒ 一律不服务（其中 `object_id` 指向的是**字节相同**的另一个对象，只有对象身份能区分） |
| `still opens a package that was published before this change`（第 670 行） | 旧包照旧可开：收据形状未变（`readReceipt`/`verifyPackage` 仍成立）、描述符与服务返回的字节/摘要正确；并且**整包校验次数没有增加**（重复整包 hash 已去掉） |
| `refuses a package whose receipt changed between the authorisation and the open`（第 545 行，既有） | 改后仍成立：收据在两次读之间变了（清单与附件摘要一起变）⇒ 打开被拒；去掉锚点的同一次读服务的是从未被授权的字节 ⇒ 缺口真实 |

## 实跑命令与 exit

| # | 命令 | 结果 | exit |
| --- | --- | --- | --- |
| 1 | `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts tests/agent-driven/media/creator-handoff-attachments.test.ts tests/agent-driven/product/delivery-attachment-card.test.tsx --maxWorkers=1 --no-file-parallelism` | 3 文件 / **57 通过**（22:43:15 起，60.84 s） | 0 |
| 2 | `pnpm exec tsc --noEmit` | 无输出 | 0 |
| 3 | `pnpm exec vitest run <同上>`（最终一次；其间只多了一处注释与一处断言） | 3 文件 / **57 通过**（22:45:50 起，52.70 s） | 0 |
| 4 | `pnpm exec tsc --noEmit` | **1 处错误，与本票无关**（见下） | 2 |
| 5 | `pnpm exec tsc --noEmit`（复跑，确认可复现） | 同上 1 处错误 | 2 |

第 4/5 条的唯一错误：

```
tests/agent-driven/media/project-cover-candidate.test.ts(281,92): error TS2741: Property 'source_sha256' is missing in type
'{ ... }' but required in type 'ProjectCoverSelection'.
```

该文件是**封面 lane 的未跟踪文件**（`git status` 为 `??`，mtime 17:46，本票从未触碰），错误指向
`src/contracts/agent-driven-types.ts`（封面 lane 的未提交改动）里的 `ProjectCoverSelection.source_sha256`，
与附件接缝无任何关系。本票改动的四个文件**没有一处类型错误**。第 2 条在 22:41 通过、第 4 条在 22:46 报错，
两次之间本票只改动了注释与测试断言（`ProjectCoverSelection` 与二者无关）——如实记录，不写成根因。

## SHA256（跑完后的磁盘状态）

```
acedc03b2af30aebd0061ddaaa10b19367b0196d293b1a595cd7c287d6ddb68b  src/host/delivery/download.ts
9e1abff7692735a181218f2eacebfae0c8ad5400b3bfa01fa1b75cd8a15acf12  src/host/delivery/delivery-attachment.ts
50004dea9141b6c93b0677cf15ed879bde1b86a32290ed8742c106d3a4387e1f  src/host/delivery/published-package-store.ts
8e683df7b65307f57b499b6069e7620ca7d9239d842cfc3815df304b8b34b2ca  tests/agent-driven/media/delivery-attachment.test.ts
```

## 未做 / NOT_RUN

- **真实附件联验原件未重跑**（按票据要求：原件由 MAIN 对账并转存）。因此：
  冻结 79 秒包 `pkg_7bc2a90229495f10a5162a4e4b7cbd56` 的两个附件**没有**在本次改动后被重新打开核对；
  上一票的真实 HTTP / 无头 Chromium 证据保持原样，未被本票触碰。
- **未启 Chromium、未启 renderer、未重渲、未启 provider/GPU、未接外网。**
- **未跑全量测试**：只跑了 R2 复审用过的同三个文件（附件接缝 + 说明 + 卡片）。
- **媒体别名路径（`dl_` 成片）未改**：它的整包校验重复（reader 一次 + `openVerifiedPackageFile` 一次）依旧存在，
  但它不在本票残余范围内，也没有锚点；按「不为清单一项扩大设计」未动。
- **人验**：`human_acceptance: false`（按 NL-014 走）。

## 失败记录

- 本轮**没有失败的测试**；两次接缝跑都是全绿。
- 唯一非零 exit 是上面第 4/5 条类型检查，错误在别的票的文件里，本票未修（不越界）。

## 边界声明

本报告只是实现方的自述：**不是独立外审，也不构成任何阶段的 PASS 判定**。R2 的残余由复审方（未参与本实现者）
重新独立复核。
