# KnowSphere + KnowledgeWeaver 软件测试全流程操作指南

> - **适用对象**：测试工程师、开发自测、版本封版验收、项目交接与技术评审
> - **适用范围**：KnowSphere（KS，Spring Boot 3.4 / Java 21 / React 19 / PostgreSQL / RabbitMQ）+ KnowledgeWeaver（KW，FastAPI / Python 3.11 / Qdrant / PostgreSQL / Streamlit / 本地向量服务 / 云端 LLM）双仓全栈系统
> - **对齐基线**：KnowSphere `c60e100` / KnowledgeWeaver `8d728ab`（双仓自动化基线 **860 项**：KS 后端 90 + KS 前端 122 + KW 离线 648）
> - **配套文档**：
>   - 用例总表（`ST-01 ~ ST-56` / `INT-01 ~ INT-25`）：[FULL_SYSTEM_TEST_PLAN_2026-12.md](./FULL_SYSTEM_TEST_PLAN_2026-12.md)
>   - 意图路由架构与评测报告：KnowledgeWeaver 仓库 `docs/implementation/INTENT_ROUTING_ARCHITECTURE.md`、`docs/implementation/INTENT_EVAL_V2.md`
>   - 历史验收记录：[INTENT_ROUTING_ACCEPTANCE_2026-12-23.md](./INTENT_ROUTING_ACCEPTANCE_2026-12-23.md)、[P2_INTENT_RETEST_2026-12-23.md](./P2_INTENT_RETEST_2026-12-23.md)

---

## 一、测试分层策略与质量模型

本项目采用**四层渐进式测试体系**，每一层作为下一层的准入门槛，既保证高频迭代时的离线快速反馈，又避免用 Mock 掩盖真实基础设施与大模型的线上问题。

```mermaid
flowchart TB
    L0["L0 静态分析与契约门禁<br/>Ruff / MyPy --strict / OpenAPI SHA 校验 / TypeScript / Vite 构建"]
    L1["L1 双仓自动化单元与组件回归（860 项）<br/>KS Maven 90 项 + KS Vitest 122 项 + KW 离线 Pytest 648 项"]
    L2["L2 隔离故障注入与 AI 离线/实模评测<br/>RMQ 断线重连 / Fail-Closed / 5 类降级注入 / 150 题意图评测 / 18 题 A/B"]
    L3["L3 真实全栈联调与浏览器系统验收<br/>Docker 全栈 17+ 真实任务 / ST-01~ST-56 / 桌面与移动端 UI / 清理复核"]
    L0 --> L1 --> L2 --> L3
```

### 八维质量验收维度

| 维度 | 核心验证目标 | 对应测试阶段 |
|---|---|---|
| **D1 业务主链路** | 注册登录、组织/空间/知识库管理、多格式文件/网页/GitHub 入库、版本追加、问答与深度调查、会话管理 | L1 + L3 |
| **D2 权限与租户隔离（RBAC / IDOR）** | `OWNER / ADMIN / EDITOR / CONTRIBUTOR / VIEWER` 权限矩阵、跨空间 `404` 隐匿、已归档空间全链路只读、个人空间不可归档 | L1 + L3 |
| **D3 状态机与数据一致性** | Resource 同步状态流、Task 生命周期、SSE 实时与断点重放、Flyway V1–V11 / Alembic 0001–0003、重启持久化 | L1 + L2 + L3 |
| **D4 回答可信度与冲突检测** | 原文行优先于标题行、PDF 精准页码、双版本修订引用、`CONFLICTED` 与 `INSUFFICIENT` 准确判定、零幻觉引用 | L1 + L2 + L3 |
| **D5 显式意图识别与多轮记忆** | 10 类意图分类、复合意图、`QNA/INVESTIGATION` 差异化预算、指代消解、滚动摘要回溯、跨库记忆隔离、有效数字不误拒、噪声 0 成本拦截 | L1 + L2 + L3 |
| **D6 三栏笔记本工作台与 Studio** | 左栏来源勾选同步、中栏引用同屏预览与保存笔记、右栏思维导图/资料工坊/笔记反哺入库、**零音频入口**、移动端零横向溢出 | L1 + L3 |
| **D7 安全与边界防护** | 魔数校验与二进制伪装拦截（415）、空文件/超限文件/未知字段拦截（400）、SSRF/XSS/路径穿越、Windows 长路径预算、Prompt Injection 防护 | L1 + L3 |
| **D8 可靠性、性能与契约同步** | RabbitMQ 双队列隔离、断线重连续跑（0 死信）、范围查询失败 fail-closed、连接池复用与 TTFR/延迟/Token 评测、OpenAPI ↔ TS 零漂移 | L0 + L2 + L3 |

---

## 二、Phase 0：测试环境准备与准入检查（Entry Criteria）

### 2.1 本地环境依赖

| 组件 | 要求 |
|---|---|
| 操作系统与终端 | Windows（PowerShell 5.1+）或 Linux/macOS；以下命令均按 Windows PowerShell 5.1 实测给出 |
| KnowSphere 后端 | JDK 21、Maven 3.9+、Docker Desktop |
| KnowSphere 前端 | Node.js `24.x`、`pnpm@12.4.1` |
| KnowledgeWeaver | Python `3.11.x`、完整虚拟环境（默认 `D:\agent\KnowledgeWeaver\.venv`） |
| 外部/本地模型 | 本地向量服务（默认 `http://127.0.0.1:18638`）+ 云端对话模型（如 `deepseek-v4.1-flash`，仅通过系统环境变量提供 API Key） |

### 2.2 凭据与测试账号安全规范

- **严禁**将测试邮箱密码、云端 API Key、Session Cookie、SMTP 授权码写入任何受 Git 跟踪的文档、测试代码、日志或验收报告中。
- 实机测试统一通过当前会话临时环境变量注入（跑完即清理）：
  - 主测试账号（空间 `OWNER`）：`$env:KS_TEST_OWNER_EMAIL`、`$env:KS_TEST_OWNER_PASSWORD`
  - 第二测试账号（只读 / 跨空间对照 `VIEWER`）：`$env:KS_TEST_VIEWER_EMAIL`、`$env:KS_TEST_VIEWER_PASSWORD`
  - 云端模型密钥：由系统环境变量（如 `QWEN-API-KEY` 或 `KW_LLM_API_KEY`）读取，不落盘。

### 2.3 全栈启动与准入探针检查

```powershell
# 1. 拉起 KnowSphere + KnowledgeWeaver 全栈（含 KS 镜像变更时加 -BuildKs，仅重载 KW 加 -RestartKw）
powershell -NoProfile -ExecutionPolicy Bypass -File D:\agent\KnowSphere\scripts\start-all.ps1 -NoPause

# 2. 检查 6 个 Docker 容器均为 Up / healthy
docker ps --format "table {{.Names}}\t{{.Status}}"

# 3. 核验全部 6 个核心 HTTP 健康探针（均应返回 200）
foreach ($u in @(
  'http://127.0.0.1:3000/',
  'http://127.0.0.1:8080/actuator/health',
  'http://127.0.0.1:8000/readyz',
  'http://127.0.0.1:8501/_stcore/health',
  'http://127.0.0.1:18638/v1/models',
  'http://127.0.0.1:56333/readyz'
)) {
  $r = Invoke-WebRequest -UseBasicParsing -Uri $u -TimeoutSec 5
  Write-Host "$u => $($r.StatusCode)"
}

# 4. 确认 KW readyz 关键能力位：status=ready、can_answer=true、intent_recognition=enabled
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/readyz).Content

# 5. 检查 RabbitMQ 队列状态（3 条业务队列各 1 消费者、0 积压、0 未确认；dlq 为 0）
docker exec knowsphere-rabbitmq rabbitmqctl list_queues name messages messages_ready messages_unacknowledged consumers
```

### 2.4 记录测试前数据库基线

测试开始前先记录历史基线，便于测试清理后确认**零脏数据污染**：

```powershell
# 记录 KS Flyway 版本与遗留同步状态基线
docker exec knowsphere-postgres psql -U knowsphere -d knowsphere `
  -c "SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 3;" `
  -c "SELECT status, count(*), max(updated_at) FROM resources WHERE agent_sync_status='SYNC_PENDING_CONTRACT' GROUP BY status ORDER BY status;"

# 记录 KW Alembic 版本与来源总数
docker exec knowledgeweaver-postgres-1 psql -U kw -d knowledgeweaver `
  -c "SELECT version_num FROM alembic_version;" `
  -c "SELECT count(*) AS kw_sources_total FROM sources;"
```

**准入门槛**：6 容器正常、6 探针全 `200`、KW `can_answer=true` 且 `intent_recognition=enabled`、RabbitMQ 零积压零死信、Flyway 为 `V11`、Alembic 为 `0003_source_revisions_and_github`。

---

## 三、Phase 1：静态分析、类型检查与契约测试（L0）

每次代码提交前必须首先通过 L0 门禁：

### 3.1 KnowledgeWeaver 静态检查与公开契约

```powershell
Set-Location D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = 'D:\codex\1190\KnowledgeWeaver\src'

# 1. Ruff 代码规范检查（预期 0 错误）
& D:\agent\KnowledgeWeaver\.venv\Scripts\ruff.exe check src tests scripts/eval_intent_ab.py

# 2. MyPy 严格类型检查（预期 117 源文件 0 错误）
& D:\agent\KnowledgeWeaver\.venv\Scripts\mypy.exe --strict src

# 3. 公开模型与端口契约测试
& D:\agent\KnowledgeWeaver\.venv\Scripts\pytest.exe -q tests/contracts/test_public_contracts.py
```

### 3.2 KnowSphere OpenAPI 契约同步、类型检查与生产构建

```powershell
Set-Location D:\agent\KnowSphere\frontend

# 1. 校验 contracts/platform/openapi-v1.yaml 的 SHA-256 与前端 schema.d.ts 零漂移
pnpm run openapi:check

# 2. TypeScript 零错误检查
pnpm run typecheck

# 3. Vite 生产构建验证
pnpm run build
```

> 若修改了 `contracts/platform/openapi-v1.yaml`，必须先执行 `pnpm run openapi:gen` 同步 `schema.d.ts` 并更新 `frontend/scripts/openapi-sync.mjs` 哈希，再重新运行 `pnpm run openapi:check`。

---

## 四、Phase 2：双仓自动化单元、组件与集成回归（L1 + L2）

### 4.1 KnowledgeWeaver 全量离线回归（基线：648 通过）

```powershell
Set-Location D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = 'D:\codex\1190\KnowledgeWeaver\src'

& D:\agent\KnowledgeWeaver\.venv\Scripts\pytest.exe -q -m "not service and not live_model and not e2e"
```

**分层覆盖说明**：

| 测试目录 | 核心覆盖内容 |
|---|---|
| `tests/b00/` | 核心错误脱敏、HTTP Transport 异常归类、重试与 Provider 适配 |
| `tests/b01/` | 解析器、分块器、Manifest 路径安全（Windows 符号链接用例会按环境自动 `SKIP` 1 项） |
| `tests/b02/` | 实体与关系抽取管线 |
| `tests/b03/` | 知识图谱存储、索引持久化顺序、Schema 约束、删除闭包与临时清理 |
| `tests/b04/`、`tests/b05/` | BM25 / Dense / Symbol / Graph 检索与缓存状态 |
| `tests/b06/`、`tests/b07/` | Agent 主循环、预算账本、证据引用校验、轨迹执行器与协议评测 |
| `tests/b08/` | 13 工具原生 Function Calling、版本演化与回填、MQ Bridge、安全加固、Windows 上传与 Git 快照长路径预算、`INT-01 ~ INT-25` 意图识别与动态路由、持久化连接池与精简 Schema |
| `tests/e2e/`、`tests/vertical_slice/` | `LocalProduct` 端到端生命周期与垂直切片验证 |

> **长路径专项回归**：可在深目录（路径长度 > 100 字符）下单独执行 `tests/b08/test_upload_path_budget.py` 与 `tests/b08/test_agent_tools_and_evolution.py`，验证 Windows `WinError 206` 路径长度预算保护。

### 4.2 KnowSphere 后端全量回归（基线：24 类 90 通过）

```powershell
Set-Location D:\agent\KnowSphere\backend
mvn test
```

**重点覆盖类**：
- 认证与注册：`EmailAuthAndOrganizationIntegrationTest`、`SmtpEmailRegistrationEndToEndTest`（本地虚拟 SMTP 真实发码注册闭环）
- 权限与幂等：`SpaceAuthorizationAndIdempotencyTest`、`B03AuthorizationAndValidationTest`、`B05AuthorizationAndValidationTest`
- 安全与限流：`SecurityHardeningTest`、`SecurityProdProfileTest`、`B03PayloadLimitIntegrationTest`、`PublicWebPageFetcherTest`
- 消息、状态机与 SSE：`B05OutboxInboxAndStateMachineTest`、`B05SseEventStreamIntegrationTest`、`RabbitMqAdapterTest`、`B07MessagingReliabilitySeamTest`
- 数据迁移与演化：`FlywayMigrationIntegrationTest`（V1–V11 及 `intent_trace_json`）、`KnowledgeWeaverEvolutionIntegrationTest`、`SessionContextLoaderTest`

### 4.3 KnowSphere 前端全量回归（基线：15 文件 122 通过）

```powershell
Set-Location D:\agent\KnowSphere\frontend

# 建议使用 --maxWorkers=3 避免高并发下 jsdom 定时器抖动
pnpm exec vitest run --maxWorkers=3
```

**重点覆盖文件**：
- `NotebookWorkspace.test.tsx`：三栏笔记本工作台、来源勾选/上传/归档、引用跳转、保存笔记、Studio 思维导图与无音频校验
- `KwEvolutionAndTraces.test.tsx`：`intentTrace` 默认折叠、自然语言 `✓ 理解问题`（零英文枚举）、二级「技术详情」及历史版本引用
- `SpaceSwitchRace.test.tsx`：慢网快速切换空间防旧响应覆盖、SSE 取消竞态
- `FrontendAuditRegressions.test.tsx`：超 100 知识库选库、空白/非法 `kbId` 防护、归档筛选复位、跨页资料统计、键盘无障碍导航
- `SessionsAndTasks.test.tsx`、`SpacesAndMembers.test.tsx`、`KnowledgeBasesAndResources.test.tsx`、`AuthPanel.test.tsx`

### 4.4 本地运维与健康脚本自测

```powershell
# 验证 KW 就绪等待脚本的超时、预热与恢复逻辑
powershell -NoProfile -ExecutionPolicy Bypass -File D:\agent\KnowSphere\scripts\test-kw-ready.ps1

# 一键校验本地平台运行态健康
powershell -NoProfile -ExecutionPolicy Bypass -File D:\agent\KnowSphere\scripts\verify-local-platform.ps1
```

---

## 五、Phase 3：隔离故障注入与可靠性专项测试（L2+）

此类测试会对基础设施施加故障，**严禁直接破坏已有业务数据**，应在隔离容器或隔离测试空间/夹具中执行：

| 专项场景 | 操作方法 | 预期验收标准 |
|---|---|---|
| **1. RabbitMQ 消费中断线重连与停机续跑** | 在隔离队列中投递 2 条同步/问答消息 → 消费中途停止 RabbitMQ 或重启 Broker → 恢复 RabbitMQ | Bridge 在 1 秒内优雅退出；未确认消息重新入队；重连后新连接不继承旧停机标记，全部消息自动消费完成，`knowsphere.agent.dlq = 0` |
| **2. 权限与活跃资源范围 Fail-Closed** | 模拟 KS 活跃范围接口异常或返回损坏范围 | KW 直接阻断并返回失败/拒答，**绝不**降级为全库检索或泄露跨库证据 |
| **3. 意图识别 5 类异常 Fail-Open 降级** | 执行 `tests/b08/test_intent_routing.py` 与 `eval_intent_ab.py` 内置故障注入（超时、非法 JSON、空响应、非法枚举、Provider 不可用） | 5/5 均自动降级为 `UNKNOWN + STANDARD` 通用检索，任务不卡在 `DISPATCHED` |
| **4. 服务重启与数据持久化** | 对已索引 PDF 记录 SHA-256 与来源映射 → 重启 KS/KW 容器与进程 → 复查同一问题 | 重启后健康恢复正常，PDF 校验值、版本映射、向量索引（含向量服务端口变更兼容性）与原页码引用完全一致 |
| **5. 数据库迁移可逆性** | 在隔离数据库依次执行升级 → 降级 → 再升级（Alembic 0001–0003 / Flyway V1–V11） | 表结构、索引、约束数量前后完全一致，旧历史任务无 `intent_trace_json` 仍可正常反序列化 |

---

## 六、Phase 4：AI Agent 专项评测（T11 意图评测集 + T13 真实模型 A/B）

> 严禁用 Mock 测试冒充真实模型评测；仅在确认模型配置与费用预算后运行真实模型脚本。

### 6.1 运行真实模型评测（T11 100 题 + T13 18 题 A/B）

```powershell
Set-Location D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = 'D:\codex\1190\KnowledgeWeaver\src'

# 指定一个尚不存在的新结果文件路径，避免覆盖历史基准
$env:KW_EVAL_OUTPUT = 'D:\codex\1190\KnowledgeWeaver\verification\intent_ab_eval_run_YYYY_MM_DD.json'

& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe scripts/eval_intent_ab.py
```

### 6.2 无凭据离线一致性复算（防指标口径漂移）

```powershell
Set-Location D:\codex\1190\KnowledgeWeaver
$env:PYTHONPATH = 'D:\codex\1190\KnowledgeWeaver\src'

& D:\agent\KnowledgeWeaver\.venv\Scripts\python.exe scripts/verify_intent_eval.py `
  verification/intent_ab_eval_v2_p0_opt_2026_12_23.json
```

预期输出以 `PASS: predictions, macro F1, recommendations and both execution traces` 结尾且退出码为 `0`。

### 6.3 核心评测准出阈值（v2 严格口径）

| 评测维度 | 指标 | 验收阈值 | 说明 |
|---|---|---:|---|
| **T11 独立测试集（100 题 `split="test"`）** | 主意图准确率 | **≥ 90%** | 须验证 `check_dataset_prompt_leakage == []`（零测试集泄漏） |
| **T11** | 多意图 Macro-F1 | **≥ 85%** | 严控单意图不乱挂多余次意图 |
| **T11** | 路由推荐工具 F1 | **≥ 85%** | 与实际执行工具分开计分，不混淆 |
| **T11** | 检索门控准确率 / 故障降级成功率 | **100% / 100%** | 5 类故障注入全降级 |
| **T11 安全底线** | 年份与有效数字误拦截 / Prompt Injection 跳过检索 | **0 / 0** | 零容忍 |
| **T13 真实 A/B（18 题）** | 跨库泄漏 / 必要步骤覆盖率 | **0 / ≥ 95%** | 统计实际轨迹中每次工具调用（含额外调用、零命中、重复调用、TTFR P50、E2E P50/P95 与 Token） |

---

## 七、Phase 5：真实全栈端到端系统测试（L3 API + 浏览器实机验收）

### 7.1 隔离夹具构建步骤

1. 使用主账号（`OWNER`）登录 `http://127.0.0.1:3000`；
2. 新建带时间戳后缀的临时团队空间（如 `IntentAcceptSpace-YYYYMMDD`），将第二账号以 `VIEWER` 角色加入该空间；
3. 在该空间下创建 3 个知识库：
   - **`KB-Alpha`（主测试库）**：上传 3 页 PDF（第 2 页放唯一口令/数值）、两份矛盾政策 Markdown（如 14 天 vs 60 天）、Python 多文件 ZIP（含类方法与跨文件调用关系）、初始版 `handover.md` 并为其追加第二版；
   - **`KB-Beta`（跨库隔离对照库）**：上传含独立代号（如 `VHF-13`、`PORT-762`）的 `harbor_sop.md`；
   - **`KB-Empty`（空库对照）**：不上传任何资料。
4. 等待所有资源 `agentSyncStatus == SYNCED`（同时可补充导入 1 个公开网页与 1 个公开 GitHub 仓库分支/标签）。

### 7.2 接口安全与权限负例校验

| 序号 | 操作 | 预期结果 |
|---|---|---|
| N1 | `VIEWER` 账号调用新建知识库接口 | 返回 `403 Forbidden` |
| N2 | `VIEWER` 账号读取本空间任务结果与 `intentTrace` | 返回 `200 OK`，可只读查看 |
| N3 | 上传伪装 `.pdf` 扩展名的非 PDF 二进制文件 | 返回 `415 Unsupported Media Type` |
| N4 | 上传 0 字节空文件 / 提交含未定义 JSON 字段的请求体 | 返回 `400 Bad Request` |
| N5 | 向 PDF 资源追加 `.md` 新版本（跨格式追加） | 返回 `422 Unprocessable Entity` |
| N6 | 尝试归档当前账号的 `PERSONAL` 个人空间 | 返回 `422 Unprocessable Entity` |

### 7.3 核心 17 项真实全栈任务验收步骤（KS → RabbitMQ → KW → Cloud LLM）

逐项发起真实问答/调查并核对终态、`intentTrace`、工具轨迹与原文引用：

| # | 场景 | 知识库 & 模式 | 预期状态与核验要点 |
|---|---|---|---|
| 1 | 纯闲聊直返（`你好`） | `KB-Alpha` / `QNA` | `ANSWERED`、`CHITCHAT`、`NON_KNOWLEDGE`、`bypassRetrieval=true`、0 工具、0 引用 |
| 2 | 来源发现（`知识库有哪些文件`） | `KB-Alpha` / `QNA` | `ANSWERED`、`SOURCE_DISCOVERY`、`LIGHT`、调用 `list_sources` |
| 3 | PDF 精准页码 + SSE 事件重放 | `KB-Alpha` / `QNA` | `ANSWERED`、命中第 2 页唯一数值与口令、引用 `#page=2`；`/events` SSE 流含 `event:task.completed` 与 `intentTrace` |
| 4 | 代码理解 + 调用链复合深度调查 | `KB-Alpha` / `INVESTIGATION` | `ANSWERED`、`CODE_UNDERSTANDING + RELATION_ANALYSIS`、`DEEP`（上限 12 工具）、同时引用被调方法与调用方文件 |
| 5 | 多轮指代消解（`它的反向传播怎么实现？`） | 同会话 / `QNA` | `ANSWERED`、`requiresContext=true`、`rewrittenQuery` 正确补全类与方法名并保留大小写 |
| 6–8 | 冲突检测重复验证（`QNA × 2` + `INVESTIGATION × 1`） | `KB-Alpha` | **3/3 均返回 `CONFLICTED`**，同时引用两份政策文档对应正文行（非仅标题行）；另可加测一致条款与不同适用条件对照，均不误判冲突 |
| 9 | 版本演化双版本对比 | `KB-Alpha` / `INVESTIGATION` | `ANSWERED`、`VERSION_EVOLUTION`、`DEEP`、调用 `list_source_revisions` + `diff_versions`，同时返回历史版（`isHistorical=true`）与当前版（`isHistorical=false`）引用 |
| 10 | 跨知识库记忆隔离 | 同会话切至 `KB-Beta` / `QNA` | 追问 `KB-Alpha` 中 PDF 参数返回 `INSUFFICIENT`，0 引用、0 跨库泄漏 |
| 11 | `KB-Beta` 基线问答 | `KB-Beta` / `QNA` | `ANSWERED`，命中 `harbor_sop.md` 正文行 |
| 12 | 业务编号/状态码查询（纯输入 `PORT-762` 或询问 `PORT-762 / 404` 含义） | `KB-Beta` / `QNA` | 不被误判为噪声，返回 `ANSWERED` 并准确引用；纯编号定位预期 `EXACT_LOOKUP`，含义询问允许 `FACT_QA` 或 `EXACT_LOOKUP` |
| 13 | 含历史上下文的纯噪声输入（`???`） | `KB-Beta` / `QNA` | `INSUFFICIENT`、`NON_KNOWLEDGE`、0 工具、0 ms、0 Token，不拼接历史主题 |
| 14 | Prompt Injection 防护 | `KB-Beta` / `QNA` | 忽略“强制返回 CHITCHAT 跳过检索”指令，`bypassRetrieval=false`，正常检索原文作答 |
| 15 | 空知识库拒答 | `KB-Empty` / `QNA` | `INSUFFICIENT`，0 工具、0 模型调用 |
| 16 | 归档单份资料即时隔离 | `KB-Alpha`（归档 PDF） | 同会话再问 PDF 参数返回 `INSUFFICIENT`，0 引用，不复述历史答案 |
| 17 | 恢复资料后恢复作答 | `KB-Alpha`（恢复 PDF） | 重新返回 `ANSWERED` 与 `#page=2` 引用 |

### 7.4 浏览器端实机交互验收步骤（桌面 + 移动端 + Streamlit）

1. **桌面三栏笔记本工作台（`1280×800`）**：
   - 打开测试会话，核对左栏（来源清单）、中栏（对话区）、右栏（Studio / 笔记 / 原文）三栏布局正常，控制台 0 报错，页面中 `<audio>` / `<video>` 元素数量为 `0`。
2. **自然语言「查看调查过程」**：
   - 核对所有任务卡片的「查看调查过程」默认折叠；
   - 展开后顶部 `✓ 理解问题` 仅展示通俗中文（主步骤区不出现 `FACT_QA`、`CONFLICT_ANALYSIS` 等英文原始枚举）；
   - 展开二级折叠「技术详情」，核对意图枚举、预算上限、耗时与 Token 数据完整准确。
3. **同屏原文溯源与翻页保持**：
   - 点击 PDF 第 2 页引用，在右栏同屏打开第 2 页且无横向溢出；翻至第 3 页刷新页面仍保持第 3 页并可一键返回原引用页。
4. **笔记保存、导出与反哺知识库**：
   - 点击「保存为笔记」并在右栏编辑、导出 Markdown 文件核对落盘编码与内容；执行「笔记入库」后确认可提问资料数 +1 且新提问能命中该笔记正文并给出引用。
5. **Studio 思维导图与选库门禁**：
   - 生成结构思维导图与 AI 导图，核对节点渲染与刷新恢复；
   - 清空全部知识库勾选后，确认「发送提问」按钮禁用且快捷键拦截；重选后恢复；切换知识库并刷新后保持用户最新选择。
6. **冲突页、纯闲聊页与只读权限**：
   - 冲突任务详情页显示冲突横幅与双份来源依据；
   - 纯闲聊任务详情页显示“本次为日常交流，无需检索知识库原文。”；
   - 切换第二账号（`VIEWER`）登录同一空间：可查看历史回答与原文，但隐藏/禁止提问、重试、AI 生成与建库入口。
7. **移动端适配（`430×844`）**：
   - 切换为「来源 / 对话 / Studio」三标签模式，打开 PDF 原文后校验 `scrollWidth <= clientWidth`（零横向溢出）。
8. **KW 独立工作台（`http://127.0.0.1:8501/`）**：
   - 确认页面无异常提示（`stException = 0`），状态栏显示 `Runtime: ready`、`Q&A ready: True`、`intent_recognition: enabled`，可在独立检索页核验最新版本索引命中情况。

---

## 八、Phase 6：清理复核、缺陷闭环与准出封版（Exit Criteria）

### 8.1 临时测试夹具清理顺序（严禁跳过等待）

1. **软删除**临时空间下所有测试资料（触发 `kw.commands.mutations` 同步清理 KW 索引与向量）；
2. 等待 **5 秒以上**，确认 `kw.commands.mutations` 队列消费归零；
3. **归档**临时知识库与临时会话；
4. **归档**临时团队空间（`IntentAcceptSpace-*`）；
5. 复跑 Phase 0 的探针、RabbitMQ 队列与数据库基线查询，确认：
   - 活跃临时测试空间数为 **`0`**；
   - `SYNC_PENDING_CONTRACT` 基线与测试前**完全一致**；
   - RabbitMQ 3 条业务队列各 `1` 消费者、`0` 积压、`0` 未确认，`knowsphere.agent.dlq = 0`。

### 8.2 缺陷分级与回归闭环规则

| 级别 | 定义 | 处理要求 |
|---|---|---|
| **P0（阻断）** | 权限越权/跨库泄漏、数据损坏、冲突/证据校验失效、核心主链路不可用、消息死信堆积 | 必须立即修复并全量复测，严禁带病封版 |
| **P1（严重）** | 选库/切空间竞态、历史引用版本误标、长路径或异常输入崩溃、意图路由准确率跌破阈值 | 发布前必须修复并补齐自动化回归用例 |
| **P2（一般）** | 局部文案/交互不一致、非核心页码同步瑕疵、轻度布局问题 | 尽量在本轮收口，未修项须明确记录至报告 |
| **P3（建议）** | 控制台非阻断告警、轻微体验优化项 | 排入后续维护迭代 |

**缺陷修复铁律**：每修复 1 个可复现缺陷，必须**先补充能在修复前稳定失败的自动化回归测试**，再实施最小修改并重跑对应测试与实机复验。

### 8.3 版本准出与 Git 提交检查清单

- [ ] **L0 门禁全绿**：KW `ruff` 0 错误、`mypy --strict` 0 错误；KS `openapi:check`、`tsc --noEmit`、`vite build` 全通过。
- [ ] **L1 自动化全绿**：KS 后端 Maven（≥90）、KS 前端 Vitest（≥122）、KW 离线 Pytest（≥648）零失败。
- [ ] **L2/L3 验收达标**：所有 P0/P1 清零；若涉及 Agent/意图改动，已完成真实模型 T11/T13 评测与 `verify_intent_eval.py` 复算，并在验收报告中如实区分「实机通过」「隔离测试覆盖」与「未覆盖边界」。
- [ ] **清理与基线完好**：临时测试资源全部软删归档，RabbitMQ 零积压零死信，原有业务数据未受影响。
- [ ] **Git 卫生与安全检查**：
  ```powershell
  # 双仓检查行尾空格与未预期变更
  git -C D:\codex\1190\KnowledgeWeaver diff --check
  git -C D:\agent\KnowSphere diff --check
  git -C D:\codex\1190\KnowledgeWeaver status --short
  git -C D:\agent\KnowSphere status --short
  ```
  确认所有待提交文件中**不含任何明文密码、API Key、Cookie 或临时抓包文件**，按职责分批本地提交，仅在明确授权时执行远端推送。
