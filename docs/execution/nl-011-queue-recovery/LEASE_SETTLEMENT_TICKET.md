# NL-011 · 通用提案作业续租与结算

按 QUEUE_RECOVERY_PREPARATION.md §3 A 开工。只持有 server.ts 的 proposal 创建/执行段与新 helper/测试，不改 server reaper、Job schema/store、合同、旁白或 B 票文件。使用现有 PersistentJobStore lease/attempt CAS，保证任务运行中续租且串行结算，确认续租失去时终止可中断的本票工作，迟到产物走原隔离路径。所有异常/成功/关闭路径清除心跳和相关信号；已取消、旧 attempt 或非本 worker 不得写成功。若现有存储接口无法原子完成，提出 MAIN 最小接缝并继续独立工作。

在本地 fixture 测跨越旧 30 秒租约、运行中被回收、晚到产物不晋升、关闭清理，以及未改公开约束。用短测试租约或受控时钟，禁止真实外部 provider、全量或重渲。给逐项证据、未覆盖和集成接口。遇429停此票。
