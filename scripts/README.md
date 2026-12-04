# KnowSphere × KnowledgeWeaver 一键启动脚本清单

本清单统一记录当前项目（`KnowSphere` + `KnowledgeWeaver` 联调版，`kw-external-v1` `CONFIRMED_BOTH`）的全部一键启动、停止、公网发布、校验与备份脚本、服务端口矩阵及自动配置规则。

---

## 1. 脚本清单与入口总览

| 脚本路径 | 作用 | 常用命令示例 |
|---|---|---|
| `D:\agent\KnowSphere\scripts\start-all.ps1` | **推荐主入口**：一键联合拉起 KS（4 容器）+ KW（2 数据容器 + 本地 llama-server 模型 + FastAPI + Streamlit UI + RabbitMQ Bridge） | `D:\agent\KnowSphere\scripts\start-all.ps1`<br>`D:\agent\KnowSphere\scripts\start-all.ps1 -BuildKs -RestartKw`<br>`D:\agent\KnowSphere\scripts\start-all.ps1 -ApiPort 18082 -NoKwUi` |
| `D:\agent\KnowSphere\scripts\stop-all.ps1` | 一键停止 KW 进程与两侧 Docker 容器（保留持久化数据卷） | `D:\agent\KnowSphere\scripts\stop-all.ps1`<br>`D:\agent\KnowSphere\scripts\stop-all.ps1 -KeepContainers`<br>`D:\agent\KnowSphere\scripts\stop-all.ps1 -StopModels` |
| `D:\agent\KnowSphere\scripts\start-ks.ps1` | 单独启动 KnowSphere 全栈容器（Postgres、RabbitMQ、Backend、Frontend）并等待健康检查就绪 | `D:\agent\KnowSphere\scripts\start-ks.ps1`<br>`D:\agent\KnowSphere\scripts\start-ks.ps1 -Build` |
| `D:\agent\KnowSphere\scripts\stop-ks.ps1` | 单独停止 KnowSphere 容器（数据卷保留） | `D:\agent\KnowSphere\scripts\stop-ks.ps1`<br>`D:\agent\KnowSphere\scripts\stop-ks.ps1 -Down` |
| `D:\agent\KnowledgeWeaver\scripts\start-kw.ps1` | 单独启动 KnowledgeWeaver 全套服务（PG/Qdrant 容器 + 本地模型服务 + FastAPI + Streamlit UI + 自动挂载 RabbitMQ Bridge）；同步备份于 `D:\codex\1190\KnowledgeWeaver\scripts\start-kw.ps1` | `D:\agent\KnowledgeWeaver\scripts\start-kw.ps1`<br>`D:\agent\KnowledgeWeaver\scripts\start-kw.ps1 -Restart`<br>`D:\agent\KnowledgeWeaver\scripts\start-kw.ps1 -ApiPort 18082 -NoUi -WithMqBridge` |
| `D:\agent\KnowledgeWeaver\scripts\stop-kw.ps1` | 停止 KnowledgeWeaver 本地进程（可选 `-StopContainers`、`-StopModels`、`-ForceAll`） | `D:\agent\KnowledgeWeaver\scripts\stop-kw.ps1 -ForceAll`<br>`D:\agent\KnowledgeWeaver\scripts\stop-kw.ps1 -StopContainers -StopModels -ForceAll` |
| `D:\agent\KnowSphere\scripts\start-public.ps1` | 安全门禁校验（强制 `SPRING_PROFILES_ACTIVE=prod` + `KNOWSPHERE_AUTH_COOKIE_SECURE=true`）后拉起全栈并仅通过 `cpolar` 暴露前端 Nginx `3000` 端口 | `D:\agent\KnowSphere\scripts\start-public.ps1`<br>`D:\agent\KnowSphere\scripts\start-public.ps1 -KsOnly -RestartTunnel` |
| `D:\agent\KnowSphere\scripts\stop-public.ps1` | 关闭 `cpolar` 公网隧道（加 `-StopServices` 可同时停本地服务） | `D:\agent\KnowSphere\scripts\stop-public.ps1`<br>`D:\agent\KnowSphere\scripts\stop-public.ps1 -StopServices` |
| `D:\agent\KnowSphere\scripts\verify-local-platform.ps1` | 校验本机工具链、`compose.yaml` 语法、可选跑 D 盘离线单测/备份恢复冒烟与在线健康探针 | `D:\agent\KnowSphere\scripts\verify-local-platform.ps1 -BaseUrl http://127.0.0.1:3000`<br>`D:\agent\KnowSphere\scripts\verify-local-platform.ps1 -RunUnitTests` |
| `D:\agent\KnowSphere\scripts\backup-restore-local.ps1` | KnowSphere PostgreSQL + 私有对象存储成对一致性备份与 SHA-256 校验恢复 | 见 `docs/operations/BACKUP_AND_RESTORE.md` |

---

## 2. 全栈服务与端口清单（仅监听 `127.0.0.1` 回环）

| 所属系统 | 服务 / 进程 / 容器 | 默认端口 | 健康检查 / 访问地址 | 备注 |
|---|---|---|---|---|
| KnowSphere | Frontend SPA + Nginx (`knowsphere-frontend`) | `3000` | `http://127.0.0.1:3000/` | 透传 `$http_host` 保留端口防 CSRF 403；显式 `403` 拦截外部访问 `/api/v1/internal/` |
| KnowSphere | Spring Boot Backend (`knowsphere-backend`) | `8080` | `http://127.0.0.1:8080/actuator/health` | Flyway V1–V4；含邮箱验证码认证、Outbox/Inbox 与内部受控同步端点 |
| KnowSphere | PostgreSQL 16 (`knowsphere-postgres`) | `5432` | `pg_isready` | 数据卷 `knowsphere-pgdata` |
| KnowSphere | RabbitMQ 3.13 (`knowsphere-rabbitmq`) | `5672` / `15672` | `http://127.0.0.1:15672/` | `kw.commands`、`knowsphere.agent.events`、`knowsphere.agent.dlq` |
| KnowledgeWeaver | PostgreSQL 16 (`knowledgeweaver-postgres-1`) | `55432` | `pg_isready` | 数据卷 `knowledgeweaver_pg_data` |
| KnowledgeWeaver | Qdrant 1.17 (`knowledgeweaver-qdrant-1`) | `56333` | `127.0.0.1:56333` | 数据卷 `knowledgeweaver_qdrant_data` |
| KnowledgeWeaver | 对话模型（默认云端 API） | 外部 HTTPS | 自动读取系统环境变量 `Qwen-API-KEY`（或 `.kw\secrets\local.env`） | 默认对接 `https://maas.qianwenaiapi.com/compatible-mode/v1` (`deepseek-v4.1-flash`, `disable_thinking=true`)，**默认不启动本地 4B 模型**；离线回退可传 `-WithLocalChatModel` |
| KnowledgeWeaver | 本地向量模型 (`llama-server.exe` Qwen3-Embedding-0.6B) | `56338` | `http://127.0.0.1:56338/v1` | `start-kw.ps1` 自动检测复用或后台启动（`-NoLocalModels` 可跳过） |
| KnowledgeWeaver | FastAPI (`kw serve`) | `8000`（支持 `-ApiPort`） | `http://127.0.0.1:8000/readyz` | 默认启用 `KW_MULTI_CORPUS=true` 多空间隔离；联调验收可使用 `-ApiPort 18082` |
| KnowledgeWeaver | Streamlit UI (`kw ui`) | `8501`（支持 `-UiPort`） | `http://127.0.0.1:8501/` | 可用 `-NoUi` 关闭 |
| KnowledgeWeaver | RabbitMQ Bridge (`kw mq-bridge`) | 后台常驻 | 日志位于 `.kw\run\mq-bridge.*.log` | 消费 `kw.commands`，自动执行受控文件同步与 fail-closed 知识库范围问答 |

---

## 3. 自动配置、目录与密钥优先级（均不入库）

1. **Python 虚拟环境与代码目录**：
   - `start-kw.ps1` 优先查找 `D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe`。
   - 代码工作区默认优先 `D:\agent\KnowledgeWeaver`；当主目录尚未合并 B08 源码时自动回退至 `D:\codex\1190\KnowledgeWeaver`。
2. **KS ↔ KW 内部文件同步 Token（重启自动保留）**：
   - 优先级：**环境变量 `KNOWSPHERE_INTERNAL_SYNC_TOKEN` > `D:\agent\KnowSphere\.env` > `D:\agent\KnowSphere\var\internal_sync_token`**（本地未跟踪文件，`start-ks.ps1` 首次启动自动生成 256-bit 随机十六进制密钥，`start-kw.ps1` 自动读取注入 `KW_KS_INTERNAL_SYNC_TOKEN`）。
3. **KW 数据、暂存与来源映射目录**：
   - `KW_DATA_DIR`：默认 `D:\agent\KnowledgeWeaver\.kw\product_data`
   - `KW_SYNC_STAGING_ROOT`：默认 `D:\agent\KnowledgeWeaver\.kw\ks_sync_staging`（自动加入 `KW_ALLOWED_ROOTS`）
   - `KW_KS_SOURCE_MAP_PATH`：默认 `D:\agent\KnowledgeWeaver\.kw\ks_sync_staging\ks_source_map.json`
   - 进程日志与 PID 记录：`D:\agent\KnowledgeWeaver\.kw\run\kw-pids.json` 与 `*.log`
4. **KW 本地密钥与扩展配置**：
   - 必需：`D:\agent\KnowledgeWeaver\.kw\secrets\compose.env`（含 `KW_POSTGRES_PASSWORD`、`KW_QDRANT_API_KEY`）
   - 可选：`D:\agent\KnowledgeWeaver\.kw\secrets\local.env`（模板见 `D:\agent\KnowledgeWeaver\scripts\local.env.example`）

---

## 4. 一键启动后的快速核验命令（纯 D 盘）

```powershell
# 1) 在线健康检查
Invoke-RestMethod http://127.0.0.1:8080/actuator/health
Invoke-RestMethod http://127.0.0.1:8000/readyz   # 如使用 -ApiPort 18082 则替换为 18082

# 2) KS 后端纯离线 Maven 回归（使用 D 盘隔离仓库）
mvn -f D:\agent\KnowSphere\backend\pom.xml "-Dmaven.repo.local=D:\agent\KnowSphere\var\m2\repository" -B -o test

# 3) KW Ruff + B08/E2E + 全量非 Live 回归
Set-Location D:\codex\1190\KnowledgeWeaver
& D:\agent\KnowledgeWeaver\.venv\Scripts\ruff.exe check src tests
& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe -m pytest tests/b08 tests/e2e -q
& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe -m pytest tests -m "not live_model" -q
```
