# 原生热读取缺口：根因与修复范围

## 失败与根因
真实第二主题换镜后正式成片成功，但同一 Host 原生工作台字幕读取出现503，Native ACK未产生。保留real-swap-ui-001及real-workbench-ui-016/018失败，不以冷重开017成功替代热读取通过。

Host24诊断的具体拒绝为NATIVE_SOURCE_CACHE_UNWITNESSED，资源池使用0、无释放不确定。发现工作副本内`.film/cache/film-duration.json`。固定上游`studio/server/server.mjs:349`普通GET工程会调用warmFilmPoster；`pageframes.mjs:130/165`延迟十秒后pageFrame绘制整片；同文件107写duration缓存。已禁显式poster/frame/wave/history端点仍挡不住普通GET的隐式副作用。初始短fixture重开未跨过十秒，因而假设不足。

## 最小修复
仅owned isolated Studio child引入专用pageframes包装：保留上游原7个导出对象/函数，只有warmFilmPoster不再安排后台绘制。既有loader通过独立query URL实例注册，避免共享initialize state覆盖原offline host guard。vendor、固定版本、严格cache验证、源digest、授权和legacy/in-process入口保持原义。显式派生端点仍拒绝；用户仍通过原生视频及完整候选/正式MP4审片。

## 验证与证据边界
先跑相同真实媒体组件跨12秒读取和旧版负向对照，再验证真实两工程、真实Native ACK、重复字幕读、WAV解码、正式成片读取与冷重开。并验证owned启动、外呼负向和close。仅组件测试不算个人工作流验收。
初版双register同一URL未通过，保留native-readonly-warm-001；修复为不同模块实例，后续捕获单列。初次原始缓存拷贝命令误用cwd，在owned stop后缓存随工作副本释放，原文件未保留SHA；native-duration-cache-failure-001.json诚实披露，原Host诊断日志及浏览器失败记录仍保留。不得声称保留了不存在的原始文件。

全部自动交互为开发演练，人类验收NOT_RUN。

## 第二个可达根因：新浏览器序号与旧桥复用
019真实第二主题在新Host25跨12秒全部通过。020首片回执实际loaded，但验收脚本误保留第二主题配音SHA，按错误期望失败；原记录保留。022更正首片期望后，同Host新Chrome profile再次打开该工程，字幕/水合均成功、selection已发，回执仍unknown。原因是transport按sameScope复用native proof及binding，producer保留lastSequence；新profile的localStorage为空，从1开始，全部小于上一次13，不能产生新ACK。

处理：仅携带nativeObservation的显式ticket exchange，退休该scope旧native proof/read token和旧bridge，再建立新bridge；旧序号绝不重置，晚到旧事件拒绝。独立UI delegate寿命不变，非observed legacy传输复用保持。历史controlled-native-entry前审及旧same-proof测试是历史行为，本次明确替代observed native proof复用，不改写旧Gate。新增测试覆盖新profile从1开始真实选镜ACK、80次native-only容量（仅首轮带UI）、旧native拒绝、独立UI仍可读与撤销；完整UI delegate仍有64个未过期会话上限。

本次修复不重新采用或渲染两部已交付工程；版本、source_digest和MP4摘要须与原记录一致。
