# KnowSphere 前端技术栈与契约代码生成决策（供 B02/B04/B06/B09 遵循）

- **文档版本**：`1.0.0`
- **适用计划**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **关联 API 契约**：`contracts/platform/openapi-v1.yaml`（`info.version: 1.0.0-draft`，`x-contract-label: KS-PLATFORM-API-v1.0-DRAFT`）
- **决策状态**：`PROPOSED_KS`（随 B00 交付评审后成为 B02/B04/B06 前端冻结基线）
- **核查时间**：`2026-11-22`

---

## 1. 本机实测运行环境（2026-11-22 实测）

| 工具/路径 | 本机实测输出 | 用途与约束 |
|---|---|---|
| `node -v` | `v24.10.0` | 前端构建与测试运行时的标准 Node 版本 |
| `pnpm -v` | `12.4.1` | 唯一包管理器，使用 `pnpm-lock.yaml` 锁定依赖 |
| `pnpm store path` | `C:\Users\lenovo\AppData\Local\pnpm\store\v11` | 本地 pnpm 内容寻址缓存目录 |
| `openapi-typescript` / `ajv` / `yaml` | 当前未全局/本地预装（`NOT_INSTALLED`） | B00 不执行联网 `pnpm install`；由 B02 在授权环境安装并锁入 `pnpm-lock.yaml` |

---

## 2. 锁定技术栈与推荐版本范围

为保证 B02（空间/组织壳）、B04（知识库/资源）、B06（会话/任务/SSE）与 B09（E2E）工程结构统一、构建简洁且无框架漂移，锁定如下技术栈：

| 类别 | 选型 | 锁定版本范围（待 B02 `pnpm-lock.yaml` 精确锁死） | 选型依据 |
|---|---|---|---|
| 运行时与包管理 | Node.js + pnpm | Node `>=24.0.0 <25.0.0`（本机 `v24.10.0`）；`packageManager: "pnpm@12.4.1"` | 与本机实测工具链 100% 一致 |
| UI 框架 | **React 19** | `react@^19.1.0`, `react-dom@^19.1.0` | 稳定支持异步状态与表单转换（`useActionState`/`useTransition`），生态与无障碍测试工具完善 |
| 语言与类型系统 | **TypeScript** | `typescript@~5.8.0`（开启 `"strict": true`、`"noUncheckedIndexedAccess": true`） | 编译期强制前后端 DTO 对齐 |
| 构建工具 | **Vite** | `vite@^6.3.0`, `@vitejs/plugin-react@^4.4.0` | 纯静态 SPA 构建与快速 HMR；`server.proxy` 可直接将 `/api/v1` 代理至 Spring Boot（`:8080`）或本地 Mock |
| 路由 | **React Router v7** | `react-router@^7.5.0`（SPA 声明式路由模式） | 支持按 `/spaces/:spaceId/...` 组织上下文，便于切空间清理缓存与处理 403/404 路由守卫 |
| OpenAPI 类型生成 | **openapi-typescript** | `openapi-typescript@^7.6.0`（devDependency） | 直接从 `../contracts/platform/openapi-v1.yaml` 生成零运行时开销的 TypeScript `paths` / `components` 类型 |
| API Client | **openapi-fetch** + 自研 SSE Client | `openapi-fetch@^0.13.0` | 基于生成的 `paths` 提供全链路强类型请求与错误信封解析；SSE 使用 `fetch` 流式读取器以支持 `Authorization` 与 `Last-Event-ID` 请求头 |
| 样式与无障碍 | **CSS Modules + CSS Custom Properties** | Vite 原生支持（零额外构建插件） | 避免重型 UI 框架锁死与离线构建失败，确保语义化 HTML 与键盘焦点可访问性 |
| 单元与组件测试 | **Vitest + React Testing Library** | `vitest@^3.1.0`, `@testing-library/react@^16.3.0`, `@testing-library/user-event@^14.6.0`, `jsdom@^26.0.0` | 原生共享 Vite 配置，毫秒级执行组件、空态、权限拒绝与空间切换竞态测试 |
| Mock 契约服务 | **MSW（或确定性 Fetch Mock Adapter）** | `msw@^2.8.0`（优先）；若离线受限可使用消费同套 JSON fixtures 的 typed fetch mock | B02/B04/B06 必须直接加载 `contracts/platform/fixtures/*.json` 驱动本地 mock |

---

## 3. 禁止手写分叉模型：OpenAPI 契约同步与校验机制

**强制规则**：B02、B04、B06 **严禁**手写平行维护的 API DTO interface/type（如手写 `interface SpaceDto`、`interface TaskDto`）。所有平台接口数据类型必须直接源自 `contracts/platform/openapi-v1.yaml`：

### 3.1 代码生成与校验流水线

在未来的 `frontend/package.json` 中配置以下标准脚本：

1. **生成类型（`pnpm run openapi:gen`）**：
   ```bash
   openapi-typescript ../contracts/platform/openapi-v1.yaml -o src/api/generated/schema.d.ts
   ```
   - 所有模型从 `components['schemas']` 导出类型别名（例如 `export type Space = components['schemas']['Space']`），只做语义重导出，不增删字段。
2. **契约漂移门禁（`pnpm run openapi:check`）**：
   - 在 CI/本地验收时执行重新生成并校验 `schema.d.ts` 无未提交差异（并核对 `contracts/platform/openapi-v1.yaml` SHA-256）。
   - 如果前端发现契约缺字段或类型不便，**必须提交 Change Request 走 B00 契约更新流程**，不得私自改写 `schema.d.ts` 或 `openapi-v1.yaml`。
3. **Mock Fixtures 结构自检（`pnpm run fixtures:check`）**：
   - 使用 TypeScript `satisfies` 或编译期契约测试文件（`src/api/__tests__/fixtures.contract.test.ts`）直接 import `contracts/platform/fixtures/*.json`，确保所有 Mock 数据在 `tsc --noEmit` 与 `vitest` 下 100% 符合 `openapi-v1.yaml` 生成的类型。

### 3.2 SSE（`/api/v1/tasks/{taskId}/events`）客户端关键约束

- 浏览器原生 `EventSource` **不支持**自定义 `Authorization: Bearer ...` 请求头。因此前端 SSE 客户端应基于标准 `fetch(..., { headers: { Accept: 'text/event-stream', 'Last-Event-ID': lastEventId, ...authHeaders } })` 解析 SSE 帧（`id:`、`event:`、`data:`），并在 Cookie 模式与 Bearer Token 模式下均能工作。
- 断线重连时必须携带上一次持久化事件 ID `Last-Event-ID`；服务端下发 `task.snapshot` 时，前端状态归并器必须遵守**终态不可回退**原则（已观察到 `SUCCEEDED`/`FAILED` 时忽略任何旧序状态）。
- 若 `task.progress` 事件中 `percent === null`，UI 严禁显示伪造百分比进度条，仅显示服务端提供的文本提示与状态标签。
- 必须在任务卡片/详情头部显式展示 `executionMode` 徽标（当值为 `FAKE_AGENT_MOCK` 时显著标注“模拟模式 / FakeAgentPort”，不可误导为真实 KnowledgeWeaver 推理）。

---

## 4. 备选方案评估与否决原因

| 备选方案 | 评估结论 | 不采用原因 |
|---|---|---|
| **Next.js / Remix（SSR 全栈框架）** | 否决 | KnowSphere 后端已确定为 Spring Boot 模块化单体；引入 Node SSR 中间层会增加认证 Cookie/Bearer 转发复杂度、SSE 流式代理故障面及额外运维容器，违背 `docs/04` 极简单体原则。 |
| **手写 TypeScript DTO + JSDoc** | 否决 | B01/B03/B05 后端与 B02/B04/B06 前端并行开发，手写模型极易发生字段名、可空性、枚举值分叉。 |
| **OpenAPI Generator（全量代码生成 axios client）** | 不首选 | 生成代码体积大且侵入错误处理；`openapi-typescript` + `openapi-fetch` 仅生成零运行时类型声明与极轻量 `fetch` 包装，更易于调试与 Mock。 |
| **npm / yarn** | 否决 | 本机已实测安装 `pnpm 12.4.1`，且 pnpm 硬链接缓存与 `--frozen-lockfile` 更适合严格版本锁定。 |

---

## 5. 离线与环境限制说明（供 Orchestrator 与 B02 注意）

1. **B00 不初始化 `frontend/` 与不联网安装**：按 B00 范围限制，本批仅输出决策与契约，不运行 `pnpm install`。
2. **B02 启动前置检查**：
   - 在完全断网环境运行 B02 前，必须先确认 `C:\Users\lenovo\AppData\Local\pnpm\store\v11` 或受控本地 npm 镜像中已缓存所需依赖包，或已获批准在受控窗口执行首次依赖解析并生成 `pnpm-lock.yaml`。
   - 一旦生成 `pnpm-lock.yaml`，后续所有开发与测试批次（B04/B06/B09）均须使用 `pnpm install --frozen-lockfile --offline` 验证无网络环境下可复现构建。
3. **无外部依赖阻塞**：前端在 B01/B03/B05 未就绪时完全通过 `contracts/platform/fixtures/*.json` 独立验收，**不依赖** KnowledgeWeaver 运行状态。
