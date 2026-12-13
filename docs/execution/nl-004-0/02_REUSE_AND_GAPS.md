# 复用清单与差距

| 能力 | 可直接复用 | 必须补齐，不能假设 |
|---|---|---|
| 文案 | 现有outline-composer、观点/来源、paragraph/utterance ID | 三版本同claim集合、意义diff、自然语言人工评审；旧声音描述更新 |
| 图解 | 现有SVG试用、原生page clip、固定frame(t)渲染能力 | NL004 Schema语义检查、三个recipe、Compiler、源码/元素可编辑性实证 |
| 配音 | 已授权本人音色、真实Draqiva API、短语义段任务 | 能力快照与unsupported映射；随机seed混杂；三候选听审；音量/真峰值QA |
| Comfy | 既有personal-comfy transport、Qwen/H3图像模板、任务结果追踪 | 真实参考输入、逐模板版本/模型/节点绑定、资源峰值、取消与超时责任；本轮仅元数据验证 |
| 对齐 | SenseVoice CPU及现有锚点算法、同源字幕 | 库化只封装既有算法；真实音频hash驱动更新；字符插值不称逐字准确 |
| 原生组装 | PinnedNativeDraftAssembler、DraftWorkspace、VTT、rights | 既有资产仅video/audio；新PNG/SVG/图层怎样进同一stage必须先定兼容映射 |
| 正式采用 | 现有Coordinator、impact、locks、prepared-source、revision/snapshot | 当前长片没有正式项目/clip绑定；D阶段取得真实ID，不能凭章节名造ID |
| 渲染 | 现有NativeRenderer与固定上游 | 不引入Remotion，不把离线FFmpeg当新最终渲染系统；frame(t)确定性动画与原生编辑需实证 |

## 架构修订结论

保留唯一正式工程/时间线/Job数据库。A/B/C先生成候选文件和manifest，不成为新的生产事实权威。新字段必须经过既有闭合合同的版本化兼容设计，不能把NL004示例直接POST到现有ArtifactContent。

“SVG源可编辑”与“工作台可逐元素编辑”分别验。现有conceptPage静态，frame()为空；能装载HTML不代表已有reveal动画。Compiler仅生成OpenFilm场景，不另建播放器/渲染器/时间线。图片资源也未被当前NativeDraftAsset自动支持，应先选原生页面自含图形或明确媒体绑定路径并做测试。

Draqiva已有外部台账继续作为provider回执；Narralens只在现有Job/产物事实中引用task_id/prompt_id，不复制一套新调度表。capability snapshot由桥接层审计形成，不假造Draqiva的capability API。

当前Spec是输入设计，不覆盖旧权威合同。文档与Schema状态集合、pace单位等勘误列于Ticket，原包14项字节保持不变。
