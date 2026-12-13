# NL-011 · 提案结果与作业结算原子可读

A 票已覆盖续租和迟到隔离。其遗留窗口要在阶段验收前关闭：禁止持久 proposal 在 lease 检查之后、最终 Job CAS 之前写入可被现有 read 打开的文件。MAIN 允许 A 实施者修改现有 Job store/revision store 的提案专用结算和 read 接缝，以及同一 server 的提案发布/读取接线、对应测试。其他 kind 和已有 callback 继续用原生命周期。B 票不持有这些文件。

优先复用现有 Job transaction：在获得 SQLite 写锁后按此刻时间验证该 Job 的 running、kind、owner、attempt、未过期；同一事务提交比较结果与已有终态+事件后才公开读取。可以把经现有 ProposalComparison 校验且有大小界限的结果放入已存在的版本化 provider_receipt_json，或以现有暂存语义存有摘要的引用。若选文件引用，必须证明提交前不可访问、提交后文件可由已持久化的记录恢复且没有可见成功丢产物的窗口。禁止用“先保存到可读目录，失败再删”冒充原子性。保持旧 FileComparison 读回和内存 JobStore 路径。如果读权威需适配已注入的 adapter，先确保所有 server/工作台/重放消费者均经过同一个读入口；报告旧文件兼容范围，不把隔离文件用于回退。

真 SQLite fixture 验证结算竞争写锁中失去 lease 后结果不可读、任一失败路径无成功事件；有效 lease 持久化后重开可读同一结果，旧格式仍能读、取消后迟到仍隔离。坚持单个有界测试集合，不调用外部 provider、浏览器或渲染。不要触碰 UI 取消、封面或附件工作。遇429停本票。
