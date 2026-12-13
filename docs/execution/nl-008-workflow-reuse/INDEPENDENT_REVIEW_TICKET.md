# NL‑008 独立审查票

前置条件为 MAIN 确认 `cold-reopen-receipt.json`、`accent-frame-evidence.json`、`reuse-verified-export.json` 、`review-candidate.html` 以及完整 MP4 均已生成，且正式候选已经冻结后才派发。只读审查，写入范围为本目录 `INDEPENDENT_REVIEW.md` 与 `independent-review-receipt.json`。严禁启动生产任务、切换 Host、改动产品或验收证据。核对旧 V1 只需成功读回和比较摘要。深度解码已由 MAIN 执行，可抽检小段和实际文件摘要；无需重复跑全量编码。

- 从生产装配定位 Host、工作台 Gateway 以及 MCP 的真实入口。验证保存、发布、跨项目绑定调用现有 Host，同库拥有版本记录，交付由原 Coordinator、OpenFilm 和 NativeRenderer 完成。
- 核对版本状态和权限。图的未知能力、缺依赖、成环，陈旧保存、未授权启动、错误分镜分别有真实拒绝结果和无 Job 或状态污染证据。判断已发布后复用的是准确的模板 ID、版本和内容摘要。
- 核对两份聊天的原始指纹、独立项目的授权素材和脚本所述边界。复用应证明一个受控重点色进入产物。历史使用场景中的旁白、时序和统计数据要能溯源。发现把叙事标签或色块示意当作生产渲染的证明时，退回该声明。
- 用正式交付摘要核对 MP4，对照原版与新版本在同一帧的统计图。检查帧数、音轨、正式采用快照、字幕、全解码与冷重开的记录。用浏览器截图检查 UI 提示与真实服务状态匹配。
- 工作台设计是否可操作，人工验收页是否说明受限范围、准确 Windows 路径、每步操作、门限和待人工确认状态。人工签署留给用户。
- 输出 PASS 或 NOT PASS，按 BLOCKER / MAJOR / MINOR 报告。每项引用实际文件或测试、影响范围与可复核方式。对未执行的验证单列。

机器回执保留字段 `status`（`PASS` 或 `NOT PASS`）、`blocker`、`major`、`minor`、`report`（`INDEPENDENT_REVIEW.md`）、`report_sha256`、`delivery_sha256`、`review_candidate_sha256`（验收候选页文件摘要）、`reviewer_dispatch` 与 `human_acceptance`（固定 false）。报告内容、文件哈希和结论必须一致。若代码阶段已有报告，也必须核对最终冻结代码哈希及任何后续改动。
