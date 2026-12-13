# NL-011 R2 当前状态与后续门控（MAIN）

日期：2026-12-13（Asia/Shanghai）

## 当前结论

- ClaudeCode 的 readiness 关系闭包候选 R2 已交付。其自身结论是 **NOT_READY**，NL-011 为 **NOT PASS**；候选包完整性清单的 74 个条目逐项 SHA 校验通过。
- MAIN 已将 R2 固定供独立复核：冻结收据为 `NL011_READINESS_CLOSURE_CANDIDATE_R2_FREEZE_MAIN_R1.json`。候选包仍是未跟踪的独立目录，未修改产品源码或既有历史证据。
- 未参与者独立复核由 Orca Dispatch `ctx_3e468a8839ea` / Task `task_b133e97ecfc5` 运行中。复核结论尚未返回；冻结不代表独审通过。
- H5 仍 **NO-GO / NOT_RUN / 未授权**。没有运行 PLAN、runtime freeze、EXECUTE、H5、共享 Host 写入、媒体渲染、网络下载或 GPU/ComfyUI。

## R2 中明确保留的未关闭项

候选列出 22 项 OPEN/NOT_RUN：9 项 execution NOT_RUN、7 项 criteria 缺失、3 项 status fact、3 项 aggregate/static/overall。优先阻断点包括：

1. U1-7 与 F4-4 缺稳定 PLAN 行 ID、跨 PLAN 比较器及直接测试。
2. FND-01 source-lock 尚未进入执行；模板仍含手写 `len(files)==28` / `len(paths)==28`，且两个文件摘要已漂移。
3. FND-02 的 12 个容量消费者已进入 registry，但执行闭包仍未关闭。
4. `tool.version` 仍为 OPEN，缺普通 H5 PASS 的执行期 verdict consumer。
5. 树身份从 R8/R9 观察变为当前工作树（多出一个未跟踪测试文件）；候选没有把逐文件摘要夸大为整个历史树身份一致。

R2 中 C14 的首次完整性检查真实失败（20 条 source 未绑定）；作者补入关系后 C16/C17 为 0。该失败及修复保留，不能据最终校验通过推导 readiness PASS。

## R3 实施中的临时进度（未冻结）

ClaudeCode 已在 R3 新目录生成 registry generator，并报告中间结果先后变化：初版 43 条 assertion、23 条 verification（17 条已绑定、6 条 OPEN/unbound）、29 个 direct-test binding；随后修订为 18 条已绑定、5 条 OPEN/unbound、34 个 direct-test binding。已报告双向关系检查通过，以及 tool.version 阻断方向检查通过；该检查同时报告 `RULE_CONSUMER=ABSENT`，因此不能视为 tool.version 门已关闭。最新 transcript 表明 `make_manifest.py` 和严格/冻结两种模式的 integrity checker 正在编写；checker 设计要求哈希/字节数复算、manifest/index 路径集一致、拒绝任何未登记文件。该部分尚无完成命令结果。来源是 Dispatch `ctx_01502ea3da40` 的活动 transcript。**这些均为生成/局部检查临时输出**：尚无完整 R3 integrity/回归结果、OPEN 项定稿、最终证据包、冻结收据或独立复核；不据此改变 NL-011/H5 状态，也不预判 R3 是否 PASS。

## 后续顺序

1. 收到独审后，MAIN 核实是否针对冻结 SHA、是否全范围审查、是否存在 BLOCKER/MAJOR。若 NOT PASS，先开一个有界修复票；不执行 PLAN/H5。
2. 独审确认其 `NOT_READY` 结论完整、无过度声明后，再据 22 项重新安排 implementation ticket。优先闭合 PLAN 行 ID/比较器/直接测试、registry 派生的 source-lock 与执行模板/12 个容量消费者、`tool.version` verdict consumer；不得通过静态报表或手写数字替代运行时门控。
3. 候选实施完成后重新捕获、冻结、未参与者复核和 MAIN 接受；H5 仍需单独的授权门。
4. NL-013 仍按既定顺序处理根因处置与完整矩阵独审；不得启动 T-A2 或 Host 写入。两个技术门稳定后再刷新 NL-014，且 `human_acceptance=false`。

## 证据边界

此状态记录只说明包交付、包哈希自检和独审进行中。它不声明 NL-011 readiness/阶段通过、NL-013 通过、NL-014 ready、产品/V1 通过或人工验收通过。冻结记录和复核票分别固定了候选摘要与只读审查范围。

## 当前权威状态覆盖（2026-12-13）


本节覆盖本文前面“未参与者独立复核尚未返回”的历史状态描述；R2 原候选与冻结收据不变。

- Orca 独立复核 Task `task_b133e97ecfc5` / Dispatch `ctx_3e468a8839ea` 已结束，结论为 **R2 NOT PASS（BLOCKER=0 / MAJOR=3 / MINOR=1）**。结论来自该独立 Codex 复核回执；本工作区当前未找到单独落盘的复核报告文件，故以任务标识及此状态摘要追溯，不伪造报告路径。
- 三项 MAJOR：`tool.version=OPEN` 阻断普通 H5 PASS 的条件在 R2 中写反；requirement/verification/direct-test 的 `covers` 双向语义及锚点不闭合；冻结 integrity checker 未严格复算 INDEX 的 hash/bytes 且未拒绝未登记文件，存在 fail-open。MINOR：命令输入 SHA/身份绑定不足。
- ClaudeCode 的 R3 修复 Dispatch `ctx_01502ea3da40` / Task `task_9f6c1a8e31e1` 当前由 Orca `worker-show` 确认 `live / working`，终端 `term_97ccee1d8393e110a49830224d4df55a` 仍 active。R3 包尚在写入中；不得冻结、审查或据中间回执推断通过。
- R3 修复范围以 `docs/process/NL011_CLAUDE_EXECUTION_TICKET_R3_20261213.md` 为准。H5 仍为 **NO-GO / NOT_RUN / 未授权**；未运行 PLAN、runtime freeze、EXECUTE、Host 写入、网络/GPU/渲染。
- 下一步：等待 R3 worker 正常交付；MAIN 对账并形成独立冻结收据；只有候选冻结后才派未参与者独审。NOT PASS 时先根因修复。其后按 NL-013 已批准顺序推进完整矩阵及复核，最后重建 NL-014 集中验收包；`human_acceptance=false`。

## R3 中间进展（最终捕获与冻结仍未完成）

更新依据：ClaudeCode Dispatch `ctx_01502ea3da40` / Task `task_9f6c1a8e31e1` 的活动 transcript（2026-12-13）。

- 历史归档 `NL011_READINESS_CLOSURE_CANDIDATE_R3_HISTORY_ARCHIVE/evidence/commands/` 当前留存 `R3-08…R3-14` 共 7 条、28 个四件套文件。只读查找确认 `R3-01…R3-07` 共 28 个早期捕获文件在文档树中不存在；R3 worker 已被要求在归档和摘要里明确披露，不重建原始证据。
- R3 候选当前预捕获 strict 完整性检查为 **23 files / 0 drift / exit 0**。这只是该时点校验；之后若写入报告、脚本、捕获或锚点，必须重封并重新验证。
- 本地定向回归目前记录为 M01 12 cases / exit 0，M02 9 / exit 0，M03 29 / exit 0，M04 13 / exit 0；M01、M02 两个静态检查各 3 个 CASE / exit 0。M04 当前 13 项中，“真实候选捕获绑定”因尚无最终捕获而是 NOTE，不是 PASS；预计最终捕获存在时再重跑并核实。
- 最终捕获 `R3-15…R3-21`、最终报告/摘要数值、历史归档摘要、最终 INDEX/SHA256SUMS、strict+frozen 最终校验和 worker_done 尚未返回。候选仍由 ClaudeCode 独占写入；MAIN 不读写候选内容、不制作冻结收据、不启动独立复核。
- NL-011 readiness 和 H5 状态均不变：**NOT PASS / NOT READY；H5 NO-GO / NOT_RUN / 未授权**。这些包级回归不能证明 tool.version 的真实运行期 consumer，也不关闭 28 项 readiness OPEN。

## R3 交付复核更新（MAIN 初检，尚未冻结）

更新依据：Orca Dispatch `ctx_01502ea3da40` 于 2026-12-13 返回 `worker_done`；MAIN 在候选目录独立执行只读核对。

- R3 worker 已交付 51 文件候选包，`FREEZE_STATE.json` 明确 `CANDIDATE_FOR_MAIN_REVIEW`、`readiness_pass=false`、`h5_authorized=false`、`independent_review_claimed=false`，结论为 `NOT_READY / NOT_PASS`。候选不是 MAIN 冻结收据。
- MAIN 实际重跑 `verify_candidate_integrity.py --mode strict`、`--mode frozen`、`check_04_command_binding.py` 与 M01/M02/M03/M04 四组回归，全部 exit=0；strict/frozen 均为 51 listed files / 0 drift；命令绑定检查确认 7 captures，M01=12、M02=9、M03=29、M04=14（含实际候选四件套绑定正控）。这些结果只验证本票修复工具，不关闭 readiness OPEN，也不等于 NL-011 PASS 或 H5。
- MAIN 复算包外历史归档 `NL011_READINESS_CLOSURE_CANDIDATE_R3_HISTORY_ARCHIVE/SHA256SUMS.txt`，清单内 38 个文件均通过。`R3-01…R3-07` 缺失 28 个文件在候选与归档中均有如实披露，未重建。
- 发现并已退回修正：`00_EXECUTION_SUMMARY.md` §0 将未关闭项写为 30 条，§5 与唯一清单 `04_OPEN_ITEMS_R3.md` 列出 OPN-01…OPN-28，明细合计为 28 条。要求 ClaudeCode 修正文案计数、更新封存锚点，并对受影响输入使用新命令号重新捕获；旧证据须归档且保留取代映射，不能覆盖或放宽校验。Follow-up Dispatch `ctx_065abf14fdc1` / Task `task_31d69684f3bf` 已派发，候选暂不冻结、暂不独立复核。
- NL-011 继续为 **NOT PASS / NOT READY；H5 NO-GO / NOT_RUN / 未授权**。候选仍声明 43 条 readiness assertion 均未关闭，且含 5 条 `OPEN_UNBOUND`、运行期/聚合证据未执行等未决项。
- NL-013 R6R1 的独立复核只通过其局部 A/B/C 绑定与 edge-id 修复；R7 状态仍为 `WORKING_INCOMPLETE_NOT_FROZEN_NOT_INDEPENDENTLY_REVIEWED`。R7 的 topology 局部结果不能替代完整 S-02/S-03…S-09、findings 双向映射及未参与者完整独审；T-A2/Host 写入仍未授权。NL-014 仍非集中人验入口，`human_acceptance=false`。

## R3 计数修订后 MAIN 冻结（等待独审）

更新依据：ClaudeCode follow-up Dispatch `ctx_065abf14fdc1` / Task `task_31d69684f3bf` 已于 2026-12-13 返回 `worker_done`；MAIN 完成修订版候选重验并出具 [MAIN freeze R1](NL011_READINESS_CLOSURE_CANDIDATE_R3_FREEZE_MAIN_R1.json) 与 [MAIN recheck R1](NL011_READINESS_CLOSURE_CANDIDATE_R3_MAIN_RECHECK_R1.md)。

- 摘要 §0 的未关闭项数字已从 30 更正为 28；唯一清单 OPN-01…OPN-28 共 28 项。M01 回归新增两条防复发用例，并通过。
- 最终候选捕获集 `R3-31…R3-37` 七项均 exit=0。所有旧的 `R3-08…R3-30` 共 23 项、92 个四件套文件均在包外归档，`SUPERSEDED_BY.json` 提供逐项取代映射；归档清单 94 项全部复算通过。`R3-01…R3-07` 的 28 个早期文件仍缺失且已披露，不重建。
- MAIN 复跑 strict/frozen 均为 51 listed files / 0 drift；`check_04` 绑定 7 captures；M01/M02/M03/M04 四组回归全部 exit=0。candidate INDEX SHA-256 为 `350d9f03…e41057dc`，`SHA256SUMS.txt` 为 `64adcbcc…f074d7120`。
- 候选现由 MAIN 固定，未参与者独立复核已派给 `/root/nl011_r7_closure_inventory`，目前等待回报。冻结仅固定候选字节，不表示 NL-011 readiness 通过；R3 保持 `NOT_READY / NOT_PASS`，43 项 assertion 状态为 OPEN=41、AGGREGATE_NOT_RUN=1、STATIC_ONLY=1，未关闭数为 0。
- H5 仍 **NO-GO / NOT_RUN / 未授权**；未运行 PLAN、runtime freeze、EXECUTE、Host 写入、网络/GPU/渲染或高资源任务。NL-013 R7 仍未冻结且完整矩阵/独审未通过；NL-014 尚非人验入口，`human_acceptance=false`。

## R3 独立复核后状态更新（R4 隔离修复中）

更新依据：未参与 R3 实施的独立复核返回 **NOT PASS（BLOCKER=0 / MAJOR=1 / MINOR=0）**，完整记录见 [R3 独立复核 R1](NL011_READINESS_CLOSURE_CANDIDATE_R3_INDEPENDENT_REVIEW_R1.md)。

- 唯一 MAJOR：冻结候选完整性校验 S7 使用 `root.rglob("*")` 后仅计入 `path.is_file()`，可能漏掉未登记目录符号链接及其内容。R3 的 51 项包、历史 94 项归档和关键摘要均通过所声明的复核；这不抵消符号链接漏检。
- R3 冻结候选及 MAIN 冻结收据保持原样。未重建披露缺失的 R3-01…R3-07，也未覆盖历史捕获。
- 已将 MAJOR 作为单一有界修复票，续派给原 ClaudeCode 实施窗口：Orca Task `task_5eac7e41b83f` / Dispatch `ctx_fffb3f6409e3`，终端 `term_f62ab701230a3b4f0015428295f6485a`。目标是建立隔离 R4 候选，拒绝所有包树符号链接、增加真实目录链接负例、重封并重捕受影响证据；当前尚未交付。
- R4 返回后由 MAIN 核验候选字节及捕获，再冻结并交未参与者复审。R3 独审 NOT PASS 不得被历史 MAIN 冻结误读为放行；NL-011 仍 NOT PASS/NOT READY，H5 仍 **NO-GO / NOT_RUN / 未授权**，禁止 PLAN、runtime freeze、EXECUTE、H5 和 Host 写入。
- NL-013 的完整矩阵/来源处置/独审仍未通过；不启动 T-A2/Host。NL-014 仍非集中验收入口，`human_acceptance=false`。
