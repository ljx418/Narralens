# NL-011 R3 闭包候选独立复核 R1

日期：2026-12-13（UTC）  
复核对象：`NL011_READINESS_CLOSURE_CANDIDATE_R3` 的 MAIN 冻结字节。  
范围：封装完整性、R2 发现修复、证据绑定和结论边界。未运行 PLAN、runtime freeze、EXECUTE、H5、Host 或产品测试。

## 结论

**NOT PASS — BLOCKER 0 / MAJOR 1 / MINOR 0**

MAIN 冻结收据绑定的候选锚点与复核时文件一致：

- `INDEX.json`：`350d9f03affcdcc4303f614ab798f045f3ac332ddb2daa908d099ce5e41057dc`
- `SHA256SUMS.txt`：`64adcbcc736e3741f34c806c7bc71f97713aa50d64ee19431b9dbf6b074d7120`
- 完整性校验器：`3c7fef59eb6ff278dbec99bf061f55d02d50c84144ece3f9ac2047bc8730ddc3`
- M03 回归：`6bec90834621b023ed35a5656e27cd61316ae65f744dd31abb7d4175e4c377dc`

## MAJOR：S7 可漏过未登记目录符号链接

`tools/verify_candidate_integrity.py` 的 S7 用 `root.rglob("*")` 枚举，再仅把 `path.is_file()` 为真的条目纳入 `on_disk`。未登记目录符号链接本身不是普通文件，递归也不遍历链接目录；因此包中新增指向外部目录的符号链接及其内容，可能不进入未登记文件检查，违反 fail-closed 约束。

现有 M03 回归覆盖新增普通文件和索引路径逃逸，但没有目录符号链接负例。需拒绝候选树内所有符号链接节点，或采用不跟随链接、但显式枚举并拒绝链接节点的遍历方式；增加目录符号链接负例后，以新候选、唯一新命令号重做受影响证据，再重新冻结和独立复核。R3 是已冻结历史候选，必须保留原字节。

## 已核对的其他项目

- MAIN 收据绑定的 INDEX、清单及关键文件 SHA 与复核对象相符；候选 51 项和历史归档 94 项摘要清单通过只读校验。
- 未关闭项计数为 28，OPN-01…OPN-28 与摘要一致；两项 M01 回归约束摘要、清单和实际条目数量相同。
- R3-31…R3-37 捕获含 argv、cwd、UTC、exit 及输入/输出摘要元数据；M01–M04 定点回归通过仅说明这些窄范围的回归成立。
- R3-01…R3-07 缺失已披露且未重建；R3-08…R3-30 superseded capture 归档清单相符。
- assertion registry 的 43 项状态为 OPEN=41、AGGREGATE_NOT_RUN=1、STATIC_ONLY=1；0 项关闭。候选声明 NL-011 NOT PASS/NOT READY、H5 NO-GO/NOT_RUN/未授权，未夸大定点回归。

## 放行边界

R3 **不得**作为 NL-011 readiness pass，也不授权 PLAN、runtime freeze、EXECUTE、H5 或任何 Host 写入。下一步是保留 R3 原件，修复符号链接漏检、补负例和重新生成独立候选；修复候选经 MAIN 核验、冻结后再交未参与者独审。NL-013 与 NL-014 状态不因此改变。
