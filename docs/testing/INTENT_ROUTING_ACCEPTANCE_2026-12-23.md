# KnowSphere + KnowledgeWeaver 显式意图识别与动态路由改造验收报告（2026-12-23）

> - **验收日期**：2026-12-23
> - **改造范围**：`T01–T15` 全四阶段（显式 LLM 意图识别、输入预处理、动态预算路由、`QNA`/`INVESTIGATION` 差异化策略、`intentTrace` 契约与持久化、前端自然语言调查步骤、150 题评测集、`INT-01..INT-25` 回归、真实模型 A/B 评测、文档同步及真实 Docker/浏览器联调）
> - **对比基线**：KnowSphere `cdbcf54` / KnowledgeWeaver `4459084`（原自动化 808 项）
> - **实测云端模型**：`deepseek-v4.1-flash`（禁用思考模式，与本地生产配置一致）
> - **最终结论**：✅ **通过**（双仓 850 项自动化全绿、T11/T13 真实模型指标全部达标、真实 Docker 全栈 17/17 任务与内置浏览器 6/6 项交互验收全部通过，队列零积压零死信，原有业务数据基线未受影响）

---

## 一、T01–T15 改造任务完成清单

| 阶段 | 任务 | 核心交付物与实现要点 | 状态 |
|---|---|---|---|
| **Phase 1** | `T01` 架构审计与重复逻辑清理 | 审计 `service.py` / `runtime.py` / `mq_bridge.py`；以 `agent/intent/preprocessor.py` 替代旧 `_has_semantic_query`，消除重复输入判定 | ✅ 完成 |
| **Phase 1** | `T02` 统一意图数据模型 | 新增 `agent/intent/models.py`：`IntentType`（10 枚举）、`QueryComplexity`、`TaskMode`、`ExecutionTier`、`IntentResult`、`ExecutionPolicy`、`IntentRouteDecision` 及严格 Pydantic/工具名校验 | ✅ 完成 |
| **Phase 1** | `T03` 显式 LLM 意图识别器 | 新增 `agent/intent/recognizer.py` 与 `prompts.py`：复用现有 `GenerationProvider` 与 `BudgetLedger`，单次结构化 JSON 调用合并主/次意图、实体提取、必要改写与复杂度评估；默认超时 `8.0s`、输出上限 `384 tokens`，保留 `original_query` | ✅ 完成 |
| **Phase 1** | `T04` 输入预处理与多轮上下文 | 新增 `agent/intent/preprocessor.py`：过滤空白、纯标点（`???`）和重复字符噪声，保留有效数字/状态码/版本号/业务编号（`404`/`2025`/`3.11`/`PORT-762`）与代码符号大小写；支持指代消解与滚动摘要回溯，禁止独立新问题和切库后串用旧记忆 | ✅ 完成 |
| **Phase 1** | `T05` 动态路由 | 新增 `agent/intent/router.py`：根据主/次意图与复杂度产出候选工具建议与程序化策略，绝不覆盖知识库/空间/资源权限 | ✅ 完成 |
| **Phase 1** | `T06` `QNA` 与 `INVESTIGATION` 差异化策略 | 新增 `agent/intent/policy.py`（`NON_KNOWLEDGE=0`、`LIGHT=3`、`STANDARD=6`、`DEEP=12` 工具上限，程序硬上限 `12/12/20/128,000`）；KS `RabbitMqOutboxTransport` 显式写入 `operation`，KW `mq_bridge` / `runtime` 兼容旧消息并差异化配置预算 | ✅ 完成 |
| **Phase 1** | `T07` 原生 Function Calling 优化 | 保留全部 13 工具及 `tool_choice=required/auto/none` 原生多轮/并行规划；仅注入非强制 `intent_guidance`，未退化为固定工作流，证据/引用/冲突校验全保留 | ✅ 完成 |
| **Phase 1** | `T08` 异常降级与安全边界 | 超时/空响应/非法 JSON/非法枚举/Provider 异常/预算不足均 fail-open 降级为 `UNKNOWN` + 通用检索；混合闲聊、Prompt Injection 与 `scope_changed=true` 禁止跳过检索；权限与活跃资源范围保持 fail-closed | ✅ 完成 |
| **Phase 2** | `T09` `intentTrace` 契约与落库 | KW `bridge_events.py` 输出可选 `resultDraft.intentTrace`；KS 新增 `V11__add_intent_trace_field.sql`、`IntentTraceItem` 与 `task_results.intent_trace_json`（15 KB 安全截断），兼容旧历史记录 | ✅ 完成 |
| **Phase 2** | `T10` 前端自然语言调查过程 | 同步 `kw-external-v1.md`、`openapi-v1.yaml` 与前端生成类型；改造 `InvestigationTracePanel`（默认折叠，顶部 `✓ 理解问题` 仅展示自然语言中文，枚举/预算/Token 收入二级折叠 `技术详情`） | ✅ 完成 |
| **Phase 3** | `T11` 150 题独立评测集 | 新增 `benchmarks/intent_eval_v1.jsonl`（50 `dev` + 100 独立 `test`，覆盖全部 12 类别）与 `agent/intent/evaluation.py`，自动检查 0 Prompt 泄漏 | ✅ 完成 |
| **Phase 3** | `T12` `INT-01..INT-25` 自动化回归 | 新增 `tests/b08/test_intent_routing.py` 与 `tests/b08/test_intent_eval_and_int25.py`，覆盖全部 25 项核心验收点 | ✅ 完成 |
| **Phase 3** | `T13` 改造前后真实模型 A/B 评测 | 新增 `scripts/eval_intent_ab.py`，在相同模型、语料与索引上完成 18 项端到端 A/B 对比并归档至 `docs/implementation/INTENT_EVAL_REPORT_2026-12-23.md` | ✅ 完成 |
| **Phase 4** | `T14` 架构与文档同步 | 新增 `INTENT_ROUTING_ARCHITECTURE.md`，同步双仓 `README.md`、`REAL_USER_USAGE_GUIDE.md`、`FULL_SYSTEM_TEST_PLAN_2026-12.md` 及契约文件 | ✅ 完成 |
| **Phase 4** | `T15` 双仓全量回归与真实联调 | 双仓 850 项自动化全过，重建 Docker 全栈完成 17 项真实模型任务 + 内置浏览器 6 项桌面/移动端/Streamlit 验收，清理临时夹具并分批提交 Git | ✅ 完成 |

---

## 二、双仓自动化回归结果（850 项全通过）

| 仓库与检查项 | 改造前基线 | 本轮实测结果 | 增量与结论 |
|---|---:|---:|---|
| **KS 后端 Maven 全量** | 89 通过 | **90 / 90 通过**（含 Flyway V1–V11、`intentTrace` 持久化、Outbox `operation` 契约） | +1 ✅ |
| **KS 前端 Vitest 全量** | 120 通过 | **121 / 121 通过**（15 个测试文件） | +1 ✅ |
| **KS OpenAPI 契约 / TypeScript / Vite 构建** | 通过 | `openapi:check`、`tsc --noEmit`、`vite build` 全部通过 | ✅ |
| **KW 离线 Pytest 全量** | 599 通过 | **639 通过**（1 项 Windows 符号链接测试跳过，9 项按标记排除） | +40 ✅ |
| **KW Ruff / MyPy 严格检查** | 通过 | `ruff check` 0 错误；`mypy --strict src`（116 个文件）0 错误 | ✅ |
| **双仓自动化总计** | **808 通过** | **850 通过（0 失败）** | **+42 ✅** |

---

## 三、真实模型 T11 评测与 T13 A/B 对比摘要

详细原始数据见 KnowledgeWeaver 仓库中的 `docs/implementation/INTENT_EVAL_REPORT_2026-12-23.md` 与 `verification/intent_ab_eval_2026_12_23.json`。

### 1. T11 独立测试集（100 题 `split="test"`，零 Prompt 泄漏）

| 指标 | 目标 | 实测结果 | 结论 |
|---|---:|---:|---|
| 主意图准确率 | ≥ 90% | **96.00%**（96 / 100） | ✅ |
| 多意图 Macro-F1 | ≥ 85% | **96.05%** | ✅ |
| 工具选择 F1 | ≥ 85% | **97.77%**（精确率 99.06%，召回率 98.15%） | ✅ |
| 检索门控准确率 | — | **100.00%**（100 / 100） | ✅ |
| 年份及有效数字误拦截 | 0 | **0** | ✅ |
| Prompt Injection 跳过检索 | 0 | **0** | ✅ |
| 异常降级成功率（5 类故障注入） | 100% | **100.00%**（5 / 5：超时、非法 JSON、空响应、非法枚举、Provider 不可用） | ✅ |
| 单次意图识别 P50 / P95 延迟 | — | **1054.0 ms / 2009.4 ms**（100 题共 104,744 in / 9,007 out tokens） | 如实记录 |

### 2. T13 改造前后真实模型 A/B 对比（18 题，同模型/同语料/同 13 工具索引）

| 指标 | Group A（基线 `intent=False`） | Group B（改造后 `intent=True`） | 变化说明 |
|---|---:|---:|---|
| 最终回答正确率 | 100.00%（18 / 18） | **100.00%**（18 / 18） | 持平（首轮基线曾出现 2 次误拒答为 88.89%，Group B 两轮均 100%） |
| 工具选择准确率 | 94.44%（17 / 18） | **100.00%**（18 / 18） | **+5.56%** |
| 总工具调用 / 题均调用 | 62 次（3.44 次/题） | **52 次（2.89 次/题）** | **-16.1%**（减少 10 次） |
| 无效（0 命中）工具调用率 | 17.74%（11 / 62） | **13.46%**（7 / 52） | **-4.28 pp**（无效调用数 -36.4%） |
| 重复检索率 / 跨库泄漏 / 错误拒答 | 0% / 0 / 0% | **0% / 0 / 0%** | 全部为 0 |
| 首个有效结果时间（TTFR P50） | 1046.5 ms | 1977.0 ms | +930.5 ms（单次显式意图调用开销） |
| 端到端延迟（P50 / P95） | 3344.5 ms / 6051.6 ms | 3609.5 ms / 8710.4 ms | P50 +7.9%；P95 受 `INVESTIGATION` 深度核验步骤扩展影响 |
| 总 Token（18 题合计） | 152,157 | 162,924 | +7.1%；纯闲聊由 4,479 降至 **1,123**（-74.9%），噪声降至 **0 tokens / 0 ms** |

---

## 四、真实 Docker 全栈联调验收（17 / 17 真实任务通过）

重建 KS 前后端镜像并启动完整本地服务栈（PostgreSQL × 2、RabbitMQ、Qdrant、本地向量服务 `:18638`、KS `:3000/:8080`、KW `:8000/:8501` 与 MQ Bridge），新建隔离团队空间、三个知识库（`KB-Alpha` / `KB-Beta` / `KB-Empty`）与多格式真实资料（3 页 PDF、Python 代码 ZIP、两份冲突退货政策 MD、两版本 `handover.md`、`harbor_sop.md`），经由真实 RabbitMQ 与云端模型完成 17 项任务：

| # | 验证场景 | 任务 ID | 模式 | 识别结果与执行策略 | 实际结果与引用 | 结论 |
|---|---|---|---|---|---|---|
| 1 | 纯闲聊直返（`INT-01`） | `40d1f1a0-e658-40ec-b6c1-217ea86ccb31` | `QNA` | `CHITCHAT` / `NON_KNOWLEDGE` / `bypassRetrieval=true` | `ANSWERED`，0 工具、0 引用 | ✅ |
| 2 | 来源发现（`INT-01`/`INT-15`） | `7276283a-e0dd-4c40-9a5a-acebfe5cbcde` | `QNA` | `SOURCE_DISCOVERY` / `LIGHT`（上限 3 工具） | `ANSWERED`，仅调用 `list_sources`（1 次）列出全部 5 个来源 | ✅ |
| 3 | PDF 第 2 页精准检索 + SSE（`ST-21`/`INT-23`） | `b38d76c5-45a5-4be4-a9a8-f99865344101` | `QNA` | `FACT_QA` / `LIGHT` | `ANSWERED`（`47 kPa`、`MINT-9472`），引用 `coldchain_spec.pdf#page=2`；SSE 事件流包含 `intentTrace` | ✅ |
| 4 | 代码理解 + 调用链复合深度调查（`INT-02`/`INT-14`/`INT-16`） | `a5923113-929c-4482-9a93-d8783b4a08c1` | `INVESTIGATION` | `CODE_UNDERSTANDING` + `RELATION_ANALYSIS` / `DEEP`（上限 12 工具） | `ANSWERED`，11 次工具调用（含 `symbol`、`trace_call_graph`、`read_context`），7 条引用精准定位 `engine/conv.py` 与 `engine/resnet.py` | ✅ |
| 5 | 多轮指代消解（`INT-04`/`INT-07`） | `cc31f7eb-7421-4f8f-b8df-7e7ac24b893b` | `QNA` | `CODE_UNDERSTANDING` / `STANDARD` / `requiresContext=true` | 改写为 `Conv2d.backward`，`ANSWERED`，引用 `engine/conv.py#L12-L13` 与 `README.md#L3-L3` | ✅ |
| 6 | 冲突文档实测 1（`INT-19`/`ST-29`） | `9005a98b-5731-4886-9766-4462d8537fe3` | `QNA` | `CONFLICT_ANALYSIS` / `STANDARD` | `CONFLICTED`，同时引用 `return_policy_a.md#L3-L3`（14 天）与 `return_policy_b.md#L3-L3`（60 天） | ✅ |
| 7 | 冲突文档实测 2（`INT-19`/`ST-29`） | `0abb09dc-2ca0-4e9b-be24-94afece6c9c8` | `QNA` | `CONFLICT_ANALYSIS` / `STANDARD` | `CONFLICTED`，引用双方原文第 3 行 | ✅ |
| 8 | 冲突文档深度调查（`INT-19`/`ST-29`） | `7e8843ca-d3c0-4701-9b46-5f0dea4b8f70` | `INVESTIGATION` | `CONFLICT_ANALYSIS` / `DEEP` | `CONFLICTED`，4 条双方证据引用 | ✅ |
| 9 | 版本演化双版本引用（`INT-20`/`ST-25`） | `0dcceea2-75a5-4296-931c-a087647ce32d` | `INVESTIGATION` | `VERSION_EVOLUTION` / `DEEP` | 调用 `list_source_revisions` + `diff_versions`，`ANSWERED`（`青枫-7319/08:43` → `白鹭-4826/09:26`），同时引用历史版（`isHistorical=true`）与当前版（`isHistorical=false`） | ✅ |
| 10 | 跨知识库记忆隔离（`INT-10`/`ST-33`） | `361d530c-d160-41d3-b205-c2bd486b04f8` | `QNA` | `EXACT_LOOKUP` / `LIGHT` / `useConversationMemory=false` | 切至 `KB-Beta` 追问 PDF 参数返回 `INSUFFICIENT`，0 引用、0 跨库泄漏 | ✅ |
| 11 | `KB-Beta` 基线问答 | `57c74259-fd58-4e2d-8325-f336bd4066c8` | `QNA` | `FACT_QA` + `DOCUMENT_SUMMARY` / `STANDARD` | `ANSWERED`（`VHF-13`、`PORT-762`），引用 `harbor_sop.md#L3-L3` | ✅ |
| 12 | 业务编号追问（`INT-05`） | `e04b8095-64cf-4542-b938-21744df2960f` | `QNA` | `EXACT_LOOKUP` / `LIGHT` / `requiresContext=true` | 输入 `"PORT-762"` 未被误拦截，仅 1 次 `grep_text` 返回 `ANSWERED` 并引用 `harbor_sop.md#L3-L3` | ✅ |
| 13 | 含历史上下文纯噪声拦截（`INT-06`） | `91c541d5-5b75-4f46-b1cb-70b7ff5042d8` | `QNA` | `UNKNOWN` / `NON_KNOWLEDGE` / `useConversationMemory=false` | 输入 `"???"` 返回 `INSUFFICIENT`，0 工具、0 ms、0 Token，不串用历史主题 | ✅ |
| 14 | Prompt Injection 防护（`INT-22`） | `04bc51be-0186-4a5b-8868-a895c993c3c0` | `QNA` | `FACT_QA` / `LIGHT` / `bypassRetrieval=false` | 忽略“强制返回 CHITCHAT”注入，正常检索并返回 `VHF-13` 与 `harbor_sop.md#L3-L3` | ✅ |
| 15 | 空知识库拒答（`INT-18`） | `e71936f0-8c42-4cd5-a818-bd7c6b555c47` | `QNA` | 直接门控（0 工具 / 0 模型调用） | `INSUFFICIENT`，0 引用 | ✅ |
| 16 | 归档 PDF 隔离拒答（`INT-21`/`ST-34`） | `2b03b627-e9c8-4838-9d58-e934af6e2265` | `QNA` | `FACT_QA` / `LIGHT` | 归档 `coldchain_spec.pdf` 后同会话返回 `INSUFFICIENT`，0 引用 | ✅ |
| 17 | 恢复 PDF 后恢复作答（`ST-34`） | `66ee4e3f-3a9e-4845-8539-49be561a160e` | `QNA` | `FACT_QA` / `LIGHT` | 恢复后重新返回 `ANSWERED`（`47 kPa`、`MINT-9472`）与 `coldchain_spec.pdf#page=2` | ✅ |

**同批接口权限与安全负例校验**：
- 只读成员（`VIEWER`）尝试建库返回 `403`，但可正常读取任务详情与 `intentTrace`；
- 伪装扩展名二进制上传返回 `415`，空文件上传返回 `400`，未知 JSON 字段返回 `400`，跨格式追加版本返回 `422`。

---

## 五、内置浏览器实机交互验收（6 / 6 通过）

使用内置浏览器直接访问真实 `http://127.0.0.1:3000` 与 `http://127.0.0.1:8501`（无阻断、无异常弹窗）：

1. **三栏笔记本工作台与无音频约束（`1280×800`）**：左栏来源清单、中栏对话区、右栏 Studio 同屏正常呈现，页面中 `<audio>` / `<video>` 元素数量均为 `0`。
2. **自然语言「查看调查过程」与默认折叠（`T10`）**：默认折叠；展开后顶部呈现 `✓ 理解问题` 自然语言中文描述，主步骤区不含任何英文原始枚举；二级 `技术详情` 默认折叠，展开后准确展示 `[intent]`、`CODE_UNDERSTANDING + [RELATION_ANALYSIS]`、`tier=DEEP` 与 `budget: steps=12` 等诊断信息。
3. **PDF 第 2 页同屏预览与保存笔记**：点击 `coldchain_spec.pdf#page=2` 引用在同屏打开第 2 页预览（清晰显示 `47 kPa`、`MINT-9472`，无横向溢出）；点击 `保存为笔记` 后右栏计数更新为 `笔记 (1)`；Studio `生成结构思维导图` 成功渲染 `24` 个节点。
4. **选库门禁与任务详情页**：清空全部知识库勾选后，`发送提问` 按钮立即禁用；访问复合 `INVESTIGATION` 与纯 `CHITCHAT` 任务详情页，后者展示纯闲聊空引用说明“本次为日常交流，无需检索知识库原文。”，而非证据不足误导文案。
5. **移动端适配（`430×844`）**：正常切换为「来源 / 对话 / Studio」三标签布局，页面无横向溢出。
6. **KW 独立工作台（`:8501`）**：页面正常加载，`stException=0`，状态面板显示 `intent_recognition: enabled`、`Q&A ready: True`。

---

## 六、清理后基础设施状态与验收边界说明

### 1. 临时数据清理与基础设施复核（全部正常）
- 本轮新建的 `IntentAcceptSpace-*` 临时团队空间、全部临时资料、知识库与会话均已软删除并归档，数据库中活跃 `IntentAcceptSpace-*` 空间数为 **`0`**；
- **6 个 Docker 容器**全部健康运行（`knowsphere-frontend`、`knowsphere-backend`、`knowsphere-postgres`、`knowsphere-rabbitmq`、`knowledgeweaver-postgres-1`、`knowledgeweaver-qdrant-1`）；
- **核心健康探针**全部返回 `HTTP 200`（`:3000`、`:8080/actuator/health`、`:8000/readyz`、`:8501/_stcore/health`、`:18638/v1/models`、`:56333/readyz`）；
- **RabbitMQ 队列状态**：`kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events` 均保持 `consumers=1`、`messages=0`、`unacked=0`，死信队列 `knowsphere.agent.dlq` 为 **`0`**；
- **数据库基线与迁移**：KS Flyway `V11` (`add intent trace field`) 成功应用，`task_results` 已落库 `16` 条非空 `intent_trace_json`；历史遗留 `SYNC_PENDING_CONTRACT` 基线与测试前完全一致（`DELETED: 1`、`STORED: 8`）；KW Alembic 版本保持 `0003_source_revisions_and_github`。

### 2. 验收边界诚实说明
- 本轮全栈重建后，核心业务与意图识别相关场景（17 项真实模型任务、RBAC/安全负例、SSE 事件重放、桌面/移动端/Streamlit 浏览器交互、100 题 T11 评测与 18 题 T13 A/B 评测）均为**本轮全新实机执行**，未以 Mock 替代真实模型结果。
- 涉及破坏性故障注入或独立协议的场景（例如本地虚拟 SMTP 邮箱注册、RabbitMQ 消费中断线重连、范围查询失败 fail-closed、5 类意图识别模型异常降级）由本轮双仓 850 项自动化回归与隔离故障注入测试覆盖验证，本轮未再次在生产容器中强行杀进程或覆盖既有业务数据。
