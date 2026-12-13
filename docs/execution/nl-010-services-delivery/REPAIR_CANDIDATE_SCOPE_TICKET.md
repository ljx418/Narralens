# NL-010 复审修复 · 生成旁白的素材归属

修独审 MAJOR 4。你独占 LocalAssetRegistry、AssetInventory、其测试以及新 src/host/media/narration-candidate-path.ts。不要改 narration-candidate.ts（另一窗口在修同键路径）；由 MAIN 合并时照你提供的 helper 签名接入发布。保存路径决定为 narralens-narration-candidates/<project_id>/narration-<sha256>.wav，project_id 使用现有固定受控格式。普通素材保留现有共享语义；保留父目录内无项目分区的实验旧 WAV，但从普通素材枚举、导入、散列等入口排除，无自动迁移。由同一 scope 判据在枚举、可信候选凭据签发/消费和 registry 最终落地前检查。过滤应在分页上限计数前完成，避免其他工程的文件耗尽配额。禁止用路径客户端声明替代现有身份。不得把整个目录旁路到第二个登记系统。

聚焦跨项目同一主体与不同主体、来源候选 ID 直接复用、外国分区大量文件时正常素材额度、正确项目确认登记后的摘要及源快照不变；全用 temp WAV/SQLite，不用真实服务、浏览器或渲染。报告 CANDIDATE_SCOPE_REPAIR_REPORT.md，列出共享文件对接方式。429 停票。
