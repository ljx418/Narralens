# NL-011 · 隔离驱动的证据目录与诊断分流

供独审的命令增量，未授权 A-3、A-4、A-5。保留 [R7](../execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md) 和 [R2](V2_NL011_MAIN_FREEZE_R2.json) 原件。以下均为独立探针，无真实 PLAN、Host 或渲染结果。

## 路径冲突

[驱动](../execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts) 第 205、534、1659 行要求证据在 PREP 内。R7 第 329、541 行却指向外部 EVID。使用[实际守卫](../execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts) judgeRootContainment 只读测试第二轮路径，原路径拒绝，PREP/evidence/v2-materialize 通过，../escape 和同前缀兄弟目录拒绝。

PLAN 全部 ID 和未来 E-1 的 NL011_EVIDENCE_DIR 统一指定为驱动默认目标 "$PREP/evidence/v2-materialize"。核实父目录实际路径逐级无链接且在独占 PREP 中，目标不存在且非悬空链接。PLAN 不创建目标，每次返回后再次确认不存在。EVID/steps 原始三联和 EVID/route-b 备份位置不变。E-1 仍需单次另签，将这一实际写集列入授权，执行后按原相对结构逐文件核摘要归档到独占 EVID/E-1.driver-evidence。不得改守卫、混用目录或伪造结果。

## 仅 PLAN 的 Node 诊断

Node v22.22.1 导入 node:sqlite 时写出两行警告，污染 U1。保留 R7 plan_driver 的 ID 白名单、清洁环境和独占目录，创建目录须原子拒绝已存在项。仅在 "$NODE_BIN" 后、--import tsx 前插入参数
`--redirect-warnings="$EVID/route-b/${id}.driver-evidence/node.warnings"`。
目录内只接收这一常规文件，原字节归档。逐字匹配以下两行含末尾 LF，PID 为正十进制，其余不得有差异。缺失、追加或写入失败即停。应用 stderr 不过滤，仍按原步骤判断。不得对 EXECUTE 增加该参数。

```text
(node:PID) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
```

同一清洁环境以 --import tsx 导入 SQLite 并打印 sentinel，分流后 stderr 只余 sentinel 与 LF。再注入 process.emitWarning("unexpected")，额外警告被判拒绝。两例均退出 0，证明需检查诊断文件内容。未改冻结代码或 U1/F4 断言。
