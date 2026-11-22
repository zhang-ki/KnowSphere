# KnowSphere 平台契约 Mock Fixtures 索引

本目录包含与 [`contracts/platform/openapi-v1.yaml`](../openapi-v1.yaml)（`KS-PLATFORM-API-v1.0-DRAFT`）严格对齐的共享 JSON 测试与 Mock 数据样例，供以下批次共同消费：
- **后端（B01 / B03 / B05）**：Controller 序列化/反序列化契约测试与错误信封断言。
- **前端（B02 / B04 / B06）**：MSW / 本地 Mock Server 与组件状态测试（正常态、空态、分页、权限拒绝、幂等冲突、上传校验错误、SSE 重连与终态保护）。

## 文件清单

| 文件 | 覆盖批次 | 覆盖场景 |
|---|---|---|
| [`b01-b02-identity-spaces.json`](b01-b02-identity-spaces.json) | B01 / B02 | `GET /api/v1/me`、组织创建与查询、个人/团队空间创建与列表、成员列表/添加/角色调整与移除、空组织空间列表 |
| [`b03-b04-kb-resources.json`](b03-b04-kb-resources.json) | B03 / B04 | 知识库创建/列表/归档、网页/Git 元数据登记（无凭据）、文件受控上传（含多版本追加）、资源归档与软删除、版本历史列表、空知识库资源列表 |
| [`b05-b06-sessions-tasks.json`](b05-b06-sessions-tasks.json) | B05 / B06 | 会话创建/列表、任务提交（`202 QUEUED` + `Idempotency-Key`）、任务多状态快照（`QUEUED` / `RUNNING` / `SUCCEEDED` 含投影与受控引用占位 / `FAILED`）、`executionMode: FAKE_AGENT_MOCK` 显式区分、空会话与空任务列表 |
| [`sse-task-events.json`](sse-task-events.json) | B05 / B06 | `GET /api/v1/tasks/{taskId}/events` SSE 帧序列：正常生命周期（`task.snapshot` → `task.status` → `task.progress` (`percent: null`) → `task.completed`）、`Last-Event-ID` 断线重连恢复、乱序保护示例及失败流（`task.failed`） |
| [`error-responses.json`](error-responses.json) | B01–B06 | 全量标准 HTTP 错误响应信封：`400`、`401`、`403`、`404`、`409`（含 `Idempotency-Key` 摘要冲突与状态冲突）、`413`、`415`、`422`、`429`、`500`、`503` |
| [`pagination-and-empty-states.json`](pagination-and-empty-states.json) | B01–B06 | 分页边界（第 1 页、末页、超尾页空列表）与全模块空态响应（`items: [], total: 0`） |

## 约束声明

1. **禁止掺入 KnowledgeWeaver 内部结构**：所有样例均不含 `Chunk`、`Embedding`、`Entity`、`Relation`、`Evidence Graph`、`objectKey` 或主机绝对路径。
2. **模拟状态显式标识**：`b05-b06-sessions-tasks.json` 与 `sse-task-events.json` 中所有任务均标注 `executionMode: "FAKE_AGENT_MOCK"`，且 `task.progress` 中 `stage` 与 `percent` 为 `null`。
3. **跨文件一致的固定 UUID**：
   - 用户：`11111111-1111-4111-8111-111111111101`（Alice / OWNER）等
   - 组织：`22222222-2222-4222-8222-222222222201`（Acme Research）等
   - 空间：`33333333-3333-4333-8333-333333333301`（个人空间）、`33333333-3333-4333-8333-333333333302`（团队空间）
   - 知识库：`55555555-5555-4555-8555-555555555501`（活跃）、`...02`（空）、`...03`（归档）
   - 任务：`99999999-9999-4999-8999-999999999901`（QUEUED）至 `...04`（RUNNING）
