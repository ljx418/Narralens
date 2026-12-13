# Narralens个人V1接续入口

## 当前阶段
2026-12-01：**V1_READY_FOR_HUMAN_REVIEW**。真实制作、最终自动验证、独立集中复审及中文HTML本地QA均已完成；证据见checks-final.json/human-entry-ready.json。**人工验收NOT_RUN，不是V1-Full。**

## 工作区与真实基线
- 源码W：`Narralens-agents/main-integration`，branch `agent-driven/main-a-integration`，冻结`fe665c32c491d2acc526fa4f05d334e58e436841`。
- 主文档B：`Narralens`，branch `migration/m2.2-coordinator-persistence`；既有未提交文档保持。不得reset回旧聊天SHA。
- OpenFilm固定e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3。未push/合main，不把本地候选当远程发布。
- 原六PROC0 WIP与personal-intake日志保持，无未授权工具出片、无079。整个工作树并非clean；源码src/与agent-driven测试已commit。

## 已完成的个人闭环
两不同主题：95.833秒/109.7秒，真实下载实拍+实测中文配音+已实际生成Comfy图/视频。原生独立clip/旁白/字幕/概念层，第一主题概念与字幕修改、第二主题真正替换一个实拍镜头，均同工程r2→r3、再次正式导出，旧素材/工程/四个MP4保留。数据与路径见final-collected-media-integrity.json、HUMAN_REVIEW.md和index.html。

最终Host26三次真实工作台023/024/025 PASS：两工程+重复打开第二工程，跨12秒字幕GET200、真实Native ACK/同generation、WAV解码、正式成片读取、系统面板非模态。normal MCP两Run completed、context r3/native loaded。author与snapshot逐文件一致。

修复两项可达缺陷：GET工程十秒后的隐式封面warm污染源缓存；新browser profile复用旧bridge序号导致永不ACK。根因/失败/旧语义替代见NATIVE_READ_CLOSURE.md，不重新渲染已合格的四片。

## 验证与资源
warm003 119 tests；最终fresh002 92 tests；personal pure38 tests，批次重叠不相加。type/build0，精确capture差异见final-source-binding.json。未宣称全仓全部历史门通过。
Host26和owned launcher/child/userunit已安全结束（host-026-closure.json），023/024/025浏览器profile已关闭。启动桌面“ Narralens-个人V1 ”即可启动新代次与打开原工作台。无需恢复Claude或旧Orca run399f；MAIN Codex为唯一writer。

## 下一允许动作
当前已停在V1_READY_FOR_HUMAN_REVIEW；无在途开发/测试任务。用户完整审听两个最新成片，并核对概念/字幕与实拍换镜差异、保存重开；只在收到真实反馈后由Codex修必要V1问题。用户明确认可后才记V1_PERSONAL_WORKFLOW_READY；不进V2/V3。

受限：原生缩略图/波形/隐式封面预热不可用；局部修改通过Agent受控链；字幕不是逐字对齐；UI delegate64未过期会话上限；旧cache producer pin/PROC0等仍未接受。旧失败与封存Gate都保留，历史NEXT全文见NEXT-history-before-human-20261201.md，不作为待继续开发列表。
