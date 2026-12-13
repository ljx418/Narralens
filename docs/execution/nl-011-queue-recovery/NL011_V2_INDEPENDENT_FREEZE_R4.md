# NL-011 v2 candidate f：MAIN 独立冻结记录

日期：2026-12-10  
签署角色：Codex MAIN（独立于该候选的实现者与独立复核者）  
范围：仅冻结 candidate `nl011-v2-candidate-e0dc8b8aaa4171de`，以便执行隔离的 NL-011 v2 Host 竞争验收；不构成 NL-011 阶段 PASS、产品验收或用户签署。

## 依据

- 独立复审：`docs/execution/nl-014-consolidated-acceptance/NL011_V2_CANDIDATE_CLOSURE_R4_REVIEW.md`，SHA-256 `06614626125d864d9cbc115e69d70855300f90414bb71f22c5de6307c221f9b8`，结论 B0/M0/m1。报告将结论限定于 candidate f，旧 candidate d 仍未隔离。
- 复核者对报告中的 17 项文件/产物哈希逐一复算，均匹配。
- 独立复核者最后一次聚焦测试为 27/27 PASS；报告保留一次未复现的 26/27 Node-version 断言失败为 MINOR。未将该弱项描述为不存在。
- 五项闭包变异均 `refused=true`、`restored=true`、`green_after_restore=true`；最终守卫变异命令 exit=0。

## 冻结对象

| 对象 | SHA-256 |
|---|---|
| candidate ID | `nl011-v2-candidate-e0dc8b8aaa4171de` |
| candidate SQLite | `3221604b670ae41d0c1960b1adf3e8a6888590cadf3858d7d45f26e8af3a1402` |
| prepared SQLite | `3221604b670ae41d0c1960b1adf3e8a6888590cadf3858d7d45f26e8af3a1402` |
| execution source manifest | `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd` |
| execution closure | `b77cfeb97cd7c6153d9e220102cb5e8652862191b3d7e3ef39293e74f9e8ef3e` |
| materialized dependency tree inventory | `74c7ca77fbccd2e8728d1e95facc24cc4bd14470dcbf1a16d7f1302346c7b845` |
| signed input sheet after freeze | `c0007cd76d084f49db2a539b3d1877dbc1f481dbcd464ccd3da886b5af57f3ca` |
| candidate capture after freeze | `468b1fe6d438ef9df3a2e97a82b6c05cd4d378b67b8bf183a069c42cbb6ed094` |
| post-freeze PLAN log | `a3b005471fbe5e0527bccefc350be009befe9f08f0dbb4977a384421f3b4c05f` |

## Freeze decision and boundary

MAIN set `source_pin.independently_frozen=true` and `frozen_by` in the isolated input sheet, and mirrored the attestation in the candidate capture. The frozen-by value binds this exact review hash. Post-freeze PLAN exit=0; all static and execute checks were green, including the independent source pin. PLAN at that time stated that execution was not run because the execute flag was absent.

## Execute attempt and outcome

The authorized bounded, isolated `NL011_ACCEPTANCE_EXECUTE=1` attempt used prep root `/tmp/nl011-v2prep.2026-12-10f` and exited **1** during `NarralensHost` construction with `RUNTIME_OWNERSHIP_UNVERIFIED`. The driver created `runtime/local-assets/storage` as 0755, then production `runtimeRoot()` correctly rejected it because this owned runtime must be 0700. No producer contention started. The immutable-by-decision candidate f is not retried; the failure log is `docs/execution/nl-011-queue-recovery/round4-evidence/round4-driver-execute.txt`.

After the failed run, the candidate and prepared SQLite main-file hashes both remained `3221604b670ae41d0c1960b1adf3e8a6888590cadf3858d7d45f26e8af3a1402`, and the acceptance process exited with no listener on the test port. This freeze record remains the valid record of candidate f's review and attempted run; it is not a stage PASS and authorizes no retry. Any fix must produce a new candidate and fresh independent review before a new freeze and execute.
