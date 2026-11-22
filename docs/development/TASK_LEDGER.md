# KnowSphere 任务台账模板与初始状态

计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1  
项目路径：D:/agent/KnowSphere  
运行账本：D:/agent/KnowSphere/.knowsphere/runtime/tasks.json（首次启动 create-only 初始化）  
本文件是初始化说明，不是正在运行的账本。

## 1. 当前初始状态

KnowSphere 目前只有 README、docs/01 至 docs/07、contracts/knowledgeweaver/README.md。没有源代码、.git、本地 Worktree 或独立开发会话。Codex 已注册相同路径的 local project，但 list_projects 返回 isGitRepository=false。没有 KnowSphere Orchestrator threadId、project_instance_id、Batch 或部署环境。

初始状态为 PROJECT_PLANNING / NO_RUNTIME_LEDGER。不得用 KnowledgeWeaver 的 task instance、会话 ID、分支或状态填充 KnowSphere。首次启动由唯一 Orchestrator 生成 project_instance_id，绑定自己的 threadId/hostId 后初始化 ledger；既有文件不覆盖。

## 2. 状态机

成功路径：

PENDING → READY → IN_PROGRESS → READY_FOR_REVIEW → INTEGRATING → INTEGRATED → COMPLETED

- PENDING：依赖未满足。
- READY：依赖、契约 hash、资源和独立 Work 能力已核实，可派发。
- IN_PROGRESS：有真实活动 Work。
- READY_FOR_REVIEW：交付已提交，待核对 diff、测试和独立审查。
- INTEGRATING：候选合并与合并后验证中。
- INTEGRATED：已通过审查/测试并 CAS 推进 integration。
- COMPLETED：里程碑验收完成且证据已保存。
- BLOCKED_EXTERNAL：外部协议/人类输入/环境门槛未满足。
- FAILED：当前 attempt 失败；证据保存，按有限重试或进入人工队列。
- CANCELLED：只由用户明确取消，不由 Monitor 推断。

Orchestrator 状态可为 RUNNING、WAITING_RUNNING、WAITING_EXTERNAL、PAUSED、PROJECT_COMPLETED。只有用户明确要求才设 PAUSED。BLOCKED_EXTERNAL 不是项目完成。INTEGRATED 与 COMPLETED 不可混用。

## 3. 批次初始台账

| 节点 | 状态 | 依赖 | 初始说明 |
|---|---|---|---|
| BOOTSTRAP | NOT_STARTED | 无 | Orchestrator 核对现场，初始化本地 Git 基线和 runtime；不实现业务 |
| B00 | PENDING | BOOTSTRAP | 合同对齐和 OpenAPI/mock；未确认 KW 项可标 DEFERRED_COMPAT 后完成 |
| B01 | PENDING | B00 | 后端身份、组织、空间和授权 |
| B02 | PENDING | B00 | 前端壳、空间/组织页面；与 B01 并行 |
| B03 | PENDING | B01 | 后端知识库/资源/文件存储 port |
| B04 | PENDING | B02 | 前端知识库/资源/上传；与 B03 并行 |
| B05 | PENDING | B01、B03 | 后端 Session/Task/Outbox/Inbox/AgentPort |
| B06 | PENDING | B02、B04 | 前端 Session/Task/Result/SSE；与 B05 并行 |
| B07 | PENDING | B05 | RabbitMQ seam 和 fake consumer contract tests |
| B08 | BLOCKED_EXTERNAL | B00、B05、B07、双方合同/部署/安全确认 | 当前无已冻结 KW wire contract；不阻塞平台批次 |
| B09 | PENDING | B01–B07 | FakeAgentPort 平台 E2E 与本地交付 |

首次运行后只有 B00 在 BOOTSTRAP 完成后可变 READY。B08 只有双方书面 CONFIRMED_BOTH 合同、可达联调边界、安全审查和共享样例齐备后才能 READY。

## 4. 写入与幂等规则

只有 Orchestrator 写 tasks.json。每次：
- 核对 plan_version、project_instance_id、最新 revision；
- 持全局 writer lock，事件有 event_id 和递增 seq；
- 派发意图先落盘；创建会话超时先对账，不能重复派发；
- 临时文件 flush/fsync 后同目录原子替换；
- 保存 previous revision/hash、dispatch/merge transaction、checkpoint 和 gate evidence；
- task/thread/branch/attempt 唯一去重；旧 session 未确认结束前不创建新 attempt；
- 保留最近 20 份快照和里程碑点；敏感字段、凭据、原文和签名链接不入 ledger。

Monitor 只写独立结构化观察报告；Orchestrator 核对事实后更新状态。session final、绿色 badge 或 Worker 自报不构成完成证据。

## 5. 必需字段

project_instance_id、plan_version、revision、event_seq、project_status、task_id、batch_id、dependencies（含 required_status）、dispatch_id、attempt_id、assigned_session_id、host_id、worktree、branch、base_commit、head_commit、integrated_commit、retry_count、last_checkpoint（artifact_path/hash/observed_commit/event_seq）、delivery_status、openapi_hash、agent_contract_version、gate_evidence、blocked_reason、created_at、updated_at、next_action。

各 ID/分支/worktree/SHA 只采用真实工具返回值；外部依赖保存证据路径和检查时间；不复制 KnowledgeWeaver 的运行标识。

## 6. KnowledgeWeaver 外部阻塞快照

2026-11-21 15:49（Asia/Shanghai）KnowledgeWeaver runtime ledger revision 306 为 WAITING_EXTERNAL；B07.final 代码已集成，但官方 111 轮评测仍等获许可语料、人工审核标注与冻结来源分组，B08 未派发。该快照不是 2026-11-22 的当前状态承诺，启动 B00/B08 前需重读。Gold 评测不阻塞 B01–B07/B09；外部 KW wire contract 缺失只阻塞 B08。

