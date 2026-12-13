# NL-006 工作台集中人工验收

**已有人验结论。** 四项均勾选，有意见通过。视频文字、字号、图文精细度与图例样式进入下一阶段独立候选。[回执](../nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json)

从 [当前集中验收页](review-r8.html) 开始。该页提供 r8 原版、r9 正式再导出、约 81 秒同段对照以及 Windows 实际操作指引。工程与验收证据见 [r8 到 r9 真实审改执行记录](R8_RUN.md)。

Windows 验收页

`C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-006-creator-workbench\review-r8.html`

Windows 启动文件为 `C:\workSpace\videoWorkLine\Narralens-agents\main-integration\Narralens-Personal-V1.cmd`。

## r7 工作台单项验证记录

此前单项验证使用历史页 `review.html`。

- 最终相关资格：`source-qualification-12.json`，类型检查/122测试/构建均0；三个测试文件，不是全仓测试签署。
- 真实页面：`actual-ui-11.json`，13步完成；双向选镜/真实时钟/复制/分镜草稿/侧栏/读取/节点/Escape/断线与恢复/刷新保留/1100桌面截图。包含刷新后的真实Host loaded回执及实际服务面板JS/CSS对账。
- 保全：`nl005-baseline-recheck.json`，原90冻结文件全相同；操作前后r7/source/snapshot相同、active_jobs=[]。观察会更新选区事实，数据库不宣称字节不变。
- 报告自身：`report-qa.json`，图片、默认未勾选、下载和390px排版验证；`report-qa-NOT-HUMAN-feedback.json`仅测试样本，严禁当成人工反馈。
- 源码：`source-freeze-12.json`绑定本轮9个触及文件，不是整个继承WIP的全树封存；旧工作树和之前失败均保留。独审链与最终证据审查见各`independent-*.md`，最终以`independent-final-ui-review.md`为准。

此轮基于 r7 的自动化草稿只验证修改要求的生成和交接。基于 r8 的真实候选、采用及再导出另见当前执行记录。NL‑006 人工体验和后续个人 V1 各自等待对应验收。

## 修复与推进经验

`native-observation-order.md`记录实际SEQUENCE_NOT_MONOTONIC/SELECTION_SUPERSEDED竞争及重开bootstrap。浏览器桥做有界单飞、不可变envelope和最新document代次；不放宽Host CAS，不本地制造ACK。`bridge-regression.json`展示旧桥3并发/新桥1在途。旧拦截器同步读响应曾影响诊断，已改被动观测；失败均保留。

选区正确、Host真正确认、冷/热重开必须放在同一真实路径验证；只看本地DOM会掩盖桥接缺陷。独立小检查采集结果后继续无依赖步骤，避免Escape这类小问题掩盖后续重开诊断；最终仍按全部要求判定。

## 资源与范围

本轮沿用原Host/原DB和已接受声音/影片，没有新增媒体任务；重型串行、2GiB/2CPU树预算与paging授权保持。实际UI guard结束exit0/remaining_owned=[]；报告浏览器也已关闭。原产品Host保留供用户打开，活日志不作为冻结文件；handoff资源快照可追溯。

完整共享模型装卸、复杂工作流编辑后置；原生缩略图/波形仍受能力限制，完整片使用交付预览。NL007还需验证另一真实聊天包与正常桌面冷启动的完整制作/资源观测，不因本轮受控Host已运行而跳过冷启动检查。
