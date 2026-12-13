# 个人 V1 出门清单（自动闭环；人验未执行）

源码候选：`fe665c32c491d2acc526fa4f05d334e58e436841`，工作区`Narralens-agents/main-integration`。MAIN Codex实现，未参与实现的Codex只读独立复审；Claude未作为依赖恢复。PRD v1.4个人范围，不给旧全产品Gate改签。最终状态由checks-final.json与human-entry-ready.json共同记录。

| 原工作包 / 个人场景 | 实际证据与状态 |
|---|---|
| IT-P01/P02/A01：真实启动与调用链 | 固定来源下载、Windows已安装SAPI、保留实际Comfy图/视频；真实MCP与现有Host链，scope.md / source与service receipts。未使用未接受PROC0工具 |
| IT-A02/A03/A04/B02/B04/B05：大纲驱动媒体 | acceptance-outline-001/002.json；两套实测中文音轨95.833/109.7秒，NASA原始下载及三段素材；第二主题复用已实际生成的Comfy图/视频，不假称新生成 |
| IT-A05/A06/B03：第一整片与可编辑工程 | real-delivery-success-003.json，2875帧1080p；独立原生clip/旁白/字幕/概念层；技术QC、完整解码和实际下载 |
| IT-A05/B03/B05：工作台审片/概念与字幕修改 | real-edit013与real-delivery-success-013.json；同工程r2→r3恰+1，概念卡/字幕改后成片，原片保留；concept-before/after-37s.png |
| IT-A05/A06/B05：真正替换一镜、保留旁白再导出 | real-swap-001-difference.json、real-swap-delivery-success-001.json；第二工程r2→r3恰+1，actual AAC字节相同，swap前后2秒画面确实不同 |
| IT-A01/A06：第二主题重复制作 | real-topic-delivery-success-002.json；不同大纲/旁白/镜头顺序、3291帧/109.7秒/16个独立clip；正常MCP+工作台授权/完整候选/采用/正式交付 |
| IT-A01/A06：冷启、同Host延时热重开 | Windowscold007结束后持久Host26仍服务；real-workbench-ui-023/024/025三次全部PASS，16次并发字幕读取各轮200，真实Native ACK同generation26和r3 |
| IT-A05/A06：版本与工程/成片一致 | final-runtime-readback.json两当前Run completed、两当前context r3/正确snapshot/native loaded；final-author-snapshot-integrity.json逐文件字节相等；4个MP4重新哈希一致 |
| IT-A06：相关回归与构建 | warm003 119通过；新会话最终fresh002 92通过；personal pure38通过；type/build0。批次有交叠，不能相加当唯一用例总数。详见final-source-binding.json，不声称全仓及全部历史门通过 |
| IT-A06：进程清理 | host-026-closure.json：原Host/launcher/子进程身份均结束、unit已回收；三个浏览器profile各finally关闭。报告QA另记录 |
| IT-A06：集中独立审查/中文报告 | independent-review-final.md、index.html、human-report-headless-003/observed.json；以前两项实际最终状态为准，不用文件存在替代通过 |
| 人工内容、配音与体验认可 | **NOT_RUN**。用户按HUMAN_REVIEW.md完整审片后才可V1_PERSONAL_WORKFLOW_READY |

限制：原生缩略图/波形/隐式封面预热不可用；局部改动由Agent通过原受控链，未开放任意native写；章节/分镜字幕非逐字对齐；同owner未过期UI delegate上限64；PROC0、旧cache producer pin失败、V2/V3与旧V1-Full不在本次通过范围。

warm与新profile故障的完整根因、旧版负向及行为替代见NATIVE_READ_CLOSURE.md。020脚本错误保留第二主题配音期望导致失败，022暴露真实会话复用缺陷；最终023/024/025分别新捕获，不覆盖旧失败。
