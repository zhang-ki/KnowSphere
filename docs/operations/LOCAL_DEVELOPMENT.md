# KnowSphere Local Development & Compose Guide

- **Contract Baseline**: `KS-PLATFORM-API-v1.0-DRAFT` (`contracts/platform/openapi-v1.yaml`)
- **Platform Status**: `PLATFORM_MVP_READY + KW_INTEGRATION_PENDING`
- **KnowledgeWeaver External Contract**: `NONE/TBD` (default execution uses `FakeAgentPort` with explicit `FAKE_AGENT_MOCK` / `MOCK_PLACEHOLDER` labels)

## 1. Local Architecture & Ports

| Component | Port (Localhost) | Notes |
|---|---|---|
| Frontend SPA + Nginx Proxy (`frontend`) | `3000` (`http://127.0.0.1:3000`) | Serves React 19 SPA and proxies `/api/` (SSE buffering off) & `/actuator/` to `backend:8080` |
| Spring Boot Backend (`backend`) | `8080` (`http://127.0.0.1:8080`) | Modular monolith (`local` profile), Flyway V1+V2+V3 migrations, `LocalObjectStorageAdapter`, `FakeAgentPort` |
| PostgreSQL 16 (`postgres`) | `5432` | Persistent Docker volume `knowsphere-pgdata` |
| RabbitMQ 3.13 Management (`rabbitmq`) | `5672` (AMQP), `15672` (UI) | Provisioned for local dev readiness; `KNOWSPHERE_MESSAGING_ENABLED=false` by default until B08 freezes KW contract |

> **Isolation Note**: KnowSphere containers (`knowsphere-*`) and ports (`5432`, `5672`, `8080`, `3000`) are completely independent from KnowledgeWeaver. Never share databases, object storage directories, or internal DTOs across projects.

## 2. Quickstart with Docker Compose

1. Copy the non-sensitive local placeholder environment file:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Validate Compose configuration:
   ```powershell
   docker compose --env-file .env -f compose.yaml config -q
   ```
3. Build and start the full stack:
   ```powershell
   docker compose --env-file .env -f compose.yaml up -d --build
   ```
4. Verify readiness and endpoints:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/verify-local-platform.ps1 -BaseUrl http://127.0.0.1:3000
   ```

## 3. Running Backend & Frontend Directly Without Containers

### Backend (`Java 21 LTS` + `Maven 3.9+`)
- Run all backend integration tests (uses H2 `MODE=PostgreSQL` with Flyway V1–V3):
  ```powershell
  mvn -f backend/pom.xml -B clean test
  ```
- Run against a local PostgreSQL instance with `local` profile:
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
- Install offline from lockfile, check OpenAPI drift, typecheck, test, and build:
  ```powershell
  pnpm --dir frontend install --frozen-lockfile --offline
  pnpm --dir frontend run openapi:check
  pnpm --dir frontend run typecheck
  pnpm --dir frontend run fixtures:check
  pnpm --dir frontend test
  pnpm --dir frontend run build
  ```
- Start Vite dev server (proxies `/api` to `http://localhost:8080`):
  - Mock mode (uses `contracts/platform/fixtures/*.json`, no backend required):
    ```powershell
    pnpm --dir frontend dev
    ```
  - Live mode (calls running Spring Boot backend):
    ```powershell
    $env:VITE_API_MODE = "live"
    pnpm --dir frontend dev
    ```

## 4. Development Identity & Security Guardrails

- In `local` and `test` profiles only, `DevActorAuthenticationFilter` accepts `X-Dev-User-Subject` (and optional `X-Dev-User-Name`, `X-Dev-User-Email`) headers for local testing.
- In `prod` profile (`application-prod.yml`):
  - `DevActorAuthenticationFilter` is **not registered** (`X-Dev-User-*` headers are rejected with `401 UNAUTHENTICATED`).
  - `knowsphere.agent.mode` defaults to `unbound` (`UnboundAgentPort`).
  - `knowsphere.storage.provider` defaults to `unconfigured` (`UnavailableObjectStorageAdapter` returning `503 DEPENDENCY_UNAVAILABLE`).
- Never commit real credentials or secrets to `.env.example`, `compose.yaml`, or `application*.yml`.

## 5. Key Environment Variables

| Variable | Default (`.env.example`) | Description |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `local` | Active Spring profile (`local` or `prod`) |
| `KNOWSPHERE_DB_URL` | `jdbc:postgresql://localhost:5432/knowsphere` | PostgreSQL JDBC URL |
| `KNOWSPHERE_STORAGE_PROVIDER` | `local` | `local` (private disk adapter) or `unconfigured` |
| `KNOWSPHERE_STORAGE_LOCAL_ROOT` | `/var/lib/knowsphere/storage` | Local private object storage directory (must remain non-public) |
| `KNOWSPHERE_AGENT_MODE` | `fake` | `fake` (`FakeAgentPort`) or `unbound` (`UnboundAgentPort`) |
| `KNOWSPHERE_AGENT_AUTO_SIMULATE` | `true` (Compose) / `false` (app default) | When `true`, `FakeAgentPort` automatically drives queued tasks through `DISPATCHED -> RUNNING -> SUCCEEDED` after commit |
| `KNOWSPHERE_MESSAGING_ENABLED` | `false` | Enables Outbox relay scheduling when an `OutboxTransportPort` is active |
| `KNOWSPHERE_MESSAGING_TRANSPORT` | `none` | `none` (`NoopOutboxTransport`), `in-memory` (tests); `amqp` reserved for B08 |
| `VITE_API_MODE` | `live` (Compose) / `mock` (dev default) | Frontend API client mode |
