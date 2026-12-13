# 原生观察顺序：真实复现与有界修复

## 实际失败

`actual-ui-06.json`的被动浏览器响应记录包含：hydration序号5被6超车，Host回SEQUENCE_NOT_MONOTONIC；selection序号10的异步映射被后续hydration11–13取代，回SELECTION_SUPERSEDED。最后没有新的选择事件，profile停在pending/无ack。M5本地选中正确不能证明Host接受了观察。原工程仍r7/source/snapshot不变、无新增媒体任务。

01–06检查及失败均保留。05的同步response.body收集器未结束，已停止该自有检查；guard清理remaining_owned=[]。06改为被动clone.text promise收集，不等待正文、不改原请求或伪造native事件，才取得上述结果。不能将05观测器挂起归因生产、内存或Chromium崩溃。

## 最小修复

现有Studio桥将document、hydration和selection按产生顺序、单飞上报。入队即冻结JSON与序号；最多64条（含在途），一条真实HTTP响应正文解析完才发送下一条。HTTP/网络/30秒超时/非法回执/队列溢出/会话变化均锁住该页上报并提示从入口重开，不重试旧事件。正常DOCUMENT_INVALIDATED和SELECTION_NOT_MAPPABLE是状态失效，可继续接收新事件；新页面首个hydration可能先于document，Host尚记旧view而返回HYDRATION_VIEW_MISMATCH；仅当前尚未取得最新document接受时允许继续该启动事件，传输仍保持pending，不借旧ack。最新document的入队seq绑定本地就绪代次，旧在途document回执不得覆盖新代次的失效；接受最新document且队列处理完成后才能settled。其他负回执保持失败。

这只是浏览器生命周期内的有界传输，不是第二Job库、时间线或项目状态机。Host原顺序、版本、epoch与最终CAS校验保持严格。transport settled只说明待发已处理，绝不产生ack。当前项目/版本/摘要/Host native ack、current_selection实际范围、原生本地clip、连接和传输均一致，交接按钮才可使用；旧轮询不能清传输失败。

## 验证

使用生产桥脚本+受控延迟fetch验证单飞、不可变事件、失败不再推进、64上界、超时、会话变更、回执序号、正常失效。随后在同一真实Host工程重新验证完整工作台路径。既有NL005影片及冻结证据不重制。
