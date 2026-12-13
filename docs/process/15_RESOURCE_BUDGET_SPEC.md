> 2026-12-04 用户最新授权：暂时移除缓存文件系统固定15GiB启动／10GiB停止门槛，继续NL005。个人入口显式传`--observe-cache-disk-only`；实际磁盘余量仍落日志，内存/RSS/CPU/C盘储备/专属缓存大小与增长速度监督保持。默认未传该参数的其他调用仍保持原门槛。不得把本授权扩展为无限写盘或资源异常不停。此项覆盖下方Linux缓存盘15／10GiB条目。

> 2026-12-04 授权 paging 模式补充：`--allow-windows-paging` 下，WSL 余量以真实 `/proc/meminfo` 的 MemAvailable + SwapFree 计量；默认模式仍仅 MemAvailable。不是把 Windows 页文件当成 WSL swap，也不提高 RSS、CPU、磁盘、缓存增长上限。6/4GiB 数值门保持，但计量口径发生变化。旧停止日志没有 SwapFree，不能反推旧任务本应通过。日志新增实际 swap 字段和余量口径。

> 最新用户覆盖：用户明确授权本项目使用虚拟内存恢复渲染，不再以Windows可用物理RAM低于8GiB或运行时低于4GiB拦截。调用加`--allow-windows-paging`，物理RAM仅观测；其余进程RSS/CPU/WSL/磁盘/增长/清理边界保持。下方物理RAM表为未启用此授权模式的历史默认。授权证据：docs/execution/nl-004-vector-adapter/paging-authorization/authorization.json。

# Narralens 当前资源预算（NL-004/005 完整审片）

本文件是当前口径。8GiB是浏览器重型档的保守余量，不是项目启动或配音的硬件最低要求。此前增量修订完整保留于 [历史记录](history/resources-before-six-chapter-20261202.md)，SHA256 `401fe2fc4127419f29ccaaf19b8bfd8093e2d17d90bf29f795d661066f90e239`；下表替代历史中的冲突表述。

|任务档|Windows空闲：启动／停止|WSL空闲：启动／停止|本任务树RSS／CPU|专属缓存／每分钟增长|
|---|---|---|---|---|
|工作台、录音、文档、声音建档|不加载模型，不适用8GiB前置|轻量文件操作|按实际轻量使用|不创建大中间件|
|speech-align，离线CPU转写|3／2 GiB|2.5／2 GiB|512MiB／最多2核|128MiB／64MiB|
|media-inspect，元数据及少量截帧|3／2 GiB|2／1.5 GiB|512MiB／1核|128MiB／64MiB|
|review-encode，完整审片FFmpeg|3／2.5 GiB|3／2 GiB|512MiB／1核|768MiB／128MiB|
|media-edit，保留旧通用配置|5／4 GiB|4／3 GiB|512MiB／1核|768MiB／128MiB|
|heavy，浏览器或原生重型渲染|8／4 GiB|6／4 GiB|2GiB／2核|1.5GiB／256MiB|

编码启动3GiB＝公共保留2.5GiB＋进程树上限512MiB。依据历史r4真实404.6MiB、修后八类真实片段185.6MiB，后续阶段继续实测；不能因为超限就提高树上限。转写首两章单核约300MiB，后四章最多2核；不并发转写进程。非浏览器档均拒绝浏览器子进程；media-inspect不用于模型或成片编码。

## 共享声音服务

只复用已运行的Draqiva／ComfyUI。单任务最多100字，最多180秒，顺序提交；共享队列非空不插入新任务。Windows空闲3GiB启动／2GiB停；全GPU空闲4GiB启动／2GiB停；单任务输出64MiB上限。约5秒采样系统状态，越线只调用已核验的 `/api/jobs/{prompt_id}/cancel` 原子按ID取消，禁止全局interrupt、unload或kill。协作取消不保证算子立即退出，仍查询任务事实。

新本人短样15.8秒约15.4秒完成，采样宿主最低空闲3.77GiB、GPU最低空闲11.6GiB。GPU为全机采样，不是模型独占峰值。完整声音86任务全部完成；客户端中断时任务回执先核对、取回，未重复POST。短样通过不等于整章读音逐字人验。

## 执行、文件与停止

- C盘至少10GiB启动／低于5GiB停止；Linux缓存盘15／10GiB。不可只看WSL空闲代替宿主。读不到资源数据不启动受控任务。
- CPU媒体命令通过 `tools/run-resource-bounded.py`。RSS约2秒采样，宿主等约10秒采样；这些是轮询停止阈值，不是内核瞬时硬限制。保留准确命令、输出、退出与清理记录。
- 每次仅一个转写／编码阶段。长程监督进程与短命工具外壳分开，记录PID出生标识；外壳退出不等于任务结束。以实际PID、服务task／prompt、资源日志及产物核对，不因观察超时重启。
- `full-film-preparation/launch-stage.py`和阶段驱动仅管理本任务。丢失监督进程且无完成记录时停下来诊断，不重新提交。用户要求停止时先停本任务调度，再按ID停止对应监督进程，避免继续派后续阶段。
- 视频原件、静态图层循环输入与编码缓存放任务WSL目录；静态PNG先复制并核SHA，减少逐帧访问Windows文件系统。Windows目录保留待审成片、文案和必要证据。
- 仅清理出生标识匹配的所属子进程和明确可再生缓存；章节安全完成并核SHA后清理其编码片段。原件、未完成状态、失败输出与失败日志保留；日志使用独立attempt文件，不覆盖。
- 非零退出、资源越线或媒体错误停止当前阶段。FFmpeg即使返回0，也须检查错误日志和精确帧数；不完整输出不能当作通过。修复后仅验证已定位问题，不反复碰运气。
- 本轮曾捕获PNG读包ENOMEM、进程树约177MiB，不据此宣称整机OOM。失败片段和阶段记录保留，改本地PNG后定向片段通过；根因仍不冒称完全证明。一次原逐片日志被修复覆盖的证据限制见 `png-input-failure.json`，以后独立attempt保留。
- 不清理其他项目、共享服务、系统swap，不改全机WSL配置，不读取J盘，不自动下载模型或触发付费provider。SIGKILL／宿主强制终止无法保证finally执行，必须核对真实状态。

完整片的最终资源实测见其交付目录内 `resource-audit.json`；未生成该文件前，不把计划预算当成已测峰值。
