# NL-011 H5 · G5 已复核字节 pin 更新 · 作者回执 R1

日期：2026-12-11（Asia/Shanghai）
票面：`NL011_H5_G5_PIN_UPDATE_TICKET_MAIN_R1.md`（SHA-256 `0ca87694f137159e3000db5e0c1821685ae64c2d2a3776aa3e1e69515a3a0b66`）
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（本机，integration worktree）
证据目录：`docs/execution/nl-011-queue-recovery/nl011-h5-g5-pin-update-evidence/`

## 0. 执行前的授权依据核对（先于任何写操作）

票面要求：执行前重新计算被引用文件摘要，与票面 SHA 完全一致；任何一字节漂移即停止。
先重算，再写；两者一致才继续。

| 被引用文件 | 票面所写 SHA-256 | 本次重算 | 一致 |
|---|---|---|---|
| `NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_REPAIR_RECEIPT_R1.md` | `050346deb401f39cf02d6ed12f42d851ce297717cf8a8d89382167e9095055bd` | `050346deb401f39cf02d6ed12f42d851ce297717cf8a8d89382167e9095055bd` | 是 |
| `NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_CODEX_REVIEW_R1.md` | `4112f0c12076b37f226dc4cec4842335a9e316fb7ac295ed5b01245ac9172dba` | `4112f0c12076b37f226dc4cec4842335a9e316fb7ac295ed5b01245ac9172dba` | 是 |
| `src/host/materialize/materialize-service.ts`（票面所称「当前实现字节」） | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | 是 |

三份全部逐字节一致，因此继续执行。没有猜测、没有自动重钉。

## 1. 改动内容（精确写集，只有两处 SHA 常量）

改动前，两目标文件在 Git 中是**未跟踪**文件（`git status --porcelain` 为 `??`），因此
`git diff` 对它们恒为空。为使「改动前字节」可被独立复核，本轮把改动前的字节**反向重建**
后逐字节自证：见 §4。

| 文件 | 字段 | 改动前 | 改动后 |
|---|---|---|---|
| `nl011-v2-materialize-host-driver.ts:179` | `FROZEN_MATERIALIZE_FIX["src/host/materialize/materialize-service.ts"]` | `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` |
| `nl011-v2-materialize-host-prepare.ts:75` | `FROZEN_MATERIALIZE_FIX.materialize_service` | `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` |

`comparison-identity.ts` 的既有 SHA `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775`
在两个文件里**各出现 1 次且保持不动**。

**没有改动第三个文件。** 全仓库中仍出现旧 SHA 的其余位置，全部是历史证据材料
（`NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md`、`NL011_V2_HOST_DRIVER_CONTENTION_RECEIPT.md`、
`nl011-claim-observer-evidence-attempt3/scope-manifest-*.tsv`、`round*-evidence/*`、
`NL011_H5_G5_PIN_UPDATE_TICKET_MAIN_R1.md`），票面明确禁止改这些，故未改。
生产源码、测试、schema、manifest、`nl011-v2-freeze.ts`、`REQUIRED_CLOSURE_FILES`
均未触碰。

## 2. 改动前/后 SHA、字节数

| 文件 | SHA-256（改动前） | SHA-256（改动后） | 字节数（前） | 字节数（后） |
|---|---|---|---|---|
| `nl011-v2-materialize-host-driver.ts` | `fd38c2c0f1e3d0ef0bbbd971a737eb6c6a4e77356c4d1b23cc91acce66aca56f` | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` | 166255 | 166255 |
| `nl011-v2-materialize-host-prepare.ts` | `4750f58735b3870cee41538333745d2869db79547069fed6ff39627966a267c0` | `57630fcc78256d37c12820c51b00b7f76f4360601d63bf20f8dcba23b45c6921` | 41605 | 41605 |
| `src/host/materialize/materialize-service.ts` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | 48258 | 48258 |

字节数不变，因为新旧 SHA 同为 64 个十六进制字符。**生产文件
`materialize-service.ts` 本轮未被写入**：其字节在本轮前后逐字节相同，
且其 mtime（12-11 05:42:32）早于本轮第一处写入（06:40:39）约 58 分钟——
它是 G5 轮的改动，不是本轮的。

## 3. 差异：只有那两处 SHA 常量

`diff-driver.patch` 与 `diff-prepare.patch` 是落盘的 unified diff，每个文件只有
**一个 hunk、一行减一行加**（§4 的反向重建自证这两份 diff 所依据的字节就是改动前字节）。

```
--- reconstructed-before-driver.ts
+++ nl011-v2-materialize-host-driver.ts
@@ -176,7 +176,7 @@
 const FROZEN_MATERIALIZE_FIX = {
   "src/host/materialize/comparison-identity.ts": "87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775",
-  "src/host/materialize/materialize-service.ts": "2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a",
+  "src/host/materialize/materialize-service.ts": "239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a",
 } as const;
```

prepare 的对应 hunk 在 `@@ -72,7 +72,7 @@`，键名为 `materialize_service:`。

## 4. 改动前字节的反向重建与逐字节自证

`reconstruct_before_bytes.py`（只读）把当前字节里的新 SHA 换回旧 SHA 一次
——脚本先断言新 SHA 在该文件中**恰好出现 1 次**，所以替换是唯一的、无歧义的——
然后打印重建结果的 SHA-256。重建 digest 等于 §2 记录的改动前 digest，即证明
「当前字节」与「改动前字节」之间**恰好只差这一处替换**。

```
PASS driver   :: current=a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a (166255 bytes)
                 reconstructed_before=fd38c2c0f1e3d0ef0bbbd971a737eb6c6a4e77356c4d1b23cc91acce66aca56f (166255 bytes)
PASS prepare :: current=57630fcc78256d37c12820c51b00b7f76f4360601d63bf20f8dcba23b45c6921 (41605 bytes)
                 reconstructed_before=4750f58735b3870cee41538333745d2869db79547069fed6ff39627966a267c0 (41605 bytes)
SUMMARY: 0 of 2 reconstruction(s) failed
```

退出码 0。重建出的两份「改动前」文件已落盘为
`reconstructed-before-driver.ts` / `reconstructed-before-prepare.ts`，MAIN 可自行重算。

## 5. 定点一致性检查

`check_pins.py`（只读，12 项全过，退出码 0；原文见 `pin-checks.stdout.txt`）：

| 检查 | 结果 |
|---|---|
| driver 抽取出的 pin == `239912b8…5729a` | PASS |
| prepare 抽取出的 pin == `239912b8…5729a` | PASS |
| driver pin == prepare pin | PASS |
| 新 pin == 票面所给新 SHA | PASS |
| 新 pin == 当前 `materialize-service.ts` 文件摘要 | PASS |
| driver 的 comparison identity 常量未动，仍 == `87e277d1…7775` | PASS |
| prepare 的 comparison identity 常量未动，仍 == `87e277d1…7775` | PASS |
| comparison identity 常量 == 当前 `comparison-identity.ts` 文件摘要 | PASS |
| 旧 SHA 已不在 driver 中 | PASS |
| 旧 SHA 已不在 prepare 中 | PASS |
| `materialize-service.ts` 本轮前后字节未变 | PASS |

## 6. 完整执行闭包的只读核对（未缩小、未排除 store 文件）

`check_closure.ts`（只读）调用生产收集器 `nl011-v2-freeze.ts` 的 `collectClosure()`，
对当前工作树收集一次（它只走与哈希，不写任何东西），退出码 0，
原文见 `closure-checks.stdout.txt`。

- 闭包路径 `src/`：**381** 个文件，仍覆盖。
- 闭包路径 `docs/execution/nl-011-queue-recovery/`：**1642** 个文件，仍覆盖。
- `contracts`、`fixtures/d1-30s`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、
  `package.json`、`pnpm-lock.yaml`、`tsconfig.json`：均仍在闭包中。
- 闭包文件总数：落证据前 2112，最终 **2140**；差额 28 全是本轮新增的证据材料
  （证据目录 27 个文件 + 本回执 1 个，均位于 `docs/execution/nl-011-queue-recovery/`
  之下，故进入该闭包路径）。
  **`src/` 的 381 个文件数不变。**

两个 store 文件**各自以自己的字节**在闭包里，不是被某个 `FROZEN_MATERIALIZE_FIX`
字段代替：

| 文件 | 闭包内摘要 | 磁盘摘要 | 一致 |
|---|---|---|---|
| `src/host/materialize/materialization-store.ts` | `ea4df74e6a0d2b5c69b1154efd01219b436b3bc302db88b462c34697c3c3b44e` | `ea4df74e6a0d2b5c69b1154efd01219b436b3bc302db88b462c34697c3c3b44e` | 是 |
| `src/host/persistent-job-store.ts` | `16ff80c1aa33148faf3b6e73d2c6ddbe3711345c69b0973a3b51e66e491a86bb` | `16ff80c1aa33148faf3b6e73d2c6ddbe3711345c69b0973a3b51e66e491a86bb` | 是 |

`materialize-service.ts` 也在闭包中，摘要正是新 pin
`239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a`。
两个被改的驱动文件本身也在闭包里（driver `a4adf16d…63a`、prepare `57630fcc…6921`），
即被改的字节同样被冻结覆盖。`REQUIRED_CLOSURE_FILES` 计数 26，未改，
仍列名 driver 与 prepare。

## 7. 运行的命令与真实 exit code

完整命令、退出码与原始 stdout/stderr 文件对照见 `EXITS.md`；摘要：

| # | 命令 | exit |
|---|---|---|
| 1 | `sha256sum` 两份被引用的 G5 文档 | 0 |
| 2 | `sha256sum src/host/materialize/materialize-service.ts` | 0 |
| 3 | **改动前** `./node_modules/.bin/tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | 0 |
| 4 | **改动前** `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-freeze.test.ts` | 0 |
| 5 | **改动后** 同 3 的 typecheck | 0 |
| 6 | **改动后** 同 4 的 freeze 测试 | 0 |
| 7 | **改动后** 七个 NL-011 v2 聚焦测试文件 | 0 |
| 8 | `python3 -I reconstruct_before_bytes.py` | 0 |
| 9 | `python3 -I check_pins.py` | 0 |
| 10 | `node --import tsx check_closure.ts` | 0 |
| 11 | `python3 -I audit_receipt.py`（对本回执所有声明做磁盘复核） | 0 |

- #3 基线 typecheck：exit 0，stdout 与 stderr 均为空。
- #4 基线 freeze 测试：exit 0，`Test Files 1 passed (1)`、`Tests 27 passed (27)`。
- #5 改动后 typecheck：exit 0，stdout 与 stderr 均为空（与基线同）。
- #6 改动后 freeze 测试：exit 0，`Test Files 1 passed (1)`、`Tests 27 passed (27)`（与基线同）。
- #7 七个 NL-011 v2 聚焦文件：exit 0，`Test Files 7 passed (7)`、`Tests 146 passed (146)`。
  stderr 只有 Node 的 `ExperimentalWarning: SQLite is an experimental feature`，是提示不是失败。

先跑基线再改，是为了能区分「新引入的失败」与「既有的失败」：四项在本轮前后完全一致，
没有失败被掩盖，也没有为了让结果好看而改测试。

## 8. 未做的事（按票面禁止事项逐条）

未运行：candidate build、Host、prepare、capture、PLAN、closure mutation、EXECUTE、
媒体解码、浏览器、render、GPU、长片任务。
未修改：H5 证据、round E 历史材料、`/tmp` 候选、79 秒交付、生产源码、测试、schema、
manifest、`nl011-v2-freeze.ts`、`REQUIRED_CLOSURE_FILES`，以及票面两个文件以外的任何文件。
其中 `nl011-v2-freeze.ts` 本轮前后摘要均为
`7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec`（与闭包收集到的
同一条目一致），可据以核对该文件未被触碰。
未提交、未推送、未 reset/stash/clean、未改动分支。
本轮新增的文件只有：两个证据目录下的证据材料与本回执（见 §9 文件清单）。

## 9. 本轮落盘的文件

被改的两个文件：

- `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`
- `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts`

新增的证据（`docs/execution/nl-011-queue-recovery/`）：

- `NL011_H5_G5_PIN_UPDATE_RECEIPT_R1.md`（本文件）
- `nl011-h5-g5-pin-update-evidence/EXITS.md`
- `nl011-h5-g5-pin-update-evidence/reconstruct_before_bytes.py`
- `nl011-h5-g5-pin-update-evidence/check_pins.py`
- `nl011-h5-g5-pin-update-evidence/check_closure.ts`
- `nl011-h5-g5-pin-update-evidence/reconstructed-before-driver.ts`
- `nl011-h5-g5-pin-update-evidence/reconstructed-before-prepare.ts`
- `nl011-h5-g5-pin-update-evidence/diff-driver.patch`
- `nl011-h5-g5-pin-update-evidence/diff-prepare.patch`
- `nl011-h5-g5-pin-update-evidence/` 下的 18 个 stdout/stderr 原始输出文件
  （该证据目录共 27 个文件）

## 10. 本回执不宣称的事

本票**不冻结候选**，**不授权 H5 执行**，**不宣布 NL-011 / H5 / NL-014 / V1 PASS**。
本轮只做了一件事：把两个 `FROZEN_MATERIALIZE_FIX` 字段的 `materialize-service.ts`
SHA 更新为已完成独立复核的 G5 字节，并把改动前后的字节、差异、闭包核对、命令与退出码
如实落盘，等 MAIN 做当前字节核验、并由**未参与者**做独立复核。
本作者是本次实现的参与者，不自签独立复核，也不签独立外审。
