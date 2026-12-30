# KnowSphere + KnowledgeWeaver 独立零复用全量重测报告（2026-12-29）

> **测试原则**：**零复用任何历史验收结果、零修改产品代码、零执行 Git 提交/推送**。全部自动化测试、Docker 全栈重建部署、真实 Qdrant + 1024 维 Embedding 跨语种检索、云端 T11/T13 与 642 次配对按需路由 A/B 评测、ST-01～ST-56 实机 API/隔离故障测试与内置 Chromium 全界面验收均于 **2026-12-29** 从零重新执行。
> **最终结论**：**有条件通过（建议修复新发现的 2 项 P1 与 1 项 P2 问题后再封版）**。Codex 2026-12-29 的 5 笔 KW 提交（`d4df4a9`～`d75b9bf`）在自动化、真实向量跨语种、云端 A/B、表格/单位前置冲突与调用方向路由上验证有效；但独立实机联调与全栈压力测试新暴露出 **2 项可复现 P1 缺陷**（核心检索工具 `symbol` 缺 `query` 导致整任务 `FAILED` 崩溃；闲聊后追问在已命中原文下误拒答）和 **1 项 P2 路由缺口**（带空格中文精确查找未命中本地快速路径）。

---

## 1. 受测代码与实机运行基线

| 项目 | 实测值 |
|---|---|
| KnowSphere (`D:\agent\KnowSphere`) | 分支 `integration`，基线 `b83ed57` + 本地未提交整改工作区（本轮只读未改源码，`git diff --check = 0`） |
| KnowledgeWeaver (`D:\codex\1190\KnowledgeWeaver`) | 分支 `task/b08-product`，最新提交 `d75b9bf`（含 `d4df4a9`、`f0b65c3`、`2fc997a`、`1d13db0`、`d75b9bf`；`git diff --check = 0`） |
| 实机加载 KW 模块路径 | `D:\codex\1190\KnowledgeWeaver\src\knowledge_weaver\__init__.py` |
| 全栈重建与 7 项健康探针 | 6 个 Docker 容器均从已退出状态完整重建并拉起；`:3000`、`:8080/actuator/health`、`:8000/readyz`（`can_answer=true`）、`:8501/_stcore/health`、`:56333/readyz`、`:18638/v1/models`（1024 维）、`:15672` 全部 HTTP `200` |
| 云端模型配置 | `deepseek-v4.1-flash`（`https://maas.qianwenaiapi.com/compatible-mode/v1`，`disable_thinking=true`，密钥仅通过环境变量注入，未落盘） |
| 本轮真实 KS → KW 任务总数 | **65 项**（61 项 API 任务 + 1 项 `ST-04` 并发任务 + 3 项浏览器实时任务），跨库引用泄漏 `0`，Mock 结果 `0` |

---

## 2. 本轮独立重测新发现的问题清单

| 优先级 | 问题 | 实测证据（任务 ID / 现象） | 代码根因定位 | 修复建议 |
|---|---|---|---|---|
| **P1** | **核心检索工具 `symbol` 缺少 `query` 参数时直接导致整个任务 `FAILED` 崩溃（无 Schema 自动修复）** | 概念性中文代码问答第 3 轮任务 `9d31cd4a-f2c8-45d4-b518-d63d3ad4d383` 返回 `status=FAILED`，`error.code=SCHEMA_INVALID`，`message="invalid arguments for tool 'symbol': 'query' is a required property"`（3 次仅 2/3 成功） | [service.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/service.py) 中 `is_recoverable_ext_arg_err` 仅允许对 `extended_registry` 扩展工具触发 schema 修复重试，对 `symbol`/`bm25`/`dense`/`entity`/`graph` 核心工具遇到参数缺失直接抛出异常终止任务 | 将核心检索工具也纳入有限次（≤2 次）Schema 修复重试，并在 `symbol` 传入 `symbol` 而缺 `query` 时允许容错回填 `query=symbol` |
| **P1** | **闲聊（`CHITCHAT`）后紧跟事实追问在 `dense` 第 1 位已命中精确原文的情况下仍误拒答** | 会话中 Turn 4 为 `你好`（本地 `CHITCHAT`），Turn 5 问“上一轮提到的无线电频道是什么？”（任务 `a259c368-54bc-4ee2-af22-fcf0be993ace`）：意图识别已正确改写为“Team Harbor 的应急无线电频道是什么？”，且 Step 1 `dense` 已召回 8 条证据（首位即 `harbor.md` 含 `VHF-13` 的 `987df4bd-...`），但 Turn 2 模型因把“上一轮”字面绑定到 Turn 4 闲聊而返回 `INSUFFICIENT`，且 `fact_recheck` 未触发补救 | [service.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/service.py) 中对 `CHITCHAT` 后的上下文指代与 `fact_recheck` 触发条件存在漏网场景 | 对 `rewritten_query` 已明确指向具体实体且 `offered_evidence_ids` 非空但模型返回 `insufficient` 的 `FACT_QA` 统一触发一次 `fact_recheck`，并在上下文窗口中过滤纯 `CHITCHAT` 轮次对“上一轮”的干扰 |
| **P2** | **按需本地路由 `_LITERAL` 正则漏掉中文动词后的空格，导致“查找 PORT-762”退回云端模型路由** | 任务 `50d8fd0b-9345-4d6d-ba9a-16b081b2b013`（`查找 PORT-762`）触发云端 `deepseek-v4.1-flash` 意图调用（耗时 `1,328 ms`，消耗 `705` 输入 Token），未走 0 ms 本地路径 | [router.py (L182-L185)](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/router.py#L182-L185) 中 `_LITERAL` 在 `精确查找\|查找\|搜索\|定位` 后缺少 `\s*`，仅匹配无空格的 `查找PORT-762` | 在中文精确查找前缀后补上 `\s*`（与英文 `find\s+` 对齐），并补充带空格的回归单测 |
| **P3（观察项）** | 前端测试在多任务 CPU 满载争抢下出现 5000ms 超时；存在既有 `React.lazy()` `act(...)` 警告 | 与 Maven + KW Pytest 并发执行时，Vitest 第 3 轮出现 4 项 5000ms 超时；独立无争抢连跑 3 轮全部 `140/140 × 3` 通过（约 33s/轮）。`KnowledgeBasesAndResources.test.tsx` 与 `KwEvolutionAndTraces.test.tsx` 存在 39 条既有 `React.lazy()` `act(...)` 告警 | 见 `KnowledgeBasesAndResources.test.tsx`、`KwEvolutionAndTraces.test.tsx` | 如需在低配/高并发 CI 下稳定通过，可为慢渲染交互用例预热 lazy 路由或包裹异步渲染等待 |
| **P3（观察项）** | 642 次配对按需评测中 B 组出现 1/321 合成遗漏；中文标题笔记入库后引用展示文件名截断为数字 | 642 次配对评测 B 组 `P034` Trial 2（`routing_mode=model`）工具调用完全严格（`F1=1.0`），但最终合成漏写复合问题后半句 `30s` 超时；浏览器实测将纯中文+数字笔记 `笔记反哺29` 存入资料库后，引用位置显示 `29.md · 第 3 行`（回答内容 `NOTE-FEEDBACK-2909` 与行号正确） | 随机 LLM 合成波动；笔记入库文件名清洗逻辑剥离非 ASCII 字符 | 记录为观察项，中文笔记文件名可保留 Unicode 或展示 `displayName` |

---

## 3. 全量自动化与静态门禁重测（合计 1,030 项通过，0 失败）

| 仓库 | 检查项 | 2026-12-29 实测结果 |
|---|---|---|
| **KS 后端** | `mvn -f backend/pom.xml -B -o test` | ✅ **97 run, 0 failures, 0 errors, 0 skipped**（3m05s） |
| **KS 前端** | `pnpm run openapi:check` / `tsc --noEmit` / `pnpm run build` | ✅ 全部通过（构建 5.56s） |
| **KS 前端** | 裸并发 `pnpm exec vitest run`（并发争抢 3 轮 / 独立无争抢 3 轮） | ⚠️ 争抢第 3 轮 4 项超时；✅ **无争抢 3 轮全部 17 文件 140/140 × 3 通过**（~33s/轮） |
| **KW 静态与脚本** | `ruff check src tests` / `mypy --strict src/knowledge_weaver` / `scripts/test-kw-embed-port.ps1` | ✅ Ruff `0`、MyPy **117 files `0` 错**、端口脚本 `PASS` |
| **KW 离线回归** | `pytest -p no:cacheprovider -q -m "not service and not live_model and not e2e"` | ✅ **793 passed, 0 failed, 1 skipped（Windows symlink）, 9 deselected, 21 warnings**（5m10s） |
| **双仓 Git** | `git diff --check` | ✅ KS `0`、KW `0` |

---

## 4. 真实向量跨语种检索与全新云端 A/B 评测（零复用）

### 4.1 独立全新 30 题真实 Qdrant + 1024 维 Embedding 跨语种检索
- 数据集：30 篇全新未见英文技术规范 + 6 篇共享中文关键词（温度/压力/频率/电压/风速/阈值）的中文干扰文档，写入独立临时 Qdrant 集合（测完即删），使用真实本地 `:18638` 1024 维 `kw-acceptance-embedding`。
- 留痕文件：[retest29-qdrant-xling.json](file:///D:/agent/KnowSphere/var/retest29-qdrant-xling.json)
- 实测结果：**Top-1 命中 `30/30`（100.0%）**，**Top-4 命中 `30/30`（100.0%）**，**中文干扰项排第 1 次数 `0`**，总耗时 `6,905 ms`。

### 4.2 全新云端 T11（100 题）+ T13（18 题 A/B）评测
- 留痕文件：[retest29-intent-ab-20261229-180605.json](file:///D:/agent/KnowSphere/var/retest29-intent-ab-20261229-180605.json)（`verify_intent_eval.py = PASS`）
- **T11（100 题独立测试集）**：主意图准确率 **94.00%**（≥90%）、多意图 Macro-F1 **91.78%**（≥85%）、推荐工具 F1 **94.59%**（≥85%）、检索门控 **100.00%**、有效数字误拦 **0**、注入绕过 **0**、异常降级 **5/5（100%）**、P50/P95 **`742.0 / 2,016.0 ms`**。
- **T13（18 题 A/B）**：

| 指标 | Group A（关闭意图） | Group B（启用意图路由） | 变化 |
|---|---:|---:|---|
| 回答准确率 | 88.89%（16/18） | **100.00%（18/18）** | **+11.11pp** |
| 严格工具完整率 | 77.78%（14/18） | **100.00%（18/18）** | **+22.22pp** |
| 必要工具步骤覆盖率 | 94.44% | **100.00%** | +5.56pp |
| 平均精确率 / 执行 F1 | 88.70% / 90.86% | **100.00% / 100.00%** | +11.30pp / +9.14pp |
| 总 Token | 131,537 | **99,308** | **↓24.5%** |
| E2E P50 / TTFR P50 | 2,242.5 ms / 828.5 ms | **2,101.5 ms** / 1,281.5 ms | E2E P50 反而更快 |
| 跨库泄漏 | 0 | **0** | 保持 |

### 4.3 全新 642 次配对按需路由 A/B 评测（107 题 × 3 轮，A=全量模型识别 vs B=按需路由）
- 留痕文件：[retest29-ondemand-ab-20261229-180605.jsonl](file:///D:/agent/KnowSphere/var/retest29-ondemand-ab-20261229-180605.jsonl)（`verify_on_demand_ab.py` 全部 6 项检查 `PASS`）

| 指标 | A（全量模型识别） | B（按需路由） | 变化 |
|---|---:|---:|---|
| 回答正确 / 321 | 314（97.82%） | **320（99.69%）** | **+1.87pp**（仅 1 次 `P034` 合成漏写） |
| 严格工具完整 / 321 | 275（85.67%） | **311（96.88%）** | **+11.21pp** |
| 必要步骤平均覆盖 / 执行 F1 | 99.38% / 96.38% | **100.00% / 99.42%** | +0.62pp / +3.04pp |
| 总 Token | 2,072,797 | **1,529,054** | **↓26.2%** |
| 工具调用 / LLM 调用 | 561 / 1,128 | **415 / 864** | ↓26.0% / ↓23.4% |
| 整单均值 / P50 / P95 | 3,254.8 / 2,657.0 / 7,047.0 ms | **2,589.8 / 2,375.0 / 5,063.0 ms** | **均值 ↓20.4%，P95 ↓28.2%** |
| 首响 TTFR 均值 / P50 / P95 | 1,699.3 / 1,562.0 / 3,328.0 ms | **1,344.7 / 1,359.0 / 2,531.0 ms** | **均值 ↓20.9%** |
| 本地命中子集（117 对）正确 / 严格 / 均值耗时 | 114 / 105 / 2,759.2 ms | **117 / 117 / 1,607.3 ms** | **100% 满分，耗时 ↓41.7%** |
| 跨库泄漏 | 0 | **0** | 保持 |

---

## 5. Codex 12-29 新特性专项对抗与高风险 3× 实机复测

| 测试项 | 结果 | 真实任务 ID 与观测 |
|---|---|---|
| **Markdown 表格时长（4h）vs 单位前置（24h）冲突（3×）** | ✅ **3/3 PASS** | `876354e0`、`92bd655a`、`6968abaa` 均 `CONFLICTED`，双引用，含 `4` 与 `24` |
| **标题与正文主语分离事实（`H067` 同型，3×）** | ✅ **3/3 PASS** | `8bb479f7`、`2e33c390`、`5b43b77d` 均 `ANSWERED`，准确命中 `泄压阀` |
| **直接被调函数 vs 上游调用者路由区分** | ✅ **PASS** | `submit 直接调用`（`b81643c5`）走 `CODE_UNDERSTANDING` + `["symbol"]` 答出双方；`谁调用 scale_gradient`（`d19b919b`）走 `RELATION_ANALYSIS` + `["trace_call_graph"]` 答出 `submit` |
| **I04 英文 3 页 PDF 中文问第 2 页（3×）+ 精确查页** | ✅ **3/3 + 1/1 PASS** | `41607fd8`、`b733df84`、`439eb6bc`、`806630fe` 均仅引 `multi_page_valves.pdf#page=2` |
| **I05 跨语种无文件名（3×）+ 删除防复述** | ✅ **3/3 + 1/1 PASS** | `f12bc420`、`98f08617`、`c75448c5` 命中 `18.5`；删后 `e5443db4` 返回 `INSUFFICIENT`、0 引用、未复述 |
| **ST-29 矛盾政策冲突 QNA（3×）+ INV（3×）+ 条件对照** | ✅ **6/6 + 1/1 PASS** | QNA `9c955129`/`d9d6b42b`/`0a3371f6`、INV `7c6015db`/`6d0ecc98`/`21e2debe` 均 `CONFLICTED`；条件对照 `e66fb751` 返回 `ANSWERED` |
| **ST-33 跨知识库切换（3×）+ 返回主库 + 闲聊后追问** | ⚠️ **部分 FAIL** | 切 Beta 3/3 零泄漏（`d051d44e`/`a1e86f93`/`2640e66a`）、回主库恢复 `PORT-762`、闲聊 `381edb62` 本地 0 ms 直答；**但闲聊后追问 `a259c368` 误拒答（P1 #2）** |
| **概念性中文代码问答（无符号名，3×）** | ⚠️ **2/3（1 次 FAILED）** | Run 1 `61d7f1fb`、Run 2 `83f4729b` 通过；**Run 3 `9d31cd4a` 因 `symbol` 缺 `query` 触发 `SCHEMA_INVALID` 崩溃（P1 #1）** |

---

## 6. ST-01 ～ ST-56 实机、隔离与内置浏览器全量验收汇总

- **实机基础设施与隔离故障**：
  - `ST-01` 端口解耦（18638→18639 指纹一致，无重索引命中 Qdrant `kw_a6d634f275b5b87aeb0cedc1`）：✅ PASS
  - `ST-02` RabbitMQ 三队列 `1` consumer / `0` 积压 / `0` 死信：✅ PASS
  - `ST-03` 后端 `docker restart` 恢复 **10,391 ms**，PDF SHA 不变，重启后 `b48ce530` 命中 `#page=2`：✅ PASS
  - `ST-04` 14 文件并发入库期间 QNA **94 ms** 进入 `RUNNING`：✅ PASS
  - `ST-05` 隔离 RabbitMQ vhost 停机重投 **125 ms** 退出，2 条消息全部重投消费，0 死信：✅ PASS
  - `ST-06` KS Flyway `11/11` + 隔离临时 PG 库 KW Alembic 升降级一致（31 表 / 62 索引 / 88 约束）：✅ PASS
  - `ST-09～ST-28`、`ST-30`、`ST-32`（滚动摘要 `summary_covered_turns=4` / 123 字 + 全部 7 类文件格式 live 答出）、`ST-34`（PDF 归档防复述+恢复）、`ST-35`（双向隔离）、`ST-36`（10/10 空库并发）、`ST-37`（缺 scope `SCOPE_UNAVAILABLE` 0 调用 + 重试排除归档来源）、`ST-55/56`（幂等/409/未知字段 400/CSRF 403）：✅ 全部 PASS
- **内置 Chromium 浏览器全新实测**（Host 核验访问源：`http://127.0.0.1:3000`、`http://127.0.0.1:8501`，拦截域：`none`）：
  - `ST-07`/`ST-51` 登录/F5 持久/退出/去工程文案/日期分组 Dashboard/空间下拉隔离：✅ PASS
  - `ST-38～ST-44` 三栏布局（`1366×800`）、筛选与面板折叠、本地 `CHITCHAT` 调查过程自然语言展示、PDF 第 2 页同屏预览→翻第 3 页→`回到引用页（第 2 页）`→完整页保留 `citedPage=2&page=3`、`保存为笔记` 去重：✅ PASS
  - `ST-45～ST-50` 零音频/播客控件、结构导图 25 节点缩放跳原文、真实 Studio `常见问题`（`1a7a29fb`）F5 持久、`ST49-retest29-Harbor.md`（262 B UTF-8，含标题/原问题/`VHF-13`/`PORT-762`/`harbor.md#L3-L4`）实际落盘、`笔记反哺29` 入库后实机答出 `NOTE-FEEDBACK-2909`、双标签页编辑冲突横幅渲染在 Studio Tab 下方且保留草稿：✅ PASS
  - `ST-52～ST-54`、`ST-11`/`N03`、`ST-31`：会话重命名/还原、`ActionMenu` 键盘导航、清空选库禁用发送与拦截 `Ctrl+Enter`、移动端 `390×844` / `430×844` 零横向溢出、OWNER→VIEWER 本地笔记/Studio 完全隔离与任务详情零越权按钮、KW Streamlit `:8501` 全部 7 个 Tab 与 `API: ok | Runtime: ready` 正常加载：✅ PASS
- **未通过的实机子项（2 项）**：
  - `HighRisk_code_concept_3x`（Run 3 `9d31cd4a` `FAILED: SCHEMA_INVALID`）
  - `ST-33` 闲聊后紧跟追问子项（`a259c368` `INSUFFICIENT`）

---

## 7. 清理收口状态
- 本轮临时团队空间（`57478527-256d-48d3-ac2d-0b19017f1f99`）内全部测试资料已软删除，会话、知识库与团队空间均已归档。
- RabbitMQ 最终队列：`kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events` 均为 `1` consumer / `0` messages / `0` unacked；`knowsphere.agent.dlq = 0`。
- 数据库既有 `SYNC_PENDING_CONTRACT` 基线维持 `STORED: 8, DELETED: 1` 未变；两仓源码均保持只读未改，未执行任何 Git 提交或推送。
