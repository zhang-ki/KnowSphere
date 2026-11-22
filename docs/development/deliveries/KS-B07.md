# KnowSphere Batch 交付报告：KS-B07

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **节点（`NODE`）**：`B07`
- **Attempt ID**：`ks-b07-attempt-005`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b07-mq-seam`
- **基线提交（`BASE_COMMIT`）**：`f17049930529972bfad02a71d4ff73b9a3953a86`
- **最终 `HEAD` 说明**：真实提交 `HEAD` SHA 在 `git commit` 后通过 `git rev-parse HEAD` 核实，并随交付消息报告给 Orchestrator（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表 B07 Worker 已完成核验、修复、测试与交付文档编写，等待 Orchestrator 审查与集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批（B07）在 B05（Outbox / Inbox / `TaskLifecycleService`）基础上实现 KnowSphere 平台侧可配置 RabbitMQ / MQ 可靠传输边界（seam）及本地模拟契约测试：
1. **配置驱动与安全停用**：
   - `knowsphere.messaging.*` 配置属性（`KnowSphereMessagingProperties` + `application.yml` 非敏感占位符）：`enabled` 默认 `false`、`transport` 默认 `none`，`exchange`/`routing-key`/`inbound-queue`/`dead-letter-queue` 全部由外部配置注入，**无任何硬编码 KnowledgeWeaver 路由或密钥**。
   - 默认装配 `NoopOutboxTransport`（`isEnabled() == false`）；未启用或未配置传输适配器时，`OutboxRelayService.runOnce()` 直接跳过且不发生任何外部数据发送。
2. **版本化平台信封与 Outbox 可靠发布确认**：
   - `PlatformMessageEnvelope`（`schemaVersion: "ks-platform-msg-v1"`, `contractStatus: "NONE/TBD"`）携带 `traceId`、`correlationId`、`taskId`、`spaceId`、`payloadRef` 与平台内部不透明载荷（不含用户问题正文、凭证或永久 URL）。
   - `OutboxRelayService` 通过 `OutboxTransportPort` 发布并处理 `ACK` / `NACK` / `TIMEOUT` / `UNROUTABLE`（NO_ROUTE）：
     - 仅在收到 broker `ACK` 时标记 `OutboxStatus.PUBLISHED` 并调用 `TaskLifecycleService.recordBrokerPublishConfirmation(...)` 将任务 `QUEUED -> DISPATCHED`（绝不从 broker confirm 伪称 Agent 已受理或 `RUNNING`）。
     - 重复 broker confirm 由 `InboxService` 幂等拦截（`DUPLICATE_IGNORED`）。
     - `NACK` / `TIMEOUT` / `UNROUTABLE` / 传输异常触发有界指数退避重试（`base * 2^(attempt-1)` 封顶 `maxBackoff`），超限转入 `OutboxStatus.DEAD_LETTERED`，并支持 `OutboxDeadLetterReplayService` 显式操作人/原因审计重放（重置为 `PENDING`）。
3. **At-Least-Once 入站消费者与 DLQ**：
   - `AgentEventConsumer` 消费 `InboundAgentMessage`（`RUNNING` / `COMPLETED` / `FAILED`），经由 `TaskLifecycleService` + `InboxService` 保障幂等去重（`DUPLICATE_IGNORED`）、乱序/迟到防护及终态不可变（`REJECTED_STALE_STATE`）。
   - 明确区分永久错误（缺失关键字段、`COMPLETED` 缺失 `resultDraft`、`REJECTED_INVALID`、参数/空值异常 -> 直接进入 DLQ）与瞬态错误（重试至 `consumerMaxDeliveries` 后转入 DLQ），并支持带审计记录的 DLQ 重放。
4. **指标与健康快照**：
   - `MessagingMetrics` 统计确认结果计数（`ACK`/`NACK`/`TIMEOUT`/`UNROUTABLE`）、Outbox 死信计数及入站消费处置计数。
   - `MessagingHealthService` 与 Actuator `MessagingHealthIndicator` 提供非敏感开关状态、Outbox 各状态积压数与死信数量（未启用时保持 `UP`，不泄露敏感正文）。
5. **严格边界遵守**：
   - 未修改 `D:\agent\KnowledgeWeaver`、`contracts/platform/openapi-v1.yaml`、`frontend/**`、`pom.xml`、`Flyway` 迁移或中央运行账本；未引入网络依赖或虚构 KnowledgeWeaver wire protocol。

---

## 2. 变更文件清单与 SHA-256 校验值

全部变更严格位于 B07 allowlist 之内：

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 修改 | `backend/src/main/resources/application.yml` | `7fddc0cdbb60bb5d694dcab5f0ce0070481f6606546039376d3de86945028ef2` | 新增 `knowsphere.messaging` 非敏感配置项（默认 `enabled: false`, `transport: none`） |
| 修改 | `backend/src/main/java/com/knowsphere/outbox/OutboxMessageEntity.java` | `e77c2cbe84bc35e100390527324dd65874c996643f18fdf616d96c6200d8eafe` | 新增 `requeueForReplay(Instant)` 支持死信重放 |
| 修改 | `backend/src/main/java/com/knowsphere/outbox/OutboxMessageRepository.java` | `18eb289ed1ec3eddfb6678e14332c589a43985a3b278e7877ed23aeec630eaf8` | 新增 `countByStatus(OutboxStatus)` 并保持 `@Query` 正确绑定于 `findDueMessages` |
| 修改 | `backend/src/main/java/com/knowsphere/outbox/OutboxService.java` | `e07d28a86effdbd04481784ef0d28d45be7e62c9f2c713a5416d313b1609c2cd` | 新增 `requeueDeadLettered(UUID, Instant)` 悲观锁死信重放方法 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/AgentEventConsumer.java` | `2d165453a783154c2a62ea0f3c63e652b4db115854ff11758e2053411a3ccb0f` | At-least-once 入站消费者、瞬态/永久错误分流、DLQ 与审计重放 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/DeadLetterRecord.java` | `94845b30205e10b1adfd4c1f77c6d28b634fda59f7b0b260e44db800c2229b9f` | 入站死信记录 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/InboundAgentMessage.java` | `ff0ed4c81b69f470ead75fd911777e2ee3f31701c1d7eb56195a768602ccb2c2` | 平台侧入站逻辑事件载体（非 KW wire format） |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/InboundDisposition.java` | `9323016f6407e5fae68e8e63b060ebdc9cb8e874a419b7868d6b61372a206520` | 入站消息处理处置结果枚举 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/KnowSphereMessagingProperties.java` | `57298def014e634daa63e2df7fae0ace163748d5c1935f84c83e9bab62efccb1` | `knowsphere.messaging.*` 配置绑定、目标校验与有界指数退避计算 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/MessagingConfiguration.java` | `22ca519a70b06bb655c7901429e93a65a064a3a9de099aab2a2ff4edcd1971db` | 默认 `NoopOutboxTransport` 与条件调度配置 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/MessagingHealthIndicator.java` | `591452373c8cd62dc1254bee485ecee7ac2cbf0042776ffe35ef4c5bcf8feb61` | Actuator `HealthIndicator`（`messaging`） |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/MessagingHealthService.java` | `7fd1ba051c05accaf32b889ab78df43005d58e5e8a5ab3fbadf7f5bbd8761879` | 消息健康与积压快照服务 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/MessagingHealthSnapshot.java` | `cb536d94888c7f5235e4647b365a963c4a9ba7aaf52f132007fe80eb6243a860` | 健康快照记录 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/MessagingMetrics.java` | `a0eb9495c8e0f559850bc0baa2b35823e7083d2703bf9cdc4c1b25abe875ed5e` | 发布确认、死信与消费处置计数器 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/NoopOutboxTransport.java` | `14d8bfa0821c9af51d807fe1cc088c19dfd4b42ece0cc382abb3506ee6d001bc` | 默认安全停用传输端口（`isEnabled() == false`） |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/OutboxDeadLetterReplayService.java` | `9ff36307504eaefc5a0c5c4bf683cc74316e065cb764953b43b4508f3b76ce1f` | Outbox 死信审计重放服务 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/OutboxRelayService.java` | `a4585e5e32b42a2ecc9424cf25a047b3bbf5a34e305683d96b9fceafc0090bd7` | Outbox 轮询发布、confirm 处理与退避/死信服务 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/OutboxTransportPort.java` | `b816fb1b514c61af924ed7bce840d81923c19ce97bad416354c59631bcf3be90` | 传输抽象端口 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/PlatformMessageEnvelope.java` | `3589d2784924e1b6d44c72fe5e497c532836009c2a52da9980ce662f6b8def0a` | 版本化平台信封（`ks-platform-msg-v1`, `NONE/TBD`） |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/PublishResult.java` | `ab62a70338ee70adf05755de8f76cc03bb8c3f79c8f6c152f52c5ea7fc7ff48a` | Broker 发布结果（`ACK`/`NACK`/`TIMEOUT`/`UNROUTABLE`） |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/RelayRunSummary.java` | `6caf47e3106832926a66b105881df81d2b201cc0622f3a9288503610fe062b97` | 单轮 Outbox Relay 执行摘要 |
| 新增 | `backend/src/main/java/com/knowsphere/messaging/ReplayAuditEntry.java` | `9e3717cbdf7a0d1f37702db38a5e223c20a5a11dc26d71283ddd000cf48718d4` | 死信重放审计条目 |
| 新增 | `backend/src/test/java/com/knowsphere/messaging/B07MessagingReliabilitySeamTest.java` | `98f8263bad9c4a49ccc10bf9d5ad173661e87222087061597670c54e63c1e76d` | Fake broker / fake consumer 全链路与可靠性契约测试（10 个用例） |
| 新增 | `docs/development/deliveries/KS-B07.md` | 本次提交生成 | B07 正式交付报告 |

---

## 3. OpenAPI / 契约版本与哈希

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`（未修改）
- **OpenAPI 路径**：`contracts/platform/openapi-v1.yaml`
- **OpenAPI Working SHA-256**：`d6f5a3b987fb5f86a9c883dcc74ce0064e8ef8417ee9eec0665f67bd0b68e338`（与 B05 基线一致）
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（`PlatformMessageEnvelope.CONTRACT_STATUS = "NONE/TBD"`，无任何虚构 KW wire schema 或默认路由）

---

## 4. 关键核验与修复说明

1. **修复 `OutboxMessageRepository.java` `@Query` 错位**：上一中断 attempt 将 `countByStatus(OutboxStatus)` 声明插入 `@Query(...)` 与 `findDueMessages(...)` 之间，已修正为独立方法签名并保持 `@Query` 绑定于 `findDueMessages`。
2. **修复 `B07MessagingReliabilitySeamTest.MutableClock` 时钟基线**：原测试硬编码 `2026-11-22T00:00:00Z` 早于真实系统时间（导致 `OutboxService` 使用 `Instant.now()` 入队的记录在 `findDueMessages` 中未到期）；已改为 `Instant.now().truncatedTo(ChronoUnit.SECONDS).plusSeconds(2)`，避免时钟漂移与数据库微秒截断差异。
3. **补全核验覆盖**：补充 `COMPLETED` 完整往返（`QUEUED -> DISPATCHED -> RUNNING -> SUCCEEDED`）、终态不可变及 `SUCCEEDED` 幂等、缺失 `resultDraft` 的永久失败直达 DLQ、信封不含原始问题正文/敏感信息断言，以及 `MessagingHealthIndicator` Actuator 健康集成与 `OutboxRelayService` 非 `TASK` 聚合类型保护。

---

## 5. 测试与验证记录（命令、退出码、结果与日志 Hash）

### 5.1 测试环境与本地 RabbitMQ 检查
- **JDK**：`21.0.8+12-LTS`
- **Maven**：`3.9.15`
- **数据库测试模式**：H2 `2.3.232`（`MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）+ Flyway `V1`–`V3`
- **本地 RabbitMQ (`localhost:5672`) 实测检查**：测试日志输出 `B07_LOCAL_RABBITMQ_5672_AVAILABLE=false`（当前本地无 RabbitMQ broker 监听 5672 端口；全部离线契约测试通过进程内 FakeBroker / Fake Consumer 模拟器执行，不依赖外部 broker）。

### 5.2 可重现验证命令、退出码与结果

| 检查项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 全量 Maven 构建与测试 | `mvn -f C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b07\backend\pom.xml -B clean test` | `0` | **`Tests run: 39, Failures: 0, Errors: 0, Skipped: 0` (`BUILD SUCCESS`)**：<br>- `B01ApiContractAndFlowIntegrationTest`: 1 passed<br>- `B03ApiContractAndFlowIntegrationTest`: 1 passed<br>- `B03AuthorizationAndValidationTest`: 4 passed<br>- `B03PayloadLimitIntegrationTest`: 1 passed<br>- `B03StorageAndCompensationTest`: 4 passed<br>- `B05ApiContractAndFlowIntegrationTest`: 1 passed<br>- `B05AuthorizationAndValidationTest`: 2 passed<br>- `B05OutboxInboxAndStateMachineTest`: 4 passed<br>- `B05SseEventStreamIntegrationTest`: 1 passed<br>- `FlywayMigrationIntegrationTest`: 4 passed<br>- `B07MessagingReliabilitySeamTest`: 10 passed（含 ACK/NACK/TIMEOUT/UNROUTABLE、幂等 confirm、指数退避与 DLQ 审计重放、乱序/迟到/终态保护、瞬态重试与永久失败 DLQ、未启用/未配置零外发、指标计数、本地 5672 端口探测）<br>- `SecurityProdProfileTest`: 2 passed<br>- `SpaceAuthorizationAndIdempotencyTest`: 4 passed |
| Git 工作区空白检查 | `git -C C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b07 diff --check` | `0` | 无空白错误或冲突标记 |

- **Maven 全量测试完整日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\3ed55be3-a93b-4669-8199-812cc8a15c9c\scratch\b07-mvn-test.log`
- **Maven 测试日志 SHA-256**：`aaab776cd3915432565abc99c117809a58e35d3c18fb0e6521d980eea2408954`

---

## 6. 未决事项、限制与下游影响

1. **AMQP 客户端与真实 Broker 联调**：本批未修改 `pom.xml` 引入 `spring-boot-starter-amqp`（离线环境不新增网络依赖），`transport=amqp` 的真实 AMQP 通道适配器以及本地 `localhost:5672` 实机联调需在外部协议（或联调环境 + AMQP 依赖批准）落地后于 B08 接入。
2. **KnowledgeWeaver 外部协议（`NONE/TBD`）**：本批严格保持平台侧 seam，不定义 KW 交换机/队列/路由/载荷 schema；待 B08 解锁条件满足后由双方签署外部契约再挂载真实适配器。
3. **Consumer DLQ 持久化**：`Outbox` 死信与重放持久化于数据库 `outbox_messages`；`AgentEventConsumer` 的入站 `deadLetters` 与重放审计当前为进程内状态，如后续在真实 broker 消费场景需要跨重启查看 DLQ，可由 AMQP DLQ 队列或后续迁移表承载。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`f17049930529972bfad02a71d4ff73b9a3953a86`
- **任务分支**：`task/ks-b07-mq-seam`
- **回滚依据**：B07 仅在独立任务分支 `task/ks-b07-mq-seam` 上新增 `com.knowsphere.messaging`、增强 `outbox` 重放与计数查询、添加非敏感 `knowsphere.messaging` 配置及 B07 测试/交付文档；若候选集成未通过，Orchestrator 可直接保留原 `integration` SHA `f17049930529972bfad02a71d4ff73b9a3953a86` 或对合并提交执行 `git revert`。
