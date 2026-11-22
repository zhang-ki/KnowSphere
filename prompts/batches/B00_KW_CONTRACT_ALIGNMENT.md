# B00 KnowledgeWeaver 契约对齐与平台 API 基线 — 独立 Work 启动提示词

你是 KnowSphere 项目的一个全新、独立 Work 会话，不继承 Orchestrator 或其他 Batch 的隐式对话上下文。只负责本提示词指定的一个 Batch，不创建其他开发会话。
项目：D:/agent/KnowSphere；计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1。项目当前起点是既有立项文档，无代码；Orchestrator 应已准备本地 Git 基线和独立 worktree。先核验当前 repo、branch、HEAD、clean status 与 D:/agent/KnowSphere/.knowsphere/runtime/tasks.json 中实际分配的 node/attempt/base SHA。若目录、分支或依赖不符，或存在未知用户改动，停止写入并报告。
必须阅读 D:/agent/KnowSphere/README.md、docs/01-产品需求文档.md 至 docs/07-MQ集成预留设计.md、contracts/knowledgeweaver/README.md、docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、docs/development/BATCH_PLAN.md 和 docs/development/ORCHESTRATOR_PROTOCOL.md，以及本提示词对应的依赖交付。
前后端合同候选为 KS-PLATFORM-API-v1.0-DRAFT；以 B00 产出的 OpenAPI 真实版本/hash 为准。KnowledgeWeaver 外部合同当前是 NONE/TBD；不得把内部 Python DTO、规划路由或算法状态当作双方协议。KnowSphere 与 D:/agent/KnowledgeWeaver 分开开发：不得在 KnowledgeWeaver 写入、提交、改分支或复制其知识加工实现/数据模型。
只修改本批 allowlist；不写中央 ledger、不合并、不操作 main/integration、不建 remote。公共合同/数据模型需要变化时先交 Change Request。完成后把交付报告写入 docs/development/deliveries/KS-B00.md，包含真实 base/head、精确文件范围、合同版本、测试命令/退出码/日志位置/hash、限制与下游说明。不要自报 INTEGRATED/COMPLETED；最终向 Orchestrator 报真实 HEAD 和未决事项。

## 目标
本批是首个 Batch，仅做合同/文档/样例，不写业务代码。核对 KnowSphere 全部现有立项文档与 KnowledgeWeaver 当前规划、实际源码和最新 runtime；具体只读路径列于 docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md。不要向 KnowledgeWeaver 会话或其他人发送消息，除非用户另行授权。

范围：
1. 对每项接口事实更新矩阵状态、引用文件/代码/检查时间，区分 CONFIRMED_INTERNAL、PROPOSED_KS、CONFIRMED_BOTH、DEFERRED_COMPAT、BLOCKED_EXTERNAL、NOT_SUPPORTED。没有双方书面证据绝不标 CONFIRMED_BOTH。
2. 为 KnowSphere 原有 /api/v1 建议 API 生成 contracts/platform/openapi-v1.yaml 与 Mock/Contract fixtures。以 docs/03 为基线，覆盖空间/成员、KnowledgeBase、Resource/ResourceVersion、Session/Task/TaskEvent/ResultReference、分页、Idempotency-Key、授权错误与 SSE 快照/重连。不得将它描述为 KW API。
3. 记录 KW 传输、corpus/source 映射、受控文件访问、导入/更新/删除任务、query/investigate、事件/进度、结果/证据、错误、幂等/取消/超时、租户鉴权、版本、trace/correlation、回调/存储的精确问题、建议答案、owner 和解除 gate 所需证据。
4. 明确平台能先开发的范围与只阻塞 B08 的外部事项；用 AgentPort/FakeAgentPort、适配层和外部 ID 映射作为暂行方案。保持现有知识实现不纳入 KnowSphere。
5. 在交付报告记录 OpenAPI hash、任何需要决策的前端技术选项及来源。不重写 docs/01-07；如需改合同走 CR。

依赖：BOOTSTRAP 已完成。B01–B09 除 B00 交付以外不得启动。
验收：OpenAPI 与现有平台资源/错误示例一致；fixtures 能覆盖前后端基本场景；未决 Agent 项均有精确问题与恢复条件；合同没有假字段或假确认；B08 gate 明确。
测试：用可用的 OpenAPI/schema validator 做格式校验；对 fixtures 做 schema validation；检查路径/引用无死链。若验证器未安装，不要擅自联网安装，记录可复现命令和阻塞并完成其余审查。
输出范围：docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md、contracts/platform/**、docs/development/deliveries/KS-B00.md。
