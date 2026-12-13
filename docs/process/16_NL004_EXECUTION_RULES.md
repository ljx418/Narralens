# NL-004 执行修订

- Canonical文档根为Narralens，生产根为Narralens-agents/main-integration。跨根写入使用绝对路径，确认文件位置后才启动命令，不以同名相对docs路径猜测位置。
- 资源包装器cache先创建；命令、日志、exit独立attempt，失败不覆盖。CPU验证固定单worker，可减少JS堆及运行器重复开销，不抬RSS、改断言或放宽超时。
- 执行器返回与守卫child exit不同时，两者都保留；最后固定源重验必须记录真实子命令exit，未完成不签整门通过。
- 冻结产物不重写。合法新实现使旧current-tip门移动，不改门调绿；用原文件、Spec和原源码hash归档证明历史保全，当前版本由新门判断。
- 人评绑定文本/音频hash，选B只影响对应段落。已选前缀复用，仅补缺项；新尾段和拼接仍需听核。
- SOURCE_ONLY内容候选、TEST eligibility组件实证、正式Host prepared、Coordinator采用和人验分别记录，不能互相代替。
- 预算以15_RESOURCE_BUDGET_SPEC为准。未达门不启动，资源中止不自动重试，不杀其他项目或卸载共享服务。轻量文档保全不启动模型/测试/编码。

- 开源视觉工具必须分别记录研究/安装/实际生成/原生适配/正式采用状态。NL-004B先真实调用Plot、Archify、Excalidraw，保持路径/分组/笔触，不以手写primitive或recipe名称替代。shotcraft只移植配方到既有frame(t)。Comfy不生成事实数字；全程保留资源门。参见docs/execution/nl-004-open-source-visuals/README.md。

- 图解开发按nl-004-skill-lib/PLAN.md集中收口；MAIN先完成内部视觉比较与工具修正，不逐图/逐小步骤请求人审。只有完整样片审阅或实质内容决策/用途授权/资源阻断需要用户介入。Skill-lib保持文件级方法与后端路由，不新增平台、数据库或审批层。
