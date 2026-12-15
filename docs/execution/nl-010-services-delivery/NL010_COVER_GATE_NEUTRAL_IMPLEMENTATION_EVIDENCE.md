# NL-010 封面门中立闭环：实现与验证证据

日期：2026-12-12  
状态：COVER_SCOPE_REVIEW_PASS · NL-010 整体仍未关闭；不是 NL-010 整体 PASS 或阶段关闭声明。

## 1. 权威与候选边界

实施严格服从 `NL010_COVER_REVIEW_SCOPE_RULING.md`，SHA-256 为 `02472451456b9300e9f406460e1dadcbbfef97ca7565e3fd1ca540259a913de7`。旧 cover-stage / `personal-research-film@2` / RunGate 设计只作为历史材料；门中立范围在 `NL010_COVER_GATE_NEUTRAL_SUPERSESSION.md` 标记。本候选未修改模板版本、RunGate、章节进度、delivery stage、MCP Instance 版本或冻结数据库 schema。

代码候选位于 Orca 集成工作树：

- Windows：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
- WSL：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
- branch：`agent-driven/main-a-integration`
- HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`
- 共享工作树状态：458 项 dirty。此证据只冻结清单内 50 个 NL-010 封面相关文件；不表示整个工作树干净，也不吸收或提交其余工作。

文件清单与 SHA-256：`NL010_COVER_GATE_NEUTRAL_SHA256SUMS.txt`，当前清单 SHA-256 `41a6e77f3fecb84ddacc9abc35a5bfe345049eb65f63fdc37c1f207e695bf986`。复核后仅因 R4 状态说明更新而重算清单；未改候选实现/测试。冻结范围包含 ruling、supersession、封面 Host/Coordinator/快照/交付/UI 实现及本报告列出的 12 个测试文件。

## 2. 实现闭环

1. **候选与审核包**：候选从可信 Host 的个人短片当前 Run、已采用源和登记素材产生；候选集合、字节摘要及来源权利事实冻结后进入 `ReviewPackage(kind="cover")`。UI 只暴露包声明的 `accept`、`changes_requested`、`reject`。跨项目、过期 Run、候选字节漂移、路径逃逸与迟到决定走拒绝路径。
2. **可信确认与任务绑定**：客户端请求不得提交 `cover_binding`、候选路径或 digest。Host 从可信决定/确认和当前项目、Run、sample/adoption、快照与候选事实派生冻结 binding。新的真实 `render_snapshot` TaskPrepare 持久化该 binding；旧请求没有该字段时保持兼容，错误或客户端注入的绑定 fail closed。
3. **受控不可变补充快照**：单独的封面补充操作经现有 `ProjectCoordinator` 的 `snapshot_publish` 与既有 project transaction、内容寻址 `SnapshotStore`、CAS/幂等记录发布新修订。基础 film/timeline 保持原字节与几何；封面作为非场景 supplement，不创建 Run step/gate/Job，不覆盖旧快照或交付。封装事实绑定 producer lineage、binding、候选、来源和目标快照。
4. **交付与读回**：后续 delivery 使用新的 `render_snapshot` 任务。存在的封面需要匹配冻结字节摘要、字节数与权利事实；缺失封面 QC 为有理由的 `not_applicable`，不阻塞交付。封面附件从已发布 manifest 描述符取得，再经现有 review-media 安全读取路由（会话与 CSRF）读回并核对 SHA-256/长度。
5. **Host 重开证据**：正向集成测试关闭并重建 Host 后，重读同一 committed supplement 与绑定事实，再继续 delivery `render_snapshot`，验证 durable request、交付/QC 和附件字节读回。
6. **状态中立兼容**：个人封面 accept/补充发布不推进 Run/章节/RunGate/delivery 状态；`personal-research-film` 拒绝封面；旧 `local-short-film` cover gate 行为保留。

## 3. 验证命令与结果

以下为本次在上述 HEAD 和冻结候选内容上的实际验证：

```text
pnpm exec vitest run --config vitest.config.ts \
  tests/agent-driven/integration/personal-cover-packaging.test.ts \
  tests/agent-driven/integration/project-cover-task-prepare.test.ts \
  tests/agent-driven/media/qc-cover-item.test.ts \
  tests/agent-driven/media/project-cover-snapshot-authority.test.ts \
  tests/agent-driven/media/project-cover-decision-guard.test.ts \
  tests/agent-driven/product/cover-packaging-request-ui.test.tsx \
  tests/agent-driven/media/project-cover-adoption-authority.test.ts \
  tests/agent-driven/integration/project-cover-gateway-e2e.test.ts \
  tests/agent-driven/media/cover-supplement-closure.test.ts \
  tests/agent-driven/integration/project-cover-candidate-binding.test.ts \
  tests/agent-driven/integration/project-cover-candidate-production.test.ts \
  tests/agent-driven/integration/project-cover-candidate-retry-policy.test.ts
exit=0; 12 files passed; 98 tests passed; duration=492.03s

pnpm exec tsc --noEmit && git diff --check
exit=0
```

最慢的真实 Host 正向场景“publishes the accepted personal cover as a gate-neutral Coordinator snapshot”耗时约 131 秒；所在 `personal-cover-packaging.test.ts` 全文件 8/8 通过。TaskPrepare 文件 7/7、真实 Gateway 候选生产文件 6/6、UI 文件 10/10、QC 文件 4/4、不可变封装闭合文件 19/19、Host 快照授权文件 3/3；其余列明文件合并计入总数 98。

封存时，supercession 说明追加状态记录后，第一轮 SHA 核对发现其旧摘要失配；随后重算 50 项清单并复核，`sha256sum -c` 50 项全部 OK，`git diff --check` exit 0。此为证据文档更新导致的预期摘要刷新，不涉及生产文件。

此次仅运行上述封面范围测试与类型检查；没有声称全仓库测试、headed/human 验收或完整生产影片验收通过。

## 4. 核心门槛到证据映射

| 门槛 | 主要证据 | 结果 |
| --- | --- | --- |
| 工作台 preview 与三类决定，不伪造 gate、不开放通用 task.prepare | `cover-packaging-request-ui.test.tsx` | 10 项通过 |
| Host 从可信决定生成 TaskPrepare binding，客户端注入/跨 Run 拒绝且无副作用 | `project-cover-task-prepare.test.ts` | 7 项通过 |
| supplementary closure 只增加冻结封面，保留 film/timeline，校验路径、PNG、来源资产与权利 | `cover-supplement-closure.test.ts` | 19 项通过 |
| 真实候选生产、冻结、采用事实、漂移/重试守卫 | `project-cover-candidate-*`、`project-cover-adoption-authority.test.ts` | 列入 98 项总数 |
| 真实 Host 重开后读取 supplement，继续 render_snapshot，QC 与附件读回 | `personal-cover-packaging.test.ts` | 8 项通过；正向完整闭环在内 |
| research profile 拒绝、legacy gate 与无 cover 兼容 | `project-cover-task-prepare.test.ts`、`qc-cover-item.test.ts` 及既有 gate 用例 | 本次相关封面测试通过；本报告不扩展为其他 profile 的全仓门槛 |
| 有封面 QC 与缺失封面 not_applicable | `qc-cover-item.test.ts`、真实交付集成 | 4 项 QC 测试通过 |
| project/Run/version/candidate bytes 和来源事实核对 | Host authority、decision guard、candidate binding 测试 | 列入 98 项总数 |

## 5. 独立复核结论与剩余阶段状态

- 封面候选的独立复核已 PASS（BLOCKER 0 / MAJOR 0 / MINOR 0），实现者没有自签；复核结论和范围见 `NL010_COVER_GATE_NEUTRAL_INDEPENDENT_REVIEW.md`。用户未要求在本阶段做人工观片，本门没有进行人工审片。
- canonical 相邻工作树 `C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-010-services-delivery\R4_SLICE_ACCEPTANCE.json` 存在，SHA-256 `10c730251eb81c2f71ce901f2807ef847d322ac507bd4a085df30a5a925069f1`；其内容为 `stage_closed:false`、`human_acceptance:false`。`remaining` 原样仍列三项：“标题/封面候选及随包下载”“完整质检规则及机器与人工处置边界”“按交付范围逐项核证其他素材与Comfy模板的真实增量”。本次封面候选 PASS 没有修改该跨工作树验收记录，也不等于标题、附件和其余 QC/素材剩余项均已关闭。该文件未被修改。
- 封面范围已经独立 PASS，但 NL-010 整体仍未关闭；R4 剩余项需另行完成并获准。NL-011 尚未开始。
- 该 PASS 只覆盖门中立封面候选，不代表 NL-010 整体通过；当前 R4 记录的其他剩余项继续阻止阶段关闭。NL-011 尚未开始。

## 6. 可复核命令

在集成工作树根目录运行：

```bash
sha256sum -c docs/execution/nl-010-services-delivery/NL010_COVER_GATE_NEUTRAL_SHA256SUMS.txt
```

预期输出 50 个 `OK`。再执行上表的 12-file Vitest 命令及 `pnpm exec tsc --noEmit && git diff --check`。对审查结束前出现的任何文件变动，先重算清单并重跑受影响测试，再交审。
