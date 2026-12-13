# NL‑010 · 创作者交付包装首段 — PACKAGE_WORKER_REPORT

## lane / release / wave / ticket / contract_sha

- lane：MEDIA（`src/host/delivery`），由 Orca 可见 ClaudeCode 窗口实施；同目录 Codex 负责设计与验收，MAIN 负责公共合同、Host 路由、Job/快照、不可变交付目录与集成。
- ticket：`docs/execution/nl-010-services-delivery/PACKAGE_TICKET.md`（本票）；`SERVICE_TICKET.md` 属另一窗口，本票未等待、未触碰。
- dispatch：`ctx_951cb4beee1f` / `task_6e323d7166b9` / terminal `term_b31bc4ff-7969-432a-94b7-aeb73e499c69`。
- contract_sha（工作树字节，未由本票修改）：
  - `contracts/agent-driven-a.schema.json` = `08bbcfbe53afb58bbfe44507006dd3f1317258ae18967672a330961e592a90cb`
  - `contracts/agent-driven-a.registry.json` = `05f29d947ec65398fee37851a583afc781adc87d6b7d382b1da45eb46f80dc4f`
  - 说明：这两个文件在 `git status` 中本就是 dirty（用户既有工作），本票只读取、未写入。

## repo / branch / base_sha / HEAD / status

- repo：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（worktree）
- branch：`agent-driven/main-a-integration`
- HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`
- status：入场时工作树已有大量用户 dirty 工作（`git status --porcelain` 共 210 行，含 `src/host/delivery/published-package-store.ts`、`src/host/delivery/qc.ts` 等）。本票**未** reset / stash / 覆盖 / 提交 / push，只新增两个文件。

## changed_paths / prohibited_path_check

新增（仅本票两条，均在票据允许的独占边界内）：

| 路径 | SHA256 | 行数 |
|---|---|---|
| `src/host/delivery/creator-handoff.ts` | `13af4f0413372ebdeb171fd07c94658f597bf60cea88b18125262515a25ef515` | 498 |
| `tests/agent-driven/media/creator-handoff.test.ts` | `c34efdaecdeaac63311856175beaeecae106e083dce23c1eeea578eb09c13ad5` | 357 |

禁止路径核对（实际执行，结果为空）：

- 未修改任何对外合同（`contracts/*`、`src/contracts/*`）——本票只**调用**既有 `validateDeliveryManifest` / `validateAgentDefinition("Delivery", …)`。
- 未修改 Host 路由（`src/host/agent-driven/agent-http-router.ts`、`created-delivery-http.ts`）。
- 未修改 Job/快照、不可变交付目录、`published-package-store.ts`、`qc.ts`、`manifest.ts`、`package-layout.ts`、`download.ts`、`delivery-service.ts`（后两者只被 import）。
- 未在任何已封存媒体包内新增文件；未创建任何磁盘产物（模块为纯函数，不落盘）。
- 未触碰用户 Host、未重渲染、未发外部数据、未调用付费服务、未安装模型、未跑全量/重型/GPU 测试。

## 先查是否已有同类实现（复用证据）

实际执行的检索与结果：

```
grep -rn "creator-handoff\|creatorHandoff\|CreatorHandoff\|release_notes\|releaseNotes\|attachment" \
  --include=*.ts --include=*.mts --include=*.json --include=*.md src tests contracts
→ 仅命中 `src/host/agent-driven/created-delivery-http.ts:37` 的 HTTP `Content-Disposition: attachment;` 响应头，
  与 `src/host/render/render-snapshot.ts` 的 `narralens.native_project_attachment@1.0`（快照闭包附件，不是交付包装）。

grep -rn "发布说明\|附件清单\|handoff" --include=*.ts --include=*.tsx --include=*.md src docs/agent-driven-v1
→ 无交付包装实现；命中 `src/app/m5/ClipEditRequestPanel.tsx`（改单请求文案，非本票）与一份流程文档。
```

结论：**没有可复用的同类实现**。最接近的现成实物是 `src/app/observation/DeliveryCard.tsx`（28 行 React 组件）：它只读 `Delivery` 并显示状态与一个"打开成片/下载"按钮，**没有**附件清单、**没有** QC 结论、**没有**脱敏，且绑定 `AgentWorkbenchClient`/`GatewayApiClient`，无法从 Host 侧或测试侧复用。因此本票为新增，但**复用了既有已验证的门**，未另造：

- 清单校验：复用 `validateDeliveryManifest`（`manifest.ts`）。
- 交付投影校验：复用 `validateAgentDefinition<Delivery>("Delivery", …)`（`agent-driven-validator.ts`）——即冻结 schema 中 `ready ⇒ manifest/artifact_ref/download_ref/qc=passed` 的既有规则。
- 记录↔清单一致性：复用 `recordMatchesManifest`（`delivery-service.ts`），未重写比较逻辑。
- 确定性摘要：复用 `canonicalJson`（`src/host/engine/source-digest-v1.ts`），未手写序列化。

## 实现要点（三条硬规则及其依据）

1. **不报出清单里没有的东西。** `Ref` 只有 `id/version/sha256`，**没有角色**。`supplement_refs` 的 id 形如 `<deliveryId>_sup0`（`render-snapshot.ts` / `committed-render-phases.ts`），清单层面无法判断它是字幕、封面、音频还是授权文件。因此每个 supplement 一律 `role: null`、不进"可取得"清单。若凭猜测写出"字幕"，创作者就会去找一个不存在的文件。
2. **只把真正取得得到的东西列为附件。** 现有下载路径 `openDeliveryDownload` 只服务 `receipt.manifest.media_ref` 对应的那一个文件（`download.ts:146`），supplement 没有任何路由。因此 `attachments` 只有成片一项；supplement 与 ffprobe/full_decode 证据进 `not_obtainable` 并带稳定原因码（`NO_SERVING_ROUTE` / `QC_EVIDENCE_NOT_AN_ATTACHMENT` / `DELIVERY_NOT_READY`）。
3. **公用说明不泄露绝对路径与凭据。** QC 的 `reason` 是媒体工具的自由文本（`qc.ts` 会把 ffmpeg stderr 前 300 字拼进 reason），其中会带媒体绝对路径与工作目录。`renderCreatorHandoffNote` 对每一条自由文本过 `redactPublicText`（盘符路径 / UNC / `scheme://` / 绝对 POSIX 路径 / 标注型凭据 / Bearer / `sk-` / 本 Host 的 `dl_`、`pkg_` 令牌），且**结构上**从不写入 `download_ref`。同时刻意不过度脱敏：`1920×1080`、`30/1 fps`、`mp4（h264 + aac）`、`snap_media_01` 原样保留（有专门用例锁定）。

标题**只由事实派生，不接受调用方传入**——调用方标题是唯一可能绕过引用、凭空声称附件的入口，因此本模块不提供该参数。

## module_cases（票据要求的五项，全部实跑）

| 票据要求 | 用例 | 结果 |
|---|---|---|
| 完整交付 | `the creator handoff of a complete delivery`（7 例）：快照/版本来源保留、成片规格、可取得附件仅成片、supplement `role:null` 且不可取得、ffprobe/full_decode 归为证据、QC=passed、清单与 `Delivery` 投影读出同一事实 | PASS |
| 可选附件缺失 | `…when optional attachments are missing`（2 例）：`supplement_refs: []` 时 `attachments` 只有成片、说明中**不出现** 字幕/封面/音频/subtitle/cover/audio 任一字样，并明确"没有别的可取得附件" | PASS |
| 交付受阻 | `…of a blocked delivery`（6 例）：`state=blocked` 无成片无附件；清单带 `block` 项即拒付；记录说 ready 也压不过清单的阻塞项；记录与清单不是同一交付（复用 `recordMatchesManifest`）即拒付；`preparing` 报 pending；无质检项报 `not_recorded` 且不声称通过；`warn` 不阻断但可见 | PASS |
| 同输入可重复生成 | `…is repeatable`（3 例）：两次构建 `toEqual` 且 digest 相同、说明文本逐字节相同；换快照则 digest 不同；digest 为 64 位十六进制 | PASS |
| 脱敏 | `the public note leaks neither a path nor a credential`（4 例）：含 `/mnt/c/...`、`C:\...`、`\\fileserver\share\...`、`token=hunter2`、`Bearer abc.def.ghi`、`https://…`、`dl_…` 的 QC reason 进说明后全部消失且出现 `[path]`/`[credential]`；handoff 本体保留原始 reason 供 owner 诊断；ready 与 blocked 两种说明都不含 download_ref；标识类文本不被误删 | PASS |
| 额外：拒绝非合同输入 | `…refuses what the contract refuses`（3 例）：非清单非交付值、未知字段、schema 拒绝的投影（`ready`+`qc=pending`）均抛 `CreatorHandoffError` | PASS |

合计 **26 tests，全部通过**。

## production_seam_cases / NOT_RUN

- **NOT_RUN**：真实 Host 路由接线、真实已发布交付包读取、真实 `delivery.read` → handoff 组合链、supplement 实际可取得性验证。本模块不打开文件、不连服务，因此没有真实磁盘/进程接缝可在模块测试内证明。
- **NOT_RUN**：全仓测试套件、`pnpm check`、Vite 构建（票据未要求；按 CLAUDE.md 重型/全量须 MAIN 资源预约）。
- 本票**不自签**独立外审、不自签阶段 PASS、不自签人验。

## actual_commands + exit + logs + artifact SHA256

均在 `Narralens-agents/main-integration` 下执行，Headless、无外部网络、无付费调用：

| 命令 | exit | 结果 |
|---|---|---|
| `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/manifest.test.ts`（入场基线） | 0 | 10 passed |
| `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/creator-handoff.test.ts`（首跑） | 0 | 26 passed |
| `./node_modules/.bin/tsc --noEmit`（首轮） | 0 | 无输出 |
| `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/creator-handoff.test.ts`（去重复说明 + 新增 `DELIVERY_NOT_READY` 后复跑） | 0 | 26 passed |
| `./node_modules/.bin/tsc --noEmit`（复跑） | 0 | 无输出 |
| `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/{manifest,delivery-service,download,published-package-store,qc}.test.ts`（邻近交付套件回归） | 0 | 5 files / 69 tests passed |
| `./node_modules/.bin/tsx /tmp/nl010-sample.ts`（渲染一份样例说明，人工目检；脚本已删除） | 0 | 输出符合预期，随后 `rm -f` |

产物 SHA256 见上表 changed_paths。无其他磁盘产物（无 pycache、无临时夹具残留；`/tmp/nl010-sample.ts` 已删除）。

## resource_reservation / cleanup

未申请也未占用任何资源预约：全程为纯函数模块测试与类型检查，无 ffmpeg/GPU/渲染/浏览器/网络。临时样例脚本写在 `/tmp` 并已删除；工作树除两条新增文件外无任何变化。

## limitations / contract_change_requests / integration_required

**局限（如实记录，非缺陷掩盖）**

1. supplement 的角色在清单层面不存在，因此首段**只能**报告"有 N 份补充文件、用途未记录、当前不可取得"。要真正交付字幕/封面/音频附件，需要后续增量：(a) 清单或收据承载角色；(b) 一条受控的 supplement 下载路由。两者都不在本票范围（"服务增量的选择由另一窗口负责"）。
2. 标题只由事实派生，不接受调用方覆盖——这是为堵住"凭空声称附件"的入口而做的取舍；创作者可读性靠规格与状态文本保证。
3. 仅凭清单输入时无法核验交付包是否仍已发布，模块在 `notes` 中明示该未核验事实，不冒充已核验。
4. `redactPublicText` 是模式匹配，不是完备的密钥识别；它覆盖本 Host 已知的令牌前缀（`dl_`、`pkg_`）与常见标注型凭据，但不含熵检测。**公用说明仍应按"不得外发"对待**。
5. 模块未接入任何路由/UI；`DeliveryCard.tsx` 未改动。

**contract_change_requests（提交 MAIN 裁决，本票不自行变更）**

- 若要让 supplement 成为可取得附件，需要在 `DeliveryManifest` 或 `PackageReceipt` 增补角色/可取得性字段——属公共合同变更，MAIN 单写入。

**integration_required（MAIN 接线）**

- 在既有 `delivery.read` 结果之上调用 `buildCreatorHandoff(delivery)`，或对已发布清单调用 `buildCreatorHandoff(manifest)`；对外文本用 `renderCreatorHandoffNote(handoff)`。
- 建议接线点（供 MAIN 判断，本票不改）：Host 侧只读投影/观测层，或工作台 `DeliveryCard` 之外的新增只读展示。**不得**把 `download_ref` 写进任何对外文本；它只留在 handoff 本体里，由受控下载路径使用。
- 接线后需由 MAIN 重跑真实组合链，并做未参与者独立复核。

## ordered_commits_to_integrate

本票**未提交**（保持 dirty，未 add、未 commit、未 push、未合 main）。待 MAIN/Codex 决定后按序集成两条路径：

1. `src/host/delivery/creator-handoff.ts`
2. `tests/agent-driven/media/creator-handoff.test.ts`

## declaration_ceiling / next_allowed_action

- 声明上限：**模块级（L1 pure）**——新增纯函数模块与其模块测试在当前工作树字节上实跑通过；不代表 Host 接线、真实交付链、supplement 可取得性、全仓或 V1 通过。
- 未做：独立外审、阶段验收、人验。均 `REVIEW_PENDING`。
- 下一步允许动作：交同目录 Codex 只读复核（未参与者），由 MAIN 决定集成接线与 supplement 增量是否立项。
- 429：本票全程未收到 429，未停票。
