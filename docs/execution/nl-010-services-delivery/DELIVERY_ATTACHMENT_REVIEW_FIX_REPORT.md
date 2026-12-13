NL-010 · 附件独立评审三项修复 —— 实现报告（succeeded）

依据：`Narralens/docs/execution/nl-010-services-delivery/NL010_ATTACHMENT_INDEPENDENT_REVIEW.md`
（BLOCKER + MAJOR 1 + MAJOR 2）。本票只做这三项，不重渲、不调真实 provider。

## 做了什么

### 1. BLOCKER：最终打开的字节与首次权威收据闭环，并在发布流前重证 Job scope

- `src/host/delivery/download.ts`：新增 `PackageFileAnchor`（package_id / manifest_digest /
  ref_id / sha256 / bytes），`openVerifiedPackageFile(store, packageId, refId, contentType, anchor?)`
  在**验证之后、解析路径之后**三处核对锚点：
  - `anchor.package_id / ref_id` 与本次调用的参数一致，`canonicalDigest(verified.manifest) === anchor.manifest_digest`；
  - 清单条目 `entry.sha256 / entry.bytes` 与锚点一致；
  - `resolvePackageFile` 第三次读到的收据条目 `file.entry.file / sha256 / bytes` 与**已验证的**条目一致，
    否则这条路径不是本次授权的那个文件，直接拒绝。
  锚点缺省时行为与改前完全一致（`openDeliveryMedia` 等既有调用方不受影响）。
- `src/host/delivery/delivery-attachment.ts`：
  - `#find()` 在同一次授权里产出锚点（package_id、清单摘要、ref id、文件摘要、字节数）；
  - `open()` 用该锚点开文件；**开完后再走一次 production delivery reader**，
    若交付清单摘要与锚点不一致 ⇒ `REVISION_CONFLICT`，**关闭句柄、不返回任何字节**；
  - 超过工作台单次取用上限的文件在 `open()` 里直接拒绝（连 fd 都不开）。

### 2. MAJOR 1：UI 异步摘要之后再确认当前观察 scope/清单，才触发下载

- `src/app/observation/DeliveryCard.tsx`：新增 `observed` ref 保存**当前观察到的** delivery。
  下载流程在 `sha256Hex`（异步摘要）之后、写 Blob/触发 click **之前**重新核对：
  - `generation` 未变（没有切 Job）；
  - `observed.current` 仍为 ready 且带清单；
  - `project_id / job_id / delivery_id / snapshot_id` 与描述符一致；
  - 清单里该附件槽位的 `sha256` 与描述符的 `sha256` 一致。
  任一不符 ⇒ 一个字节都不落盘、不弹下载。

### 3. MAJOR 2：正文「可取」与按钮/大小限制同一规则

- 新增 `src/contracts/delivery-attachment-limit.ts`（浏览器与 Host 共用的合同层）：
  `MAX_INLINE_REVIEW_BYTES = 64 MiB`、`MAX_INLINE_REVIEW_MIB`、`ATTACHMENT_TOO_LARGE_REASON`、
  `attachmentTooLargeText()`（唯一的中文措辞）。
- `src/app/m5/GatewayApiClient.ts`：本地常量改为**从合同层再导出**（值不变）。
- Host：`ATTACHMENT_UNAVAILABLE_REASONS.tooLarge`；`#judgeOne` 在事实成立后追加尺寸规则，
  超限即 `obtainable:false / ATTACHMENT_TOO_LARGE`；`describe` 仍返回文件自身事实（名字/类型/字节数/摘要），
  好让浏览器能自己说明“为什么取不到”。
- 交付说明 `src/host/delivery/creator-handoff.ts`：`WITHHELD_REASON_TEXT[tooLarge] = attachmentTooLargeText()`
  ⇒ 说明里的措辞与按钮的措辞**逐字同源**。
- 浏览器：按钮在**取字节之前**用同一个上限拒绝，文案用 `attachmentTooLargeText()`；
  Gateway 的 `INLINE_MEDIA_LIMIT` 也映射到同一句。不再出现“视频太长”一类与文件无关的说法。

### 声明的边界（超出评审文字的改动）

- 新增 `src/contracts/delivery-attachment-limit.ts`（共用合同层，浏览器与 Host 都引它）。
- `src/app/m5/GatewayApiClient.ts` 仅一处再导出（值不变）。
- 未改 `creation-application` 的 `job.cancel` / title，未碰封面 worker 的候选发布，未碰标题 worker 的交付接线。

## 文件清单（HEAD = fe665c32c491d2acc526fa4f05d334e58e436841）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| src/contracts/delivery-attachment-limit.ts | 新增 | ddb742ca9f6337ffaf39b5d2cfc5964e31de5cbb22438f9944b523dbf5beb0db |
| src/host/delivery/download.ts | 修改 | 4d6b61fc0c8b9695b14c7d24099d4af6e81971eb8c992c6512f0f651be5adcc3 |
| src/host/delivery/delivery-attachment.ts | 修改（未跟踪文件） | 7bd4694d5b4b863864dbc412a224d246d29c05d0da3c0403fcaf9e3eaf42d764 |
| src/host/delivery/creator-handoff.ts | 修改（未跟踪文件） | 25ca3a0e203582b4ff814721a61740d9358df04c6cc0679f269232407793636b |
| src/app/m5/GatewayApiClient.ts | 修改 | 9e062ea4014ebc556a4f450eb14ada76a63fcbd1de9e0181bbd73a277046b5e9 |
| src/app/observation/DeliveryCard.tsx | 修改 | a0eaa095faba7fa1e15e15c94b50175e62a1b93030ad5dc41f3764fceb1d777b |
| tests/agent-driven/media/delivery-attachment.test.ts | 修改（未跟踪文件） | a30c87f570e51efa1a1c70bac9265eca4a0b6f31f2ee56a9da47cc9e93993c5b |
| tests/agent-driven/media/creator-handoff-attachments.test.ts | 修改（未跟踪文件） | 89ddaffdd067f801f791240625f21b8f874a933ba52ec77746b6687bc2625377 |
| tests/agent-driven/product/delivery-attachment-card.test.tsx | 修改（未跟踪文件） | 1ed4ccc29a4f88e4ebe462d09d43a60481c458b301ee49def60ae084f012d8cd |

（`src/host/delivery/delivery-attachment.ts`、`creator-handoff.ts` 与三个测试文件在本仓仍是未跟踪文件，
这是上一票留下的状态，本票只是在其上继续改；未做 `git add`、未提交、未 push。）

## 测试与命令（实际执行、实际退出码）

```
npx vitest run tests/agent-driven/media/delivery-attachment.test.ts \
                  tests/agent-driven/media/creator-handoff-attachments.test.ts \
                  tests/agent-driven/product/delivery-attachment-card.test.tsx \
                  --maxWorkers=1 --no-file-parallelism
  → Test Files 3 passed (3)；Tests 54 passed (54)；EXIT=0
    delivery-attachment.test.ts        24 passed
    creator-handoff-attachments.test.ts 20 passed
    delivery-attachment-card.test.tsx   10 passed
npx tsc --noEmit   → EXIT=0（无输出）
```

新增用例（与三项缺陷一一对应）：

- Host（`delivery-attachment.test.ts`）：开的文件就是首次授权证明的那一个，且发布流前重证 Job scope；
  授权与开之间收据被换 ⇒ 拒绝；Job 在开文件期间结束 ⇒ 拒绝且不泄漏 fd；超过按钮自己的上限 ⇒ 拒绝且理由一致。
- 说明（`creator-handoff-attachments.test.ts`）：第一个附件不可取时，序号不重排（仍是「附件 2」）；
  超限文件被扣下，且说明里的措辞就是按钮的措辞。
- 浏览器（`delivery-attachment-card.test.tsx`）：摘要期间换了 Job ⇒ 不保存；
  描述符不是当前清单里的那个槽位 ⇒ 不保存；超限时文案与说明逐字相同且**没有请求任何字节**。

### 变异证明（证明这些用例真的在测那件事）

- 去掉卡片里摘要之后的核对 ⇒ 恰好 2 个新用例失败（2 failed | 8 passed）。
- 去掉 Host 的锚点与重证 ⇒ 恰好 3 个新用例失败（3 failed | 21 passed）。
- 两次都从备份还原后重跑，54/54 全绿。

## 冻结 79 秒包的真实联验（结论）

**能联验，而且已经联验了（Host 与字节层面）。**

本机磁盘上确有该冻结包：`var/v1-personal/host-deliveries/published/pkg_7bc2a90229495f10a5162a4e4b7cbd56`
（`published_at 2026-12-08T07:58:40Z`，包内 `ffprobe.json` 的 `duration = 79.000000`，
收据 sha256 `7b39de5cef22c5e28734cd406f8c7d12f786c3dd7a5dd6afeb49dd31b186d505`）。
用**真实** `PublishedPackageStore` + **真实** `DeliveryAttachmentService` + **真实** verified reader
跑了一次现场脚本 `var/live-attachment-check.ts`（sha256 `268afe259f6dd4e22096acf30fdb6ac20f9b0f3f80bb7677896e5c9d5ba3d314`，
`npx tsx var/live-attachment-check.ts` ⇒ EXIT=0）：

- 整包 verify 通过；两个真实附件（`supplement_0.vtt` 1980 B、`supplement_1.json` 788 B）判定 obtainable；
- 两者经 `describe` → `open` → 读出：长度、摘要、ETag、content-type 与收据**逐项相符**，
  且读到的字节与 `objects/` 里已发布字节**完全相同**；
- 同包的正式 MP4（3,020,879 B）经同一个带锚点的 reader 打开，摘要相符；
- 反例 1（在**副本**上换成自洽的另一份收据：清单摘要、文件摘要、长度一起换）：判定为
  `ATTACHMENT_PACKAGE_CHANGED`、`open` 抛 `REVISION_CONFLICT`、**副本包本身仍然 verify 通过**，
  而**不带锚点**的 reader 会把换过的字节端出去（摘要与记录不符）——闭环正是拒绝它的那一步；
- 反例 2（授权与读之间收据被换）：`open` 返回 null，包仍然 verify 通过 ⇒ 锚点抓住了中途移动的收据。

原包未被改动：收据 mtime 仍是 15:58，收据 sha256 与上面一致；实验都在 `var/live-attachment-copy` 副本上做，脚本结束已删除。

### 明确缺口

1. **Job 账本不在本机**：该交付的 Job 记录（job_id、owner/主体、state）不在这台机器的任何 runtime root 里
   （只在 `var/v1-personal/host-deliveries/published/` 里找到包本身）。因此现场脚本里的 delivery reader
   是用该包的收据自身拼出来的替身，**归属与 owner 的判定没有对真实 Job 记录做过**。
2. **浏览器端未实证**：按钮点击、下载落盘、摘要期间切 Job 的真实交互仍**只在组件测试里**（happy-dom），
   没有真人点击过的证据。
3. **没有对已冻结的 79 秒包做过端到端的 UI 下载**：需要活着的 Host（带真实 Job 记录）+ 浏览器会话；
   本机没有那份 Job 记录，所以这一项做不了。
4. 本票**没有**重渲 79 秒片，**没有**调真实 provider，**没有**跑 L2/L3/R6 全量与全仓测试。

### NOT_RUN

- 浏览器人工验收（用户的集中人验）。
- 全量测试 / L2 / L3 / R6。
- 整目录广域扫描 `tests/agent-driven/media` + `tests/agent-driven/product`：按协调员 2026-12-08 的要求
  已**取消**（我启动的那一批在跑到一半时被停掉，无结果，不作任何结论）。
- 对已冻结的 79 秒包做真实 Job + 浏览器端到端下载联验（见缺口 1、3）。

## 声明

本票未自签独立外审，未对任何阶段签署 PASS；上面每一条结论都只覆盖本票自己跑过的命令与字节。
未改 main、未 push、未做 reset/stash，未动用户既有 dirty 工作。
