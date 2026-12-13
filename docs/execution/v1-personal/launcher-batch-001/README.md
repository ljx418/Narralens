# 待接入启动入口批次（NOT_RUN）
只使用既有owned runtime/内核锁/ready/status/open，不增加服务管理器，不复制工程。旧桌面Narralens.lnk保留。新图标应指向当前W的Narralens-Personal-V1.cmd，使用既有icon。sourceRoot=现有creator-inputs，runtime=真实保留首片运行根。start仅就绪检查现有二进制/上游和Host，不运行npm安装、不自动下模型/加载GPU；Comfy按Agent制作请求及现有授权另启。
当前Host18与渲染占用源码，批次未接W。必须先完成媒体进程闭环/关服，检查脚本语法、start重复启动身份一致、status、正常一次性entry、stop后端口关闭，再装专用图标。CheckOnly不得打开浏览器。最终人验由用户自行打开图标或受邀明确打开；测试始终headless静音。
