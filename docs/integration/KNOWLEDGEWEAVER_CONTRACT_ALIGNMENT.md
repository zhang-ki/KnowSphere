# KnowSphere ↔ KnowledgeWeaver 接口对齐与协商

> **2026-12-08 能力演进对齐更新（13 工具原生 Function Calling + GitHub 仓库与知识演化）**：
> - **外部集成契约扩展**：`kw-external-v1`（`CONFIRMED_BOTH`）已同步扩展覆盖 KnowledgeWeaver B08 新能力，详见 [contracts/knowledgeweaver/kw-external-v1.md](../../contracts/knowledgeweaver/kw-external-v1.md)：
>   1. **GitHub 仓库同步/刷新/删除**：`GIT_REPOSITORY` 资源在 `KNOWLEDGEWEAVER` 模式下通过 Outbox (`GIT_REPOSITORY_SYNC` / `GIT_REPOSITORY_REFRESH` / `RESOURCE_DELETED`) 与同步刷新端点 `POST /api/v1/resources/{resourceId}/refresh` 接入 KW；KW 通过 `kw.event.resource.synced` (`RESOURCE_SYNCED` / `RESOURCE_SYNC_FAILED`) 回写 `externalSourceId`、`lastSyncedCommitSha` 与 `agentSyncStatus`，且问答任务下发同时透传 `kwSourceIds` + `sourceMetadataByKwId` 与 `ks_source_map` 取并集；私库凭据仅保留在 KW 侧环境变量 `KW_GITHUB_TOKEN`，绝不写入 KS 数据库或 MQ。
>   2. **受权同步代理端点**：KS 后端新增 `/api/v1/resources/{resourceId}/{revisions,diff,outline,context/read,grep,call-graph}` 代理端点，逐请求强制校验 Space RBAC 与 `corpus_id = spaceId`、`source_id = externalSourceId` 隔离边界。
>   3. **13 工具调查轨迹与双版本历史引用**：`COMPLETED` 事件与 `TaskResultProjection` 新增可选 `toolTraces`（覆盖全部 13 个 KW 原生 Function Calling 工具）与引用级 `isHistorical` / `sourceRevisionId` / `commitSha` 字段，保留 `resourceVersionId` 严格指向 KS 文件版本或为 `null`；目录类问答支持 `statusDetail=ANSWERED` 且 `references=[]`。
>   4. **废弃路由假设清理**：双方均已统一使用模型原生 Function Calling，无任何遗留 `fixed`/`rule`/`action_id` 策略路由参数。
>
> **2026-12-01 历史闭环状态更新**：
> - **外部集成契约**：已正式升级并签署为 **`kw-external-v1`**（状态 **`CONFIRMED_BOTH`**），规范见 [contracts/knowledgeweaver/kw-external-v1.md](../../contracts/knowledgeweaver/kw-external-v1.md)。
> - **联合验收结果**：已完成独立 4/4 全绿验收（最新真实业务 E2E 回执 `run_tag = 28ef0dde`：11/11 断言通过、5 类存储清理无残留、DLQ 余量 `0`；KS 后端 Maven 离线 `52/52`；KW Ruff + B08/E2E `20/20`；KW 全量非 Live `469 passed, 8 skipped, 0 failed`）。
> - **5 项原 B08 外部门禁闭环摘要**：
>   1. **传输通道**：RabbitMQ `knowsphere.agent.exchange`（`kw.commands` / `knowsphere.agent.events` / `knowsphere.agent.dlq`）+ KW `kw mq-bridge` 独立进程桥接本地 FastAPI `/v1/*`。
>   2. **租户与知识库隔离**：`spaceId` 1:1 归一化小写 UUID 映射 `corpus_id`（`KW_MULTI_CORPUS=true`，不存在的 `corpus_id` 严格返回 `404 MISSING_REFERENCE`）；`knowledgeBaseIds <-> source_ids` 通过持久化映射表 `ks_source_map.json` 强制 fail-closed 范围过滤（缺失/空/畸形/非法 UUID 进 DLQ；有效空知识库返回 `COMPLETED / INSUFFICIENT`），结果引用回填 `knowledgeBaseId / resourceId / resourceVersionId`。
>   3. **受控文件同步**：上传支持的 `FILE` 后由 KnowSphere 发送 `RESOURCE_UPLOADED` Outbox 消息，KW Bridge 凭常量时间校验的 `X-KS-Internal-Token` 访问内部端点 `/api/v1/internal/spaces/{spaceId}/resources/{resourceId}/versions/{versionId}/content`（Nginx 外部代理返回 `403`，Token 由 `start-ks.ps1`/`start-kw.ps1` 自动持久化到未跟踪 `var/internal_sync_token`），校验 SHA-256 后写入 `KW_ALLOWED_ROOTS` 下的暂存区并自动入库；`WEB_PAGE` 与 `GIT_REPOSITORY` 仍保持仅平台登记、不同步至 KW。
>   4. **双边契约与幂等/错误处理**：命令/事件信封均按 `messageId` 去重，永久性非法输入直接进入 DLQ，上游故障回传 `FAILED (retryable=true)`；日志严格脱敏。
>   5. **可运行环境与诚实边界**：一键联合启停脚本位于 [scripts/README.md](../../scripts/README.md)；KW 正式 Gold G3 与研究 Benchmark 评测状态仍诚实维持 `DEFERRED / BLOCKED`。
>
> *以下章节保留 2026-11-22 初始立项时的只读核查基线与决策日志，作为历史审计证据不予删改。*

---

- **初始计划版本**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **初始基线核查日期**：`2026-11-22`
- **平台 API 候选标签**：`KS-PLATFORM-API-v1.0-DRAFT`（`contracts/platform/openapi-v1.yaml`，仅限 KnowSphere 内部前后端契约，非 Agent 外部协议）
- **初始核查时 KnowledgeWeaver 外部契约状态**：`NONE / TBD`（已于后续闭环为 `kw-external-v1` / `CONFIRMED_BOTH`，见上方最新状态更新）
- **边界声明**：KnowSphere（`D:/agent/KnowSphere`）与 KnowledgeWeaver（`D:/agent/KnowledgeWeaver`）严格独立开发。本文件仅基于只读审查记录事实、对齐差距、建议方案、Owner 与 B08 解锁门槛，不向 KnowledgeWeaver 写入、提交、修改分支，也不在 KnowSphere 中复制其内部知识模型（`Document`、`Chunk`、`Embedding`、`Entity`、`Relation`、`Evidence Graph`）或算法实现。

---

## 1. 只读核查范围与真实证据（2026-11-22）

### 1.1 KnowSphere 基线证据

在 KnowSphere 基线提交 `9eaf29dfdf143300d6371e0227d623ac70a100ad` 下只读核对：
- `README.md`、`contracts/knowledgeweaver/README.md`
- `docs/01-产品需求文档.md` 至 `docs/07-MQ集成预留设计.md`
- `docs/development/BATCH_PLAN.md`、`docs/development/ORCHESTRATOR_PROTOCOL.md`、`docs/development/TASK_LEDGER.md`
- `prompts/batches/B00_KW_CONTRACT_ALIGNMENT.md` 至 `B09_PLATFORM_E2E.md`

### 1.2 KnowledgeWeaver 源码与规划只读核查（`integration@27a92019`）

通过只读 Git 命令 `git -C "C:\Users\lenovo\.gemini\antigravity\worktrees\KnowledgeWeaver\knowsphere_gemini_handover" show integration:<path>` 核实 KnowledgeWeaver `integration` 最新提交 `27a92019fb545608f00604b34437da12b07f2666`：

1. **内部 DTO 与 Schema（`src/knowledge_weaver/models/contracts.py`, `src/knowledge_weaver/models/schema.py`）**：
   - 使用 Pydantic v2 `SchemaModel`（`schema_version: Literal[1]`、`extra="forbid"`、`frozen=True`），并可通过 `json_schema_registry()` 导出 JSON Schema，但当前仅面向内部 Python 模块边界。
   - 核心内部 DTO 包括：`SourceKind`（仅 `python_repo`, `pdf`, `docx`, `markdown`）、`Source`、`SourceVersion`、`IngestRequest`、`DeleteSourceRequest`、`IndexReport`（`state: PipelineServiceStatus` 为 `accepted | running | succeeded | failed`）、`QueryContext`（`corpus_id`, `generation_id`, `request_id`, `deadline_utc`, `source_ids`, `include_inferred`）、`RetrievalQuery` / `RetrievalResult`、`InvestigationRequest`、`Answer`（`status: answered | insufficient | conflicted`, `claims: list[Claim{text, evidence_ids, relation_ids}]`, `unanswered`, `usage`）、`Evidence`、`Locator`（`pdf`, `docx`, `markdown`, `python`）、`Budget`、`Usage`、`StopReason`。
2. **内部 Port 边界（`src/knowledge_weaver/ports/__init__.py`）**：
   - 仅定义了 Python `@runtime_checkable Protocol`：`PipelineService`（`ingest`, `delete_source`）、`KnowledgeStore`（`resolve_context`, `get_chunks`, `get_evidence`, `get_chunk_evidence`, `validate_citations`）、`Retriever`（`retrieve`）、`AgentService`（`investigate`）等；不存在面向跨进程外部系统的协议适配器。
3. **导入、删除与文件边界（`src/knowledge_weaver/storage/pipeline.py`, `src/knowledge_weaver/ingestion/paths.py`, `src/knowledge_weaver/ingestion/parser.py`）**：
   - `PipelineService.ingest()` 强制要求 `Path(source.logical_uri).is_dir()` 且解析路径必须落在服务配置的本机 `allowed_roots` 目录树下，否则抛出 `ErrorCode.PATH_DENIED`。不支持远程对象存储键、S3 预签名下载或 HTTP URL 抓取。
   - `SUPPORTED_SUFFIXES` 定义为：`python_repo: {.py}`、`pdf: {.pdf}`、`docx: {.docx}`、`markdown: {.md, .markdown, .txt, .html}`；注意其运行时规划仍待处理 `.txt`/`.html` 解析兼容性 CR 与 Python locator 范围 CR。不存在 `WEB_PAGE` 抓取或远程 Git `clone` 逻辑。
   - `ingest` 与 `delete_source` 基于 `JobRow` 的 `(corpus_id, idempotency_key)` 唯一约束和 `SHA-256(request_payload)` 实现幂等；同 `idempotency_key` 不同请求摘要抛出 `ErrorCode.GENERATION_CONFLICT`。
   - `delete_source` 设置 `source.deleted_at` 并基于剩余 source 发布新的 CAS `Generation`，旧 generation 标记为 `RETIRED`；`collect_garbage()` 在超过 `minimum_retention`（默认 24 小时）且无未过期 `QueryLeaseRow` 时清理旧 generation 及索引文件。
4. **证据存储、引用校验与租户隔离现状（`src/knowledge_weaver/storage/knowledge_store.py`, `src/knowledge_weaver/storage/schema.py`）**：
   - `Answer` 仅携带 `evidence_ids` / `relation_ids`，证据正文（`quote`, `locator`, `chunk_id`）需经内部 `PostgresKnowledgeStore.get_evidence()` 获取。
   - 数据库表（`corpora`, `sources`, `generations`, `jobs`, `queries`, `investigations`, `answers`）仅按 `corpus_id`、`generation_id`、`source_id` 建模与过滤；**完全不存在** `tenant_id`、`organization_id`、`space_id`、`user_id`、角色或身份校验字段。
5. **调查执行、取消与追踪（`src/knowledge_weaver/agent/service.py`）**：
   - `AgentServiceImpl.investigate()` 仅通过 `request.features.get("cancelled")` 或内存态 `cancel_event.is_set()` 检查进程内取消，没有远程取消 API 或跨进程取消状态机。
   - 进度追踪仅通过进程内 `TraceCallback` 与内存字典 `self._traces[investigation_id]` 记录步骤决策与观测，不输出百分比，也不发布 MQ/SSE 事件。
6. **错误模型（`src/knowledge_weaver/core/errors.py`）**：
   - 定义 `ErrorEnvelope`（`schema_version=1`, `code`, `message`, `request_id`, `retryable`, `details`），内置 `redact_text` / `redact_value` 脱敏，含 15 个 `ErrorCode`（`INVALID_INPUT`, `PATH_DENIED`, `UNSUPPORTED_FORMAT`, `PARSE_FAILED`, `SCHEMA_INVALID`, `MISSING_REFERENCE`, `NO_READY_GENERATION`, `GENERATION_CONFLICT`, `INDEX_NOT_READY`, `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`, `BUDGET_EXHAUSTED`, `DEADLINE_EXCEEDED`, `LIMIT_EXCEEDED`, `INTERNAL_ERROR`）。
7. **对外接口与传输现状（`pyproject.toml`, `docs/planning/INTERFACES.md`, `docs/batches/B08.md`）**：
   - `integration@27a92019` 仓库树中**没有** `src/knowledge_weaver/api/`、`src/knowledge_weaver/ui/` 或 `cli.py`。`fastapi`、`streamlit`、`uvicorn` 仅位于 `pyproject.toml` 的 `[project.optional-dependencies] b08-app`。
   - `pyproject.toml` 与全部源码中**没有任何** RabbitMQ / AMQP 客户端依赖（无 `pika`、`aio-pika`、`kombu` 等）或交换机/队列/路由实现。
   - KnowledgeWeaver 的 `docs/planning/INTERFACES.md` 与 `docs/batches/B08.md` 仅规划了本机 FastAPI `127.0.0.1:8000/v1/...` + Streamlit `:8501` + 单进程 PG `jobs` 表（重启遗留 `running` 标记失败），并在 B08 明确写明 **“不容器化业务应用、不加公网多租户”**——这与 KnowSphere 的团队空间隔离与 RabbitMQ 异步适配预期存在架构差异，必须双方协商。

### 1.3 KnowledgeWeaver 实时运行状态（2026-11-22）

直接读取 `D:\agent\KnowledgeWeaver\.kw\runtime\checkpoint.json` 与 `tasks.json`：
- `checkpoint.json`：`observed_at_utc = 2026-11-22T10:58:19.6004876+00:00`，`project.status = WAITING_EXTERNAL`，`integration_ref = 27a92019fb545608f00604b34437da12b07f2666`，`phase4_status = IN_PROGRESS`，`current_work = "B07 code integrated; formal Gold evaluation is the only remaining B07 gate; B08 stays dependency-gated."`。
- `tasks.json`（`revision = 308`，`project_status = WAITING_RUNNING`）：
  - `B06`：`COMPLETED`（`INTEGRATED` at `8a4ede85c363f4cf18e772dd57be9984f265153f`）
  - `B07.final`：`status = BLOCKED`、`delivery_status = INTEGRATED`（`27a92019fb545608f00604b34437da12b07f2666`），仅因官方 111 轮评测输入 `HQ-B07-GOLD-INPUTS-20261121-01`（获许可语料、人工审核 Gold 标注、冻结 source-family split）等待外部输入。
  - `B08`：`status = PENDING`、`delivery_status = NOT_STARTED`，等待 B07.final 正式通过后再派发。

**结论**：KnowledgeWeaver 当前没有可联调的对外 HTTP 服务或 RabbitMQ 消费者；其 Gold 评测阻塞仅影响其自身 B07.final/B08 派发，**不阻塞** KnowSphere 先行推进平台业务底座 B01–B07 与 B09（通过 `AgentPort` + `FakeAgentPort`）。

---

## 2. 状态定义与能力兼容矩阵

### 2.1 状态标签约束

- `CONFIRMED_INTERNAL`：已在单一项目自身基线代码或内部规范中核实存在（不代表跨项目协议）。
- `PROPOSED_KS`：KnowSphere 侧提案或候选契约设计，待平台或跨项目评审。
- `CONFIRMED_BOTH`：已由 KnowSphere 与 KnowledgeWeaver 双方书面确认版本号、schema、样例与安全条件（**当前无任何跨项目项可标为此状态**）。
- `DEFERRED_COMPAT`：外部细节未定，已通过 KnowSphere 抽象端口（`AgentPort` / `StoragePort` / 映射表）隔离，可安全延后至 B08 处理，不阻塞 B01–B07/B09。
- `BLOCKED_EXTERNAL`：B08 跨项目联调必须满足的外部门禁阻塞项，未闭环前严禁真实接入。
- `NOT_SUPPORTED`：经源码/规划核查明确不支持或不纳入当前范围的能力。

### 2.2 能力兼容矩阵

| 能力域 | KnowSphere 需求/设计 | KnowledgeWeaver 核实事实（`integration@27a92019`） | 状态 | 决策与隔离方式 |
|---|---|---|---|---|
| 平台前后端 REST/SSE | `contracts/platform/openapi-v1.yaml`（`/api/v1`、UUID、UTC、SSE） | 无跨项目关系；KW 内部计划 `/v1` 仅供本地单机 UI/CLI | `PROPOSED_KS` | B00 以 `KS-PLATFORM-API-v1.0-DRAFT` 冻结前后端边界，严禁将它宣称为 KW 协议 |
| 传输通道（MQ vs HTTP） | B07 预留 RabbitMQ Outbox/Inbox 可靠边界 | 无 RabbitMQ/AMQP 依赖；B08 仅计划本地 FastAPI `:8000` + PG 单机 job | `BLOCKED_EXTERNAL` | B07 实现通用可配置 RabbitMQ seam（无 KW 默认路由）；B08 前决定 MQ consumer 或 HTTP Bridge |
| KB ↔ Corpus / Source 映射 | `Space` / `KnowledgeBase` / `Resource` / `ResourceVersion` | 使用 UUID `corpus_id` / `source_id` / `source_version_id` / `generation_id`；无 KB/Space 概念 | `DEFERRED_COMPAT` | KS 不强迫主键一致；在 B08 adapter 中持久化外部 ID 不可变映射表 |
| 来源类型（文件） | `FILE`（PDF、DOCX、Markdown 等受控上传） | `SourceKind` 支持 `pdf`, `docx`, `markdown`（含 `.md/.markdown/.txt/.html`）, `python_repo`（`.py`） | `CONFIRMED_INTERNAL` | 仅文件元数据和私有存储先在 KS 落地（B03）；待对齐映射后再同步已确认类型；`.txt/.html` 关注 KW CR |
| 来源类型（网页/Git 远程） | `WEB_PAGE`、`GIT_REPOSITORY` 仅登记元数据 | 无网页抓取、无 Git `clone`；`python_repo` 仅读本机目录 | `NOT_SUPPORTED` | KS B03/B04 仅保存 URL/分支登记元数据；同步至 KW 保持禁用，除非后续另行立项 |
| 受控文件访问边界 | 私有 S3 兼容对象存储（`object_key` 私有） | `ingest()` 仅接受本机 `allowed_roots` 目录路径 | `BLOCKED_EXTERNAL` | 严禁传递永久 URL、bucket/key、凭据或主机绝对路径；B08 前冻结受控读取协议 |
| 导入 / 更新 / 删除任务 | `ResourceVersion`、归档、平台软删除 | `ingest()` 建新 CAS generation；`delete_source()` 置 `deleted_at` 并重发 generation；GC 保留 24h | `DEFERRED_COMPAT` | 平台侧独立完成版本与软删除（B03）；外部同步/重建/删除触发与补偿留待 B08 |
| 业务查询与调查入口 | `Task.operation` = `QNA` / `INVESTIGATION` | 内部有 `Retriever.retrieve`（`RetrievalResult`）与 `AgentService.investigate`（`Answer`） | `DEFERRED_COMPAT` | B05 通过 `AgentPort` 解耦，`FakeAgentPort` 显式标记 `FAKE_AGENT_MOCK`；B08 冻结首个对接能力 |
| 任务事件与进度 | SSE `task.status` / `task.progress` / `task.completed` / `task.failed` | 内部仅 `TraceCallback` 与内存 `_traces`；`IndexReport` 有 4 态无百分比 | `DEFERRED_COMPAT` | `task.progress` 保持 `stage=null, percent=null`，只展示服务器确认状态；不臆造进度 |
| 结果投影与证据引用 | `ResultReference` 最小展示投影与受控引用 | `Answer` 含 `claims`、`evidence_ids`、`relation_ids`；正文经 `KnowledgeStore.get_evidence()` 获取 | `DEFERRED_COMPAT` | KS 不复制 `Chunk`/`Evidence`/`Relation` 表；B05/B06 仅存展示投影与不透明受控引用 |
| 错误模型与重试分类 | HTTP `ErrorResponse`（400–503） | `ErrorEnvelope`（`schema_version=1`, 15 种 `ErrorCode`, `retryable`, 脱敏） | `CONFIRMED_INTERNAL` | 两项目各自内部模型已清晰；跨边界错误码映射、脱敏规则与重试/DLQ 归属待 B08 冻结 |
| 幂等与并发控制 | REST `Idempotency-Key` + 请求摘要校验（409） | `ingest`/`delete_source` 支持 `(corpus_id, idempotency_key)` + `request_hash`（冲突抛 `GENERATION_CONFLICT`）；`investigate` 无持久化幂等键 | `DEFERRED_COMPAT` | 平台 REST 幂等与 Agent 命令去重键分离；B08 确认 `commandId`、并发 rebuild 锁与过期时间 |
| 取消与超时语义 | 平台取消未列入首版冻结；`deadline` 传导待定 | `QueryContext.deadline_utc` + `Budget.deadline_utc`；取消仅靠进程内 `features` flag/event | `NOT_SUPPORTED` | 远程取消当前不被 KW 对外支持；平台 UI 不展示伪取消按钮，未得确认前不标记已取消 |
| 租户隔离与服务间鉴权 | 服务端 `Space`/`Membership` RBAC（个人/团队） | 数据模型仅按 `corpus_id` 隔离，无 tenant/space/user 字段；KW B08 明确不做公网多租户 | `BLOCKED_EXTERNAL` | **安全硬阻断**：在服务间认证与强制 `corpus`/space 隔离经审查测试前，严禁将团队空间数据接入 KW |
| 协议版本与兼容策略 | 平台 `/api/v1`（`KS-PLATFORM-API-v1.0-DRAFT`） | 内部 DTO `schema_version=1`；B08 计划 HTTP `/v1`；无外部版本协商策略 | `DEFERRED_COMPAT` | 外部 Agent 协议须独立版本化（如 `kw-external-v1`）并声明 N/N-1 兼容窗口 |
| Trace / Correlation / 回调存储 | `requestId`、`traceId`、`correlationId`、`taskId` | `QueryContext.request_id` 存在；无外部 callback 或大结果外部存储协议 | `DEFERRED_COMPAT` | 平台在日志、Outbox、SSE 中贯通追踪字段；外部传递、回调认证与结果 TTL 待 B08 冻结 |

---

## 3. 12 个核心对齐域：精确问题、建议方案、Owner 与 B08 解锁验收条件

> 说明：以下问题均需 KnowledgeWeaver 负责人书面评审答复；本阶段**不会**向对方会话发消息。任何未闭环域均阻止 B08 从 `BLOCKED_EXTERNAL` 变为 `READY`。

### 域 1：传输方式（RabbitMQ vs HTTP）与部署拓扑
- **现状差距**：KnowSphere 预期以 RabbitMQ + Transactional Outbox/Inbox 作为异步集成边界（`docs/07`）；KnowledgeWeaver `integration@27a92019` 无任何 AMQP 依赖，且 `docs/batches/B08.md` 规划在本机运行非容器化的单进程 FastAPI（`127.0.0.1:8000/v1`）。
- **精确问题**：
  1. KnowledgeWeaver 团队是否会在独立适配器或进程中支持 RabbitMQ 消费/发布，还是仅暴露本机/内网 HTTP `/v1` 接口由独立 Bridge 适配器消费 RabbitMQ 并转发 HTTP？
  2. 若采用独立 Adapter/Bridge 进程，该组件归哪一方仓库维护、随谁的 Docker Compose 启动、监听端口与 TLS 边界如何定义？
  3. KW 单进程 PG `jobs` 执行器在重启时将遗留 `running` 标记失败后，如何向 KnowSphere 回传终态或由平台幂等重查？
- **KnowSphere 建议方案**：保持 KnowSphere Outbox + RabbitMQ seam 作为平台侧不可变边界（B05/B07）；在 B08 采用独立进程或平台侧 `KnowledgeWeaverAdapter` 桥接（RabbitMQ ↔ KW 受控协议），避免把平台业务耦合进 KW 进程。
- **Owner**：联合决策（架构负责人：KnowSphere 平台端 + KnowledgeWeaver 负责人）。
- **B08 解锁验收条件**：书面确定传输方案（MQ 原生或 HTTP Bridge）、拓扑图、交换机/队列/路由键或 HTTP 基址、进程重启恢复语义及可运行的本地联调部署描述。

### 域 2：`KnowledgeBase` ↔ `corpus` / `source` / `source_version` / `generation` 映射
- **现状差距**：KnowSphere 以 `Organization -> Space -> KnowledgeBase -> Resource -> ResourceVersion` 建模；KnowledgeWeaver 以 `corpus_id -> source_id -> source_version_id -> generation_id` 建模，无 `KnowledgeBase` 实体。
- **精确问题**：
  1. 一个 KnowSphere `KnowledgeBase` 是否严格一对一映射一个 KnowledgeWeaver `corpus_id`？（多 KB 跨库检索在 KW 是否需多 `corpus_id` 查询或合并 corpus？）
  2. `corpus_id` 与 `source_id` 是由 KnowSphere 在外部映射表中生成后传入（UUIDv4），还是由 KnowledgeWeaver 创建后返回？
  3. KnowSphere 业务允许一次问答选择多个 `knowledgeBaseIds`（见 `POST /api/v1/tasks`），而 KW `QueryContext` 仅接受单个 `corpus_id`。跨多 KB 查询是由 KW 支持多 corpus，还是首期约束平台单次任务仅限单 KB？
- **KnowSphere 建议方案**：KnowSphere 保持自有 UUID 主键不共用对方主键；在 B08 新增外部映射表（`kb_external_corpus_map`、`resource_external_source_map`、`version_external_map`）；**强烈建议首期端到端仅支持单个 `knowledgeBaseId`（1 KB = 1 Corpus）** 或在平台侧明确拒绝跨多 KB 的外部调用直到 KW 支持多 corpus。
- **Owner**：联合决策（KnowSphere B08 Owner 建映射表，KW Owner 确认 corpus/source ID 归属与单/多 corpus 约束）。
- **B08 解锁验收条件**：书面冻结 1:1 或 N:M 映射基数、多 `knowledgeBaseIds` 行为规范以及新建/重命名/归档 KB 对 `corpus` 的映射生命周期。

### 域 3：受控文件访问边界（对象存储 vs 本机 `allowed_roots`）
- **现状差距**：KnowSphere 将上传文件存入私有 S3 兼容对象存储并禁止公开 URL 或暴露主机绝对路径；KnowledgeWeaver `PipelineService.ingest()` 强制校验 `Path(source.logical_uri).is_dir()` 位于配置的本地 `allowed_roots` 目录内。
- **精确问题**：
  1. KnowledgeWeaver 外部接口是否支持通过短时受控只读下载端点/临时签名流获取文件内容，还是必须由 Adapter 将受权资源版本物化到 KW 专属只读隔离挂载目录中？
  2. 若采用隔离工作区挂载/流式拉取，单文件与单次目录大小上限（KW 默认 `max_file_bytes=20MiB`, `max_files=500`，而 KnowSphere 文档建议上传上限 `100MiB`）如何对齐？
  3. 临时文件清理责任归谁？在文件读取完成后何时删除临时副本？
- **KnowSphere 建议方案**：绝不向 MQ 或外部接口发送 S3 `object_key`、永久 URL、存储密钥或 KnowSphere 主机物理路径。首选由 B08 受控文件通道提供短时作用域签名或一次性授权流（或由 Adapter 在受控临时沙箱目录按 `source_id` 投递并随即清理），并对齐文件大小上限。
- **Owner**：联合决策（安全与存储边界：KnowSphere B03/B08 Owner + KW Ingestion Owner）。
- **B08 解锁验收条件**：书面确定文件传输模式（短时受控读取端点 vs 隔离投递目录）、大小限制对齐表、路径穿越防护与临时副本清理 SLA。

### 域 4：资源导入、版本更新、强制重建与逻辑删除同步
- **现状差距**：KnowSphere 有 `ResourceVersion`（上传新版本）、`Resource` 归档与 `DELETE` 软删除；KW `ingest()` 对 `source` 整体构建新 `Generation`，`delete_source()` 置 `deleted_at` 并重新索引生成新 `Generation`，`collect_garbage()` 24 小时后清理未租约旧代次。
- **精确问题**：
  1. 当用户在 KnowSphere 上传同一个 `FILE` 资源的第 2 个版本时，KW 是否按同一 `source_id` 触发 `ingest()` 增量替换并生成新 `Generation`？
  2. 当 KnowSphere 对 `Resource` 执行归档（`ARCHIVED`）而非删除时，是否需要立即从 KW 活跃 `Generation` 中排除（视同逻辑删除并在解档时重导入），还是仅在查询过滤 `source_ids` 时排除？
  3. 当 KnowSphere 删除整个 `KnowledgeBase` 或 `Space` 时，KW 是否提供 `delete_corpus` 或等效彻底擦除接口，以及完成确认条件是什么（`active_generation` 移除 vs 物理删除）？
  4. 明确确认 `WEB_PAGE` 与远程 `GIT_REPOSITORY` 在首期不触发 KW 导入。
- **KnowSphere 建议方案**：仅对书面确认的文件类型（PDF、DOCX、Markdown，可选 Python 文件）同步至 KW；`WEB_PAGE` 与 `GIT_REPOSITORY` 保留 `NOT_SUPPORTED` / 仅平台登记。KB/资源删除先落平台状态与待同步意图，等待 KW 返回显式成功确认。
- **Owner**：KnowSphere B03/B08 Owner（触发与补偿）+ KW Storage/Pipeline Owner（删除与 GC 语义）。
- **B08 解锁验收条件**：书面冻结 upsert、archive/unarchive、soft-delete、hard-purge/GC 保留窗口及失败补偿状态机。

### 域 5：Query vs Investigate 产品能力对齐
- **现状差距**：KnowSphere 定义了 `QNA` 与 `INVESTIGATION` 两种业务 `Task.operation`；KW 同时拥有 `Retriever.retrieve()`（快速混合检索 `RetrievalResult`）与 `AgentService.investigate()`（多步预算受限调查 `Answer`）。
- **精确问题**：
  1. KnowSphere 首期端到端联调中，`QNA` 应映射至 `AgentService.investigate`（固定/规则轻量预算策略）还是仅映射 `Retriever.retrieve`？`INVESTIGATION` 是否映射 `AgentService.investigate`（完整 SEGR/LLM 策略）？
  2. 两者是统一走异步任务队列（`202 Accepted`），还是允许检索类同步返回？
  3. KW 的 `Budget`（`max_steps`, `max_tool_calls`, `max_llm_calls`, `max_total_tokens`）与 `PolicyKind` 由 KW 服务端配置默认档位，还是由平台按空间配额下发？
- **KnowSphere 建议方案**：`Task.operation`（`QNA`、`INVESTIGATION`）保留在 KnowSphere 业务层；**首期 B08 建议仅对接一种已确认的异步能力**（优先完整 `Answer` 流程的调查/问答），由 KW 按环境默认策略与受控预算档位执行，不向前端暴露算法策略参数（`segr`, `lambda_cost`, `stop_threshold`）。
- **Owner**：KnowSphere 产品/架构 Owner + KW Agent Owner。
- **B08 解锁验收条件**：书面指定首期映射关系（`QNA`/`INVESTIGATION` → KW 能力）、同步/异步模式、默认预算上限及超出预算的业务终态映射。

### 域 6：任务事件与进度反馈（SSE vs TraceCallback）
- **现状差距**：KnowSphere 前端订阅 SSE（`task.snapshot`、`task.status`、`task.progress`、`task.completed`、`task.failed`）；KW 当前无持久化进度事件出口，`IndexReport` 有 `accepted/running/succeeded/failed`，`AgentServiceImpl` 仅有内存级 `TraceCallback`。
- **精确问题**：
  1. KW 对外任务执行是否能发送/查询至少 4 个稳定生命周期事件：`accepted`、`running`、`succeeded`、`failed`？
  2. 若需要展示阶段提示（如“检索中 / 验证证据 / 生成答案”），KW 能否输出受控的脱敏阶段枚举而非内部算法决策细节？是否明确不提供进度百分比？
  3. 外部事件如何携带单调序号或唯一 `eventId`，以支撑 KnowSphere Inbox 去重与 `Last-Event-ID` 断线重连？
- **KnowSphere 建议方案**：在无可靠百分比协议前，`TaskProgressEventPayload.percent` 恒为 `null`（已在 `openapi-v1.yaml` 强制可空）；只根据经验证的外部状态变更推送 `task.status` / `task.completed` / `task.failed`；broker 发布成功仅标为 `DISPATCHED`，绝不提前显示 `RUNNING`。
- **Owner**：KnowSphere B05/B06/B08 Owner + KW Service/API Owner。
- **B08 解锁验收条件**：书面确认外部事件枚举、事件唯一 ID 规则、乱序/重复处理保证及禁止伪造百分比共识。

### 域 7：结果投影与证据引用解析（ResultReference vs Answer + KnowledgeStore）
- **现状差距**：KW `Answer` 包含 `status`（`answered | insufficient | conflicted`）、`claims`、`evidence_ids`、`relation_ids`、`unanswered`、`usage`；其中 `evidence_ids` 不含原文 quote 和位置，必须通过 `KnowledgeStore.get_evidence()` 获取 `Evidence(quote, locator, chunk_id)`，且受 `QueryLeaseRow` 有效期限制。
- **精确问题**：
  1. KW 任务完成时，是直接随完成结果内嵌精简后的引用展示列表（`label`, `excerpt`, `locatorHint`, `resourceId`, `versionId`），还是由 KnowSphere B08 Adapter 在租约到期前调用受保护的 `GET /v1/evidence` 解析并固化？
  2. `AnswerStatus.insufficient` 与 `conflicted` 在 KnowSphere 平台中应映射为任务 `SUCCEEDED`（配合 `statusDetail: INSUFFICIENT / CONFLICTED` 提示未回答项），还是 `FAILED`？
  3. 若保存证据摘要与文本片段，大小上限、保留周期以及用户删除源文件时对历史 `ResultReference` 摘要的擦除策略如何一致？
- **KnowSphere 建议方案**：KnowSphere 不复制 `Chunk`、`Evidence`、`Provenance`、`Relation` 图结构。由 B08 Adapter 在完成态落库前解析受控引用并投影为 `TaskResultProjection`（`summary`、`statusDetail`、`unansweredItems`、`references[]` 含脱敏 `displayLabel` / `excerptSummary` / `locatorHint` / `opaqueRef`），并在每次用户访问结果时复核空间权限。建议 `insufficient`/`conflicted` 映射为平台 `SUCCEEDED`（业务状态提示证据不足或冲突）。
- **Owner**：KnowSphere B05/B06/B08 Owner + KW Agent/Storage Owner。
- **B08 解锁验收条件**：书面冻结完成态结果投影 schema、证据引用解析时效（避免 `QueryLease` 过期失效）、大小上限与源删除联动策略。

### 域 8：错误模型、脱敏与重试 / DLQ 边界
- **现状差距**：KnowSphere 对前端暴露 11 个标准 HTTP 错误响应；KW 内部有 `ErrorEnvelope`（15 种 `ErrorCode` + `retryable` + 正则脱敏）。
- **精确问题**：
  1. KW 对外传输是否复用 `ErrorEnvelope`（`schema_version`, `code`, `message`, `request_id`, `retryable`, `details`）作为标准失败载荷？
  2. 15 种 `ErrorCode` 中哪些归为永久失败（如 `INVALID_INPUT`, `PATH_DENIED`, `UNSUPPORTED_FORMAT`, `MISSING_REFERENCE`, `GENERATION_CONFLICT`），哪些归为可有限重试瞬态错误（如 `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`, `INDEX_NOT_READY`）？
  3. 当发生 `BUDGET_EXHAUSTED` 或 `DEADLINE_EXCEEDED` 时，若已有部分答案或属于明确失败，对外是返回 `Answer` 还是 `ErrorEnvelope`？
  4. 涉及模型或路径细节的 `details` 字段在跨边界传递前由哪一方保证剥离内部堆栈/物理路径？
- **KnowSphere 建议方案**：KnowSphere B08 Adapter 映射外部错误码为平台用户可读错误类别，默认屏蔽 `details` 中任何内部路径、SQL 或 Provider 信息；永久错误不进自动重试直接终态或进 DLQ 人工排查。
- **Owner**：联合决策（KW Core/Errors Owner + KnowSphere B05/B07/B08 Owner）。
- **B08 解锁验收条件**：双方签署错误码 ↔ 重试分类 ↔ HTTP/SSE 平台错误映射表及敏感字段剥离测试用例。

### 域 9：幂等性、并发冲突、取消与超时
- **现状差距**：KW `ingest`/`delete_source` 支持 `(corpus_id, idempotency_key)` 幂等与 `request_hash` 冲突检测（`GENERATION_CONFLICT`），但 `investigate` 尚无持久化 `JobRow` 幂等键；取消仅限进程内信号。
- **精确问题**：
  1. `investigate` / 外部查询任务是否会增加外部 `commandId` / `idempotencyKey` 持久化去重表，其键唯一范围（`corpus_id + key` 还是全局 `commandId`）和保留 TTL 是多少？
  2. 同一 `corpus_id` 下若同时下发多次 `ingest` 或 `delete_source` 引发 CAS `GENERATION_CONFLICT`，KW 是否要求串行队列排队，还是直接返回可重试冲突？
  3. `deadline_utc` 由 KnowSphere 计算还是由 KW 设上限（最大允许多少秒）？超时后是否保证不产生迟到状态覆盖？
  4. KW 首期是否明确**不支持**远程取消进行中的调查任务？
- **KnowSphere 建议方案**：KnowSphere 将用户 REST `Idempotency-Key`（生成唯一 `taskId`）与 Outbox/Adapter `commandId` 分离；在 KW 明确支持远程取消协议前，KnowSphere 保持 `NOT_SUPPORTED`，不向前端暴露取消操作。
- **Owner**：KnowSphere B05/B08 Owner + KW Pipeline/Agent Owner。
- **B08 解锁验收条件**：冻结外部 `commandId` 去重作用域/TTL、并发 ingest 串行化或冲突重试规则、`deadline_utc` 上下限及明确取消能力声明。

### 域 10：租户 / 空间隔离与服务间鉴权（安全硬阻断）
- **现状差距**：KnowSphere 必须强制个人/团队空间隔离（`Space` + `Membership` RBAC）；KW `integration@27a92019` 全库表与 DTO 只有 `corpus_id`，没有任何租户/用户/空间字段，且 KW B08 文档明确声明“不加公网多租户”。
- **精确问题**：
  1. 跨进程访问 KW 服务时采用何种服务间认证（mTLS、HMAC 签名、内网静态/轮换 Bearer Service Token 还是 MQ 独立凭据）？
  2. 每次查询、调查或证据解析请求是否必须同时校验 `tenant_id` / `space_id` 与目标 `corpus_id` 的绑定关系，防止仅凭 UUID 越权访问其他空间 corpus（IDOR）？
  3. 向量库（Qdrant）与本地索引文件（`bm25.json` 等）按 `corpus_id/generation_id` 分区时，是否允许同一 KW 实例混跑多个团队空间，还是需部署层严格绑定与测试？
- **KnowSphere 建议方案**：**严格安全门禁**：在双向服务认证方案和跨空间越权/IDOR 隔离验证测试通过前，**严禁**将 KnowSphere 团队空间数据接入真实 KW；即使首期联调，也只允许使用合成/获准测试语料及显式绑定校验的测试租户。
- **Owner**：安全与架构负责人（KnowSphere B01/B08 + KW Owner）。
- **B08 解锁验收条件**：书面确认服务间鉴权机制、KW 侧或 Adapter 强制 `(spaceId/tenantId, corpusId)` 绑定校验逻辑，以及双边负向越权测试通过证据。

### 域 11：Schema 版本控制与向后兼容规则
- **现状差距**：KnowSphere 内部平台契约已版本化为 `openapi-v1.yaml`（`1.0.0-draft` / `KS-PLATFORM-API-v1.0-DRAFT`）；KW 内部 `SchemaModel` 有 `schema_version: 1` 且 `extra="forbid"`（极其严格，任何未声明的多余字段都会触发 `SCHEMA_INVALID`）。
- **精确问题**：
  1. 外部协议版本放于消息 envelope 的 `contractVersion` / `schemaVersion`，还是 HTTP URL `/v1` + Media-Type / Header？
  2. 鉴于 KW Pydantic 模型默认 `extra="forbid"`，双方是否约定独立于内部 `contracts.py` 的外部兼容策略（例如外部边界显式版本号、宽容读取或 N 与 N-1 双版本过渡窗）？
  3. 任一方升级字段时如何通知并跑双边契约测试夹具？
- **KnowSphere 建议方案**：**禁止**直接暴露 KW 内部 `SchemaModel`（`extra="forbid"` 会导致微小字段新增即破坏兼容）；外部 Wire Contract 必须独立建档置于 `contracts/knowledgeweaver/`（仅双方批准后写入），与 `contracts/platform/openapi-v1.yaml` 彻底解耦。
- **Owner**：联合契约管理者（KnowSphere B00/B08 + KW Models Owner）。
- **B08 解锁验收条件**：`contracts/knowledgeweaver/` 落地版本化外部 schema、兼容升级规则（N/N-1 策略）与双边校验测试集。

### 域 12：Trace / Correlation 与回调 / 大结果存储
- **现状差距**：KnowSphere 全链路使用 `requestId`、`traceId`、`correlationId`、`taskId`；KW `QueryContext` 仅接受 UUID 格式的 `request_id`，尚无外部 callback 认证与大结果外部交换机制。
- **精确问题**：
  1. KnowSphere `correlationId` / `taskId` / `traceId` 如何映射传入 KW（例如 `request_id` 放关联 UUID，还是在外部 envelope 单独保留 `traceId` / `correlationId` 用于结构化日志透传）？
  2. 若采用 HTTP callback 回送结果，如何签名防重放（HMAC + timestamp + nonce）？若采用 MQ 事件回送，大结果（超出 MQ 消息建议载荷上限，如 > 256 KiB）存放在哪一方、通过何种受控引用拉取、TTL 多久？
  3. 双方日志脱敏约定：确认双方日志均不记录原始提示词正文、文件正文或认证密钥，仅记录关联 ID 与错误类别。
- **KnowSphere 建议方案**：优先推荐由 MQ 事件回传轻量结果投影及受控不透明引用，避免 HTTP 公网 callback 暴露；若大结果需分片或按需拉取，由 Adapter 在授权期内读取一次并落入平台受控 `ResultReference` 视图。
- **Owner**：KnowSphere B05/B07/B08 Owner + KW Observability/API Owner。
- **B08 解锁验收条件**：冻结追踪 ID 映射表、日志脱敏条款、结果载荷大小上限与拉取/清理周期。

---

## 4. 平台可并行范围 vs 仅阻塞 B08 的边界

### 4.1 B01–B07 与 B09 可立即推进范围（不受 KW 阻塞）

1. **前后端统一契约（B00 → B01–B06）**：
   - 前后端严格且仅依赖 `contracts/platform/openapi-v1.yaml`（`KS-PLATFORM-API-v1.0-DRAFT`）和 `contracts/platform/fixtures/*.json`。
   - 所有接口返回 UUID ID、RFC 3339 UTC 时间、统一分页结构与 `ErrorResponse` 信封。
2. **业务与数据严格隔离（B01, B03, B05）**：
   - B01 实现 `User`、`Organization`、`Space`、`Membership` 服务端逐对象 RBAC。
   - B03 实现 `KnowledgeBase`、`Resource`、`ResourceVersion` 元数据管理与私有对象存储 Port（本地测试适配器），不实现网页抓取、Git clone 或知识解析；`Resource.agentSyncStatus` 对无需同步或待对齐资源明确标注 `NOT_APPLICABLE` / `SYNC_PENDING_CONTRACT`。
   - B05 实现 `Session`、`Task`、`TaskEvent`（支持 `Last-Event-ID` 与初始 `task.snapshot`）、`ResultReference`、Transactional Outbox/Inbox 与平台抽象接口 **`AgentPort`**，并提供明确标注为模拟模式的 **`FakeAgentPort`**。任务与 Result 上必须携带 `executionMode`（`FAKE_AGENT_MOCK` vs `EXTERNAL_ADAPTER`），防止将模拟结果误标为真实 KnowledgeWeaver 回答。
3. **通用 MQ 可靠传输缝（B07）**：
   - B07 在 Outbox/Inbox Port 上实现 RabbitMQ publisher confirm、有限退避重试、幂等收据、DLQ 与本地 fake consumer 契约测试。
   - 所有交换机、队列、路由键通过配置注入，**不得硬编码**任何虚构的 KnowledgeWeaver 路由或消息 schema；未配置外部目标时安全停用。
4. **平台 MVP 独立端到端验收（B09）**：
   - B09 通过 `FakeAgentPort` 完整验收 KnowSphere 平台端到端链路，并如实声明项目状态为 `PLATFORM_MVP_READY + KW_INTEGRATION_PENDING`。

### 4.2 仅阻塞 B08 的外部门禁（`BLOCKED_EXTERNAL`）

B08（`task/ks-b08-kw-adapter`）在 `TASK_LEDGER` 中保持 **`BLOCKED_EXTERNAL`**，不得进入 `READY`，除非以下 **5 项硬门槛全部具备书面与可验证证据**：
1. **双方书面确认外部契约（`CONFIRMED_BOTH`）**：在 `contracts/knowledgeweaver/` 下存在经 KnowSphere 与 KnowledgeWeaver 双方签署的版本化外部协议规范（含传输拓扑、命令/事件 schema、错误码映射、幂等与兼容窗口）。
2. **安全与租户隔离审查通过**：明确服务间鉴权方式与强制 `spaceId/tenantId ↔ corpusId` 边界检验，且跨空间越权负向测试方案通过审查。
3. **受控文件访问方案冻结**：明确对象存储与 KW 数据读取边界（无永久 URL、无主机绝对路径泄漏、大小与清理 SLA 对齐）。
4. **双边共享样例与契约测试就绪**：双方共用真实 JSON 样例通过校验，覆盖正常、幂等冲突、错误脱敏与超时场景。
5. **可达联调环境与回滚方案**：KnowledgeWeaver 对外可运行服务/适配入口可达（当前 KW B08 尚为 `PENDING`），且具备故障降级关闭开关（关闭 adapter 时 KnowSphere 元数据管理保持可用）与仅使用合成/获准测试语料的联调约束。

---

## 5. 决策记录（Decision Log）

| 决策项 | 状态 | 证据路径与核查时间 | 双方确认者 | 合同/兼容影响 | Owner | 复核/解锁条件 |
|---|---|---|---|---|---|---|
| DL-001：KnowSphere 平台 REST/SSE v1.0-draft 契约冻结为内部基线 | `PROPOSED_KS` | `contracts/platform/openapi-v1.yaml`, `docs/03-接口设计文档.md`（2026-11-22） | 仅 KS（B00 内部草案） | 释放 B01–B07、B09 并行开发；不绑定 KW | KS 架构/B00 | B00 评审整合后转 KS `CONFIRMED_INTERNAL` |
| DL-002：KW 内部 Python DTO/Protocol 不作为跨项目外部协议 | `CONFIRMED_INTERNAL` | KW `integration@27a92019`: `models/contracts.py`, `ports/__init__.py`（2026-11-22） | 仅 KW 内部确认 | 禁止 B05/B07 将 `InvestigationRequest`/`Answer` 等塞入平台 API 或硬编码为 MQ schema | KS B00 / B08 | B08 前由双方定义独立外部 wire contract |
| DL-003：外部传输方式（RabbitMQ vs 本地 FastAPI `/v1`） | `BLOCKED_EXTERNAL` | KW `pyproject.toml`, `docs/batches/B08.md`, KS `docs/07`（2026-11-22） | 未确认（无双方书面） | 阻塞 B08；B07 先做无默认值的可配置 MQ seam | KS + KW 负责人 | 双方书面确认 MQ 适配器或 HTTP Bridge 方案 |
| DL-004：`KnowledgeBase` ↔ `corpus_id` 外部映射表方案 | `DEFERRED_COMPAT` | KS `docs/06`, KW `storage/schema.py`（2026-11-22） | 仅 KS 建议 | KS 保持独立 UUID 主键；映射表延后至 B08 adapter 创建 | KS B08 | 双方书面确认 KB:corpus 基数与多 KB 策略 |
| DL-005：受控文件访问边界（S3 私有对象 vs 本地 `allowed_roots`） | `BLOCKED_EXTERNAL` | KW `storage/pipeline.py:137-143`, KS `docs/02` §5（2026-11-22） | 未确认 | 阻塞真实文件导入同步；B03 仅用本地私有对象 port | KS + KW 负责人 | 书面冻结受控读取/沙箱投递协议与大小限制 |
| DL-006：`WEB_PAGE` 抓取与远程 Git `clone` 同步至 KW | `NOT_SUPPORTED` | KW `contracts.py` (`SourceKind`), `ingestion/paths.py`（2026-11-22） | 核实不支持 | B03/B04 仅做登记元数据，不向 Agent 同步网页/Git | KS B03 / B04 | 若未来新增抓取需求须另行立项并 CR |
| DL-007：远程取消任务与百分比进度展示 | `NOT_SUPPORTED` | KW `agent/service.py`（仅进程内 `cancel_event`、`TraceCallback`）（2026-11-22） | 核实不支持 | B05/B06 不做取消按钮，SSE `percent` 固定 `null` | KS B05 / B06 | 除非 KW 外部协议明确提供持久化取消与量化阶段 |
| DL-008：团队空间多租户隔离与服务间认证 | `BLOCKED_EXTERNAL` | KW `storage/schema.py`（无 tenant/space 字段）, `docs/batches/B08.md`（2026-11-22） | 未确认且安全阻断 | **禁止**在隔离验证前将团队空间数据接入 KW | KS + KW 安全负责人 | 服务间认证与 `(spaceId, corpusId)` 强校验落地并测通 |
| DL-009：平台先行使用 `AgentPort` + `FakeAgentPort` 完成 B01–B07/B09 | `PROPOSED_KS` | KS `docs/development/BATCH_PLAN.md`, `D:\agent\KnowledgeWeaver\.kw\runtime\checkpoint.json`（2026-11-22） | 仅 KS | 解耦 KW B07.final Gold 评测与 B08 延后，使平台 MVP 可独立交付 | KS B05 / B09 | B05/B06/B09 须在 API 与 UI 显著区分 `FAKE_AGENT_MOCK` |
