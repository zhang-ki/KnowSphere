# KnowSphere × KnowledgeWeaver 测试与问题记录

日期 2026-11-25（北京时间）。复测范围包括两个项目的自动测试、本地服务、消息桥接和备份恢复。测试使用临时源码副本、现有依赖缓存和隔离服务。临时服务已清理，仓库内仅更新这份记录。

| 工作区 | 本次核对的版本 |
| --- | --- |
| KnowSphere `D:\agent\KnowSphere` | `integration` @ `4627494`，含原有未提交 AMQP 改动 |
| KnowledgeWeaver `D:\codex\1190\KnowledgeWeaver` | `task/b08-product` @ `0d865547052dbc0fc1603bfb7c1b1636be6bcb3e`，包含原有未提交的 B08 API、CLI、UI、桥接和 provider 改动。`D:\agent\KnowledgeWeaver` 的 `main` 用作虚拟环境和现有服务配置来源。 |

## 测试结果

| 项目 | 结果 | 证据与范围 |
| --- | --- | --- |
| KnowSphere 后端 Maven | **46 通过，0 失败，0 错误，0 跳过** | JDK 21，离线 `mvn -B -o -DforkCount=0 test`，使用缓存的 Byte Buddy agent。上一轮因回环访问受阻的 B03 上传限制和 B09 共 5 项全部通过。另含 B07 消息可靠性 10 项、RabbitMQ 适配器 3 项。B09 使用 H2 和 FakeAgent 验证平台流程。 |
| KnowSphere 前端 | **45 通过，0 失败，0 跳过** | Node 24.10.0、pnpm 12.4.1 从宿主缓存离线安装 191 个锁定依赖，下载数为 0。`openapi:check`、`typecheck`、`fixtures:check`、`test`、`build` 全部返回 0。10 个测试文件中的 45 项含 6 项 fixture 契约测试。构建主 JS 产物 509.80 kB，Vite 发出超过 500 kB 的警告。 |
| KnowSphere 本地 HTTP 与备份恢复 | **通过** | 现有平台两个 Actuator 端点返回 HTTP 200，整体健康和 RabbitMQ 为 `UP`，Outbox 观测为 `PENDING=0`、`PUBLISHED=8`、`FAILED=0`。无身份请求 `/api/v1/me` 返回 401。目录模式备份恢复通过空目录、两个文件 SHA-256 一致、篡改后拒绝恢复三个案例。 |
| KnowledgeWeaver Ruff、mypy 与 CLI | **通过** | `ruff check --no-cache .` 通过。`mypy --no-incremental src` 检查 90 个源文件，0 问题。`python -m knowledge_weaver.cli --help` 成功，`serve` 和 `mq-bridge` 入口用于后续冒烟。 |
| KnowledgeWeaver 非在线模型 pytest | **458 通过，1 失败，8 跳过** | `python -m pytest -m "not live_model"` 共 467 项，退出码 1。包含异步测试、B08 回环 HTTP E2E 与 Docling PDF 探针。7 项因该轮未注入实库配置跳过，1 项因 Windows 无法创建 symlink 跳过。排除 Docling 探针的显式离线复测为 457 通过、同一项失败、8 跳过。 |
| KnowledgeWeaver 真实 API 与 Embedding 冒烟 | **通过** | 隔离 PostgreSQL、Qdrant，Alembic 迁移通过。候选代码在随机回环端口启动，`/healthz`、`/readyz`、`/v1/sources` 均返回 200。新库来源列表为空，查询不存在的 Job 返回 404。本地 Embedding 对一条合成文本返回 HTTP 200 和一个 1024 维向量。远程生成关闭。 |
| RabbitMQ 与 KnowledgeWeaver 桥接 | **4 个案例通过** | 使用隔离的 RabbitMQ 3.13.7、实际 `mq-bridge` 进程与本地 HTTP 测试替身，覆盖 `ANSWERED`、`INSUFFICIENT`、HTTP 503 和畸形 JSON 死信。事件由测试客户端收取。主断言退出码为 0，HTTP 测试替身关闭时出现一段后台线程异常输出。 |
| KnowledgeWeaver `service` 测试 | **9 通过，0 失败** | 默认运行及仅设置 Selector policy 的尝试均为 2 通过、7 失败、4 个清理错误，失败根因是 psycopg 拒绝 `ProactorEventLoop`。通过 pytest-asyncio 的 `pytest_asyncio_loop_factories` 显式指定 Selector 后，9 项全部通过。7 项补齐了全量运行中的实库跳过项。Qdrant 客户端 1.20.0 与服务端 1.17.1 的兼容性警告仍存在。 |
| 双方 Compose 配置与现有容器 | **通过** | KnowSphere `.env.example` 和本地配置均通过 `docker compose config -q`。KnowledgeWeaver 的 Compose 在注入 `KW_POSTGRES_PASSWORD`、`KW_QDRANT_API_KEY` 的测试占位值后通过，缺少必填值时按预期拒绝。现有 6 个容器运行中。KW PostgreSQL、Qdrant、本地 Embedding 及 KS AMQP 端口可达，现有 KW API `8000` 未监听。 |

按 pytest 用例去重合计，KnowledgeWeaver 的 467 项中 **465 通过、1 失败、1 跳过**。服务复测有 2 项已在全量运行中通过，只计一次。B02 仍有断言失败，Windows symlink 用例仍跳过。

## 成功和失败案例

| 案例 | 结果 | 验证范围 |
| --- | --- | --- |
| KnowSphere 任务完成与断线续接 | **通过** | B09 后端使用内嵌 HTTP、H2 与 FakeAgent，完成任务流转、SSE 续接、结果引用授权和跨空间 404。前端验证 SSE 断线后以快照恢复并展示失败状态。 |
| KnowSphere 拒绝越权、超限和冲突请求 | **通过，按预期拒绝** | 后端用例覆盖跨空间 404、上传 413、幂等冲突 409。前端覆盖 403、422 和上传错误展示。现有本地平台无凭据请求 `/api/v1/me` 返回 401。 |
| KnowSphere 消息投递失败后恢复 | **通过，按预期恢复** | B09 模拟 broker 故障，Outbox 达到重试上限后进入死信，审计重放后任务达到 `SUCCEEDED`。B07 验证 ACK、NACK、超时、不可路由和重复事件，使用模拟传输。 |
| KnowSphere 备份完整性 | **通过，按预期拒绝** | 在临时目录还原空目录与非空存储及数据库样例文件。篡改快照后恢复命令以退出码 1 报 `Checksum mismatch`，未创建恢复目标。 |
| KnowledgeWeaver 路由与桥接单测 | **通过** | B08 通过 API 错误信封、路径越界拒绝、CLI、UI 客户端和命令到 `RUNNING` / `COMPLETED` 的测试。B08 HTTP E2E 监听真实回环端口，产品逻辑由 `_FakeProduct` 提供。 |
| RabbitMQ 正常回答和证据不足 | **通过** | 实际桥接从 broker 收取消息，再发布 `RUNNING → COMPLETED`。HTTP 替身返回 `ANSWERED` 时带 1 个引用，`INSUFFICIENT` 时无引用。`maxSteps=99` 下传为 6。仅有 `knowledgeBaseIdsJson` 时，桥接发给 API 的 `source_ids` 为空。 |
| RabbitMQ 上游故障和非法消息 | **通过，按预期返回失败或进入死信** | HTTP 替身返回 503 后，收到 `RUNNING → FAILED`，错误码为 `PROVIDER_UNAVAILABLE`、`retryable=true`。畸形 JSON 进入 DLQ，未产生业务事件。运行末尾约 1 秒窗口内无额外事件。 |
| KnowledgeWeaver B02 诊断字段 | **断言失败，两轮复现** | `tests/b02/test_extraction.py:1572` 的 `test_normative_json_object_prompt_and_schema_repair_use_explicit_fields` 精确比较 `response_diagnostic`。实际比预期多 `reasoning_exhausted: False`，对应 provider 为截断诊断新增字段。需确认该字段的契约后同步实现或断言。 |
| KnowledgeWeaver Windows 真实服务测试 | **默认配置失败，调整后通过** | 最终使用隔离 PostgreSQL、Qdrant 和本地 Embedding，通过 Generation 发布和删除重建、跨 corpus 外键、并发 CAS、真实混合检索，以及 Agent 无增益停止和两跳图证据案例。 |

## 测试缺漏与验收条件

| 优先级 | 待测项目 | 通过标准 |
| --- | --- | --- |
| 高 | 双系统真实端到端 | 用本次源码构建并启动两端，提交新任务，核对同一个 `taskId` 的 RabbitMQ 命令、KW 调查、`RUNNING` 与终态、KS Inbox/结果落库和前端 SSE。分别覆盖 `ANSWERED`、`INSUFFICIENT` 与 `FAILED`。 |
| 高 | 跨空间、知识库与引用授权 | 两个空间各含可区分的证据，在同一 KW 实例上分别检索。仅检索所选空间和知识库，引用内容及目标资源复核均无串库。 |
| 高 | 真实 Broker 的 Confirm、乱序和重试 | 覆盖 broker ACK + Return、定时与提交后中继的并发、Confirm 前到达的事件和同 ID 重投、消费者瞬时故障与重启。核对重试上限、死信、重放和最终任务状态。 |
| 中 | 真实 B08 API 业务案例 | 通过实际 API 验证有证据答复、证据不足拒答、provider 不可用、超时或预算耗尽，并核对引用、未回答项与终态。另测取消是否停止 KW 作业、B08 四源导入和逻辑删除后的检索，以及容器与工作树版本的一致性。 |
| 中 | 实际部署的权限、恢复与负载 | 用隔离的 Compose 项目核验有凭据的 `/api/v1/me`、真实 PostgreSQL 和对象存储备份恢复、并发任务与积压。记录提交数、终态分布、吞吐、延迟和积压是否归零。 |
| 中 | 评估门禁 | 四源真机业务验收与正式 Gold G3 仍待运行。本轮未调用远程生成服务。 |

## 代码审查确认的问题

| 优先级 | 问题与影响 | 证据 |
| --- | --- | --- |
| 高 | **调查入口没有把请求中的 corpus ID 用于选库。** 桥接按 `spaceId` 构造 corpus ID，调查请求模型也保留该字段，但运行时使用固定配置里的 corpus ID。单实例处理多个空间时，按空间选库的契约无法成立。不同空间的实际读取行为尚待真机验证。 | KW `api/mq_bridge.py:25,259–268`、`api/models.py:59–61`、`api/runtime.py:831–837,955–969`；契约第 2 节 |
| 高 | **早到的任务事件会被记录后确认。** 发布确认提交之前，`RUNNING` 无法从 `QUEUED` 生效，`COMPLETED` 也依赖任务达到 `RUNNING`。代码将不合时序的事件记为 `REJECTED_STALE_STATE`，监听器正常返回。同一消息 ID 再投递会走去重。真实 RabbitMQ 上是否出现及出现频率尚待验证。 | KS `messaging/OutboxRelayService.java:75–83`、`task/TaskLifecycleService.java:169–205,355–391`、`messaging/RabbitMqAgentEventListener.java:38–45`。现有 B05 测试在确认后改用新消息 ID，未覆盖同 ID 恢复 |
| 高 | **KnowSphere 指定知识库的范围没有传到 KW 的来源过滤。** Java 序列化 `knowledgeBaseIdsJson`，Python 只从 `sourceIds` / `source_ids` 取过滤，未见交接范围内有这两个 ID 集合之间的映射。缺少映射时，调查会使用该实例 corpus 的默认检索范围。 | KS `messaging/RabbitMqOutboxTransport.java:92–119` 与 KW `api/mq_bridge.py:254–269`。本轮实际 RabbitMQ 桥接中，仅输入 `knowledgeBaseIdsJson` 时，下传 `source_ids=None`。 |
| 中 | **桥接的瞬时失败没有实现文档承诺的退避重试。** API 5xx 或连接失败会转换成带 `retryable=true` 的 FAILED 事件，回调成功发布事件后仍 ACK 原命令。只有部分解析异常走 `nack(requeue=False)`。 | KW `api/mq_bridge.py:324–338,372–393`；契约第 5 节 |
| 中 | **RUNNING 要等调查执行和轮询结束才由桥接发布。** 桥接先合成事件列表并在返回前等待终态，回调再依次发布 RUNNING 和终态。平台可能在实际执行期间看不到运行中状态。 | KW `api/mq_bridge.py:222–233,270–294,372–388` |
| 中 | **调查幂等键与契约说明不一致。** 契约要求调查幂等键等于 `messageId`，桥接实际传 `mq:${messageId}`。前缀固定，重投同一消息时键保持稳定。 | 契约第 5 节与 KW `api/mq_bridge.py:268`。本轮 RabbitMQ 桥接实测观察到前缀。 |

## 潜在问题，待真实运行验证

| 优先级 | 场景 | 代码线索与需要观察的结果 |
| --- | --- | --- |
| 高 | 定时中继和提交后立即中继同时发布 | `KnowledgeWeaverAgentPort.java:35–41` 与 `OutboxRelayService.java:64–105`。同一待投递记录可能在确认前被两次读取。需要观测实际发布次数及两路确认后任务状态 |
| 高 | Broker ACK 与不可路由返回同时出现 | `RabbitMqOutboxTransport.java:70–84` 以 ACK 直接判成功，未检查 returned message。若现有环境返回不可路由消息，任务可能显示 DISPATCHED 却没有消费者。当前健康接口无法覆盖这个情况 |
| 中 | Java 端经典队列的重复重入队 | `MessagingConfiguration.java:31–35` 未指定 quorum 类型，`RabbitMqAgentEventListener.java:30–43` 缺失 `x-delivery-count` 时只把再次投递计作第 2 次，默认最大次数为 3。若实际是经典队列且无其他重试拦截，瞬时故障可能反复重入队 |
| 中 | 调查超时和证据回收 | `api/mq_bridge.py:272–309`。轮询耗尽后可能发布失败，而 KW 内部作业仍在运行；逐条取证时 API 错误会被忽略，需核对最终引用与原回答能否一一对照 |
| 中 | 端到端测试覆盖不足 | 真实 broker 冒烟使用 HTTP 测试替身，B08 回环 E2E 使用 `_FakeProduct`。真实不同 space 的 corpus 选择、知识库范围、FAILED/INSUFFICIENT 回写、取消、预算耗尽仍需用完整链路验证。 |

## 本轮日志

- KnowSphere 的 `maven.log` 和 `target/surefire-reports/` 位于 `%LOCALAPPDATA%\Temp\ks-report-maven-bad9bed45f0e46f5bde54a30c66eb682`。
- KnowledgeWeaver 的 `pytest.log`、`pytest.xml`、`pytest-offline.xml`、`pytest-service-loop-factory.xml`、`api-smoke.log` 和 `rabbit-smoke.log` 位于 `%LOCALAPPDATA%\Temp\kw-report-pytest-bd0198ab56b74d2a91f41f553c8481d8`。

## 2026-11-26 改动后复测

复测对象为 KnowSphere `integration@4627494` 与 KnowledgeWeaver `task/b08-product@0d86554` 的实际工作副本，均包含交接所列未提交改动。前端沿用 11 月 25 日结果。本轮使用临时副本与隔离容器，无远程模型调用。

### KnowSphere 后端

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| Maven 全量 | **48 通过，0 失败，0 错误，0 跳过** | JDK 21，`mvn -B -o test`，`BUILD SUCCESS`。首次临时副本遗漏契约 fixture，出现 4 个文件找不到错误。补齐 `contracts/` 后全量通过。 |
| Broker ACK 同时返回不可路由消息 | **通过** | `RabbitMqAdapterTest` 使用 Mockito 验证返回 `UNROUTABLE`。 |
| 经典队列无 `x-delivery-count` 的重复投递 | **通过** | `RabbitMqAdapterTest` 模拟连续投递，验证递增计数及达到上限时拒绝重新入队。 |
| 同时触发两路中继及早到事件 | **部分覆盖** | 源码已在单个中继实例内加锁。定时与提交后同时触发的真实 broker 发布次数尚未复测。B07 的乱序回归通过，`QUEUED` 时的早到事件仍会被拒绝，同 ID 恢复仍待验证。 |

### KnowledgeWeaver 回归

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| 全树 Ruff 与非在线模型 pytest | **Ruff 通过。460 通过、0 失败、8 跳过** | `ruff check --no-cache .` 与 `pytest -m "not live_model"`。跳过包括 7 项实库用例和 1 项 Windows symlink 用例。 |
| B02 截断诊断 | **61 通过** | 上轮失败的 `test_normative_json_object_prompt_and_schema_repair_use_explicit_fields` 已通过，B02 文件全绿。 |
| 桥接提前发出 `RUNNING` | **通过** | 新增单测验证 `RUNNING` 回调发生在调查轮询完成前。该用例使用 HTTP 测试替身。 |
| 隔离 PostgreSQL / Qdrant / 本地 Embedding | **首次 8 通过、1 失败，全组复跑 9 通过** | 使用 Windows Selector 工厂。B06 `test_agent_service_with_entity_seed_retrieves_two_hop_graph_evidence` 首次在 `tests/b06/test_service_integration.py:540` 得到 `closed_path=None`。单独复跑和全组复跑均通过，失败原因尚未确定。 |

### RabbitMQ 与实际 KW API

**空间标识格式不一致，阻断调查提交。** 真实 API 启动后，用配置中的 UUID 请求空库，返回 `409 NO_READY_GENERATION`。用桥接生成的 `space:<spaceId>` 请求，返回 `404 MISSING_REFERENCE`。配置解析器也拒绝 `KW_CORPUS_ID=space:<spaceId>`，报 `KW_CORPUS_ID must be a UUID`。在真实 RabbitMQ 中投递一条合成的 KnowSphere 格式命令，观察到 `RUNNING → FAILED`，失败码为 `MISSING_REFERENCE`，`retryable=false`。

本轮验证了不匹配的 corpus 会被拒绝。成功路径还需要统一桥接输出与运行时接受的 corpus 标识，再用同一个 `taskId` 验证实际 KnowSphere 发布、KW 调查、结果回写和 SSE。现有部署镜像未重建。知识库到 KW 来源的映射、实机并发与正式 Gold G3 继续保留为待测项。

证据位于 `%LOCALAPPDATA%\Temp\ks-1126-f8434bd27a234479a20e8c08cb0d194f\maven-retest.log` 和 `%LOCALAPPDATA%\Temp\kw-1126-40f63161def54d0d86ef2a926078644b` 下的 `pytest.xml`、`pytest-service-loop-factory.xml`、`pytest-service-b06-repeat.xml`、`pytest-service-full-repeat.xml`、`corpus-broker-retest.log`。

## 2026-11-26 空间标识与事务传播修复及实机复测

### 已实施的最小修复
1. **统一 `spaceId -> corpus_id` 为合法小写 UUID**：
   - `D:\codex\1190\KnowledgeWeaver\src\knowledge_weaver\api\mq_bridge.py`：`corpus_id_for_space(space_id)` 当 `space_id` 本身为合法 UUID 时归一化为小写 UUID（`str(UUID(cleaned))`），非 UUID 测试字符串使用确定性 `uuid5(NAMESPACE_URL, "knowsphere:space:" + cleaned)`，满足 `KW_CORPUS_ID` 与 `QueryContext.corpus_id` 的 UUID 契约。
   - 同步更新 `D:\codex\1190\KnowledgeWeaver\tests\b08\test_mq_bridge.py` 与 `D:\agent\KnowSphere\contracts\knowledgeweaver\kw-external-v1.md`。
2. **修复 KnowSphere `afterCommit()` 事务传播导致的 `DISPATCHED` 延迟与并发重发**：
   - 实机复测定位到 `TaskService` 的 `TransactionSynchronization.afterCommit()` 同步调用 `KnowledgeWeaverAgentPort.onTaskQueued()` → `OutboxRelayService.runOnce()` 时，`TaskLifecycleService.recordBrokerPublishConfirmation` 默认 `Propagation.REQUIRED` 复用已提交外层事务，导致 `QUEUED -> DISPATCHED` 与 `outbox.status=PUBLISHED` 未落库，随后被 5s 定时 `RelayTicker` 二次重发且早到的 `TASK_RUNNING` 被标为 `REJECTED_STALE_STATE`。
   - `D:\agent\KnowSphere\backend\src\main\java\com\knowsphere\task\TaskLifecycleService.java` 与 `D:\agent\KnowSphere\backend\src\main\java\com\knowsphere\outbox\OutboxService.java`：将 `recordBrokerPublishConfirmation` 与 `markPublishFailure` 改为 `@Transactional(propagation = Propagation.REQUIRES_NEW)`，并重建重启 `knowsphere-backend` Docker 容器。

### 修复后验证结果
| 检查项 | 结果 | 关键证据 |
| --- | --- | --- |
| KnowledgeWeaver `ruff` 与 B08/E2E 单测 | **通过（15 通过，0 失败）** | `ruff check --no-cache` 通过；`pytest -v -p no:cacheprovider tests/b08 tests/e2e` 15 passed。 |
| KnowledgeWeaver B06 实库集成复测 | **通过（连续两轮 2/2 通过）** | 使用真实 PG/Qdrant/本地 Qwen3-Embedding 与 `SelectorEventLoop` 连续两轮运行 `tests/b06/test_service_integration.py`（7.93s、4.27s），未复现 `closed_path=None`。 |
| KnowSphere 后端 Maven 全量 | **48 通过，0 失败，0 错误，0 跳过** | `mvn -f D:\agent\KnowSphere\backend\pom.xml -B -o test` `BUILD SUCCESS`。 |
| 双系统真实全链路 E2E（含重建后容器） | **通过** | `live_knowsphere_kw_e2e.py`（`KW_CORPUS_ID = spaceId = 02f86e70-2d2e-4142-9389-3c1ac0b9bd86`，`taskId = 59fbbeb8-c115-4a56-9b84-e94ea167cd3a`，远程 `deepseek-v4.1-flash` + 本地 `qwen3-embedding-0.6b-q8_0-agentforge`）输出 `FULL_STACK_KNOWSPHERE_KW_E2E_PASSED`，返回 `status=SUCCEEDED`、`statusDetail=ANSWERED` 与 4 条引用；`inbox_receipts` 精确记录 3 条顺序流转：`TASK_DISPATCHED (PROCESSED)` → `TASK_RUNNING (PROCESSED)` → `TASK_COMPLETED (PROCESSED)`，无 `REJECTED_STALE_STATE` 或 `DUPLICATE_IGNORED`。 |

## 2026-11-26 独立复测

### KnowSphere 全量回归与实机证据

- 最新工作副本的离线 `mvn -B -o test` 为 **48 通过、0 失败、0 错误、0 跳过**。
- 只读查询现有 PostgreSQL。修复前任务 `2eb3c438-bb76-4a7d-9828-e1739bad8098` 仍停留在 `DISPATCHED`，有 2 条过期拒绝、2 条重复丢弃和 0 条结果引用。修复后任务 `59fbbeb8-c115-4a56-9b84-e94ea167cd3a` 为 **`SUCCEEDED / ANSWERED`**，`execution_mode=KNOWLEDGEWEAVER`、`is_mock_result=false`、4 条引用。Outbox 已标记 `PUBLISHED`，Inbox 恰有 3 条 `PROCESSED`，顺序为 `TASK_DISPATCHED → TASK_RUNNING → TASK_COMPLETED`。
- 对修复后任务实际请求 SSE。前端代理 `3000` 和后端直连 `8080` 均返回 HTTP 200，初连依次收到 `task.snapshot → task.status → task.status → task.completed`。使用 `RUNNING` 的 `Last-Event-ID` 续接时，两路均只返回 `task.completed`。第一次探针错误切分了开发身份中的 `|`，修正取值后两路通过。

### KnowledgeWeaver 回归与实库失败

- 全树 Ruff 通过。`pytest -m "not live_model"` 为 **460 通过、0 失败、8 跳过**。其中 7 项需要实库配置，另 1 项因 Windows 无法创建 symlink 跳过。
- 使用隔离 PostgreSQL、Qdrant、现有本地 Embedding 和 Windows Selector 事件循环，实库测试组连续两轮均为 **8 通过、1 失败**。B06 `test_agent_service_with_entity_seed_retrieves_two_hop_graph_evidence` 均在 `tests/b06/test_service_integration.py:540` 得到 `closed_path=None`，在新隔离环境中单跑通过。该断言要求最终答案的引用和 verifier 的支持集合共同覆盖一条完整图路径。具体原因尚未确定，先前交接中的通过记录保留。

### 真实 RabbitMQ 空间隔离负例

- 在新建隔离 RabbitMQ、PostgreSQL 和实际 KW API 上，使用合成命令复测。与当前实例匹配的大写空间 UUID 经桥接归一化后进入调查逻辑，空库按预期返回 `409 NO_READY_GENERATION`，队列收到对应 `FAILED`。发送另一个空间 UUID 时仍返回 `404 MISSING_REFERENCE`，队列收到不可重试的 `FAILED`。这两项说明原 UUID 格式阻断已解除，跨空间请求仍被拒绝。
- 上述探针关闭远程生成。真实回答的成功证据来自已有任务的数据库与 SSE 复核。并发压力、实机 Broker 的极端乱序组合及正式 Gold G3 仍未覆盖。

本轮 Maven、数据库和 SSE 日志位于 `%LOCALAPPDATA%\Temp\ks-uuid-e97c7f99700043cea651aae2315a10ce`。pytest、两轮实库 XML、`pytest-service-seeded-only.xml` 和 RabbitMQ 日志位于 `%LOCALAPPDATA%\Temp\kw-uuid-b3daa41d64544af5a92355955699d1c1`。
