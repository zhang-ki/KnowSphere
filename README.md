# KnowSphere 通用智能知识平台

KnowSphere 面向个人和团队，提供知识空间、知识库、资源目录、权限、任务、会话和结果管理。PDF、DOCX、Markdown、网页资料和代码仓库都可作为知识来源，代码仓库只是其中之一。知识解析、索引、检索和推理由独立的 Python KnowledgeWeaver Agent 负责。

本项目包含独立的 Spring Boot 后端（`backend/`）、React/TypeScript 前端（`frontend/`）与平台 OpenAPI 契约（`contracts/platform/openapi-v1.yaml`，`KS-PLATFORM-API-v1.0-DRAFT`）。KnowledgeWeaver 可单独运行，也可通过双方确认的 `kw-external-v1` RabbitMQ 异步消息契约（见 [kw-external-v1.md](contracts/knowledgeweaver/kw-external-v1.md)）与 KnowSphere 联调；未接入外部 Agent 时，平台默认可通过 `FakeAgentPort`（显式标注 `FAKE_AGENT_MOCK` / `MOCK_PLACEHOLDER`）独立运行。

> **当前交付与边界说明（2026-12-23）**：
> - **平台底座**：B00–B07/B09 与邮箱验证码注册/登录、密码鉴权、`ks_session` Cookie + CSRF 防护、组织邀请、会话上下文摘要、三栏笔记本工作台、GitHub 同步/调查轨迹、`intentTrace` 意图轨迹与失败原因持久化（**Flyway V1–V11**）。
> - **KS ↔ KW 联合集成（`kw-external-v1`，`CONFIRMED_BOTH`）**：已打通并持续对齐（涵盖 B08 4/4 独立验收与 2026-12-09 代码演进/13 工具能力与资源页工具箱同步），包括：
>   - `spaceId -> corpus_id` 多空间严格隔离（`KW_MULTI_CORPUS=true`）与 RabbitMQ 双队列隔离（`kw.commands` 消费 `kw.command.task.#` 问答任务，`kw.commands.mutations` 独立消费 `kw.command.resource.#` 资源变更，防止变更占满预取额度阻塞问答）；
>   - `FILE` 资源受控自动同步（`RESOURCE_UPLOADED` Outbox → 内部令牌保护端点 `/api/v1/internal/...` + SHA-256 校验 → KW 暂存与自动入库 → `kw.event.resource.synced` 回传 `RESOURCE_SYNCED`；逻辑删除发送 `RESOURCE_DELETED`；Nginx 显式 `403` 拦截外部访问，同步密钥通过 `var/internal_sync_token` 自动持久化）；
>   - 公开 GitHub 仓库支持按分支、标签或提交导入与刷新，并提供修订历史、五层版本对比、影响分析、文档大纲、上下文精读、Grep 与调用图。状态由 RabbitMQ 回传，资源页会跟踪索引进度。
>   - `knowledgeBaseIds -> source_ids` 知识库级 fail-closed 范围过滤（缺失/空/畸形/非法 UUID 一律进 DLQ；有效空知识库返回 `COMPLETED / INSUFFICIENT`，不退化为全空间检索）；
>   - 任务派发全链路透传 `operation`（`QNA` / `INVESTIGATION`），KnowledgeWeaver 显式意图识别与动态路由按意图与模式执行差异化预算，并回传可选 `intentTrace` 与 13 工具原生 Function Calling `toolTraces`、双版本引用回填（`knowledgeBaseId`、`resourceId`、`resourceVersionId`、`isHistorical`、`sourceRevisionId`、`commitSha`）与纯闲聊/目录类问答。前端「查看调查过程」默认折叠并以自然语言展示「理解问题」与执行步骤，原始枚举与预算收拢于技术详情。
> - **网页资料**：添加资料时选择「导入网页正文」或「仅保存链接」。导入适用于公开、可直接读取的单页 HTML，索引完成后可在会话中提问并核对所保存的原文。资源页可打开原网页或手动重新导入。仅保存链接时，正文不会参与检索。
> - KnowledgeWeaver 的正式 Gold G3 与研究 Benchmark 评测状态为 `DEFERRED / BLOCKED`（`PRODUCT_READY_WITH_G3_DEFERRED`）。

KnowSphere 不是学习管理系统，也不是 FlowPilot 工作流平台；不照搬 DAG 引擎、GitHub 尽调、审批系统或复杂 Worker 调度。

## 一键启动速查

完整脚本、端口与自动配置清单见 **[scripts/README.md](scripts/README.md)**：

```powershell
# 一键联合启动（KS 4 容器 + KW 2 数据容器 + 本地模型 llama-server + FastAPI + Streamlit UI + MQ Bridge）
D:\agent\KnowSphere\scripts\start-all.ps1

# 仅启动 KnowSphere（加 -Build 重建镜像）
D:\agent\KnowSphere\scripts\start-ks.ps1

# 一键开启公网安全访问（强制 prod + Secure Cookie，仅暴露前端 Nginx 3000）
D:\agent\KnowSphere\scripts\start-public.ps1

# 一键联合停止（保留持久化数据卷；加 -StopModels 同时停本地模型）
D:\agent\KnowSphere\scripts\stop-all.ps1
```

## 项目目录

- `backend/`：Spring Boot 3.4.5（Java 21）模块化单体平台后端与 Flyway V1–V11 迁移。
- `frontend/`：React 19 + TypeScript + Vite 前端工作台（支持 `mock` 与 `live` 双模式）。
- `contracts/platform/`：冻结平台 OpenAPI v1 契约与共享 JSON fixtures。
- `contracts/knowledgeweaver/`：双方已确认的 `kw-external-v1` RabbitMQ 集成契约（`CONFIRMED_BOTH`）。
- `deploy/`、`compose.yaml`、`.env.example`、`scripts/`：本地 Docker Compose、Nginx SSE 反代（保留端口防 CSRF 403 并拦截 `/api/v1/internal/`）、一键启停清单、健康检查与备份恢复脚本。
- `docs/`：立项文档（`01`–`07`）、开发计划/交付记录与运维文档（`docs/operations/`）。

## 本地启动与运维入口

- [一键启动脚本与端口清单](scripts/README.md)
- [本地开发与 Compose 启动指南](docs/operations/LOCAL_DEVELOPMENT.md)
- [运维与故障排查手册](docs/operations/OPERATIONS_RUNBOOK.md)
- [数据库与对象存储备份恢复手册](docs/operations/BACKUP_AND_RESTORE.md)

## 文档索引

| 文档 | 内容 |
|---|---|
| [01 产品需求文档](docs/01-产品需求文档.md) | 目标用户、场景、功能、权限、MVP 与边界 |
| [02 系统架构设计](docs/02-系统架构设计.md) | 模块化单体、Agent 边界、部署、数据与文件流 |
| [03 接口设计文档](docs/03-接口设计文档.md) | 平台 REST/SSE API 和 Agent 逻辑契约 |
| [04 技术选型与实现规范](docs/04-技术选型与实现规范.md) | 技术基线、工程、安全和运维规范 |
| [05 开发路线图](docs/05-开发路线图.md) | 阶段、依赖、交付、验收和风险 |
| [06 数据模型与领域边界](docs/06-数据模型与领域边界.md) | 平台实体、字段建议和数据所有权 |
| [07 MQ集成预留设计](docs/07-MQ集成预留设计.md) | Outbox、幂等、重试、DLQ 和消息信封 |
| [KnowledgeWeaver 集成契约](contracts/knowledgeweaver/README.md) | `kw-external-v1` 契约索引与边界说明 |
| [KnowledgeWeaver 接口对齐矩阵](docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md) | 12 域对齐事实、最新闭环状态与历史基线记录 |
| [真实用户使用指南](docs/user/REAL_USER_USAGE_GUIDE.md) | 覆盖注册登录、多来源知识库、问答引用、版本对比与团队协作的全流程指南 |
| [全流程测试与验收指南](docs/testing/README.md) | 新一轮验收入口，含 130 条用例、分支执行表、样本生成和覆盖率校验 |
| [全系统综合测试方案（2026-12）](docs/testing/FULL_SYSTEM_TEST_PLAN_2026-12.md) | 56 项系统用例（ST-01～ST-56）、25 项意图路由回归（INT-01～INT-25）与双仓 850 项自动化回归命令 |
