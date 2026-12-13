# NL-010 封面独立审核包：MAIN 合同裁决

日期：2026-12-11  
状态：MAIN_DECISION · 允许进入实现  
依据：用户已批准“启用独立封面审核包”；`docs/01_PRD.md` 要求创作者在工作台闭环预览封面；复用 `PROJECT_COVER_PACKAGING_CAPABILITY_VERSION_PLAN.md` 路线 (b)。

## 裁决

1. `personal-short-film` 支持当前 Run 上显式发布、预览、确认或要求修改封面；这是一份独立审核包，不代表章节成片通过。
2. 封面包不新增或满足 `RunGate`，不改变章节阶段、delivery 阶段或现有 Run 状态推进规则。封面是可选产物；缺失继续由交付 QC 记作带理由的 `not_applicable`。
3. `personal-research-film` 继续拒绝封面审核与采用。`local-short-film` 的既有封面闸门与历史包行为保持不变。
4. 采用任务级、显式、不可变的封面事实绑定（方案 b）：复用唯一可选字段 `TaskPrepare.cover_binding?: CoverBinding`，版本由 `narralens.project-cover-binding@1` 自身承担；禁止新增平行 `packaging` 字段，也不改 `Instance.contract_version`。不得把封面能力写回已创建 Run 的模板/plan，也不得更新旧 `request_json`、旧摘要或历史决定。旧任务没有绑定时行为不变；新包装 attempt 只能由可信工作台决定产生并由 Host 派生绑定。
5. 新的封面候选必须绑定同一项目、同一 Run、已确认的候选集合、真实候选字节摘要和来源/权利事实。人类确认绑定唯一候选及其 digest；后续准备/采用仅消费冻结事实，不从可变候选目录或客户端路径重新推断。
6. `accept` 只记录封面选择，不等于素材采用或章节接受。若进入工程封装，必须经现有 Host/Coordinator 受控写入，形成新的 request digest 与不可变封装版本；旧封装和旧快照不被覆盖。
7. 复用既有 `ReviewPackage.kind="cover"` 与持久化审计面；不新增第二个审核状态机、Job 库或文件路径输入。封面候选由窄化的封面专用受控入口生成；工作台复用现有候选预览和决定组件，不开放通用 `task.prepare`。封面包保持 project scope 且 gate-neutral，不能伪装成 `audio` 或章节 gate。
8. 旧的 personal Run 只有在仍为当前可执行 Run、`sample` 由可信 UI 以 `accept_and_adopt` 获认可、同 Run 的 `adoption` 已接受且当前提交 snapshot/source 与该采用事实一致、项目/输入/授权均新鲜时，才允许可信工作台显式创建新包装 attempt；Host 为该 attempt 派生 `cover_binding`。过期/已终态 Run 或旧请求重放必须拒绝或精确返回原回执，不得隐式升级。
9. 保持 MCP `Instance.contract_version` 枚举不变；封面版本只由 `CoverBinding.format` 承担。固定表与迁移收据不变。实现必须确保缺失绑定的旧请求仍按旧语义读取，未知或不合法的绑定 fail closed；完成所有消费端和回读验证前，不启用新的持久化绑定。

## 兼容及回退边界

- 保持 `personal-short-film` 与 `personal-research-film` 的 template version、execution digest、固定 stages/gates、Instance 版本及冻结 SQLite schema 不变；personal 封面只在已认可 `sample` 并完成同 Run `adoption` 的当前 source 上独立申请，不增加 RunGate；本票不做数据库迁移或重建。
- `TaskPrepare` 只使用唯一可选 `cover_binding` 字段；由 Host 基于可信决定派生，禁止客户端指定候选、路径或摘要。没有绑定的既有请求/行必须原样读回，旧 digest 不得变化。
- 不更改 public delivery manifest 的封面 role 合同；封面在内部 supplement/QC 事实中分类，公开引用与既有附件下载合同一致。
- 不放宽 rights preflight、身份校验、Origin、项目隔离、当前 Run、候选摘要、锁或 coordinator 写入约束。
- 回退通过关闭独立封面入口完成；旧 Run、旧封装、旧快照与已存交付全部保留。不得手改指针或删除证据。

## 实现与验收门

实现窗应在本裁决下补齐：

- 唯一 `cover_binding` 的严格解码、生产读取及重放兼容；版本由 binding 自身格式表达，不新增能力登记表；
- personal 的前置事实限定为当前 Run 的 `sample` 由可信 UI `accept_and_adopt`、`adoption` gate accepted，且绑定的已提交 snapshot/source 仍与当前权威一致；不增加 Run stage/gate；
- 工作台只开放封面专用的请求/预览/决定操作，不开放通用 `task.prepare`，也不接受客户端候选或路径；
- 个人短片封面审核包的发布、工作台预览、确认/改稿路径；无 RunGate 的情况下决定可审计、可重放且不改变章节进度；
- 确认候选的绑定、受控准备/采用、提交快照、交付 supplement 与 QC；封面缺失仍不阻断；
- research 拒绝、旧 personal 请求/旧 Run、legacy cover gate 的回归；跨项目、旧/错候选摘要、路径逃逸、候选变更、迟到决定和无绑定请求的负例；
- 至少一条真实 Host personal-short-film 闭环，证明候选→包→工作台决定→冻结绑定→受控快照/交付→重开读回；真实研究流程拒绝负例；
- 以冻结文件清单和重算 SHA 交付证据，之后由未参与者集中独立复核。当前实现报告中的局部单测不能代替此门。

在真实闭环与独立复核通过前，`R4_SLICE_ACCEPTANCE.json.stage_closed` 保持 `false`，不得声明 NL-010 PASS，不进入 NL-011。
