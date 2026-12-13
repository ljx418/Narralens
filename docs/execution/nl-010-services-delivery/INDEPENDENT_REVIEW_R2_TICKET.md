# NL-010 · 修复后独立复审

复用未参与实现的上一轮审查上下文。复审 canonical docs 中 REVIEWED_SOURCE_R2.sha256 的字节（main-integration 工作区），保存旧复核原样，R2 写 NL010_INDEPENDENT_REVIEW_R2.md 到 canonical docs。先看 RUNTIME_REPAIR_REPORT、RECOVERY_REPAIR_REPORT、CANDIDATE_SCOPE_REPAIR_REPORT。根据初审的 B1/B2、5 MAJOR 和 2 MINOR 逐项裁定修正、部分或缺失，核查具体实现、反例与运行表现，尤其关注新只读对账、一致授权、重复回读、已知终态才发行新键、候选项目隔离、启动指纹和原有无配置工作路径。核对接口的 message token 与已知失败/未配置文案语义，确认是否为实际阻断。四项既有架构失败保留原归因，源码若再变报告差异。

本轮禁止真实合成/浏览器/渲染和全量，可用一个轻量测试集合而不启动重型操作。真实 launcher 另有独立临时实例测试票，真实 Draqiva 直连试跑已完成，真实 Host → 声音 → 浏览器登记和正式交付证据之后由 MAIN 集成，均不能用本次代码复审代签。报告标出修复与剩余门限。
