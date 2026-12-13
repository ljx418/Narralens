# NL-011 H5 · G5 已复核字节 pin 更新票 R1

日期：2026-12-11（Asia/Shanghai）

## 目的与授权

MAIN 只授权更新 NL-011 H5 驱动和 prepare 中 `FROZEN_MATERIALIZE_FIX` 的 `materialize-service.ts` SHA，使它等于已完成独立复核的 G5 修复字节。该接缝目前仍固定旧 SHA `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a`，而当前实现字节为 `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a`。

授权依据：

- G5 作者回执：`NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_REPAIR_RECEIPT_R1.md`，SHA-256 `050346deb401f39cf02d6ed12f42d851ce297717cf8a8d89382167e9095055bd`。
- G5 独立复核：`NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_CODEX_REVIEW_R1.md`，SHA-256 `4112f0c12076b37f226dc4cec4842335a9e316fb7ac295ed5b01245ac9172dba`。
- 票面执行前，作者必须重新计算被引用文件摘要并确认与上述 SHA 完全一致；任何一字节漂移都停止，不得猜测或自动重钉。

## 精确写集

只允许修改以下两个字段，其他字节必须保持不变：

1. `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` 中 `FROZEN_MATERIALIZE_FIX["src/host/materialize/materialize-service.ts"]`：旧 SHA 改为 `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a`。
2. `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` 中 `FROZEN_MATERIALIZE_FIX.materialize_service`：旧 SHA 改为同一新 SHA。

`comparison-identity.ts` 的既有 SHA `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` 保持不动。完整执行闭包仍由 `nl011-v2-freeze.ts` 对整个 `src/` 与 `docs/execution/nl-011-queue-recovery/` 树收集；不得缩小闭包、排除 G5 所改的 store 文件或放宽 guards。

## 验证要求

- 记录两目标文件与 `materialize-service.ts` 修改前/后的 SHA、字节数、差异；差异仅为上述两处 SHA 常量。
- 定点检查 driver 与 prepare 的新 SHA 一致；新 SHA 与当前 `materialize-service.ts` 文件摘要一致；comparison identity 常量仍等于当前文件摘要。
- 运行 NL-011 driver 的既有聚焦 typecheck 与 `nl011-v2-freeze` 直接相关测试（使用仓库现有命令，不扩大到全量套件）。落盘原始 stdout、stderr、真实 exit code；失败保留并报告，不改测试迎合结果。
- 只读核对完整闭包仍覆盖 `src/` 和 `docs/execution/nl-011-queue-recovery/`，并包含 `materialization-store.ts`、`persistent-job-store.ts` 的字节；不得把这些源文件误认为由单一 `FROZEN_MATERIALIZE_FIX` 字段代替整个闭包。

## 禁止事项与停止点

- 不运行 candidate build、Host、prepare、capture、PLAN、closure mutation、EXECUTE、媒体解码、浏览器、render、GPU 或长片任务；不改 H5 证据、round E 历史材料、`/tmp` 候选或 79 秒交付。
- 不修改生产源码、测试、schema、manifest、`nl011-v2-freeze.ts`、`REQUIRED_CLOSURE_FILES` 或任何超出票面文件；不提交、不推送、不 reset/stash/clean。
- 若源码摘要不再等于作者回执，或需要改动第三个文件，立即停止并返回实际状态，不扩写授权。
- 完成后仅交作者回执和精确 exit code；等待 MAIN 当前字节核验及未参与者独立复核。此票不冻结候选、不授权 H5 执行、不宣布 NL-011/H5/NL-014/V1 PASS。

Placement: this machine (local), the active Narralens integration worktree is hosted here.
