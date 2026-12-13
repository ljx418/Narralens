# NL-011 · 代理产物身份票草案，待首票独审

源基线：main-integration HEAD fe665c32c491d2acc526fa4f05d334e58e436841。预留唯一 ClaudeCode writer。票须由 MAIN 在判据独审后核实回执和文件 SHA 再发布。

| 拟写入文件 | 当前 SHA-256 或新文件约束 |
|---|---|
| src/host/materialize/proxy-renderer.ts | a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10 |
| src/host/materialize/materialization-store.ts | 6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32 |
| 新建 tests/wave2/m3/nl011-proxy-identity.contract.test.ts | 须不存在；仅轻量离线合同验证 |
| 文档根 docs/process/V2_NL011_PROXY_WORKER_RECEIPT_R1.md | 新回执 |

生产接口：ProxyRenderer 的固定 argv 当前以相对命令名调用 ffmpeg，结束后另查横幅。下一候选在每次 materialization 解析一次实际执行路径，转成 realpath，校验执行资格，计算二进制摘要；本轮所有 ffmpeg 调用和版本查询必须复用该绝对路径及既有环境约束。完成后重新验证同一文件身份和摘要，变化或未知不能产生可供 H5 使用的身份。stdout 字符串只是版本证据的一部分，不能代替二进制摘要。不可接收用户指定工具路径。

落盘：把 binary_path 和 binary_sha256 作为成对字段传入现有 setProxyAndTool，沿用 proxy_json/tool_json 同一原子 UPDATE。兼容旧调用与历史记录的两字段均缺失形态；拒绝单项缺失与畸形值。既有无字段行读取不回写，其 H5 保持 OPEN。保持 R4 撤回无 tool_json 旧 ready 行的行为。materialize-service 原有传递点保持，公共 DTO 不在本票。判据读取同行记录，无需重做接线。

MAIN 源码复核确认三处接缝：`#runFixed` 实际启动编码进程，`#ffmpegVersion` 目前从 PATH 单独启动，`materialize-service.ts` 将完整 `rendered.tool` 交给 `setProxyAndTool`。将解析后的绝对路径作为**单次渲染局部值**传到前两处，禁止用实例字段缓存本轮身份（同一实例允许跨项目并发）。编码及版本查询完成后的文件身份与摘要核对应位于 `#artifacts.put` 前；工具无法使用走既有可恢复的媒体工具错误路径。现有 ffprobe 做输入/输出验证，不能赋予 ffmpeg 身份；保持既有参数、验证和资源上限。二进制文件用流式摘要，Windows 使用原生绝对路径和受支持可执行扩展名，POSIX 保留可执行权限检查。校验覆盖实际部署平台，无法实测的平台在回执标注。

自验须用同版本横幅的两个测试替身证明只记录实际调用的二进制；若覆盖遇到产物或工具变化，必须拒绝或保持 OPEN。以纯合约测试和类型检查为限，记录源码 SHA、命令和结果。不启动 Host、H5、PLAN、Route B、真实媒体任务或 GPU。原生身份与 preview receipt 属后续票。
