# KnowSphere Batch 交付报告：KS-B09

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **节点（`NODE`）**：`B09`（平台端到端验收与本地交付准备）
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b09-e2e`
- **基线提交（`BASE_COMMIT`）**：`9b78b2c77cd5544c9c848c5109a00f9efd1ebdad`（已集成 B00 + B01 + B02 + B03 + B04 + B05 + B06 + B07）
- **最终 `HEAD` 说明**：真实提交 `HEAD` SHA 在 `git commit` 后通过 `git rev-parse HEAD` 核实，并随正式交付消息向 Orchestrator 报告（不在同一提交内自引用自身 SHA）。
- **平台验收声明**：**`PLATFORM_MVP_READY + KW_INTEGRATION_PENDING`**（B08 `KnowledgeWeaver Adapter` 仍处于 `BLOCKED_EXTERNAL` / 契约 `NONE/TBD`，默认使用 `FakeAgentPort` 并显著标注 `FAKE_AGENT_MOCK` / `isMockResult=true` / `MOCK_PLACEHOLDER`；**未**宣称已接入真实 KnowledgeWeaver）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表本 Worker 提交完成等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批（B09）完成 KnowSphere 平台级端到端验证、本地 Docker Compose 可复现部署配置、运维与备份恢复文档，以及真实 Spring Boot + PostgreSQL 16.16 实库/重启/恢复与前端 Live 契约验收：
1. **本地 Compose 与反代/配置资产**：
   - 新增 `.env.example`（仅含非敏感本地开发占位符，零密钥）、`compose.yaml`（`postgres:16.16-bookworm`、`rabbitmq:3.13-management-alpine`、`backend`、`frontend`）、`deploy/backend.Dockerfile`、`deploy/frontend.Dockerfile`、`deploy/nginx.conf`（对 `/api/` 关闭 `proxy_buffering` 以保障 SSE 实时流，放行 110 MiB 上传体积）。
   - 更新 `backend/src/main/resources/application-local.yml`（增加 `[req=%X{requestId:-none} trc=%X{traceId:-none}]` 控制台日志格式、`management.endpoint.health.probes.enabled=true`、`show-details=always`、`DispatcherServlet: DEBUG` 请求追踪以及 `knowsphere.agent.*` 环境变量绑定）。
   - 新增 `scripts/verify-local-platform.ps1` 与 `scripts/backup-restore-local.ps1`（支持 Compose `pg_dump`/`pg_restore` + 存储卷归档与本地目录快照，附带 `MANIFEST.sha256` 校验）。
2. **真实 HTTP E2E 暴露并修复的两处跨边界运行时缺陷**：
   - `SecurityConfig.java`：在 `authorizeHttpRequests` 增加 `.dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()`，修复 Spring Security 6 无状态模式下 `SseEmitter` 终态立即完成触发 Tomcat `DispatcherType.ASYNC` 派发时抛 `AuthorizationDeniedException` 导致分块 SSE 流中断的缺陷（`REQUEST` 派发依然严格受 `anyRequest().authenticated()` 保护）。
   - `FakeAgentPort.java`：将 `autoSimulateOnCreate=true` 时的 `simulateFullSuccessLifecycle` 调度改为在事务 `afterCommit` 后经 `CompletableFuture.runAsync` 在无残留线程绑定 `EntityManager` 的工作线程异步执行并记录异常日志，确保 `POST /api/v1/tasks` 按 OpenAPI 立即返回 `202 QUEUED` 且随后完整流转 `DISPATCHED -> RUNNING -> SUCCEEDED`。
3. **后端全链路 E2E 与可观测性/恢复测试**：
   - `B09PlatformEndToEndIntegrationTest.java`（`@SpringBootTest(RANDOM_PORT)` + `java.net.http.HttpClient` + `TestRestTemplate`）：覆盖 Flyway V1–V3、Actuator `/actuator/health` 与 `/actuator/health/messaging`、5 角色 RBAC 矩阵与跨空间 `404` IDOR 隔离、KB 幂等与 `409` 冲突、`.pdf` (`v1 -> v2`) 与 `.md` 上传、网页/Git 登记（`NOT_APPLICABLE`）、软删除与归档 `422` 守卫、Task+Outbox 原子提交 -> `OutboxRelayService` ACK -> `DISPATCHED` -> `FakeAgentPort` + `AgentEventConsumer` & `InboxService` -> `TaskResult`（`FAKE_AGENT_MOCK` / `isMockResult=true` / `MOCK_PLACEHOLDER` / `NONE/TBD`）、`ResultReference` 复核授权及移除成员立即 `404` 失效、真实 HTTP SSE 初始快照 + `Last-Event-ID` 续接 + 终态不可变保护。
   - `B09ObservabilityAndRecoveryTest.java`：覆盖 MQ 宕机（`UNROUTABLE`/`NACK`）有界重试 -> `DEAD_LETTERED` -> `/actuator/health/messaging` 积压暴露 -> `OutboxDeadLetterReplayService` 审计重放恢复至 `SUCCEEDED`；应用重启 + 数据库/对象存储备份恢复往返校验；全链路 `X-Request-Id`/`X-Trace-Id` 贯通及日志/Outbox 严格脱敏（文件内容、问题正文、URL 凭据、`objectKey` 零泄漏）。
4. **前端 Live 契约与运维文档**：
   - `frontend/src/__tests__/B09LiveBackendContract.test.ts`：验证 `createFetchAdapter({ mode: 'live' })`、`PlatformApi`、`multipart/form-data` 上传与 `runTaskEventStream` 对齐真实 B05/B09 JSON/SSE 载荷与 `404` 错误信封。
   - 新增运维文档 `docs/operations/LOCAL_DEVELOPMENT.md`、`docs/operations/OPERATIONS_RUNBOOK.md` 与 `docs/operations/BACKUP_AND_RESTORE.md` 并更新 `README.md`，覆盖本地 Compose 拓扑、环境变量、健康/积压/DLQ 告警阈值、故障恢复及数据库/存储一致性备份恢复步骤。
5. **严格隔离边界**：
   - 未修改 `D:\agent\KnowledgeWeaver`、未修改 `contracts/platform/openapi-v1.yaml`、未修改中央运行账本、未引入任何云资源或外部付费调用。

---

## 2. 变更文件清单与 SHA-256 校验值

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 修改 | `README.md` | `1120308b4fa40dedb6262c1047699c5903d5ffaebab5558833b8e443db7b2303` | 补充当前项目状态 `PLATFORM_MVP_READY + KW_INTEGRATION_PENDING` 与本地/运维文档入口 |
| 新增 | `.env.example` | `fdc468e5a456f1aa80fe6552e56c73daf4f0b54a2345551db464b88f58b31d82` | 非敏感本地 Compose 环境变量占位模板 |
| 新增 | `compose.yaml` | `6e38e5b929623a5381ce698af25996d66dc1b569af3535d5c766d27aed9ef532` | PostgreSQL 16.16、RabbitMQ 3.13、Spring Boot Backend、Nginx Frontend 编排 |
| 新增 | `deploy/backend.Dockerfile` | `f880b13d69cdf6d82e1f0e7b87ca1e33fef8f56ba4b51dfe6957fa4da28ef721` | 后端多阶段非 root 镜像构建文件 |
| 新增 | `deploy/frontend.Dockerfile` | `1f3c85c42a1e1aa0aebe9f0e1701c88b3393216e492c00147082d599e2fb2116` | 前端 `openapi:check` + Vite 生产构建 + Nginx 镜像构建文件 |
| 新增 | `deploy/nginx.conf` | `5ba6ae277219b22bb962c11d88b600047886af08198bf40a62db81b53bda8370` | SPA 路由回退、110m 上传上限与禁用缓冲的 `/api/` SSE 反向代理配置 |
| 新增 | `scripts/verify-local-platform.ps1` | `c5521eb332371f5f2237aa24be0d0a07f0b15a8db777c56b41ae1fe5ec1ca7b8` | 本地工具链、Compose 语法校验、备份恢复烟雾测试与在线健康探测脚本 |
| 新增 | `scripts/backup-restore-local.ps1` | `affb65d44b0aaca7e2ce1d2076f5c7d37ee317dc029cb8a0c64c3acbb923cf3a` | Compose (`pg_dump -Fc -f` + `docker compose cp` + `postgres:16.16-bookworm` 卷归档) / 本地目录备份恢复与 SHA-256 清单校验脚本 |
| 修改 | `backend/src/main/resources/application-local.yml` | `6b2c2a77e6f16d320fbdfac09cf189a43fec62fcee62a2332ed8a9a3278a3a75` | 启用 MDC 关联日志格式、`health` probes 详情与 `knowsphere.agent` 环境变量绑定 |
| 修改 | `backend/src/main/java/com/knowsphere/identity/SecurityConfig.java` | `c9ce6d6c6e90bab02b5a5f5cd46c07416630171402d3b9f86d79b3c54107a216` | 放行 `DispatcherType.ASYNC` 以支持无状态模式下的 `SseEmitter` 异步完成派发 |
| 修改 | `backend/src/main/java/com/knowsphere/agent/FakeAgentPort.java` | `04722fb7776d4698d83daea7e7d1b4d887cae2c2ece862c92de5d1e17e920bf3` | `autoSimulateOnCreate=true` 时在提交后异步执行模拟生命周期避免事务上下文冲突 |
| 新增 | `backend/src/test/java/com/knowsphere/B09PlatformEndToEndIntegrationTest.java` | `9580987526678d51a2bf70da13be5f84a0e60ecdf4b2600206fd0119e7214d2a` | 平台 HTTP/SSE/RBAC/上传/Outbox/Inbox/FakeAgent/ResultReference 全链路 E2E 测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B09ObservabilityAndRecoveryTest.java` | `b8a338d76882602977e774bfaefcd39b7dbaef4714c99a30c84cee1e606eb0da` | MQ 宕机 DLQ 审计重放、应用重启与备份恢复、全链路日志关联与脱敏测试 |
| 新增 | `frontend/src/__tests__/B09LiveBackendContract.test.ts` | `d049c8e1a203e971ffdcfcf7c5ac9582b431dd8cdb4e1c58e9f0f35cbade672e` | 前端 `live` 模式适配器、multipart、SSE 与后端错误信封契约测试 |
| 新增 | `docs/operations/LOCAL_DEVELOPMENT.md` | `d32f7d1e2fe27d9e3ea2ebaca927d32204c43d8c264ba076b8e6e00cbdd56837` | 本地开发、Compose 拓扑与环境变量说明 |
| 新增 | `docs/operations/OPERATIONS_RUNBOOK.md` | `884c8e6cd3e6e7289f7ce3255e19a91d9f5e760d77c950887a5cba8a866e79df` | 健康监控、告警阈值、日志脱敏与常见故障恢复手册 |
| 新增 | `docs/operations/BACKUP_AND_RESTORE.md` | `b9ad7c88416267842642072faea13d92ceb5c3c39131b07aa47218733035ba6f` | 数据库与私有对象存储一致性备份及恢复流程 |
| 新增 | `docs/development/deliveries/KS-B09.md` | 本次提交生成 | B09 正式交付报告 |

---

## 3. OpenAPI / 契约版本与哈希

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`（未修改）
- **OpenAPI 路径**：`contracts/platform/openapi-v1.yaml`
- **OpenAPI Canonical LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（`B08` 保持 `BLOCKED_EXTERNAL`，无任何真实 KnowledgeWeaver 调用或协议假定）

---

## 4. 门禁验收矩阵（如实记录环境、命令、退出码与运行限制）

| 门禁项 | 环境 | 执行命令 | 退出码 | 状态 | 结果摘要 |
|---|---|---|---|---|---|
| 1. 后端全量 Maven 构建与测试 | JDK `21.0.8+12-LTS`, Maven `3.9.15`, H2 PostgreSQL 模式 + `RANDOM_PORT` 内嵌 Tomcat | `mvn -f C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b09\backend\pom.xml -B clean package` | `0` | **`PASSED`** | **`Tests run: 43, Failures: 0, Errors: 0, Skipped: 0` (`BUILD SUCCESS`)**：含 B01/B03/B05/B07 全部 39 项回归 + B09 新增 4 项（`B09PlatformEndToEndIntegrationTest` 1 项、`B09ObservabilityAndRecoveryTest` 3 项）。 |
| 2. 真实 PostgreSQL 16.16 全链路与备份恢复 | 本地已缓存镜像 `postgres@sha256:f45d631d...`（`--pull=never`，零联网拉取）+ Spring Boot 可执行 JAR (`local` profile, `KNOWSPHERE_AGENT_AUTO_SIMULATE=true`) + Node `v24.10.0` `fetch` | `docker run --rm --pull=never ...` + `java -jar ...` + `node b09-pg-live-smoke.mjs` + `pg_dump`/`pg_restore` | `0` | **`PASSED`** | 实库验证 Flyway `V1+V2+V3` 初始化、`/actuator/health` 与 `/actuator/health/messaging` `UP`、个人空间/KB/PDF 上传/Session/Task(`202 QUEUED` -> `FAKE_AGENT_MOCK` 异步完成 `SUCCEEDED`)/SSE 实时流/跨租户 `404`；`pg_dump -Fc` + `tar -czf` 备份 -> 清库删文件 -> `pg_restore` + `tar -xzf` -> 重启 JAR 完整恢复并验通。 |
| 3. Compose 配置离线校验与备份恢复烟雾测试 | Docker `29.9.3`, Docker Compose `v5.7.0`, PowerShell 5.1 | `powershell -ExecutionPolicy Bypass -File scripts/verify-local-platform.ps1 -RunBackupRestoreSmoke` 与 `docker compose --env-file .env.example -f compose.yaml config -q` | `0` | **`PASSED`** | `compose.yaml` + `.env.example` 语法校验零错误通过；已验证 `pg_dump -Fc -f` + `docker compose cp` 与复用 `postgres:16.16-bookworm` 卷归档（无 PowerShell 二进制重定向损坏、无未声明 `alpine` 镜像）；目录模式空目录与非空存储+DB 备份/擦除/恢复/SHA-256 校验均通过。 |
| 4. 前端离线锁定、契约、单测与构建 | Node `v24.10.0`, pnpm `12.4.1`, Vitest `3.2.7`, Vite `6.4.6` | `pnpm --dir frontend install --frozen-lockfile --offline` -> `openapi:check` -> `typecheck` -> `fixtures:check` -> `test` -> `build` | `0` | **`PASSED`** | **10 个测试文件、45 个测试用例全部通过（0 失败、0 跳过）**；含新增 `B09LiveBackendContract.test.ts`；`vite build` 成功。 |
| 5. OpenAPI 哈希、密钥扫描与格式检查 | PowerShell / Git `2.51.0` | LF SHA-256 校验 + 敏感正则扫描 + `git -c core.safecrlf=false diff --check` | `0` | **`PASSED`** | OpenAPI LF SHA-256 与基线完全一致（`040464b1...`）；`SECRET_SCAN_HITS=0`；`diff --check` 0 错误。 |
| 6. 容器化镜像全栈运行与真实 RabbitMQ 实测 | 缺少本地缓存镜像（`rabbitmq:3.13-management-alpine`、`maven:3.9.11-eclipse-temurin-21`、`eclipse-temurin:21-jre-alpine`、`node:24-alpine`、`nginx:1.27-alpine`），且未经授权禁止联网拉取镜像；宿主机 `5672` 端口无 RabbitMQ 监听 | 需在具备镜像拉取权限或内网镜像仓库的环境运行：`docker compose --env-file .env -f compose.yaml up -d --build` | N/A | **`NOT_RUN_MISSING_RUNTIME`** | 按规范诚实记录未实机启动容器化 Nginx/RabbitMQ 全栈（不以 `skipped` 冒充通过）；RabbitMQ seam 行为已由 B07/B09 进程内 FakeBroker & Consumer 测试覆盖。 |
| 7. KnowledgeWeaver 真实外部联调（B08） | `B08` 状态为 `BLOCKED_EXTERNAL`（`NONE/TBD`） | N/A | N/A | **`NOT_RUN_BLOCKED_EXTERNAL`** | 默认按 `FakeAgentPort` 完成平台 MVP 验收；严禁在 B08 5 项门槛闭合前宣称已集成 KnowledgeWeaver。 |

### 验证日志与产物 SHA-256
- **后端 Maven 测试与打包日志**：`C:\Users\lenovo\.gemini\antigravity\brain\a534dac5-b4b7-44ee-bc62-6f02a8570d93\scratch\b09-mvn-test.log`
  - **SHA-256**：`3b328ba326bf6b9baa2dc96abbd5d3e9e1bc5a824dce4625b72d41b13daf6faa`
- **综合验证日志（Compose 校验 + 前端全套检查 + OpenAPI 校验 + 密钥扫描 + `diff --check`）**：`C:\Users\lenovo\.gemini\antigravity\brain\a534dac5-b4b7-44ee-bc62-6f02a8570d93\scratch\b09-validation.log`
  - **SHA-256**：`a76218181ba9cf6fc0c1937836f6f6d842b470168d963e87ccbf5a97c5eb346c`
- **Repair Attempt #1 复验日志（`verify-local-platform.ps1 -RunBackupRestoreSmoke` + Compose 语法 + OpenAPI 校验 + `diff --check`）**：`C:\Users\lenovo\.gemini\antigravity\brain\a534dac5-b4b7-44ee-bc62-6f02a8570d93\scratch\b09-repair-validation.log`
  - **SHA-256**：`b14e69eea0eec79a67e972fb89e6e276bce28cdc522b8971debe0734f1115569`
- **真实 PostgreSQL 16.16 E2E 与 `pg_dump`/`pg_restore` 实测日志**：`C:\Users\lenovo\.gemini\antigravity\brain\a534dac5-b4b7-44ee-bc62-6f02a8570d93\.system_generated\tasks\task-240.log`
  - **SHA-256**：`9a944c5f5c0237476d2eb5fefd2b03536f74ea7a8ff86f4299f3fbbba5f01490`

### Repair Attempt #1 修复摘要（针对独立审查 `1c48743b`）
1. **[MAJOR-1] `scripts/backup-restore-local.ps1` 修复与烟雾验证**：
   - 修复 Compose 模式 `pg_dump -Fc` 在 PowerShell 5.1 下使用 `>` 重定向导致二进制转储损坏的问题，改为容器内 `pg_dump -U ... -Fc -f /tmp/knowsphere.pg.dump` + `docker compose cp` 及恢复阶段 `docker compose cp` + 容器内 `pg_restore`（并清理容器内临时转储文件）。
   - 移除未在 `compose.yaml` 声明的 `alpine:3.20` 镜像依赖，改为复用 `compose.yaml` 已声明的 `postgres:16.16-bookworm` 镜像配合 `--pull=never` 完成存储卷归档与恢复。
   - 修复 PowerShell 5.1 `param(...)` 中 `$PSScriptRoot` 为空导致默认 `$ComposeFile` 解析报错的问题，以及 `-Mode directory` 备份空存储/空数据库目录时 `Copy-Item *` 报错问题；在 `scripts/verify-local-platform.ps1` 新增 `-RunBackupRestoreSmoke` 验证空目录与非空目录备份/擦除/恢复及清单校验。
2. **[MINOR-2] `docs/development/deliveries/KS-B09.md` 格式修复**：清理第 1 节第 4 项中的残留表格行，改为规范项目符号说明，并同步最新脚本及复验日志 SHA-256。

---

## 5. 未决事项与后续接续条件

1. **KnowledgeWeaver 集成（`KW_INTEGRATION_PENDING`）**：B08 仍处于 `BLOCKED_EXTERNAL`，须待 `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md` 全部 5 项外部硬门槛达成书面确认后方可派发。
2. **容器全栈与真实 RabbitMQ 实测**：一旦进入允许拉取基础镜像（或已有镜像缓存）的 CI / 本地环境，运行 `docker compose --env-file .env -f compose.yaml up -d --build` 并执行 `scripts/verify-local-platform.ps1 -BaseUrl http://127.0.0.1:3000` 与 `scripts/backup-restore-local.ps1` 完成容器级全栈烟雾验证。
3. **生产认证适配器**：`ExternalAuthenticator`（OIDC / 会话认证）按 B01 设计保留为端口占位，`prod` profile 默认拒绝所有 API 访问直至接入真实 IdP。

---

## 6. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`9b78b2c77cd5544c9c848c5109a00f9efd1ebdad`
- **任务分支**：`task/ks-b09-e2e`
- **回滚依据**：B09 全部修改均位于独立分支 `task/ks-b09-e2e`，未触及 `integration` 或 `main`。若候选集成未通过，Orchestrator 可直接保留原 `integration` SHA `9b78b2c77cd5544c9c848c5109a00f9efd1ebdad`；若已集成后需回滚，可执行受审查的 `git revert`。
