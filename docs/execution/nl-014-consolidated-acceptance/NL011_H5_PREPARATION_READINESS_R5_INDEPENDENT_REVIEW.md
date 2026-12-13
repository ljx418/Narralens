# NL-011 H5 readiness R5 独立复核

复核日期：2026-12-12（Asia/Shanghai）  
复核者：未参与 R5 撰写的独立 Codex 复核者  
对象：`NL011_H5_PREPARATION_READINESS_R5.md`  
对象 SHA-256：`b0d65d4495675dc5ea76e3a18cd4b57888ee072f5c0f60cc184be7646a32249a`

## 结论

**NOT PASS — BLOCKER=1 / MAJOR=0 / MINOR=0。** R5 不得进入 H5 readiness PASS；H5 继续 **NO-GO / NOT_RUN**。

## 正向确认

- R4 的完整 SHA 和来源关系缺口大体已补齐。复核者抽核 fake-runner、pnpm-lock、resolved React README、wave2-types 的摘要，与其读取的集成树字节一致；R5 诚实标明来源工作树很脏、采集非原子，不把它误称为冻结树。
- `tool.version=OPEN` 明确阻断普通 H5 PASS，且 R5 没有签发豁免。
- 路线 B 为五项变异分别列出 mutation、PLAN、原字节复原、复原后 PLAN，并指定单独 stdout/stderr/exit 路径及 PREP 工作目录。
- 阶段 DAG 顺序明确；readiness 复核通过不自动构成执行许可。

## BLOCKER-01：PLAN 的实际执行环境没有完整绑定

**位置：** R5 §5.2、§6.2（PLAN 命令模板及 M-A-2…M-E-4）。

**事实：** R5 只记录/清理三项 `NL011_ACCEPTANCE_*`，未控制被 PLAN 子进程继承的 `PATH`、`NODE_OPTIONS`、`NODE_PATH`。前者决定解析到哪个 `node`，后两者可能在 driver 运行前加载代码或改变模块解析。driver 还直接读取 `NARRALENS_DELIVERY_ROOT` 与 `NARRALENS_ENABLE_RESEARCH_PROFILE`，当前 R5 未记录、清理或显式绑定这两项。结果是同一份命令文字无法证明运行了相同工具、相同模块集合及相同 delivery/research-profile 行为。

证据定位：集成树 `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` 第 532 行读取 `NARRALENS_DELIVERY_ROOT`，第 1554 行读取 `NARRALENS_ENABLE_RESEARCH_PROFILE`；driver 第 191–195 行读取 PREP、EXECUTE、PORT、DEADLINE、EVIDENCE，第 400–418 行使用 PATH 查找工具。R5 §5.2 仅列三项授权变量，§6.2 的每条 PLAN 也只 `env -u` 这三项。

**修复要求：** 保留 R5 原件和本复核。新候选需要定义各阶段的环境白名单；固定并记录绝对 Node 可执行文件及 SHA、受控 `PATH`、`HOME`、`TMPDIR`、locale/timezone；显式移除 `NODE_OPTIONS`/`NODE_PATH` 以及其它未批准环境；对 `NARRALENS_DELIVERY_ROOT` 和 `NARRALENS_ENABLE_RESEARCH_PROFILE` 记录预期值并在每个 PLAN 命令中强制一致；逐条更新路线 B 唯一命令与三联证据。仅补一段一般原则、但不改命令实际环境，不足以关闭此项。

## 未执行项与授权边界

本复核没有运行 PLAN、freeze、EXECUTE、H5、Host、测试、构建、媒体或重型任务。R5 NOT PASS 不授权以 R5 或 R6 执行任何运行时步骤；未来 readiness PASS 仍须独立 MAIN 授权各阶段。
