# 个人模板本地审片用途（实现中，未阶段验收）

## 问题与决定
历史组装/证明/采用/恢复/导出把 license.commercial_use=false 统一当作完全禁止处理。个人V1的本地非商用粗剪审片不等于商用发布，不能为跑通测试把原许可布尔改为true。
仅已登记的 personal-short-film@1 采用本地非商用审片用途；它仍要求每项素材的 status=cleared（操作者已声明当前本地用途获准），保留 commercial_use=false、来源、原登记摘要和许可说明。未知/受限/缺少事实、内容漂移仍拒绝。此决定不授予模型或第三方素材许可，不等于商用/公开传播已获授权，不自动把unknown变cleared。当前开发样片的自动声明为开发演练，不是用户内容或商用批准。

## 具体约束
- Host 从同一数据库当前 Run 的 template/version、scope摘要、不可变 plan 与登记模板关系派生用途，调用者不能提交 allow/waiver 覆盖它。
- personal-use-policy.ts 同步只读检查真实Run/plan；未知/旧模板/不一致全部保持原商业门槛。
- 组装请求只增加 Host-only intended_use=personal_noncommercial，进入原 draft-plan 摘要。只读Verifier用Host派生策略重建并逐字节比对原计划，不相信stage自述。
- 事实读取、发布前后复核及恢复各自检查同一真实Run政策；仍比对登记行和素材字节，不修改资产事实。
- 已提交快照导出复用原渲染器/QC。个人导出传递明确用途，许可检查只证明本地非商用审片；旧导出缺省仍检商用。
- 包ID/交付ID包含个人用途隔离后缀的摘要输入；同快照同编码配置的商用与个人包不可互相重放。既有legacy ID与默认规则保持。
- 交付QC文字和工作台成片区明确用途与商用未认证。manifest中的原权利附件继续保留false，不用用途声明取代实际许可。

## 验证要求
纯计划：缺省商业门拒false；个人用途保false且改变plan hash；unknown仍拒。预检：缺省拒、显式个人允许cleared/false、restricted仍拒；两用途包身份不同。真实生产链：用明确仅本地非商用的诊断素材，通过实际组装/Verifier/预览/采用/快照导出，不能只在纯函数传一个布尔就宣称接线完成。最后还需真实混合素材及独立复核。
