# KnowSphere Orchestrator 与 Work 会话协议

计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1  
项目路径：D:/agent/KnowSphere  
Codex local project 记录：KnowSphere，projectId=b1a5fc3e-c289-4876-8a60-f8eca8f460b1，host=local；当前 list_projects 返回 isGitRepository=false。派发前复核。

## 1. 职责

Orchestrator 是唯一调度者和运行账本写入者。它读取文档与台账，创建/恢复批次，为每批建立独立 Work 会话，核对真实会话和提交，开展独立审查，候选合并后验证，推进 integration，更新 TASK_LEDGER，处理阻塞/有限重试/回滚并汇报。

Work 只实现提示词指定的一个 Batch，不创建开发会话、不改中央账本、不自行集成。监控器只采集证据并唤醒既有 Orchestrator；不派工、不改状态。Monitor 和 Orchestrator 不得同时持有 ledger writer lock。

## 2. 启动前核查与 Git 准备

首次启动和每次恢复都要：
1. 对照 D:/agent/KnowSphere 真实路径，阅读 README.md、docs/01 至 docs/07、contracts/knowledgeweaver/README.md、本目录计划及对应 Batch prompt。发现用户新文件/未提交修改时保留。
2. 只读重查 D:/agent/KnowledgeWeaver 的 docs/planning/INTERFACES.md、PROJECT.md、ARCHITECTURE.md、DATA_MODEL.md、TASK_LEDGER.md、BATCH_PLAN.md、ORCHESTRATOR_PROTOCOL.md、WORKTREE_COLLABORATION.md、CAPABILITY_AUDIT.md、相关 batches 与最新 .kw/runtime/tasks.json/checkpoint.json。旧快照不能覆盖新事实。
3. 不运行 KnowledgeWeaver 代码，不写入/提交/切换其分支或工作树。资料不可读时标 BLOCKED_EXTERNAL_ACCESS，不从聊天推断。
4. KnowSphere 目前没有 .git。确认该目录仍无 Git 元数据后，可以在该项目内创建本地 Git main，并用精确 allowlist 提交现有立项文档为基线；不初始化 D:/agent 父目录，不创建 remote，不改写原始文档。若发现已有 repo、删除/改名或不明用户修改，保留现场并入人工队列。
5. 从 main 创建 integration。重新调用 list_projects，确认相同路径仍注册为 project，且 isGitRepository=true、hostId=local，才使用 Codex project/worktree 模式创建 Work。若工具仍报告 false、会话不绑定独立 Worktree、路径不符或无法观察，停止派发并报告门禁；不能让多个 Work 共用主目录。
6. 确认实际 Orchestrator threadId/hostId 后 create-only 初始化 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json、events.ndjson、checkpoint.json 与锁。不得复用 KnowledgeWeaver 实例、历史聊天、旧 ledger 或 session。

## 3. Work 隔离与调度

- 每个 Batch/attempt 有唯一 branch、worktree、thread/sessionId。branch 名以 BATCH_PLAN 为准，所有 SHA/目录/ID 采用 Git 和会话工具的真实返回值。
- 每个新 Work 会话只收到对应启动提示词和真实 NODE、PLAN_VERSION、INSTANCE_ID、ATTEMPT_ID、projectId、worktree、branch、base SHA、依赖交付、OpenAPI hash、契约版本、验收门槛。不能依赖 Orchestrator 隐式上下文。
- 按 BATCH_PLAN 的 dependencyStatus 计算 READY。业务依赖须 INTEGRATED；里程碑 gate 须 COMPLETED。B08 还需书面 CONFIRMED_BOTH 版本、可达部署和安全门禁。
- 最多 3 个活动实现/审查 Work；审查也占槽。只有确认会话结束并核对交付后释放槽，沉默不代表结束。
- 派发前先写 dispatchId、node、attempt、base SHA、branch、planHash intent。调用超时后先按 dispatchId/会话清单对账，不盲目重建会话。
- Work 只提交本批 allowlist 文件，不运行 git add .。范围外变更、合同漂移、凭据/私有内容进入仓库时停止并报告。

## 4. 审查、集成与恢复

Worker 提交不等于通过。Orchestrator 核实：
- thread/session 状态、实际 branch、base/head 与派发记录一致；
- 工作树洁净，base 是 head 祖先，diff 只含该批 allowlist；
- 测试证据绑定同一 head，有命令/退出码/日志/受影响回归；
- OpenAPI/schema hash 与分派时一致；共享契约变更有批准的 CR；
- 无秘密、私有原文、永久签名 URL、越界依赖或其他项目文件；
- 独立 review PASS 绑定实际 head，所有 Finding 已修复并复审。

通过后从 integration SHA=S 和 worker head=H 建一次性 candidate，合并得到 M；在 M 上跑测试。门禁通过、candidate 洁净且 integration 仍为 S 时，CAS 推进 integration=S→M。失败保留 S/H/M、rollback ref 和测试日志，integration 不动。CAS 失败时重建 candidate，不覆盖并发者。禁止 reset --hard、force push、改写交付历史或自动删未知 worktree。main 只在里程碑 review 后 fast-forward。

每批自动修复最多 2 次。架构/安全/租户、外部协议、不可逆数据操作和跨项目写入不猜测，进入 human_queue。已集成成果后来失效时冻结其下游闭包；不强制回退共享 ref，改用受审查 revert/change candidate。

## 5. 状态与台账

唯一运行账本：D:/agent/KnowSphere/.knowsphere/runtime/tasks.json；规划模板：docs/development/TASK_LEDGER.md。runtime gitignored，所有 Worktree 共用同一绝对路径，Worker 不写。单个 Orchestrator 持 OS 排他 writer lock，按 revision 读取后写临时文件、flush/fsync、同目录原子替换，并追加单调 event_seq/event_id/checksum。保存最近 20 份快照和里程碑点；不存密钥。

INTEGRATED 表示已进 integration 且绑定测试/审查证据；COMPLETED 表示里程碑正式验收。BLOCKED_EXTERNAL 记录外部依赖与恢复触发；WAITING_RUNNING 用有界等待；WAITING_EXTERNAL 保存 checkpoint 而不是宣布完成；只有必需节点完成、无活动会话/待集成/人工队列并通过 release review 才能标 PROJECT_COMPLETED。

每条任务保存 batch_id/status/dependencies/dispatch_id/attempt_id/session_id/host_id/worktree/branch/base/head/integrated_commit/retry_count/last_checkpoint/delivery_status/gate_evidence/openapi_hash/agent_contract_version/blocked_reason/updated_at。Monitor 观察写 .knowsphere/runtime/monitoring/reports/，不改 tasks.json。

## 6. 高风险停点与自主推进

在 KnowSphere 项目范围内的可逆文档/代码修改、分支/worktree、常规本地测试、候选集成、备份和结构化记录按已批准批次自动推进。以下动作立即停下并请求用户决定：不可逆删除或覆盖、生产数据清理、权限/防护设置变化、凭证录入/轮换、跨项目写入、外部云资源/公开部署、收费模型/API 调用、变更外部系统或无法确认后果的系统操作。

一个会话不能保证永远运行。通过持久台账、检查点、真实 Work 状态和获批周期唤醒恢复；没有真实自动化时明确需要人工再次唤醒，不声称后台运行。

## 7. 监控频率与自动化

Codex Automation 工具可用，但当前 KnowSphere Orchestrator 尚未启动，也没有真实目标 threadId、runtime ledger 或活动 Work。不要把本规划聊天设为监控目标，也不在本阶段创建 schedule。推荐可观测数据源：runtime ledger/checkpoint、Codex 会话状态、Git branch/ref/diff、交付记录与测试日志。活动 Work 期间可建议每 30 分钟作为初始频率；创建真实自动化前，先向用户确认频率、数据源和正确 Orchestrator thread。定时器只唤醒同一 Orchestrator，不直接派工、合并或写 ledger。

