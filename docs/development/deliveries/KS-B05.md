# KnowSphere Batch 交付报告：KS-B05

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **项目实例（`PROJECT_INSTANCE_ID`）**：`87cbbe64-6e6f-4be8-aad3-0a22ad06460c`
- **节点（`NODE`）**：`B05`
- **Attempt ID**：`ks-b05-attempt-001`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b05-backend-tasks`
- **基线提交（`BASE_COMMIT`）**：`960f05380d58719d1dfaea3c9df0b9a04f2f4d9c`
- **最终 `HEAD` 说明**：真实提交 `HEAD` SHA 在 `git commit` 后通过 `git rev-parse HEAD` 核实，并随正式交付消息向 Orchestrator 报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表 B05 Worker 已完成开发、全量测试与交付记录提交，等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批（B05）在 B01（身份/组织/空间 RBAC）与 B03（知识库/资源/受控对象存储）之上，实现 KnowSphere 平台 Session、Task、TaskEvent、ResultReference、任务权限/幂等、持久事件与 SSE 事件流后端、Transactional Outbox/Inbox 以及可替换 `AgentPort`（`FakeAgentPort` / `UnboundAgentPort`）：
1. **数据库迁移 (`V3__init_sessions_tasks_outbox.sql`)**：新增 `sessions`、`tasks`、`task_knowledge_bases`、`task_events`、`task_results`、`result_references`、`outbox_messages`、`inbox_receipts` 八张平台业务与可靠消息表，落地外键、唯一约束（`(task_id, event_seq)`、`(task_id, event_id)`、`dedupe_key`、`(consumer_name, message_id)`）、枚举与终态一致性检查约束及查询索引。
2. **会话、任务、结果引用与 SSE 端点（严格对齐 `contracts/platform/openapi-v1.yaml` 及共享 Fixtures）**：
   - `GET /api/v1/sessions` 与 `GET /api/v1/spaces/{spaceId}/sessions`（分页 + `spaceId`/`status` 过滤 + 实时 `taskCount` 统计）
   - `POST /api/v1/sessions` 与 `POST /api/v1/spaces/{spaceId}/sessions`（`201 Created` + `Idempotency-Key`）
   - `GET /api/v1/sessions/{sessionId}`
   - `GET /api/v1/sessions/{sessionId}/tasks`（分页 + `status` 过滤）
   - `GET /api/v1/tasks` 与 `GET /api/v1/spaces/{spaceId}/tasks`（分页 + `spaceId`/`sessionId`/`knowledgeBaseId`/`operation` 或 `taskType`/`status` 过滤）
   - `POST /api/v1/tasks` 与 `POST /api/v1/spaces/{spaceId}/tasks`（`202 Accepted` + `Idempotency-Key`，同事务写入 `Task`、初始 `TaskEvent` 与 `OutboxMessage`）
   - `GET /api/v1/tasks/{taskId}`（返回 `Task` 状态、链接、`TaskResultProjection` 与 `TaskErrorSummary`）
   - `GET /api/v1/tasks/{taskId}/result`（返回 `TaskResultResponse`，含 `ResultReferenceItem[]` 及显式 `executionMode`、`isMockResult`、`contractStatus`、`agentContractVersion`）
   - `POST /api/v1/tasks/{taskId}/cancel`（记录平台侧本地 `cancelRequested=true` 与 `TASK_CANCEL_REQUESTED` 审计，显式声明 `remoteCancelSupported=false`、`remoteCancelStatus="NOT_SUPPORTED_BY_AGENT_CONTRACT"`，不伪标任务为已取消）
   - `GET /api/v1/tasks/{taskId}/events`（`text/event-stream` SSE 持久事件流，支持初始 `task.snapshot`、`Last-Event-ID` / `afterSeq` 断线重连增量重放与实时推送）
3. **严格边界遵守**：
   - 未修改 `contracts/platform/openapi-v1.yaml`、`frontend/**`、`docs/01`–`07`、`V1`/`V2` 迁移脚本或中央运行账本；未向 `D:\agent\KnowledgeWeaver` 写入或复制任何内部知识模型（`Document`、`Chunk`、`Embedding`、`Entity`、`Relation`、`Evidence Graph`）。
   - Outbox 载荷保持平台内部不透明（`agentContractStatus: "NONE/TBD"`，且不含用户问答正文或密钥），不定义虚构 KnowledgeWeaver JSON/MQ schema、路由或远程取消协议。

---

## 2. 变更文件清单与 SHA-256 校验值

全部变更严格位于 B05 `allowlist` 之内（52 个代码/配置/迁移/测试文件 + 本交付报告）：

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 修改 | `backend/src/main/resources/application.yml` | `1e8e31f47e6191ee70463655689c0b222e99f08a1ba3e93e779d565b3b6cc520` | 新增 `knowsphere.agent` 默认配置（`mode: fake`, `auto-simulate-on-create: false`） |
| 修改 | `backend/src/main/resources/application-prod.yml` | `6b0be5254dc4bc5a4006a9da95420644d50d263b31544cfb34afa93016db0c53` | 生产环境默认 `knowsphere.agent.mode: unbound` |
| 新增 | `backend/src/main/resources/db/migration/V3__init_sessions_tasks_outbox.sql` | `f82d43067c78eb08894bc9a89fa7bc57e2054edb42db0bc90f7d26b4d18b7ddd` | `sessions`、`tasks`、`task_knowledge_bases`、`task_events`、`task_results`、`result_references`、`outbox_messages`、`inbox_receipts` 表与约束迁移 |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionStatus.java` | `5086639a30f6f0ea8aa8a66c9339a202a5c4719975824d9b3111c84071a71ae6` | `ACTIVE` / `ARCHIVED` |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionEntity.java` | `4588f9535f62252fc87fd7a471cb727a3a3e7870997a1cf35720510693d72ea5` | `sessions` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionRepository.java` | `e2ab4d1ae37f4c267ec7596c83344aaaab07b83285cb7452d10530c5f6242639` | 会话仓储与悲观写锁查询 |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionTaskCountPort.java` | `0a0ca9388af40b6b7744bc51c6c6878d1155517e422561cd4ed5c3242ba50756` | 会话任务数聚合读取端口 |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionQueryRepository.java` | `23a1f0bb04d9230be4606275202e7f3b6833165837404c6b8d24b14ef7567bfb` | 会话可见性分页查询与批量 `taskCount` 装配 |
| 新增 | `backend/src/main/java/com/knowsphere/session/CreateSessionRequest.java` | `5ea0c3939b9e345ca64e6f191e30172ea7994786af6f228d653c2794f0d9f396` | 创建会话请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionResponse.java` | `d5ea8ce090c1da24c181579358f253b0bbfb88fc85c0b64eb91a01e7d9123474` | `Session` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionService.java` | `36d0549565742e8f1483e0aa8ab400d9b0bdcc32384952b341545d9537c0131a` | 会话权限校验、幂等创建、查询与审计服务 |
| 新增 | `backend/src/main/java/com/knowsphere/session/SessionController.java` | `7c44451e2ba60100ec91ff8fd8eaa455221eae838b3fc2a1d0edbfc809fb0e6c` | `/api/v1/sessions*` 与 `/api/v1/spaces/{spaceId}/sessions` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/outbox/OutboxStatus.java` | `3fceb431dcc16ec46928455c7ddf854a2394f161c552f2e8b7c5f6b3dda05094` | `PENDING` / `PUBLISHED` / `FAILED` / `DEAD_LETTERED` |
| 新增 | `backend/src/main/java/com/knowsphere/outbox/OutboxMessageEntity.java` | `bc87e2e04d964a6eb9df8659974e8b620856b8434930943c87b9ae8820eba1be` | `outbox_messages` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/outbox/OutboxMessageRepository.java` | `d51b56ed402e6d71012d32cea3e708549f5f23ffc4402fbaddc20beb7ff60f0b` | Outbox 仓储与待发记录查询 |
| 新增 | `backend/src/main/java/com/knowsphere/outbox/OutboxService.java` | `70e9589e9137bf32b9e473ff7e83054db5a8d28273f4f82dbe2b0eaed960fa87` | 强制同事务入队（`Propagation.MANDATORY`）、发布确认与退避/DLQ 状态管理 |
| 新增 | `backend/src/main/java/com/knowsphere/inbox/InboxOutcome.java` | `d291bf0ee607282ec74d7cb7bba4983cb275b71166aac5d0e618f840b3f7200c` | `PROCESSED` / `DUPLICATE_IGNORED` / `REJECTED_STALE_STATE` / `REJECTED_INVALID` |
| 新增 | `backend/src/main/java/com/knowsphere/inbox/InboxReceiptEntity.java` | `2fd0641e050c75c89d7192783c1d08de6f86de7e7ad1f89c5e93615a098e390c` | `inbox_receipts` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/inbox/InboxReceiptRepository.java` | `d7aa9a2de6c7b02b71161945465007af342b19a45075530e68b4aace56f1478f` | Inbox 去重收据仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/inbox/InboxService.java` | `24323e88f6077937fbe8ec376ebac4e9dd49bc65330ce55a4c3b795ea704268b` | 消费幂等查重与同事务收据写入服务 |
| 新增 | `backend/src/main/java/com/knowsphere/agent/AgentPort.java` | `07281b67079fdd4be97b34386de8cddcb627fb29b6d0dc63dbbbe693ed326963` | 平台抽象 Agent 执行端口 |
| 新增 | `backend/src/main/java/com/knowsphere/agent/AgentProperties.java` | `40f8f29eb1b9dcfa4badf872c16282f196df13b0950ff8c5c146ea6fd817a4ba` | `knowsphere.agent` 配置属性 |
| 新增 | `backend/src/main/java/com/knowsphere/agent/FakeAgentPort.java` | `354ff53ddbf45bcd56d4c1f7fed24f93bd38fe4df1274ebad2f8e8870268b77f` | 显式标注 `FAKE_AGENT_MOCK` / `MOCK_PLACEHOLDER` / `NONE/TBD` 的模拟实现 |
| 新增 | `backend/src/main/java/com/knowsphere/agent/UnboundAgentPort.java` | `d4ddfa0b6f9cf60d895851438ce6abbcea8972936cedcc851835c3c5542f9650` | 未绑定外部适配器时的安全静默端口（`UNBOUND`） |
| 新增 | `backend/src/main/java/com/knowsphere/agent/AgentConfiguration.java` | `46f594b1a3706818aa5ee0e5d10febf66ba95e4e2dafa7da3f62a4f926ee17d2` | `AgentPort` 与 `FakeAgentPort` Spring 装配配置 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskOperation.java` | `e208aa69ac1c7033721106dd4b59b52f3c107aa237e29b76d29985d5afda0166` | `QNA` / `INVESTIGATION` |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskStatus.java` | `89c4b3b9470147b5bf04381660d7e0744e155e5894afcc7b4c7831b1933a2105` | `QUEUED` / `DISPATCHED` / `RUNNING` / `SUCCEEDED` / `FAILED` 及有条件单向转换矩阵 |
| 新增 | `backend/src/main/java/com/knowsphere/task/ExecutionMode.java` | `1962e0be9f28aa3f420595c44cb5f090e0850cf77830ffbfcd165f60ec157f98` | `FAKE_AGENT_MOCK` / `UNBOUND` / `KNOWLEDGEWEAVER` |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultType.java` | `ff3486c86273f191e16056c08f246138d0db9807df405db669db4a66f20fd418` | `ANSWER_SUMMARY` / `INVESTIGATION_REPORT` / `MOCK_PLACEHOLDER` |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultStatusDetail.java` | `ccf8f7e4afb9e97b51cb85f6f16f912f504d41e1f565e4df9462700bd67c4396` | `ANSWERED` / `INSUFFICIENT` / `CONFLICTED` / `MOCK_RESULT` |
| 新增 | `backend/src/main/java/com/knowsphere/task/ReferenceType.java` | `2a080eeec89f332695e8cb3f20811e07116a3aa36618832c2974d84d27196e1b` | `EVIDENCE_SUMMARY` / `RESOURCE_LINK` / `OPAQUE_EXTERNAL_REF` |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskEntity.java` | `fca4866ba8fc57958a741dd30567275d0a3261615fbcae953ce2a0a72bb0e522` | `tasks` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskKnowledgeBaseEntity.java` | `db97ddd5655f3dbab8d94025b050aa3829a1185274d55f3b3aab3fbd530e4dfa` | `task_knowledge_bases` 关联表实体 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskEventEntity.java` | `9fd8a0a3ace16591e14392a543532d12f82f33032a6f158c39545a0d98e1c7a9` | `task_events` 持久事件实体（`evt_0001` 单调序号格式） |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResultEntity.java` | `ad48ad2bd7130bb05b5de0061b535e9f182ce7e1e9100592be8b79b93a732b1b` | `task_results` 结果展示投影实体 |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultReferenceEntity.java` | `c20665f2835ab77d3bc4bf54f40edbb59f43b0886dfaf7414b40743ecd22c792` | `result_references` 受控引用实体 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskRepository.java` | `f8adf7908187267d7f9891950c55d27711fd80ab3ebb77b5a724bda7cbff47b9` | 任务仓储与悲观写锁查询 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskKnowledgeBaseRepository.java` | `b2d5d400db1c9ae392005bebc816b0ac5db6d3311abfb0b6177207ea0e7ae2e6` | 任务知识库关联仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskEventRepository.java` | `089e7ee5a6bd7ab7abe4f1998e5d4479a835cd91b1662f71b0d2490f91792886` | 持久任务事件仓储与单调序号查询 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResultRepository.java` | `c29e7b603199fbd96e17a282d6f4eeb9aab8921f81826f7b2d285b759a0ef5be` | 任务结果投影仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultReferenceRepository.java` | `fe1a3b17eedbd4570cf1e7ed561e843eb7f18e5b514a8b0c963c0ae9776dee9b` | 受控结果引用仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/task/SessionTaskCountAdapter.java` | `f0e7ae0428cef88714e8db39221ad6bab26873e25c5acabaa39bbb7dfe8627fe` | 实现 `SessionTaskCountPort` |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskInput.java` | `0dab081309b72f5bd1cf2f2f703755425d80256be45d037d8b6804b25ce53db6` | `TaskInput` DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/CreateTaskRequest.java` | `8e185e4bce880630f383095e692b913800beb6bef6bf1bbdad19ae8a689c58dd` | 创建任务请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskLinks.java` | `68c55218ca4a0d54bf25fa24686894776d1fcccf4f4978713ca0f7b1e4c8a427` | `TaskLinks`（`self` / `events`）DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultReferenceItem.java` | `33643dcce0168eccd032fe9794c0d1ffd921797b8276cf979ba686c6569d7160` | `ResultReferenceItem` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResultProjection.java` | `504263f1f616ac3d754ff6ddca19e06f485d70d77825c9244adff726bcb9b1f3` | `TaskResultProjection` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskErrorSummary.java` | `f5279ebd7076b67b5b43bda8637ec752d99e166f8ff81ba74e74a4c8f8f37f69` | `TaskErrorSummary` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResponse.java` | `9671b4f4cb8593284bc1d0736f1644f1cb3662e3f581b62e97df4dd263fa5bce` | `Task` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResultResponse.java` | `c1afc11d106e2c77fec0e2f74c408853e706584757751c419086a5cbdfddbbf7` | `GET /api/v1/tasks/{taskId}/result` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskCancelResponse.java` | `110209e5d8d70b38a4fd556b84f8ee9eb2477180ddc07dbeba171b47c99fc069` | `POST /api/v1/tasks/{taskId}/cancel` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskSnapshotEventPayload.java` | `07b1fa6651ceda3a9c242ff09517cf67484078457a85e705199e6258da0eff05` | SSE `task.snapshot` 载荷 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskStatusEventPayload.java` | `3110ca96c90907832ac137fe0917adc4908602252cf336a9bdb927a2565ed19a` | SSE `task.status` 载荷 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskProgressEventPayload.java` | `47a45d56ca61a55e06835d1d92af075eb7caa0aa93f3761161624649cdffe617` | SSE `task.progress` 载荷 DTO（未确认外部契约前 `stage`/`percent` 保持 `null`） |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskCompletedEventPayload.java` | `72009e9e7ccbc98f142d6e0f6c81d5859bb3782df150e11ea523e522b33f95fd` | SSE `task.completed` 载荷 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskFailedEventPayload.java` | `93661dd04ac4fbe350d2bc8d64b45cec1c309ca2bccb43a81d537e768190091f` | SSE `task.failed` 载荷 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/task/ResultReferenceDraft.java` | `9abf38a0165326ed62d75067eebbae9046ac1076f05505179dd286a87d79d666` | 结果引用写入草稿模型 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskResultDraft.java` | `7ede7ccd88b344fdd32fe533ecc6511a1a6a6e3c8565de2301087b4bde823683` | 结果投影写入草稿模型 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskTransitionOutcome.java` | `4c2b1650fe1da0f6d7f73a0c9a52b1121f7b36b439d123820917ee9fb67dbe59` | 状态转换与 Inbox 处理结果模型 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskSseBroadcaster.java` | `5cf3711cb0e50697a788027e4830d9d26339d92118b6e2137e68105d48c71938` | 活跃 SSE `SseEmitter` 注册表与事务提交后推送器 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskLifecycleService.java` | `fcfb92ad5f4c3ee8a60778694698afb0c9b037fa17680c04aa8c94c44be96436` | 有条件状态转换、Inbox 幂等去重、终态不可变保护与持久 `TaskEvent` 写入服务 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskQueryRepository.java` | `b42f52fdf05d3f242f08eec439036230da473e4241b7ffa78cf36df316133bcf` | 任务多条件动态过滤分页查询与批量结果引用装载 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskService.java` | `a77c897beb9d660b486c053a793139c2ac8d39fd169256ba4e7f9578a6617005` | 任务权限校验、Task+Outbox 原子提交、结果引用重鉴权读取、本地取消意图与 SSE 流服务 |
| 新增 | `backend/src/main/java/com/knowsphere/task/TaskController.java` | `929f2adfebb9db17cc54b8e5bd82e58ba7997236732e67535c7cbd93dddee6a2` | `/api/v1/tasks*`、`/api/v1/spaces/{spaceId}/tasks` 与 `/api/v1/sessions/{sessionId}/tasks` 控制器 |
| 修改 | `backend/src/test/java/com/knowsphere/FlywayMigrationIntegrationTest.java` | `b6375c1078d83627f06e92f5832a9e7610e9b87f661833a2d3876a48431672b9` | 升级验证 Flyway `V1`–`V3` 迁移及 `tasks`/`task_events`/`inbox_receipts` 数据库约束 |
| 新增 | `backend/src/test/java/com/knowsphere/B05ApiContractAndFlowIntegrationTest.java` | `df41d38455a2129dae95ff85f99adb98cb9edf993f20c0758ec753042f0471f8` | OpenAPI 与 `b05-b06-sessions-tasks.json` / `pagination` / `error` Fixtures 全链路契约测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B05AuthorizationAndValidationTest.java` | `a856421b26c2e61078b89ae3f50d34fe5adecd1b9df73c9a8e431c5495b943a0` | 角色矩阵、跨空间 KB/Session/ResultReference IDOR 防护、移除成员立即失效与参数/状态校验测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B05OutboxInboxAndStateMachineTest.java` | `999e535d0b79cfc86c481fbbcdae78bb46f235e0de8dc03fe18dd59e37eb912a` | Task+Outbox 事务原子性回滚、幂等重放与 409 冲突、重复/乱序/迟到事件防护、Outbox 退避与 DLQ 测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B05SseEventStreamIntegrationTest.java` | `67b6f7c119a79fb7d1c0221df0e5c45a9e33734e7aae1a8ad9242e65c6a0d41d` | SSE `task.snapshot` 初始帧、完整生命周期、`Last-Event-ID`/`afterSeq` 断线重连及失败序列契约测试 |
| 新增 | `docs/development/deliveries/KS-B05.md` | 本次提交生成 | B05 正式交付报告 |

---

## 3. OpenAPI / 契约版本与哈希

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`
- **OpenAPI 路径**：`contracts/platform/openapi-v1.yaml`
- **OpenAPI Canonical LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
- **OpenAPI Working CRLF SHA-256**：`d6f5a3b987fb5f86a9c883dcc74ce0064e8ef8417ee9eec0665f67bd0b68e338`
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（本批无任何 KnowledgeWeaver 代码修改、无虚构外部协议定义或调用）

---

## 4. 关键实现说明

1. **逐对象空间授权与跨空间引用拦截**：
   - 创建会话（`POST /api/v1/sessions`）与提交任务（`POST /api/v1/tasks`）均强制调用 `SpaceAuthorizationService.requireWriteAccess(spaceId, actor.userId())`（`OWNER` / `ADMIN` / `EDITOR` / `CONTRIBUTOR` 允许，`VIEWER` 返回 `403 FORBIDDEN` `ROLE_VIEWER_READ_ONLY`；非空间成员返回 `404 NOT_FOUND`）。
   - 任务提交逐项校验每个 `knowledgeBaseId` 与可选 `sessionId` 是否属于同一 `spaceId` 且处于 `ACTIVE` 状态；跨空间引用返回 `404 NOT_FOUND`，已归档空间/知识库/会话返回 `422 INVALID_STATE`。
   - 查看会话、任务、结果投影、`ResultReference`、读取引用关联的平台资源对象内容（`TaskService.loadReferencedResourceContent`）以及订阅 SSE 流（`GET /api/v1/tasks/{taskId}/events`）均逐次复核当前用户的活跃空间成员身份；成员一旦被移除（`REMOVED`），后续访问立即返回 `404 NOT_FOUND`。
2. **Task + TaskEvent + Transactional Outbox 原子提交**：
   - `TaskService.createTaskAndOutboxAtomically` 在同一数据库事务内保存 `TaskEntity`（初始状态 `QUEUED`）、`TaskKnowledgeBaseEntity`、首条 `TaskEventEntity`（`evt_0001`，`task.snapshot` / `TASK_CREATED`）、`OutboxMessageEntity`（`PENDING`，`Propagation.MANDATORY`）及 `AuditEventEntity`（`TASK_CREATED`）。若 Outbox 写入失败，整个事务原子回滚，不残留孤立 `Task` 或 `IdempotencyRecord`。
   - `OutboxMessageEntity.opaquePayloadJson` 仅保存平台内部不透明元数据（不含问题正文或密钥），显式标注 `agentContractStatus: "NONE/TBD"`。
3. **有条件状态机、终态不可变保护与 Inbox 幂等消费**：
   - 平台任务状态严格遵循 `TaskStatus` 有条件转换：`QUEUED -> DISPATCHED | FAILED`，`DISPATCHED -> RUNNING | FAILED`，`RUNNING -> SUCCEEDED | FAILED`。
   - Broker 发布确认（`recordBrokerPublishConfirmation`）仅将任务从 `QUEUED` 推进至 `DISPATCHED`，绝不伪称远端 Agent 已受理或开始运行。
   - 终态（`SUCCEEDED`、`FAILED`）具有不可变性：任何重复消息（相同 `(consumer_name, message_id)`）均由 `InboxService` 拦截并记录 `DUPLICATE_IGNORED`；任何乱序或迟到事件（如在 `QUEUED` 时收到 `RUNNING`，或在 `SUCCEEDED`/`FAILED` 后收到迟到的失败/进度/运行事件）均被状态机拒绝并记录 `REJECTED_STALE_STATE` 收据，不产生重复 `TaskEvent` 或终态回退。
   - 在 `ExecutionMode != KNOWLEDGEWEAVER`（外部契约未确认量化进度）时，`task.progress` 事件强制保持 `stage: null` 与 `percent: null`，绝不伪造百分比。
4. **持久事件流与 SSE `Last-Event-ID` 断线续接**：
   - 每个任务生命周期事件均按单调递增 `event_seq`（格式化为 `evt_0001`, `evt_0002`, ...）持久化至 `task_events`。
   - 客户端首次订阅 `/api/v1/tasks/{taskId}/events`（或传入未知的 `Last-Event-ID`）时，服务端首先发送 `event: task.snapshot`（携带当前最新状态、`latestEventId`、`result`/`error`），随后按序重放增量事件；携带有效 `Last-Event-ID`（或 `afterSeq`）重连时，仅重放该序号之后的增量事件。
5. **可替换 `AgentPort` 与显式标注的 `FakeAgentPort`**：
   - 定义 `AgentPort` 抽象端口；在 `local`/`test` 下默认装配 `FakeAgentPort`，显式产出 `executionMode: FAKE_AGENT_MOCK`、`resultType: MOCK_PLACEHOLDER`、`statusDetail: MOCK_RESULT`、`isMockResult: true`、`agentContractVersion: "NONE/TBD"`，并自动关联所选知识库下的真实平台资源/版本生成受控 `ResultReferenceItem` 占位引用。

---

## 5. 测试与验证记录（命令、退出码、结果与日志 Hash）

### 5.1 测试环境说明
- **JDK**：`21.0.8+12-LTS`
- **Maven**：`3.9.15`
- **数据库测试模式**：H2 `2.3.232`（`MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）运行 Flyway `V1` + `V2` + `V3` 迁移与 Hibernate `ddl-auto: validate`。

### 5.2 可重现验证命令、退出码与结果

| 检查项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 全量 Maven 构建与测试 | `mvn -f backend/pom.xml -B clean test` | `0` | **`Tests run: 29, Failures: 0, Errors: 0, Skipped: 0` (`BUILD SUCCESS`)**：<br>- `B01ApiContractAndFlowIntegrationTest`: 1 passed<br>- `SpaceAuthorizationAndIdempotencyTest`: 4 passed<br>- `SecurityProdProfileTest`: 2 passed<br>- `FlywayMigrationIntegrationTest`: 4 passed（`V1` + `V2` + `V3` 迁移、终态/序号/Inbox 唯一约束校验、0 KW 内部表）<br>- `B03ApiContractAndFlowIntegrationTest`: 1 passed<br>- `B03AuthorizationAndValidationTest`: 4 passed<br>- `B03PayloadLimitIntegrationTest`: 1 passed<br>- `B03StorageAndCompensationTest`: 4 passed<br>- `B05ApiContractAndFlowIntegrationTest`: 1 passed（完整匹配 `b05-b06-sessions-tasks.json`、空态分页、FakeAgentPort mock 标识、取消请求审计）<br>- `B05AuthorizationAndValidationTest`: 2 passed（角色矩阵、跨空间 KB/Session/ResultReference IDOR 404 防护、成员移除立即失效、归档与参数校验）<br>- `B05OutboxInboxAndStateMachineTest`: 4 passed（Task+Outbox 原子回滚、幂等重放与 409 冲突、重复/乱序/迟到事件防护、Outbox 退避与 `DEAD_LETTERED`）<br>- `B05SseEventStreamIntegrationTest`: 1 passed（匹配 `sse-task-events.json` 初始快照、完整事件序列、`Last-Event-ID`/`afterSeq` 断线续接与失败流） |
| OpenAPI 哈希核对 | 计算 `contracts/platform/openapi-v1.yaml` LF / CRLF SHA-256 | `0` | LF: `040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`<br>CRLF: `d6f5a3b987fb5f86a9c883dcc74ce0064e8ef8417ee9eec0665f67bd0b68e338` |

- **Maven 全量测试完整日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\e12e9c42-1cd3-49c1-8e5e-b764a87917c8\scratch\b05-mvn-test.log`
- **Maven 测试日志 SHA-256**：`9a79acee50eba599506dda296c1f8829e207851b53b7a23987836a77a7f84825`

---

## 6. 未决事项、限制与下游影响

1. **未决事项 / 限制**：
   - KnowledgeWeaver 外部协议（传输方式、消息 schema、路由、服务间认证、量化进度、远程取消）仍为 `NONE/TBD`；本批严格不定义虚构 KnowledgeWeaver wire schema，所有模拟结果均显式标记 `FAKE_AGENT_MOCK` / `MOCK_PLACEHOLDER` / `NONE/TBD`。
   - RabbitMQ 传输层（publisher confirms、队列/交换机配置注入、broker 消费适配器与本地 fake consumer 契约测试）按批次划分由下游 **B07** 独立实现；B07 可直接调用本批提供的 `OutboxService`、`InboxService` 与 `TaskLifecycleService`。
   - 当前单机测试使用 H2 `MODE=PostgreSQL` 验证 `V1`–`V3` 迁移与约束；真实 PostgreSQL 容器联调留待 B09 Docker Compose 回归验证。
2. **下游批次（B06 / B07 / B08 / B09）衔接说明**：
   - **B06（前端任务/结果/SSE）** 与 **B09（平台 E2E）**：可直接对接本批全部 `/api/v1/sessions*`、`/api/v1/tasks*` 与 `/api/v1/tasks/{taskId}/events` SSE 端点；可通过配置 `knowsphere.agent.auto-simulate-on-create=true` 或调用 `FakeAgentPort` 驱动完整的本地模拟生命周期。
   - **B07（RabbitMQ Seam）**：直接复用 `OutboxMessageRepository.findDueMessages(...)`、`OutboxService.markPublished(...)` / `markPublishFailure(...)`、`TaskLifecycleService.recordBrokerPublishConfirmation(...)` 与 `InboxService`。
   - **OpenAPI 无变更**：本批严格遵守 `contracts/platform/openapi-v1.yaml`，未提出任何 CR。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`960f05380d58719d1dfaea3c9df0b9a04f2f4d9c`
- **任务分支**：`task/ks-b05-backend-tasks`
- **回滚依据**：B05 仅在独立任务分支 `task/ks-b05-backend-tasks` 上新增 `session`/`task`/`outbox`/`inbox`/`agent` 模块、`V3__init_sessions_tasks_outbox.sql`、`knowsphere.agent` 配置、B05 测试及 `KS-B05.md`，未触及 `integration`、`main` 或任何共享契约/前端/B01/B03 既有业务代码。若候选集成未通过，Orchestrator 可直接保留 `integration` 原 SHA `960f05380d58719d1dfaea3c9df0b9a04f2f4d9c`；若已集成后需回滚，可对本批合并提交执行受审查的 `git revert`。
