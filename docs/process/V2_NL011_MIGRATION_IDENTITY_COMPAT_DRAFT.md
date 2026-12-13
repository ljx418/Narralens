# NL-011 迁移身份兼容处置草案

原生预览实现改变了 NL-010 v2 源码身份覆盖集。现有 `verifyV2SourceIdentity` 同时核源码摘要槽及 manifest 的文件、依赖闭包和摘要。现有 `researchTemplateV2SchemaChecks` 又以同一个当前摘要比对已经落库的 `migration_sha256`。因此只替换常量既不能通过 manifest 验证，也不能保证原有 v2 工程重开。

建议在保持现行源码完整性核验的前提下，给已落库收据保留精确的历史认可版本。先核实旧摘要 `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5` 的 manifest、SQL、目标 schema 与迁移回执来源。旧收据读取仍逐项核对 schema 指纹、父链、备份形态和版本记录，拒绝任何未知摘要，不回写历史收据或数据库。新库记录当前源码摘要。修改验证模块会再次改变完整性摘要，最终必须在源码定稿后重新生成 pin 和 manifest，不能直接使用 Worker §7 中间值。

验收包含旧 v2 库的启动验证和历史收据原样读回、当前新建 v2 的实际收据、未知摘要与被篡改源码拒绝、无额外迁移和备份。只使用临时测试库和现有测试入口。生产库读取、迁移与真实 Host 不在草案范围。

## 已核历史证据

NL-010 独审 `docs/execution/nl-014-consolidated-acceptance/NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md` 位于实施根，记录了对旧摘要的 77 项 manifest 复算和独立通过结论。现存旧 manifest 的文件 SHA-256 `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` 与 NL-010 closure-count 修复回执一致。后续重新生成前保全这份历史证据。复用 `tools/build-research-v2-source-identity.ts` 重算、生成并用 `--check` 复验当前 pin 和 manifest。

本草案待原生独审确认影响和既有证据后定稿。对于其它历史摘要，以已有冻结证据为准，禁止因摘要格式正确就接受。

## 最小拟写集

| 文件 | 当前 SHA-256 |
|---|---|
| `src/host/agent-driven/research-template-v2-schema.ts` | `9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289` |
| `src/host/agent-driven/research-template-v2-identity.ts` | `30ff8165e0e58349c5fc26d660619a813ce04439dd9abe1edf379a137f92c006` |
| `contracts/agent-driven-a.v2.source-manifest.json` | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` |
| `tests/agent-driven/integration/research-template-v2-schema.test.ts` | `e3697998e39ae8e6a1504d8022a96d43f0b3990b41077c92cb92235e961f39ee` |

测试调用真实 schema 校验和迁移重开路径。历史收据用旧清单摘要建立独立临时 fixture；先验证旧收据读回，然后验证不可写入、未知摘要拒绝和新库记录当前摘要。不得修改历史 DDL、模板版本、SQL 语义、生产库、原生身份冻结源码或预览选择候选。验收以现有生成器的 `--check`、迁移定向测试和独审为准。

离线守卫的既有 4/5 键断言另列入集成复核。当前 pin 已覆盖 checkpoint 模块，应对实际受控集合进行断言，禁止删去 checkpoint pin 来获得测试通过。
