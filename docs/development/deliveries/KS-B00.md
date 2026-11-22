# KnowSphere Batch 交付报告：KS-B00

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **项目实例（`PROJECT_INSTANCE_ID`）**：`87cbbe64-6e6f-4be8-aad3-0a22ad06460c`
- **节点（`NODE`）**：`B00`
- **Attempt ID**：`ks-b00-attempt-001`
- **Dispatch ID**：`e336d873-f952-4cc0-b64b-d3b2c99a922a`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b00-contract`
- **基线提交（`BASE_COMMIT`）**：`9eaf29dfdf143300d6371e0227d623ac70a100ad`
- **主契约交付提交**：`a5f04ec61a22991bce474744cfbfcf90720d8048`（包含 `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md` 与 `contracts/platform/**` 全部 10 个文件）
- **最终 `HEAD` 说明**：本交付报告作为独立后续提交写入 `task/ks-b00-contract` 分支；最终 `HEAD` SHA 在提交后由 `git rev-parse HEAD` 与回复 Orchestrator 的正式交付消息报告（不在同一提交内写入自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表本 Worker 提交完成等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批为 KnowSphere 首个 Batch（仅限契约、对齐矩阵、共享 Mock Fixtures、前端选型决策与交付报告，不编写 Spring Boot 或 React 业务代码）：
1. 核对 KnowSphere 既有立项文档（`README.md`、`docs/01`–`07`、`contracts/knowledgeweaver/README.md`、`docs/development/*`、`prompts/batches/*`）与 KnowledgeWeaver 独立仓库只读现状（`integration@27a92019fb545608f00604b34437da12b07f2666` 源码及 `D:\agent\KnowledgeWeaver\.kw\runtime\checkpoint.json` / `tasks.json`）。
2. 更新 `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md`：记录 `2026-11-22` 核查证据、6 类状态矩阵、12 个核心对齐域精确问题/方案/Owner/B08 解锁门槛，以及 B01–B07/B09 解耦边界。
3. 产出 KnowSphere 内部前后端平台契约 `contracts/platform/openapi-v1.yaml`（`KS-PLATFORM-API-v1.0-DRAFT`）。
4. 产出与 OpenAPI 严格匹配的共享 Mock Fixtures（`contracts/platform/fixtures/*.json` 及 `README.md`）。
5. 产出前端技术栈与 OpenAPI 类型生成决策 `contracts/platform/frontend-stack-decision.md`。
6. 严守跨项目隔离：未在 KnowledgeWeaver 写入、提交或切换分支，未复制其内部 `Document`/`Chunk`/`Embedding`/`Entity`/`Relation`/`Evidence Graph` 模型到平台契约，未对 `docs/01`–`07` 或中央台账做任何改动。

---

## 2. 变更文件清单与 SHA-256 校验值

以下全部文件严格位于 B00 `allowlist` 之内：

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 修改 | `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md` | `effd870b5cd52eec39f89d1a3834661a3f1f2b005627e7c9f72b326b4c6356a3` | 2026-11-22 KW 对齐矩阵、12 域问题/方案/Owner/门禁、Decision Log |
| 新增 | `contracts/platform/openapi-v1.yaml` | `040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3` | KnowSphere Platform API OpenAPI 3.0.3 规范（19 路径、29 操作、63 schema） |
| 新增 | `contracts/platform/frontend-stack-decision.md` | `6463ef97e4eb1a8397054644a289e977359497be5aee673381954f6cd8a83214` | React 19 + TypeScript + Vite + React Router + pnpm + openapi-typescript 决策 |
| 新增 | `contracts/platform/fixtures/README.md` | `37bc6947a01785894da6351631ff265664c3c4ab28843bd465e338ee84797630` | Mock Fixtures 索引、场景映射与固定 UUID 约定 |
| 新增 | `contracts/platform/fixtures/b01-b02-identity-spaces.json` | `d2fcfbd502fbd3656b2c6adcce0b061a48fb42bea8b8703320559b69d4e8c0eb` | `/me`、组织、个人/团队空间、成员列表/添加/调角色/移除、空空间列表 |
| 新增 | `contracts/platform/fixtures/b03-b04-kb-resources.json` | `c589245aa54d7e4920a8416faa0cf3c41c849964d6993519ad2e60285abdf7fb` | KB CRUD/归档、网页/Git 登记、文件上传/追加版本、资源归档/软删、版本列表 |
| 新增 | `contracts/platform/fixtures/b05-b06-sessions-tasks.json` | `f039d7128e6c9d14757c502c83edc58079bc0e5c58b273059a7b8a8e0d43a161` | Session、Task 受理（`202 QUEUED`）、`SUCCEEDED` 投影占位与 `FAILED` 快照（`FAKE_AGENT_MOCK`） |
| 新增 | `contracts/platform/fixtures/sse-task-events.json` | `d946529a2ea91685101b7efbe1f75a16511e83ba5a27f9d1fe5aaea7489e2f77` | SSE `task.snapshot` / `task.status` / `task.progress` (`percent: null`) / `task.completed` / `task.failed` 与 `Last-Event-ID` 续接序列 |
| 新增 | `contracts/platform/fixtures/error-responses.json` | `253d9bbccc7c89f93cff15d490bc0ceeddffb9c8336bd95e544ff80872dbdc7c` | 全量 11 类 HTTP 错误响应（`400`/`401`/`403`/`404`/`409` 含幂等冲突/`413`/`415`/`422`/`429`/`500`/`503`） |
| 新增 | `contracts/platform/fixtures/pagination-and-empty-states.json` | `d59dbac9a09a9d64fc253631b32269c7158b756ebf458528220e3008d8459a9e` | 分页边界（第 1 页、第 2 页、超尾页）与空态（`items: [], total: 0`） |
| 新增 | `docs/development/deliveries/KS-B00.md` | 本次提交生成 | B00 正式交付报告 |

---

## 3. 契约版本与哈希

- **平台 API 契约标签（`x-contract-label`）**：`KS-PLATFORM-API-v1.0-DRAFT`
- **OpenAPI 规范版本**：`openapi: 3.0.3` / `info.title: KnowSphere Platform API` / `info.version: 1.0.0-draft`
- **`contracts/platform/openapi-v1.yaml` SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
- **KnowledgeWeaver 外部契约状态**：`NONE / TBD`（无任何双方书面协议；`docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md` 矩阵中无 `CONFIRMED_BOTH` 项）。

---

## 4. 关键实施说明

### 4.1 KnowledgeWeaver 只读核查核心事实（2026-11-22）
- KnowledgeWeaver `integration@27a92019fb545608f00604b34437da12b07f2666` 已完成 B06 与 B07 代码集成，但 `D:\agent\KnowledgeWeaver\.kw\runtime\checkpoint.json`（`observed_at_utc: 2026-11-22T10:58:19.6004876+00:00`, `project.status: WAITING_EXTERNAL`）与 `tasks.json`（`revision: 308`, `project_status: WAITING_RUNNING`）表明 `B07.final` 因官方 111 轮评测输入 `HQ-B07-GOLD-INPUTS-20261121-01` 仍为 `BLOCKED`，`B08` 仍为 `PENDING / NOT_STARTED`。
- 源码中**不存在** `src/knowledge_weaver/api/` 模块、**不存在** RabbitMQ/AMQP 依赖，且存储表仅按 `corpus_id` 建模，无 `tenant_id`/`space_id`/`user_id` 隔离字段；其 B08 计划明确排除容器化与公网多租户，远程取消仅限进程内信号。
- 由此确定 KnowSphere B01–B07 与 B09 可通过 `AgentPort` / `FakeAgentPort` 与可配置 MQ seam 推进，不等待 KW 外部协议或 Gold 评测；唯有 B08 保持 `BLOCKED_EXTERNAL`。

### 4.2 OpenAPI (`contracts/platform/openapi-v1.yaml`) 对齐调整与工程细节
- 在 `docs/03-接口设计文档.md` 所列 19 条路径基础上，依据 B00 与 B06 要求为 `/api/v1/sessions` 与 `/api/v1/tasks` 补齐了 `GET` 分页列表查询操作（连同 `POST` 共 29 个唯一 `operationId`）。
- 统一采用 UUID 主键与 RFC 3339 UTC 时间戳，修正 `docs/03` 中示例短 ID（如 `spc_7f2c`）为标准 UUID 格式以保证前后端零歧义。
- 为满足 B05/B06/B09 对模拟模式的显著区分要求，`Task` 与 SSE 事件载荷包含必填 `executionMode`（`FAKE_AGENT_MOCK | UNBOUND | KNOWLEDGEWEAVER`），`TaskProgressEventPayload.percent` 为可空整数且明确规定未获外部契约前恒为 `null`。
- `ResourceVersion` 明确剥离私有 `objectKey` 与主机绝对路径；`Resource.agentSyncStatus` 明确区分 `NOT_APPLICABLE`（网页/Git 登记）与 `SYNC_PENDING_CONTRACT`（文件资源等待 B08 同步协议）。
- 遵循 OpenAPI 3.0.3 严格规范，所有可空对象引用均采用 `nullable: true` + `allOf: [{ $ref: ... }]` 写法，无任何 `$ref` 伴随 sibling 关键字冲突。

### 4.3 前端技术栈决策摘要
- 锁定 `Node v24.10.0` + `pnpm 12.4.1` + `React 19` + `TypeScript 5.8 (strict)` + `Vite 6` + `React Router 7` + `openapi-typescript` + `openapi-fetch` + `Vitest/Testing Library`。
- 严禁手写平行 DTO；规定 B02/B04/B06 必须由 `contracts/platform/openapi-v1.yaml` 自动生成 `src/api/generated/schema.d.ts`，并用基于 `fetch` 的 SSE 客户端解决浏览器原生 `EventSource` 无法携带 `Authorization` / `Last-Event-ID` 头的问题。

---

## 5. 测试与验证记录（工具可用性、命令、退出码与日志 Hash）

### 5.1 本机环境与第三方验证器可用性实测（如实记录）
- **可用工具**：`node v24.10.0`、`pnpm 12.4.1`、`git version 2.51.0.windows.1`。
- **缺失/不可用验证器（未擅自联网安装）**：
  - `python.exe` / `python3.exe`（Windows Store stub `AppExecutionAlias` 返回 `The file cannot be accessed by the system`，不可用）。
  - `pyyaml`、`openapi-spec-validator`、`redocly`、`spectral`、`ajv`、`openapi-typescript`、`@apidevtools/swagger-parser` 均未在本地预装（检查返回 `NOT_INSTALLED`）。
  - 按项目约束，B00 未执行任何联网 `npm/pnpm/pip install`；已将上述缺失项如实记录，并在本地用 Node.js v24 编写确定性 YAML 1.2 解析器 + OpenAPI 3.0.3 结构/引用校验器 + JSON Fixture Schema 校验器完成全面离线验证。

### 5.2 可重现验证命令、退出码与结果

| 检查项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 合同与 Fixture 全量校验 | `node "C:\Users\lenovo\.gemini\antigravity\brain\a3ae3bc1-bed5-4102-b78f-d8bb568caf02\scratch\validate_b00.mjs" "<worktree>"` | `0` | 解析 `openapi-v1.yaml`（19 路径、63 schema）；399 个 `$ref` 全解析且 0 sibling 违规；29 个必需操作与 `operationId` 唯一；全部 6 份 JSON fixture（11+10+6+12+7 场景 + 9 SSE 帧）全部通过 schema/UUID/UTC/枚举/必填字段校验；0 KW 内部 DTO 泄漏；7 个 Markdown 相对链接无死链。 |
| 空白与冲突检查 | `git diff --check 9eaf29dfdf143300d6371e0227d623ac70a100ad..HEAD` | `0` | 无冲突标记或行尾异常空白（0 错误）。 |
| OpenAPI SHA-256 核对 | `Get-FileHash -Algorithm SHA256 "contracts/platform/openapi-v1.yaml"` | `0` | `040464B1C0B8BA635DB667993354E528052C389047559E61FC89EA720D95F1D3`。 |
| 密钥/敏感模式扫描 | PowerShell `Select-String` 扫描全部 B00 产物中的私钥/Token 前缀 | `0` | `SECRET_SCAN_CLEAN=0_HITS`。 |

- **验证日志文件路径**：`C:\Users\lenovo\.gemini\antigravity\brain\a3ae3bc1-bed5-4102-b78f-d8bb568caf02\scratch\b00-validation.log`（工作区外临时留证，不污染仓库）
- **验证日志 SHA-256**：`0565fc46172876fdf7e1d0dc3fef0051355534497f84d8a17feba5991fe36b3e`

**后续环境补充检查建议**（一旦授权联网或接入已有工具容器时可运行）：
```bash
pnpm dlx @redocly/cli lint contracts/platform/openapi-v1.yaml
pnpm dlx openapi-typescript contracts/platform/openapi-v1.yaml -o /tmp/schema.d.ts
```

---

## 6. 未决事项、下游影响与 B08 阻塞条件

### 6.1 下游批次（B01–B07, B09）影响说明
- **B01 / B03 / B05（后端）**：严格按 `contracts/platform/openapi-v1.yaml`（SHA-256 `040464b1...`）实现控制器、错误信封与 SSE。B05 落地 `AgentPort` 与显式标注 `FAKE_AGENT_MOCK` 的 `FakeAgentPort`；不得定义 KW 路由或消息 schema。
- **B02 / B04 / B06（前端）**：遵循 `contracts/platform/frontend-stack-decision.md`，使用 `openapi-typescript` 从 `openapi-v1.yaml` 生成类型并直接加载 `contracts/platform/fixtures/*.json` 做 Mock。注意在离线环境启动 B02 前需确认 pnpm 缓存或获批依赖安装窗口。
- **B07（RabbitMQ Seam）**：仅实现可配置连接/交换机/队列/路由的可靠性框架，严禁硬编码 KW 路由或载荷 schema。
- **变更控制**：下游如发现 `openapi-v1.yaml` 需增改字段或端点，必须先提交 Change Request 经批准后变更，不得私自偏离契约。

### 6.2 仅阻塞 B08 的外部硬门槛（`BLOCKED_EXTERNAL`）
B08 在全部以下 5 项条件达成书面与可测试证据前不得解除阻塞：
1. 双方签署版本化的 KnowledgeWeaver 外部协议（落于 `contracts/knowledgeweaver/`），冻结传输拓扑（RabbitMQ vs HTTP Bridge）、命令/事件 schema、版本策略与错误映射。
2. 明确服务间认证方式及强校验的 `(spaceId/tenantId, corpusId)` 多租户隔离方案，并通过负向越权测试。
3. 冻结受控文件访问方式（短时受控读取端点 vs 隔离投递目录）与大小/清理 SLA。
4. 明确 `KnowledgeBase` ↔ `corpus_id` 映射基数及 `QNA`/`INVESTIGATION` 首期对接能力。
5. KnowledgeWeaver B08 对外可运行联调环境可达，且具备使用合成/获准测试语料的联调与关闭降级回滚预案。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`9eaf29dfdf143300d6371e0227d623ac70a100ad`
- **主契约交付提交**：`a5f04ec61a22991bce474744cfbfcf90720d8048`
- **任务分支**：`task/ks-b00-contract`
- **回滚依据**：B00 仅在独立分支 `task/ks-b00-contract` 修改了 `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md`、`contracts/platform/**` 与 `docs/development/deliveries/KS-B00.md`，未触及 `integration` 或 `main`。若需丢弃候选集成，Orchestrator 只需保留 `integration` 原指针 `9eaf29dfdf143300d6371e0227d623ac70a100ad` 而不执行 CAS 推进；若已集成后发现问题，可针对本交付提交执行受审查的 `git revert` 而不强退历史。
