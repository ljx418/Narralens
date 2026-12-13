# NL-011 代理产物工具身份实施

ClaudeCode 唯一写入者。实施根 C:\workSpace\videoWorkLine\Narralens-agents\main-integration，HEAD fe665c32c491d2acc526fa4f05d334e58e436841。文档根 C:\workSpace\videoWorkLine\Narralens。按 docs/process/V2_NL011_PROXY_PROVENANCE_TICKET_DRAFT.md 的写入白名单、SHA 和技术约定实施。本文件授权开工。代理两文件与判据 R2 独审的三个冻结文件没有重叠，可以并行。开工前核对两个源 SHA；不一致先停。

验收：轻量离线用例证明 PATH 解析后实际编码和取版本使用同一绝对路径，相同版本横幅的两个替身仍可区分。验证产物发布前工具身份复核、代理及身份的原子持久化、旧行兼容和不合法的部分字段。实测默认定向测试和类型检查，记录 exit、用例数、源码和回执 SHA。若需白名单外改动，先报告依赖。只写白名单四项，不运行真实 Host、H5、PLAN、Route B、媒体任务、GPU、提交或推送。遇 429 停止本票。
