# 保留的检查失败与修复

- qualification01：TypeScript拒绝null原生观察值；转换器现在接受null并拒绝生成猜测帧。
- qualification02：两条既有测试仍写旧按钮字样和旧5秒读取周期；分别对齐只读按钮与1.5秒串行观察，保留不重叠读断言。
- qualification03/04/05：通过；后续独审新增边界修复后重新检查。
- qualification06：105通过/1失败。新增存储失败fixture替换Storage.prototype，实际happy-dom localStorage未走被替换方法，故没有触发失败分支；qualification07改为替换实际global localStorage并断言阻断setter确被调用，再检查警告保留。生产持久化失败提示与复制状态已分开，不降低断言。

所有旧输出原样保留，当前结果以最后完整候选为准，不签全仓测试。

- qualification08：新桥10例通过，老桥sandbox五例缺浏览器addEventListener/AbortController/响应text；补齐接口，两个多事件断言改为先验证单飞1、真实响应结束后才2；去重和序号断言保留。qualification09：116通过。
- qualification10：120通过；随后独审发现旧在途document回执可能覆盖新document已入队状态，新增按最新document序号的代次守卫与相应延迟回归，qualification11为最终候选。
- 实际页面07：自有Host重启后尚未ready时连接旧端口遭拒，未进入UI；后续只读等待当前Host就绪，不重启媒体任务。
- 实际页面08：真实复制已成功，测试去读系统剪贴板被浏览器拒绝；后续仅在隔离QA上下文授予读取以验证文本，产品不读取剪贴板；生产手动复制回退仍保留。
- 实际页面09：11个步骤通过，重开时遇HYDRATION_VIEW_MISMATCH，按真实启动顺序补齐bootstrap代次；原记录及旧截图capture-09/保留。
