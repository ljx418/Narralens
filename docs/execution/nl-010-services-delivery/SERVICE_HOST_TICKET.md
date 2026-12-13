# NL-010 · 项目内生成旁白候选

MAIN 合同决定：声音会改变实测时长、分镜和输入闭包，故旁白生成放在工程创建后、Run 输入闭包冻结前。沿用现有 Gateway 工作台 RPC，通过独立 workbench.v1 操作 narration.candidate.prepare 接到 CreationApplication。禁止塞入 assemble_draft、复用无关 Job kind 或增加 Job/数据库；禁止修改 agent.v1 冻结合约。当前票先交实际 Host/Gateway 操作和 fixture 验证，Skill 指引和正式服务验收由 MAIN 收口。

输入精确为 {work_unit_id,text}（使用现有适配器限制，严格拒绝多字段）；project 与 principal 来自可信 UI 委托，先检查项目归属、有效工程及服务器配置，之后才写文件、读取 provider。provider 地址、声档、精确授权用途及模型版本仅由 Host 启动配置提供，默认关闭，不读用户请求中的路径或服务地址。绑定 project_id + work_unit_id 使用现有 NarrationSubmissionLedgerStore。重放用相同键。校验输入文本大小，输出只含结果状态、摘要及取用所需的安全相对路径，无本机绝对路径、参考样本、token 或上游原始错误文本。服务未配置、不可达、未授权、归属失败时不产出可用候选；提交结果不明用既有 PROVIDER_RESULT_UNKNOWN、禁止重发，轮询未完成可返回待继续并沿用原键。请求等待接近既有传输时限时优先有界轮询，不拉长全局超时。

候选以 receipt 已确认的 WAV 为准。私有 attempt 留在 Host 劳作目录，只有成功 WAV 可原子发布至已配置的 LocalAssetRegistry sourceRoot 的 Host 保留相对目录，终名应含内容摘要，重复生成同一文件不得改写已有字节。走既有工作台本地素材入口供操作者确认导入，素材登记与 brief/分镜闭包沿用原链。候选响应返回相对路径、时长、摘要和标注 synthetic，不自动改 brief、不自动采用。若 sourceRoot 约束或 RPC 响应模型不支持，先反馈具体冲突和最小调整，别改动全局约束。

允许修改旁白模块、CreationApplication 限定接线和启动选项、workbench UI adjunct 注册/客户端及聚焦测试。先证明真实 Gateway 路径下有归属检查、配置未启用、候选成功可被现有素材入口枚举或确认、同键重放及冲突。使用临时 SQLite、loopback HTTP 协议 fixture 与 synthetic PCM，禁止起停共享服务、使用真实声档、下载模型或跑渲染。若没有可直接不跑渲染的 Gateway fixture，可用 Host 项目鉴权集成，报告明示 Gateway 痕迹缺项。429 停票。
