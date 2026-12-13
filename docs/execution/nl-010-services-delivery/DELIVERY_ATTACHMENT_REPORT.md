NL-010 · 已发布交付附件取用接线 —— 实现报告（succeeded）

## 做了什么

把「已发布交付里随包出行、但从来没人取用的那几个文件」（字幕、权利书等 supplement）
接到既有 workbench RPC 与既有 Gateway 二进制 review-media 别名上：

- 新增 `src/host/delivery/delivery-attachment.ts`：`DeliveryAttachmentService`。
  `describe()` 走**已审 production delivery reader**（`CreatedRenderProcessor.read`，即
  `agent.v1/delivery.read` 用的那一个），`open()` 走**同一个 reader** 再开包内字节。
  没有第二个存储、没有第二个 HTTP 网关、没有第二套归属判定。
- `src/host/delivery/download.ts`：把 `openDeliveryMedia` 里那套「先整包 verify →
  只开 manifest 引用的文件 → `O_RDONLY|O_NOFOLLOW` 打开 → 同一 fd 上算 SHA-256 →
  每次读前后重核 `[dev,ino,size,mtimeNs,ctimeNs]` 指纹」的机制抽成共享的
  `openVerifiedPackageFile()`；`openDeliveryMedia` 变成它的一层薄封装（行为不变）。
  附件复用同一个机制，不另起炉灶。
- `src/host/agent-driven/creation-application.ts`：
  - `#uiDelegate.openReviewMedia` 增加 `att_` 分支：解引用 → 复核项目/主体/ready Job/
    manifest/不可变包 → 返回同一个 `VerifiedPackageFile` 形状。
  - `#uiInvoke` 增加 `workbench.v1 / delivery.attachment.describe`：
    入参精确 `{job_id, attachment_id}`，多一个键即 `INVALID_REQUEST`；
    项目、主体、owner session 全部来自 UI delegate，绝不从入参取。
- `src/app/agent-workbench-client.ts`：新增 `readDeliveryAttachment()`，
  对返回载荷逐字段校验（精确键集、project/job/attachment 归属、名字不得含路径分隔符、
  bytes 安全整数、sha256 为 64 位小写 hex、ref 必须在 `att_` 命名空间内）。
- `src/app/observation/DeliveryCard.tsx`：ready 交付下按 `manifest.supplement_refs`
  列出「附件 N」按钮；点击后先取描述符，再经受信任 UI 会话（Gateway 二进制
  review-media 别名）取字节，**浏览器自己核对长度与 SHA-256**（另核对 ETag 与
  content-type），一致才保存为交付记录里的文件名；不一致则一个字节都不落盘并给出提示。
- `contracts/agent-workbench-ui-v1.registry.json`：把 `delivery.attachment.describe`
  登记进 `workbench.v1` 的 allowlist、availability 与描述块；Gateway 别名数仍为 2
  （没有第三条 HTTP 路由）。

## 引用（ref）的形状

- 命名空间：明确的新前缀 `att_`，与 `dl_`（已发布交付下载）和准备态预览引用互不重叠。
- 编码：`base64url(Job id ‖ NUL ‖ 附件 id)`，有界、可逆、非秘密。
  两者各最多 64 字符 ⇒ ref 最长 4 + 172 = **176 ≤ 200**（Gateway 的上限）。
  NUL 分隔符保证 `("ab","c")` 与 `("a","bc")` 绝不会被读成同一对。
- 解码严格：必须能**原样重新编码**，非规范 base64 一律拒绝。
- 它是标识符，不是凭据：拿着 ref 什么也做不了，每次 open 都重新证明
  同一项目、同一主体、同一 ready 的持久 Job、同一 manifest、同一不可变包。

## 边界

- 目录/类型只来自**已验证包内元数据**（receipt 的 `file` 名），不从调用方取；
  只服务封闭类型集合（vtt/srt/json/txt/md/png/jpg/jpeg/webp/pdf/wav/mp3），
  集合外的类型根本不提供。
- 禁止调用方文件名、地址、路径与任意文件读取；`supplement_refs` 之外的 id 一律 NOT_FOUND。
- 已登记的 QC 原始证明文件（`media_ref` / `ffprobe_ref` / `full_decode_ref`）
  显式排除，不作为普通附件暴露。
- **role 恒为 `null`**：权威包只记 id/name/digest/size，不记文件用途，closure 的
  per-file role 从未进入 manifest。因此 UI 显示通用「附件 N」，绝不用后缀冒充封面；
  包里真记了 role 时才显示。
- 主 MP4、原范畴校验与鉴权保持回归（见下）。

## 改动路径

| 路径 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/delivery/delivery-attachment.ts` | 新增 | `7c82d830aea5804ffcb7e764790c1d1b10133138fd0c5f0919be4902507204d6` |
| `src/host/delivery/download.ts` | 修改 | `cc50b18803e662c1cd60a9b1b401169676a33eaf23ffedaa506f502d892059c0` |
| `src/host/agent-driven/creation-application.ts` | 修改 | `c2a512e975fbdb9aa16026ab332ed55ac23d5c2b169a29e2d2282875c5688a7d` |
| `src/app/agent-workbench-client.ts` | 修改 | `4880bdb43542e9c083b2f9a493ebd5ab3cf40a9754418389628ac5dcfe3aa150` |
| `src/app/observation/DeliveryCard.tsx` | 修改 | `e70c1413ae61da7d69cba18f6f5beb61672261db9fb3078c3a92bc0533540d37` |
| `contracts/agent-workbench-ui-v1.registry.json` | 修改 | `a77f0f266786577053d105df0c6b353f9a2ef858cc52af14b4a7038d2f6edcb8` |
| `tests/agent-driven/media/delivery-attachment.test.ts` | 新增 | `fe5ef449f26314aace6bbc57ecf8389ccaffffbfed6ed4c52eee5cd775083bbd` |
| `tests/agent-driven/product/delivery-attachment-card.test.tsx` | 新增 | `bd67624628a0161b6e0b2fb3e5a58d65aeefa691fcb5e994a2294376fc1ba479` |
| `tests/agent-driven/bridge/mcp-registry.test.ts` | 修改（allowlist 冻结清单补一行） | `0d3af0eaaba663095ea35c2bac694ee931f322829fe6ab24f0f7cd4846dbd237` |

HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（未提交任何 commit）
`created-render-processor.ts` 只读使用，未改（SHA 未变）。

## 测试

新增 `tests/agent-driven/media/delivery-attachment.test.ts`（20 例，全部用**真实封存形状**的
临时包：`PublishedPackageStore` + `buildDeliveryManifest` + 与 render-snapshot 同款的
`supplement_<n>.<ext>` 文件名与 `<deliveryId>_sup<n>` 引用 id）：

- ref 编解码：往返、命名空间、长度 ≤ 200、两对 id 不会互相读成一对、
  非法/超长 id 拒绝、非规范 base64 拒绝；
- 描述符：只来自已验证包（名字/类型/长度/摘要/交付身份）、role 为 null、
  不含路径或地址、reader 收到的正是项目与主体；
- 拒绝：跨项目、跨 owner、非 ready 交付、manifest 未列的假 id、
  QC 原始证明 id（media/ffprobe/full_decode）、封闭类型集合外的文件；
- 取字节：内容与摘要一致、篡改后拒绝、包失效拒绝、交付 manifest 与包 manifest
  不一致拒绝（REVISION_CONFLICT）、外来 ref 拒绝；
- MP4 Range 回归：`openDeliveryMedia` 的定位读、`INVALID_MEDIA_RANGE`、content-type
  不变；主 MP4 不被当作附件。

新增 `tests/agent-driven/product/delivery-attachment-card.test.tsx`（7 例，happy-dom）：
ready 之前没有附件控件；只发 `{job_id, attachment_id}`；字节按 Host 给的 ref 取；
浏览器核对长度与 SHA 后才保存、文件名取自包；长度不符/摘要不符 ⇒ 一个字节都不保存；
Host 拒绝 ⇒ 提示且不保存；控件是通用「附件 N」，正文里不出现「封面」。

## 实际命令与 exit

| 命令 | exit | 结果 |
| --- | --- | --- |
| `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts --maxWorkers=1` | 0 | 20/20 绿 |
| `pnpm exec vitest run tests/agent-driven/product/delivery-attachment-card.test.tsx --maxWorkers=1` | 0 | 7/7 绿 |
| `pnpm exec vitest run tests/agent-driven/media/download.test.ts tests/agent-driven/product/delivery-card-handoff.test.tsx tests/agent-driven/bridge/mcp-registry.test.ts --maxWorkers=1` | 1 | 59 passed / 1 failed：mcp-registry 的冻结 allowlist 清单未含新 operation 而红。按登记补一行后单独复跑 mcp-registry |
| `pnpm exec vitest run tests/agent-driven/bridge/mcp-registry.test.ts --maxWorkers=1` | 0 | 41/41 绿 |
| `pnpm exec vitest run tests/agent-driven/media/download.test.ts tests/agent-driven/media/delivery-attachment.test.ts tests/agent-driven/product/delivery-card-handoff.test.tsx tests/agent-driven/product/delivery-attachment-card.test.tsx tests/agent-driven/bridge/mcp-registry.test.ts --maxWorkers=1` | 0 | 87/87 绿（5 文件：download 15 + delivery-attachment 20 + handoff 4 + attachment-card 7 + mcp 41） |
| `pnpm exec vitest run tests/agent-driven/integration/delivery-handoff-ui.test.ts tests/agent-driven/integration/created-native-ui-transport.test.ts --maxWorkers=1` | 0 | 33/33 绿（delivery-handoff-ui 1 例 257 s，含真实 render_snapshot 链；created-native-ui-transport 32 例 3.9 s）——按协调指示，这是本票唯一一次重型运行，跑完不再渲染、不扩范围 |
| `pnpm exec tsc --noEmit -p tsconfig.json` | 0 | 0 错误 |

## NOT_RUN

- 浏览器最终联验（真实 Gateway + 真实浏览器保存附件）：NOT_RUN，需 MAIN 联验环境。
- 真实渲染链上取附件的端到端验收：NOT_RUN（本票只跑已封存临时包 + 传输 fixture）。
- 全仓测试套件、L2 / L3 / R6：NOT_RUN。
- 「交接说明（handoff note）」仍写着补充物「没有路由提供服务」（`src/host/delivery/creator-handoff.ts:373-376`
  原文：*no route serves a supplement*）。本票新增了路由，但该文件不在本票授权路径内，
  **留给 MAIN 决定是否与后续合并一并更新**；本票没有改它。

## 声明

- 未提交 git：工作树本就有 MAIN 的大量在途改动（250+ dirty 文件），本票只留下上表所列路径的改动，
  没有 reset/stash 用户工作、没有 push、没有动 main。
- 未做独立外审、未声称整阶段 PASS；本票结论只到 L1（pure/mock fixture + 传输 fixture）层面。
- 本轮未遇 429。
