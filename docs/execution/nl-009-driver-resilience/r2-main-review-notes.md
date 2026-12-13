# MAIN 复核补充

请在现有修复票覆盖以下边界。

- `observeCacheProcessIdentity` 的 gone 结果明确是 identity:null。若在判断 gone 之前因 identity 为 null 提前返回，会挡住自然退出且进程组为空时的正向路径。请用真实自然退出 helper 覆盖。
- 核对 SID 和进程组复用。SIGTERM 后再按裸 PGID 发 SIGKILL 有等待窗口，可能向已复用的组发信号。优先让 Host 只读取既有 supervisor 结果并核实旧作业进程组已静默，有存活或无法归属则拒绝重试。若确需终止，复用能确认目标身份的受管路径。
- 在持久绑定成功前，子进程必须等待许可才可启动媒体。覆盖父端死亡和绑定失败时子端退出。
