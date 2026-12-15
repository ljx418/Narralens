# NL-011 第三窗口 A-2 单次授权

Codex MAIN 于 2026-12-15T17:38:40.851103+08:00 接受 [第三窗口独审](V2_NL011_REPLAY_REVIEW.md)，按 [回放增量](V2_NL011_REPLAY_DELTA.md) 执行。

- [A-1 授权](V2_NL011_A1_AUTH_R3.json) 0e6eceddff717185ec8aa0e4aa3f3df7b06bc057688574849cf8f25af60a9d61
- [A-1 回执](V2_NL011_A1_RECEIPT_R3.json) 1a59198a60bdcd60db687dbadc3741d2c469662f9f5fcb66d9fa918f20e22fd3
- EVID /home/administrator/.local/state/nl011-a1-20261215-1737
- 原终端 term_0c9265de-baa0-4188-9448-01eb7d45bdbd
- ISO /tmp/nl011-iso-20261215-1737

仅按 [增量](V2_NL011_WINDOW_DELTA.md) 及原 [技术映射](V2_NL011_A2_MAPPING.md) 运行隔离 C/N 至 N-GATE。原终端先机器核对本文件及上述回执摘要再启动 runr3.py。C-4 不得跳过，仅在 ISO 捕获，先核精确路径。X 另签，X-2 必须核对内容。保留旧窗口，不恢复、不续跑、不覆盖。不得进入 PLAN、Route B、H5、GPU、生产写入或联网。

串行 2 核，1800 秒，RSS 2 GiB，ISO 3 GiB，剩余磁盘不足 3 GiB 或可用内存含交换不足 4 GiB 时停止。任何保护触发、异常、三联不全或内容不符立即停止，回收自有进程，交 MAIN。成功同样停止并保留原 shell。
