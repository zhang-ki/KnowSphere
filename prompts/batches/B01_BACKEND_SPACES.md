# B01 后端身份与空间基础 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目当前起点是既有立项文档，无代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验当前 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支或依赖不符，或存在未知用户改动，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md 和 docs/development/ORCHESTRATOR_PROTOCOL.md，以及本提示词对应的依赖交付。
前后端合同候选为 KS-PLATFORM-API-v1.0-DRAFT；以 B00 产出的 OpenAPI 真实版本/hash 为准。KnowledgeWeaver 外部合同当前是 NONE/TBD；不得把内部 Python DTO、规划路由或算法状态当作双方协议。KnowSphere 与 D:/agent/KnowledgeWeaver 分开开发：不得在 KnowledgeWeaver 写入、提交、改分支或复制其知识加工实现/数据模型。
只修改本批 allowlist；不写中央 ledger、不合并、不操作 main/integration、不建 remote。公共合同/数据模型需要变化时先交 Change Request。完成后把交付报告写入 docs/development/deliveries/KS-B01.md，包含真实 base/head、精确文件范围、合同版本、测试命令/退出码/日志位置/hash、限制与下游说明。不要自报 INTEGRATED/COMPLETED；最终向 Orchestrator 报真实 HEAD 和未决事项。

## 目标
实现 KnowSphere Spring Boot 模块化单体的工程基线、身份主体边界、组织、个人/团队空间、成员和基础角色授权；严格按 B00 OpenAPI 和 docs/01、02、04、06 的业务边界。KnowledgeWeaver 不进入运行时依赖。

依赖：B00 必须 COMPLETED，OpenAPI 的版本/hash在 ledger 中登记。与 B02 前端壳并行。
交付范围：服务构建与配置；identity、organization、space 模块；数据库迁移；当前 actor/principal abstraction；个人空间与成员/角色应用服务；对应 Controller/DTO；本地/测试身份适配器；权限与迁移测试；本批交付报告。
授权规则：所有空间/组织/成员读取和变更在服务端检查；客户端 userId 不能作为授权依据；未选择的生产 OIDC/登录方式保持 port/TBD，不添加真实生产默认用户，不将 dev principal 放入生产 profile。生产默认拒绝未认证主体。
非目标：KnowledgeBase/Resource CRUD、文件处理、任务/Agent/MQ、具体生产 IdP、团队邀请邮件、复杂组织同步。
验收与测试：干净数据库 migration；个人空间初始化幂等；空间类型/组织一致性；成员角色权限矩阵；跨 space IDOR/越权 403/404 行为；审计字段；单元与 Spring API integration tests。无外部凭证依赖。
契约：只实现 KS-PLATFORM-API-v1.0-DRAFT 对应 schema；不能更改 OpenAPI。发现不满足需 CR，先完成可独立部分。
allowlist：后端构建配置、src/main/java 下本批 identity/organization/space/shared security 模块、src/test 下本批测试、db/migration 中本批新增迁移、docs/development/deliveries/KS-B01.md。
