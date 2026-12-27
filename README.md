# Narralens · 叙镜

日常创作双击 Windows 桌面 **Narralens**。同一个本机网页里继续作品、回看实拍、写构思、看片和记录修订。保留启动窗口，结束时关闭它。网页只连接本机，打开一部作品所在文件夹，用 @ 引用片段，确认分镜后直接生成可恢复候选。详见[工作台](skills/narralens/auto-edit/operating-manual.md#studio)。

## 工作目录

源码、文档和验证共用 Narralens 主目录。在 WSL 仓库根执行以下命令准备依赖。

```sh
git submodule update --init vendor/openfilm
pnpm install --frozen-lockfile
bash tools/launch-experience.sh --check
```

默认启动脚本 `Narralens.cmd` 使用 WSL Ubuntu-24.04。既有工程兼容启动参数为 `--host`（Personal V1）和 `--m5`。固定上游版本见 Git 子模块。原生工程读取还需本机的 `var/native-hydration-r2` 构建与清单。已有素材、交付物和私有证据需单独恢复，克隆源码不会下载这些文件。

[开发总览](docs/design/narralens-creative-system/development-overview.html) · [现行计划](docs/process/project-plan.json) · [分工](docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) · [恢复步骤](docs/process/06_NEXT_GOAL.md)
