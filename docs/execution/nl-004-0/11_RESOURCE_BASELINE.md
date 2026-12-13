# 本地资源基线与边界

时间：2026-12-02T14:14:22.577013+00:00。这些是共享整机瞬时值，不是某个模型的独占峰值或未来准入保证。

| 项 | 实测 |
|---|---|
| Windows内存 | 可见总量31.76GiB，空闲5.61GiB |
| WSL内存 | 总量15.50GiB，可用9.80GiB |
| GPU | 0, NVIDIA GeForce RTX 4090, 616.92, 24564, 12478, 11661, 61（显存单位MiB，最后为利用率%） |
| C盘 | 可用291.83GiB |
| WSL盘 | 可用18.81GiB |

Comfy队列running=0/pending=0，但GPU利用率61%，不能认为独占空闲。当前H3约20.98GB UNET、Qwen约5.88GB UNET均不是实际显存峰值，CLIP/VAE与offload还会增加内存需求。

黄金基线截取使用既有review-encode，单核/512MiB；实际进程树峰值101.3MiB，宿主采样最低3.15GiB，exit0。检查使用media-inspect，峰值78.8MiB，exit0。两阶段已退出，不启动Chromium或GPU推理。

预算不变：heavy浏览器/原生渲染需Windows8GiB/WSL6GiB起步；review-encode需Windows3GiB/WSL3GiB，保留Windows2.5GiB停线；CPU检查用media-inspect。新图像模型不得借轻量编码档运行。语音仍沿既有短任务预算，一次一个prompt；本轮没有新语音。

后续fresh预检与模型实际测量是准入依据；GPU共享时串行，不全局卸载/interrupt、不清其他项目。外部样本素材约324MiB只锁hash不复制；黄金样本封存主要是约39MiB视频、4MiB音轨与小型元数据/工作簿，未重复保存整片608MiB或大权重。
