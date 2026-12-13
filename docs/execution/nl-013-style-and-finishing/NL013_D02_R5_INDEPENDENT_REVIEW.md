# NL-013 D-02 R5 独立复核

**原两条 P1 的代表场景已通过，新接入的作者化边界仍需修复。** 在 W 工作树独立复跑了生产发布与重点色路由、作者化及编译省略三个小套件。21/21 通过。只读复核生产工程，未启动浏览器、装配或渲染。

## 已查实

- 生产 `CreativeService.putArtifact` 调用 `authorChainNodeLabels`。发布进入版本事务后，`content_json`、`content_digest`、返回的 `ref.sha256` 都取作者化结果。`workflow-route-chain-accent.test.ts` 通过真实 Host 发布归档图源，读到新增 `argument-label` 和原始嵌入摘要，独立改变目标填色，并从 `workflow.route.prepare` 得到 200/ready。用原板冒充改色板则返回 409 `REVIEW_STALE`。
- 源适配器按被识别的节点和特定 SVG 嵌入省略标签。三种回归均通过，同文跨两个嵌入时另一份保留，普通同文保留，被标记与普通同文并存也只省略被绑定的一份。现有样本中的 SVG 源字节、原半透明底图和不相关标签保持。已核的是编译结果。
- 独立执行 `before-after.mts` 与 `compare-paths.mts` 均为 exit 0。六个旧场景的编译和规范化 SVG 零差异，48 组 comparison 的行为和文案均零差异。

## 待修 P1

1. **合法满容量 Storyboard 会在发布时被新增标签打红。** `explainer-causal-label.ts:142–166` 固定追加一层、两个 reveal，`explainer-chain-authoring.ts:140–158` 在返回前没有检查扩充后的输入。`creative-service.ts:1064–1066,1105–1126,1147–1154` 直接采用扩充结果，再由输出合同校验。实际用归档场景构造合法 24 层输入，输入通过 wire 与 `checkExplainerScenes`。作者化增加到第 25 层，输出校验按 `maxItems=24` 拒绝。reveal_steps 也有 48 条上限。需在合约允许的容量内完成，并为无法完成的场景保留原板和清晰原因。
2. **正式作者选择的时间可与新增标签时间脱节。** `explainer-causal-label.ts:140,148,194–203` 只按 group id 查原始入场与下一步，未绑定当前选中层及其明确 highlight 窗口。独立复现一个合法作者 highlight 215–240，补出的标签却在 132–232 高亮。前后均通过 wire 和 `checkExplainerScenes`。在 132–215，`explainer-scene-compiler.ts:234–237` 将标签层作为唯一焦点，会把其它顶层对象包括底图乘 0.58。相同 group id 可在多层出现，亦应确认所取的入场来自选中层。真实 132–232 样本时间恰好相等，未覆盖该边界。

## OpenFilm 定位

W 的 gitlinks 与 `.gitmodules` 只登记 OpenMontage、hypit。本树 `vendor/openfilm` 缺省，所以实施证据把 `resolve("vendor/openfilm")` 传进 assembler 会得到 `DRAFT_FORMAT_UNAVAILABLE`。已存在的固定上游位于 `/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm`，正是个人 launcher 的既有候选位置。Git HEAD 为 `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3`。当前 W pin 的 22 个上游模块摘要全部吻合，独立调用生产 `verifyRenderPin` 返回 `ok:true`。可直接将这个现有目录传给 `PinnedNativeDraftAssembler` 做后续隔离小装配。

R5 回执中的真实资产 plan 证据可以沿用。assembler 产出、关系标签、原生画面及人工质量仍待相应证据。共享工作树合同冻结失败由主线裁定，本次小套件未重跑全仓门。
