# 个人V1正常制作流程（待真实第二主题复验，不是人验PASS）

## 边界与入口
Agent负责大纲、旁白稿、素材策略和脚本/分镜版本；Host保存工程、任务、采用、快照与交付。工作台负责内容确认、同一Run授权、真实预览与采用决定；Agent不能替用户审批。开始前读取capabilities、context、workflow，所有ID来自返回值。

固定资产准备命令可写新的attempt目录，不能写Host数据库、author source、revision或审批记录。输入JSON和原始/派生素材由创作者保留，不能用随机占位摘要。源码入口`tools/personal-media.ts`，仅download/narrate/visual/plan/outline-digest/creative-digest六类操作。

## 1 大纲与内容
与用户确认60–180秒中文旁白混合素材片的大纲和风格。把大纲保存在本地创作文件夹，outline-digest取得确定摘要。narrate接受该大纲、同一摘要、新attempt_root，使用现有Windows SAPI中文声音逐段测时并输出合并wav/receipt。镜头时长来自receipt，不从字数估算；不足60秒或超过180秒返回失败，应修稿后新attempt，不加速语音遮掩。

## 2 素材
真实镜头下载须记录原来源页、credit、rights evidence，download仅HTTPS、禁止跳转、独占写新目录。许可仍需真实核实，HTTP成功不能授许可。已有Comfy模板通过本机loopback准备图/短视频，保留图、workflow、receipt；图/视频明确标识AI概念说明，不能冒充实拍。重用已生成素材须保留原生成链，不宣称新生成。

visual把真实素材制成目标fps/分辨率的派生代理，固定源hash、真实帧数和来源；不会提交工程。视频时长不能不足所分配镜头，不能无提示循环。plan用测得旁白段时长与已登记素材/范围生成原合同storyboard；字幕跟随各段旁白，不能把全屏概念卡叠在每个实拍镜头上。

## 3 工作台确认与工程
Agent通过intake.put提交规格，提示用户从正常工作台首页确认。再intake.read读取实际未过期creation_decision后project.create；不使用UI密钥、不代签。已有工程改片保持project_id，artifact.put更新script/storyboard版本，保留旧版本。素材登记走工作台既有本地素材入口，随后读local-assets资源取得真实asset_id与hash。

### Draqiva 旁白候选

已创建工程且 Host 操作者已启用 Draqiva 时，Agent 将已确认的旁白段落交给创作者，并引导对方在工作台的本地素材区生成旁白候选。此入口使用工程的工作台会话。MCP 仍通过本地素材清单读取已登记的资产，Agent 不代替创作者确认导入。

候选显示待完成时，用原文继续读取同一任务。显示提交结果不明时暂停，先核实 Draqiva 是否已受理；服务暂不可达时保留原稿和原任务。界面显示候选可用后，核对合成标记、文件名、时长和摘要，再从现有本地素材清单确认导入。Agent 读回实际 `asset_id` 与媒体摘要，按实测音频时长核对分镜，在冻结 Run 输入前引用该资产。若尚无可用旁白，可继续准备其他素材；当前 SAPI 准备命令的结果仍须明确标注，不能作为 Draqiva 成功凭证。

## 4 制作与审片
content.relay仅转述用户明确内容决定，不能伪造source_message。workflow.run.prepare固定personal-short-film@1并绑定input_refs/input_digest；提示用户点击工作台同Run授权，Agent读回授权后start。task.prepare assemble_draft只准备原生可编辑source。等待真实preview/ReviewPackage，工作台可播放完整95秒等真实粗剪，不仅看缩略图。用户accept_and_adopt后Agent通过review.read读取同包adoption_approval原许可（必须active且未过期）再change.apply；采用成功以revision/snapshot为准，Job成功不等于采用。工作台出现“载入已保存版本”时点击它，重新点选镜头核对原生版本；审批不等于已经载入。

## 5 导出与局部修订
render_snapshot绑定已提交snapshot，使用Host固定正式导出规格；等待同Job真实ready与技术QC/完整decode。工作台下载并校验hash后预览。技术QC不代表人类认可内容/配音。
用户提出局部修改→保留原工程/成片→产生新script/storyboard版本和新Run→审片采用→新revision恰好+1→再导出；不得拿重做新项目代替同工程可修改。

## 6 关服重开与第二主题
关服重开后原工程、版本、成片可恢复，NativeLoaded必须来自真实原生Ack。第二主题使用独立Intake/工程与实测新旁白，复用素材如实标注；重复完整链后再做最终组合测试/未参与者审查/中文HTML，交人验。仍未完成步骤按NOT_RUN记，不提前宣称V1通过。

## 固定准备命令

在当前仓库根目录执行，request.json为上述闭合输入，不能含UI/Agent密钥：

```bash
corepack pnpm exec tsx tools/personal-media.ts outline-digest outline.json
corepack pnpm exec tsx tools/personal-media.ts narrate narration-request.json
corepack pnpm exec tsx tools/personal-media.ts download download-request.json
corepack pnpm exec tsx tools/personal-media.ts visual visual-request.json
corepack pnpm exec tsx tools/personal-media.ts plan draft-request.json
corepack pnpm exec tsx tools/personal-media.ts creative-digest closure.json
```

每次写入新的attempt_root。narrate需要本机已安装Windows Huihui声音及C盘共享路径；不安装新声音、不播放到扬声器。download只保存素材，不能把HTTP200当作许可。visual不伸长视频冒充真实时长。plan产物仅为原生组装输入，不是已采用工程。

已有本地Comfy工作流可用tools/personal-comfy.py的submit/collect/download，在Windows服务所在环境运行；固定localhost origin、实际workflow JSON与新attempt。submit报busy不抢共享任务；已有prompt必须collect同一任务，不盲重提；缺节点/模型或费用授权则如实说明，不自动下载权重/调用付费伙伴节点。需启动时只使用已核定自有core服务配置，原有共享服务不得停止。模板与产物必须带原receipt，不能以静态示意图宣称实际生成。

原素材登记、Run授权、样片审阅从当前工作台入口执行；Agent读回原决定后继续。不要把开发验收脚本中的自动UI请求用作正常创作者的审批。第二主题和同工程改片必须实际重跑对应链，不从旧视频复制一份改名当作完成。


个人启动入口为Narralens-Personal-V1.cmd（Windows）或tools/launch-personal-v1.sh（WSL）；使用同一个既有owned runtime。较大的正式渲染/交付放本仓库var/v1-personal/host-deliveries；Linux控制数据库与工程版本保持原位置。NARRALENS_DELIVERY_ROOT仅是Host操作者配置，Agent不能在MCP请求指定文件系统输出路径。已有交付目录切换须停服务、逐文件校验复制并保留原件；不能仅切一个环境变量就丢失旧包。全屏审片按钮使用同一个候选播放器/时间钟，ESC回工作台。
