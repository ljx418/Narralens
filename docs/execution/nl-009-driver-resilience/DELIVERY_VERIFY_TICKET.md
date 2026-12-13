# NL-009 隔离样片与最终导出的媒体核验证据
第97代 Host 正在运行 NL-009 隔离样片 job_6a8a01886a2847ca9fcdb82802d6c2e5。MAIN 拥有现场流程，重型任务串行。本票只编写核验脚本，不能连接 Host、启动浏览器、渲染、FFmpeg 或立即下载。
复用既有 NL008 样片与交付验证逻辑，参数化为 canonical sibling 交付目录内唯一新增 verify-isolated-media.py，提供 sample、delivery 两个模式。sample 的输入是隔离 sample review 回执（host/run/job/review）和真实 prepare-evidence 的 plan_frames，验证该 Run 对应媒体文件逐一 owner 读回、SHA256、全片 FFmpeg 单线程 decode、帧数、声音、VTT 单行及补件。delivery 的输入是后续 generation 相同的 delivery ready 回执与 Coordinator 实际 adoption context，验证最终产物 snapshot_id/project_id 绑定，按同样方式安全查验完整时长、帧数、影音、摘要、补件。下载只允许现有 loopback owner 路由和运行时发现机制，凭据不打印，有限制大小，原始文件一次写入，保留失败证据，不宣称人验。
具体参考 canonical NL-008 的 verify-reuse-sample.py 与 verify-reuse-delivery.py。运行路径与合同使用精确事实；显示 Windows 路径。完成后只做 compile 与轻量参数自测，返回准确命令和证据格式。429 停票。仅写一个脚本，当前不要执行真实媒体检查。
