# NL-013 B2 Matrix A/B/C R2 独立复核

日期：2026-12-13  
结果：**NOT PASS — BLOCKER 1 / MAJOR 3 / MINOR 0**  
复核范围：静态复核冻结输入与 R2 候选文档；未运行测试、build、Host、媒体或 provider。

## 绑定对象

| 文件 | SHA-256 |
|---|---|
| `NL013_B2_MATRIX_A_STATE_REGISTER_R2.md` | `abc28f532444aa579692484fb406861d6d0e9e66e2646ae3451ffeac49ba5c68` |
| `NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md` | `fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9` |
| `NL013_B2_MATRIX_C_HISTORY_EVENTS_R2.md` | `f7010acb919c43e69925ebd5790ebf397213b7499252218ebc94b9539b8f9a39` |
| `NL013_B2_MATRIX_ABC_R2_REPAIR_RECEIPT.md` | `2c17e9f8a08a7ea860e7a4cf09a24116ec09d00eb175bbaac12d93bae43ee478` |

三份矩阵的完整文件摘要和前缀自证均与作者回执一致。字节完整性通过，但内容门未通过。

## Findings

### BLOCKER-01：Host 写入 DAG 跳过强制阶段

B R2 §5.2（约行 540–543）中，W-01 的成功后继指向 W-03，跳过 W-02 copy-equivalence 裁决；W-02 又指向 W-04，跳过 W-03 写前检查。相关边标为 `FW-*`，而矩阵将其定义为失败边。由此不能证明写前条件门控 Host 写入，B-BLOCKER-02 未关闭。

### MAJOR-01：失败谓词不互斥或不穷尽

B R2 §4.3–§4.4（约行 440–442、459–461）：`PF-03M` 可与 `PF-03H` 同时成立，未要求 HOLD 决策绑定同一包；`PE-04` 仅要求 start/end hash 均已登记，而 `PF-04` 可在 hash 不等时成立，成功/失败边因此可能同时可达。互斥性证明不足。

### MAJOR-02：B 的断言覆盖范围不足

B R2 §6.1（约行 628）明确把未带 ID 的散文断言排除在 615 行提取之外并留给后续 V-F/R9。冻结修复票要求完整覆盖 R8 的逐断言范围；作者自己的范围声明表明当前矩阵未覆盖全部要求。

### MAJOR-03：A/C 交叉映射遗漏状态

C R2 §5.1 声明覆盖 A 的 28 条 SR，但 A R2 §2 登记 SR-01 至 SR-33。交叉映射只到 SR-28，遗漏 SR-29…SR-33，故不能证明 A/C 全量关联闭合。

## 结论与限制

作者回执关于 B-BLOCKER-02、B-MAJOR-01 和跨矩阵完整性的关闭主张被上述反例否定。本复核不授权 R9、T-A2、Host 写入或任何生产任务，也不构成 MAIN 接受。按现行开发流程，同一矩阵包的修复循环暂停，先由 MAIN 完成根因复盘和流程调整，再决定是否另发整体修复票。
