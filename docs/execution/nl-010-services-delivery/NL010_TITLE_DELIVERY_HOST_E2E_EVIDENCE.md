# NL-010 标题进入交付说明：Host/Gateway 端到端证据

日期：2026-12-12  
候选工作树：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`  
Branch：`agent-driven/main-a-integration`  
HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`

## 结论与边界

此证据关闭“已确认标题进入真实 Host 交付说明”这一条测试缺口。测试使用真实 SQLite、Host、Gateway UI 会话、工作流、OpenFilm 本地诊断渲染、FFmpeg 全片质检及 `delivery.handoff.read`；没有打开浏览器或触发 GPU/ComfyUI。该测试不是视觉人工验收，也不关闭 NL-010 整体。

标题选择发生在最终简报版本写入后、Run 准备前，并通过真实 `question.put` 与 `question.answer.ui` 的可信工作台调用建立。交付说明必须展示该版本的首个标题候选，并标记“标题来源：创作者自述”。既有标题绑定规则继续拒绝从已变更简报版本借用旧标题。

## 命令与结果

```text
pnpm vitest run tests/agent-driven/integration/delivery-handoff-ui.test.ts
EXIT=0
Test Files 1 passed (1)
Tests 1 passed (1)
Duration 270.62s (test 252.389s)

pnpm exec tsc --noEmit
EXIT=0

git diff --check
EXIT=0
```

测试使用本地产生的 320×180、30 fps、60 秒诊断画面与合成音频，不代表真实创作内容、授权素材或人类审片。运行过程中可观察到单个 FFmpeg 子进程，单线程；测试结束后 Host fixture 清理了临时目录。没有启动浏览器/GPU/ComfyUI。

## 代码与证据摘要

- 修改：`tests/agent-driven/integration/delivery-handoff-ui.test.ts`
- SHA-256：`756ee8e3dd04f457e99b747c8af7edc76a8c31bc5e91cb61e1e759017d22ae1a`
- 测试覆盖：最终简报版本的可信标题候选 → Run closure → 实际 render Job → Host 授权 delivery read → Gateway workbench handoff note；交付说明含准确标题和可信来源标记；重复读取返回相同说明；既有身份、Origin、请求形状及媒体下载拒绝检查仍执行。
- 测试过程曾出现两次断言失败：第一次沿用旧简报版本答案，Host 正确回退为派生标题；第二次误把 Markdown 标题格式假定为“标题：…”，实际格式为 `# <标题>`。两处均修正后，最终原命令完整通过。失败原因不是生产代码修复；没有删除、伪报或覆盖失败事实。

## NL-010 总体状态

封面门中立候选范围仍为独立复核 PASS。该测试补强标题进入真实交付说明的证据；附件描述/字节读取仍由既有附件服务和 personal cover packaging Host 测试覆盖。R4 另外两项“完整质检规则及机器与人工处置边界”“按交付范围逐项核证其他素材与 Comfy 模板的真实增量”仍未关闭。canonical `R4_SLICE_ACCEPTANCE.json` 位于相邻 `Narralens` 工作树，本轮未触碰；不得据本报告将 NL-010 标记完成或开始 NL-011。

## R4 总体复核补充（2026-12-12）

本报告原结尾反映标题 E2E 捕获时的 R4 剩余项状态，保留为历史快照。此后 QC/素材/Comfy 盘点与封面附件证据已在 `NL010_R4_SCOPE_FREEZE_R1.md` 汇总，并登记到相邻 canonical R4 接受记录（当前 SHA-256 `03dc0ba510152e85d9c492053670c5bc66491a0605b6d4668baa6d7469eec61e`）。阶段仍未关闭，整体独立复核仍待完成。
