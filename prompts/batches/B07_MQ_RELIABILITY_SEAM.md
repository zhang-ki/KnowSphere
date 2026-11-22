# B07 RabbitMQ 可靠传输 seam 与契约测试 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目初始没有代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支、版本或依赖不符，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md、docs/development/ORCHESTRATOR_PROTOCOL.md 和本提示词列明的依赖交付。
KnowSphere 平台 API 候选为 KS-PLATFORM-API-v1.0-DRAFT，严格按 B00 实际 OpenAPI 版本/hash。KnowledgeWeaver 外部协议当前 NONE/TBD；其源码只有 Python 内部接口，当前无对外 api 模块或 RabbitMQ adapter。两项目分开开发：不得在 D:/agent/KnowledgeWeaver 写入/提交或复制其算法、索引、存储、知识内部数据结构。
只改本批 allowlist，不改 ledger、不合并、不操作 main/integration、不建 remote。交付报告写 docs/development/deliveries/KS-B07.md，记录 base/head、文件范围、契约版本、测试命令/退出码/日志/hash、限制与下游事项。不要自报 INTEGRATED/COMPLETED；最终报告真实 HEAD。

## 目标与工作内容
在 B05 Outbox/Inbox port 上实现 KnowSphere RabbitMQ 传输 adapter、publisher confirm、有限重试、DLQ、运行指标及本地 fake consumer contract tests。RabbitMQ 是 KnowSphere 预留边界；这不等于 KnowledgeWeaver 同意 MQ 协议。

依赖：B05 COMPLETED；B00 合同矩阵及本地配置门禁已通过。
实现范围：从配置读取连接/交换/队列/路由，不硬编码 KW 路由；平台 Outbox 可靠发布和 broker confirm；本地 consumer 使用幂等 Inbox；明确瞬态/永久错误、有限重试与退避、DLQ 和审计重放；健康/积压指标；本地 fake consumer 测试。未配置外部目标时 adapter 安全停用。
安全：secret 仅来自既有本地未跟踪配置；日志/事件不含文件正文、凭证或永久 URL。不要创建云 broker、开放公网端口或改防火墙。若本地服务未运行，完成离线测试并记录需启动的服务。
非目标：KnowledgeWeaver wire schema、routing name、消息内容、生产 broker、真实跨项目消息。
验收与测试：publisher confirm 丢失/重复；consumer at-least-once 幂等；重试上限和 DLQ；无路由时不丢失/不误报 Agent 已受理；配置缺失不导致数据外发；与 fake consumer 的 schema contract tests。真实本地 RabbitMQ tests 若环境可用才运行，说明环境和退出码。
allowlist：messaging/Rabbit adapter、配置样例（只含非敏感值）、测试、metrics/docs/development/deliveries/KS-B07.md。
