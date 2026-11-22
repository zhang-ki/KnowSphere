# B09 平台端到端验收与本地交付 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目初始没有代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支、版本或依赖不符，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md、docs/development/ORCHESTRATOR_PROTOCOL.md 和本提示词列明的依赖交付。
KnowSphere 平台 API 候选为 KS-PLATFORM-API-v1.0-DRAFT，严格按 B00 实际 OpenAPI 版本/hash。KnowledgeWeaver 外部协议当前 NONE/TBD；其源码只有 Python 内部接口，当前无对外 api 模块或 RabbitMQ adapter。两项目分开开发：不得在 D:/agent/KnowledgeWeaver 写入/提交或复制其算法、索引、存储、知识内部数据结构。
只改本批 allowlist，不改 ledger、不合并、不操作 main/integration、不建 remote。交付报告写 docs/development/deliveries/KS-B09.md，记录 base/head、文件范围、契约版本、测试命令/退出码/日志/hash、限制与下游事项。不要自报 INTEGRATED/COMPLETED；最终报告真实 HEAD。

## 目标与工作内容
完成 KnowSphere 平台 E2E 和本地开发交付。默认走 FakeAgentPort，清晰标注模拟状态；只有 B08 已 INTEGRATED 时才可额外运行其受控真实联调 profile。

依赖：B01–B07 均 INTEGRATED，OpenAPI/合同 hashes 一致。B08 不阻塞平台 MVP；若 B08 未完成，本批仍完成平台 fake path 和缺失项报告。
范围：在本机可复现的 Compose/启动入口（API、PostgreSQL、RabbitMQ、B00 选定的本地对象存储适配器）；migration/health/readiness；个人/团队 space 权限；KB/resource/file metadata；session/task create/history/result/events/SSE；Outbox/Inbox/FakeAgent；队列/失败/恢复告警；开发者和运维文档、备份/恢复步骤。
禁止创建云对象存储/broker/生产数据库、公开部署、私有内容导入或外部付费调用。不要更改 KnowSphere 原有需求范围或 KnowledgeWeaver。
验收与测试：从干净本地数据库按说明启动；授权与跨租户/空间隔离；上传/逻辑删除和版本；任务幂等、event replay、SSE reconnect；MQ down/up 与 DLQ；应用重启和备份恢复；Agent 模拟和真接入标签明显；全链路日志 requestId/traceId/taskId 不包含内容/密钥。每个 gate 记录环境、命令、退出码、日志/hash。若任何服务缺失，明确哪些 gate未测，不以 skipped 代替通过。
完成定义：平台 MVP 独立验收通过，真实 KW 集成状态单独声明；如 B08 未完成，项目状态为 PLATFORM_MVP_READY + KW_INTEGRATION_PENDING，而非整项目完成。
allowlist：仅 E2E/Compose 本地开发配置、health/metrics/文档和 docs/development/deliveries/KS-B09.md。
