# NL-010 · 启动指纹复验

MAIN 看到 tools/launch-personal-v1.sh 中 systemd-run 若因并发启动未成功可用 is-active 退路，但仍标 provisioned=1 跳过 fingerprint。请让所有实际 ready runtime 核对本次声明的指纹，包含并发 systemd-run 回退；runtime 在开监听前应写指纹。补一个能打红旧实现的用例，保留未匹配时不自停。若用真实用户 systemd 能安全隔离，使用唯一临时 NARRALENS_PERSONAL_RUNTIME_ROOT 和专用配置文件，在允许的空闲时段真实启动一次并按既有安全入口停止本次实例。已有用户服务、已登记工程、共享 Comfy/Draqiva 保持原样，禁止执行配音或渲染。仅使用本轮适配文件和测试，现有工作树其它测试错不在本票修。报告实际覆盖及保留缺口，429 停票。
