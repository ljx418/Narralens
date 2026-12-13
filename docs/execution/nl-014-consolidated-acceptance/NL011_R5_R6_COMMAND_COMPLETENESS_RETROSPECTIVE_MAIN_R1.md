# NL-011 R5/R6 执行命令覆盖复盘与 MAIN 处置 R1

日期：2026-12-12（Asia/Shanghai）  
处置者：MAIN   
范围：readiness 文档闭包；不执行 PLAN、freeze、EXECUTE、Host、测试、构建或媒体任务。

## 结论

R6 独立复核为 **NOT PASS — BLOCKER=0 / MAJOR=1 / MINOR=1**。R6 不能进入 readiness PASS，H5 继续 **NO-GO / NOT_RUN**，`tool.version` 继续 OPEN 并阻断普通 H5 PASS。

这是 R4/R5/R6 readiness 连续复核中重复发生的执行步骤清单完整性问题。现在暂停对 R6 的局部修补；先修订冻结前流程门，再创建新候选。R4、R5、R6、两份独审和原始证据全部保留。

## 复核事实

| 候选 | 复核结果 | 发现 | 后续处理 |
|---|---|---|---|
| R4 | NOT PASS，见 `NL011_H5_PREPARATION_READINESS_R4_INDEPENDENT_REVIEW.md` | 输入 SHA/环境身份和执行判据未闭合 | 作为历史失败保留 |
| R5 | NOT PASS，B1/M0/m0，见 `NL011_H5_PREPARATION_READINESS_R5_INDEPENDENT_REVIEW.md` | PLAN 环境继承值未完整绑定 | R6 改用 `env -i` 和绝对工具路径 |
| R6 | NOT PASS，B0/M1/m1，见 `NL011_H5_PREPARATION_READINESS_R6_INDEPENDENT_REVIEW.md` | §5/§6 DAG 要求 baseline PLAN 与复原后的 `plan-final`，但 25 命令清单未列出；环境观察表漏 `NARRALENS_MEDIA_CAPACITY` | R6 保留；按新完整性门建立新版本，不再在 R6 上做局部补丁 |

R6 的准确候选 SHA-256：`5c88205e835406fbea56c59adb4344fd6359f5ec1446f0e63109c30205e41c82`。  
R6 独审报告 SHA-256：`cd767709b1928d77ae1021b2a2f57225b74a8db983b925e6e4442bfa5051c6f9`。

## 根因

每轮修订采用“对上轮 finding 定点补缺”的方式，作者核对的是已经被指出的条目，而不是从冻结文档的 DAG 反向生成完整动作集合。于是上一轮问题关闭后，未被指出的相邻步骤仍可漏出。R6 的静态语法解析和 25 条命令计数只证明已列命令可解析、数量符合作者表格，不能证明 DAG 与命令集合闭合。

流程责任在候选构建门缺少“DAG 节点 ↔ 执行账本”双向、逐节点覆盖检查；这不是增加一轮同样的逐句审阅可以解决的问题。

## MAIN 处置

1. 已在 `docs/process/04_VALIDATION_AND_HANDOFF_SPEC.md` 新增“冻结候选的执行步骤完整性账本”硬门，要求唯一节点 ID、精确命令/cwd/env、输入前置、stdout/stderr/exit 路径、判据、写集、停止与复原，以及 DAG/账本双向全集核对。
2. 新候选须新增 baseline PLAN、全树 plan-final、冻结前后 PLAN、环境观察和关闭收尾等 DAG 节点的精确命令行；不得以说明文字代替命令。将 `NARRALENS_MEDIA_CAPACITY` 纳入原值观察和 clean-environment 语义说明。
3. 新候选冻结后必须由未参与作者独立复核完整 DAG、命令账本和源 SHA；独审未 PASS 不得执行任何 PLAN/freeze/EXECUTE/H5。
4. 不改变既有授权：H5 未获运行授权；`tool.version OPEN` 仍阻断普通 PASS。 readiness 文档完成或独审通过都不自动授予运行权限。

## 范围与后续门

- NL-010 技术关闭、`human_acceptance=false`；集中人工验收仍留 NL-014。
- NL-012 通用 100+ 镜性能验证已按用户批准迁移 V2；历史覆盖率、未执行事实与六章 V1 内容质量要求保持原状。
- NL-013 根因复盘/MAIN 处置及 R3 有界矩阵重建票已完成；规范源候选独审 PASS 前，不编后继实施计划、不启动 T-A2/Host 写入。
- NL-014 集中包仍未就绪；不邀请用户进行阶段性人工验收。

本复盘只关闭“发现重复漏项后必须先修流程”的处理门，不代表 NL-011 readiness、H5 或项目 V1 已通过。
