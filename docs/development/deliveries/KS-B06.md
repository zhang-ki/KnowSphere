# KnowSphere Batch 交付报告：KS-B06

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **节点（`NODE`）**：`B06`
- **Attempt ID**：`ks-b06-attempt-003`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b06-frontend-tasks`
- **基线提交（`BASE_COMMIT`）**：`f17049930529972bfad02a71d4ff73b9a3953a86`（合并 B05 后端任务与 B04 前端资源后的 `integration` 基线）
- **最终 `HEAD` 说明**：最终提交 `HEAD` SHA 将在 `git commit` 后由 `git rev-parse HEAD` 与交付消息中向 Orchestrator 如实报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表本 Worker 提交完成等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批交付 KnowSphere 平台前端**会话管理、问答/调查任务发起、持久 SSE 事件流与受控结果引用界面**（Sessions, Tasks & ResultReferences UI），严格依据 B00 冻结产物（`contracts/platform/openapi-v1.yaml`、`contracts/platform/fixtures/b05-b06-sessions-tasks.json`、`sse-task-events.json`、`pagination-and-empty-states.json`、`error-responses.json`）及后端 B05 实现核对接口行为：

1. **OpenAPI v1 零分叉契约层与持久 SSE 客户端（`frontend/src/api/**`）**：
   - `frontend/src/api/types.ts` 严格从 `frontend/src/api/generated/schema.d.ts`（`components['schemas']`）重导出 `SessionStatus`、`Session`、`CreateSessionRequest`、`SessionListResponse`、`TaskOperation`、`TaskStatus`、`ExecutionMode`、`TaskInput`、`CreateTaskRequest`、`TaskLinks`、`ResultReferenceItem`、`ResultReferenceType`、`TaskResultProjection`、`TaskResultType`、`TaskResultStatusDetail`、`TaskErrorSummary`、`Task`、`TaskListResponse`、`TaskSnapshotEventPayload`、`TaskStatusEventPayload`、`TaskProgressEventPayload`、`TaskCompletedEventPayload`、`TaskFailedEventPayload`、`TaskSseEventFrame`，零手写平行 DTO。
   - `frontend/src/api/platformApi.ts` 实现全部 B06 平台接口：`listSessions`、`createSession`、`listSessionTasks`、`listTasks`、`createTask`（`202 Accepted`）、`getTask`、`openTaskEventStream`（支持 `Last-Event-ID` 请求头与 `afterSeq` 查询参数）。
   - `frontend/src/api/taskEvents.ts` 实现增量 `SseParser`（兼容 CRLF/LF、注释、多行 data、分片流）、`applyTaskFrame` / `applyTaskSnapshot` 单调序号（`eventSeq`）与终态不可变守卫（`SUCCEEDED`/`FAILED` 一旦确认绝不因迟到或旧事件回退），以及 `runTaskEventStream`（断连后先调用 `GET /api/v1/tasks/{taskId}` 从服务端快照恢复，再携带 `Last-Event-ID` / `afterSeq` 退避重连）。
   - `frontend/src/api/mockServer.ts` 接入 `b05-b06-sessions-tasks.json` 与 `sse-task-events.json`，实现会话与任务 CRUD、幂等键校验（`409 CONFLICT`）、归档知识库/会话/空间拦截（`422 INVALID_STATE`）、`VIEWER` 只读权限拦截（`403 FORBIDDEN`）、只读示范空间 `33333333-3333-4333-8333-333333333303` 会话/任务夹具、以及支持初始 `task.snapshot` + 增量重放 + `sseMaxFramesPerConnection` 断线测试钩子的确定性 SSE 流。
2. **会话、任务与结果引用页面及导航（`frontend/src/pages/**`、`frontend/src/components/**`、`frontend/src/App.tsx`）**：
   - **路由与导航（`App.tsx`、`AppShell.tsx`、`SpaceDetailPage.tsx`、`DashboardPage.tsx`）**：新增 `/spaces/:spaceId/sessions`、`/spaces/:spaceId/sessions/:sessionId`、`/spaces/:spaceId/tasks`、`/spaces/:spaceId/tasks/:taskId` 路由与导航入口；顶部空间切换器在会话/任务详情路由切换空间时立即切换至目标空间根列表并中止在途 HTTP/SSE 请求，防止跨空间状态残留。
   - **会话列表与创建（`SessionsPage.tsx`）**：空间会话分页列表、状态筛选、新建会话表单（含 `Idempotency-Key`、请求进行中防重复提交锁、`409 CONFLICT` 重新生成 Key、`VIEWER` 只读提示与禁用控制）。
   - **会话详情与任务发起（`SessionDetailPage.tsx`、`TaskLaunchForm.tsx`）**：展示会话详情与会话下任务分页历史；内置 `TaskLaunchForm` 支持选择 `QNA` / `INVESTIGATION`、勾选当前空间已授权 `ACTIVE` 知识库（`ARCHIVED` 知识库显式禁用并提示服务端返回 `422 INVALID_STATE`）、填写 `input.question` 与可选 `focusHints`、携带 `Idempotency-Key` 提交并锁定防重，返回 `202 QUEUED` 后提示进入任务详情订阅实时流。
   - **空间任务列表（`TasksPage.tsx`）**：支持按 `operation`（`QNA`/`INVESTIGATION`）与 `status` 筛选任务、分页、查看空态及关联会话直接发起任务。
   - **任务详情、持久 SSE 时间线与受控结果引用（`TaskDetailPage.tsx`）**：
     - 仅展示服务端确认的状态（`QUEUED`、`DISPATCHED`、`RUNNING`、`SUCCEEDED`、`FAILED`），支持手动刷新服务端状态快照（`GET /api/v1/tasks/{taskId}`）。
     - 显著标注执行模式与外部契约状态：`executionMode`（`FAKE_AGENT_MOCK` / `UNBOUND` / `KNOWLEDGEWEAVER`）、`agentContractVersion: NONE/TBD`、Mock 占位标识（`isMockResult: true`、`MOCK_PLACEHOLDER`、`MOCK_RESULT`）。
     - `task.progress` 仅展示服务端文本说明并明确声明 `percent 保持 null`（不臆造进度百分比）；严格遵守非目标，**不提供**远程取消按钮或伪取消状态。
     - `SUCCEEDED` 态展示 `TaskResultProjection`（摘要、`unansweredItems`、不透明 `storageRef`）与受控 `ResultReferenceItem` 卡片；点击关联资源跳转前强制调用 `GET /api/v1/resources/{resourceId}` 进行平台空间权限复核，校验通过才导航至 `ResourceDetailPage`，无权或跨空间时阻止跳转并渲染 `ErrorAlert`。
     - `FAILED` 态展示 `TaskErrorSummary`（错误码、`retryable` 提示、发生时间及重新发起任务导航）。
3. **严格遵守隔离与非目标边界**：
   - 未修改 `backend/**`、`contracts/platform/openapi-v1.yaml`、中央账本或 `D:\agent\KnowledgeWeaver`。
   - 未复制任何 KnowledgeWeaver 内部数据结构（`Chunk`、`Entity`、`Relation`、`EvidenceGraph`）或算法轨迹图；未渲染百分比进度或远程取消按钮。

---

## 2. 变更文件清单（严格位于 B06 Allowlist 内）

`ALLOWLIST`：`frontend/**` 与 `docs/development/deliveries/KS-B06.md`（共修改 11 个既有前端文件，新增 7 个前端文件与 1 份交付报告）：

| 状态 | 文件路径 | 说明 |
|---|---|---|
| 修改 | `frontend/src/App.tsx` | 注册 `/spaces/:spaceId/sessions`、`/spaces/:spaceId/sessions/:sessionId`、`/spaces/:spaceId/tasks`、`/spaces/:spaceId/tasks/:taskId` 路由 |
| 修改 | `frontend/src/api/types.ts` | 从 `generated/schema.d.ts` 重导出全部 B06 Session/Task/ResultReference/SSE 类型与枚举 |
| 修改 | `frontend/src/api/platformApi.ts` | 实现 `listSessions`、`createSession`、`listSessionTasks`、`listTasks`、`createTask`、`getTask`、`openTaskEventStream` |
| 新增 | `frontend/src/api/taskEvents.ts` | 实现 `SseParser`、`applyTaskFrame`、`applyTaskSnapshot`、`runTaskEventStream`（`Last-Event-ID`/`afterSeq` 续接、快照恢复、单调序号与终态不可变守卫） |
| 修改 | `frontend/src/api/mockServer.ts` | 接入 `b05-b06-sessions-tasks.json` 与 `sse-task-events.json`，实现 B06 Mock 路由、SSE 重放/截断钩子、RBAC (`403`)、归档拦截 (`422`) 与幂等校验 (`409`) |
| 修改 | `frontend/src/components/AppShell.tsx` | 顶部主导航新增“会话工作台”与“任务与结果”链接，并在会话/任务路由切空间时强制切换至目标空间 |
| 修改 | `frontend/src/components/RoleBadge.tsx` | 新增 `TaskStatusBadge`、`ExecutionModeBadge`、`TaskOperationBadge`、`ResultStatusDetailBadge`，扩展 `StatusBadge` 支持 `SessionStatus` |
| 新增 | `frontend/src/components/TaskLaunchForm.tsx` | 可复用问答/调查任务发起表单（`QNA`/`INVESTIGATION`、知识库授权选择、防重提交锁、`Idempotency-Key`、`403`/`409`/`422` 错误处理） |
| 修改 | `frontend/src/pages/DashboardPage.tsx` | 增加当前空间会话工作台与任务列表快捷入口并更新 B06 模块说明 |
| 修改 | `frontend/src/pages/SpaceDetailPage.tsx` | 替换 B06 占位提示为真实“进入会话工作台”与“查看空间任务与发起任务”入口 |
| 修改 | `frontend/src/pages/Pages.module.css` | 新增知识库多选框组、SSE 时间线与受控结果引用卡片样式 |
| 新增 | `frontend/src/pages/SessionsPage.tsx` | 会话列表、状态筛选、分页与创建会话页面 |
| 新增 | `frontend/src/pages/SessionDetailPage.tsx` | 会话详情、会话任务历史分页筛选与内嵌任务发起页 |
| 新增 | `frontend/src/pages/TasksPage.tsx` | 空间任务列表、多维筛选、分页与任务发起页 |
| 新增 | `frontend/src/pages/TaskDetailPage.tsx` | 任务详情、执行模式与 Mock 边界标识、持久 SSE 实时时间线、失败重试提示及授权校验后的受控结果引用跳转 |
| 修改 | `frontend/src/api/__tests__/fixtures.contract.test.ts` | 新增 `b05-b06-sessions-tasks.json` 与 `sse-task-events.json` 编译期 `satisfies` 与运行时契约校验 |
| 修改 | `frontend/src/api/__tests__/mockServer.test.ts` | 新增 Sessions/Tasks CRUD、409/422/403、SSE 分片解析、`Last-Event-ID` 续接、快照恢复与终态不可回退单测 |
| 新增 | `frontend/src/__tests__/SessionsAndTasks.test.tsx` | 新增 6 项端到端组件测试覆盖会话创建防重、任务发起与 SSE 终态 Mock 标注、受控结果引用授权跳转/阻断、422/403 边界、断连快照恢复与跨空间切换隔离/键盘可达性 |
| 新增 | `docs/development/deliveries/KS-B06.md` | 本批次正式交付报告 |

---

## 3. 契约版本、生成物与哈希校验

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`（`openapi: 3.0.3` / `info.version: 1.0.0-draft`）
- **`contracts/platform/openapi-v1.yaml` 规范 LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`（零修改）
- **`frontend/src/api/generated/schema.d.ts` 规范 LF SHA-256**：`24e40424fe2caa7953b461a21de455c2b7da731a97f6d6f44f147beb32bb1f26`（工作区字节 SHA-256：`599a37777d3d04c0a439c7314d30c82b5bc90c2245059f966a2e764ecbd85f2`，零修改、零漂移）
- **`frontend/pnpm-lock.yaml` SHA-256**：`7d49e48dd94fbd9b5b071e975671c7ec650852c80b7fd5f1690e7788ecee8f0d`（未新增任何外部 npm 依赖）
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（UI 显著标注 `executionMode`、`agentContractVersion: NONE/TBD` 与 `isMockResult: true` / `MOCK_PLACEHOLDER` / `MOCK_RESULT`）。

---

## 4. 测试与验证命令、退出码及产物哈希

全部 8 项验证命令均在最终代码定稿后按顺序执行，所有步骤均返回 `EXIT_CODE=0`，完整输出已落盘至 `b06-validation.log`：

| 验证项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 1. 离线锁定安装验证 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend install --frozen-lockfile --offline` | `0` | `Lockfile is up to date, resolution step is skipped`，零网络请求完成离线安装。 |
| 2. OpenAPI 契约零漂移检查 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend run openapi:check` | `0` | `OpenAPI contract & generated TypeScript schema are in sync`（LF SHA-256: `040464b1...`）。 |
| 3. TypeScript 严格类型检查 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend run typecheck` (`tsc --noEmit`) | `0` | `strict: true` 与 `noUncheckedIndexedAccess: true` 全量零错误通过。 |
| 4. 共享 Fixtures 契约自检 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend run fixtures:check` | `0` | `tsc --noEmit` + `fixtures.contract.test.ts` 6 项契约测试全部通过（含 `b05-b06-sessions-tasks.json` 与 `sse-task-events.json`）。 |
| 5. 全量单测与组件测试 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend run test` (`vitest run`) | `0` | **9 个测试文件、44 个测试用例全部通过（0 失败、0 跳过）**。 |
| 6. 生产静态构建 | `pnpm --dir C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06\frontend run build` (`vite build`) | `0` | `vite v6.4.6` 转换 75 个模块，输出 `dist/index.html`、`dist/assets/index-BxwKL9aq.css`、`dist/assets/index-LArg400-.js`（`4.54s`）。 |
| 7. Git 差异格式与空白检查 | `git -C C:\Users\lenovo\.gemini\antigravity\worktrees\ks-work\b06 -c core.safecrlf=false diff --check` | `0` | 零空白错误或冲突标记。 |
| 8. 密钥与敏感内容扫描 | 扫描 `frontend/src` 与 `frontend/scripts` 下全部 45 个源码与脚本文件 | `0` | `SCANNED_FILES=45`, `SECRET_SCAN_HITS=0`, `SECRET_SCAN_CLEAN=0_HITS`。 |

### 验证日志与构建产物 SHA-256

- **完整验证日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\5c7a0870-fa37-4cac-ad7b-ea0ea5df68a7\scratch\b06-validation.log`
  - **SHA-256**：`9fe9c01ba34e5ab5ce2f27a65c68181891683c0f3faf5eaeb464f6795e63c064`
- **构建产物 SHA-256（`frontend/dist/`）**：
  - `frontend/dist/index.html` (`439 bytes`): `b63dc48ce887ebf5c39e90d99da415cc719d0da7f1a9e8eac71d41cc96e6e8f3`
  - `frontend/dist/assets/index-BxwKL9aq.css` (`15255 bytes`): `a15dc3e5c85b61023b189c9c641c1c0e1fe5b4cc0ae44efa3290658d235d2463`
  - `frontend/dist/assets/index-LArg400-.js` (`509796 bytes`): `a5f342f188867231b6db8268c788fdb9502c9091c23ff4b3ad3e02dfb82bdb51`

---

## 5. 未决事项、限制与下游（B09）衔接说明

1. **Mock 与真实后端 Live 联调边界**：本批次通过 `MockPlatformStore` 消费 `contracts/platform/fixtures/b05-b06-sessions-tasks.json` 与 `sse-task-events.json` 完成独立验证；真实 Spring Boot 后端与前端的完整 Live 联调（含真实 SSE 与 `FakeAgentPort`）将在 **B09 平台 E2E** 中验证。
2. **KnowledgeWeaver 外部契约状态**：`NONE/TBD`。当前前端仅依赖 `KS-PLATFORM-API-v1.0-DRAFT`，所有 `FAKE_AGENT_MOCK` / `MOCK_PLACEHOLDER` / `MOCK_RESULT` 结果均在界面明确标注为模拟模式占位结果，不假装已接入真实 KnowledgeWeaver 推理或证据图。
3. **OpenAPI 路径边界**：前端严格仅调用 `contracts/platform/openapi-v1.yaml` 中定义的 `/api/v1/sessions`、`/api/v1/sessions/{sessionId}/tasks`、`/api/v1/tasks`、`/api/v1/tasks/{taskId}`、`/api/v1/tasks/{taskId}/events` 与 `/api/v1/resources/{resourceId}`，未调用任何未纳入冻结 OpenAPI 的额外端点。

---

## 6. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`f17049930529972bfad02a71d4ff73b9a3953a86`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b06-frontend-tasks`
- **回滚方式**：本批仅在独立分支 `task/ks-b06-frontend-tasks` 提交 `frontend/**` 与 `docs/development/deliveries/KS-B06.md`，未触及 `integration` 或 `main`。若需回滚或重新派发，将分支重置回 `f17049930529972bfad02a71d4ff73b9a3953a86` 即可。
