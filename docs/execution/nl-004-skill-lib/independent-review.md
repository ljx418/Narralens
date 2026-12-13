# 独立前向测试（只读）

范围：从零读 Skill，针对研发投入/工程化/企业采用/扩散/其他影响因素的给定请求创作作者源并实际运行 Python 编译器。所有测试产物仅写入本 /tmp 目录；无联网、浏览器、模型、渲染、项目修改。不是产品、视觉或原生交接通过。

## 任务结果

可编译最终作者源：source-final.json；编译产物 final/diagram.workflow.json、final/story.json、final/receipt.json；真实 stdout final-compile.log。exit 0，音频时序为 SEMANTIC_ORDER_ONLY_NOT_VIDEO_FRAMES，Archify/视觉/原生均 NOT_RUN，adopted=false。

自行创作的解释模型：中性问题根并列连向研发转化路径、其他条件。转化路径为研发→工程化→企业采用→扩散→生产率能否提升；行业结构、设备、组织方式组成另一节点→产出。生产率与产出分别成节点，边界明确不混同；没有独立证据来源，因此全用 illustrative 的条件/关联边，不称已证实因果，不编造作用大小、时间或帧。

为了满足编译器只能从一个起点顺向可达所有节点的限制，加入中性问题根并合并其他因素。可使用，但相比用户原句引入额外作者结构；正常多因素汇聚结构不能直接通过。

## 发现

### P2：把正常多因素汇聚结构误判为失联，迫使作者改写模型

证据：natural-convergence.json 为8节点，研发→工程化→采用→扩散→结果主路径，另有行业结构/设备/组织方式三条指向结果的条件边。所有节点均有边连接，无孤立概念，揭示含全部元素；编译 exit 1，stderr 为 AUTHOR_SOURCE_REJECTED: unreachable concept，见 results.json。

根因：concept.py 75-79行从 main_path[0] 沿有向边求可达性并要求覆盖全部节点。外生影响因素朝共同结果汇聚时本来就不应能从研发投入抵达，故这不是模型断连。此限制与 Skill 的“机制链，必要原因与替代解释旁支”等任务预期冲突。

建议：分开验证无向连通性与主路径有向一致性；允许指向主路径的外生条件，或明确支持多根。不可为满足检查而把条件箭头反转或虚构研发影响行业结构。

### P2：文档声称会拒绝脱离旁白的揭示，实际只校验锚点字串与顺序

证据：unrelated-claims.json 保留原始旁白和真实顺序锚点，只把研发/工程化节点改为“海洋温度”“珊瑚繁殖”，边改为“决定繁殖成功”，依然 exit0，receipt 为 semantic_structure PASS。原句完全未提及这些概念；见 results.json 与 unrelated-claims/receipt.json。

根因：concept.py 85-86行仅在旁白中 find(anchor)，没有验证被揭示概念与锚点的关联。Skill 第4步宣称“脚本拒绝……脱离旁白的揭示”超出了实际能力。Skill 虽也说不能自动证明内容正确，但这不足以消除具体拒绝承诺造成的错误信任。

建议：将文案改为“拒绝不存在或错序的旁白锚点；概念与旁白的语义对应须作者/独立复核”，并在回执中区分结构有效与语义内容未核，不必强加模型判定。

## 已证实限制，勿冒充缺陷或通过

feedback-main-path.json 把主路径第一条条件边改为 hypothesis feedback，workflow 的 hash 与未改版完全相同（6199e3f3f492b8bb4e8a7e641cb09671ac28fabddbaedadb749ef440009c9ea9），story hash 不同。concept.py 101行仅用 main/branch/return 路由角色，不在 workflow 中保留 kind/epistemic/source_ids。story 保留了它们，因此并非作者信息彻底丢失；但下游不能只拿 workflow 进行语义审查，必须同时读取 story/作者源。尚未执行 Archify，不据此判断最终箭头/颜色是否误导。

已有 test_concept.py 真实运行15项，全部通过；它们覆盖结构拒绝，不构成语义内容、实际 Archify 合规、几何、视觉、时序或原生消费者验证。没有发现本轮可确认的非法 JSON 输出。最终源成功仅证明该任务在额外结构处理后可生成作者源，不能宣称真实可见图或交接链完成。
