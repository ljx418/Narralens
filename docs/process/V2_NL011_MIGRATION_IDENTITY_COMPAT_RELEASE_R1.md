# NL-011 迁移身份兼容实施票

采用原生独审 §6.2 方案 B，保留已发布的历史身份，不重签发数据库收据。按 V2_NL011_MIGRATION_IDENTITY_COMPAT_DRAFT.md 的四文件基线和验收执行。原生独审 SHA 1624dfbca97fda60f4999f8c16c6ecaa11162595190176e130336cc8bc38a45f。实施根 Narralens-agents/main-integration，文档根 Narralens。

只允许修改草案四文件及现有 tests/agent-driven/media/offline-guard.test.ts（基线 SHA 680a102c92cd20d06a3e2fc5bea09b6184678059c6d1db1790265af805380ce8），新增文档根 docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md。唯一写入者为本派发。历史仅承认已独审旧摘要，且继续验证其同一个 schema/父链；当前源码仍严格验 pin 与 manifest。新迁移只刻印更新后的真实摘要。禁止改 DDL、SQL、旧数据库、模板语义或历史收据。旧 manifest 执行生成前保存在临时目录并核对 SHA，历史原始回执不改。

用现有生成器更新当前 pin 和 manifest，运行生成器 check、定向旧库兼容和源码身份测试、offline-guard 以及 tsc。offline-guard 将既有断言对齐已受控的 checkpoint 模块，不删任何 pin。记录真旧摘要、当前摘要、未知摘要拒绝结果、独立临时库及字节核验。不得启动 Host、渲染、下载、H5/PLAN/Route B 或 Git 写入。遇 429 停并报告。
