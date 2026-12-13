# 源素材复制限速窄复核

独立只读审查：nl004_svg_independent_review。3项限速测试、19项原NativeDraft IO测试、tsc通过。不是全片运行或人验通过。

初审把停止时活跃的preview Job当作写入者，提出未覆盖preview-copy的P1；保留此经历。依据cache-growth-cause-exact.json逐字节差分、85文件mtime和DB source-job映射重新复核后撤销该P1：456,496,185字节增量精确为Assembler source stage，滚动监测晚约32秒停止。

每1MiB先等250ms、无空闲突发额度；取消可打断等待，hash、私有fd、inode清理不变，新模块纳入capability闭包。其余preview/final副本路径未限速是范围限制，不宣称全路径IO限速。必须再取得原guard真实运行结果。
