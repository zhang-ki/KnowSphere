# KnowSphere Batch 交付报告：KS-B04

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **节点（`NODE`）**：`B04`
- **Attempt ID**：`ks-b04-attempt-002`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b04-frontend-resources`
- **基线提交（`BASE_COMMIT`）**：`61f190341d1a13afb759d4fd093110c5259ad5ff`（包含 B00 + B01 + B02 的 `integration` 基线）
- **最终 `HEAD` 说明**：最终提交 `HEAD` SHA 将在 `git commit` 后由 `git rev-parse HEAD` 与交付消息中向 Orchestrator 如实报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表本 Worker 提交完成等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批交付 KnowSphere 平台前端**知识库与资源管理模块**（KnowledgeBases & Resources UI），严格依据 B00 冻结产物（`contracts/platform/openapi-v1.yaml`、`contracts/platform/frontend-stack-decision.md` 与 `contracts/platform/fixtures/*.json`）及 B02 应用壳基础开发，与后端 B03 并行解耦：

1. **OpenAPI v1 零分叉契约层与 API 客户端扩展（`frontend/src/api/**`）**：
   - 严格从 `frontend/src/api/generated/schema.d.ts`（`components['schemas']`）重导出 `KnowledgeBase`、`KnowledgeBaseStatus`、`CreateKnowledgeBaseRequest`、`UpdateKnowledgeBaseRequest`、`KnowledgeBaseListResponse`、`Resource`、`ResourceType`、`RegisterableResourceType`、`ResourceStatus`、`ResourcePatchStatus`、`ResourceVersion`、`ResourceVersionStatus`、`ResourceVersionListResponse`、`AgentSyncStatus`、`ResourceSourceSpecInput`、`ResourceSourceMetadata`、`RegisterResourceRequest`、`UploadFileResourceMultipart`、`UpdateResourceRequest`、`ResourceListResponse`，零手写平行 DTO。
   - 在 `PlatformApi`（`frontend/src/api/platformApi.ts`）与 `MockPlatformStore`（`frontend/src/api/mockServer.ts`）完整实现 B04 全部平台 API 操作：
     - `listKnowledgeBases(spaceId, params?, signal?)` (`GET /api/v1/spaces/{spaceId}/knowledge-bases`)
     - `createKnowledgeBase(spaceId, body, idempotencyKey?, signal?)` (`POST /api/v1/spaces/{spaceId}/knowledge-bases`)
     - `getKnowledgeBase(knowledgeBaseId, signal?)` (`GET /api/v1/knowledge-bases/{knowledgeBaseId}`)
     - `updateKnowledgeBase(knowledgeBaseId, body, signal?)` (`PATCH /api/v1/knowledge-bases/{knowledgeBaseId}`)
     - `listResources(knowledgeBaseId, params?, signal?)` (`GET /api/v1/knowledge-bases/{knowledgeBaseId}/resources`，支持 `type`、`status`、`includeArchived`、`q`、`page`、`pageSize`)
     - `registerResource(knowledgeBaseId, body, idempotencyKey?, signal?)` (`POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources`，支持 `WEB_PAGE` 与 `GIT_REPOSITORY` 元数据登记，拦截内嵌凭据 URL 返回 `400 INVALID_ARGUMENT`)
     - `uploadFileResource(knowledgeBaseId, options)` (`POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources/upload`，支持 `multipart/form-data` 上传新建 `FILE` 资源或为既有 `FILE` 资源追加递增 `ResourceVersion`，支持真实可测字节传输回调 `onUploadProgress`，严格校验白名单扩展名 `.pdf, .docx, .md, .markdown, .txt, .py` -> `415 UNSUPPORTED_MEDIA_TYPE` 及体积上限 `100 MiB` -> `413 PAYLOAD_TOO_LARGE`)
     - `getResource(resourceId, signal?)` (`GET /api/v1/resources/{resourceId}`)
     - `updateResource(resourceId, body, signal?)` (`PATCH /api/v1/resources/{resourceId}`，支持更新 `displayName` 或执行归档 `ARCHIVED` / 恢复归档)
     - `deleteResource(resourceId, signal?)` (`DELETE /api/v1/resources/{resourceId}`，平台侧逻辑软删除，将状态置为 `DELETED` 并记录 `deletedAt`)
     - `listResourceVersions(resourceId, params?, signal?)` (`GET /api/v1/resources/{resourceId}/versions`)
2. **知识库与资源页面及组件（`frontend/src/pages/**`、`frontend/src/components/**`）**：
   - **空间详情页知识库目录与新建/归档（`SpaceDetailPage.tsx` -> `/spaces/:spaceId`）**：展示当前空间下的知识库列表、状态徽标（`ACTIVE` / `ARCHIVED`）、资源计数、按状态筛选、分页、新建知识库表单（含 `Idempotency-Key`）与一键归档/恢复知识库按钮。
   - **知识库详情与资源目录页（`KnowledgeBaseDetailPage.tsx` -> `/spaces/:spaceId/knowledge-bases/:knowledgeBaseId`）**：
     - 资源目录表格与多维筛选（按 `type`: `FILE` / `WEB_PAGE` / `GIT_REPOSITORY`、`status`: `STORED` / `REGISTERED` / `ARCHIVED` / `DELETED`、`includeArchived` 开关、名称关键字 `q`、分页）。
     - 突出通用知识平台多元来源定位（文档文件 PDF/DOCX/Markdown/TXT/Python、公开网页、Git 仓库元数据），不把代码仓库设为唯一来源。
     - 受控文件上传表单：上传前显式展示允许扩展名白名单与 `100 MiB` 大小上限；支持新建 `FILE` 资源或选择既有 `FILE` 资源追加新版本；上传成功后展示完整版本摘要（版本号 `versionNo`、文件名、`mediaType`、`sizeBytes`、`checksumSha256`、`sourceRevision`、`agentSyncStatus`），并明确提示**“文件上传完成（`STORED`）仅代表已写入平台私有对象存储，不代表 KnowledgeWeaver 已完成解析或索引；平台不暴露私有对象键（objectKey）或公开下载直链”**。
     - 网页与 Git 仓库来源元数据登记表单（`METADATA_ONLY`）：支持 `WEB_PAGE`（`url`）与 `GIT_REPOSITORY`（`repositoryUrl`、`branch`、`revisionHint`），明确说明不抓网页、不执行 `git clone`、不托管私有仓库凭据。
     - 知识库元数据编辑与归档状态切换。
   - **资源详情与版本历史页（`ResourceDetailPage.tsx` -> `/spaces/:spaceId/knowledge-bases/:knowledgeBaseId/resources/:resourceId`）**：
     - 展示资源完整元数据、来源登记信息（`sourceMetadata`）或最新版本受控存储摘要（`latestVersion`）。
     - 展示资源版本历史分页表格（`ResourceVersionListResponse`）。
     - 支持在详情页直接为 `FILE` 资源上传并追加新版本（v1 -> v2 -> v3）、重命名资源、归档/恢复资源（`PATCH`）以及执行平台侧逻辑删除（`DELETE`）。
   - **权限控制（RBAC）、防重提交与跨空间切换隔离**：
     - `VIEWER` 角色在空间详情、知识库详情和资源详情页均展示显著只读权限提示横幅，所有写操作按钮禁用，且服务端 Mock 严格返回 `403 FORBIDDEN`。
     - 顶部空间切换器（`AppShell.tsx`）在用户处于 `/spaces/:spaceId/knowledge-bases/...` 或 `/spaces/:spaceId/members` 时切换空间，立即跳转至新空间并中止在途旧空间请求（`AbortController` + 渲染期请求键比对），零跨空间数据残留。
     - 所有创建、登记与文件上传表单在请求进行中（in-flight）均锁定提交状态，防止重复提交。
3. **严格遵守非目标与隔离边界**：
   - 未修改 `contracts/platform/openapi-v1.yaml`、`backend/**`、中央账本或 `D:\agent\KnowledgeWeaver`。
   - 未实现网页抓取/预览、Git clone、知识解析进度、KnowledgeWeaver 接入或未确认的解析进度百分比。

---

## 2. 变更文件清单（严格位于 B04 Allowlist 内）

`ALLOWLIST`：`frontend/**` 与 `docs/development/deliveries/KS-B04.md`（共修改 14 个既有前端文件，新增 3 个前端页面/测试文件与 1 份交付报告）：

| 状态 | 文件路径 | 说明 |
|---|---|---|
| 修改 | `frontend/src/App.tsx` | 注册 `/spaces/:spaceId/knowledge-bases/:knowledgeBaseId` 与 `/spaces/:spaceId/knowledge-bases/:knowledgeBaseId/resources/:resourceId` 路由 |
| 修改 | `frontend/src/api/types.ts` | 从 `generated/schema.d.ts` 重导出 B04 知识库、资源与版本全部 OpenAPI 类型 |
| 修改 | `frontend/src/api/client.ts` | 导出 `createFetchAdapter` 并支持 Live/Mock 模式下 `multipart/form-data` 文件上传请求转发 |
| 修改 | `frontend/src/api/platformApi.ts` | 新增 `listKnowledgeBases`、`createKnowledgeBase`、`getKnowledgeBase`、`updateKnowledgeBase`、`listResources`、`registerResource`、`uploadFileResource`、`getResource`、`updateResource`、`deleteResource`、`listResourceVersions` |
| 修改 | `frontend/src/api/mockServer.ts` | 接入 `b03-b04-kb-resources.json` 与 `pagination-and-empty-states.json`，实现知识库/资源/版本全套 Mock 路由、RBAC (`403`)、文件扩展名 (`415`)、文件大小 (`413`)、归档/删除状态机 (`422`) 与幂等键校验 (`409`) |
| 修改 | `frontend/src/context/AppContext.tsx` | 新增 `canWriteSpaceContent`、`canEditOrArchiveKnowledgeBase` 角色辅助函数并为 `PlatformApi` 注入 `rawFetch` |
| 修改 | `frontend/src/components/AppShell.tsx` | 扩展顶部空间上下文切换器，在知识库/资源子路由切空间时自动切换至目标空间根视图 |
| 修改 | `frontend/src/components/RoleBadge.tsx` | 扩展 `StatusBadge` 支持知识库/资源/版本状态，新增 `ResourceTypeBadge` 与 `AgentSyncBadge` |
| 修改 | `frontend/src/components/StatusFeedback.tsx` | 扩展 `ErrorAlert` 支持 `413 PAYLOAD_TOO_LARGE`、`415 UNSUPPORTED_MEDIA_TYPE`、`422 INVALID_STATE` 与 `503 DEPENDENCY_UNAVAILABLE` |
| 修改 | `frontend/src/pages/DashboardPage.tsx` | 更新模块导航与 B04 已接入功能说明 |
| 修改 | `frontend/src/pages/SpaceDetailPage.tsx` | 实现空间下知识库目录列表、状态筛选、分页、新建知识库表单与归档/恢复操作 |
| 新增 | `frontend/src/pages/KnowledgeBaseDetailPage.tsx` | 实现知识库详情、资源目录筛选/搜索/分页、受控文件上传与成功摘要、网页/Git 仓库元数据登记、知识库设置维护 |
| 新增 | `frontend/src/pages/ResourceDetailPage.tsx` | 实现资源详情、来源/存储摘要、版本历史列表、追加新版本文件上传、重命名、归档/恢复与平台侧逻辑删除 |
| 修改 | `frontend/vitest.setup.ts` | 在 Node 24 / jsdom `Request` `AbortSignal` 包装器中保留 multipart 上传元数据属性 |
| 修改 | `frontend/src/api/__tests__/fixtures.contract.test.ts` | 新增 `b03-b04-kb-resources.json` 全字段 OpenAPI 编译期 `satisfies` 校验与运行时 UUID/UTC/SHA-256/枚举断言 |
| 修改 | `frontend/src/api/__tests__/mockServer.test.ts` | 新增知识库 CRUD、空态、网页/Git 登记、文件上传（v1/v2、413、415）、归档/恢复/逻辑删除、422 状态保护与 VIEWER 403 单测 |
| 新增 | `frontend/src/__tests__/KnowledgeBasesAndResources.test.tsx` | 新增 8 项端到端组件测试覆盖知识库列表/创建/归档、资源筛选/登记、文件上传成功摘要与 413/415/503 错误、版本历史与追加版本、列表归档/删除、VIEWER 只读与 403、切空间防串数据与防重提交 |
| 新增 | `docs/development/deliveries/KS-B04.md` | 本批次正式交付报告 |

---

## 3. 契约版本、生成物与哈希校验

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`（`openapi: 3.0.3` / `info.version: 1.0.0-draft`）
- **`contracts/platform/openapi-v1.yaml` 规范 LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
  - **工作区 CRLF SHA-256**：`d6f5a3b987fb5f86a9c883dcc74ce0064e8ef8417ee9eec0665f67bd0b68e338`
- **`frontend/src/api/generated/schema.d.ts` SHA-256**：`24e40424fe2caa7953b461a21de455c2b7da731a97f6d6f44f147beb32bb1f26`（零修改、零漂移）
- **`frontend/pnpm-lock.yaml` SHA-256**：`e4144d838f7f74216764e142e86a225af1b88722d1ee87b92801493a4a8f8ba0`（未新增任何外部 npm 依赖）
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（前端通过 `AgentSyncBadge` 显式展示 `NOT_APPLICABLE` 或 `SYNC_PENDING_CONTRACT`，未包含任何 KW 内部模型或解析进度）。

---

## 4. 测试与验证命令、退出码及产物哈希

全部 8 项验证命令均在最终代码定稿后按顺序执行，所有步骤均返回 `EXIT_CODE=0`，完整输出已落盘至 `b04-validation.log`：

| 验证项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 1. 离线锁定安装验证 | `pnpm --dir frontend install --frozen-lockfile --offline` | `0` | `Lockfile is up to date, resolution step is skipped`，零网络请求完成校验。 |
| 2. OpenAPI 契约零漂移检查 | `pnpm --dir frontend run openapi:check` | `0` | `OpenAPI contract & generated TypeScript schema are in sync`（LF SHA-256: `040464b1...`）。 |
| 3. TypeScript 严格类型检查 | `pnpm --dir frontend run typecheck` (`tsc --noEmit`) | `0` | `strict: true` 与 `noUncheckedIndexedAccess: true` 全量零错误通过。 |
| 4. 共享 Fixtures 契约自检 | `pnpm --dir frontend run fixtures:check` | `0` | `tsc --noEmit` + `fixtures.contract.test.ts` 5 项契约测试全部通过（含 `b03-b04-kb-resources.json`）。 |
| 5. 全量单测与组件测试 | `pnpm --dir frontend test` (`vitest run`) | `0` | **8 个测试文件、35 个测试用例全部通过（0 失败、0 跳过）**。 |
| 6. 生产静态构建 | `pnpm --dir frontend run build` (`vite build`) | `0` | `vite v6.4.6` 转换 67 个模块，输出 `dist/index.html`、`dist/assets/index-VnKcg51L.css`、`dist/assets/index-D1YVZkkK.js`（`1.95s`）。 |
| 7. Git 差异格式与空白检查 | `git -c core.safecrlf=false diff --check` | `0` | 零空白错误或冲突标记。 |
| 8. 密钥与敏感内容扫描 | 扫描 `frontend/` 下全部 46 个源码与配置文件 | `0` | `SCANNED_FILES=46`, `SECRET_SCAN_CLEAN=0_HITS`。 |

### 验证日志与构建产物 SHA-256

- **完整验证日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\61af9280-9337-441a-a512-a70dce866914\scratch\b04-validation.log`
  - **SHA-256**：`95a919d135d1131547e060bb535f53421cb10e741a0b065599a5f1fa3d66db83`
- **构建产物 SHA-256（`frontend/dist/`）**：
  - `frontend/dist/index.html` (`439 bytes`): `e46939d1845c373806469c28d0eee67f1b23dff24a621e25a99b64a62ce55b91`
  - `frontend/dist/assets/index-VnKcg51L.css` (`14359 bytes`): `659ead10496351953f96ac18e51b663efdf659d79adbb1f329815352444e24f5`
  - `frontend/dist/assets/index-D1YVZkkK.js` (`436387 bytes`): `7f706ca53d9909b3c1c67afeb6839fa9877875686127f2ca91ff9c78d675380e`

---

## 5. 未决事项、限制与下游（B06 / B09）衔接说明

1. **Mock 与真实后端联调边界**：本批次通过 `MockPlatformStore` 消费 `contracts/platform/fixtures/b03-b04-kb-resources.json` 与 `pagination-and-empty-states.json` 完成独立验收；当 `VITE_API_MODE=live` 时，`PlatformApi` 直接向真实 Spring Boot 后端发送 REST 与 `multipart/form-data` 请求（将在 B09 平台 E2E 中与 B03 后端联调）。
2. **对 B06（前端会话/任务/SSE 页面）的衔接**：
   - B06 在创建问答（`QNA`）或调查（`INVESTIGATION`）任务选择 `knowledgeBaseIds` 时，可直接调用本批已实现的 `api.listKnowledgeBases(spaceId, { status: 'ACTIVE' })`，并在展示 `ResultReferenceItem` 时通过 `/spaces/:spaceId/knowledge-bases/:knowledgeBaseId/resources/:resourceId` 链接跳转至本批实现的 `ResourceDetailPage`。
3. **外部契约未决项**：KnowledgeWeaver 外部协议仍为 `NONE/TBD`，本批所有资源状态与 `agentSyncStatus` 严格反映平台侧已观察事实，不宣称已触发或完成 KnowledgeWeaver 解析与索引。

---

## 6. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`61f190341d1a13afb759d4fd093110c5259ad5ff`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b04-frontend-resources`
- **回滚方式**：本批仅在独立分支 `task/ks-b04-frontend-resources` 提交 `frontend/**` 与 `docs/development/deliveries/KS-B04.md`，未触及 `integration` 或 `main`。若需回滚或重新派发，将分支重置回 `61f190341d1a13afb759d4fd093110c5259ad5ff` 即可。
