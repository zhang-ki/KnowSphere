# KnowSphere Batch 交付报告：KS-B02

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **项目实例（`PROJECT_INSTANCE_ID`）**：`87cbbe64-6e6f-4be8-aad3-0a22ad06460c`
- **节点（`NODE`）**：`B02`
- **Attempt ID**：`ks-b02-attempt-001`
- **Dispatch ID**：`e9a5232f-edb0-4ec4-b345-aca92a91a74a`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b02-frontend-spaces`
- **基线提交（`BASE_COMMIT`）**：`cafd9afaf7c0a73ee9455698a321e49d764ea568`
- **前序交付提交**：`fa729595f889091b4d3c6719aa2f7ec3d30ce5da`（Repair Attempt #1 在此基础上增量提交，不改写历史）
- **最终 `HEAD` 说明**：最终修复提交 `HEAD` SHA 将在 `git commit` 后由 `git rev-parse HEAD` 与交付消息中向 Orchestrator 如实报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表本 Worker 提交完成等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批交付 KnowSphere 平台前端应用壳与组织/空间/成员管理页面，严格依据 B00 冻结产物开发，与 B01 后端并行并通过共享 Fixtures 隔离解耦：
1. **工程脚手架与构建链**：在 `frontend/` 初始化 Node `v24.10.0` + `pnpm 12.4.1` + React 19 + TypeScript `~5.8`（`strict: true`、`noUncheckedIndexedAccess: true`）+ Vite 6 + React Router v7 + Vitest / Testing Library + `openapi-typescript` + `openapi-fetch`。
2. **OpenAPI 零漂移契约层**：提供 `openapi:gen` / `openapi:check` / `fixtures:check`，所有业务 DTO 与枚举均从 `src/api/generated/schema.d.ts`（`components['schemas']`）重导出，零手写平行 DTO。
3. **确定性 Mock 与 Live 双模式**：支持 `VITE_API_MODE=mock` 与 `live` 模式切换。`mock` 模式直接加载 `contracts/platform/fixtures/b01-b02-identity-spaces.json`、`error-responses.json`、`pagination-and-empty-states.json`，并在应用顶栏显著标识 **`Mock 模式（未连接真实后端）`**，不把 Mock 演示误述为真实后端联调。
4. **核心页面与状态覆盖**：
   - 应用壳与顶栏（KnowSphere 品牌、Mock/Live 徽标、身份切换器含 `401` 过期态演示、当前空间上下文切换器、主导航）。
   - 组织列表与分页、新建组织（`Idempotency-Key` 生成与 `409 CONFLICT` 处理）、组织详情与下属团队空间（含空态）。
   - 空间列表（筛选、分页、新建 `PERSONAL`/`TEAM` 空间）、空间详情、成员与角色管理（查看/添加/修改角色/移除成员，按服务端返回角色控制按钮状态并处理服务端 `403 FORBIDDEN` 拒签提示）。
   - 空间切换竞态保护（`AbortController` + 单调请求序号 + 渲染期键匹配立即清旧态，快速切换 `space A -> space B` 零旧缓存泄漏）、`loading` skeleton、空态、`401`/`403`/`409`/通用 `ErrorResponse`、键盘可访问性与响应式布局。
5. **严格遵守非目标与隔离边界**：未修改 `contracts/**`、`backend/**`、`docs/01`–`07` 或中央 ledger；未实现真实 IdP、知识库/资源、任务/SSE 或 KnowledgeWeaver 查询；未在 `D:\agent\KnowSphere` 主目录或 `D:\agent\KnowledgeWeaver` 执行任何写入。

---

## 2. 变更文件清单（严格位于 B02 Allowlist 内）

`ALLOWLIST`：`frontend/**` 与 `docs/development/deliveries/KS-B02.md`（共新增 44 个受跟踪文件，已通过 `frontend/.gitignore` 排除 `node_modules/` 与 `dist/`）：

| 类别 | 文件路径 | 说明 |
|---|---|---|
| 配置与工具链 | `frontend/.gitignore` | 忽略 `node_modules/`、`dist/`、`coverage/`、`.vite/`、`*.local` |
| 配置与工具链 | `frontend/package.json` | 声明 `packageManager: "pnpm@12.4.1"`、依赖版本与标准脚本 |
| 配置与工具链 | `frontend/pnpm-lock.yaml` | `pnpm 12.4.1` 精确锁定文件（已验证 `--frozen-lockfile --offline`） |
| 配置与工具链 | `frontend/pnpm-workspace.yaml` | 配置 `allowBuilds.esbuild: true` 与 `nodeLinker: hoisted`（避开 Windows worktree 深路径 MAX_PATH） |
| 配置与工具链 | `frontend/tsconfig.json` | `strict: true`、`noUncheckedIndexedAccess: true`、`resolveJsonModule: true` |
| 配置与工具链 | `frontend/vite.config.ts` | Vite + React + Vitest jsdom 配置与 `/api` 开发代理 |
| 配置与工具链 | `frontend/vitest.setup.ts` | `@testing-library/jest-dom` 挂载与 Node 24 / jsdom `Request` `AbortSignal` 桥接 |
| 配置与工具链 | `frontend/index.html` | SPA HTML 入口 |
| 脚本 | `frontend/scripts/openapi-sync.mjs` | `openapi:gen` / `openapi:check`（校验 OpenAPI canonical LF SHA-256 与生成类型零漂移） |
| OpenAPI 生成与 API 层 | `frontend/src/api/generated/schema.d.ts` | 由 `openapi-typescript` 从 `../contracts/platform/openapi-v1.yaml` 自动生成 |
| OpenAPI 生成与 API 层 | `frontend/src/api/types.ts` | 严格从 `components['schemas']` 与 `paths` 重导出平台类型 |
| OpenAPI 生成与 API 层 | `frontend/src/api/errors.ts` | `PlatformApiError`、`isAbortError`、`toPlatformApiError`、`generateIdempotencyKey` |
| OpenAPI 生成与 API 层 | `frontend/src/api/client.ts` | 基于 `openapi-fetch` 创建 `mock` / `live` 模式客户端 |
| OpenAPI 生成与 API 层 | `frontend/src/api/mockServer.ts` | 直接消费共享 JSON Fixtures 的确定性 `MockPlatformStore`（支持多身份、401/403/409/422、分页、幂等键与 `AbortSignal`） |
| OpenAPI 生成与 API 层 | `frontend/src/api/platformApi.ts` | 强类型平台 API 调用封装 |
| 状态与样式 | `frontend/src/context/AppContext.tsx` | 全局身份、模式、Mock/Live 客户端与空间上下文管理 |
| 状态与样式 | `frontend/src/styles/tokens.css` | CSS Custom Properties 颜色/字体/间距变量 |
| 状态与样式 | `frontend/src/styles/global.css` | 全局基础样式、skip-link 与 `:focus-visible` 焦点环 |
| 通用组件 | `frontend/src/components/AppShell.tsx` / `AppShell.module.css` | 应用壳、Mock/Live 徽标、身份切换器、空间上下文切换器、主导航与 401 全局门禁 |
| 通用组件 | `frontend/src/components/StatusFeedback.tsx` / `StatusFeedback.module.css` | `LoadingSkeleton`、`EmptyState`、`ErrorAlert`（401/403/409/通用 ErrorResponse） |
| 通用组件 | `frontend/src/components/Pagination.tsx` / `Pagination.module.css` | 统一分页组件 |
| 通用组件 | `frontend/src/components/RoleBadge.tsx` / `RoleBadge.module.css` | 角色、空间类型与状态徽标 |
| 路由与页面 | `frontend/src/App.tsx` / `frontend/src/main.tsx` | SPA 路由树与入口挂载 |
| 路由与页面 | `frontend/src/pages/Pages.module.css` | 页面响应式布局、表单与表格样式 |
| 路由与页面 | `frontend/src/pages/DashboardPage.tsx` | `/` 平台概览页 |
| 路由与页面 | `frontend/src/pages/OrganizationsPage.tsx` | `/organizations` 组织分页列表与新建组织表单（含 `Idempotency-Key` 与 409 处理） |
| 路由与页面 | `frontend/src/pages/OrganizationDetailPage.tsx` | `/organizations/:organizationId` 组织详情与下属团队空间 |
| 路由与页面 | `frontend/src/pages/SpacesPage.tsx` | `/spaces` 个人/团队空间筛选、分页与创建空间表单 |
| 路由与页面 | `frontend/src/pages/SpaceDetailPage.tsx` | `/spaces/:spaceId` 空间详情、角色权限说明、成员概览与竞态防护 |
| 路由与页面 | `frontend/src/pages/SpaceMembersPage.tsx` | `/spaces/:spaceId/members` 成员列表、添加、修改角色、移除成员、服务端权限控制与竞态防护 |
| 路由与页面 | `frontend/src/pages/NotFoundPage.tsx` | `*` 404 回退页 |
| 自动化测试 | `frontend/src/api/__tests__/fixtures.contract.test.ts` | OpenAPI 编译期类型对齐（`satisfies`）+ 运行时枚举/UUID/UTC/无 KW 泄漏校验 |
| 自动化测试 | `frontend/src/api/__tests__/mockServer.test.ts` | Mock API 幂等/分页/401/403/409/422/`AbortSignal` 单元测试 |
| 自动化测试 | `frontend/src/__tests__/AppShell.test.tsx` | 应用壳模式徽标、身份切换、401 过期恢复、空间切换与 Live 模式 `fetch` 测试 |
| 自动化测试 | `frontend/src/__tests__/Organizations.test.tsx` | 组织分页、空态、新建与 `Idempotency-Key` 409 冲突测试 |
| 自动化测试 | `frontend/src/__tests__/SpacesAndMembers.test.tsx` | 空间创建、成员添加/改角色/移除、按钮权限控制与 403 拒签测试 |
| 自动化测试 | `frontend/src/__tests__/SpaceSwitchRace.test.tsx` | 快速切换空间（详情与成员页）防乱序覆盖与立即清旧态竞态测试 |
| 自动化测试 | `frontend/src/__tests__/AccessibilityAndStates.test.tsx` | 语义化 Landmark、skip-link、键盘 Tab 焦点、Loading skeleton 与 500 `ErrorResponse` 测试 |
| 交付报告 | `docs/development/deliveries/KS-B02.md` | 本批次正式交付报告 |

---

## 3. 契约版本、生成物与哈希校验

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`（`openapi: 3.0.3` / `info.version: 1.0.0-draft`）
- **`contracts/platform/openapi-v1.yaml` 规范 LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
  - （注：Windows worktree 默认 CRLF 检出文件的磁盘原始 SHA-256 为 `d6f5a3b987fb5f86a9c883dcc74ce0064e8ef8417ee9eec0665f67bd0b68e338`，规范化 `\r\n -> \n` 后与 B00 交付 SHA-256 完全一致；`frontend/scripts/openapi-sync.mjs` 同时校验规范 LF SHA-256 与生成输出。）
- **`frontend/src/api/generated/schema.d.ts` SHA-256**：`24e40424fe2caa7953b461a21de455c2b7da731a97f6d6f44f147beb32bb1f26`
- **`frontend/pnpm-lock.yaml` SHA-256**：`e4144d838f7f74216764e142e86a225af1b88722d1ee87b92801493a4a8f8ba0`
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（前端未包含任何 KW 外部协议、路由或内部知识模型）。

---

## 4. 关键实现说明

### 4.1 确定性 Mock API 与 Live 模式切换
- `resolveApiMode()` 读取 `VITE_API_MODE`：仅当值为 `live` 时使用标准浏览器 `fetch`（携带 `credentials: 'include'` 与可选 `Authorization: Bearer ...` 请求 `/api/v1/...`）；其余默认走 `mock` 模式。
- `MockPlatformStore` 直接导入 `b01-b02-identity-spaces.json`、`error-responses.json`、`pagination-and-empty-states.json`，提供多演示角色（Alice `OWNER`、Bob `EDITOR`、Carol `VIEWER`、David `ADMIN`）及 `expired`（固定返回 `unauthenticated401`）。
- 相比依赖 Service Worker 注册路径的 MSW worker 脚本，将消费共享 Fixtures 的确定性 `fetch` 适配器直接注入 `openapi-fetch` 的 `createClient<paths>({ fetch })` 在静态 SPA 构建、Vite dev/preview 与 Vitest jsdom 下均零额外配置运行。

### 4.2 空间切换竞态保护（Zero Stale Cache Leakage）
- 在 `SpaceDetailPage` 与 `SpaceMembersPage` 中采用三层防护：
  1. **渲染期请求键比对**：状态对象携带 `key`（如 `${persona}:${spaceId}`），若路由参数刚切换而新状态尚未就绪，渲染期直接降级为 `LoadingSkeleton`，避免切换瞬间闪现上一个空间的旧数据。
  2. **`AbortController` 主动取消**：每次 `spaceId` 或筛选参数变更时，在 `useEffect` cleanup 中立即中止上一请求的 `AbortSignal`。
  3. **单调序号与键快照校验**：异步响应回调严格检查 `!signal.aborted && mySeq === seqRef.current && currentKeyRef.current === keySnapshot`，即使旧空间响应乱序晚归也直接丢弃。
- 同理，`AppContext` 在切换身份（或切换至 `401` 过期态）时立即清空旧用户与旧空间列表，避免跨身份数据残留。

### 4.3 Windows Worktree 深路径处理与测试桥接
- 因本机隔离 worktree 路径深度（`frontend` 目录 179 字符），pnpm 默认 `.pnpm/<pkg+ver>/node_modules/...` 会使 `esbuild.exe` 超过 Windows 260 字符 `MAX_PATH`。通过在 `frontend/pnpm-workspace.yaml` 显式配置 `nodeLinker: hoisted` 与 `allowBuilds.esbuild: true`，`pnpm install` 及离线 `--frozen-lockfile --offline` 均稳定通过。
- Node 24 + Vitest `jsdom 26` 环境下，全局 `Request`（undici）与 `jsdom` 的 `AbortSignal` 存在跨原型校验差异；`frontend/vitest.setup.ts` 仅在测试环境中对 `globalThis.Request` 做了兼容包装以完整测试真实 `AbortController` 取消链路（浏览器生产代码不受影响）。

---

## 5. 测试与验证命令、退出码及产物哈希（Repair Attempt #1 完整复验）

全部 8 项验证均在最终代码定稿后按顺序执行（无跳过、无测试放宽、每步均记录完整 stdout/stderr 与显式 `EXIT_CODE=0`）：

| 验证项 | 执行目录与命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 1. 离线锁定复现验证 | `frontend/`：`pnpm install --frozen-lockfile --offline` | `0` | `Lockfile is up to date, resolution step is skipped`, `Done in 17ms using pnpm v12.4.1`。 |
| 2. OpenAPI 独立生成器校验 | `frontend/`：`pnpm exec openapi-typescript ../contracts/platform/openapi-v1.yaml -o "%TEMP%\ks-b02-schema-check.d.ts"` | `0` | `openapi-typescript 7.13.0`（内部集成 `@redocly/openapi-core`）零错误完成解析与生成（`99.2ms`）。注：未额外安装独立 `@redocly/cli` 二进制包。 |
| 3. 契约零漂移检查 | `frontend/`：`pnpm run openapi:check` | `0` | 校验 `openapi-v1.yaml` canonical LF SHA-256 (`040464b1...`) 与 `schema.d.ts` (`24e40424...`) 完全一致。 |
| 4. TypeScript 严格检查 | `frontend/`：`pnpm run typecheck` (`tsc --noEmit`) | `0` | `strict: true` 与 `noUncheckedIndexedAccess: true` 全量零错误通过。 |
| 5. Fixtures 契约自检 | `frontend/`：`pnpm run fixtures:check` | `0` | `tsc --noEmit` + `fixtures.contract.test.ts` 1 个文件 4 项测试全部通过（`15ms`）。 |
| 6. 全量单测与组件测试 | `frontend/`：`pnpm test` (`vitest run`) | `0` | **7 个测试文件、25 个测试用例全部通过（0 失败、0 跳过）**：覆盖 OpenAPI fixture 契约、Mock API 幂等/分页/错误码与枚举运行时校验、AppShell 身份/空间切换、组织/空间/成员 CRUD、成员原地刷新与角色同步、URL `searchParams` 同步、快速切空间零缓存泄漏竞态、loading/empty/401/403/409/500 状态与键盘无障碍。 |
| 7. 生产构建 | `frontend/`：`pnpm run build` (`vite build`) | `0` | `vite v6.4.6` 转换 64 个模块，输出 `dist/index.html`、`dist/assets/index-BD7Vs6N2.css`、`dist/assets/index-Nv3xPfRH.js`（`1.11s`）。 |
| 8. 密钥/敏感内容扫描 | `frontend/` 源码与配置（排除 `node_modules` 与 `dist`，共 43 个文件） | `0` | `SCANNED_FILES=43`, `SECRET_SCAN_CLEAN=0_HITS`。 |

### 验证日志与构建产物 SHA-256
- **完整验证日志**：`C:\Users\lenovo\.gemini\antigravity\brain\83b41d55-fee1-4a24-a4ee-1893d802ff0d\scratch\b02-validation.log`（含 Step 1–8 完整无噪声输出、各步 `EXIT_CODE=0` 与产物 SHA-256 摘要）
  - **SHA-256**：`3f214067e7a6a771625178d513369934b664a891e1250abe92841f0ca33f541b`
- **构建产物 SHA-256（`frontend/dist/`）**：
  - `dist/index.html` (`427 bytes` / `0.43 kB`): `13a2c4caac4b47a93f1e54cdffcc507ed9d55430b12e907c93446f87aa76b903`
  - `dist/assets/index-BD7Vs6N2.css` (`14331 bytes` / `14.33 kB`): `4e2a8085df3bfa7cc39d5bed6d56df5b49fe9abf184b155b869f809f4578e4db`
  - `dist/assets/index-Nv3xPfRH.js` (`350655 bytes` / `350.66 kB`): `50eac56243ff3d0e05952a964e9b518fe592da6a5bfa7a50c397a94725a01d5e`

### Repair Attempt #1 变更摘要
1. **验证证据完备性修复（MAJOR #1）**：将全部 8 项检查（含离线锁定复现、独立 `openapi-typescript`、密钥扫描与各步显式 `EXIT_CODE=0`）完整运行并落盘至纯净 UTF-8 验证日志 `b02-validation.log`，同步全部产物 SHA-256。
2. **成员页原地刷新与顶栏角色同步（MINOR #1）**：`SpaceMembersPage.tsx` 增设 `refreshActor()` 调用并分离 `spaceReloadTick` / `spaceRefreshTick` / `membersReloadTick`，使成员变更时刷新顶栏与当前页面角色而不触发整页 `LoadingSkeleton` 闪烁（切换 `spaceId` 或 `persona` 时仍立即清空旧态）。
3. **空间页 URL 查询参数同步（MINOR #2）**：`SpacesPage.tsx` 监听 `searchParams`（`organizationId`、`type`）变化并在已挂载状态下同步筛选条件与创建表单默认项。
4. **Mock PATCH 枚举运行时校验（MINOR #3）**：`mockServer.ts` 在 `handleUpdateSpaceMember` 中显式校验 `role` 与 `status` 枚举，非法值返回 `400 INVALID_ARGUMENT`，并在 `mockServer.test.ts` 与 `SpacesAndMembers.test.tsx` 补齐单测。

---

## 6. 限制、未决事项与下游影响

1. **Mock 限制声明**：本批次所有功能验证均在本地确定性 Mock 模式下通过共享 Fixtures 完成；B01 真实 Spring Boot 后端尚未在本批次进行联调测试（将在 B09 或集成后联调中通过 `VITE_API_MODE=live` 与 `vite.config.ts` `/api` 代理验证真实 HTTP Cookie / Bearer 交互）。
2. **对 B04（知识库/资源 UI）与 B06（会话/任务/SSE UI）的衔接**：
   - 下游批次可直接复用 `frontend/src/api/generated/schema.d.ts`、`src/api/client.ts`、`src/context/AppContext.tsx`（含 `activeSpaceId` 与空间切换机制）、`StatusFeedback`、`Pagination` 及 `AppShell` 导航扩展。
   - 若未来需要补充路由级 E2E 或网络拦截（如 B09），可在不改业务 API 封装的前提下为 `createPlatformClient` 接入真实后端或 MSW handler。
3. **未决外部事项**：KnowledgeWeaver 外部协议状态仍为 `NONE/TBD`，本批次不依赖其状态。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`cafd9afaf7c0a73ee9455698a321e49d764ea568`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b02-frontend-spaces`
- **回滚方式**：本批仅在独立分支 `task/ks-b02-frontend-spaces` 新增 `frontend/**` 与 `docs/development/deliveries/KS-B02.md`，未触及 `integration` 或 `main`。若需放弃本候选集成，保持 `integration` 原指针 `cafd9afaf7c0a73ee9455698a321e49d764ea568` 不变即可；若集成后发现问题，可执行受审查的 `git revert <integrated_commit>`。
