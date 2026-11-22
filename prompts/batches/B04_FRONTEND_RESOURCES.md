# B04 前端知识库与资源页面 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目当前起点是既有立项文档，无代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验当前 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支或依赖不符，或存在未知用户改动，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md 和 docs/development/ORCHESTRATOR_PROTOCOL.md，以及本提示词对应的依赖交付。
前后端合同候选为 KS-PLATFORM-API-v1.0-DRAFT；以 B00 产出的 OpenAPI 真实版本/hash 为准。KnowledgeWeaver 外部合同当前是 NONE/TBD；不得把内部 Python DTO、规划路由或算法状态当作双方协议。KnowSphere 与 D:/agent/KnowledgeWeaver 分开开发：不得在 KnowledgeWeaver 写入、提交、改分支或复制其知识加工实现/数据模型。
只修改本批 allowlist；不写中央 ledger、不合并、不操作 main/integration、不建 remote。公共合同/数据模型需要变化时先交 Change Request。完成后把交付报告写入 docs/development/deliveries/KS-B04.md，包含真实 base/head、精确文件范围、合同版本、测试命令/退出码/日志位置/hash、限制与下游说明。不要自报 INTEGRATED/COMPLETED；最终向 Orchestrator 报真实 HEAD 和未决事项。

## 目标
实现 KnowledgeBase/Resource 目录、详情、网页/Git 元数据登记、文件上传与版本/归档状态。按 B00 OpenAPI/fixtures 和其前端技术决策开发；后端 B03 可并行，必须用 Mock API，不等待或依赖 B03 代码。

依赖：B02 COMPLETED；B00 OpenAPI hash 固定。与 B03 并行。
交付范围：space 下知识库列表/创建/详情；资源列表、筛选、登记表单；文件上传 UI；上传成功摘要、版本历史、归档状态；错误提示、loading/empty/forbidden；mock fixtures 和本批交付。
非目标：网页抓取/预览、Git clone、知识解析进度、KW 接入、Agent 结果或未确认进度百分比。
验收与测试：只调用冻结的 KnowSphere platform API；上传前显示允许的文件类型/大小限制，服务端返回为准；无权/过大/不支持/网络失败状态正确；重复提交/空间切换不串数据；表单可访问；UI/API mock tests。上传进度只在浏览器真实可测传输进度时展示，不能代表解析进度。
allowlist：frontend/** 的本批知识库/资源页面、组件、client/mock/tests 和 docs/development/deliveries/KS-B04.md；不得改后端、B00 schema 或 KW 项目。
