# KnowSphere + KnowledgeWeaver 全系统综合测试方案（2026-12 完整版）

> - **文档版本**：`2026-12-23（显式意图识别与动态路由升级版）`（整合原有平台/引擎全链路功能、三栏笔记本工作台以及显式意图识别、动态预算路由与 `intentTrace` 可观测轨迹，作为当前统一测试基线）
> - **覆盖系统**：
>   - **KnowSphere（KS）**：Spring Boot 3.4 / Java 21 / Flyway V11 / React 19 / TypeScript / Vite / Nginx / PostgreSQL / RabbitMQ
>   - **KnowledgeWeaver（KW）**：FastAPI / Python 3.11 / Alembic 0001–0003 / MQ Bridge / Streamlit / PostgreSQL / Qdrant / 本地向量服务 + 显式意图识别与动态路由 + 云端 13 工具原生 Function Calling
> - **测试目标**：建立覆盖「自动化回归底座 → 隔离故障注入与并发压测 → 真实全栈与浏览器端到端验收」的三层验证体系，确保原有核心闭环与新增三栏笔记本工作台（来源清单、同屏引用预览、保存笔记、无音频 Studio 思维导图与资料工坊）均达到可发布、可审计质量标准。

---

## 1. 测试分层架构与 8 维质量模型

```mermaid
flowchart TB
    L3["L3 真实全栈与浏览器 E2E 验收（56 项系统用例 ST-01 ~ ST-56 + 25 项意图路由场景 INT-01 ~ INT-25 · 真实 PG/Qdrant/RMQ/Cloud LLM）"]
    L2["L2 隔离故障注入、意图独立评测与 A/B 评测（150 题 dev/test 评测集 / 5 类降级故障注入 / 改造前后 A/B / RMQ 停机）"]
    L1["L1 双仓自动化回归底座（KS 后端 24 类 90 项 + KS 前端 15 文件 121 项 + OpenAPI 契约 + KW Ruff/MyPy/离线 Pytest 639 项 = 850 项）"]
    L1 --> L2 --> L3
```

| 覆盖维度 | 核心验证目标 | 主要验证手段 |
|---|---|---|
| **D1 基础与功能闭环** | 账号认证、组织、空间、知识库、多来源接入、问答/调查、版本 Diff、代码探索、会话管理 | L1 集成测试 + L3 实机浏览器 |
| **D2 权限与租户隔离（RBAC / IDOR）** | 5 类空间角色 × 全操作权限矩阵、跨空间 `404` 隐匿、已归档空间全链路只读、个人空间不可归档 | L1 权限测试 + L3 双账号实测 |
| **D3 状态机与一致性** | `Resource` 同步流、`Task` 状态流、SSE 实时/重放、`Space/KB/Session` 归档与恢复、向量指纹端口解耦 | L1 状态机单测 + L3 DB/API 核对 |
| **D4 回答可信度与冲突检测** | 正文行优先于标题行、PDF 精准页码、双版本变更行、大纲小节展开、`CONFLICTED` 与 `INSUFFICIENT` 精准判定 | L1 证据校验单测 + L3 真实模型重复测试 |
| **D5 多轮记忆与防泄漏** | 代词消解与去噪、跨库切换不串用旧事实、归档文档不复述旧值/页码、长会话滚动摘要、`activeResourceIds` 强制门控 | L1 桥接/上下文单测 + L3 真实多轮测试 |
| **D6 三栏笔记本工作台与 Studio（🆕）** | 左栏来源勾选同步/就地增删归档、中栏引用同屏预览与保存笔记、右栏交互式思维导图/4 项资料工坊/笔记入库、**零音频入口** | `NotebookWorkspace.test.tsx` + L3 桌面/移动端浏览器 |
| **D7 安全与输入边界** | 魔数签名、UTF-8/二进制伪装、100 MiB 限流、路径穿越、SSRF 防护、XSS 链接过滤、未知 JSON 字段拦截、幂等冲突 | L1 安全单测 + 接口负例 |
| **D8 并发、故障恢复与契约同步** | 双队列隔离、MQ Bridge 优雅停机续跑（0 DLQ）、范围查询失败熔断、快切空间取消竞态、OpenAPI ↔ TS 零漂移 | L2 隔离故障脚本 + `openapi:check` + Vitest |

---

## 2. 测试前置条件、安全规范与夹具清单

### 2.1 全栈启动与健康准入基线

```powershell
# 一键拉起 KnowSphere + KnowledgeWeaver 全栈服务
powershell -NoProfile -ExecutionPolicy Bypass -File D:\agent\KnowSphere\scripts\start-all.ps1

# 校验核心健康探针（本地向量服务端口以实际启动配置为准，默认 :18638）
Invoke-RestMethod http://127.0.0.1:8080/actuator/health
Invoke-RestMethod http://127.0.0.1:8000/readyz
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8501/_stcore/health
Invoke-RestMethod http://127.0.0.1:18638/v1/models
docker exec knowsphere-rabbitmq rabbitmqctl list_queues name messages messages_ready messages_unacknowledged consumers
```

准入门槛：
1. 6 个 Docker 容器全部处于 `Up / healthy`，宿主机后端/引擎/向量进程正常；
2. KS `/actuator/health` 全组件 `UP`；KW `/readyz` 返回 `status=ready`、`can_answer=true`、`routing=native_function_calling`；
3. RabbitMQ 三条业务队列（`kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events`）各保持 `1` 个活跃消费者、待处理与未确认数均为 `0`，死信队列 `knowsphere.agent.dlq` 为 `0`。

### 2.2 账号隔离与凭据安全规范

> [!CAUTION]
> **严禁在任何受 Git 跟踪的文档、测试代码、日志或交付报告中写入明文邮箱密码、云端 API Key 或 SMTP 授权码。**
> 本地联调凭据仅存放在未跟踪的本机环境变量或本地配置文件中：
> - **主测试账号（空间 `OWNER`）**：`$env:KS_TEST_OWNER_EMAIL` / `$env:KS_TEST_OWNER_PASSWORD`
> - **只读/协作账号（`VIEWER` / `CONTRIBUTOR` / 跨空间验证）**：`$env:KS_TEST_VIEWER_EMAIL` / `$env:KS_TEST_VIEWER_PASSWORD`
> - **注册测试邮箱**：自动化回归使用本地回环虚拟 TCP SMTP（`SmtpEmailRegistrationEndToEndTest`），公网投递验证按需提供独立未注册测试邮箱。

### 2.3 最小高覆盖夹具清单（8 类）

| 序号 | 夹具名称 | 设计规格 | 重点覆盖用例 |
|---|---|---|---|
| F1 | **3 页合成 PDF** | 第 1 页背景概述；第 2 页含唯一测试口令与压力值（如 `47 kPa`）；第 3 页收尾说明 | ST-16、ST-34、ST-50 |
| F2 | **4 行短 Markdown** | L1 `# Team Harbor SOP`、L2 空行、L3–L4 为唯一事实正文（如 `VHF-16`、`DOCK-884`） | ST-25、ST-26 |
| F3 | **双版本演化 Markdown (`v1`/`v2`)** | 同格式族追加，仅第 3 行关键时间/参数变化（如 `08:43 → 09:26`） | ST-21、ST-27 |
| F4 | **冲突检测对照文档组** | ① 直接矛盾组（相同条件写明 `14 天` vs `60 天`）；② 同值一致组；③ 不同适用条件组（标准版 `14 天` vs 企业版 `60 天`） | ST-29、ST-48 |
| F5 | **7 格式合法包 + 安全负例集** | 合法 `.pdf/.docx/.md/.txt/.html/.py/.zip`（含代码与 Markdown）+ 无可索引文件 ZIP + 伪装二进制 `.py` + `.exe` + 0 字节文件 + `../` 路径穿越文件名 + `>100 MiB` 流 | ST-15 |
| F6 | **网页导入与 503 故障夹具** | 公网稳定静态页（实机书签转导入/未变重导）+ 后端集成测试 Mock `PublicWebPageFetcher`（`v1 → 503 → v2` 及内网地址 SSRF 拦截） | ST-17、ST-18 |
| F7 | **公开 GitHub 样例仓** | 含 `.py` 源码与 `README.md`/`docs/*.md`，至少 2 个 Commit（覆盖分支、标签与固定提交） | ST-19、ST-20、ST-30 |
| F8 | **三栏工作台大纲与笔记夹具** | 多章节 Markdown/PDF/Python 资料（含 H1/H2/H3 标题或类/函数），用于结构导图、同屏预览与笔记上传入库 | ST-38 ～ ST-50 |

### 2.4 测试收尾与既有数据保护规范

每轮实机验收结束后必须执行：
1. 软删除本轮创建的全部临时资料，并等待 `kw.commands.mutations` 队列消费归零；
2. 归档本轮创建的临时知识库、临时会话与临时团队空间；
3. 核验 `knowsphere.agent.dlq == 0`，且**未改动既有业务数据以及验收前登记的全部存量 `SYNC_PENDING_CONTRACT` 记录**。

---

## 3. 全功能系统测试用例矩阵（10 大模块 · 共 56 项）

> 标记说明：`[原有]` 表示平台/引擎既有核心能力；`[近轮增强]` 表示 2026-12-14 ～ 12-20 审计修复与架构收口项；`[新增]` 表示本轮三栏笔记本工作台全新能力。

### 模块 1：基础架构、服务启动、模型路由与队列可靠性（6 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-01** | `[近轮增强]` | P0 | 全栈启动、7 端口探针与向量指纹解耦 | 执行 `start-all.ps1`，依次探测 `:3000`、`:8080/actuator/health`、`:8000/readyz`、`:8501/_stcore/health`、`:56333/readyz`、`:18638/v1/models`、`:15672`；更换本地向量服务端口后复检旧索引复用 | 6 容器与宿主机进程全部就绪且探针返回 `200 OK`；向量指纹与本地服务端口解耦，兼容既有向量索引无需重建 | `test_providers.py` + `test_indexes.py` + 实机脚本 |
| **ST-02** | `[原有]` | P0 | 云端 13 工具路由与本地显存保护 | 核查 KW `/readyz` 与本机监听端口；调用 `/v1/embeddings` 验证推理 | 启用云端对话模型 + `native_function_calling`（13 工具）；未拉起本地 4B 对话端口；本地向量模型返回 `1024` 维向量 | `test_native_function_calling.py` + 实机脚本 |
| **ST-03** | `[原有]` | P0 | 服务重启恢复与数据持久化 | 重启 `knowsphere-backend` 与 KW 服务，刷新页面核对历史任务、PDF SHA-256、来源映射表并继续提问 | KS 约 10 秒内恢复健康；空间/库/资料/映射/任务及文件哈希零丢失；重启后问答仍准确引用第 2 页 | `B09ObservabilityAndRecoveryTest` + 实机 |
| **ST-04** | `[原有]` | P0 | 双队列隔离与排队阶段展示 | 同空间连续提交长入库/仓库刷新任务，同时发起 `QNA` 问答 | 资料变更走 `kw.commands.mutations`，问答走 `kw.commands` 且秒级进入 `RUNNING` 不被阻塞；界面准确区分「等待处理（`QUEUED`）」与「正在索引（`INDEXING`）」并自动轮询至「可以提问」 | `test_mq_bridge.py` + `KwEvolutionAndTraces.test.tsx` |
| **ST-05** | `[原有]` | P0 | MQ Bridge 优雅停机与无误报续跑 | 在隔离 RabbitMQ vhost 验证断线重连后可继续消费，再注入慢任务轮询，在 `_poll_job` 执行中发送优雅停机信号再重启 Bridge | 轮询在 `< 1s` 内唤醒退出无死锁；日志零 `client has been closed`、零 `nack -> DLQ` 误报；消息重入队后重启 100% 消费完成且 DLQ 为 `0` | `test_mq_bridge.py` + 隔离 RMQ 停机脚本 |
| **ST-06** | `[近轮增强]` | P1 | 数据库迁移一致性与可观测性 | 核查 KS Flyway 迁移（V1–V11，含 `intent_trace_json`）与 KW Alembic（0001–0003）在隔离空库完整升降级 | 迁移表结构与索引约束完整无残留，`alembic upgrade -> downgrade -> upgrade` 零报错 | `FlywayMigrationIntegrationTest` + `test_schema_constraints.py` |

### 模块 2：身份认证、组织协作、空间生命周期与 RBAC 治理（7 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-07** | `[原有]` | P0 | 邮箱密码登录、刷新保活与注销 | 使用主测试账号登录 → `F5` 刷新 → 点击左下角「退出」→ 请求 `GET /api/v1/me` | 登录进入个人空间；刷新保持会话 Cookie；退出后回到登录页且 `/api/v1/me` 返回 `401 UNAUTHENTICATED` | `EmailAuthAndOrganizationIntegrationTest` + `AuthPanel.test.tsx` |
| **ST-08** | `[近轮增强]` | P1 | 邮箱验证码注册闭环（含虚拟 SMTP） | 通过本地回环真实 TCP SMTP（或独立未注册邮箱）发送 6 位验证码并完成注册；覆盖冷却限流、错码/过期、验证码一次性失效与 SMTP 拒信 | 注册返回 `201`，自动初始化唯一个人空间并登录；重复使用验证码被拒；SMTP 异常安全降级且不落库不泄密 | `SmtpEmailRegistrationEndToEndTest` + `EmailAuthAndOrganizationIntegrationTest` |
| **ST-09** | `[原有]` | P0 | 组织创建、邀请流转与团队空间创建 | 创建组织（含重复 `slug` 返回 `409`）→ 发出组织邀请 → 受邀成员接受邀请 → 在组织下创建 `TEAM` 空间 | 组织与团队空间归属一致，跨组织隔离生效，邀请状态流转准确 | `EmailAuthAndOrganizationIntegrationTest` + `SpaceAuthorizationAndIdempotencyTest` + `Organizations.test.tsx` |
| **ST-10** | `[原有]` | P0 | 成员角色管理与最后 `OWNER` 保护 | 添加成员、重复添加（`409`）、切换角色、移除与重新加入；唯一 `OWNER` 尝试自降级/移除（含双 `OWNER` 并发自降级）；`ADMIN` 尝试修改 `OWNER` | 正常变更实时生效；最后 `OWNER` 保护返回 `422 INVALID_STATE`（并发下仅 1 成功 1 返回 `422`）；`ADMIN` 修改 `OWNER` 返回 `403` | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` |
| **ST-11** | `[近轮增强]` | P0 | `VIEWER` / `CONTRIBUTOR` 精细权限与跨空间防探测 | 以 `VIEWER` 访问团队空间、历史回答与引用并尝试写操作；以 `CONTRIBUTOR` 核查建库与上传；直接访问他人个人空间任意接口 | `VIEWER` 仅可读与查引用，写按钮禁用/隐藏且写接口 `403`；`CONTRIBUTOR` 界面不展示建库入口、建库 `403`、上传资料 `201`；非成员访问他人空间统一 `404` | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` + 实机 |
| **ST-12** | `[近轮增强]` | P0 | 团队空间归档/恢复、侧边栏过滤与个人空间禁归档 | `OWNER`/`ADMIN` 归档当前活跃团队空间 → 查左侧「当前空间」下拉与「我的空间」（默认仅活跃）→ 切至「已归档」并验证前进/后退 URL 同步 → 恢复；尝试归档个人空间 | 归档后立即移出下拉框与默认列表并自动切回个人空间；「另有 N 个已归档空间」直达归档筛选，恢复后同步回下拉列表；「我的空间」只展示本人已加入空间；归档个人空间返回 `422 PERSONAL_SPACE_CANNOT_ARCHIVE` | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **ST-13** | `[近轮增强]` | P1 | 已归档团队空间全链路只读保护 | 以 `OWNER` 打开已归档团队空间详情页、知识库详情页与资料详情页 | 展示已归档只读提示条；隐藏或禁用新建/编辑/归档知识库、上传资料、发起提问按钮，直调写接口返回 `422`；侧边栏「当前空间」不被污染 | `SpacesAndMembers.test.tsx` + 实机验证 |

### 模块 3：知识库治理与多来源资料接入（10 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-14** | `[原有]` | P0 | 知识库创建、重命名、归档与恢复 | 新建知识库 → 重命名 → 归档 → 检查提问选库区并直调任务接口 → 恢复 | 归档库默认隐藏出活跃选库区，向归档库提交任务返回 `422 INVALID_STATE`；恢复后重新可选 | `B03ApiContractAndFlowIntegrationTest` + `KnowledgeBasesAndResources.test.tsx` |
| **ST-15** | `[原有]` | P0 | 7 类格式白名单上传与安全校验负例 | 上传合法 `.pdf/.docx/.md/.txt/.html/.py/.zip` 与纯元数据空 ZIP；上传伪装二进制 `.py`、`.exe`、0 字节、`../` 路径穿越、`>100 MiB` 文件 | 7 种合法格式均达 `SYNCED` 且 SHA-256 一致，ZIP 内文件可问答并定位包内路径；无可索引文件 ZIP 终态 `SYNC_FAILED`；伪装/黑名单 `415`、空文件/路径穿越 `400`、超限 `413` | `B03AuthorizationAndValidationTest` + `B03PayloadLimitIntegrationTest` + `B03StorageAndCompensationTest` |
| **ST-16** | `[原有]` | P0 | 多页 PDF 精准页码解析与按页精读 | 上传 3 页 PDF（目标数值仅在第 2 页），同步后提问并在资料页按第 2 页精读 | 各页不错误合并；回答引用精确为 `第 2 页`；点击跳转与按页阅读完整展示第 2 页正文 | `test_parser_chunker.py` + 实机 |
| **ST-17** | `[原有]` | P0 | 公开网页「导入正文」vs「仅保存链接」 | ① 导入公网网页正文并提问；② 以「仅保存链接」保存书签；③ 抓取失败时在同弹窗一键改存书签 | ① 正文可提问、引用可读抽取片段并可跳原址；② 书签标记 `NOT_APPLICABLE` 且不计入可提问数；③ 降级保存顺畅且保留表单输入 | `KnowledgeWeaverGitOutboxModeTest` + `PublicWebPageFetcherTest` + `KnowledgeBasesAndResources.test.tsx` |
| **ST-18** | `[原有]` | P0 | 书签转可提问、未变重导与网页更新 503 保护 | ① 对书签点「导入正文」；② 验证 `v1 入库 → 未变重导 → 503 故障 → v2 恢复`（回环/内网地址校验 SSRF 拦截，503 故障通过 Mock `PublicWebPageFetcher` 集成测试覆盖） | ① 原地转可提问不产生重复条目；② 未变不增版本；503 期间提示「更新失败，上一版仍可提问」且 `v1` 持续可搜；重试成功后新回答引 `v2`，旧回答仍看 `v1` | `KnowledgeWeaverGitOutboxModeTest` + `PublicWebPageFetcherTest` + `test_mq_bridge.py` |
| **ST-19** | `[原有]` | P0 | 公开 GitHub 仓库（分支/标签/提交）联合入库与刷新 | 分别按 `branch`、`tag`、`commit` 导入含 `.py` + `README.md` 公开仓 → 执行「刷新仓库」→ 尝试导入私有仓 | 代码与文档联合索引；刷新由 `SYNC_PENDING` 自动推进至 `SYNCED` 并回写最新 Commit/Revision；私有仓请求被拒绝 | `KnowledgeWeaverGitOutboxModeTest` + `KwEvolutionAndTraces.test.tsx` + 实机 |
| **ST-20** | `[原有]` | P1 | 升级前老仓库同 Commit 文档补索引 | 对历史仅索引 `.py` 的仓库在 Commit 未变时触发补索引/刷新 | 同 Commit 下的 `README.md` 与 `docs/*.md` 补入索引，再次无变更刷新保持幂等 | `test_legacy_repo_doc_backfill.py` |
| **ST-21** | `[原有]` | P0 | 文件版本链追加与跨格式族拦截 | 向 `.md` 资料追加新版 `.md`/`.html`；再尝试向该资料追加 `.pdf` | 同族追加复用同一 KW Source（`v1 → v2`，父修订连续）；跨族追加在写入前返回 `422 CROSS_FORMAT_VERSION_APPEND_FORBIDDEN`，前端提前拦截且原版本零变化 | `B03ApiContractAndFlowIntegrationTest` + `ProductRedesignUx.test.tsx` + `test_mq_bridge.py` |
| **ST-22** | `[原有]` | P1 | 存量 `SYNC_PENDING_CONTRACT` 一键补同步 | 检查旧版存量资料展示状态并在列表行内或详情页点击「立即同步」 | 展示静态「待同步索引」（不计入索引中），选库区单列 `待同步`；点击后直接读取原文件补建索引达「可以提问」，保留 `v1` | `KnowledgeWeaverGitOutboxModeTest` + `KnowledgeBasesAndResources.test.tsx` + 实机 |
| **ST-23** | `[近轮增强]` | P0 | 单条资料归档/恢复/软删除与无本地映射兜底 | 同库双资料分别测试部分归档、全归档、恢复与软删除；模拟本地 `ks_source_map.json` 缺失该来源时验证凭消息内 `sourceMetadataByKwId` 检索 | 归档后新提问自动跳过、旧回答引用仍可读；恢复后重回可搜；无本地映射仍精准命中并生成引用；软删除同步清活跃索引且 DLQ 为 `0` | `test_mq_bridge.py` + `test_source_deletion_closure.py` + 实机 |

### 模块 4：精准问答、深度调查、冲突检测与代码/版本探索（8 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-24** | `[近轮增强]` | P0 | 选库器就绪度、超 100 库分页、显式 `?kbId=` fail-closed 与 20 库上限 | 从知识库「去提问」或旧任务 `adjustScope=1` 进入会话；覆盖 101 个库跨页拉取、显式 `?kbId=`（空白/空格/多值/403/404/500/跨空间/已归档/ID 不一致）、清空选库与尝试选第 21 个库 | 准确显示分色就绪度；第 101 库精准选中提交；任何无效/异常显式参数 fail-closed 阻止自动回退或扩大范围；清空后禁用「发送提问」并拦截 `Ctrl+Enter`；超 20 库前拦截且后端拒收 | `ProductRedesignUx.test.tsx` + `FrontendAuditRegressions.test.tsx` + `B05AuthorizationAndValidationTest` |
| **ST-25** | `[原有]` | P0 | 短 Markdown 问答正文行引用优先 | 上传 4 行短 Markdown（L1 标题 + L3–L4 事实），发起 `QNA` 提问并核对持久化引用与跳转 | 答案准确；持久化 `locatorHint` 为 `#L3-L4`（**非 `#L1-L1`**），摘录为正文事实，跳转直达第 3–4 行 | `test_agent_tools_and_evolution.py` + 实机 |
| **ST-26** | `[原有]` | P0 | 文档大纲「阅读片段」小节展开保留原定位 | 打开 Markdown 资料「内容」页，点击目录中主标题的「阅读片段」 | KW 大纲保留起始行并展开至完整小节末尾，展示完整标题与正文内容 | `test_agent_tools_and_evolution.py` + `KwEvolutionAndTraces.test.tsx` |
| **ST-27** | `[原有]` | P0 | 深度调查（13 工具）与双版本精准变更行引用 | 对 `v1 → v2`（行修改或函数签名变更）发起 `INVESTIGATION` 调查 | Agent 自主编排 `list_source_revisions`/`diff_versions`/`read_context`/`trace_call_graph` 等工具；同时引用历史 `v1` 与当前 `v2` 的实际变更行 | `test_agent_tools_and_evolution.py` + `test_agent_trend_stability.py` + 实机 |
| **ST-28** | `[原有]` | P0 | 实时 SSE 流、`Last-Event-ID` 断线续传与历史终态回放 | 监听实时任务 SSE，模拟断线带 `Last-Event-ID` 重连；另打开历史终态任务展开「查看调查过程」与「技术详情」 | 实时收到 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED` 帧且续传不丢不重；历史终态任务通过 `afterSeq=0` 完整回放时间线，调查过程以中文步骤清晰解释 | `B05SseEventStreamIntegrationTest` + `SessionsAndTasks.test.tsx` + `KwEvolutionAndTraces.test.tsx` |
| **ST-29** | `[近轮增强]` | P0 | `INSUFFICIENT` 拒答与冲突检测全场景判定（`CONFLICTED`） | ① 库外/空库提问；② 相同条件下直接冲突（`14 天` vs `60 天`）分别执行 `QNA` 与 `INVESTIGATION`（含单声明双证据与多声明拆条复核）；③ 对照测试：内容一致、不同适用条件（标准版 vs 企业版）、仅模型口头声称冲突无双侧证据 | ① 返回 `INSUFFICIENT`、0 引用并带调范围/改问题入口；② 两种模式均返回 `CONFLICTED`，引用冲突双方且不捏造原文不存在的期限数字；③ 一致返回 `ANSWERED`、不同适用条件不误判冲突、缺双侧有效证据降级为 `INSUFFICIENT` | `test_agent.py` + `ProductRedesignUx.test.tsx` + 真实模型重复实测 |
| **ST-30** | `[原有]` | P1 | 5 层版本 Diff、函数调用图、历史 Grep 与证据版本门控 | 在资料「对比」「探索」标签与 KW API 测试 5 层 Diff（含参数默认值变化）、跨文件调用图、历史版本 Grep 及省略 `generation_id` 的 `/v1/evidence/{id}` | 5 层差异报告与调用图准确展示；历史 Grep 返回对应版本代码；省略 `generation_id` 查询严格受 `allow_historical` 门控 | `KnowledgeWeaverEvolutionIntegrationTest` + `test_agent_tools_and_evolution.py` + `test_api_and_cli.py` |
| **ST-31** | `[原有]` | P2 | KnowledgeWeaver Streamlit 独立控制台核验 | 访问 `http://127.0.0.1:8501/` 选择对应空间语料与来源，体验大纲、历史版本精读、Grep 与 5 层对比 | 控制台联通正常、版本工具与证据 Trace 展示完整 | `test_ui_client.py` + 实机浏览器 |

### 模块 5：多轮会话记忆、跨库防串用与范围故障熔断（6 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-32** | `[原有]` | P0 | 代词追问消解与 `INSUFFICIENT` 轮次去噪 | Turn 1 问明确主题（`ANSWERED`）→ Turn 2 问库外问题（`INSUFFICIENT`）→ Turn 3 用「它」追问 Turn 1 主题 | 自动过滤 Turn 2 无效轮次；Turn 3 准确消解代词并基于当前库给出带引用回答 | `B05ApiContractAndFlowIntegrationTest` + `SessionContextLoaderTest` + 实机 |
| **ST-33** | `[近轮增强]` | P0 | 同会话切换知识库防串用与回切原库首轮回溯 | 同会话先在 A 库问 A 独有事实 → 切至 B 库追问（分别测最近窗口与滚动摘要阶段）→ 再切回 A 库追问首轮主题 | 切 B 库时理解指代但绝不串用 A 库事实，返回 `INSUFFICIENT` 且 0 引用；仅在回到原 A 库且首轮引用仍全部有效时才补充首轮问题上下文，保留跨库事实核验 | `SessionContextLoaderTest` + `test_agent.py` + `test_mq_bridge.py` + 实机 |
| **ST-34** | `[原有]` | P0 | 归档单条资料后同会话同库追问防旧值复述 | 同库含多份资料，Turn 1 命中 PDF 第 2 页数值 → 归档该 PDF → 同会话同库 Turn 2 追问该数值与页码 | Turn 2 返回 `INSUFFICIENT`、0 引用，**正文与「仍待核实」均不得复述已归档 PDF 的数值或页码**；Turn 1 旧引用仍可打开第 2 页 | `test_agent.py` + 实机 |
| **ST-35** | `[原有]` | P0 | 双非空知识库双向越界隔离 | 在两座均含「可以提问」资料的库 A、B 中互相提问对方独有事实 | 双向均返回 `INSUFFICIENT`、0 引用，无任何跨库串答 | 实机验证 |
| **ST-36** | `[原有]` | P1 | 长会话滚动摘要（≥ 5 轮）与空库快速返回竞态 | 连续完成 5–6 轮有效问答后核查摘要落库并继续追问；连续 10 次向空知识库提交提问（覆盖 `RUNNING` 早于派发确认到达的竞态） | `sessions.context_summary` 自动落库且 `summary_covered_turns >= 1`；10 次空库提问 100% 走完 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED`，绝不卡死在 `DISPATCHED` | `B05ApiContractAndFlowIntegrationTest` + `B07MessagingReliabilitySeamTest` + 实机 |
| **ST-37** | `[近轮增强]` | P0 | 活跃范围查询失败熔断、全来源过滤与重试重算 | 故障注入使活跃范围查询失败（含同时携带额外 `kwSourceIds`/`sourceIds` 提示）→ 期间归档目标文档 → 恢复查询并重试 | 缺失必需活跃范围返回可重试 `SCOPE_UNAVAILABLE`，任务滞留 `QUEUED` 且 KW 不启动调查也不回退旧映射/原始提示；恢复重试后按最新 `activeResourceIds` 排除已归档文档并返回 `INSUFFICIENT`（0 引用） | `RabbitMqAdapterTest` + `test_mq_bridge.py` + 隔离故障注入 |

### 模块 6：三栏笔记本工作台 — 左栏资料来源清单与范围联动（4 项 · 🆕 新增）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-38** | `[新增]` | P0 | 左栏来源勾选与中栏提问栏/右栏 Studio 双向实时同步 | 在会话页左栏勾选/取消知识库、点「清空」与「全选」、尝试勾第 21 个库；再展开中栏底部选库胶囊反过来勾选，刷新页面核对范围记忆 | 左栏计数徽标、中栏范围胶囊、右栏 Studio 目标库计数实时一致；清空范围后「发送提问」与 Studio AI 工具立即禁用；提交的 `knowledgeBaseIds` 严格等于当前勾选集合；刷新页面自动恢复本会话所选范围 | `NotebookWorkspace.test.tsx` + `ProductRedesignUx.test.tsx` |
| **ST-39** | `[新增]` | P1 | 左栏知识库树展开、状态点、筛选与超 30/100 库性能保护 | 在左栏搜索框按知识库名或资料名筛选，覆盖未展开库的第 51 条资料及其索引完成后的状态刷新；展开知识库查看活跃与已归档资料及状态点（绿/黄/红/灰）；在 101 库空间中打开会话检查渲染与「展开其余 N 个知识库…」 | 展开按需懒加载资料；状态点准确反映可提问/索引中/失败/仅链接/已归档；超 30 库时优先展示已选库与前 30 库且支持按需展开，不拖慢首屏与输入 | `NotebookWorkspace.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **ST-40** | `[新增]` | P0 | 左栏就地「+ 添加」来源（文件 / 网页 / Git 仓库） | 在会话左栏点击「+ 添加」，分别测试上传 `.md`/`.pdf`、导入公开网页正文、接入公开 Git 仓库（含格式/体积/URL 校验负例） | 弹窗内校验准确；提交成功后自动勾选并展开目标知识库，无整页加载闪烁刷新左栏就绪计数与资料列表，新来源直接出现在左栏并追踪索引状态 | `NotebookWorkspace.test.tsx` + 实机浏览器 |
| **ST-41** | `[新增]` | P0 | 左栏单条资料就地归档/恢复/删除与角色门控 | `OWNER` 通过左栏资料行末 `⋯` 菜单依次执行「归档（移出检索）」「展开已移出资料 → 恢复」「删除资料」；再切换 `VIEWER` 或进入已归档空间核查 | 归档后资料移出活跃列表（新提问跳过），恢复后重回活跃列表，删除后移除；`VIEWER` 与已归档空间隐藏「+ 添加」按钮且菜单不含归档/删除项 | `NotebookWorkspace.test.tsx` + 实机浏览器 |

### 模块 7：三栏笔记本工作台 — 中栏对话增强与同屏引用预览（3 项 · 🆕 新增）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-42** | `[新增]` | P0 | 中栏引用「同屏预览」vs「查看原文 →」双入口与越权拦截 | 对已完成回答的引用卡片：① 点击主按钮「查看原文 →」；② 返回会话点击「同屏预览」；③ 注入 `GET /resources/{id}` 返回 `403` 或跨空间 `spaceId` 不匹配后再点「同屏预览」 | ① 保留原有鉴权跳转至资料详情页契约；② 鉴权通过后不离开会话，在右栏「原文」标签直接加载精确页码/行号/证据上下文；③ 越权或归属不一致时阻止预览并展示错误告警，绝不加载目标正文 | `NotebookWorkspace.test.tsx` + `SessionsAndTasks.test.tsx` |
| **ST-43** | `[新增]` | P1 | 中栏回答一键「保存为笔记」与去重定位 | 点击任意已完成回答底部的「保存为笔记」→ 检查按钮文案与右栏「笔记」标签 → 再次点击「已存笔记」 | 首次点击将问题、Markdown 回答与引用来源清单写入右栏笔记列表、自动切至「笔记」标签并更新计数，按钮变为「已存笔记」；再次点击直接定位查看笔记不重复创建 | `NotebookWorkspace.test.tsx` + 实机浏览器 |
| **ST-44** | `[新增]` | P1 | 桌面左右栏独立收起/展开与 `adjustScope=1` 就地响应 | 在 `1280×800` 点击顶栏「来源」「Studio」切换按钮分别收起与恢复左右栏；在已挂载会话页通过旧任务链接传入 `adjustScope=1&prefill=...` | 收起后中栏平滑扩展为宽阅读区，再次点击完整恢复且不丢失笔记/导图状态；`adjustScope=1` 立即展开选库器并填入原问题 | `NotebookWorkspace.test.tsx` + `FrontendAuditRegressions.test.tsx` |

### 模块 8：三栏笔记本工作台 — 右栏 Studio（思维导图、资料工坊、笔记与原文阅读器，不含音频）（6 项 · 🆕 新增）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-45** | `[新增]` | P1 | Studio 零音频 / 播客边界核查 | 全面检视右栏 Studio、笔记、原文标签及全屏导图弹窗中的所有文案、按钮与图标 | 严格不含任何「音频概览」「播客」「Audio」「Podcast」「TTS 语音」入口或占位元素 | `NotebookWorkspace.test.tsx` + 实机浏览器 |
| **ST-46** | `[新增]` | P0 | 交互式「结构导图」（真实目录提取与章节直跳原文） | 勾选含已同步资料的知识库，在右栏点击「结构导图」→ 依次测试单节点折叠/展开、「展开全部 / 仅看主干」、缩放（`70%–130%`）、「放大查看」全屏弹窗、「复制大纲」「存为笔记」→ 点击某一章节节点 | 调用真实 `GET /resources/{id}/outline` 构建多级分支树（单分支无多余竖线）；所有交互响应流畅；点击章节节点自动切至右栏「原文」标签并定位对应页码/行号正文 | `NotebookWorkspace.test.tsx` + 实机浏览器 |
| **ST-47** | `[新增]` | P1 | 「AI 主题导图」真实任务生成与 Markdown 树解析 | 点击「AI 主题导图」→ 观察 SSE 实时流转 → 核查生成后的交互导图节点与「存为笔记」；另通过单测验证带标题/多级缩进列表/代码块忽略/纯段落回退的 Markdown 解析 | 向当前勾选知识库发起 `operation=QNA`、`sessionId=null` 的真实任务（不污染主对话流）；完成后渲染可折叠主题树并支持存为笔记与保留引用来源 | `NotebookWorkspace.test.tsx`（含 `parseMarkdownToMindMap` 单测）+ 实机 |
| **ST-48** | `[新增]` | P0 | 资料工坊 4 项溯源工具（学习指南 / 专题简报 / 常见问题 / 冲突核查） | 在右栏依次触发「学习指南」「专题简报」「常见问题」（`QNA`）与「冲突与差异核查」（`INVESTIGATION`）→ 观察 SSE 进度、结果卡片、状态徽标与引用卡片 → 点击「存为笔记 / 复制 / 详情 → / 移除」 | 4 项工具均按当前勾选 `knowledgeBaseIds` 发起真实任务（`sessionId=null`），结果严格基于所选来源并支持引用同屏预览/跳转；刷新后已生成卡片与 AI 导图可恢复，进行中的任务按原 ID 继续跟踪且不重复提交 | `NotebookWorkspace.test.tsx` + 实机联调 |
| **ST-49** | `[新增]` | P0 | 笔记全生命周期与「存入资料库」知识反哺闭环 | 在「笔记」标签测试：`+ 新建笔记` → 在线编辑保存 → `F5` 刷新验证持久化 → 复制与导出 `.md` 文件 → 点击「存入资料库」选择目标活跃知识库确认上传 → 删除单条笔记 | 笔记、工坊产物与选库记忆按真实账号、空间和会话隔离（模拟模式用 persona）。同一浏览器依次登录 A、B、A，B 不可读取 A 的本地缓存，A 再次登录后可恢复。笔记在本机持久化；导出 `.md` 含标题、来源问题、正文与参考来源列表；「存入资料库」调用真实 `POST /knowledge-bases/{kbId}/resources/upload` 上传 `.md` 并刷新左栏来源清单，索引完成后可被后续提问检索 | `NotebookWorkspace.test.tsx` + 实机 |
| **ST-50** | `[新增]` | P1 | 右栏同屏「原文」阅读器与只读/归档 Studio 门控 | ① 从左栏点击已同步 PDF/MD 资料、未索引/书签资料分别查看右栏「原文」表现，测试 PDF 页码直跳、目录章节快切与「完整页 →」；② 切换 `VIEWER` 与已归档会话核查 Studio 权限 | ① 已同步资料展示原文片段与章节快切（PDF 支持按页直跳），未索引/书签给出清晰引导不报错；② `VIEWER` 与已归档空间/会话禁用「AI 主题导图」、4 项资料工坊卡片与「存入资料库」，仍可查看结构导图与已有笔记 | `NotebookWorkspace.test.tsx` + 实机浏览器 |

### 模块 9：工作台体验、会话管理、竞态保护与响应式可访问性（4 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-51** | `[近轮增强]` | P1 | 阅读型去 AI 化首页与跨页资料统计聚合 | `1280 × 800` 访问 `/` 核查扁平版式、「最近会话」按 `今天 / 昨天 / 更早` 分组、内联「+ 新对话」直达会话页，以及知识库超首屏（如 7 个库每页 6 条）时的可提问资料总数统计 | 视觉克制无多余装饰卡与裸露 UUID；跨页准确聚合全空间可提问资料数，不误显空引导；点击「+ 新对话」直达新建会话三栏页 | `AppShell.test.tsx` + `FrontendAuditRegressions.test.tsx` + 实机浏览器 |
| **ST-52** | `[近轮增强]` | P1 | 会话重命名、归档与恢复完整闭环 | 在会话列表或三栏顶栏 `⋯` 菜单重命名会话 → `F5` 刷新 → 归档会话 → 核查默认列表与首页 → 在「已归档」筛选打开旧会话核查回答/引用/笔记 → 点击「恢复会话」 | 重命名持久化；归档后立即移出默认列表与首页最近会话；归档态底部收成一行提示条，旧答案/引用与笔记仍可读；点击「恢复会话」恢复提问与 Studio 能力 | `SessionsAndTasks.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **ST-53** | `[近轮增强]` | P1 | 快速切空间防乱序脏写与 SSE/新建会话竞态取消 | 慢网延迟下执行 `Space A → Space B` 切换成员/任务/运行中 SSE；首页在 A 空间发起内联新建会话期间快速切换 `A → B`、`A → B → A` 及延迟失败响应 | `AbortController` 自动中止旧空间请求与 SSE；延迟返回的 A 空间响应绝不覆盖 B 空间视图或把用户强制跳转回 A 空间 | `SpaceSwitchRace.test.tsx` + `SessionsAndTasks.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **ST-54** | `[近轮增强]` | P1 | `430 × 844` 移动端适配、键盘导航与长标题交互 | 视口切换 `430 × 844` 验证三栏分栏标签（`来源 / 对话 / Studio`）零横向溢出、选库提问与引用跳转；核查 `skip-link`、语义 landmark、`ActionMenu` 键盘导航（`Enter`/`Arrow`/`Home`/`End`/`Escape`）及提问记录多行长标题行间点击 | 所有移动端分栏 `scrollWidth <= innerWidth` 无横向滚动；`ActionMenu` 自动跳过禁用项并准确回收焦点；多行长标题换行整块区域均可点击与键盘回车打开 | `AccessibilityAndStates.test.tsx` + `FrontendAuditRegressions.test.tsx` + `SessionsAndTasks.test.tsx` + 实机浏览器 |

### 模块 10：安全边界、幂等性与契约一致性（2 项）

| 编号 | 标签 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化 / 验证映射 |
|---|---|:---:|---|---|---|---|
| **ST-55** | `[原有]` | P0 | `Idempotency-Key` 全写端点重放与载荷冲突 | 对创建组织/空间/成员/知识库/会话/任务/上传使用相同 `Idempotency-Key`：① 原样重放；② 篡改字段重放 | ① 返回原始资源与状态码不重复创建；② 返回 `409 CONFLICT`（`IDEMPOTENCY_PAYLOAD_CONFLICT`） | `SpaceAuthorizationAndIdempotencyTest` + `B05ApiContractAndFlowIntegrationTest` + `Organizations.test.tsx` |
| **ST-56** | `[原有]` | P0 | OpenAPI 契约一致、未知字段拒绝、XSS 与 CSRF 防护 | 运行 `openapi:check`；提交含未知额外字段（如伪造 `ownerUserId`）的 JSON；在回答与笔记 Markdown 渲染中测试 `javascript:` 链接；校验跨域写请求 CSRF Origin | OpenAPI 规范与 `schema.d.ts` LF SHA-256 严格一致；未知字段返回 `400`；危险脚本链接被安全屏蔽；非法 Origin 写请求被拦截 | `openapi-sync.mjs` + `SecurityHardeningTest` + `SecurityProdProfileTest` + `test_security_hardening.py` + `ProductRedesignUx.test.tsx` |

---

## 4. 专项高覆盖率核查矩阵

### 4.1 空间 5 角色 RBAC 权限全矩阵（含三栏工作台与 Studio）

| 操作 / 端点 | `OWNER` | `ADMIN` | `EDITOR` | `CONTRIBUTOR` | `VIEWER` | 非成员（跨空间） |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| 查看空间/知识库/资料/历史回答/同屏引用预览/结构导图 | `200` | `200` | `200` | `200` | `200` | `404` |
| 发起问答/调查、触发 Studio AI 导图与 4 项资料工坊 | `202` | `202` | `202` | `202` | **禁用 / `403`** | `404` |
| 左栏「+ 添加」来源、资料归档/恢复/删除、笔记「存入资料库」 | `201/200` | `201/200` | `201/200` | `201/200` | **隐藏 / `403`** | `404` |
| 新建/重命名/归档知识库（`POST/PATCH /knowledge-bases`） | `201/200` | `201/200` | `201/200` | **隐藏 / `403`** | **隐藏 / `403`** | `404` |
| 成员增删改（非 `OWNER` 目标） | `201/200` | `201/200` | **`403`** | **`403`** | **`403`** | `404` |
| 修改/转让 `OWNER` 角色 | `200`（非唯一）/`422`（唯一） | **`403`** | **`403`** | **`403`** | **`403`** | `404` |
| 改名/归档/恢复 `TEAM` 空间 | `200` | `200` | **`403`** | **`403`** | **`403`** | `404` |
| 归档 `PERSONAL` 空间 | **`422`** | — | — | — | — | `404` |

> [!NOTE]
> 当 `TEAM` 空间处于 `ARCHIVED` 状态时，上述所有写操作（含 `OWNER` 的建库、归档库、上传、发起提问、Studio AI 生成与笔记入库）均进入只读保护，前端隐藏/禁用入口，后端返回 `422 INVALID_STATE`。

### 4.2 冲突检测 5 场景真值判定矩阵（ST-29 必验）

| 场景 | 文档条件 | 预期 `statusDetail` | 关键核验点 |
|---|---|---|---|
| 单条声明引用矛盾双方 | 同一条件分别写 `14 天` 与 `60 天` | `CONFLICTED` | 同时附带双方有效原文引用，无原文不存在的数字 |
| 两条声明分拆引用双方 | 模型拆成两句分别陈述 `14 天` 与 `60 天` | `CONFLICTED` | 触发有证据约束的冲突复核并升级为 `CONFLICTED` |
| 两份资料内容一致 | 两份文档均写 `14 天` | `ANSWERED` | 不误判冲突 |
| 不同业务条件出现两个数字 | 标准版 `14 天` vs 企业版 `60 天` | `ANSWERED`（不判冲突） | 语义矛盾复核区分适用条件，准确分条作答 |
| 仅模型口头声称冲突但缺双侧有效证据 | 实际检索范围仅含单侧或无依据 | `INSUFFICIENT`（或单侧 `ANSWERED`） | 不放宽证据真实性与范围校验，拒绝无依据判定冲突 |

### 4.3 上传安全与格式负例清单（ST-15 / ST-21 必验）

| 类别 | 负例输入 | 预期状态码与行为 |
|---|---|---|
| 大小超限 | `> 100 MiB` 流式上传 | `413 PAYLOAD_TOO_LARGE` |
| 空文件 | `0` 字节 `.md` / `.pdf` | `400 INVALID_ARGUMENT` (`EMPTY_FILE_REJECTED`) |
| 路径穿越 / 控制符 | `../secret.md`、`a/b.txt`、`bad\x00.md`、文件名 `> 255` 字符 | `400 INVALID_ARGUMENT` |
| 非白名单扩展名 | `.exe`、`.sh`、`.png`、无扩展名 | `415 UNSUPPORTED_MEDIA_TYPE` |
| 魔数签名伪装 | PNG/PE/ELF/PDF/ZIP 字节改名 `.py`/`.md`/`.html`；非 `%PDF-` 头的 `.pdf`；缺 `word/` 的假 `.docx` | `415 UNSUPPORTED_MEDIA_TYPE` |
| 非法 UTF-8 / NUL 字节 | 含 `0x00` 或非法 UTF-8 的 `.txt` / `.md` | `415 UNSUPPORTED_MEDIA_TYPE` |
| 跨格式族追加版本 | 向已有 `.md` 资料追加 `.pdf` / `.docx` / `.py` | `422 CROSS_FORMAT_VERSION_APPEND_FORBIDDEN`（写入前拦截，原版本零改动） |

---

## 4.5 显式意图识别与动态路由专项验收（INT-01 ～ INT-25）

| 编号范围 | 覆盖要点 | 验证方式 |
|---|---|---|
| `INT-01` ～ `INT-04` | 单意图、多意图、中英混合问题、代码符号大小写精确保留 | `test_intent_eval_and_int25.py` + 100 题真实模型测试集 |
| `INT-05` ～ `INT-06` | 纯数字/版本号/业务编号（`404`/`2025`/`v2.0`/`PORT-762`）放行；无意义噪声（`???`/`aaaaaa`/`00000000`）拦截且不挂载历史 | `test_intent_routing.py` + `eval_intent_ab.py` |
| `INT-07` ～ `INT-10` | 指代消解、滚动摘要回溯、独立问题记忆剥离、跨知识库隔离（`scope_changed`） | `test_intent_eval_and_int25.py` + 实机联调 |
| `INT-11` ～ `INT-14` | 超时/非法 JSON/空响应/非法枚举降级、幻觉工具名清洗、多意图候选工具聚合 | `evaluate_fallback_suite_async`（5/5）+ 专项单测 |
| `INT-15` ～ `INT-17` | `LIGHT`(3)/`STANDARD`(6)/`DEEP`(12) 差异化预算与调用方/系统总 Token 硬上限 | `test_intent_routing.py` + 实机 `QNA`/`INVESTIGATION` 对比 |
| `INT-18` ～ `INT-22` | 空库拒答、冲突检测（`CONFLICTED`）、双版本引用、归档资源隔离与 Prompt Injection 防护 | `test_intent_eval_and_int25.py` + 实机联调 |
| `INT-23` ～ `INT-25` | SSE 状态流转与 `intentTrace` 持久化/前端自然语言展示、旧版消息兼容、意图服务不可用平滑降级 | `KnowledgeWeaverEvolutionIntegrationTest` + `KwEvolutionAndTraces.test.tsx` + 实机 |

---

## 5. 双仓自动化测试资产与一键回归命令

### 5.1 自动化测试资产总览

| 仓库 / 套件 | 文件 / 类数量 | 当前基线用例数 | 覆盖重点 |
|---|---:|---:|---|
| **KS 后端 Maven (`backend/src/test/java`)** | 24 个测试类 | **90 通过** | 认证与虚拟 SMTP（`EmailAuthAndOrganizationIntegrationTest`、`SmtpEmailRegistrationEndToEndTest`）、空间与幂等（`SpaceAuthorizationAndIdempotencyTest`）、知识库/上传/限流/补偿（`B03*`、`PublicWebPageFetcherTest`）、会话/任务/SSE/多轮上下文/Outbox `operation` 透传（`B05*`、`SessionContextLoaderTest`、`B07MessagingReliabilitySeamTest`、`RabbitMqAdapterTest`）、KW 同步/演化/`intentTrace` 持久化（`KnowledgeWeaverGitOutboxModeTest`、`KnowledgeWeaverEvolutionIntegrationTest`、`HttpKnowledgeWeaverClientTest`）、安全与 Flyway V1–V11 迁移（`SecurityHardeningTest`、`SecurityProdProfileTest`、`FlywayMigrationIntegrationTest`、`B09*`） |
| **KS 前端 Vitest (`frontend/src`)** | 15 个测试文件 | **121 通过** | 三栏笔记本工作台（`NotebookWorkspace.test.tsx` 18 项）、审计与选库边界（`FrontendAuditRegressions.test.tsx` 22 项）、产品体验与就绪度（`ProductRedesignUx.test.tsx` 12 项）、会话/任务/SSE（`SessionsAndTasks.test.tsx` 10 项）、空间与角色权限（`SpacesAndMembers.test.tsx` 10 项）、知识库与资料（`KnowledgeBasesAndResources.test.tsx` 12 项）、演化与调查过程含意图自然语言步骤（`KwEvolutionAndTraces.test.tsx` 8 项）、切空间竞态（`SpaceSwitchRace.test.tsx` 4 项）、壳层/认证/组织/可访问性/契约 |
| **KW 离线 Pytest (`tests/`)** | 49 个测试模块 | **639 通过**（1 项 Windows 符号链接跳过，9 项外部标记排除） | 原有 B00–B08 全部 599 项 + 显式意图识别/预处理/动态路由/模式预算/降级/150 题防泄漏校验与 `INT-01～INT-25`（`test_intent_routing.py`、`test_intent_eval_and_int25.py` 共新增 40 项） |

### 5.2 一键自动化回归命令集（Windows PowerShell 5.1）

```powershell
# 1. KnowSphere 后端全量集成测试（90 项）
Set-Location D:\agent\KnowSphere\backend
mvn -B test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2. KnowSphere 前端 OpenAPI 契约、TypeScript、Vitest（121 项）与 Vite 生产构建
Set-Location D:\agent\KnowSphere\frontend
pnpm run openapi:check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm exec tsc --noEmit
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm exec vitest run
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. KnowledgeWeaver 静态检查、严格类型检查（116 文件）与离线全量回归（639 通过）
Set-Location D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = "D:\codex\1190\KnowledgeWeaver\src"
& D:\agent\KnowledgeWeaver\.venv\Scripts\ruff.exe check src tests scripts\eval_intent_ab.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& D:\agent\KnowledgeWeaver\.venv\Scripts\mypy.exe --strict src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe -m pytest -q -m "not service and not live_model and not e2e"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. 真实云端模型 T11 独立测试集（100 题）+ T13 改造前后 A/B 评测
& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe scripts\eval_intent_ab.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5. 双仓空白与格式检查
git -C D:\agent\KnowSphere diff --check
git -C D:\codex\1190\KnowledgeWeaver diff --check
```

---

## 6. 发版准出标准、签收模板与只读核验附录

### 6.1 缺陷分级与准出门槛

- **P0 阻塞级（必须 `0` 遗留）**：越权访问或数据泄露（跨空间、跨知识库、已归档资料事实复述、越权同屏预览）、服务启动失败或崩溃、消息死锁或误入 DLQ、上传/同步/问答/冲突检测/引用/三栏来源联动主链路失败、OpenAPI 契约漂移或自动化测试失败。
- **P1 严重级（发布前修复或书面说明）**：状态展示失真、失败恢复断裂、思维导图/Studio 卡片/笔记持久化或入库异常、窄屏核心交互遮挡或横向溢出。
- **P2 一般级**：文案细节、次要视觉排版、非关键告警。
- **准出条件**：
  1. 双仓自动化回归 **100% 通过**（KS 后端 `90/90`、KS 前端 `121/121` + `openapi:check` + `tsc` + `vite build`、KW Ruff / MyPy 严格检查 / 离线 Pytest `639` 通过，合计 `850` 项）；
  2. 56 项系统用例中所有 **P0 用例 100% 实机或隔离验证通过**，任何外部受阻项必须如实标注为「受阻」而不得记为通过；
  3. 测试收尾后 RabbitMQ 三条业务队列消费者均为 `1`、积压 `0`、**DLQ 为 `0`**，且全部存量 `SYNC_PENDING_CONTRACT` 数据保持原状。原计划预期 9 份活跃资料。如与现场不一致，先记录偏差，按执行前后状态、数量和更新时间分别核验，不得创建、删除或恢复资料凑数。

### 6.2 验收签收记录模板

| 验收项 | 覆盖范围 | 验证方式（实机 / 隔离 / 自动化 / 受阻） | 结果 | 证据链接 / 备注 |
|---|---|---|---|---|
| 自动化基线 | KS 后端 89 + 前端 120 + KW 599 | 自动化 | 待填 | 附命令日志 |
| 模块 1–5（原有核心与范围收口） | ST-01 ～ ST-37 | 实机 + 隔离 | 待填 | 区分真实 Docker 与隔离故障注入 |
| 模块 6–8（三栏工作台与无音频 Studio） | ST-38 ～ ST-50 | 实机浏览器 + 自动化 | 待填 | 含 `1280×800` 与 `430×844` 截图 |
| 模块 9–10（体验、竞态、安全与契约） | ST-51 ～ ST-56 | 实机浏览器 + 自动化 | 待填 | 含 `openapi:check` 与键盘核验 |
| 收尾核验 | 临时数据清理、队列、DLQ、存量旧资料 | 只读后台查询 | 待填 | `dlq == 0` |

### 6.3 只读后台交叉核验速查命令

```powershell
# 1. RabbitMQ 业务队列、未确认数与死信核查
docker exec knowsphere-rabbitmq rabbitmqctl list_queues name messages messages_ready messages_unacknowledged consumers

# 2. 核查持久化引用定位行号与摘录（ST-16 / ST-25 / ST-27）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT task_id, display_label, is_historical, locator_hint, left(excerpt_summary, 50) AS excerpt FROM result_references ORDER BY created_at DESC LIMIT 10;"

# 3. 核查任务终态、冲突与拒答明细（ST-29 / ST-34）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT t.id, t.operation, left(t.input_question, 32) AS question, t.status, r.status_detail, left(COALESCE(r.unanswered_items_json::text, ''), 60) AS unanswered FROM tasks t LEFT JOIN task_results r ON r.task_id = t.id ORDER BY t.created_at DESC LIMIT 10;"

# 4. 核查空间状态与长会话滚动摘要（ST-12 / ST-36）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT id, name, type, status FROM spaces ORDER BY updated_at DESC LIMIT 10;"
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT id, title, status, summary_covered_turns, left(COALESCE(context_summary, ''), 80) AS summary_preview FROM sessions ORDER BY updated_at DESC LIMIT 5;"

# 5. 按状态核查全部存量待补同步记录保持完整（收尾必查）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT status, count(*), max(updated_at) FROM resources WHERE agent_sync_status='SYNC_PENDING_CONTRACT' GROUP BY status ORDER BY status;"

# 6. 核查 KW 迁移版本与作业状态（ST-01 / ST-06）
docker exec knowledgeweaver-postgres-1 psql -U kw -d knowledgeweaver -c "SELECT version_num FROM alembic_version;" -c "SELECT state, count(*) FROM jobs GROUP BY state ORDER BY state;"
```
