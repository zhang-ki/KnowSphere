# B08 KnowledgeWeaver 外部适配与最小联调 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目初始没有代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支、版本或依赖不符，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md、docs/development/ORCHESTRATOR_PROTOCOL.md 和本提示词列明的依赖交付。
KnowSphere 平台 API 候选为 KS-PLATFORM-API-v1.0-DRAFT，严格按 B00 实际 OpenAPI 版本/hash。KnowledgeWeaver 外部协议当前 NONE/TBD；其源码只有 Python 内部接口，当前无对外 api 模块或 RabbitMQ adapter。两项目分开开发：不得在 D:/agent/KnowledgeWeaver 写入/提交或复制其算法、索引、存储、知识内部数据结构。
只改本批 allowlist，不改 ledger、不合并、不操作 main/integration、不建 remote。交付报告写 docs/development/deliveries/KS-B08.md，记录 base/head、文件范围、契约版本、测试命令/退出码/日志/hash、限制与下游事项。不要自报 INTEGRATED/COMPLETED；最终报告真实 HEAD。

## 目标与工作内容
本批是唯一允许 KnowSphere 连接 KnowledgeWeaver 的实现批次；即使启动提示词存在，也只有 ledger 标记 READY 且依赖全部证据通过时才能运行。开始前重读 D:/agent/KnowledgeWeaver 最新文档、实际 src、runtime ledger/checkpoint 和双方确认文件。

硬门槛：contracts/integration 中存在双方批准的、精确版本/hash 的外部合同；其状态在 docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md 为 CONFIRMED_BOTH；传输地址/网络可达；文件引用、鉴权、tenant/space 隔离、操作权限、错误/幂等/重试/取消/超时、进度、结果/证据/回调和删除语义均有决定；共享示例与 contract test 已审阅；失败/回滚及安全方案通过。如果任何门槛缺失，停止编码，将 node 交付记为 BLOCKED_EXTERNAL，列明证据和精确缺项。当前基线是 KW 外部合同 NONE/TBD。
依赖：B00、B05、B07 均 COMPLETED；上面外部门槛全满足。
实施范围：按冻结合同实现唯一 KnowledgeWeaver adapter、平台 ID mapping、最小调用/事件转换、短时受控文件访问、脱敏错误映射、trace/correlation 和双边 contract tests。仅实现双方确认的首个能力；不新增能力，不修改对方源码/数据库/接口。
首个真实联调必须使用合成或明确许可数据和获准的测试租户；不能用用户私有语料或收费 API，除非授权记录已在 ledger 中。发现租户隔离无法验证时立即停止真实数据任务。
验收与测试：contract fixtures 双边一致；认证/租户隔离和未经授权的 KB/Source 请求拒绝；重复/乱序事件幂等；超时/取消状态准确；结果与证据引用受控；KB 删除/资源同步按双方语义执行；集成失败时 adapter 可关闭且平台元数据仍可用。
allowlist：src/main/java 下 knowledgeweaver adapter/mapper、合同锁定 artifact 及测试、docs/development/deliveries/KS-B08.md。不得在 KnowledgeWeaver repo 中实施修改。
