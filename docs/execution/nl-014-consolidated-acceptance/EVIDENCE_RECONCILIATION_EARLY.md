# NL-014 · 早期证据对账说明（EVIDENCE_RECONCILIATION_EARLY）

机读件：`EVIDENCE_RECONCILIATION_EARLY.json`（format `narralens.nl014-evidence-reconciliation-early@1`）
来源清单：`REQUIREMENT_INTAKE.json`（sha256 `1f35664b1dfd8aeef9be9b3183e0499dbed7669af3a6e1d5a4bd3373211c4094`，本票未改动）
状态：**PREPARATION_ONLY**，`human_acceptance: false`。本文件不是验收结论，也没有替用户签署任何一行。

## 做了什么

把 intake 的 **40 条 individual_requirements + 6 条 original_p1** 逐行重绑到已封存的真实证据上：

- 原 ID 全部保留，40 条的 `id`/`release`/`scope` 与 intake 逐字一致、顺序一致（脚本核对通过）；6 条原 P1 在 intake 里没有 ID，用稳定序号 `P1-01..P1-06`，`scope` 原文逐字保留。
- 每行给出 `state`（该行在 intake 所标 release 上的证据强度）、`clauses`（行内子条款各自的状态）、`evidence_files`（相对 canonical 仓库根、**逐条在磁盘确认存在**）、`verified_steps`（实际做了什么、读到了什么值）、`remaining_acceptance`（还差什么）。
- 四种状态：`PROVEN_SPECIFIC` / `PERSONAL_V1_SUBSET_ONLY` / `ENGINEERING_NOT_HUMAN_VERIFIED` / `MISSING_OR_PENDING_NL010_013`。
- 46 行统计：PROVEN_SPECIFIC 11、PERSONAL_V1_SUBSET_ONLY 17、ENGINEERING_NOT_HUMAN_VERIFIED 11、MISSING_OR_PENDING 7。

## 已核实的证据与封存摘要

从磁盘重算并与回执逐字相符：nl-007 `acceptance/review.html` `05a7604f…`、`INDEPENDENT_NL007_FINAL.md` `171dacf9…`、`review-media/01-原版.mp4` `45ea1906…`、`review-media/02-图解修改版.mp4` `bc067771…`；nl-008 `review.html` `f5ff1681…`。

intake 的 19 条候选证据路径 **19/19 存在**；本文件新引用的 62 条证据路径 **62/62 存在**。

## Windows 可访问入口的真实位置

入口链在 **agents 工作树**，不在 canonical 仓库根：

`Narralens-agents/main-integration/Narralens-Personal-V1.cmd`（114 B）→ `tools/windows/Start-Personal-V1.ps1`（3180 B，只接受 `-CheckOnly` 与 `-CacheBudgetMiB 1536–3072`）→ `tools/launch-personal-v1.sh`（7911 B）。
canonical 侧只有 `docs/execution/nl-007-personal-v1/acceptance/Start-NL007-Workbench.cmd`，它用相对路径指向上面的工作树 CMD。**canonical 仓库根没有该 CMD，也没有那两个脚本**——集中验收若在 canonical 检出进行，用户点不到入口。

## 三个影响统一矩阵的发现

1. **intake 的 AD-E 标签没有原文**：AD-E01/02/03/05/06/07/08/09/10/11/14/15/17 的 scope 文本逐字相同（「V1仅个人固定制作路径与最小可用交互，原扩展条款V2」），AD-E04/12/13/19 只有「原完整体验规格后置V2」。没有逐行的原体验规格原文，这些行只能绑定到个人 V1 固定路径的最小可用交互，无法逐条区分；需要 MAIN 提供原文才能重绑。
2. **人验被显式延后到本阶段**：NL-009 `ADVANCEMENT_DECISION.json` 为 `technical_acceptance: PASS` + `human_acceptance: false` + `human_review: DEFERRED_TO_NL014_FINAL_CONSOLIDATED_REVIEW`；NL-010 是 `ACCEPTED_SCOPED_SLICE`（`stage_closed: false`），标题与附件独审仍要求返修。这些行只能记为「工程结果未人验」。
3. **长片侧未闭合**：NL-012 的 108 窗口方案已被 T1 实测否决（98/108 重复，去重后最多 42 个互异窗口），替代的 164 个互异 take 未冻结、c02 缺 613 帧（20.4 s），口径复核给出 97 的条件上界；NFR-05、AD-E16、P1-01 的稳定性判据只能记为待补。

## 边界

未改 intake 原件、生产代码、历史证据与任何既有裁决；未渲染、未起浏览器、未跑测试；未代用户签署。文中每条依据都可按 `evidence_files` 定位到具体工件或回执，不用通用整片或摘要替代对应动作。

`open_questions_for_main` 字段里列了 6 条需要 MAIN 裁定的问题（AD-E 原文、P1 编号、入口落点、NL-009/NL-010 阻塞与开人验的先后、NL-012 冻结时机、本件性质）。
