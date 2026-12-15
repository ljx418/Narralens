# A-2 分段对照增补与具名授权

2026-12-15 16:44 +08:00，Codex MAIN 接受 G-02 技术裁定 msg_58984ea23ca7 及 [A-1 复核](V2_NL011_A1_RECEIPT.json) b76e0adaf65d16516a11d58279f60c1ead23cb4b1f42ef9f733324adcd9609c0。仅签发 A-2 隔离构建与 C/N 对账。沿用 [A-1 清单增补](V2_NL011_A1_AUTH.json) 9aab1d7140f887a6dea74ffa22a72e6e9d98fd5cf1d5710eefd173d969e26129 和原冻结包。

本表优先于 [R2 对照](V2_NL011_R2_GATE_MAPPING.md) 的通则。C-1 从“其他步骤”移出，只按 [已修订 C-1](V2_NL011_C1_VENDOR.md) 执行。构建前验证唯一树、gitlink、vendor 规范路径和端口，构建后核对 vendor_root、PID 退出和端口释放。C-4 的 LANE 取执行文件目录，不能在主树覆盖旧回执。仅该步令 Q 指向 ISO，预先逐字复制冻结的 nl011-v2-candidate-capture.mjs 到 ISO 并核对原件 SHA a4aac303de1ecf75dad80f50dfe8881eb6ea91484a40342b70a80b894bbb0fcf。N-06 的 ISO/nl011-v2-isolated-modules.mjs 同理核对 5726bcf3ca3661eead78d574545a26c4c7e0472e654ca1646a7973c22d8d5880。其他命令仍依原合同。

先核 A-1 156 项证据、完整冻结依赖、当前来源、工具和 G-06/07/08。只写 A-1 paths 的新空 ISO 子树、同轮 EVID 的新 C/N 三联、T-22 及 A-2 观察记录。每个 ID 仅一次，拒绝旧回执。CAND/PREP 内仅用测试账本、假 runner 与本机 39423 端口短时经典 Host。禁生产根写入、外网、GPU、渲染、PLAN、路线 B、H5。任一步失败即停，回收自有进程并保全证据。N-GATE 成功也立即停止，交 MAIN 重冻及独审。

观察依据为 A-1 实测、node_modules 约 122 MiB 和 WSL 临时盘约 10 GiB 可用。单工作包串行，至多 2 核，限时 1800 秒，任务树 RSS 2 GiB，隔离目录上限 3 GiB，可用盘降至 3 GiB 或 WSL 可用内存含交换低于 4 GiB 时停止。不得删除或复用非空候选。
