# NL-011 Round E 经典物化独立复核

2026-12-09。复核 `NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md`（`ctx_7e2761d173c6`）。**签收经典隔离 Host 的比较身份定点及 300 帧物化正例。** 本结论限经典路径和本轮问题，v2 保留入口及 NL-011 整体另验。

## 源码与兼容性

- 预约在 `jobs.create` 前用 `comparisonIdentityText` 计算身份。两个 Host 物化入口都调用同一 service。worker 的 `#bind` 比较钉住文本与重读比较的同一函数输出。合法分数可以排队，无效成本直调真实 service 为 422 且 Job 与 materialization 计数不变。两次重读负控分别改变成本或提案正文，均落 `stale / REVISION_CONFLICT`，短跨负控到达 `INVALID_RANGE`。复跑真实 HTTP/worker 的六例及共享媒体准入两例，2 文件 8/8，退出 0。见 `materialize-service.ts:223–258、685–701`、`server.ts:1526、1733`。
- 存量列 `comparison_sha256` 持有 canonical 文本。null 与安全整数（含 `-0` 的既有表示）逐字使用同一 `canonicalJson`。有限、非负且非安全整数走带标记的数字字符串，验证到 `0.30000000000000004` 与 `0.3` 区分，精度范围是原 JSON 解析后的 ECMAScript number。冻结 `narralens.comparison-identity.total_cost_usd:` 字面量及其序列化规则为已落盘私有格式，后续变更需保留旧文本匹配。公共 schema 和 `source-digest-v1.ts` 对 HEAD 无差分。前者既要求 `generation_audit` 也要求其 `total_cost_usd`，允许 number 或 null，现无证据为历史缺字段补 null。普通 source digest 仍拒分数，旧空钉住值的原读回分支仍在。见 `comparison-identity.ts:50–89`、`proposal-comparison.schema.json:6、25–31`。
- **回执文案更正。** helper 第 20–21 行说旧计算发生在 Job 建行前，与旧路径及账本相矛盾。Round D 的旧 `canonicalJson(input.comparison)` 在 Job 已建、构造 materialization 入参时抛出，catch 将 Job 置为 `failed`。三条是 attempt 0 的终态失败，无 materialization 伴随行、未拿租约。Round E 确实将计算前移。此为注释的时间线错误，功能证据支持本轮代码。
- 本切片证明领取时比较重读能发现已发生的 drift。既有 `BindingService.bind` 后续仍独立读取比较，持久结算后的比较由同一 Job 权威提供，旧文件来源的两次读取之间发生变更不在本轮证明内。见 `binding-service.ts:89–97`、`proposal-comparison-adapter.ts:112–138`。

## 隔离产物与原根守卫

| 证据 | 独立核对 |
| --- | --- |
| Round D 原路径与诊断副本 | 原路径 P3/P4/P5 保留 500。在原隔离库的 E 最终账本仍恰有 3 条无伴随行的 D 终态失败。诊断副本另有 2 ready、2 stale，与原 D 失败账本区分。 |
| Round E 修后经典路径 | 两个改动产品源码与隔离树同 SHA。P1/P2 为 401/403，P3/P4/P5 为 202。只读 SQLite 的 7 Jobs、18 events、3 materializations 与回执一致。两条短跨为 stale/INVALID_RANGE、Job failed attempt 1。合法条目为 ready_for_adoption、Job succeeded attempt 1/3。3/3 钉住文本用当前产品 helper 重算完全一致，标记在位。同一比较喂旧 canonical 仍抛 `CANONICAL_NON_INTEGER:0.0123`。 |
| MP4 | 实际 E 与 D 诊断的副本均为 2,776,699 B，SHA-256 `3cde58db6b8e23f5d24598385ff7bbd0af3af28f0adbb7e24bfe66e7e62ad6f7`，与各自 ready 行的 `proxy_json` 一致。只读 ffprobe 读到 h264、1280×720、30 fps、300 帧、无音频。E 已封存证据有全解码 300/300、PSNR 平均 43.618433 dB、YAVG 平均差 0.0247，本轮未重新全解码或渲染。 |
| 守卫与清理 | E 原根、产品 `var/`、fixture 三对清单逐字相等，原始清单存放在隔离 evidence 目录。D 原根和 fixture 相等，产品 `var/` 仅多了早已披露的 NL-010 worker 正文，不能写成三对全等。当前 39417–39419 无监听。E 当前 SQLite SHA 与 after 回执一致。 |

产品源码和新增测试 3 个 SHA 与回执相符。已保留 D 原失败和诊断副本证据，E 结论不依赖将 D 诊断变体视作产品。未改源码、重启隔离 Host、重渲、做迁移或清理历史 Job。原素材、比较文件与代理只读校验。未运行浏览器、v2 写入口、四路联合或中断验收。
