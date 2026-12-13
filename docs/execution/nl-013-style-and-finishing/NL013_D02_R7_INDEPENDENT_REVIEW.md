# NL-013 D-02 R7 独立复核

**R5 两项 P1 已关闭。R7 本票的作者发布、编译和小装配技术范围通过。** 仍需主线裁定公共 schema 冻结差异。此次复跑定点测试和纯编译对照，校验已暂存的原生树，未启动浏览器或视频渲染。

| 检查 | 独审结论 |
| --- | --- |
| 24 层和 47 个 reveal | 输入本身合法。拟追加层和 reveal 先过生产 wire，超限按原板发布。证据 32 的 A1/A3 走 `CreativeService.putArtifact`，返回及存储摘要与作者板相同，内部记录 `CHAIN_LABEL_NO_CAPACITY`。同组临界的 23 层／46 个步骤能合法增强到 24／48。 |
| 按层定位 | 嵌入承载者必须整场景唯一并位于选中层。跨两层的同名 group 保持原板，原有同文其它嵌入和普通文本仍由绑定回归保护。 |
| 精确显示和强调 | 新标签显示窗口取 `art/node-production` 107–132，强调取作者实际指定的 215–240。对编译页面的 spec 和算法逐帧核对，132–214 的 83 帧没有提前 dim，215–239 的 25 帧仍由原作者组级 highlight 控制，仅暗化同层同伴，底图顶层未受影响。该范围的逐帧判断来自编译 spec 与规则，不是像素回看。 |
| 语义校验顺序 | 发布入口首先验证 `artifact.put` 输入。作者化再验板级输入 wire／semantic、增强场景 wire 和结果板 semantic。E3 在板级 claim 找不到来源，内诊的通用语义理由符合本轮裁定。E3 按既有发布语义保留作者原板，进入 draft 时仍会被独立语义校验拒绝。E4 先被真实发布入口拒绝，作者化与其诊断未运行。 |
| 内部诊断 | 跳过理由进入现有有界 Host 诊断环，只带 scene ID、关联号和理由。创建与重放的 artifact 回执及版本事件均无此字段，未查到该诊断环的生产公开读取入口。 |
| 旧输出 | 独立重跑 `before-after.mts` 的六场景规范化 SVG 与编译字节，零差异。独立重跑 `compare-paths.mts` 的 48 例，行为与文案零差异。 |
| 装配 | 证据 35 的现成原生暂存树中 17 份文件全部按落盘字节对账，无缺项和额外文件。生产 `verifyRenderPin` 独立复核 39 项，缺项和不匹配均为 0。上游为同机 `Narralens-openfilm-m1b/vendor/openfilm`，SHA `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3`。独立用当前编译器由暂存 plan 重编，和 `scenes/003.html` 逐字节相等，SHA `e7c07d81dc6afbf6f17c71dfc008d12bbefea5d61b06e985a61b0bd8c3407a06`。「装备数量」仅一个文本节点，组级重点顺序保持。 |

## 测试及合同冻结

- 独立复跑 `explainer-chain-authoring-boundary` 与真实 Host `workflow-route-chain-accent`，16/16，exit 0。R7 实施日志 37 的 210 项全绿和日志 38 的全仓类型检查 exit 0 已核对文件 SHA。本次复核没有重跑完整套件和 tsc。
- 保留日志 36 的 1 条 `contract-freeze` 失败。当前 runtime wire schema 相对冻结副本新增 `CoverBinding` 和 `ExplainerRankedRecipe`，同时涉及 `TaskPrepare.cover_binding`、`ExplainerLayer.primitives`、`ExplainerReveal` 的动作和位移，以及 `ExplainerSvgGroup.backend`。日志生成时还记录 `Brief` 漂移，当前相同定义已与冻结副本匹配。R7 的作者化、诊断与边界修复没有加入这批 schema 改动。公共合同门仍未全绿，由主线按合同变更裁定。 
- 本票结论覆盖作者化节点标签、正式版本绑定、编译与原生暂存。关系标签、浏览器画面、成片、人验留待对应证据。
