# 八种按数据变化的 OpenFilm 候选

2026-12-17 · 本地编导工具，C05→C06。首版仅输出独立候选页。没有扩展正式 Storyboard 白名单，不会将可执行页面直接注入工程。沿用仓内 OpenFilm 的 frame(t) 与 render，未另建渲染器或作业库。

## 生成与验证

从仓库根目录执行，目标目录必须不存在。只用可信本地 JSON，不接受用户脚本。复核后修改原 JSON 再生成到新目录，保留旧版。

```sh
M=.agents/skills/narralens-explainer/motion
T=$(mktemp -d)
python3 "$M/build.py" "$M/example.json" "$T/demo"
python3 -B "$M/test.py" "$T/demo" "$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome"
python3 tools/run-resource-bounded.py --cache "$T" --log "$T/run.jsonl" --allow-windows-paging --observe-cache-disk-only --profile heavy -- node --input-type=module -e "import {render} from './vendor/openfilm/packages/openfilm/src/render.mjs'; await render(['$T/demo'],{workers:1,fps:24,out:'$T/demo.mp4'})"
```

依赖项目 OpenFilm 环境、Python Playwright 和本机 Chromium。独立样片没有旁白。每镜 6 秒，前 0.32 秒建立起点，4.42 秒完成动作，末段停留 1.58 秒。采用时须重新按旁白词界绑定。测试含非法数据拒绝、回跳一致、数值有限、文字画布边界和停留。视觉遮挡另做抽帧复核。

| 秒 | 路由 | 解释与数据约束 |
|---|---|---|
| 0 | race | 按月稳定排序，同一品牌颜色固定，只有相邻月份名次不同时变位。并列按输入顺序。 |
| 6 | morph | 同一末月分母，先展开为占比分段，再以最大值为尺度拆为横条。保留数值与占比。 |
| 12 | unit | 各渠道按总数和复购人数聚合，一点一人，分列后压暗未复购。不可当个体轨迹。 |
| 18 | bubble | X 投入、Y 利润、面积销售额，均为万元，轨迹只保留已走过的年份。 |
| 24 | stream | 各品牌保持层序，中心对齐，读厚度勿读高度。 |
| 30 | rose | 月度销售总额按半径线性编码，面积随半径平方增长，不推荐做精确差额判断。 |
| 36 | swarm | 一笔一圆，横坐标保持订单金额，垂直避让，标算术均值和 30 元半开窗内最密集样本范围。过密需拆图。 |
| 42 | line | 折线按月推进，经过事件才标注。时间先后不能证明因果。 |

仅支持 example.json 对应形状，金额 0–999，12 月、4 品牌、3 渠道每组最多 40 人、2–12 个年度、最多 60 单。金额非负。动画中间值仅插值，读数以数据时点为准。订单、年度、渠道及月份为不同演示样本，不可跨表推断。用于真实场景须替换全部数据，核查口径、来源、摘要与权利，未核实只保留演示状态。超长标签、密集气泡和多次换位要按新数据重新验画。

## 上游与下一步

几何直接复用 npm d3-shape 3.2.0 与 d3-path 3.1.0 的 dist UMD 原件，ISC 许可与原件位于 lib，附 SHA256SUMS。使用 pie、arc、line、stack、stackOffsetSilhouette、area。项目已有 DataMagic RankedReveal 继续服务两三项逐行比较，ztd 静态图继续走现有 SVG 入口。不要将固定排序揭示误当跨期排名。

下一步用经核实的真实数据挑选两类，复用现有 datamagic-ranked-recipe 的受控适配方法，将数据摘要、类型、时间锚点和配色绑定至版本化编译器。先跑旧版回读、任意帧定位、修改单列只影响目标镜、字幕安全区、再次导出，再申请正式采用。

审看模板 review.html 与八类数据动效.mp4、OpenFilm 目录、两份设计交接文档放在同级，复制为审看.html 后打开。

交付记录　2026-12-17，第二版修复直接插值导致的弧段折叠。OpenFilm 1280×720、24 fps、48 秒、单浏览器峰值 RSS 1,052,352,512 字节、完整解码 1,152 帧。八种场景逐项通过 test.py，形变中间帧另抽查。MP4 SHA-256 为 `4adbac587c110c6219069627d01bb59442ec797faa226526fadda8d3bec0819e`。
