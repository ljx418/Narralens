> 2026-12-04更新：原job9b已由正常Host65恢复为attention，旧Run已实际取消；新Run78f1已真实UI授权。仅在真实context无active Job时调用checkpoint-run-01/close-owned-idle-studio.py；它按当前Host直系child+start+固定脚本校验并pidfd SIGTERM，不重启Host。用户已暂时取消固定Linux15/10GiB储备，入口显式observe-cache-disk-only；下文旧「不得降低磁盘门」已被该明确授权覆盖，其余预算与授权边界保留。

# 整片预览之后的资源衔接（操作方案，尚未执行）

当前 preview job9b attempt2 正在运行；不得在运行时执行本页停止动作。

## 已从当前代码确认

- `src/host/m5/openfilm-studio-supervisor.ts` 的 Studio 会保持运行，浏览器关闭不等于服务退出。
- `src/host/m5/isolated-studio.ts` 启动 Host 直系、独立进程组的 `openfilm-studio-child.mjs`；`isAlive()` 检查实际 leader。
- 该 child 已实现 SIGTERM：关闭自己的 Studio、删除自己的临时目录并退出；父 supervisor 下次打开时检测死亡并重建。`server.ts::onStudio` 先关旧 gateway 再创建新 gateway。
- 成功的 prepared preview 在 `preview-prepared-source.ts` 删除自己的 workspace；失败保留不是可发布成片。

## 正式导出前

1. 等实际完整 preview 成功、审阅包出现，完成全解码与原声/字幕检查、实际看图，再沿真实 UI+Coordinator 采用，浏览器在 finally 中关闭。
2. 重新读取原 Host context，必须没有 active Job；核对实际采用的 snapshot/revision，不能把计划值当实际值。
3. 若 Studio child 仍在：只匹配当前 instance PID 的直系 child，argv 必须包含本 W 固定的 `src/host/m5/openfilm-studio-child.mjs`。记录 PID+进程 start，使用 Linux pidfd 对这个精确 child 发 SIGTERM，等待退出；不发送给 renderer、不扫全机、不动其他项目、不自动 SIGKILL。退出失败则先诊断，不叠加正式渲染。
4. 原 Host/DB/Run/授权/源码保持。读取实际 idle RSS、disk、guard；继续原 render_snapshot 任务。正常 Host 不必为释放 Studio 而整个冷重启。
5. 若确实需要冷 Host：仅在无 active Job 时走原 launcher stop/start；先估算现有 Linux 15GiB启动门是否满足，避免因冷重启被启动门拦住。不要降低磁盘门或手改 Job。
6. 实际新输出完成后，从真实 UI 打开原工程并 reload，检查重建 Studio 的 fresh native_ack 与 snapshot/revision/source 一致，不能把 supervisor 的重启代码当作实际成功证据。

## 保持边界

- 这是既有自有进程的局部资源管理，不新增生产 API、renderer、timeline、数据库或常驻 worker。
- 当前8h Run grant到期时间以真实授权回执为准；需要新授权时只能走实际 UI，不能续改旧授权、回拨时钟或修改数据库。
- 所有动作均留原始结果；不能因为释放了 Studio 就声称正式全片/重开已通过。

## 导出前授权时长检查

原grant实际18:19:10Z到期。长导出前比较剩余时间与真实3h执行预算，不能假定还活着就足够。当前PersonalRunControl只在授权过期或失败步骤时显示授权按钮；不能声称它已有主动续授权按钮。若剩余不足，需要先核真实UI路径，必要时无任务期间做最小UI补充后实际新确认原相同scope、生成新grant；不得数据库延旧grant、制造失败来换按钮或只在driver上下文自造trusted UI。本项尚未需要执行，先等实际整片预览完成及采用后的时间判断。
