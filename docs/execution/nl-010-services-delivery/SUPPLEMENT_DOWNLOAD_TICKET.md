# NL-010 · 已发布交付附件取用接线

沿用已审 production delivery reader 和既有 Gateway 二进制 review-media 别名。在现有 workbench RPC 上用 ready Job 与确属 manifest.supplement_refs 的 ID 取得附件描述符，继续经受信任 UI 会话取字节；浏览器核实媒体长度及 SHA 后保存。描述符的 ref 采用明确的新命名空间，用有界、可逆的非秘密编码绑定 Job ID 与附件 ID（两者各最多 64 字符，总 ref 不得超过 Gateway 的 200 字符）；它只是标识，不是凭据；每次打开都重新验证同一项目、主体、ready 的持久 Job、manifest 与不可变包。复用 openDeliveryMedia 的文件描述符完整性机制，抽取确需共享的部分，不为附件搭第二个存储或 HTTP 网关。禁止 caller 文件名、地址、路径与任意文件读取；响应类型和名字只从已验证的包内元数据派生，限制允许下载类型；主 MP4、原范畴校验和鉴权保持回归。

本票持有 src/host/delivery/download.ts、src/host/agent-driven/created-render-processor.ts 的只读取用、CreationApplication 的 delivery UI RPC/媒体委托、workbench adjunct 对应该操作、对接 UI/轻量测试。不要改 title/intake、旁白、封面生成、原生源/快照、render-snapshot 打包或队列。role 暂只据权威包中的事实标注，缺 role 显示通用附件，不用后缀冒充封面；已登记的 QC 原始证明文件不对普通附件暴露。浏览器用于最终联验，本票的 fixture 先用现有已真实封存形状的临时包测试可取补充物、假 ref、跨项目/owner、篡改、包失效及 MP4 Range 回归。不渲染、不起共享服务。打包入口和封面正式选择由 MAIN 后续合并。遇429停本票。
