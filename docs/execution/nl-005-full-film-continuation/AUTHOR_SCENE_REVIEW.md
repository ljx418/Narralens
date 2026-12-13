# 六章作者图解候选独立复核

2026-12-04；只读，未编码、运行浏览器/测试/媒体任务、修改生产源/项目/DB。结论：**1项局部P2需修，不要求另开研究轮次或改生产引擎；其余已查范围未发现阻断。** 正式工程准备可继续，作者图解最终冻结前应关闭下列标签碰撞。本报告不签长片原生画面/声音/采用/交付或人验。

## P2：c03-p03的图线末端标签和左下刻度碰撞

证据：实际 `browser-qa-02/scene-c03-p03-1146.png`，不是旧contact推测。`browser-qa-02/result.json` 的terminal_text_geometry：韩国x1652.6..1716.6/y322.5..363.5，日本同x/y338.1..379.1，相互重叠25.4px；同图0轴标签x180.81..200/y793.7..834.7与2026 x173.625..250.375/y806.2..847.2也重叠。直接看图两国名挤在一起，影响辨认两条接近的2050终点；浏览器safe_area_flags=0只证明不越画外边界，并未排除内部碰撞。

最小作者展示修法：只错开两国名并用短leader保持对应，或使用清晰独立legend；零刻度/首年错位或去掉重复零标签。保留全部数据、曲线path/坐标/尺度，不通过任意挪曲线或改数消除碰撞。补该页实际终态与正逆seek复核即可；同一dependency SVG也用于p04，需同时核其公式覆盖前可见时段。该项是可读性P2，不是统计数据错误。

## 已核数据与语义

- 轻量解析实际Storyboard：43 shots、39095 frames、448 cues、32 scenes，作者JSON452264bytes；没有放宽原32scene上限。11段呼吸仅背景/字幕是有意节奏处理，不是漏生成图解；最终须在实际合成片中判断持续时长是否单调。
- 已看旧author-contact总览，但不将其中密集年份图当当前候选；随后逐张单独查看QA02 p03-p03/p04/p05、p05-p04/p05、p06-p03实际图。QA02敏感度图已稀疏2026/2030/2035/2040/2045/2050标签，未沿用旧图挤压判断。
- `build-community-charts.mjs:46–53` 对2026全性别0..100+单岁人口以该国全龄总人口作分母；当前四国101数据点各自求和后转百分比，最高点均小于2（中国1.792/日本1.657/韩国1.751/越南1.821），未被固定0..2域截断。画面明确WPP2024中方案投影、单岁占总人口%，不伪称2026实测或性别拆分。
- p03-p03标明65岁以上/15–64岁×100；p04依次使用少儿、老年、总抚养比及年龄支持比的正确分子分母，终态明确“人口年龄结构，不是实际缴费供养关系”。图像末端标签问题不改变上述定义。
- p03-p05明确“假设算例，非预测”、2026=100、总工时每年−0.5%、曲线为小时产出增速假设；2.5/3.5/4.5%是曲线假设标签，不是国家实际GDP增速或2040确定结果。图表source_type/claim也区分analysis与人口投影。
- 对六份community chart original/output做XML path d列表比较，全部逐字相同（四年龄图各101rows、dependency125rows、sensitivity75rows）；展示脚本只改字号/配色/线宽/年标签，保留上游几何与datum/尺度。没有重新联网核统计源/更新数据，本报告不将来源冻结误称“最新数据核实”。
- p05-p04实际呈现反馈被闸阻隔、原项目资源仍续给、退出与新进入受阻；p05-p05的反馈/调整退出开放，标签明确可进入的新方案，未把两相反论点画成同一流程。抽象效率/投资关系使用标注的关系线而非声称工件转运即带来宏观效率。p06-p03分别标明中印保障/注意力与中俄能源/贸易/安全投入，并写条件情景、非冲突预测；不把图中对象数量/距离当概率或损失模型。

## 来源、许可与画面边界

c01-p02 DataMagic与p03既有ztd源复用声明、c03新图实际renderSpecToSVG/PROVENANCE、其余Lucide paths+作者编排的身份是分开的。`build-fullfilm-author.py:106–115` 没把Lucide叫第三方场景生成器；重复许可证简写仍指向保留的完整文本。轻量核scene-c01-p03、scene-c01-p04的raw SVG中仍有完整Permission正文，candidate/LICENSES/LUCIDE.txt全文存在；去重不是把所有许可全文删成一句来源名。实际研究前缀/正式source发布时仍需保留对应源与许可闭包，本报告不代签通用法律/商业使用许可。

已查源页暗青底板、统一浅字/金色重点/青色关系和字幕上方留白，有利于细线可读；画面底板约到y910，下方字幕安全区仍留出。**此刻是透明/灰底源页截图，不是实拍蒙板+最终单行字幕的合成结果**。不能凭源页宣布实拍主题建立、底板转场、字幕节奏、最终前景对比度或全片艺术评分通过。各scene运动由同frame/reveal接口控制，截图/正逆检查只证明抽样状态；没有连续视听/人耳证据。

## 浏览器与编译证据资格

compiler-result状态明确是AUTHOR_PAGES_NOT_NATIVE_ADOPTION；QA01全32页、QA02变动15页检查，AUTHOR_BROWSER_COVERAGE声明17页按编译页SHA相同复用。已读QA02：15页reverse_seek_png均PASS、page_errors=[]、safe_area_flags=0、browser_closed=true。未自行新开浏览器；没有把该零越界门当内部标签碰撞检测（本次P2即其未覆盖项）。原生Worker/Verifier正式新资产/音轨绑定、三阶段严格prefix、实际UI门、原生长片及完整人审均仍待真实链验证。

## 审阅版本SHA256

| R 文件 | SHA256 |
|---|---|
| `candidate/storyboard-author.json` | `40649f3ddfdc882b31eb6e19563b802f31390657d146637e359d3e4c7698d7f1` |
| `candidate/compiler-result.json` | `9688b19ecc44640fbcb85287c29588138d513da330468353015bd3c1c830be30` |
| `build-fullfilm-author.py` | `e63ff955559f0b5004f921094ea688a34d249095b215c056791ddde24b7e5896` |
| `build-community-charts.mjs` | `45e758bc5929ea5ddacec90f26b3523f70abc847f06d4047b27a7cf3229c19ab` |
| `candidate/community-charts/PROVENANCE.json` | `8016d43dd1643adfecb77f1dc7de1954e728be0f1797133c91bfc3e1d2f154e0` |
| `candidate/LICENSES/LUCIDE.txt` | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` |
| `AUTHOR_BROWSER_COVERAGE.json` | `9eea5944a17d031f447e7ca373e05f9ab63a165088dfff81dc884580c6b796f0` |
| `browser-qa-02/result.json` | `9b368230774535cbc3afdfb53107226665994cfbd0419a79275921483a0ba3e4` |
| `browser-qa-02/scene-c03-p03-1146.png` | `fff347ebc411347c9c9da6073068f9052ba054b05349dcfc97ca047ad786d750` |
| `browser-qa-02/scene-c03-p04-1149.png` | `7af43a08e9c520e79b0d4bef9e6c069e8fa3313e039395a1ef161cc5112bd5d4` |
| `browser-qa-02/scene-c03-p05-1070.png` | `f1d45647ce14be2914b6469a3b1d91885371a737c371fd8003ba57ccdf8fe53b` |
| `browser-qa-02/scene-c05-p04-990.png` | `5074ed4480ad080a7953e3be8aef532f458047f85f8a84f341d92c21854520fb` |
| `browser-qa-02/scene-c05-p05-808.png` | `2bedf0c99899a78a58cbbe2a63ccb0573b8cc5620ece3a2111cff05abe8c6364` |
| `browser-qa-02/scene-c06-p03-882.png` | `d3cd0df05eabae4132915cadb99938ae58156c2472525a7a804a52519f5d990b` |
