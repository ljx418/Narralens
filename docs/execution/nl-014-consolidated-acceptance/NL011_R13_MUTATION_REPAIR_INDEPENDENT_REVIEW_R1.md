# NL-011 R13 Mutation 修复独立复核 R1

日期：2026-12-11（Asia/Shanghai）  
范围：R13 两项 mutation 定点修复、测试捕获边界、机器归因报告、R11/R12 历史证据与按 mutation ID 去重。  
方式：未参与实现，只读复核；未运行测试、Host、candidate 或重型任务。  
结论：**BLOCKER=0 / MAJOR=0 / MINOR=0**。

本报告仅复核本票证据，不签署 NL-011、H5、NL-014 或 V1 PASS。

## 复核结论

### 1. 异常捕获范围与测试控制

- `only-the-first-segment-is-bound` 绿用例只捕获消息含 `they must correspond one to one` 的绑定拒绝；其余异常继续抛出。目标异常到达具名 `expect.fail`，健康路径继续构建并核对完整 native plan。原有 Host 负向控制仍保留，验证刻意的一段/一绑定请求被拒绝。
- `the-preview-receipt-is-asked-for-a-job-id` 的 `readFactsOf` 只捕获消息含 `no such column: r.job_id` 的读错误，并在具名 `expect.fail` 处失败；其他数据库错误、TypeError 和非目标异常继续抛出。健康测试仍覆盖 preview job、prepared source、receipt digest 与五个 slots；原有负向收据检查仍在测试文件中。
- 捕获通过错误消息中的精确目标边界进行区分。复核未发现把任意错误吞掉或把负向控制改绿的情况。

### 2. 两项 live mutation 归因与恢复

| Mutation | 期望/观察失败集 | 语义归因 | 恢复 |
|---|---:|---|---|
| `only-the-first-segment-is-bound` | 3/3 相同 | `exact`；全为 assertion，目标拒绝落在具名断言 `materialize-bindings.test.ts:328:12` | `restored=true`；before/after SHA 相同 |
| `the-preview-receipt-is-asked-for-a-job-id` | 10/10 相同 | `exact`；全为 assertion，目标读取拒绝落在具名断言 `preview-receipts.test.ts:533:12`，其余影响落在各自预期的语义断言位置 | `restored=true`；before/after SHA 相同 |

两份 runner 回执均为 `problems=[]`，无 suite/collection error。原始 mutation reporter 分别记录 8/3 和 13/10 的 passed/failed 用例数；运行红是 mutation 的预期结果，不是 runner 失败。此处判断来自现存 JSON、源码锚点与 receipt，不是本复核重新运行所得。

### 3. R11/R12 历史与总数

- R11 `SHA256SUMS.txt` 在归档目录校验：**197/197 OK**。R11 归档文件未改写。
- R12 回执、manifest、recompute、四项 live 结果的 SHA 与先前独审记录一致；R12 十项写集 SHA 已与 manifest `sha_after` 核对一致。未发现 R13 对 R11/R12 文件的改动。
- R13 expectations 是独立副本；变化限于两个目标 mutation 的相关用例锚点/类别，其他 mutation 的条目保持一致。R11/R12 的旧锚点和历史记录保留。
- 去重并集的计算成立：R11 harness 的 79 个 exact 中，owned-roots、idempotency-key、first-segment 三个 mutation 依据 R12 独审降级，R11 strict exact 为 76；R12 live 四个不同 mutation ID 后为 80；R13 live 两个新 mutation ID 后为 **82/82**。两项 R13 mutation 在旧口径中分别是已降级项或 mismatch，未与已计入 mutation 重复；`not_counted=[]`。

## 写集与边界

R13 ticket 允许两份测试文件和 `round13-evidence/` 新证据。R13 SHA 清单覆盖两份改动测试及该票新增证据，**13 项全部校验通过**。回执声明未改生产实现、通用 mutation runner/归因器、R11/R12 文件及其他项目阶段；复核未在票面材料中发现相反证据。

证据声明基于本票提供的 SHA 清单、R11 校验结果、R12 哈希记录与 R13 报告；本复核不扩展为全仓库变更审计。

## 证据路径与 SHA256

| 文件 | SHA256 |
|---|---|
| R13 回执 `docs/execution/nl-011-queue-recovery/round13-evidence/NL011_R13_ATTRIBUTION_CORRECTION_AND_TWO_FOCUSED_REPAIRS_RECEIPT_R1.md` | `784792095ade60ceb71d88b9ebba779d117ca472aeefc6f17041a6387cf75388` |
| R13 ticket | `06ce3dcb5c1bc87b0cc5ffb8608a3ec329f1eb42f89bf319c691b73f2411e3e2` |
| R13 expectations | `dc4fbc1ac6c3e78563aef8b118bbdda2af1d24ee11e396c018dee3286305ab73` |
| R13 recompute | `338eff37e6b0c57f7cd78b8d64b0f9e1bee2fac75c33fa8e4c98556ac0c1f9dc` |
| R13 union | `bad3d955c4752e05232f9871c5492d47a153be8663d8071cd90708d281f611c1` |
| First-segment live receipt | `dd4aeab2656373f90aed7c622fc4317d6a82f929270b75f2749522f1a16bbe4b` |
| Preview-receipt live receipt | `c47ffb574eed5ca3aa21e253c08a7bfc8460d3e744ae725e0f47f14edfaa02a8` |
| R13 SHA manifest | `75e000db0d175b5052bb16a778340c8c8351df72591534dad747c5d12383a44e` |
| `nl-011-v2-materialize-bindings.test.ts` after | `37a3031ca81406422e003ca94951b51dee56984d0ec46e28ec364ab55fda0859` |
| `nl-011-v2-preview-receipts.test.ts` after | `a6b4644485c610d6ead24de1f307d5cf4f5cb374849a8a293ded77bfec0baea7` |
| R11 SHA manifest | `590e57ab206ed796bb854b67f5a8530f08b1f017b36d7db98506f379784057e8` |
| R12 attribution manifest | `e9bd0bf374b256b039b9493ea5755c982d393f83aeb23e23922d6aef35ef0db6` |

## 阶段声明

R13 两项 mutation 修复与 strict ID union 证据可接受。此结论不等于 NL-011/H5 通过，也不构成 NL-014/V1 的验收或签署。
