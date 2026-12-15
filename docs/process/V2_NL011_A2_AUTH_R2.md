# NL-011 第二窗口 A-2 单次授权

Codex MAIN 于 2026-12-15T17:17:42.796172+08:00 接受 [增量独审](V2_NL011_WINDOW_REVIEW.md) msg_3b156208d1db。独审文首 ff32cee 是首轮观察基线，实际增量按 c1e6b9a 的文件摘要核实，至本次 A-1 0591d318c48c3d660e4f92d63ed80c032e3e9edf 仅文档变更。独审原文保持冻结。

- [A-1 授权](V2_NL011_A1_AUTH_R2.json) 1bfa408dddf56f186803abe638c9b160c4c891e9a0c10fec285bcbd441ed3d91
- [A-1 回执](V2_NL011_A1_RECEIPT_R2.json) ad111f3e2ae25b4755243c7db619b0f869ccdaa419bacd8fea9d135516354da2
- EVID /home/administrator/.local/state/nl011-a1-20261215-1717
- 原终端 term_2606624d-a69a-4b16-a3bf-493f435a7b80
- ISO /tmp/nl011-iso-20261215-1717

仅按 [增量](V2_NL011_WINDOW_DELTA.md) 及原 [技术映射](V2_NL011_A2_MAPPING.md) 运行隔离 C/N 至 N-GATE。原终端先机器核对本文件及上述回执摘要再启动 runbound.py。C-4 不得跳过，仅在 ISO 捕获，先核精确路径。X 另签，X-2 必须核对内容。保留旧窗口，不恢复、不续跑、不覆盖。不得进入 PLAN、Route B、H5、GPU、生产写入或联网。

串行 2 核，1800 秒，RSS 2 GiB，ISO 3 GiB，剩余磁盘不足 3 GiB 或可用内存含交换不足 4 GiB 时停止。任何保护触发、异常、三联不全或内容不符立即停止，回收自有进程，交 MAIN。成功同样停止并保留原 shell。
