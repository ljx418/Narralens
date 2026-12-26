**2026-12-23 · 视觉评审**　图表美术已退回。[新的对照方法及复用核账](V5_ART_REVIEW.md)优先于历史试验。

# 中文知识片的视觉风格复用清单

2026-12-17 · 风格项目源码审查与样片设计。已将 Stickman 三份参考和 MIT 声明原样保存至 .agents/skills/narralens-explainer/references/stickman。未安装或运行上游代码，未导入素材，未实测成片。以下按 Narralens 可能商业分发的情形筛选。先试手绘物流隐喻和条件链，共用同一条旁白，避免用两套文案比较画风。

## 哪些文件可以带走

每个链接固定到审查的 commit。实际引入时记录相对路径、原件和改件的 SHA-256、改动说明、声明文件及去向。上游提交号不能替代本地文件摘要。

### Stickman Video Director

[doorlessai/stickman-video-director · MIT 原文](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/LICENSE) · `026753a4c69bd0ea6c2612661e6bae767c0ef59f`

- **可以整份复用** [通用验收表](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/skills/directing-stickman-videos/references/autopilot-production-qa.md)、[B1 极简手绘](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/skills/directing-stickman-videos/references/b1-minimal-handdrawn.md)、[B1 专项验收](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/skills/directing-stickman-videos/references/b1-production-qa.md)。三份配套放入方法参考目录，连同版权和完整 MIT 声明保留。阅读无运行依赖。采用其中按语义改变主画面、检查角色连续性的方法。按中文意群断句，允许关键解释停留，避免把上游节奏建议套成强制定时切镜。
- **素材单独判定**。[B1 资产说明](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/skills/directing-stickman-videos/assets/b1/ATTRIBUTION.md) 将项目原创人物与道具列为 MIT，同时说明样片包含生成媒体、图标和第三方标记。姿势表作参考，样片音轨不入库。使用含 Lucide 图标的素材须带[图标声明](https://github.com/doorlessai/stickman-video-director/blob/026753a4c69bd0ea6c2612661e6bae767c0ef59f/skills/directing-stickman-videos/assets/b1/LUCIDE-LICENSE.txt)，字体按各自 OFL 处理。首轮直接用本地可编辑线稿与主片中文字体，省去图像拆分和音轨重授权。

### Lemo-Opuscar

[lemomo-ai/lemo-opuscar · 分项许可及额外授权](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/LICENSE) · `439b98af08b04400f8fd8a8dd19cd773c0c96532`。同时查 [REUSE.toml](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/REUSE.toml) 的具体路径覆盖规则和[示例署名表](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/styles/assembly-line-diagram/demo/CREDITS)。

| 对象 | 允许范围与本次选择 |
|---|---|
| [流水线示例 lib.js](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/styles/assembly-line-diagram/demo/lib.js) | 自有代码可按 [MIT](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/LICENSES/MIT.txt) 整份保留并附声明。可独立摘取 `clamp`、`lerp`、`seg`、`eio`、`steps` 一组纯函数做离线关键帧计算。整文件在顶层用 DOM Canvas 测字，绘图函数共享调色板与 SVG 缓冲区，不能直接导入无 DOM 的 host。首轮沿用原生时间插值，无须移植。 |
| [STYLE.md](https://github.com/lemomo-ai/lemo-opuscar/blob/439b98af08b04400f8fd8a8dd19cd773c0c96532/styles/assembly-line-diagram/STYLE.md)、DEMO.md、Skill Markdown 与指定提示词 | CC BY-NC 4.0。额外许可允许创作团队为自己的片子或客户商业片复制、改写和随该片工程交付。将原文或改编文档嵌入商业产品、服务或分发式风格库另需商业许可。产品只放链接与独立编写的镜头设计。 |
| 样片、字幕、海报、静帧 | 上游可授权部分一般为 CC BY 4.0，复用时按 LICENSE 写作者、链接、许可和修改情况。第三方素材仍按各自条款，另有六条示例旁白及特定角色、商标等排除项。首轮不取成片、配音或音乐。 |

### Remotion Skills

[remotion-dev/skills · 字幕显示指南](https://github.com/remotion-dev/skills/blob/5aa7ec5dea3e3f8dcb97345393b05a4f43648e1a/skills/remotion-best-practices/remotion-captions/display-captions.md) · `5aa7ec5dea3e3f8dcb97345393b05a4f43648e1a`。可参考按时间记录字幕再显示的流程。该快照未找到独立根 LICENSE，[package.json](https://github.com/remotion-dev/skills/blob/5aa7ec5dea3e3f8dcb97345393b05a4f43648e1a/package.json) 标为 private，列有 React、Remotion 等开发依赖。[软件许可指引](https://github.com/remotion-dev/skills/blob/5aa7ec5dea3e3f8dcb97345393b05a4f43648e1a/skills/remotion-license/SKILL.md) 不能单独证明该指南可再分发。只留链接，用现有字幕源和 OpenFilm 样式，跳过组件安装。

## 两个可比较的镜头配方

按[视觉规格](04_VISUAL_STYLE_AND_COVER_SPEC.md)取 20 秒、30 fps、1920 × 1080，共 600 帧。以下为原创假设算例，供内部验证。假定初始无积压，每分钟先到三箱，随后最多处理两箱，无损耗、无其他出口。每轮结束的积压为上轮积压加到货再减实际处理量。两轮依次为一箱、两箱。交付前保存假设表和计算结果，两版都标明“假设示例”，禁止替换成未经核实的真实仓库数据。

| 帧段（左闭右开）与共用旁白 | A · 手绘跟箱，`logistics_handdrawn_v1` | B · 工位剖面，`conditional_chain_v1` |
|---|---|---|
| 0–120　“假设仓库一开始是空的，只有一个打包台。” | 侧面中景，工人面向右，手边空台，地面画出等待区。 | 深色底固定全景，左进货、中打包、右出货。空队列描边，亮起唯一工位。 |
| 120–270　“每分钟送来三箱，打包台最多处理两箱。” | 三箱依次出现，前两箱向右通过工位，第三箱保持原位。 | 入口显示“3 箱/分钟”，再揭示工位“最多 2 箱/分钟”。两条出货线与第三条等待线分开。 |
| 270–420　“第一分钟结束，剩下一箱。” | 用琥珀色圈出停留箱，角色和镜头轴线不变。 | 只高亮等待支路，出现“第 1 分钟末 · 1 箱”，保留速率单位。 |
| 420–600　“照这个速度，第二分钟结束，就有两箱在等。” | 第二批三箱到达，先前等待箱与新到第一箱移出，留下两箱。末 60 帧保持。 | 并列加上“第 2 分钟末 · 2 箱”，落点在两枚箱符号上。末 60 帧保持。 |

A 复用 B1 的表演审查方法，输入为角色、工位、分组箱体和旁白锚点。B 用自绘工位、路径、单位和两次盘点，控制在同一屏内，避免观众把速率读成库存。以上帧段为设计预算，实录后按语句重排，保留最终读数时间。

## 原生接入、验收与预算

1. 依[实际场景类型](../../../src/contracts/agent-driven-types.ts)保存 `sources → claims → layers → reveal_steps`。两种配方的 claim 均为 `analysis`，关联假设表与源图。使用百分之一像素坐标，箱体用独立 `svg_group` 内的分组，中文标签用 `text`。位移仅指向可独立移动的组，避免父子重复位移。保留图源、脚本、旁白与字幕摘要。
2. 经[场景编译](../../../src/host/render/explainer-scene-compiler.ts)、[原生装配](../../../src/host/render/native-draft-assembler.ts)及 [NativeRenderer](../../../src/host/render/native-renderer.ts) 出候选，核对 `scenes/explainer-sources.json`。采用后的正式工程由 ProjectCoordinator 写入。外部运行脚本和 HTML 均不进入工程。
3. 抽查第 60、269、419、540、599 帧并连续回放。两秒能认出工位，第一次盘点三进二出，第二次累计六进四出。A 检查箱体无瞬移、穿台或重复计数，B 检查箭头方向、条件和单位。缩至 480 × 270 静音仍能读出两次库存，带声检查数字跟随对应旁白、无缺字、重字或字幕遮挡。修改到货为四箱后，两次库存应同步变成二、四箱，旁白与字幕须重新绑定。
4. **首轮估算**，假定已有可用中文旁白、主片字体、原生导出环境。共用算例与锚点 1 人时，A 线稿及动作 3–5 人时，B 结构与标签 2–3 人时，共同回放与改稿 1–2 人时，合计 7–11 人时。两版首轮共 1,200 帧，复用同一音轨，无新增生成 API 调用。机器耗时、重新录音、另购授权与额外返工未计。若只能先做一版，先做 B 检验观众能否区分处理速率和剩余库存。
