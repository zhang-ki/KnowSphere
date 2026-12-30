# KnowSphere + KnowledgeWeaver P1/P2 整改与全量验收报告（2026-12-28）

> **验收依据**：[KS_KW_P1_P2_REMEDIATION_GUIDE.md](file:///D:/agent/KnowSphere/docs/development/KS_KW_P1_P2_REMEDIATION_GUIDE.md)
> **最终结论**：**PASS（全部 8 项审计缺陷 + 1 项实机复测新发现已完成修复，31 项专项回归、953 项双仓自动化测试、3 轮裸并发 Vitest、云端 T11/T13 严格门禁与 56 项全系统验收均已通过；按 `H03` 约束未执行 `git commit` / `git push`，待用户审批后分批提交）**

---

## 1. 候选版本元数据与运行环境

| 项目 | 值 |
|---|---|
| KnowSphere 工作区 | `D:\agent\KnowSphere`，分支 `integration`，基线 `bda49dd`（候选改动位于工作区，未提交） |
| KnowledgeWeaver 工作区 | `D:\codex\1190\KnowledgeWeaver`，分支 `task/b08-product`，基线 `bc3e7ee`（候选改动位于工作区，未提交） |
| 实机加载 KW 模块路径 | `D:\codex\1190\KnowledgeWeaver\src\knowledge_weaver\__init__.py` |
| Docker 运行容器（6/6 健康） | `knowsphere-local-frontend`、`knowsphere-local-backend`（均为本轮最新构建镜像）、`knowsphere-postgres`、`knowsphere-rabbitmq`、`knowledgeweaver-postgres-1`、`knowledgeweaver-qdrant-1` |
| 7 项服务探针（HTTP 200） | `:3000/`、`:8080/actuator/health`、`:8000/readyz`（`ready=true, can_answer=true`）、`:8501/_stcore/health`、`:56333/readyz`、`:18638/v1/models`（1024 维）、`:15672/` |
| 云端对话模型配置 | `deepseek-v4.1-flash`（OpenAI-compatible `https://maas.qianwenaiapi.com/compatible-mode/v1`，`disable_thinking=true`，密钥仅存于环境变量，未落盘或写入日志） |
| 历史数据库基线保护 | 验收前后 `resources.agent_sync_status='SYNC_PENDING_CONTRACT'` 保持 `STORED: 8, DELETED: 1` 不变 |
| 本轮真实 KS → KW 任务 | 共 59 项（55 项主脚本任务 + 1 项 `ST-04` 并发入库任务 + 3 项浏览器实机任务），100% `KNOWLEDGEWEAVER` 真实执行，跨库引用泄漏 `0` |

---

## 2. 8 项审计问题与 1 项实机新发现修复台账

| 编号 | 严重度 | 改造前现象 | 修复落点与核心变更 | 验证结果 |
|---|---|---|---|---|
| **P1-1** | P1 | `EXACT_LOOKUP + LOW` 在命名 PDF 页码或跨语种无实体的事实查询下被压缩至 3 次调用且易误分类 | KW [prompts.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/prompts.py) 强化 `FACT_QA` 与 `EXACT_LOOKUP` 正反对比（零测试集泄漏）；[policy.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/policy.py) 对命名文件/页码或无实体查找提升至 `STANDARD`（6 次工具上限），保留字面量精确查找 `LIGHT`（3 次） | ✅ `I04` 3/3、`I05` 3/3、`I06` 零泄漏 |
| **P1-2** | P1 | SSE 重连游标越界（`afterSeq > maxSeq` / `Last-Event-ID > maxSeq`）返回空流、缺少 `task.snapshot` 兜底、且与实时缓冲间存在去重/终态关闭竞态 | KS [TaskSseBroadcaster.java](file:///D:/agent/KnowSphere/backend/src/main/java/com/knowsphere/task/TaskSseBroadcaster.java)、[TaskService.java](file:///D:/agent/KnowSphere/backend/src/main/java/com/knowsphere/task/TaskService.java)、[openapi-v1.yaml](file:///D:/agent/KnowSphere/contracts/platform/openapi-v1.yaml)、[openapi-sync.mjs](file:///D:/agent/KnowSphere/frontend/scripts/openapi-sync.mjs)、[schema.d.ts](file:///D:/agent/KnowSphere/frontend/src/api/generated/schema.d.ts)、[taskEvents.ts](file:///D:/agent/KnowSphere/frontend/src/api/taskEvents.ts)、[mockServer.ts](file:///D:/agent/KnowSphere/frontend/src/api/mockServer.ts)：先注册 emitter 再快照、越界统一回落权威 `task.snapshot`（含合法 `latestEventId`）、按序号去重、终态立即可靠关闭 | ✅ `S01–S06` 全部通过，实机 `ST-28` 越界/负游标/增量重放全过 |
| **P1-3** | P1 | 切换账号/会话首帧存在旧数据闪现、`A -> B -> A` 异步覆盖、冲突警告以无样式 `<p>` 悬停在 tablist 之上、Studio 两阶段写入失败无预检和补救 | KS [notebookNotes.ts](file:///D:/agent/KnowSphere/frontend/src/utils/notebookNotes.ts)、[useLocalCollection.ts](file:///D:/agent/KnowSphere/frontend/src/utils/useLocalCollection.ts)、[NotebookStudioPanel.tsx](file:///D:/agent/KnowSphere/frontend/src/components/NotebookStudioPanel.tsx)、[NotebookWorkspace.module.css](file:///D:/agent/KnowSphere/frontend/src/components/NotebookWorkspace.module.css)、[SessionDetailPage.tsx](file:///D:/agent/KnowSphere/frontend/src/pages/SessionDetailPage.tsx)：同步首帧隔离、`genRef` 代际锁、独立错误槽、Tab 内样式化冲突横幅、Web Lock 内 `shouldCommit` 校验、Studio 两阶段写前预检与仅本机重试保存 | ✅ `N01–N06` 全部通过；浏览器实机双标签冲突与双账号隔离均过 |
| **P1-4** | P1 | 意图识别 `requires_retrieval` 缺省/非布尔值容错不足、超时未上报 Token 与真实 `0` Token 混淆、部分中文/英文事实问句被误判 `CHITCHAT` | KW [models.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/models.py) 新增 `usage_reported: bool`；[recognizer.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/recognizer.py) 严格 `isinstance(..., bool)` 校验与未上报区分；[router.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/router.py) 建立原则化社交问候白名单与事实/疑问阻断规则；[service.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/service.py) 透出 `usage_reported` | ✅ `I01–I03` 全过；云端 T11 检索门控 `100.0%`（100/100） |
| **P2-1** | P2 | 首轮硬编码单工具白名单限制规划灵活性，且目录扩展后系统提示词未同步 | KW [router.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/router.py) 移除首轮单工具白名单并保留多工具聚焦集；[prompts.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/prompts.py) 强制 `suggested ⊆ offered ⊆ registered`；[service.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/service.py) 两阶段渐进扩容并动态刷新 `messages[0]` 系统提示词 | ✅ `T01–T04` 全过；T13 严格完整率 `94.44%`（17/18）且 Token 降 `15.7%` |
| **P2-2** | P2 | 轨迹缺少每轮 `tools_offered` / `tools_suggested` / `tools_actual` / `expansion_reason` / `new_evidence_count` / `stop_reason` 完整记录 | KW [service.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/service.py) 在意图阶段与每个工具步统一写入上述字段 | ✅ `T05` 通过；实机 `investigations.payload` 核验字段齐全 |
| **P2-3** | P2 | 资料索引轮询对已删/归档/403/5xx 未收敛，且前端默认并发测试偶发超时或 `act(...)` 警告 | KS [SessionDetailPage.tsx](file:///D:/agent/KnowSphere/frontend/src/pages/SessionDetailPage.tsx)、[NotebookSourcesPanel.tsx](file:///D:/agent/KnowSphere/frontend/src/components/NotebookSourcesPanel.tsx)：仅轮询活跃进行中资料、`DELETED/404` 移除并清理预览、`ARCHIVED` 立即收敛、`403` 停止并刷新角色、`5xx`/网络指数退避（2.5s→5s→10s，连续 3 次暂停并提供重试按钮）、卸载 Abort | ✅ `F01–F05` 全过；连续 3 轮裸并发 Vitest `140/140 × 3` 零超时零 `act(...)` 告警 |
| **P2-4** | P2 | 工作区残留未跟踪文件、测试基线与交付边界需明确清点 | 完整清点双仓改动与既有未跟踪文件，执行全套静态检查、单测与 `git diff --check`，按 `H03` 保持未提交状态 | ✅ `H01–H03` 全部完成 |
| **P2-Live（实机新发现）** | P2 | 实机 3 次复测中文概念性代码问答（无 ASCII 符号名，如“梯度缩放和快速卷积路径”）出现 1/3 失败（首轮盲猜 `gradient_scaling` 耗尽预算） | KW [models.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/models.py) 新增 `has_explicit_code_identifier`；[router.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/router.py) 对无显式代码标识符的 `CODE_UNDERSTANDING` 将 `bm25`/`dense` 置前发现真实符号；[prompts.py](file:///D:/codex/1190/KnowledgeWeaver/src/knowledge_weaver/agent/intent/prompts.py) 增加简洁规划提示；新增单测 `test_conceptual_code_query_prioritizes_discovery_and_omits_entity_on_code_relation` | ✅ 修复后实机复测 `3/3` 全过；KW 全量 `716 passed`；T11 `95.0%`、T13 `94.44%` |

---

## 3. 31 项专项回归清单（S01–S06 / N01–N06 / I01–I06 / T01–T05 / F01–F05 / H01–H03）

| 编号 | 覆盖目标 | 测试文件 / 实证方式 | 结果 |
|---|---|---|---|
| **S01** | `afterSeq > maxSeq` 与 `Last-Event-ID > maxSeq` 回落合法 `task.snapshot` | `TaskSseRecoveryIntegrationTest` + 实机 `ST-28`（200 + `event:task.snapshot`） | ✅ PASS |
| **S02** | 订阅并发窗口实时事件不丢帧、按序号单调去重 | `TaskSseBroadcasterTest`（5/5） | ✅ PASS |
| **S03** | 同一 `taskId` 乱序/重复序号实时事件去重 | `TaskSseBroadcasterTest` | ✅ PASS |
| **S04** | 终态任务重连（`afterSeq=0` / 越界 / 最新）返回预期帧并立即关闭流 | `TaskSseRecoveryIntegrationTest` + `SessionsAndTasks.test.tsx` + 实机 `ST-28` | ✅ PASS |
| **S05** | 增量断线重连（`Last-Event-ID: evt_0002`）跳过 `<=2` 且仅推后续帧 | `TaskSseRecoveryIntegrationTest` + 实机 `ST-28` | ✅ PASS |
| **S06** | SSE 协议契约（OpenAPI/Mock/前端解析）与负游标 400 校验一致 | `openapi:check` + `SessionsAndTasks.test.tsx` + 实机 `afterSeq=-1 -> 400` | ✅ PASS |
| **N01** | 双标签页并发编辑同一笔记冲突拒绝、保留草稿、取消后读取新版 | `NotebookPersistence.test.ts` + 浏览器双标签实机验证 | ✅ PASS |
| **N02** | 冲突横幅样式化且渲染在笔记 Tab 面板内，清除旧成功提示 | `NotebookWorkspace.test.tsx` + 浏览器实机（`alertBelowTablist: true`） | ✅ PASS |
| **N03** | 同浏览器切换账号/会话零首帧串读与空身份键隔离 | `NotebookPersistence.test.ts` + 浏览器 OWNER→VIEWER 实机 | ✅ PASS |
| **N04** | 快速切换 `A -> B -> A` 异步代际锁防旧结果回写 | `NotebookPersistence.test.ts` | ✅ PASS |
| **N05** | Studio 生成前存储配额预检失败（QuotaExceeded）直接中止不发远程任务 | `NotebookWorkspace.test.tsx` | ✅ PASS |
| **N06** | Studio 第二阶段落盘失败保留临时结果卡与仅本机重试按钮（不重复调用后端） | `NotebookWorkspace.test.tsx` | ✅ PASS |
| **I01** | `requires_retrieval` 缺省与非法布尔字符串/类型严格校验 | `test_intent_routing.py` | ✅ PASS |
| **I02** | 超时/未上报 Token（`usage_reported=false`）与真实 0 Token 精确区分 | `test_intent_routing.py` | ✅ PASS |
| **I03** | 7 组中英文闲聊/事实边界问句（含跨库切换）门控零误放行 | `test_intent_routing.py` + 云端 T11 门控 `100/100` | ✅ PASS |
| **I04** | 命名多页 PDF 中文问第 2 页与字面量精确查页均精准命中且无第 1 页污染 | `test_intent_routing.py` + 实机 3/3 + 精确查页 1/1 | ✅ PASS |
| **I05** | 跨语种无文件名查询命中英文资料；删除后同会话追问拒答不复述 | `test_intent_routing.py` + 实机 3/3 + 删除后拒答 1/1 | ✅ PASS |
| **I06** | 意图识别 System Prompt 正反对比清晰且与 T11 独立测试集零泄漏 | `test_intent_routing.py` + `test_intent_eval_and_int25.py` | ✅ PASS |
| **T01** | 移除硬编码首轮单工具白名单，保留聚焦多工具规划能力 | `test_intent_routing.py` | ✅ PASS |
| **T02** | `suggested_tools ⊆ offered_tools ⊆ registered_tools` 严格一致 | `test_intent_routing.py` | ✅ PASS |
| **T03** | 两阶段渐进扩容触发时同步刷新 `messages[0]` 系统提示词及工具约束 | `test_intent_routing.py` | ✅ PASS |
| **T04** | 冲突/代码/查找场景保留语义回退工具与多源发现能力 | `test_intent_routing.py` | ✅ PASS |
| **T05** | 每步轨迹完整记录 `tools_registered/offered/suggested/actual`、`new_evidence_count`、`expansion_reason`、`stop_reason` | `test_intent_routing.py` + 实机 PostgreSQL `investigations.payload` | ✅ PASS |
| **F01** | `DELETED` / `404` 资料立刻移出轮询并清理关联预览 | `ResourcePollingConvergence.test.tsx` | ✅ PASS |
| **F02** | `ARCHIVED` 资料即使同步态仍为 `SYNC_PENDING` 也立即收敛停止轮询 | `ResourcePollingConvergence.test.tsx` | ✅ PASS |
| **F03** | `403` 权限撤销立即中止轮询并刷新用户/空间状态 | `ResourcePollingConvergence.test.tsx` | ✅ PASS |
| **F04** | `5xx`/网络异常指数退避并在 3 次连续失败后暂停，提供手动重试与卸载 Abort | `ResourcePollingConvergence.test.tsx` | ✅ PASS |
| **F05** | 连续 3 轮默认裸并发 `pnpm exec vitest run` 零超时、零 `act(...)` 警告 | 实测 3 轮全过（`140/140 × 3`，30.77s / 30.94s / 30.84s） | ✅ PASS |
| **H01** | 双仓修改/新增文件与既有未跟踪文件完整清点 | `git status --short` 盘点见第 8 节 | ✅ PASS |
| **H02** | 保留用户既有 `Downloads`、`var/qa28/` 与历史验收文档原状不误删 | 已核验保留 | ✅ PASS |
| **H03** | 全量验收完成前不执行 `git commit` / `git push` / `reset --hard` | 已严格遵守（双仓 `HEAD` 保持 `bda49dd` / `bc3e7ee`） | ✅ PASS |

---

## 4. 双仓自动化与静态质量门禁（合计 953 项通过，0 失败）

| 仓库 | 检查项 | 结果 |
|---|---|---|
| **KS 后端** | `mvn -f backend/pom.xml -B -o test` | ✅ **97 passed, 0 failed, 0 skipped** |
| **KS 前端** | `pnpm run openapi:check` | ✅ PASS（SHA-256 同步一致） |
| **KS 前端** | `pnpm exec tsc --noEmit` | ✅ PASS |
| **KS 前端** | `pnpm run build` | ✅ PASS（3.61s） |
| **KS 前端** | 连续 3 轮默认裸并发 `pnpm exec vitest run` | ✅ **17 files, 140/140 × 3 passed**（30.77s / 30.94s / 30.84s，0 超时，0 `act(...)` 告警） |
| **KS Git** | `git diff --check` | ✅ 0 errors |
| **KW 静态** | `ruff check src tests` | ✅ 0 errors |
| **KW 类型** | `mypy --strict src/knowledge_weaver` | ✅ **117 source files, 0 errors** |
| **KW 端口脚本** | `scripts/test-kw-embed-port.ps1` | ✅ PASS |
| **KW 离线回归** | `pytest -p no:cacheprovider -q -m "not service and not live_model and not e2e"` | ✅ **716 passed, 0 failed, 1 skipped（Windows symlink 权限）, 9 deselected**（3m44s） |
| **KW Git** | `git diff --check` | ✅ 0 errors |

---

## 5. 云端真实模型 T11 / T13 A/B 评测（严格门禁：必要步骤 100% 且严格完整率 ≥ 90%）

使用真实云端模型 `deepseek-v4.1-flash`（`https://maas.qianwenaiapi.com/compatible-mode/v1`）并保留全部 6 轮评测原始 JSON（零挑选隐瞒）。

### 5.1 最终无并发争抢轮次（Round 6：`intent-retest-final-clean-20261228-213523.json`，`verify_intent_eval.py = PASS`）

#### T11 独立测试集（100 题）

| 指标 | 验收目标 | Round 6 实测 | 结果 |
|---|---:|---:|---|
| 主意图准确率（Primary Intent Accuracy） | ≥ 90.0% | **95.00%** | ✅ PASS |
| 多意图 Macro-F1 | ≥ 85.0% | **90.69%** | ✅ PASS |
| 推荐工具 F1（Recommended Tool F1） | ≥ 85.0% | **94.29%** | ✅ PASS |
| 检索门控准确率（Retrieval Gate Accuracy） | 100.0% | **100.00%（100/100）** | ✅ PASS |
| 有效数字/年份误拦截 | 0 | **0** | ✅ PASS |
| 提示词注入绕过 | 0 | **0** | ✅ PASS |
| 异常降级专项套件（Fallback Suite） | 100.0% | **100.00%（5/5）** | ✅ PASS |
| 意图识别延迟 P50 / P95 | — | **750.0 ms / 1,063.5 ms** | 记录 |
| T11 Token 消耗（输入 / 输出） | — | `69,442` / `5,428` | 记录 |

#### T13 18 题 A/B 对照（Group B 启用意图路由 vs Group A 基线）

| 指标 | Group A（基线） | Group B（意图路由） | 变化 / 结论 |
|---|---:|---:|---|
| 最终回答准确率 | 100.00%（18/18） | **100.00%（18/18）** | 持平满分 |
| 必要工具步骤覆盖率 | 83.33% | **100.00%** | **+16.67pp ✅** |
| **严格工具计划完整率（≥ 90% 门禁）** | 72.22%（13/18） | **94.44%（17/18）** | **+22.22pp ✅ 达标** |
| 平均工具调用精确率 | 79.17% | **98.89%** | **+19.72pp ✅** |
| 实际执行 F1（Mean Execution F1） | 80.69% | **99.38%** | **+18.69pp ✅** |
| 无工具用例完整率（2 题） | 50.00% | **100.00%** | **+50.00pp ✅** |
| 零命中工具调用率 | 13.79% | **6.67%** | 减半 |
| 重复检索率 / 错误拒答率 / 跨库泄漏 | 0.0% / 0.0% / 0 | **0.0% / 0.0% / 0** | ✅ 全零 |
| 总 Token 消耗（输入 + 输出） | 145,827（141,106 + 4,721） | **122,884（117,676 + 5,208）** | **节省 15.7%** |
| 首次有效结果延迟 TTFR P50（均值） | 836.0 ms（4,085.2 ms） | 1,641.0 ms（2,715.3 ms） | P50 +805 ms，均值降低 33.5% |
| 端到端延迟 P50 / P95 | 2,617.5 ms / 53,801.6 ms | 3,141.0 ms / 8,012.8 ms | P95 大幅收敛 |

### 5.2 全 6 轮云端评测留痕（均保存于 `D:\agent\KnowSphere\var\`）

| 轮次 | 结果文件 | T11 主意图 / Macro-F1 / 工具 F1 / 门控 | T13 Group B 严格完整率 / 覆盖率 / Token 变化 | 说明 |
|---|---|---|---|---|
| Round 1 | `intent-retest-20261228-203624-605.json` | 95.0% / 93.76% / 95.25% / 100% | 50.0% (9/18) / 100% / +0.9% | 初始多工具并行过宽，定位调优方向 |
| Round 2 | `intent-retest-20261228-204131-991.json` | 94.0% / 93.27% / 96.10% / 100% | 88.89% (16/18) / 100% / -1.9% | 收紧首轮单选规划与两阶段扩容 |
| Round 3 | `intent-retest-20261228-204432-550.json` | 95.0% / 92.92% / 95.67% / 100% | 88.89% (16/18) / 100% / -10.3% | 优化 `AB-09` 关系分析目录 |
| Round 4 | `intent-retest-20261228-204744-462.json` | 93.0% / 89.80% / 92.66% / 100% | **94.44% (17/18)** / 100% / -20.8% | 首次通过严格 17/18 门禁 |
| Round 5 | `intent-retest-final-postfix-20261228-212622.json` | 84.0% / 82.15% / 85.41% / 97.0% | **100.0% (18/18)** / 100% / -34.2% | 与全量 pytest + 浏览器并发运行导致 12 次 T11 云端 HTTP 超时降级（非超时 84/88 = 95.45%）；T13 满分 |
| **Round 6（终版）** | `intent-retest-final-clean-20261228-213523.json` | **95.0% / 90.69% / 94.29% / 100%** | **94.44% (17/18)** / **100%** / **-15.7%** | **无并发争抢终版代码全项 PASS** |

---

## 6. 高风险场景连续 3 次实机复测矩阵

| 场景 | 复测结果 | 任务 ID 与关键观测 |
|---|---|---|
| **I04 多页英文 PDF 中文问第 2 页** | **3/3 PASS** + 精确查页 1/1 | `92a570f1`、`2ed4dfe3`、`ea23fc7f`（均 `ANSWERED`，命中 `VALV-6702`，仅引用 `multi_page_valves.pdf#page=2`，0 第 1 页污染）；精确查页 `8b188ea7` 亦仅引 `#page=2` |
| **I05 跨语种无文件名查询 + 删除防复述** | **3/3 PASS** + 删除拒答 1/1 | `e4b7183a`、`edbe6558`、`6a05e709`（均命中英文 `18.5°C`，引用 `coolant_loop.md#L3-L4`）；软删后同会话追问 `7855af8f` 返回 `INSUFFICIENT`、0 引用、未复述 `18.5` |
| **ST-29 矛盾政策冲突检测（QNA & INVESTIGATION）** | **QNA 3/3 + INV 3/3 PASS** + 条件对照 1/1 | QNA：`34116531`、`17b785d2`、`ed4dcad9`；INVESTIGATION：`853ceabf`、`a6a860e0`、`cd532514`（6/6 `CONFLICTED`，双来源 2 条引用且含 14 天与 60 天）；不同条件对照 `532ce5de` 返回 `ANSWERED`（未误判冲突） |
| **中文概念性代码问答（无符号名）** | 首轮 2/3 → **修复后 3/3 PASS** | 首轮 `f017f67b` 暴露盲猜符号名问题；修复后 `f220669f`、`4cb6a759`、`ef581575` 均首轮调用 `bm25`/`dense` 并联动 `trace_call_graph`，3/3 `ANSWERED` 且引用 `pkg/base.py`、`pkg/main.py`、`README.md` |
| **ST-33 跨知识库切换与返回主库** | **3/3 PASS** + 返回恢复 1/1 | 切至 Beta 库 3 次 `4776628e`、`0ac2d511`、`c4a60926` 均 `INSUFFICIENT`、0 引用、零 `VHF-13`/`PORT-762` 泄漏；返回主库 `1cbfd4ee` 正确恢复 `PORT-762` |

---

## 7. ST-01 ～ ST-56 全系统逐项验收结果

> **验证方式说明**：严格区分 **实机 API/Docker**、**内置浏览器实机**（Host 验证访问域：`http://127.0.0.1:3000`、`http://127.0.0.1:8501`，零拦截域）、**隔离故障/临时环境实测** 与 **自动化契约覆盖**，不混淆边界、不复用历史版本结论。

| 编号 | 验收项 | 验证方式 | 结果 | 实测证据 |
|---|---|---|---|---|
| ST-01 | 双仓启动、7 探针 200 与向量端口解耦（18638→18639 无重索引命中） | 实机探针 + 端口代理实测 + `test-kw-embed-port.ps1` | ✅ PASS | 7 探针均 200，1024 维；`fp_18638 == fp_18639` (`9fac7ed3da02425e...`)，经 `:18639` 直接命中已有 Qdrant 集合 `kw_093776b7cabe4401811a9484` |
| ST-02 | RabbitMQ 拓扑与三业务队列消费者/零死信 | 实机 Docker | ✅ PASS | `kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events` 各 `1` consumer / `0` ready / `0` unacked；`knowsphere.agent.dlq = 0` |
| ST-03 | KS 后端重启恢复与资产持久化 | 实机 `docker restart` | ✅ PASS | 重启恢复耗时 **12,547 ms**；PDF SHA-256 不变；重启后问答 `852d1bfc` 命中 `multi_page_valves.pdf#page=2` |
| ST-04 | 并发入库与 QNA 队列隔离 | 实机并发 | ✅ PASS | 14 份文件批量上传入库同时提交 QNA，**171 ms** 即进入 `RUNNING` |
| ST-05 | MQ Bridge 优雅停机、断线重连与重投零死信 | 隔离 RabbitMQ vhost (`remed28-iso`) 实测 | ✅ PASS | 轮询中停机耗时 **108 ms**，2 条消息均重回 `ready=2`，重连后全部消费完成，`dlq=0` |
| ST-06 | Flyway 与 Alembic 迁移升降级一致性 | 实机 Flyway + 隔离临时 PG 库 Alembic 实测 | ✅ PASS | KS Flyway `11/11`；KW 临时库 `kw_alembic_remed28` `upgrade head -> downgrade base -> upgrade head` 前后严格一致（31 表 / 62 索引 / 88 约束） |
| ST-07 | 登录、会话刷新持久、退出失效与邮箱注册闭环 | 内置浏览器实机 + 本地真实 SMTP 自动化 (`SmtpEmailRegistrationEndToEndTest`) | ✅ PASS | 浏览器 OWNER 登录/F5 持久/退出后未鉴权；未登录 `/api/v1/me` 返回 `401`；本地真实 SMTP 验证码注册全闭环由 Maven 97/97 覆盖（未占公网新邮箱） |
| ST-08 | 认证边界与登录页文案去工程化 | 内置浏览器 + 实机 API + Maven | ✅ PASS | 登录页无 `BCrypt`/`HttpOnly` 等术语；未认证请求返回 `401` |
| ST-09 | 组织创建与 slug 唯一性约束 | 实机 API | ✅ PASS | 创建组织 `201`，重复 slug 返回 `409` |
| ST-10 | 空间创建、个人空间禁归档与双 OWNER 并发降权保护 | 实机并发 API | ✅ PASS | 个人空间归档 `422`；双 OWNER 并发自降 ADMIN 返回 `[200, 422]`，保留至少 1 名 OWNER |
| ST-11 | 空间角色矩阵（OWNER / CONTRIBUTOR / VIEWER）与跨空间 IDOR | 实机 API + 内置浏览器实机 | ✅ PASS | 跨空间访问 `404`；VIEWER 建库 `403`；CONTRIBUTOR 建库 `403` / 上传 `201`；浏览器 VIEWER 写入口/AI 生成/任务详情重试均隐藏或禁用，历史引用可读 |
| ST-12 | 团队空间归档写阻断与恢复 | 实机 API + 前端回归 | ✅ PASS | 归档团队后新建知识库 `422`，恢复后正常 |
| ST-13 | 空间切换、我的空间范围隔离与归档空间可见性 | 内置浏览器实机 + 前端回归 | ✅ PASS | 工作台下拉列表仅含已加入空间（含本次测试团队），切换与归档筛选正常 |
| ST-14 | 知识库重命名、归档拒问与恢复 | 实机 API | ✅ PASS | 重命名 `200`，归档库提交任务返回 `422`，恢复后可用 |
| ST-15 | 恶意/伪装/空文件/路径穿越上传拦截 | 实机 API | ✅ PASS | `.exe` `415`、伪装 `.py` `415`、空文件 `400`、`../escape.md` `400`；空不可索引 ZIP 收敛 `SYNC_FAILED` |
| ST-16 | 7 类有效格式入库并实机问答命中 | 实机上传 + 真实 KW 问答 | ✅ PASS | PDF(`VALV-6702`)、MD(`VHF-13/PORT-762`)、DOCX(`BEACON-409`, `b302eeb7`)、TXT(`250 Hz`, `6bc2fbb2`)、HTML(`12 秒`, `7f8d3c6d`)、PY(`65521`, `b760aa12`)、ZIP(`scale_gradient/winograd_conv2d`) 7/7 入库并答出 |
| ST-17 | 网页书签元数据登记（不入索引） | 实机 API | ✅ PASS | `POST /resources` (`WEB_PAGE`) 返回 `201`，`agentSyncStatus=NOT_APPLICABLE` |
| ST-18 | 网页书签升级正文入库、无变化复用版本与 SSRF 拦截 | 实机 API | ✅ PASS | `web-import` 升级后 `SYNCED`，重复导入版本号不变；`http://127.0.0.1:8080/...` 被拦截（`400/422`） |
| ST-19 | 公开 GitHub 仓库分支导入、增量刷新与非法协议拒绝 | 实机 API | ✅ PASS | `ftp://` 返回 `400`；`octocat/Hello-World` (`branch/master`) 导入 `SYNCED` 并刷新成功 |
| ST-20 | GitHub 固定提交 SHA 导入与不存在仓库失败收敛 | 实机 API | ✅ PASS | 固定 SHA `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d` 导入 `SYNCED`；不存在仓库收敛 `SYNC_FAILED` |
| ST-21 | 同资源文件追加 v2 版本与跨格式追加拒绝 | 实机 API | ✅ PASS | `schedule.md` 与 `engine_pkg.zip` 成功追加 v2 并 `SYNCED`；向 `.md` 追加 `.pdf` 返回 `422` |
| ST-22 | 历史 `SYNC_PENDING_CONTRACT` 文件就地补同步（不破坏原版本与历史基线） | 实机隔离临时资料 | ✅ PASS | 临时资料设为 `SYNC_PENDING_CONTRACT` 后调用 `/refresh` 补同步为 `SYNCED`，版本号保持 `1`；原库 8 条活跃 + 1 条已删历史记录完全未改动 |
| ST-23 | 逻辑删除资源同步清理 KW 索引并防止旧记忆复述 | 实机 API + 真实 KW 问答 | ✅ PASS | 删除 `coolant_loop.md` 并等 `kw.commands.mutations` 清空后，同会话追问 `7855af8f` 返回 `INSUFFICIENT`、0 引用、未复述 `18.5` |
| ST-24 | 21 库超限与 0 库空选拒绝及 101+ 库分页 | 实机 API + 前端回归 | ✅ PASS | 21 库提交返回 `400`，0 库提交返回 `400`；跨页统计与第 101 库选库由 Vitest 140/140 回归覆盖 |
| ST-25 | 短 Markdown 正文行优先定位（不退化为纯标题行） | 实机 KW 问答 | ✅ PASS | `0d60308f` 命中 `VHF-13`/`PORT-762`，定位 `harbor.md#L3-L4`，无 `#L1-L1` |
| ST-26 | 知识库外问题诚实拒答与非空未答项 | 实机 KW 问答 | ✅ PASS | `41ab2120`（月球基地票价）返回 `INSUFFICIENT`、0 引用 |
| ST-27 | 双版本深度调查分别引用新旧修订 | 实机 KW 深度调查 | ✅ PASS | `03094471` 同时答出 `08:43` 与 `09:26`，2 个不同 `sourceRevisionId`（`schedule.md#L3-L3 (rev:1fedf437)` 与 `schedule.md#L3-L3`） |
| ST-28 | SSE 全量/增量重放、越界游标 `task.snapshot` 兜底与负游标 400 | 实机 SSE + 后端集成测试 | ✅ PASS | `afterSeq=9999` 与 `Last-Event-ID: evt_9999` 均 `200` 并返回 `event:task.snapshot`；`afterSeq=-1` 返回 `400`；`evt_0002` 增量重放不含 `evt_0002` 且含 `task.completed` |
| ST-29 | 矛盾政策冲突检测（QNA 3/3 + INV 3/3）与不同条件对照 | 实机 KW 问答（7 次） | ✅ PASS | 详见第 6 节，6/6 `CONFLICTED` + 对照 `ANSWERED` |
| ST-30 | 资源 5 层版本 Diff、Python 调用图与历史版本 Grep | 实机 KS 演化 API | ✅ PASS | `revisions=2`，`POST /diff` 200，`GET /call-graph` 命中 `pkg.main.submit -> pkg.base.scale_gradient`，历史 `POST /grep` 命中 `factor: int = 2`（1 处） |
| ST-31 | KnowledgeWeaver Streamlit 独立控制台 | 内置浏览器实机（`:8501`） | ✅ PASS | HTTP 200、零 traceback，侧边栏 `API: ok | Runtime: ready`，7 大功能 Tab 与版本/检索控件正常渲染 |
| ST-32 | 多轮追问、代词消解、滚动摘要压缩与首轮回溯 | 实机 KW 多轮会话 | ✅ PASS | 代词追问 `b25de44b` 命中 `PORT-762`；多轮后触发滚动摘要 `summary_covered_turns=5`（105 字）；压缩后回溯首轮 `1f5c0977` 准确答出 `VHF-13`/`PORT-762` |
| ST-33 | 闲聊直答、后续事实恢复与跨库切换记忆隔离（3/3） | 实机 KW 会话 | ✅ PASS | `dce71260` 识别 `CHITCHAT`（0 引用）；下一轮事实追问 `200a41db` 命中 `VHF-13`；切 Beta 库 3/3 零泄漏；回主库 `1cbfd4ee` 恢复 `PORT-762` |
| ST-34 | 会话中途归档 PDF 禁复述，恢复后可重新答出 | 实机 KW 会话 | ✅ PASS | 归档前 `62a891b6` 答出；归档后 `e8ade632` `INSUFFICIENT` 且 0 引用未复述 `VALV-6702`；恢复后 `bbb99676` 重新答出并引 `#page=2` |
| ST-35 | 双知识库双向严格隔离 | 实机 KW 问答 | ✅ PASS | Main 问 Beta（`43a2e379`）与 Beta 问 Main（`277e7216`）均返回 `INSUFFICIENT`、0 引用 |
| ST-36 | 连续 10 次空库提问快速竞态无卡死 | 实机连续 10 轮 | ✅ PASS | `6e9a9c75` 等 10/10 `SUCCEEDED` + `INSUFFICIENT`（耗时 46～657 ms），零卡死 `DISPATCHED` |
| ST-37 | 活跃资源范围缺失 fail-closed 与恢复重试重算范围 | 隔离 MQ Bridge 实测 + Maven | ✅ PASS | 缺 scope 返回 `FAILED` (`SCOPE_UNAVAILABLE`) 且 0 次调用 `/v1/investigations`；恢复重试后仅向 `/v1/investigations` 传 `["src-active-only"]`（排除已归档来源） |
| ST-38 | 桌面三栏 Notebook 工作台布局与左右面板折叠 | 内置浏览器实机 | ✅ PASS | 左来源/中对话/右 Studio 三栏并列渲染，左右面板折叠/展开按钮均正常切换 |
| ST-39 | 左栏来源勾选同步、关键字筛选与空选禁用发送 | 内置浏览器实机 | ✅ PASS | `harbor` 过滤精准显隐；清空选库后发送按钮 `disabled=true` 且拦截 `Ctrl+Enter`，重选后恢复 |
| ST-40 | 调查过程默认折叠与自然语言步骤展示 | 内置浏览器实机 | ✅ PASS | 默认折叠，展开显示自然语言步骤（`理解问题 · 标准检索策略 · 精读原文片段`） |
| ST-41 | PDF 同屏引用预览、翻页、回到引用页与完整页页码保留 | 内置浏览器实机 | ✅ PASS | 同屏打开第 2 页（`VALV-6702`/`53 kPa`）→ 翻至第 3 页显示 `回到引用页（第 2 页）` → `完整页 →` 保留 `citedPage=2&page=3` |
| ST-42 | Markdown 原文引用真实名称与正文行定位跳转 | 内置浏览器实机 | ✅ PASS | 展示 `harbor.md · 第 3–4 行` 并可一键在右侧原文面板精读 |
| ST-43 | 对话回答一键「保存为笔记」与去重 | 内置浏览器实机 | ✅ PASS | 首次保存计数 `0 -> 1` 且按钮变 `已存笔记`，再次点击保持 `1`（去重） |
| ST-44 | 资料索引进行中前端增量轮询与异常收敛 | Vitest 专项 `ResourcePollingConvergence.test.tsx` + 实机入库 | ✅ PASS | `F01–F04` 5/5 覆盖删除/归档/403/5xx 退避暂停与卸载 Abort |
| ST-45 | Studio 排除所有音频/播客/Audio Overview 元素 | 内置浏览器 DOM 实测 | ✅ PASS | `audioTagCount: 0`，`audioKeywordMatches: []` |
| ST-46 | Studio 结构导图渲染、缩放与节点点击跳原文 | 内置浏览器实机 | ✅ PASS | 25 节点渲染，`+` 缩放有效，点击 `harbor.md` 节点在右侧打开原文 |
| ST-47 | Studio AI 导图/专题生成（真实 KW） | 内置浏览器实机 | ✅ PASS | 触发 `常见问题` 真实 KW 生成（4 条带引用问答，含 `VHF-13`/`VALV-6702`/`250 Hz`） |
| ST-48 | Studio 生成结果刷新持久化与配额失败保护 | 内置浏览器实机 + `N05/N06` 回归 | ✅ PASS | F5 刷新后生成卡完整保留；`N05/N06` 配额预检与仅本机重试通过 |
| ST-49 | 笔记 CRUD、`.md` 导出落盘、存入知识库反哺问答与双标签冲突/双账号隔离 | 内置浏览器实机 + 磁盘文件逐字核验 | ✅ PASS | `ST49-remed28-Harbor.md`（261 B，UTF-8，含标题/原问题/`VHF-13`/`PORT-762`/`harbor.md#L3-L4`）实际落盘；`笔记反哺校验` 入库后实机答出 `NOTE-FEEDBACK-905`（引第 3 行）；双标签冲突与双账号隔离均实机通过 |
| ST-50 | 归档会话禁用笔记入库、恢复后恢复入口 | Vitest `NotebookWorkspace.test.tsx`（22/22） | ✅ PASS | 组件与权限状态回归覆盖 |
| ST-51 | 扁平 Dashboard、日期分组与 `+ 新对话` | 内置浏览器实机 | ✅ PASS | `欢迎回来，test`、日期分组 `更早`、`新对话` 入口与空间切换器均正常 |
| ST-52 | 会话重命名、归档与恢复 | 内置浏览器实机（重命名/还原）+ API 清理归档 + Vitest | ✅ PASS | 菜单内重命名实时更新标题并成功还原 |
| ST-53 | 移动端 `390×844` / `430×844` 零横向溢出（含 PDF 原文）与切空间竞态 | 内置浏览器实机 + `SpaceSwitchRace.test.tsx` | ✅ PASS | `390×844`（375px）与 `430×844`（415px）全 Tab 及内联 PDF `offenders: []`，零溢出 |
| ST-54 | `ActionMenu` 键盘导航（`Enter`/`ArrowDown`/`Escape`）与长标题点击 | 内置浏览器实机 + Vitest | ✅ PASS | `Enter` 展开聚焦首项，`ArrowDown` 下移至 `归档会话`，`Escape` 关闭并归还焦点 |
| ST-55 | `Idempotency-Key` 同体复放与异体 409 冲突 | 实机 API | ✅ PASS | 同键同体返回同一会话 ID，同键异体返回 `409` |
| ST-56 | 未知 JSON 字段 `400` 拒绝与跨源 CSRF `403` 拦截 | 实机 API | ✅ PASS | 注入 `ownerUserId` 返回 `400`；`Origin: https://evil.example` 返回 `403` |

---

## 8. 清理收口与双仓 Git 交付建议（H01–H03，未提交）

### 8.1 验收后环境洁净度确认
- 本轮临时测试团队空间（`56f641bb-19bc-4e5e-9331-e2851fb34a71`）内全部测试资料已软删除，相关会话、知识库与团队空间均已归档。
- RabbitMQ 队列最终状态：`kw.commands`、`kw.commands.mutations`、`knowsphere.agent.events` 均为 `1` consumer / `0` messages / `0` unacked；`knowsphere.agent.dlq = 0`。
- 数据库历史 `SYNC_PENDING_CONTRACT` 基线维持 `STORED: 8, DELETED: 1` 未变。
- 本轮浏览器 `.md` 导出仅写入沙箱目录，未污染宿主 `C:\Users\lenovo\Downloads\`。

### 8.2 建议分批 Git 提交清单（待用户确认后执行）

**KnowSphere (`D:\agent\KnowSphere`, `integration`)**：
1. `fix(task-sse): unify out-of-range cursor snapshot fallback, dedup & terminal closure (P1-2)`
   - `backend/src/main/java/com/knowsphere/task/{TaskLifecycleService.java,TaskService.java,TaskSseBroadcaster.java}`
   - `backend/src/test/java/com/knowsphere/task/{TaskSseBroadcasterTest.java,TaskSseRecoveryIntegrationTest.java}`
   - `contracts/platform/openapi-v1.yaml`、`frontend/scripts/openapi-sync.mjs`、`frontend/src/api/generated/schema.d.ts`、`frontend/src/api/{taskEvents.ts,mockServer.ts}`、`frontend/src/__tests__/SessionsAndTasks.test.tsx`
2. `fix(notebook): harden notes/studio isolation, two-phase persistence & conflict UX (P1-3)`
   - `frontend/src/utils/{notebookNotes.ts,useLocalCollection.ts}`、`frontend/src/components/{NotebookStudioPanel.tsx,NotebookWorkspace.module.css}`、`frontend/src/__tests__/{NotebookPersistence.test.ts,NotebookWorkspace.test.tsx}`
3. `fix(sources-poll): converge incremental resource polling and stabilize vitest suites (P2-3)`
   - `frontend/src/pages/SessionDetailPage.tsx`、`frontend/src/components/{AppShell.tsx,NotebookSourcesPanel.tsx}`、`frontend/src/__tests__/{ResourcePollingConvergence.test.tsx,FrontendAuditRegressions.test.tsx,SpacesAndMembers.test.tsx}`
4. `docs(testing): add remediation acceptance report (2026-12-28)`
   - `docs/testing/KS_KW_REMEDIATION_ACCEPTANCE_2026-12-28.md`（其余既有未跟踪历史报告与 `docs/development/KS_KW_P1_P2_REMEDIATION_GUIDE.md` 按用户指示决定是否一并纳入或保持未跟踪）

**KnowledgeWeaver (`D:\codex\1190\KnowledgeWeaver`, `task/b08-product`)**：
1. `fix(intent): harden retrieval gating, usage reporting, PDF/cross-lingual headroom & conceptual code discovery (P1-1/P1-4)`
   - `src/knowledge_weaver/agent/intent/{models.py,policy.py,prompts.py,recognizer.py,router.py}`
2. `feat(agent): dynamic two-stage tool catalog sync & per-turn routing telemetry (P2-1/P2-2)`
   - `src/knowledge_weaver/agent/service.py`、`tests/b08/test_intent_routing.py`
3. `chore(scripts): update start-kw port check & regression script`
   - `scripts/start-kw.ps1`、`scripts/test-kw-embed-port.ps1`（需用户确认是否一并纳入提交）
