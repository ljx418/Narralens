# NL-010 封面候选读取 A 独立复核

2026-12-09。复核实施票 `ctx_5127b70fed98` 的 `PROJECT_COVER_CANDIDATE_READ_REPORT.md` 及合同 §16。**真实 Host 和可信工作台 Gateway 路径已独立联通。A 暂缓签收，开流前当前包复核及私有文件根与硬上限仍有缺口。** 回执所列 8 项 SHA-256 全部匹配。

## 新补的真实路径证据

借用 `createdProjectFixture` 启动真实临时 Host，通过原 HTTP intake/bootstrap 取得属主工程，走真实 `native-open` 与 Gateway 的 session exchange。使用合同测试的工作流发布方法，在该 SQLite 临时库登记一个 legacy 封面评审包及其精确候选版本，放置两张小 PNG。没有替换 `CreationApplication` 的可信 delegate 或 Gateway。候选生成及版本登记仍是夹具，生产发布者未据此通过。

- 真实可信 UI 列举 HTTP 200，返回两候选；选一条引用读取 HTTP 200，`image/png`、长度、`ETag`、响应 SHA 与描述符一致。Host 未配置发封面，实际读取从默认稳定私有根成功，也补证停发不影响既有包读回。
- 同一有效可信 UI 会话在列举请求点名另一工程，真实 Gateway 返回 403 `ORIGIN_REJECTED`；在 delegate 前拦截。只带 native cookie/proof 的列举和媒体 GET 均返回 401 `UNAUTHORIZED`，同样没有进入 delegate。§12 用例 12 把两个边界都写成 403，真实两条 alias 的 native 结果是 401；应同步验收口径。没有绕过正常入口向私有 delegate 注入 native/异属主 principal。真实 delegate 的 `trusted_ui` 与 owner 分支经源码复核，前置访问拒绝经真实链验证。见 `controlled-studio-access.ts:308–354`、`creation-application.ts:484–508、699–723`。

## 待修项

1. **异步打开过程中已撤销的包仍出流。** 现 `readCoverCandidateFacts` 只在异步磁盘读之前获取当前 Run、gate、包与版本。媒体方法打开并核摘要后未复查该绑定，Gateway 复核的是 UI 会话。同一真实 Host/Gateway 的临时探针只为确定时序包装 repository，在完成初次 durable 读取后、返回磁盘预读代码前撤下 cover gate。该请求仍 HTTP 200，完整 PNG 送出，随后同 ref HTTP 503。已有同集换包测试在请求前换包，仍有效但未覆盖这条时序。应在列举返回前及媒体交付前，以同一鉴权会话重新核 owner 和当前 Run、gate、包、不可变候选版本的完整绑定；漂移须拒绝并关闭已持有媒体。见 `project-cover-candidate-read.ts:307–335、458–485`、`creation-application.ts:699–723`、`openfilm-studio-gateway.ts:574–581`。
2. **同句柄摘要成立，祖先目录和硬读上限未闭合。** 末级通过 `O_NOFOLLOW` 打开，检查普通文件及字节数，从该句柄读、哈希，只交付验证后的内存字节。现候选读取只检查 set 目录的末级和路径字符串，未验证 root/project/路径祖先逐级保持在私有目录，`O_NOFOLLOW` 只覆盖所打开的末级。预读 `covers.json` 和每张 PNG 的 `readFile` 在没有硬上限时已整读，末次 `fstat` 之后的 `readFile` 也会读至 EOF；文件此时增长可超过预先观测的尺寸，虽然后置哈希会拒绝其字节。16 MiB 的常量是相同数值的两个定义。建议复用有界、锚定的文件读取，在读取清单及任何 PNG 前逐级确认目录或从保留的父目录描述符打开，按上限读取并验证读尾。此项为源码证据，未造越界文件或符号链接。见 `project-cover-candidate.ts:288–308、341–354`、`project-cover-candidate-read.ts:76–78、401–437`。

## 通过与合同对账

- 同集换包、不同 owner session 的引用均在生产 reader 的单元层拒绝。ref 绑定 session、项目、Run、包 ID/版本/摘要、候选 ID/版本/摘要与具名 PNG。两侧各经 `CreativeProjectAuthority.ref` 核精确候选 `artifact_version`、kind、正文格式、定义摘要及磁盘清单。停发保留稳定读根。普通 preview 和附件的 dispatch 与合同仍按既有类型。见 `project-cover-candidate-read.ts:133–160、214–280`、`creation-application.ts:529–544`。
- F1/F3 加同一 workbench 操作及能力标志，F4/F5 说明第四种引用、HTTP alias 仍为 POST call 与 GET review-media。既有 GET 实现仍兼容 HEAD。F2 六项均在，附一个说明性 `note`，是实际记录差异。F6 只新增封面描述 DTO，九个顶层、八个条目键，未新增通用 artifact read。媒体业务错误仍按所冻结的共同传输规则折成 503，与本轮 403/401 的访问层状态分开记录。

独立复跑封面 reader 12、封面 Gateway 代理 4、普通 review-media 5、附件 35，四文件 56/56，退出 0。另完成上述临时真实 Host/Gateway HTTP 探针并正常关停。只使用临时 SQLite 和小 PNG，没有输出运行凭据，未写生产、未运行浏览器或渲染。本结论不覆盖真实候选生产、工作台选图或 NL-010 整体阶段。
