# NL-010 复审修复 · 启动配置与本机边界

按 NL010_INDEPENDENT_REVIEW.md 修 B1、MAJOR 5。复用普通 Windows/WSL 启动器和已有 systemd 用户服务。配置可由操作者通过惯用本机配置来源设置，显式传入，秘密值不进日志；空素材根拒绝；原默认关闭。已启用旧实例的安全指纹不同则指向现有停止/重开方式，不自动停止；来源不能靠 exec shell 文本拼接。adapter 和启动配置只接字面 127.0.0.1 或 [::1]，同改测试与操作说明。保持现有服务不动，用临时持有目录和 fixture 复验；与其他窗口不并发重型验证。持有 tools/launch-personal-v1.sh、对应 Windows 启动器、启动配置、adapter URL 校验与启动测试，禁止修改旁白 UI、素材权威、Gateway 委托。提交证据到本目录 RUNTIME_REPAIR_REPORT.md。遇429停票。
