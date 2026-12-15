# NL-010 / R4 剩余范围冻结摘要 R1

日期：2026-12-12  
范围：标题交付说明、附件读回、机器 QC/人工质量边界、Comfy 模板真实接入状态。  
封面专项由单独候选包冻结并已有独立复核 PASS；本文件不扩展或替换其范围。  
候选工作树：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`  
branch：`agent-driven/main-a-integration`；观察 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`。

## 1. 结论

- 标题候选只有在精确简报版本、可信回答和该 Run closure 全部绑定时才进入 delivery handoff；真实 Host/Gateway E2E 已通过。
- 成片下载、字幕/权利附件、可选封面附件均由既有 manifest 和授权附件服务提供；附件 ID 不接受路径输入。源素材和 Comfy 候选不会因参与剪辑自动进入交付附件。
- 机器 QC 包含完整性、编解码、帧数/时长、全流解码、supplement 和 cover bytes 等项目；画面/叙事/配音/语义字幕/事实主张仍需要人工判断，留给 NL-014 集中验收。
- 低磁盘空间是当前唯一已找到的生产 warning。该项作为非阻断 advisory 进入交付 QC/handoff；通用人类决策 warning 仍 fail closed。空间不可测/耗尽仍在预检阻断。
- 本地 6 个 Comfy 工作流候选当前摘要与既有盘点相符；另 2 个路径不存在。Narralens 目前没有 Comfy 模板注册和执行链路，本次无 Comfy 候选进入成片或交付。

## 2. 冻结与证据文件

本包 `NL010_R4_SCOPE_SHA256SUMS_R1.txt` 固定标题、交付/QC 实现源文件与测试的字节。封面子包继续以 `NL010_COVER_GATE_NEUTRAL_SHA256SUMS.txt` 作为独立冻结清单。补充范围报告：

- `NL010_TITLE_DELIVERY_HOST_E2E_EVIDENCE.md`
- `NL010_QC_ASSET_COMFY_SCOPE_AUDIT.md`
- `NL010_R4_INDEPENDENT_REVIEW_R1.md`
- `NL010_COVER_GATE_NEUTRAL_IMPLEMENTATION_EVIDENCE.md`
- `NL010_COVER_GATE_NEUTRAL_INDEPENDENT_REVIEW.md`

源文件和测试摘要必须通过各自清单逐项校验；本清单不是整个脏工作树的快照，不包含/吸收其余 dirty 文件。没有执行 `git add`、commit、push、reset、clean 或 stash。

## 3. 验证范围

1. 标题真实交付链：`tests/agent-driven/integration/delivery-handoff-ui.test.ts`，1 file / 1 test passed；另 `pnpm exec tsc --noEmit` 与 `git diff --check` exit 0。中途两次测试断言失败已在报告中记录，最终修复只改测试的 closure 版本和 Markdown 标题预期，生产代码未改。
2. 附件与 QC：`preflight.test.ts`、`qc-cover-item.test.ts`、`creator-handoff-attachments.test.ts`，3 files / 37 tests passed；低空间 advisory 与通用 warning gate 回归为 `render-snapshot.test.ts` 22 项及 `committed-render-phases.test.ts` 2 个匹配用例通过。`pnpm exec tsc --noEmit` 和 `git diff --check` exit 0。
3. 封面 Host 重开/Coordinator supplement/QC/附件读回：原始封面证据为 12 files / 98 tests passed，类型检查通过；其独立复核结论不替代本轮 shared-render gate 增量复核。本轮刷新后 cover SHA 清单为 `64d8d84299435546e6d0051836cad2faa4d331f467c94374ae2b365ab3e6f215`，50 项通过；复跑 cover QC 4/4。
4. 未跑全仓测试；没有打开浏览器/ComfyUI/GPU，没有正式成片渲染或人工审片。

## 4. 阶段门状态

canonical `Narralens/docs/execution/nl-010-services-delivery/R4_SLICE_ACCEPTANCE.json` 单独记录本轮 R4 完成证据，不纳入候选树源码清单。R1 复核前 SHA-256 `03dc0ba510152e85d9c492053670c5bc66491a0605b6d4668baa6d7469eec61e`；依据 R1 技术证据 PASS 完成门状态更新后 SHA-256 `22215ad48799f7f34e775056bb0e865ad6eebe29e14af798ce7637bee3c45e5a`。原三项范围保留于 `remaining_at_r1_start`，当前 `remaining=[]`、`stage_closed=true`、`independent_review_pending=false`；`human_acceptance=false`，人工审片仍归 NL-014。独立复核记录见 `NL010_R4_INDEPENDENT_REVIEW_R1.md`。

R4 技术证据复核已 PASS，阶段记录按技术门更新为 `stage_closed=true`；此状态不代表 `human_acceptance`，也不替代 NL-014 的集中人工验收。不得将未实施的 Comfy 工作流生产接入描述为已实现。
