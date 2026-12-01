# KnowSphere Local Development & Compose Guide

- **Platform Contract Baseline**: `KS-PLATFORM-API-v1.0-DRAFT` (`contracts/platform/openapi-v1.yaml`)
- **Platform Status**: `PLATFORM_MVP_READY + KW_JOINT_VERIFIED`（2026-12-01 独立验收 4/4 全绿，`run_tag = 28ef0dde`）
- **KnowledgeWeaver External Contract**: `kw-external-v1` (`CONFIRMED_BOTH`，见 `contracts/knowledgeweaver/kw-external-v1.md`)；未接入外部 Agent 时仍支持 `FakeAgentPort`（显式标注 `FAKE_AGENT_MOCK`）独立运行

## 1. Local Architecture & Ports

| Component | Port (Localhost) | Notes |
|---|---|---|
| Frontend SPA + Nginx Proxy (`knowsphere-frontend`) | `3000` (`http://127.0.0.1:3000`) | Serves React 19 SPA; proxies `/api/` (SSE buffering off, forwards `$http_host` preserving `:3000` for CSRF checks) & `/actuator/`; explicitly returns `403` for external `/api/v1/internal/` |
| Spring Boot Backend (`knowsphere-backend`) | `8080` (`http://127.0.0.1:8080`) | Modular monolith (`local` or `prod` profile), Flyway **V1–V4** migrations (incl. email auth/session cookies/invites), `LocalObjectStorageAdapter`, `KnowledgeWeaverAgentPort` / `FakeAgentPort` |
| KnowSphere PostgreSQL 16 (`knowsphere-postgres`) | `5432` | Persistent Docker volume `knowsphere-pgdata` |
| KnowSphere RabbitMQ 3.13 (`knowsphere-rabbitmq`) | `5672` (AMQP), `15672` (UI) | `knowsphere.agent.exchange`, `kw.commands`, `knowsphere.agent.events`, `knowsphere.agent.dlq` |
| KnowledgeWeaver FastAPI (`kw serve`) | `8000` (configurable via `-ApiPort`, e.g. `18082`) | Loopback-only (`127.0.0.1`), `KW_MULTI_CORPUS=true` per-space isolation |
| KnowledgeWeaver Streamlit UI (`kw ui`) | `8501` (configurable via `-UiPort`) | Optional standalone UI (`-NoKwUi` / `-NoUi` to skip) |
| KnowledgeWeaver PostgreSQL & Qdrant | `55432` / `56333` | Independent containers (`knowledgeweaver-postgres-1`, `knowledgeweaver-qdrant-1`) |
| Local Model Servers (`llama-server.exe`) | `56337` (Chat Qwen3.5-4B) / `56338` (Qwen3-Embedding-0.6B) | Auto-detected/reused or started by `start-kw.ps1` (`-NoLocalModels` to disable) |

> **Isolation Note**: KnowSphere containers (`knowsphere-*`) and ports (`5432`, `5672`, `8080`, `3000`) remain strictly separated from KnowledgeWeaver (`55432`, `56333`, `8000`, `8501`). Databases and object storage directories are never shared directly; controlled file sync flows over RabbitMQ (`RESOURCE_UPLOADED`) + token-protected `/api/v1/internal/...` + SHA-256 verification.

## 2. One-Click Quickstart (Recommended)

完整脚本与参数清单见 **[scripts/README.md](../../scripts/README.md)**：

```powershell
# 1) 一键联合启动 KnowSphere + KnowledgeWeaver + 本地模型 + MQ Bridge
D:\agent\KnowSphere\scripts\start-all.ps1

# 如修改了后端/前端代码需重建容器，或重启 KW 进程：
D:\agent\KnowSphere\scripts\start-all.ps1 -BuildKs -RestartKw

# 2) 仅启动 KnowSphere 容器栈
D:\agent\KnowSphere\scripts\start-ks.ps1

# 3) 一键验证本机配置与在线健康检查
powershell -ExecutionPolicy Bypass -File scripts/verify-local-platform.ps1 -BaseUrl http://127.0.0.1:3000

# 4) 一键联合停止（保留全部数据卷；加 -StopModels 同时关闭本地 llama-server）
D:\agent\KnowSphere\scripts\stop-all.ps1
```

如需手动执行 Docker Compose：
1. 复制非敏感模板：
   ```powershell
   Copy-Item .env.example .env
   ```
2. 校验配置语法：
   ```powershell
   docker compose --env-file .env -f compose.yaml config -q
   ```
3. 构建并启动（联合模式建议经由 `scripts/start-ks.ps1` 启动，以自动注入持久化 `var/internal_sync_token`）：
   ```powershell
   docker compose --env-file .env -f compose.yaml up -d --build
   ```

## 3. Running Backend & Frontend Directly Without Containers

### Backend (`Java 21 LTS` + `Maven 3.9+`)
- 使用 D 盘隔离 Maven 仓库执行全量离线回归（52 项集成与安全测试，使用 H2 `MODE=PostgreSQL` + Flyway V1–V4，零 C 盘访问）：
  ```powershell
  mvn -f D:\agent\KnowSphere\backend\pom.xml "-Dmaven.repo.local=D:\agent\KnowSphere\var\m2\repository" -B -o test
  ```
- 直接启动 Spring Boot（连接本地 PostgreSQL）：
  ```powershell
  $env:SPRING_PROFILES_ACTIVE = "local"
  $env:KNOWSPHERE_DB_URL = "jdbc:postgresql://127.0.0.1:5432/knowsphere"
  $env:KNOWSPHERE_DB_USERNAME = "knowsphere"
  $env:KNOWSPHERE_DB_PASSWORD = "knowsphere_local_dev"
  $env:KNOWSPHERE_AGENT_MODE = "fake"
  $env:KNOWSPHERE_AGENT_AUTO_SIMULATE = "true"
  mvn -f backend/pom.xml spring-boot:run
  ```

### Frontend (`Node v24` + `pnpm 12.4.1`)
- 离线校验 OpenAPI 漂移、类型、fixtures、测试与构建：
  ```powershell
  pnpm --dir frontend install --frozen-lockfile --offline
  pnpm --dir frontend run openapi:check
  pnpm --dir frontend run typecheck
  pnpm --dir frontend run fixtures:check
  pnpm --dir frontend test
  pnpm --dir frontend run build
  ```
- 启动 Vite 开发服务器（将 `/api` 代理至 `http://localhost:8080`）：
  - Mock 模式（使用 `contracts/platform/fixtures/*.json`，无需后端）：
    ```powershell
    pnpm --dir frontend dev
    ```
  - Live 模式（调用运行中的 Spring Boot 后端）：
    ```powershell
    $env:VITE_API_MODE = "live"
    pnpm --dir frontend dev
    ```

## 4. Identity, Cookie/CSRF & Security Guardrails

- 正式账号认证（Flyway `V4`）：支持邮箱验证码注册、密码登录、`ks_session` HttpOnly Cookie 会话、同源 `Origin` / `Host`（含端口）CSRF 防护与组织邮箱邀请。
- 仅在 `local` / `test` profile 中，`DevActorAuthenticationFilter` 接受 `X-Dev-User-Subject` 或开发态 `Bearer` 请求头用于本地调试。
- 在 `prod` profile（`application-prod.yml`）中：
  - 不注册 `DevActorAuthenticationFilter`（开发请求头被拒并返回 `401 UNAUTHENTICATED`）。
  - `knowsphere.agent.mode` 默认 `unbound`，`knowsphere.storage.provider` 默认 `unconfigured`。
  - 使用 `scripts/start-public.ps1` 开启公网隧道时，强制检查 `SPRING_PROFILES_ACTIVE=prod` 与 `KNOWSPHERE_AUTH_COOKIE_SECURE=true`。
- 内部文件同步端点 `/api/v1/internal/spaces/{spaceId}/resources/{resourceId}/versions/{versionId}/content` 强制要求常量时间校验的 `X-KS-Internal-Token`（未配置 Token 时 fail-closed 返回 `403`），且在 `deploy/nginx.conf` 中直接对浏览器代理入口返回 `403`。
- 严禁向 `.env.example`、`compose.yaml` 或 `application*.yml` 写入真实密钥或凭据。

## 5. Key Environment Variables

| Variable | Default (`.env.example`) | Description |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `local` | Active Spring profile (`local` or `prod`) |
| `KNOWSPHERE_DB_URL` | `jdbc:postgresql://localhost:5432/knowsphere` | PostgreSQL JDBC URL |
| `KNOWSPHERE_STORAGE_PROVIDER` | `local` | `local` (private disk adapter) or `unconfigured` |
| `KNOWSPHERE_STORAGE_LOCAL_ROOT` | `/var/lib/knowsphere/storage` | Local private object storage directory (non-public) |
| `KNOWSPHERE_AGENT_MODE` | `fake` | `knowledgeweaver` (live MQ integration), `fake` (`FakeAgentPort`), or `unbound` |
| `KNOWSPHERE_AGENT_AUTO_SIMULATE` | `true` (fake) / `false` (joint) | Auto-simulate task lifecycle in `fake` mode; must be `false` in `knowledgeweaver` mode |
| `KNOWSPHERE_MESSAGING_ENABLED` | `false` (`true` for joint) | Enables Outbox relay scheduling and RabbitMQ inbound listener |
| `KNOWSPHERE_MESSAGING_TRANSPORT` | `none` (`amqp` for joint) | `amqp` (RabbitMQ), `none`, or `in-memory` (tests) |
| `KNOWSPHERE_INTERNAL_SYNC_TOKEN` | empty (auto-persisted in `var/internal_sync_token`) | Shared internal token for `X-KS-Internal-Token` controlled file sync |
| `KNOWSPHERE_AUTH_COOKIE_SECURE` | `false` (`true` for HTTPS/public) | Sets `Secure` attribute on `ks_session` cookie |
| `KNOWSPHERE_AUTH_SMTP_*` | disabled by default | Optional SSL SMTP settings (e.g. QQ Mail `smtp.qq.com:465`) for email verification codes |
| `VITE_API_MODE` | `live` (Compose) / `mock` (dev default) | Frontend API client mode |
