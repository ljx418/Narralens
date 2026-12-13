# 本地转写与叙事skill-lib交付

## 实际完成
- 已有6位各5条视频：30条均完成Whisper Base CPU全文机器初稿，231662字符；每条有带时间码TXT、SRT、JSON和SHA256。不是逐字校订稿，不可将数字/专名或原话直接用于发布。
- navia实际安装的是SenseVoice Small Q8与Whisper Tiny；本轮复用前者原始CPU程序与权重，对6条代表视频的开/中/尾各90秒，共18窗转写复核。Whisper Base来自既有本地缓存。没有新模型下载、GPU使用、远程转写、navia服务启动或DB导入；模型摘要前后相同。
- 已查看24帧（每位4帧）和影视飓风另12帧，支持局部构图/画面用途观察，不声称全片视觉/剪辑节奏已验。
- 现有narralens-lib新增六类有时间码依据的方法卡和唯一大纲组合器。用户观点/经历与参考方法分层；未知经历不编造，声音只交文本意图。原Host/合同/业务源码未改，旧六路径WIP摘要保持。

## 独立验证与反例
另一个只读Agent独立使用技能产出“文件越多为何难找”的模拟稿：两立意、六段、24短句，每句有画面用途与声音意图。约120秒只是目标，没有声音文件，也没有用户认可。模式/根路径/草稿格式三个歧义已澄清并复验；skill结构检查不是业务验收。

六张方法规则在看留出前固定摘要；每位第5条用开/中/尾抽样检查，结果4 FIT、1 PARTIAL、1 NOT_FIT，全部按原结论保留。多明海留出中段是广告，不能证明完整排除链；BoyJump“移液枪”不适用人物选择与后果链。未将结果改成全绿，也未为适配留出重写冻结规则。这支持按题材选用方法，不支持全账号统一风格模板。

## 入口
中文汇总：transcription-and-skills.html；真实新题试用示例：skill-forward-example.html；独立留出：method-holdout-review.json；实际完整性：transcription-verification.json；局限：VISUAL_AND_TRANSCRIPT_LIMITS.md。全部待审入口在 C:\workSpace\videoWorkLine\Narralens\docs\execution\v1-creative-quality 。

可用技能位于 C:\workSpace\videoWorkLine\Narralens-agents\main-integration\skills\narralens 与 narralens-lib 。原始参考视频、全文转写、模型复核和失败/中断记录在 C:\workSpace\videoWorkLine\Narralens-reference-corpus ，仅本地研究，未上传Git。两次主动检查点退出130及一次143退出的原始材料保留；143原因未知，不归因为内存问题；已确认原进程退出后续跑，全部输出按实际文件复验。

## 下一允许内容与边界
使用技能为用户真实选题准备大纲/旁白/镜头合审包。服务手册未到不阻塞文字创作；真实音频/实测字幕/声画质量仍未验。没有本轮新正式成片、用户个人风格认可、生产运行门禁或V1-Full声明。保留所有旧Gate与成片历史，不把研究完成冒充开发总验收。
