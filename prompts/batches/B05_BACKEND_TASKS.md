# B05 后端 Session/Task 与可靠消息领域 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目初始没有代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支、版本或依赖不符，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md、docs/development/ORCHESTRATOR_PROTOCOL.md 和本提示词列明的依赖交付。
KnowSphere 平台 API 候选为 KS-PLATFORM-API-v1.0-DRAFT，严格按 B00 实际 OpenAPI 版本/hash。KnowledgeWeaver 外部协议当前 NONE/TBD；其源码只有 Python 内部接口，当前无对外 api 模块或 RabbitMQ adapter。两项目分开开发：不得在 D:/agent/KnowledgeWeaver 写入/提交或复制其算法、索引、存储、知识内部数据结构。
只改本批 allowlist，不改 ledger、不合并、不操作 main/integration、不建 remote。交付报告写 docs/development/deliveries/KS-B05.md，记录 base/head、文件范围、契约版本、测试命令/退出码/日志/hash、限制与下游事项。不要自报 INTEGRATED/COMPLETED；最终报告真实 HEAD。

## 目标与工作内容
实现平台 Session、Task、TaskEvent、ResultReference、任务权限/幂等、持久事件/SSE 后端、Transactional Outbox/Inbox 和 AgentPort。使用 B00 OpenAPI，不把平台的业务 QNA/INVESTIGATION 名称映射成 KW 能力，除非双方合同确认。

依赖：B01、B03 均 COMPLETED；B00 OpenAPI hash 固定。与 B06 前端任务页并行；B07 传输层后续独立实现。
实现范围：Task 创建校验所有 Space/KnowledgeBase 引用权限；任务和 Outbox 同数据库事务写入；平台状态有条件转换；TaskEvent 可 Last-Event-ID 重连；ResultReference 只存平台展示投影/受控引用；Inbox 幂等消费与审计；AgentPort 为可替换接口；FakeAgentPort 显式标注 mock。broker confirm 只映射为平台 DISPATCHED，不能声称 KW 已受理。没外部进度时不生成百分比。
不要在本批定义 KW JSON/message schema、route/exchange、auth claims、结果/证据字段、远程取消。Outbox payload 保持平台内部/不透明，直到 B00/B08 合同门槛。
验收与测试：任务+Outbox 原子性；Idempotency-Key 相同摘要返回既有任务、冲突摘要返回冲突；重复/乱序/迟到事件不产生重复副作用或终态回退；SSE 初始快照和断线续接；Unauthorized task/result/reference 被拒绝；FakeAgent 状态和真实 Agent 状态在 UI/API 标识可区分；数据库与消息故障恢复测试。
非目标：RabbitMQ topology/producer/consumer 实现、真实 KW 联调、模型/算法、用户可见取消保证。
allowlist：src/main/java 下 task/session/result/outbox/inbox/agent port、db/migration 本批脚本、src/test 下本批测试和 docs/development/deliveries/KS-B05.md。
