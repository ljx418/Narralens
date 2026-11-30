# 原生呈现属性的只读投影（个人V1）

## 真实触发与目标
已采用的95.833秒工程revision2包含组装器生成的video muted/style。固定OpenFilm解析器给出volume=0及object-fit:contain，而旧adapter认为未知字段，导致MCP context.read拒绝。004诊断保存24条问题；005以实际原工程证明字段修复后context可读、原提交未变。

## 具体合同
EnginePort仍恰好7方法。EngineClip新增可选muted:true和layout_box:{left,top,width,height}，只在实际存在时输出；schema严格拒额外字段。video volume=0被表示为muted:true，其他gain/字符串音量拒绝。picture默认object-fit:contain归一到既有默认语义；page仅四个独立像素整数left/top/width/height可建模，0≤位置≤8192、1≤尺寸≤8192。任意其他CSS/override继续产生completeness problem，不静默删字段。

旧M4消费者图/恢复plan尚不支持这些属性，明确拒绝而不算无影响。个人整源采用继续走既有SourceProof/Coordinator，不绕开base、锁或审批，不扩原生直接写权限。

## 时间表示
实际004投影出现130/30秒被floor为129帧造成一帧重叠。只在距离整数网格≤1e-9帧时恢复该整数；真正非网格仍按冻结rational模型floor/ceil。只改读取的原生小数归一，不改源/全局时间合同。

## 证据边界
005真实context读取通过不等于完整V1/导出/人验；projection-read-checks-001的新增实际读取测试503保留，继续核其fixture装配，不隐藏失败。后续候选必须复验源码模型、原生解析、实际HTTP读取与旧拒绝行为。音频仍待人听审，独立审查尚未执行。

补充实际验证：固定上游film-doc.mjs BOX_OF_PROP把四个定位CSS剥离到box{x,y,w,h}；已明确映射page四字段box并拒旋转/未知字段。004类型0、33单元通过、真实3秒预览→采用→HTTP context 1通过/3未选；001..003失败日志保留。checkpoint238f586，schema仅排版收敛并验证JSON逐值相等。
