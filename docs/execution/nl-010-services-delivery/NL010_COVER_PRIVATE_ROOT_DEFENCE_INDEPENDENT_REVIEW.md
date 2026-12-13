# NL-010 封面候选私有读根独立复核

2026-12-09。复核 `ctx_2135821fbf08` 及其实施报告。**WSL2/Linux 的私有读根、清单前置校验和加大 PNG 的有界传输定点切片通过。** 四项 SHA-256 与回执一致。 [A2 独审](NL010_COVER_CANDIDATE_READ_A2_INDEPENDENT_REVIEW.md)

- **配置的根自身是符号链接或缺失时拒绝。** 真实根正控可读同一份字节，根自身链接和缺根均返回 `ROOT_UNAVAILABLE`。实现按 Host 配置取父目录，以 `fstat/stat` 比对父目录 dev/ino，而后从保留的父 FD 用 `O_NOFOLLOW` 打开根，从同一父目录 `lstat` 对比根条目，再比对配置路径指向的 inode。独立临时探针在父目录实际打开后、路径身份比对前换成另一真实目录，读被拒 `ROOT_UNAVAILABLE`，FD 数差 0。已握住的根及其子目录按 FD 继续读取。父目录及其上游属于可信配置，祖先别名可以保留。此结论覆盖打开时的同名对象一致性，不把它当成跨请求永久固定的根身份。见 `project-cover-private-read.ts:113–181、281–315`。
- **清单必需格式、身份和恰好两项先于所有 PNG 读取。** 清单本身经锚定及 1 MiB 上限。两条候选的形状、工程/素材、由候选自身字段派生的 ID 与路径前缀经首轮检查后，第二轮才打开 PNG。一项和三项夹具均给出清单拒绝，双项目录正控通过。末尾仍重算整个集合 ID。这是内容证明的补核；本次定点前置的是清单和条目的结构与数量。见 `project-cover-candidate.ts:317–398、418–427`。
- **大图与原媒体传输的边界。** 单 PNG 的磁盘读取硬上限仍是 16 MiB，并按同句柄核实际尺寸和字节摘要。真实 Gateway 搭配代理 delegate 及生产 opener 的大图回归，取得 HTTP 206，传输了大于 1 MiB 的 Range，以不少于两次、每次最多 1 MiB 的窗口交付。越界 Range 为 HTTP 416。两条 alias 和封面命名空间分支仍按原合同。1 MiB 这里是交付窗口，磁盘文件有独立的整文件限额。见 `cover-candidate-review-media.test.ts:279–314`。
- **实际平台。** 本机内核 `6.18.40.1-microsoft-standard-WSL2`。已核 Windows Personal 脚本用 `wsl.exe` 运行 Linux Host 的 start/open，之后 `Start-Process` 只打开其本地 URL。Gateway 由 `NarralensHost` 进程构造，因此 Windows 浏览器使用这条 Gateway 时由 WSL/Linux Host 实际读文件。缺少 `/proc/self/fd` 时私有工具在打开路径前返回 `PLATFORM_UNSUPPORTED`，无路径直读回退。本轮未在原生 Windows Host 实跑，也未签通用 POSIX 支持。见 `tools/windows/Start-Personal-V1.ps1:29–56`、`src/host/server.ts:681–711`、`project-cover-private-read.ts:119–123`。

独立复跑 4 文件 33/33，退出 0。包含私有根 6、私有 reader 8、候选 reader 15、Gateway 大图及 Range 4。另运行上述父目录换代临时探针，退出 0。实施侧的 102 项回归及类型检查修改说明沿用原回执，本轮未重跑整批或全仓类型检查。无生产代码改动，未运行浏览器、真实候选发布或渲染，未签 NL-010 整体。
