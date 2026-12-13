# NL-011 · 下一候选的代理溯源输入裁决

MAIN 依据 [R4 限定独审](../execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R4/INDEPENDENT_REVIEW.md) 及当前实施工作树的六文件 SHA 对照结果，确定下一份 readiness 候选的输入。实施 HEAD fe665c32c491d2acc526fa4f05d334e58e436841，工作树有既有改动。

- OPN-R5-07 下一候选不再引用空的 R2 集成目录，改用 R4 的 source-sha256.txt、evidence-sha256.txt 与 INDEPENDENT_REVIEW.md。
- OPN-R5-DRIFT-SRC-02 materialize-service.ts 绑定 R4 已审字节 4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248。
- OPN-R5-DRIFT-SRC-03 materialization-store.ts 绑定 R4 已审字节 6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32。

两条漂移归入 R4 代理溯源修复。新候选使用当前已复核字节，R7 旧摘要和冻结 R5 registry 保留为历史。实施前若六文件有变化，记录差异并复核受影响范围。下一候选仍需单独处理整树 source-lock。此裁决只处理输入，实际 H5 renderer 身份与 verdict 消费者仍待核对，Route B、H5、真实 Host 重启没有新增验证证据。
