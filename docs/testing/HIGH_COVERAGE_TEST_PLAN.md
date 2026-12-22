# KnowSphere + KnowledgeWeaver 高覆盖率全链路测试方案

> - **文档版本**：`2026-12-22（稳定维护封版基线同步，统一测试基线以 [FULL_SYSTEM_TEST_PLAN_2026-12.md](FULL_SYSTEM_TEST_PLAN_2026-12.md) 为准）`
> - **覆盖对象**：KnowSphere（Spring Boot 3.4 / Java 21 / React 19 / TypeScript / Nginx / PostgreSQL / RabbitMQ）+ KnowledgeWeaver（FastAPI / Python 3.11 / MQ Bridge / Streamlit / PostgreSQL / Qdrant / 本地向量服务 + 云端原生 Function Calling）
> - **测试目标**：实现从单元/契约、集成/权限、端到端真实业务链路、多轮上下文防泄漏，到故障注入、并发竞态与优雅停机恢复的高覆盖率验证闭环。

---

## 1. 测试策略与 7 维覆盖模型

本方案采用「**自动化回归兜底 + 隔离故障注入 + 真实联机/浏览器端到端验收**」三层金字塔策略，从 7 个维度消除盲区：

```mermaid
flowchart TB
    L3["L3 真实联机与内置浏览器 E2E 验收（43 项核心用例 · 真实 PG/Qdrant/RMQ/Cloud LLM）"]
    L2["L2 隔离环境故障注入与并发压测（独立 RMQ vhost / 可控 HTTP 网页 / DB 故障注入）"]
    L1["L1 双仓自动化回归底座（KS 后端 89 项 + 前端 120 项 + OpenAPI 契约 + KW Ruff/mypy/Pytest 离线 599 项通过）"]
    L1 --> L2 --> L3
```

| 覆盖维度 | 核心关注点 | 主要验证手段 |
|---|---|---|
| **D1 功能闭环** | 账号、组织、空间、知识库、多来源接入、问答/调查、版本对比、代码探索、会话管理 | L1 集成测试 + L3 浏览器实机 |
| **D2 权限与隔离（RBAC / IDOR）** | 5 种空间角色 × 14 类操作、跨空间 `404` 隐匿、跨库检索隔离、个人空间不可归档 | L1 权限集成测试 + L3 双账号实测 |
| **D3 状态机与一致性** | `Resource` 同步阶段、`Task` 状态流、SSE 实时/重放、`Space/KB/Session` 归档与恢复 | L1 单测 + L3 DB/API 交叉核对 |
| **D4 回答可信度与引用精度** | 正文行优先于标题行、PDF 精准页码、双版本精准变更行、大纲小节展开、防跨库/归档串用 | L1 证据校验单测 + L3 真实模型实测 |
| **D5 安全与输入边界** | 魔数签名、UTF-8/二进制伪装、100 MiB 上限、路径穿越、XSS/Markdown 协议过滤、CSRF Origin、幂等冲突 | L1 校验单测 + 接口负例 |
| **D6 并发、故障注入与恢复** | 双队列隔离、8 预取高负载、MQ Bridge 优雅停机续跑（零误报 DLQ）、范围查询故障熔断、网页 503 降级 | L2 隔离脚本 + L1 并发竞态单测 |
| **D7 前端交互、响应式与契约** | OpenAPI 规范 ↔ TS Schema 零漂移、空间快速切换防乱序、`430×844` 窄屏、键盘与 ARIA 可访问性 | `openapi:check` + Vitest + L3 浏览器 |

---

## 2. 测试前置条件、账号与数据隔离规范

### 2.1 服务启动与就绪基线

```powershell
# 启动全部服务
powershell -NoProfile -ExecutionPolicy Bypass -File D:\agent\KnowSphere\scripts\start-all.ps1

# 验证健康状态（均应返回正常且无积压）
Invoke-RestMethod http://127.0.0.1:8080/actuator/health
Invoke-RestMethod http://127.0.0.1:8000/readyz
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8501/_stcore/health
docker exec knowsphere-rabbitmq rabbitmqctl list_queues name messages messages_unacknowledged consumers
```

准入标准：
- KS `actuator/health` 全组件 `UP`；
- KW `/readyz` 返回 `status=ready`、`can_answer=true`、`routing=native_function_calling`；
- RabbitMQ `kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events` 各有 `1` 个消费者，待处理与未确认均为 `0`，`knowsphere.agent.dlq` 为 `0`。

### 2.2 本地联调测试账号与夹具清单

> [!NOTE]
> 仅限本地联调环境（`http://127.0.0.1:3000`）使用，严禁复用至生产环境，**严禁在任何受 Git 跟踪的文档、日志或提交记录中写入明文测试账号密码、云端 API Key 或 SMTP 密钥**。本地联调测试凭据仅保存在未跟踪的本机配置或环境变量中：
> - **主测试账号（空间 `OWNER`）**：本地配置 `$env:KS_TEST_OWNER_EMAIL` / `$env:KS_TEST_OWNER_PASSWORD`（用于个人空间、建库上传、问答/调查与团队治理测试）
> - **第二测试账号（`VIEWER` / 跨空间验证）**：本地配置 `$env:KS_TEST_VIEWER_EMAIL` / `$env:KS_TEST_VIEWER_PASSWORD`（用于只读权限与跨空间 `404` 隐匿验证）

建议准备以下最小高价值夹具：
1. **3 页合成 PDF**（第 1 页含背景正文，第 2 页含唯一测试口令与压力值如 `47 kPa`，第 3 页含收尾说明）；
2. **4 行短 Markdown**（第 1 行为 `# Team Harbor SOP`，第 2 行空行，第 3–4 行为事实正文如 `VHF-16`、`DOCK-884`）；
3. **双版本 Markdown (`v1` / `v2`)**（仅第 3 行数值变化，如 `08:43 → 09:26`）；
4. **DOCX、TXT、HTML、合法 `.py` 与伪装二进制 `.py`、超限大文件、0 字节文件**；
5. **网页更新故障验证夹具**：公网可访问静态网页（如 IANA 示例页）用于实机书签转导入与未变重导；`v1 HTML → HTTP 503 故障 → v2 HTML` 失败保护由后端隔离集成测试 Mock `PublicWebPageFetcher` 验证（实机回环/内网地址预期被 SSRF 防护拦截）；
6. **公开 GitHub 样例仓库**（含 `.py` 源码与 `README.md`/`docs/*.md`，至少 2 个 Commit）。

### 2.3 收尾清理规范

每轮实机测试结束后必须执行：
1. 软删除本轮创建的全部临时资料，等待 `kw.commands.mutations` 队列消费归零；
2. 归档临时知识库、临时会话与临时团队空间；
3. 核验 `knowsphere.agent.dlq == 0`，且未修改既有业务数据或 9 份非删除态（`status <> 'DELETED'`）存量 `SYNC_PENDING_CONTRACT` 记录。

---

## 3. 全链路端到端测试用例矩阵（共 43 项）

### 模块 A：启动、模型路由、重启恢复与队列可靠性（5 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-01** | P0 | 全栈启动与端口探针 | 执行 `start-all.ps1`，依次探测 `:3000`、`:8080/actuator/health`、`:8000/readyz`、`:8501/_stcore/health`、`:56333/readyz`、`:18638/v1/models`、`:15672`（向量端口以实际启动配置为准） | 6 个容器与 4 类宿主机进程全部就绪，所有探针 `200 OK` | 实机脚本 |
| **TC-02** | P0 | 云端路由与本地显存保护 | 校验 KW `/readyz` 与本机端口占用；测试 `/v1/embeddings` 推理 | 启用云端 `deepseek-v4.1-flash` + 13 工具原生 Function Calling；本地 4B 对话端口未拉起；本地向量推理返回 1024 维向量 | 实机脚本 |
| **TC-03** | P0 | 服务重启恢复与数据持久性 | 重启 `knowsphere-backend` 与 KW 服务后刷新页面并复查历史任务、PDF SHA-256、映射表 | KS 约 10 秒内恢复健康，空间/知识库/映射/任务/校验值零丢失，可立即继续提问 | 实机验证 |
| **TC-04** | P0 | 双队列隔离与排队阶段展示 | 同空间连续发起长入库/刷新，同时提交一条 `QNA` 问答 | 资源变更走 `kw.commands.mutations`、问答走 `kw.commands`（问答秒级进入 `RUNNING` 不被阻塞）；前序显示「正在索引（`INDEXING`）」，后续显示「等待处理（`QUEUED`）」并自动推进至「可以提问」 | `test_mq_bridge.py` + `KwEvolutionAndTraces.test.tsx` |
| **TC-05** | P0 | MQ Bridge 优雅停机与无误报续跑 | 在隔离 RabbitMQ vhost 注入慢任务轮询，于 `_poll_job` 进行中触发优雅停机再重启 Bridge | 停机在 <1s 内唤醒轮询退出，无死锁；日志仅输出优雅停机提示，**零 `client has been closed`、零 `nack -> DLQ` 误报**；未确认任务自动重入队，重启后 100% 续跑完成且 DLQ 为 `0` | `test_mq_bridge.py` + 隔离 RMQ 停机脚本 |

### 模块 B：认证、组织、空间生命周期与 RBAC 治理（7 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-06** | P0 | 邮箱密码登录、刷新保活与注销 | 使用主测试账号登录 → `F5` 刷新 → 点击「退出」→ 调用 `GET /api/v1/me` | 登录进入个人空间；刷新保持会话；退出后回到登录页且 `/api/v1/me` 返回 `401` | `EmailAuthAndOrganizationIntegrationTest` + `AuthPanel.test.tsx` |
| **TC-07** | P1 | 真实 SMTP 邮箱验证码注册 | 使用独立邮箱（或本地虚拟 SMTP 邮箱）发送验证码邮件并完成注册，含冷却限流、错码/过期拦截与认证失败保护 | 收到 6 位验证码，注册返回 `201`，自动初始化唯一个人空间，验证码一次性失效与频控生效，SMTP 拒信时安全降级且不落库不泄密 | `EmailAuthAndOrganizationIntegrationTest` + `SmtpEmailRegistrationEndToEndTest`（真实 TCP SMTP 虚拟邮箱闭环） |
| **TC-08** | P0 | 组织创建、邀请与团队空间创建 | 创建组织 → 发出组织邀请 → 接受邀请 → 在组织下创建 `TEAM` 空间 | 组织与团队空间列表一致，跨组织隔离生效，重复 `slug` 返回 `409` | `EmailAuthAndOrganizationIntegrationTest` + `SpaceAuthorizationAndIdempotencyTest` + `Organizations.test.tsx` |
| **TC-09** | P0 | 成员角色增删改与最后 OWNER 保护 | 依次添加成员、重复添加（`409`）、切换角色（`CONTRIBUTOR → VIEWER`）、移除与重新加入；尝试降级/移除唯一 `OWNER`；`ADMIN` 尝试修改 `OWNER` | 正常变更实时生效；唯一 `OWNER` 降级/移除被拒（`422 INVALID_STATE`，含并发双 OWNER 同时自降级仅 1 成功 1 返回 `422`）；`ADMIN` 改 `OWNER` 返回 `403` | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` |
| **TC-10** | P0 | `VIEWER`/`CONTRIBUTOR` 权限与跨空间防探测 | 使用 `viewer_test`（`VIEWER`）访问团队空间、历史回答与引用并尝试写操作；切换 `CONTRIBUTOR` 核查建库与上传；直接访问他人个人空间资源 | `VIEWER` 只读浏览与引用正常、所有写按钮禁用/隐藏且写接口返回 `403`；`CONTRIBUTOR` 界面不展示建库入口、建库返回 `403` 但上传资料返回 `201`；未授权空间任意接口均返回 `404` 零泄露 | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` + 实机浏览器 |
| **TC-11** | P0 | 团队空间归档/恢复与侧边栏过滤 | `OWNER`/`ADMIN` 归档当前活跃团队空间 → 检查侧边栏与「我的空间」（默认仅显示使用中）→ 切筛选至「已归档」（或点侧边栏「另有 N 个已归档空间」）→ 点击「恢复」→ 再测试 `VIEWER` 归档与归档个人空间 | 归档后立即从侧边栏与「我的空间」默认列表隐藏并自动切回个人空间；在「已归档」筛选可查并可恢复，恢复或新加入后侧边栏下拉列表自动同步，URL 筛选支持前进/后退复位；`VIEWER` 返回 `403`、非成员 `404`；归档个人空间返回 `422 PERSONAL_SPACE_CANNOT_ARCHIVE` | `SpaceAuthorizationAndIdempotencyTest` + `SpacesAndMembers.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **TC-12** | P1 | 已归档团队空间只读保护 | 以 `OWNER` 直接进入已归档团队空间及其知识库/资料详情页 | 展示已归档只读提示条，即使 `OWNER` 也隐藏/禁止新建、归档或设置知识库、上传资料与「去提问」入口（写接口返回 `422`）；侧边栏「当前空间」不被污染为该已归档空间 | `SpacesAndMembers.test.tsx` + `SpaceDetailPage` + 实机验证 |

### 模块 C：知识库与多来源资料接入（10 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-13** | P0 | 知识库创建、归档与恢复 | 新建知识库 → 归档 → 检查会话页选库区并直调任务提交接口 → 恢复 | 归档后隐藏出提问区，向归档库提交任务返回 `422 INVALID_STATE`；恢复后重新可选 | `B03ApiContractAndFlowIntegrationTest` + `KnowledgeBasesAndResources.test.tsx` |
| **TC-14** | P0 | 多格式白名单上传与安全校验 | 上传合法 PDF/DOCX/MD/TXT/HTML/PY/ZIP（含可索引代码/Markdown）与不含可索引文件的纯元数据 ZIP；分别上传伪装二进制 `.py`、`.exe`、0 字节文件、含 `../` 文件名、>100 MiB 文件 | 7 种合法格式均达 `SYNCED` 且 SHA-256 一致，ZIP 内文件可问答并定位包内路径；无可索引文件的 ZIP 达终态 `SYNC_FAILED`；伪装/不支持扩展名返回 `415`；空文件与路径穿越返回 `400`；超限返回 `413` | `B03AuthorizationAndValidationTest` + `B03PayloadLimitIntegrationTest` + `test_mq_bridge.py` |
| **TC-15** | P0 | 多页 PDF 精准页码解析 | 上传 3 页 PDF（目标口令仅在第 2 页），同步后提问该口令并按第 2 页精读 | 第 1、2 页不错误合并；回答引用精确为 `第 2 页`，点击打开第 2 页正文无空白 | `test_parser_chunker.py` + 实机 |
| **TC-16** | P0 | 公开网页导入正文 vs 仅保存链接 | ① 导入公开网页正文并提问；② 导入另一链接选「仅保存链接」；③ 无法抓取 URL 在同弹窗改选「仅保存链接」 | ① 正文可提问、引用可核对原文并可跳原网址；② 书签不计入可提问数量且不参与问答；③ 同弹窗降级顺畅 | `KnowledgeWeaverGitOutboxModeTest` + `PublicWebPageFetcherTest` + `KnowledgeBasesAndResources.test.tsx` |
| **TC-17** | P0 | 书签转可提问 & 网页更新失败恢复 | ① 书签列表行内或详情页点「导入正文」；② 验证 `v1 入库 → 内容未变重导 → 503 抓取失败（期间保留 v1 可搜与报错） → 恢复 v2 重试成功`（因 SSRF 拦截本机/内网地址，503 故障态通过 Mock `PublicWebPageFetcher` 集成测试或公网可控端点覆盖） | ① 原地转换无重复条目；② 未变不增版本；失败期间旧版 `v1` 仍可提问、刷新保留失败原因与行内/详情页「重新导入」入口；重试成功后新回答引用 `v2`，旧回答引用仍可看 `v1` | `KnowledgeWeaverGitOutboxModeTest` + `test_mq_bridge.py` + 实机公网网页 |
| **TC-18** | P0 | 公开 GitHub 仓库联合入库与刷新回写 | 按分支/标签/提交导入含 `.py` + `README.md` 的公开仓 → 通过行末「⋯ → 刷新仓库」或详情页触发刷新 → 尝试导入私有仓 | 代码与设计文档联合入库；刷新由 `SYNC_PENDING` 自动回写至 `SYNCED` 且 Commit/Revision 一致；私有库请求被拒 | `KnowledgeWeaverGitOutboxModeTest` + `test_agent_tools_and_evolution.py` + `KwEvolutionAndTraces.test.tsx` |
| **TC-19** | P1 | 升级前老仓库同 Commit 文档补索引 | 对仅索引过 `.py` 的旧仓库在 Commit 未变时执行补索引/刷新 | 同 Commit 下的 `README.md` 与 `docs/*.md` 成功补入索引，再次无变更刷新保持幂等无操作 | `test_legacy_repo_doc_backfill.py` |
| **TC-20** | P0 | 文件版本链追加与跨格式族拦截 | 向 `.md` 资料追加新版 `.md` 或 `.html`；再尝试追加 `.pdf` | 同族追加复用同一 KW Source（`v1 → v2`，父修订连续）；跨族追加在写入前返回 `422 CROSS_FORMAT_VERSION_APPEND_FORBIDDEN`，原版本与 KW Source 均未改变 | `B03ApiContractAndFlowIntegrationTest` + `test_mq_bridge.py` |
| **TC-21** | P1 | 存量 `SYNC_PENDING_CONTRACT` 一键补同步 | 查看历史 `SYNC_PENDING_CONTRACT` 资料展示并在列表行内或详情页触发「立即同步」 | 展示静态「待同步索引」徽标（不计入索引中），选库区单列 `待同步`；点击后不重传文件直接建索引达「可以提问」 | `KnowledgeWeaverGitOutboxModeTest` + `KnowledgeBasesAndResources.test.tsx` + 实机 |
| **TC-22** | P0 | 单条资料归档、恢复、软删除与映射兜底 | 通过资料行末「⋯」菜单或详情页管理入口执行单条/同库双资料部分归档、全归档、恢复与软删除；另验证来源不在本地 `ks_source_map.json` 时凭 `sourceMetadataByKwId` 检索 | 归档前可搜、归档后新提问跳过（全归档返回 `INSUFFICIENT`）但旧引用仍可读、恢复后可再搜；无本地映射时仍可精准命中与引用；软删除移出活跃列表与活跃索引且 DLQ 为 `0` | `test_mq_bridge.py` + `KnowledgeBasesAndResources.test.tsx` + 实机 |

### 模块 D：问答、深度调查、引用精度与探索工具（8 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-23** | P0 | 选库器就绪度、多页/显式范围保护与 20 库上限 | 从知识库入口或旧任务「修改问题 / 调整知识库范围（`adjustScope=1`）」进入提问；覆盖 >100 库完整分页、显式 `?kbId=`（空白/多值/404/500/跨空间/已归档/ID 不一致）、清空选库与 >20 库上限 | 显示分色就绪明细；来源库与 `adjustScope=1` 保留原范围并展开选库器；失效/异常显式参数 fail-closed 不回退或扩大范围；未选库时禁用「发送提问」按钮并拦截快捷键；超过 20 个前提示且后端拒收超限请求 | `ProductRedesignUx.test.tsx` + `FrontendAuditRegressions.test.tsx` + `B05AuthorizationAndValidationTest` |
| **TC-24** | P0 | 短 Markdown 问答正文行引用优先 | 上传 4 行短 Markdown（L1 标题 + L3–L4 事实），发起 `QNA` 提问并核对持久化引用与跳转 | 答案正确；持久化 `locatorHint` 为 `#L3-L4`（**非 `#L1-L1`**），摘录为正文事实，点击跳转直接展示第 3–4 行 | `test_agent_tools_and_evolution.py` + 实机 |
| **TC-25** | P0 | 大纲「阅读片段」小节展开保留原定位 | 打开 Markdown 资料「内容」页，点击目录中 `Team Harbor SOP` 的「阅读片段」 | KW 大纲保留 `line_start=1` 并将 `line_end` 展开至小节末尾（如 `4`）；正文区标题显示 `Team Harbor SOP · 第 1 行（小节第 1–4 行）` 并展示完整标题与正文 | `test_agent_tools_and_evolution.py` + `KwEvolutionAndTraces.test.tsx` |
| **TC-26** | P0 | 深度调查（13 工具）与双版本精准变更行引用 | 对 `v1 → v2`（含局部行修改或函数签名变更）发起 `INVESTIGATION` 对比调查 | Agent 自主调用 `list_source_revisions`/`diff_versions`/`read_context`/`trace_call_graph` 等工具；回答附带双版本引用（历史 `v1` + 当前 `v2`），且均落在实际变更行（如 `#L3-L3`） | `test_agent_tools_and_evolution.py` + 实机 |
| **TC-27** | P1 | 调查过程分层展示与终态 SSE 历史回放 | 打开已完成历史任务，分别展开「查看调查过程」与「技术详情」 | 默认折叠；过程用中文清晰解释检索与比对步骤；技术详情完整加载历史 SSE 状态事件记录（非 0 条），支持复制 UUID | `KwEvolutionAndTraces.test.tsx` + `TaskDetailPage` |
| **TC-28** | P0 | 实时 SSE 流与 `Last-Event-ID` 断线重放 | 提交任务监听 Nginx SSE；断开连接后带 `Last-Event-ID` 重连 | 实时收到 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED` 帧；断线重连精准补回后续帧不丢不重 | `B05SseEventStreamIntegrationTest` + 实机 |
| **TC-29** | P0 | 证据不足拒答（`INSUFFICIENT`）与冲突检测 | ① 提库外问题或对空库提问；② 对同一条件下数值直接冲突的两份文档分别执行 QNA 和 INVESTIGATION；③ 对照同值、适用条件不同、单侧无证据三种情形 | ① 返回 `INSUFFICIENT`、0 引用并带修改问题/调范围入口；② 两种模式均返回 `CONFLICTED` 并同时引用矛盾双方；③ 不得误判冲突，证据不足时拒答 | `test_agent.py` + `ProductRedesignUx.test.tsx` |
| **TC-30** | P1 | 5 层 Diff、调用图、历史 Grep 与 Streamlit 核验 | 在 KS「对比」「探索」标签及 KW API / Streamlit（`:8501`）执行历史 Revision 对比、Grep、调用图与省略 `generation_id` 的 `/v1/evidence/{id}` | 5 层 Diff（含参数默认值变化识别）、跨文件调用图与历史 Grep 正常；省略 `generation_id` 的证据查询受 `allow_historical` 正确门控 | `test_agent_tools_and_evolution.py` + `test_api_and_cli.py` |

### 模块 E：多轮记忆、严格范围隔离与防事实泄漏（6 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-31** | P0 | 代词追问消解与 `INSUFFICIENT` 去噪 | Turn 1 问明确主题（`ANSWERED`）→ Turn 2 问库外问题（`INSUFFICIENT`）→ Turn 3 用「它」追问 Turn 1 主题 | 跳过 Turn 2 无效轮次；Turn 3 准确消解代词并给出当前库带引用回答 | `B05ApiContractAndFlowIntegrationTest` + `SessionContextLoaderTest` + 实机 |
| **TC-32** | P0 | 同会话切换知识库防旧事实串用 | 同会话先在 A 库问 A 独有事实 → 切至仅有其他活跃资料的 B 库追问该事实（分别测最近窗口与滚动摘要场景） | 理解指代但不串用 A 库事实；B 库无依据时返回 `INSUFFICIENT` 且参考来源为 `0` | `test_agent.py` + `test_mq_bridge.py` + 实机 |
| **TC-33** | P0 | 归档单条资料后同会话同库追问防泄漏 | 同库含多份资料，Turn 1 命中目标 PDF 第 2 页数值 → 归档该 PDF → 同会话同库 Turn 2 追问该数值及页码 | Turn 2 返回 `INSUFFICIENT`、0 引用，**正文与「仍待进一步核实」均不复述被归档文档的数值或页码**；Turn 1 旧引用仍可打开第 2 页 | `test_agent.py` + 实机 |
| **TC-34** | P0 | 双非空知识库双向越界隔离 | 在两座均含「可以提问」资料的库 A、B 中互相提问对方独有事实 | 双向均返回 `INSUFFICIENT`、零引用 | 实机验证 |
| **TC-35** | P1 | 长会话滚动摘要压缩（≥ 5 轮）与空库快速返回竞态 | 连续完成 5–6 轮有效问答后查库并继续追问第 1 轮主题；连续多次切换空知识库提问（覆盖 `RUNNING` 早于派发确认到达的竞态窗口） | 无 Token 溢出；`sessions.context_summary` 自动落库且 `summary_covered_turns >= 1`；空库提问 100% 走完 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED`（`INSUFFICIENT`、零引用），不卡在 `DISPATCHED` | `B05ApiContractAndFlowIntegrationTest` + `SessionContextLoaderTest` + `B07MessagingReliabilitySeamTest` + 实机 |
| **TC-36** | P0 | 活跃范围计算失败熔断与重试重算 | 故障注入使 KS 查询活跃资源范围失败（含携带 `kwSourceIds`/`sourceIds` 提示）→ 期间归档目标文档 → 恢复查询并重试 | 范围无法确认时返回可重试 `SCOPE_UNAVAILABLE`、任务滞留 `QUEUED`、KW **不启动调查且不回退旧缓存映射或原始来源提示**；恢复重试后按最新 `activeResourceIds` 排除已归档文档，返回 `INSUFFICIENT`（0 引用） | `RabbitMqAdapterTest` + `test_mq_bridge.py` + 隔离故障注入 |

### 模块 F：前端体验、三栏笔记本工作台、会话管理、竞态与响应式（5 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-37** | P1 | 首页工作台与「最近会话」分组 | `1280 × 800` 访问 `/` 检查阅读型扁平首页、侧边栏空间下拉与高亮、按 `今天 / 昨天 / 更早` 分组的「最近会话」、内联「+ 新对话」及全空间聚合知识库统计 | 信息层级克制清晰，无冗余统计卡片与裸露工程 UUID；侧边栏仅列 `ACTIVE` 空间（含归档轻提示）；首页可提问资料数跨页准确聚合；「+ 新对话」与「继续对话」直达会话 | `DashboardPage` + `AppShell.test.tsx` + `FrontendAuditRegressions.test.tsx` + 实机浏览器 |
| **TC-38** | P1 | 会话重命名与归档闭环 | 通过会话顶部「⋯」菜单或会话列表执行重命名 → `F5` 刷新 → 归档该会话 → 核查首页与默认/归档列表 | 重命名持久化；归档后移出默认列表与首页最近会话；归档列表仍可查看旧回答并跳转原文引用，且可一键「恢复会话」 | `SessionsAndTasks.test.tsx` + `FrontendAuditRegressions.test.tsx` + 实机 |
| **TC-39** | P1 | 快速切空间防乱序脏写与 SSE 取消 | 在慢网/模拟延迟下快速执行 `Space A → Space B`（含首页内联新建会话 `A → B`、`A → B → A` 及延迟失败响应）并观察成员/任务/SSE 请求 | 自动 `AbortController` 取消旧请求与 SSE，延迟返回的 Space A 响应不会覆盖 Space B 页面或强制跳转回旧空间 | `SpaceSwitchRace.test.tsx` + `SessionsAndTasks.test.tsx` + `FrontendAuditRegressions.test.tsx` |
| **TC-40** | P1 | 窄屏移动端适配、键盘导航与长标题交互 | 切换视口至 `430 × 844` 完成三栏分栏切换（`来源 / 对话 / Studio`）、选库提问与引用跳转；核查 `skip-link`、语义 landmark、`ActionMenu` 菜单键盘导航（`Enter`/`Arrow`/`Home`/`End`/`Escape`）及提问记录多行长标题行间点击 | 无横向滚动溢出，提问区首屏可达，追问与引用跳转正常；语义标签和错误 `role="alert"` 完整；`ActionMenu` 跳过禁用项并正确恢复焦点；长标题换行整块区域均可点击进入任务详情 | `AccessibilityAndStates.test.tsx` + `FrontendAuditRegressions.test.tsx` + `SessionsAndTasks.test.tsx` + `NotebookWorkspace.test.tsx` + 实机浏览器 |
| **TC-43** | P1 | 三栏笔记本工作台（来源联动、保存笔记与无音频 Studio） | 在 `1280 × 800` 进入会话页：① 核查左栏来源勾选框与中栏范围胶囊双向同步及就地添加/归档/恢复资料；② 点击回答「保存为笔记」并「存入资料库」；③ 点击引用「同屏预览」并测试跨空间 `403` 拦截；④ 在右栏 Studio 生成「结构导图（点击章节直跳原文）」与 4 项资料工坊卡片（核查无音频入口）；⑤ 切换 `VIEWER` 校验只读门控 | 左中右三栏范围严格一致且空范围禁用发送；笔记持久化且可作为 `.md` 上传入库；同屏预览遵循 `GET /resources/{id}` 鉴权保护；结构导图与 Studio 任务基于真实大纲与任务接口运行且零音频元素；`VIEWER` 禁用添加来源与 AI 生成入口 | `NotebookWorkspace.test.tsx` + 实机浏览器 |

### 模块 G：安全、幂等性与契约一致性（2 项）

| 编号 | 优先级 | 用例名称 | 测试步骤 | 预期结果 | 自动化映射 |
|---|:---:|---|---|---|---|
| **TC-41** | P0 | `Idempotency-Key` 重放与载荷冲突 | 对创建组织/空间/成员/知识库/会话/任务使用同一 `Idempotency-Key`：① 相同载荷重放；② 篡改载荷重放 | ① 返回原始资源与状态码不重复创建；② 返回 `409 CONFLICT`（`IDEMPOTENCY_PAYLOAD_CONFLICT`） | `SpaceAuthorizationAndIdempotencyTest` + `B05ApiContractAndFlowIntegrationTest` |
| **TC-42** | P0 | OpenAPI 契约同步、防注入与 XSS 防护 | 运行 `openapi:check`；提交含未知额外字段（如伪造 `ownerUserId`）的 JSON；在回答渲染中测试 `javascript:` 链接 | OpenAPI 规范 LF SHA-256 与 `schema.d.ts` 严格一致；未知字段返回 `400`；危险链接被 Markdown 渲染器安全屏蔽 | `openapi-sync.mjs` + `ProductRedesignUx.test.tsx` |

---

## 4. 专项高覆盖率设计矩阵

### 4.1 空间 RBAC 权限全矩阵（HTTP 预期码）

| 操作 / 端点 | `OWNER` | `ADMIN` | `EDITOR` | `CONTRIBUTOR` | `VIEWER` | 非成员（跨空间） |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `GET /spaces/{id}`、`GET /knowledge-bases`、`GET /resources` | `200` | `200` | `200` | `200` | `200` | `404` |
| `GET /tasks/{id}`、引用跳转 `POST /resources/{id}/context/read` | `200` | `200` | `200` | `200` | `200` | `404` |
| `POST /spaces/{id}/sessions`、`POST /spaces/{id}/tasks` | `201/202` | `201/202` | `201/202` | `201/202` | **`403`** | `404` |
| `POST /knowledge-bases/{kbId}/resources/upload`（上传/注册/追加版本） | `201` | `201` | `201` | `201` | **`403`** | `404` |
| `POST /spaces/{id}/knowledge-bases`（新建知识库） | `201` | `201` | `201` | **`403`** | **`403`** | `404` |
| `PATCH /knowledge-bases/{kbId}`（改名/归档/恢复知识库） | `200` | `200` | `200` | **`403`** | **`403`** | `404` |
| `POST /spaces/{id}/members`、`PATCH /spaces/{id}/members/{uid}`（非 OWNER） | `201/200` | `201/200` | **`403`** | **`403`** | **`403`** | `404` |
| `PATCH /spaces/{id}/members/{ownerUid}`（修改 OWNER 或授 OWNER） | `200`（非唯一）/`422`（唯一） | **`403`** | **`403`** | **`403`** | **`403`** | `404` |
| `PATCH /spaces/{teamId}`（改名/归档/恢复团队空间） | `200` | `200` | **`403`** | **`403`** | **`403`** | `404` |
| `PATCH /spaces/{personalId}`（`status=ARCHIVED`） | **`422`** | — | — | — | — | `404` |

### 4.2 核心状态机转移覆盖表

| 实体 | 合法转移路径 | 必须验证的非法/保护边界 |
|---|---|---|
| **Resource 同步态** | `SYNC_PENDING (QUEUED)` → `SYNC_PENDING (INDEXING)` → `SYNCED` / `SYNC_FAILED`；`SYNC_PENDING_CONTRACT` →（手动同步）→ `SYNC_PENDING` → `SYNCED`；网页重新导入失败保持旧版可搜并记录 `SYNC_FAILED` 错误原因 | 同步失败不删除已有 `v1` KW Source；书签为 `NOT_APPLICABLE` 不入索引队列；删除态（`DELETED`）不可再提问 |
| **Task 状态** | `QUEUED` → `DISPATCHED` → `RUNNING` → `SUCCEEDED` / `FAILED` | 范围查询失败时滞留 `QUEUED` 不进入 `RUNNING`；终态不可回退；历史任务 SSE 支持 `afterSeq=0` 完整重放 |
| **Space 状态** | `TEAM`: `ACTIVE` ↔ `ARCHIVED`；`PERSONAL`: 恒为 `ACTIVE` | `PERSONAL` 归档必须返回 `422`；`ARCHIVED` 空间隐藏出侧边栏且禁止新建 KB |
| **Session 状态** | `ACTIVE` ↔ `ARCHIVED` | `ARCHIVED` 会话移出默认列表与首页最近会话，其下历史任务与引用仍可只读核对 |

### 4.3 上传校验与格式边界负例清单

| 类别 | 负例输入 | 预期状态码与行为 |
|---|---|---|
| 大小超限 | `> 100 MiB` 流式上传 | `413 PAYLOAD_TOO_LARGE` |
| 空文件 | `0` 字节 `.md` / `.pdf` | `400 INVALID_ARGUMENT` (`EMPTY_FILE_REJECTED`) |
| 路径穿越 / 控制符 | `../secret.md`、`a/b.txt`、`bad\x00.md`、文件名超 255 字符 | `400 INVALID_ARGUMENT` |
| 扩展名不在白名单 | `.exe`、`.sh`、`.png`、无扩展名 | `415 UNSUPPORTED_MEDIA_TYPE` |
| 魔数签名伪装 | PNG/PE/ELF/PDF/ZIP 字节流改名为 `.py` / `.md` / `.html`；非 `%PDF-` 头的 `.pdf`；缺 `word/` 的假 `.docx` | `415 UNSUPPORTED_MEDIA_TYPE` |
| 非法 UTF-8 / NUL 字节 | 含 `0x00` 或非法 UTF-8 序列的 `.txt` / `.md` | `415 UNSUPPORTED_MEDIA_TYPE` |
| 跨格式族追加版本 | 向已有 `.md` 资料追加 `.pdf` / `.docx` / `.py` | `422 CROSS_FORMAT_VERSION_APPEND_FORBIDDEN`（写入前拦截，原版本零改动） |

### 4.4 并发与压力测试扩展建议（进阶覆盖）

1. **8 预取满载混跑压测**：向 `kw.commands.mutations` 连续投递 8 个大文件/仓库入库任务占满 `KW_MQ_MUTATION_PREFETCH_COUNT=8`，同时并发发起 4 条 `QNA` 任务走 `kw.commands`，验证问答首帧 `RUNNING` 延迟仍保持在秒级（< 3 秒）且无假死锁。
2. **Alembic 隔离库完整升降级**：在临时新建的空 PostgreSQL 库上执行 `alembic upgrade head` → `alembic downgrade base` → `alembic upgrade head`，确认 0001–0003 迁移表归属干净无残留。
3. **三版本趋势稳定性复测**：对同一 3 版本演化问题连续执行 5 次独立真实 LLM 调查，统计 `ANSWERED` 成功率与双/三版本引用完整率（目标 ≥ 95%）。

---

## 5. 双仓自动化回归命令与准出标准

### 5.1 一键自动化回归命令集

```powershell
# 1. KnowSphere 后端全量集成测试（当前 89 项，含 TC-07 虚拟 SMTP 闭环）
cd D:\agent\KnowSphere\backend
mvn -B test

# 2. KnowSphere 前端契约、类型、单测与生产构建（当前 120 项）
cd D:\agent\KnowSphere\frontend
pnpm run openapi:check
pnpm exec tsc --noEmit
pnpm exec vitest run
pnpm run build

# 3. KnowledgeWeaver 静态检查、全仓严格类型检查与离线全量回归（当前 599 通过 / 1 Windows 符号链接跳过 / 9 外部标记排除）
cd D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = "D:\codex\1190\KnowledgeWeaver\src"
& D:\agent\KnowledgeWeaver\.venv\Scripts\ruff.exe check src tests
& D:\agent\KnowledgeWeaver\.venv\Scripts\mypy.exe --strict src
& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe -m pytest -q -m "not service and not live_model and not e2e"

# 4. 双仓格式与空白检查
git -C D:\agent\KnowSphere diff --check
git -C D:\codex\1190\KnowledgeWeaver diff --check
```

### 5.2 缺陷分级与发版准出标准（Exit Criteria）

- **P0 阻塞级（必须 0 遗留）**：越权访问/数据泄露（跨空间、跨知识库、归档资料事实复述）、服务无法启动或崩溃、死锁或消息误进死信队列、核心上传/同步/问答/引用主链路失败、OpenAPI 契约漂移或自动化测试失败。
- **P1 严重级（发布前修复或明确签署豁免）**：状态展示不准确、失败恢复流程断裂、历史版本对比/探索工具缺项、窄屏核心按钮不可点击。
- **P2 一般级（可纳入下迭代）**：文案细节、次要视觉微调、非关键性能告警。
- **准出门槛**：
  1. 双仓自动化回归 **100% 通过**（KS 后端 89/89、KS 前端 120/120 + `openapi:check` + `vite build`、KW 静态检查与离线 599 项通过）；
  2. 模块 A–G 所有 **P0 用例 100% 实机或隔离通过**；
  3. 压测与测试收尾后，RabbitMQ 三条业务队列消费者数均为 `1`、积压为 `0`、**DLQ 为 `0`**，且测试脏数据清理完毕。

---

## 6. 只读后台交叉核验速查附录

> [!TIP]
> 浏览器表现之外，建议始终结合以下只读数据库与队列查询做交叉验证（独立事实核对）。

```powershell
# 1. RabbitMQ 队列、未确认数与死信核查
docker exec knowsphere-rabbitmq rabbitmqctl list_queues name messages messages_ready messages_unacknowledged consumers

# 2. 核查持久化引用定位行号与摘录（验证 TC-15 / TC-24 / TC-26）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT task_id, display_label, is_historical, locator_hint, left(excerpt_summary, 50) AS excerpt FROM result_references ORDER BY created_at DESC LIMIT 10;"

# 3. 核查任务终态与 INSUFFICIENT 未答项（验证 TC-29 / TC-33）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT t.id, left(t.input_question, 30) AS question, t.status, r.status_detail, left(COALESCE(r.unanswered_items_json::text, ''), 60) AS unanswered FROM tasks t LEFT JOIN task_results r ON r.task_id = t.id ORDER BY t.created_at DESC LIMIT 10;"

# 4. 核查空间归档状态与长会话滚动摘要（验证 TC-11 / TC-35）
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT id, name, type, status FROM spaces ORDER BY updated_at DESC LIMIT 10;"
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere -c "SELECT id, title, status, summary_covered_turns, left(COALESCE(context_summary, ''), 80) AS summary_preview FROM sessions ORDER BY updated_at DESC LIMIT 5;"

# 5. 核查 KW 作业状态与迁移版本（验证 TC-01 / TC-04）
docker exec knowledgeweaver-postgres-1 psql -U kw -d knowledgeweaver -c "SELECT version_num FROM alembic_version;" -c "SELECT state, count(*) FROM jobs GROUP BY state ORDER BY state;"
```
