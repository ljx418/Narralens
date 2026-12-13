# NL-011 预览选择按本轮任务锚定

执行期准备票，待任一现有实施窗口完成后复用。依据 [R2 独审 §3.4 / §8.3](V2_NL011_VERDICT_REPAIR_INDEPENDENT_REVIEW_R2.md)。实施根 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。当前 driver SHA `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56`。本票保持草案，发布前复核实际字节。

现有 `findPreviewJob` 依项目查询并按随机 job ID 排序，无法证明选中本轮 task 的预览。复用 `created_prepared_source.job_id`，把本轮 task job ID 和 project ID 传给选择器，从该 task 的唯一 source 查 `created_preview_input`。现有 preview 表对 prepared_source_id 主键约束已足够。取源时应识别零行与多行，不能用 INNER JOIN 把有歧义的源过滤成单行后误接受。当前 task 尚无 preview 时在已有预算内等待；多源、找错项目和缺本轮 task 时明确给拒绝／缺失原因。保持 read-only、Host enqueue、七步执行流程、PLAN 和 Route B 合同。

拟改 driver 以及一个可由默认 Vitest 导入的只读小函数和合同测试；避免 import driver 执行入口。测试用内存 SQLite 和实际查询，至少覆盖同项目旧 task 的预览 ID 排序更大、本轮源尚无预览、另一项目、本轮多源仅其中一条有预览、合法单源命中。跑仓库默认针对性测试与树内 `tsconfig.driver.json`。在新回执冻结 driver、共享函数和测试 SHA，保留 R2 旧独审。只用本地轻量测试，不启动 Host、PLAN、H5 或恢复操作。

## 派发前划定范围

- 既有 driver 只改 preview 查找调用与查询辅助函数接线。保留 R2 判据汇总及退出层。
- 可新建同目录 `nl011-v2-preview-selection.ts` 与 `tests/wave2/m3/nl011-v2-preview-selection.contract.test.ts`，两路径开工前确认不存在。实现回执只写文档根 `docs/process/V2_NL011_PREVIEW_SELECTION_WORKER_RECEIPT_R1.md`。
- 以单条只读快照查询覆盖 source 数量与预览关联。已有 source 行的本轮任务尚无 preview 时继续等待，但库读取故障与结构歧义写入各自可识别的退出证据。
- 代理独审与原生实施均不写这些路径。等其中一条任务线交付后复用窗口，保持并发上限。新 driver 冻结后需要核对它与两种工具身份写入的实际消费链。
