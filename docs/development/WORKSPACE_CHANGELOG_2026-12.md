# KnowSphere + KnowledgeWeaver 近期改动与三栏知识工作台演进记录

> - **记录日期**：`2026-12-22`（稳定维护正式封版）
> - **覆盖范围**：上一轮两阶段改动（`2026-12-14` 去 AI 化改版与审计收口、`2026-12-18 ～ 2026-12-20` 架构优化与全量验收）+ 借鉴 Gemini Notebook 的三栏知识工作台升级（明确排除音频/播客功能）+ `2026-12-21` 全量实机重测收口 + `2026-12-22` 首次使用交互体验打磨与稳定维护封版
> - **涉及仓库**：KnowSphere（`integration`）与 KnowledgeWeaver（`task/b08-product`）

---

## 一、上一轮改动汇总（2026-12-14 ～ 2026-12-20，均已本地提交）

### 1.1 第一阶段（2026-12-14）：前端去 AI 化阅读型改版、代码审计修复与 TC-07 闭环

| 仓库 | Commit | 核心改动 | 涉及主要文件 |
|---|---|---|---|
| KS | `0e00399` | **工作台去 AI 化改版与边界加固**：<br>1. 视觉体系重构为克制编辑型白底/浅灰侧栏，移除多余装饰卡片与重复按钮；<br>2. 左侧「当前空间」下拉框与「我的空间」页统一仅展示本人已加入空间，活跃与归档状态通过 URL 参数同步；<br>3. 首页改为按 `今天 / 昨天 / 更早` 分组的最近会话列表 + 内联「+ 新对话」创建，修复空间切换竞态与跨页资料统计截断；<br>4. 会话页调整为「对话流优先 + 底部紧凑输入栏」，显式 `?kbId=` 参数支持超 100 库跨页校验且任一失效时 fail-closed 阻止静默回退；<br>5. 抽离线性图标 `Icons.tsx` 与完整 WAI-ARIA 键盘导航菜单 `ActionMenu.tsx`（`Enter / Arrow / Home / End / Escape` 焦点回收）。 | `frontend/src/styles/tokens.css`、`AppShell.*`、`ActionMenu.*`、`Icons.tsx`、`DashboardPage.tsx`、`SpacesPage.tsx`、`SessionDetailPage.tsx`、`TaskLaunchForm.tsx`、`utils/knowledgeBases.ts`、`FrontendAuditRegressions.test.tsx` 等 26 个文件 |
| KS | `64e78e0` | **TC-07 真实本地回环虚拟 SMTP 邮箱注册闭环测试**：通过本地回环 SMTP 服务验证发送验证码、收信解析、注册建号、个人空间初始化及登录态闭环。 | `backend/src/test/java/com/knowsphere/auth/SmtpEmailRegistrationEndToEndTest.java` |
| KS | `3870b4f` | **设计文档沉淀与文档同步**：落盘改版评审稿，同步用户指南与测试计划并脱敏测试账号明文凭据。 | `docs/development/FRONTEND_DESIGN_REVIEW_2026-12-14.md`、`docs/testing/HIGH_COVERAGE_TEST_PLAN.md`、`docs/user/REAL_USER_USAGE_GUIDE.md` |

### 1.2 第二阶段（2026-12-18 ～ 2026-12-20）：跨服务检索范围收口、交互修复、权限对齐与 42 项验收

| 仓库 | Commit | 核心改动 | 涉及主要文件 |
|---|---|---|---|
| KW | `e8952d0` | **统一强约束活跃资料范围（`activeResourceIds`）**：<br>1. `_resolve_task_sources` 对所有来源提示（含额外 `sourceIds` 与 HTTP 同步消息内 `sourceMetadataByKwId`）统一执行活跃列表校验，防止已归档或未知来源绕过过滤；<br>2. 要求活跃范围却缺失字段时返回可重试 `SCOPE_UNAVAILABLE`，空活跃范围直接短路 `INSUFFICIENT`。 | `src/knowledge_weaver/api/mq_bridge.py`、`tests/b08/test_mq_bridge.py`、`docs/user/LOCAL_USAGE.md` |
| KS | `4dc6d20` | **清理后端冗余计数端口**：移除无调用者的 `KnowledgeBaseResourceCountPort` 与适配器，统一以知识库就绪度统计为准。 | `KnowledgeBaseResourceCountPort.java`、`KnowledgeBaseResourceCountAdapter.java`、`KnowledgeBaseResponse.java`、`KnowledgeBaseService.java`、`ResourceRepository.java` |
| KS | `dcce05b` | **选库/分页统一、交互体验修复与 TC-12 权限对齐**：<br>1. 新增 `utils/kbScope.ts` 与 `utils/pagedOptions.ts`，统一知识库就绪度计算、20 库上限、防失效记忆扩大范围与跨页去重/取消；<br>2. 修复清空选库后「发送提问」按钮仍可点击的问题（同步禁用按钮并拦截 `Ctrl+Enter`）；<br>3. 修复提问记录多行长标题行间空隙不可点击的问题（`.taskTitleLink` 改为块级链接）；<br>4. 修复 TC-12 界面权限对齐：已归档团队空间隐藏知识库归档/编辑按钮，`CONTRIBUTOR` 角色隐藏后端禁止的建库入口并同步 `mockServer.ts`；<br>5. 修复 `SessionDetailPage` 已挂载时响应 `adjustScope=1` 与 `prefill` 路由参数的就地同步。 | `frontend/src/utils/kbScope.ts`、`utils/pagedOptions.ts`、`TaskLaunchForm.tsx`、`SessionDetailPage.tsx`、`SpaceDetailPage.tsx`、`KnowledgeBaseDetailPage.tsx`、`ResourceDetailPage.tsx`、`TaskDetailPage.tsx`、`TasksPage.tsx`、`Pages.module.css`、`mockServer.ts` 及 4 个测试文件 |
| KS | `11fdb70` / `1ca06d1` | **架构审计记录、契约与 42 项测试计划同步**：记录架构重构结论，对齐 `kw-external-v1.md` 范围契约，更新 42 项高覆盖率测试计划的类映射、SSRF 边界说明及新增边界用例（42/42 实机与自动化验收均通过）。 | `docs/development/ARCHITECTURE_REVIEW_2026-12-18.md`、`contracts/knowledgeweaver/kw-external-v1.md`、`docs/testing/HIGH_COVERAGE_TEST_PLAN.md` |

---

## 二、本轮改动详情（2026-12-20）：借鉴 Gemini Notebook 的三栏知识工作台

### 2.1 设计取舍与边界约束

- **借鉴方向**：在会话工作台（`/spaces/:spaceId/sessions/:sessionId`）引入 Gemini Notebook（NotebookLM）式的 **左（来源）— 中（对话）— 右（Studio / 笔记 / 原文）三栏协作布局**，把“管理范围 → 提问溯源 → 沉淀笔记与导图”收束在同一屏内完成。
- **明确排除项**：**不包含任何音频概览、AI 播客、TTS 语音播放或音频生成入口**，保持平台聚焦于文档/网页/代码仓库的可信检索与研究场景。
- **工程原则**：
  - 零后端 Breaking Change，100% 复用现有 KnowSphere 鉴权接口与 KnowledgeWeaver 目录/上下文/问答/深度调查能力；
  - 零引入重量级第三方画布或图表依赖，思维导图与三栏布局全部由原生 React + CSS Modules 实现，延用 `tokens.css` 克制浅色编辑视觉；
  - 保持全部既有 `data-testid`、键盘操作、显式 `?kbId=` fail-closed 保护和引用权限校验行为零退化。

### 2.2 逐项改动清单

#### 1. 全局布局与响应式壳层（`AppShell.tsx`、`AppShell.module.css`）
- 识别会话详情页路由（`/^\/spaces\/[^/]+\/sessions\/[^/]+$/`），自动切换宽屏工作台画布（`.mainNotebook` 取消 `980px` 限宽并铺满视口高度，桌面左侧导航栏精简至 `204px` 留出充足三栏阅读空间）；其他页面保持原版心不变。
- 桌面端（`≥ 1180px`）三栏独立滚动，顶栏支持一键收起/展开左栏「来源」或右栏「Studio」；窄屏与移动端（`< 1180px`）自动折叠为顶部分栏切换器（`来源 / 对话 / Studio`），无横向溢出。

#### 2. 左栏：资料来源清单与即时范围联动（`NotebookSourcesPanel.tsx`、`utils/kbScope.ts`、`TaskLaunchForm.tsx`）
- **双向实时选库同步**：将 `readSessionScope / writeSessionScope` 抽入 `utils/kbScope.ts`，`TaskLaunchForm` 新增可选受控桥接参数（`controlledManualIds / onManualIdsChange`，完全向后兼容非受控调用方）；左栏勾选框、中栏范围胶囊与右栏 Studio 始终共享同一份已选知识库状态，严格遵守 20 库上限、空范围禁用发送与显式 `?kbId=` 失败关闭保护。
- **知识库树展开与状态透出**：支持按名称筛选知识库与资料、一键「全选 / 清空」，展开任意知识库可按需懒加载其下资料（活跃与已归档分组展示）及同步状态点（可提问 / 索引中 / 索引失败 / 仅链接 / 已归档）。
- **工作台内直接增删与移出检索**：
  - 具备写权限的成员可直接点击「+ 添加」打开多标签弹窗，就地**上传文件**（沿用白名单与 100 MiB 校验）、**导入网页正文**或**接入公开 Git 仓库**，添加后自动勾选目标知识库并无闪烁刷新计数与列表；
  - 每条资料行内提供 `⋯` 菜单，支持「同屏预览原文」「打开完整资料页」「归档（移出本次检索） / 恢复参与检索」「删除资料」，操作严格遵守空间角色与活跃状态门控。

#### 3. 中栏：对话区同屏引用预览与保存为笔记（`SessionDetailPage.tsx`、`InvestigationTracePanel.tsx`、`.module.css`）
- **引用「同屏预览」+ 保留完整页跳转**：在 `CitationSourceList` 中为会话页新增可选的「同屏预览」按钮（排在原「查看原文 →」按钮之后以完全兼容既有点击导航行为）。点击「同屏预览」前先调用 `GET /api/v1/resources/{id}` 校验空间与知识库归属权（拦截 403/跨空间越权），通过后拉取精确页码/行号/证据上下文并在右栏「原文」标签中对照展示。
- **一键「保存为笔记」**：每条成功完成的回答底部新增「保存为笔记」按钮，自动沉淀问题、Markdown 回答与引用来源清单至右栏「笔记」标签，并自动标记为「已存笔记」。

#### 4. 右栏：Studio（交互式思维导图 + 4 项资料工坊工具）、笔记与同屏原文（`NotebookStudioPanel.tsx`、`MindMapView.tsx`、`utils/notebookNotes.ts`、`utils/mindMap.ts`）
- **交互式思维导图（`MindMapView.tsx`、`utils/mindMap.ts`）**：
  - **结构导图（即时、零模型等待）**：基于当前勾选知识库下已同步资料的真实 `GET /api/v1/resources/{id}/outline` 接口提取目录，按层级绘制可折叠水平分支树；点击任意资料或章节节点直接跳转右栏「原文」查看对应页码/行号正文；
  - **AI 主题导图**：对当前勾选范围发起真实 `QNA` 任务（`sessionId: null`，不污染主对话记录）并通过 SSE 流式接收结果，通过 `parseMarkdownToMindMap` 解析 Markdown 标题与缩进列表为交互式导图；
  - 支持节点逐级折叠/展开、「展开全部 / 仅看主干」、缩放（`70%–130%`）、全屏弹窗「放大查看」、「复制大纲」与一键「存为笔记」。
- **资料工坊 4 项真实工具卡片（无音频）**：
  - **学习指南**（`QNA`）：核心概念、重点结论与自测要点；
  - **专题简报**（`QNA`）：执行摘要、关键指标/规则与边界说明；
  - **常见问题**（`QNA`）：高频疑问与带原文依据的解答；
  - **冲突与差异核查**（`INVESTIGATION`）：跨资料/跨版本排查矛盾条款与差异；
  - 所有卡片均通过真实任务接口与 SSE 流执行并持久化至会话级 Studio 缓存，生成后附带状态徽标、可预览/跳转的引用卡片，以及「存为笔记 / 复制 / 查看详情 / 移除」操作。
- **笔记管理与「存入资料库」闭环（`utils/notebookNotes.ts`）**：
  - 按 `persona:spaceId:sessionId` 本地持久化（带内存降级回退），支持来自对话、来自 Studio 及「+ 新建笔记」三种来源；
  - 支持行内编辑、删除、复制、导出 `.md` 文件，以及将整理后的笔记一键 **「存入资料库」**（封装为 `.md` 文件调用 `uploadFileResource` 上传至目标活跃知识库并刷新左栏，让沉淀的笔记反哺后续问答检索）。
- **同屏原文阅读器**：集中承接左栏点击资料、导图节点点击与中栏引用「同屏预览」，支持 PDF 页码直跳、目录章节快切及「完整页 →」跳转；对未同步、索引失败或仅保存链接的条目展示清晰引导。
- **权限与状态门控**：`VIEWER` 只读成员与已归档空间/会话隐藏「+ 添加」和资料修改菜单，并禁用 AI 主题导图、资料工坊生成器与「存入资料库」，同时保留结构导图、历史笔记查看与原文预览能力。

### 2.3 新增与修改文件索引（本轮）

| 类型 | 文件路径 | 说明 |
|---|---|---|
| 新增 | `frontend/src/utils/notebookNotes.ts` | 会话笔记与 Studio 产物类型、本地持久化及 `.md` 导出工具 |
| 新增 | `frontend/src/utils/mindMap.ts` | 文档大纲转思维导图树、Markdown 层级解析与导出工具 |
| 新增 | `frontend/src/components/NotebookWorkspace.module.css` | 三栏工作台、思维导图树、笔记、原文栏与响应式样式 |
| 新增 | `frontend/src/components/NotebookSourcesPanel.tsx` | 左栏资料来源清单（勾选同步、展开资料、添加/归档/恢复/删除） |
| 新增 | `frontend/src/components/MindMapView.tsx` | 交互式可折叠思维导图组件（缩放、全屏弹窗、章节跳转、存笔记） |
| 新增 | `frontend/src/components/NotebookStudioPanel.tsx` | 右栏 Studio（导图 + 4 项工具，无音频）、笔记与同屏原文阅读器 |
| 新增 | `frontend/src/__tests__/NotebookWorkspace.test.tsx` | 三栏工作台完整回归测试（12 项：双账号真实用户隔离、范围同步、增删归档、上传校验、笔记入库与归档门控、AI 导图缓存与进行中 Studio 任务断点续流、同屏引用鉴权、结构导图与只读权限） |
| 修改 | `frontend/src/context/AppContext.tsx` | 新增 `storageIdentity`（在线模式按 `live:${userId}` 隔离，演示模式按 `persona` 隔离），防止同浏览器双账号串读同一团队会话的笔记、Studio 卡片与选库记忆 |
| 修改 | `frontend/src/pages/SessionDetailPage.tsx` | 重构为三栏工作台；按 `storageIdentity` 隔离本地持久化；支持跨页懒加载并追踪未展开库及第 50 条之后资料的筛选与索引状态 |
| 修改 | `frontend/src/components/TaskLaunchForm.tsx` | 支持受控选库同步（向后兼容所有独立调用方）并按 `storageIdentity` 隔离会话选库缓存 |
| 修改 | `frontend/src/components/InvestigationTracePanel.tsx` / `.module.css` | 引用卡片新增可选「同屏预览」按钮（保持主跳转按钮顺序不变） |
| 修改 | `frontend/src/components/AppShell.tsx` / `.module.css` | 会话路由启用宽屏三栏工作区画布 |
| 修改 | `frontend/src/components/Icons.tsx` | 补充书签、导图、分栏切换、上传/下载等线性图标 |
| 修改 | `frontend/src/utils/kbScope.ts` | 抽离共享的会话选库读写存储工具（基于 `storageIdentity`） |
| 修改 | `frontend/src/__tests__/FrontendAuditRegressions.test.tsx` | 补充 101 库懒加载、未展开库第 2 页筛选与索引状态追踪回归测试（共 22 项） |
| 修改（KW） | `src/knowledge_weaver/api/mq_bridge.py`、`tests/b08/test_mq_bridge.py` | RabbitMQ 每次重连创建独立 `KnowledgeWeaverMqBridge` 实例与停机信号，修复断线重连沿用旧停机标记导致资料卡在「等待处理」的阻断问题 |
| 修改（KW） | `src/knowledge_weaver/agent/service.py`、`tests/b06/test_agent.py` | 补齐普通问答/调查对显式冲突标签结论（`Conflict:`/`冲突：`）的状态复核与升级，同时避免对否定/比较性提及误判冲突 |
| 修改（KW） | `src/knowledge_weaver/ui/app.py`、`tests/b08/test_ui_client.py` | Streamlit 切换检查作用域时自动清理旧来源选择与结果缓存（`_reset_inspection_scope`） |
| 新增 / 修改 | `docs/testing/FULL_SYSTEM_TEST_PLAN_2026-12.md`、`docs/testing/HIGH_COVERAGE_TEST_PLAN.md`、`docs/user/REAL_USER_USAGE_GUIDE.md` | 产出全新 56 项全系统测试方案并同步三栏工作台使用说明与验收基线 |

---

### 2.4 56 项全栈验收发现并已修复的 7 处问题

在随后对新版三栏工作台与双仓执行 56 项真实 Docker 全栈验收过程中，陆续复现并修复了以下 7 处实际问题（全部补齐自动化回归并重建实机复测通过）：

1. **KW MQ Bridge 断线重连沿用旧停机信号（阻断级）**：首次连接失败或消费中断线重连后，新连接复用了已置位的旧 `bridge` 停机标志导致任务长期停在「等待处理」；改为每次 `_consume_once` 创建独立实例，重连后原积压消息自动续跑完成且 DLQ 为 `0`。
2. **KW 普通问答正文已明确声明冲突但状态仍为 `ANSWERED`**：在 `agent/service.py` 新增 `_declares_conflict` 复核带显式冲突标签的结论（不误伤否定或讨论型表述），矛盾双文档在 `QNA` 与 `INVESTIGATION` 连续 6 次实测均稳定返回 `CONFLICTED` 且一致/不同条件对照组均返回 `ANSWERED`。
3. **KW Streamlit 切换检查作用域残留旧结果**：新增 `_reset_inspection_scope` 在切换 Corpus/Scope 时自动清空旧来源与缓存展示结果。
4. **KS 在线模式双账号同浏览器串读笔记与 Studio 缓存**：`AppContext` 新增按真实用户 ID 隔离的 `storageIdentity`（`live:${userId}`），修复两账号访问同一团队会话时读取对方本地笔记与选库记忆的问题。
5. **KS 左栏搜索漏掉未展开知识库与第 50 条之后的资料**：补齐搜索时按需跨页加载（含 101 库懒加载保护与索引追踪）及前端上传扩展名校验。
6. **KS 移动端阅读 PDF 原文横向溢出 13px**：为 `.studioCard` 与 `.readerOutlineBtn` 补齐 `min-width: 0` 与 `overflow-wrap: anywhere`，实测 `430×844` 窄屏内容宽度与可用宽度严格相等（`415px`）。
7. **KS 归档会话仍展示笔记入库按钮 & 刷新后 AI 导图/进行中 Studio 任务未自动恢复**：归档会话隐藏并关闭笔记入库表单、恢复后自动重现；刷新页面自动呈现已缓存的 AI 主题导图并无缝接续进行中的 Studio SSE 任务流（不重复建任务）。

## 三、验证与回归状态（2026-12-20 实测）

| 检查项 | 执行命令 | 实测结果 |
|---|---|---|
| KS 后端 Maven 全量测试 | `mvn -B test` | ✅ **89/89 通过** |
| KS OpenAPI 契约与 Schema 同步 | `pnpm run openapi:check` | ✅ 通过（SHA-256 严格一致，无契约漂移） |
| KS TypeScript 严格类型检查 | `pnpm exec tsc --noEmit` | ✅ 通过（0 错误） |
| KS 前端 Vitest 全量单测 | `pnpm exec vitest run` | ✅ **15 个文件、108/108 通过**（含 `NotebookWorkspace.test.tsx` 12 项与 `FrontendAuditRegressions.test.tsx` 22 项） |
| KS 前端 Vite 生产构建 | `pnpm run build` | ✅ 通过（`SessionDetailPage` gzip `26.55 kB`） |
| KW Ruff + 严格 MyPy + 离线 Pytest | `ruff check` / `mypy --strict src` / `pytest -m "not service and not live_model and not e2e"` | ✅ **591 通过**（1 项 Windows 符号链接跳过，9 项外部标记排除） |
| 真实 Docker 全栈与浏览器验收 | `http://127.0.0.1:3000` + `:8080` + `:8000` + `:8501` | ✅ 6 容器健康、RabbitMQ 3 业务队列各 1 消费者 / 0 积压 / 0 DLQ；三栏工作台、笔记反哺问答、冲突 6/6 实测、重启哈希/映射/引用一致、窄屏 415px 零溢出均已验证 |
| Git 格式与尾随空白检查 | `git diff --check`（KS & KW） | ✅ 双仓均通过（退出码 0） |

> 存量基线说明：本轮验收前数据库实测存量 `SYNC_PENDING_CONTRACT` 记录为 **8 份非删除态（`STORED`）+ 1 份已删除态（`DELETED`）**（共 9 条，与旧文档中“9 份非删除”表述有 1 条口径差异），全流程严格保持原状未改动。

---

## 四、2026-12-21 终轮修复、56/56 全量实机重测与里程碑正式封版

> [!IMPORTANT]
> **里程碑状态：已正式封版，暂停继续增加新功能。**
> 后续仅在出现实测缺陷时执行定向修复与回归验证，以当前双仓封版基线作为稳定演示与评估版本。

### 4.1 独立全量实机重测发现与修复提交

在不复用前序验收证据的前提下，围绕 56 项系统计划执行两轮全新实机重测（[初测发现报告](../testing/FULL_SYSTEM_LIVE_RETEST_2026-12-21.md) → [修复后 56/56 通过报告](../testing/FULL_SYSTEM_FIX_RETEST_2026-12-21.md)），修复并合入以下收口提交：

| 仓库 | Commit | 核心改动 | 涉及主要文件 |
|---|---|---|---|
| KW | `4459084` | **修复 ST-29 正文显式冲突判定漏检**：在证据校验前先识别正文中的显式冲突声明再做有证据约束复核，避免同条件 `14 天` vs `60 天` 被误标为 `ANSWERED`（实机 `QNA` 4/4、`INVESTIGATION` 2/2 稳定返回 `CONFLICTED`），新增 8 项回归用例。 | `src/knowledge_weaver/agent/service.py`、`tests/b06/test_agent.py` |
| KS | `8eba0f3` | **修复 ST-53 路由挂起期快切空间竞态**：慢网进入提问记录瞬间切换空间时，确保以最新目标空间为准并阻止旧路由渲染完成后的反向覆盖，新增 `SpaceSwitchRace.test.tsx` 回归（共 4 项）。 | `frontend/src/App.tsx`、`frontend/src/components/AppShell.tsx`、`frontend/src/__tests__/SpaceSwitchRace.test.tsx` |
| KS | `5bceb3d` | **修复 PDF 同屏阅读器跳完整页页码重置并补齐回归**：同步完整页链接的 `page` 参数，切换资料/范围时中止过期请求，补充选库重试与 ST-49 Markdown 导出 Blob/文件名回归（`NotebookWorkspace.test.tsx` 增至 15 项）。 | `frontend/src/pages/SessionDetailPage.tsx`、`frontend/src/components/NotebookStudioPanel.tsx`、`frontend/src/__tests__/NotebookWorkspace.test.tsx` |
| KS | `d1cec40` | **沉淀 2026-12-21 两轮实机验收报告**：完整记录 56/56 逐项证据、60 个真实 KW 任务统计与 ST-49 导出 `.md` 文件磁盘逐字及 SHA-256 核验结果。 | `docs/testing/FULL_SYSTEM_LIVE_RETEST_2026-12-21.md`、`docs/testing/FULL_SYSTEM_FIX_RETEST_2026-12-21.md` |

### 4.2 封版最终基线（2026-12-21）

| 检查项 | 封版结果 |
|---|---|
| KS 后端 Maven 全量测试 | ✅ **89/89 通过** |
| KS 前端 Vitest / OpenAPI / TypeScript / Vite 构建 | ✅ **15 个文件、112/112 通过**（含 `NotebookWorkspace.test.tsx` 15 项、`SpaceSwitchRace.test.tsx` 4 项；`openapi:check`、`tsc --noEmit`、`build` 全过） |
| KW Ruff / 严格 MyPy / 离线 Pytest | ✅ **Ruff & MyPy（108 源文件）0 错，Pytest 599 通过**（1 项 Windows 符号链接跳过，9 项外部标记排除） |
| 双仓自动化总计 | ✅ **800 项通过** |
| 全系统实机与浏览器验收（ST-01 ～ ST-56） | ✅ **56/56 PASS（0 失败、0 阻塞）**；60/60 真实 KW 任务无跨库引用，ST-49 导出 `.md` 真实落盘核验通过；6 容器健康、RabbitMQ 3 业务队列各 1 消费者 / 0 积压 / 0 DLQ，存量 9 条 `SYNC_PENDING_CONTRACT` 原状保留 |

---

## 五、2026-12-22 首次使用交互体验打磨与稳定维护正式封版

> [!IMPORTANT]
> **当前阶段：已正式封版并进入稳定维护阶段（停止新增业务模块）。**

### 5.1 新用户实机走查发现与联合收口提交（无新增业务模块）

基于首次使用视角对引用可信度、选库状态、PDF 翻页、只读权限与启动就绪流程开展两轮双账号内置浏览器实机核验，完成以下 3 笔职责清晰的代码收口提交（KW 源码零改动）：

| 仓库 | Commit | 核心改动 | 涉及主要文件 |
|---|---|---|---|
| KS | `f0d4297` | **动态判定历史版本引用与真实 Markdown 文件名**：查询任务与单条引用时按资源最新 `latestVersionId` 动态计算 `isHistorical`（不改写底层持久化证据），并对 `document.md#` 定位展示真实资源名称。 | `TaskResultStore.java`、`TaskQueryRepository.java`、`TaskService.java`、`ResultReferenceItem.java`、`B05ApiContractAndFlowIntegrationTest.java` |
| KS | `e10ac17` | **前端引用阅读器、选库持久化、新手引导、只读门控与 `/login` 跳转收口**：<br>1. 手动切库后清除 URL `?kbId=` 预设并保留草稿、刷新与返回不回退，清空选库后刷新保持空状态；<br>2. PDF 同屏预览与完整页双向同步 `page` 与 `citedPage`，同屏预览和完整页均支持「回到引用页（第 X 页）」；<br>3. 切走旧预览库自动关闭越界原文预览，但停留在「笔记」页时不强切回 Studio、不打断草稿；<br>4. 知识库进入提问支持免填标题「直接开始提问」，移除拒答英文 `No grounded claims found for the query.` 与登录页 `BCrypt`/`HttpOnly` 工程术语，成员页增加「组织管理」邮箱邀请指引；<br>5. 统一会话页与独立任务详情页的只读（`VIEWER`）失败/拒答重试隐藏门控；为添加来源弹窗三标签页补充独立 `key` 消除 React 受控/非受控告警；补齐 `/login` 登录后自动重定向 `/` 修复 404。 | `App.tsx`、`AuthPanel.tsx`、`NotebookSourcesPanel.tsx`、`NotebookStudioPanel.tsx`、`TaskLaunchForm.tsx`、`ResourceDetailPage.tsx`、`SessionDetailPage.tsx`、`SessionsPage.tsx`、`SpaceMembersPage.tsx`、`TaskDetailPage.tsx`、`citations.ts`、`kbScope.ts` 及 3 个测试文件 |
| KS | `070f67f` | **启动脚本等待 KW 真正可问答就绪**：新增 `wait-kw-ready.ps1` 与 `test-kw-ready.ps1`，严格等待 `/readyz` 返回 `status=ready` 且 `can_answer=true`，超时告警并以非零退出码返回。 | `scripts/start-all.ps1`、`scripts/wait-kw-ready.ps1`、`scripts/test-kw-ready.ps1` |

### 5.2 稳定维护封版最终基线（2026-12-22）

| 检查项 | 封版结果 |
|---|---|
| KS 后端 Maven 全量测试 | ✅ **89/89 通过** |
| KS 前端 Vitest / OpenAPI / TypeScript / Vite 构建 | ✅ **15 个文件、120/120 通过**（含 `NotebookWorkspace.test.tsx` 18 项、`ProductRedesignUx.test.tsx` 12 项、`AuthPanel.test.tsx` 2 项；React 受控/非受控告警 `0` 条；`openapi:check`、`tsc --noEmit`、`vite build` 全过） |
| PowerShell 启动就绪自检（`test-kw-ready.ps1`） | ✅ 通过 |
| KW Ruff / 严格 MyPy / 离线 Pytest（`4459084`，本轮未改源码） | ✅ **Ruff & MyPy（108 源文件）0 错，Pytest 599 通过**（1 项 Windows 符号链接跳过，9 项外部标记排除） |
| 双仓自动化总计 | ✅ **808 项通过** |
| 双账号内置浏览器最终复验（`OWNER` + `VIEWER`） | ✅ `/login` 自动跳首页、历史/当前版本标识、Markdown 真名、同屏与完整页 PDF `citedPage` 回引用页、笔记页切库保草稿、三标签零控制台报错、会话页与任务详情页只读门控及跨空间 `404` 均已实机通过 |
