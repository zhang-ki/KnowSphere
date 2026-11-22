# B06 前端会话、任务与结果状态 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目初始没有代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支、版本或依赖不符，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md、docs/development/ORCHESTRATOR_PROTOCOL.md 和本提示词列明的依赖交付。
KnowSphere 平台 API 候选为 KS-PLATFORM-API-v1.0-DRAFT，严格按 B00 实际 OpenAPI 版本/hash。KnowledgeWeaver 外部协议当前 NONE/TBD；其源码只有 Python 内部接口，当前无对外 api 模块或 RabbitMQ adapter。两项目分开开发：不得在 D:/agent/KnowledgeWeaver 写入/提交或复制其算法、索引、存储、知识内部数据结构。
只改本批 allowlist，不改 ledger、不合并、不操作 main/integration、不建 remote。交付报告写 docs/development/deliveries/KS-B06.md，记录 base/head、文件范围、契约版本、测试命令/退出码/日志/hash、限制与下游事项。不要自报 INTEGRATED/COMPLETED；最终报告真实 HEAD。

## 目标与工作内容
实现平台 Session/Task/ResultReference 用户界面、任务发起、历史/详情/状态与 SSE 订阅。使用 B00 contract 和 B05 预定 API；B05 可并行，因此先用稳定 mock fixtures。

依赖：B02 和 B04 COMPLETED；B00 OpenAPI hash 固定。与 B05 并行。
范围：会话列表/详情；问答/调查平台表单；选取已授权知识库；任务排队与状态页；结果摘要/证据引用的受控跳转；持久 TaskEvent/SSE 客户端、Last-Event-ID 续接/快照刷新；错误、空态、重试提示、Mock 模式清晰标注。
非目标：KW 路由/schema、算法轨迹图、证据图/内部 chunk 复制、未经合同确认的百分比、取消按钮或已取消状态。
验收与测试：任务提交不重复；SSE 断连时能从服务器快照恢复；旧事件不会令终态倒退；切换 Space 后不会读到旧任务/结果缓存；仅显示服务端确认的状态；结果引用打开前由平台授权；Keyboard/accessibility 及 mock/API component tests。
allowlist：frontend/** 的 session/task/result/SSE 页面、client/mock/tests 和 docs/development/deliveries/KS-B06.md；不改 B05 代码、OpenAPI 或 KnowledgeWeaver。
