# Narralens · 叙镜

将聊天 AI 返回的结构化内容转成可修改、可重开的旁白视频。个人 V1 已有意见通过，V2 功能初验仍在准备。

## 工作目录

源码、文档和验证共用 Narralens 主目录。在 WSL 仓库根执行以下命令准备依赖。

```sh
git submodule update --init vendor/openfilm
pnpm install --frozen-lockfile
bash tools/launch-experience.sh --check
```

Windows 个人入口为 `Narralens-Personal-V1.cmd`。固定上游版本见 Git 子模块。原生工程读取还需本机的 `var/native-hydration-r2` 构建与清单。已有素材、交付物和私有证据需单独恢复，克隆源码不会下载这些文件。

[开发总览](docs/design/narralens-creative-system/development-overview.html) · [现行计划](docs/process/project-plan.json) · [分工](docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) · [恢复步骤](docs/process/06_NEXT_GOAL.md)
