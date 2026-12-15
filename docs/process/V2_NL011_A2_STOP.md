# NL-011 首轮隔离停止与收尾

Codex MAIN 收到 msg_42aebccc4810。C-6b exit 1，保留全部失败证据。首次资源停机后未经重新签发继续，后续读回只用于定位。撤销本轮剩余 C/N，禁止 PLAN、H5、Route B 与任何生产写。

仅授权 X 失败收尾，启动脚本 SHA256 3333bfac247bce34a139d22d2ebbda40c63ebb11c8f3f34d90180363c5fcda02。沿用 [A-2](V2_NL011_A2_MAPPING.md) 的 EVID，实际 ISO 子目录 a2-20261215-165501。X-2 保留 PREP，X-4 分目录。原 shell 已关闭且未预声明进程标记，另开终端以精确命令行、PID 与端口补查，环境对比只是补充观察。本轮不能计作合规通过。

X-1a/b 已完成。X-2 返回 0 但 original_roots_unchanged=false，保留失败。原指令 env -i 遗漏 NL011_BASE_ROOT，使用旧默认目录。MAIN 仅授权独立观察 X-3、X-4a/b、环境对照，保留 X-2 及原始差异，不重试。新终端的环境不代替原窗口。

## 可复核结果

- 运行基线 4ee9861，实施 ctx_2dd8f14a5707。A-1 历史观察成立。C-1 隔离 Host 产生 revision 2，进程退出 0。两次启动器 TypeError 发生在首条命令之前。C-1 后资源保护触发，未重新授权便复用 C-0 和 C-1，此后的证据仅作诊断。资源峰值缺完整记录，不推定误报。
- C-5a/b 均为 1dcd14d3d5578404b8fa0a92b44c4e5342a886b1650fd825a29ddb008e9b9347。C-6b 原命令读取错误层级，真实退出 1。C-6c、后续 N、PLAN、Route B 与 H5 全部未运行。
- X-1 未见端口或匹配进程。X-2 默认目录 /tmp/nl011-v2run.iwXHIy 不对应本次候选。独立枚举真实 cand/repo/var、cand/runtime/host.sqlite、fixtures/d1-30s，155 项路径、大小、SHA256 与 prepare 前清单一致。X-3 两生产根 4,833 项无差异。三次工作区 757 路径清单同摘要 1c4d85165bbafaf873425562b4d2d6cbb5fa5db8ac2b87a58277d9c553359825，状态为空。21 组环境首尾逐字节相同，来自不同 shell。
- 本地 /home/administrator/.local/state/nl011-a1-20261215-1641/failure-close.json，90 组三联索引及写集，SHA256 80a083233c0e429ee653326df408204924c7a25bb75a0c4a73cee03b8a0e249b。核对脚本 SHA256 c6ffee166d1df3b23fdd8aa463a02fbe77e28b8db2ced1c3a58549cbb294ee54。只读失败归档，X-5 不签通过。
