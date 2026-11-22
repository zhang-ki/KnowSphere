# B02 前端应用壳与空间页面 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目当前起点是既有立项文档，无代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验当前 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支或依赖不符，或存在未知用户改动，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md 和 docs/development/ORCHESTRATOR_PROTOCOL.md，以及本提示词对应的依赖交付。
前后端合同候选为 KS-PLATFORM-API-v1.0-DRAFT；以 B00 产出的 OpenAPI 真实版本/hash 为准。KnowledgeWeaver 外部合同当前是 NONE/TBD；不得把内部 Python DTO、规划路由或算法状态当作双方协议。KnowSphere 与 D:/agent/KnowledgeWeaver 分开开发：不得在 KnowledgeWeaver 写入、提交、改分支或复制其知识加工实现/数据模型。
只修改本批 allowlist；不写中央 ledger、不合并、不操作 main/integration、不建 remote。公共合同/数据模型需要变化时先交 Change Request。完成后把交付报告写入 docs/development/deliveries/KS-B02.md，包含真实 base/head、精确文件范围、合同版本、测试命令/退出码/日志位置/hash、限制与下游说明。不要自报 INTEGRATED/COMPLETED；最终向 Orchestrator 报真实 HEAD 和未决事项。

## 目标
实现平台 Web 壳、身份/空间切换、组织和成员页面，让用户能浏览/创建空间并查看成员角色。使用 B00 冻结的 OpenAPI、mock fixtures 和技术决策；若其输出缺失或版本未冻结，停止受影响实现并报告，不自行选择另一套平台合同。与 B01 后端并行。

依赖：B00 COMPLETED。B01 可同时开发；用 Mock Server 隔离其未完成 API。
交付范围：前端构建/路由、导航、当前 actor/空间 context、API client、组织/空间列表与详情、创建空间表单、成员列表/角色展示、错误/空态/loading skeleton、mock 实现和本批交付。
非目标：真实 IdP/登录供应商、知识库/上传、任务/结果页面、生产密钥、KnowledgeWeaver 查询。
验收与测试：React/前端框架及版本严格采用 B00 决策；每个 API 类型由 OpenAPI 生成或验证；loading/empty/error/forbidden/expired session 状态可见；快速切换空间不会显示上一个空间缓存；键盘可访问与基本响应式；组件和 API mock tests。未接真实 backend 时不得把 Mock 数据描述为真实。
allowlist：frontend/** 的本批页面/组件/client/mock/tests 和本批交付报告。不得修改 B01 后端目录或 contracts/platform/openapi-v1.yaml。
