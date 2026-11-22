# KnowSphere ↔ KnowledgeWeaver 接口对齐与协商

计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1  
状态：规划基线；双方没有已冻结的外部 Agent 契约。  
边界：两项目分开开发。本文件只记录只读审查、事实、候选方案和协商项，不授权改写 KnowledgeWeaver。

## 1. 只读核查范围与当前状态

KnowSphere 根目录为 D:/agent/KnowSphere。现有资料只有 README、docs/01 至 docs/07 和 contracts/knowledgeweaver/README.md；没有源代码、前端项目、.git 或 Git 分支。立项文档将 Agent 字段、消息、鉴权、文件引用、任务状态、结果、进度及取消语义均列为 TBD。

KnowledgeWeaver 根目录为 D:/agent/KnowledgeWeaver。已阅读其 README、AGENTS、planning 下的项目/架构/接口/数据模型/技术栈/批次计划/协作协议/任务台账/能力核查、B06/B07/B08 批次说明、ADR、templates 和运行状态。实际实现可在当前活动工作树 D:/codex/5fd0/KnowledgeWeaver/src/knowledge_weaver 只读查看；该工作树的 Git status/HEAD 命令返回 Permission denied，因此当前分支和提交 SHA 未能独立验证。

最新可读运行事实来自 D:/agent/KnowledgeWeaver/.kw/runtime/tasks.json 与 checkpoint.json：2026-11-21 15:49（Asia/Shanghai）revision 306，project_status=WAITING_EXTERNAL；B06 已完成；B07.final 代码已集成，但节点因官方 111 轮评测输入 BLOCKED；仍需获许可语料、人工审核 Gold 标注和冻结的 source-family split；B08 仍为 PENDING。state/planning/tasks.json 是规划快照，不是运行账本；state/monitoring/latest.json 指向较早的 2026-11-21 15:01 报告。启动任何联调批次前必须重读最新 runtime。

实际代码观察：
- 有 Python 内部端口和实现：PipelineService.ingest/delete_source、Retriever.retrieve、AgentService.investigate、KnowledgeStore 的上下文/片段/证据/引用校验。
- 内部 DTO 使用 Pydantic v2，包括 QueryContext、RetrievalQuery/Result、InvestigationRequest、Answer、IngestRequest、DeleteSourceRequest、IndexReport。ErrorEnvelope 有 schema_version=1、code、message、request_id、retryable、details。
- IngestRequest/DeleteSourceRequest 有内部幂等键；相同键配不同请求摘要产生冲突。ingest 的 source_spec.logical_uri 必须指向本机目录并位于配置的 allowed_roots 下。
- Answer 包含 claims、evidence_ids、relation_ids、status、usage；证据正文需通过内部 KnowledgeStore 获取。调查服务支持内部取消标志/事件和 trace callback，但不是远程取消 API 或持久化进度事件。
- 当前源码没有 knowledge_weaver/api 模块或路由代码；FastAPI 仅列在 B08 可选依赖中。文档中本机 /v1 HTTP 路由是计划，不是已实现接口。
- 源码/依赖未发现 RabbitMQ/AMQP 客户端、交换机、队列或路由实现；KnowledgeWeaver 没有已确认的 MQ 合同。
- 模型按 corpus/generation/source 过滤；未发现平台 tenant 身份或空间授权字段，不能证明已支持 KnowSphere 团队空间隔离。
- KnowledgeWeaver 的解析、事实库、索引、推理、证据图和算法归其独立项目。KnowSphere 只持有平台目录、权限、任务和最小展示投影/受控引用。

## 2. 兼容矩阵

| 能力 | KnowSphere 立项资料 | KnowledgeWeaver 设计/代码事实 | 状态 | 决策 |
|---|---|---|---|---|
| 平台 REST/SSE | /api/v1 建议端点、任务快照和 SSE | 尚无对外路由；B08 文档列的本地 /v1 路由未实现 | KnowSphere 内部提案；跨项目未确认 | B00 以 OpenAPI 冻结前后端契约，不称为 Agent 协议 |
| KnowledgeBase/corpus | KnowSphere 有 Space/KnowledgeBase | 使用 UUID corpus_id；无 KB 概念或映射表 | 候选/TBD | 建议 KnowSphere 持久化外部映射；一对一仅为候选 |
| 来源类型 | FILE、WEB_PAGE、GIT_REPOSITORY | PDF、DOCX、Markdown、python_repo；无网页 source | 部分内部可映射；Web/Git 未确认 | 只同步书面确认支持的类型，其他只保留平台登记 |
| Resource 生命周期 | Resource/ResourceVersion、归档、逻辑删除 | ingest 建代次；delete_source 以新 generation 逻辑删除 | 内部能力；外部更新/重建语义未定 | 确认 upsert、rebuild、删除完成条件、补偿与保留期 |
| 文件访问 | 私有对象存储；引用方案 TBD | ingest 仅接受本机 allowlist 目录；无对象存储引用协议 | 不兼容 | 不传对象键、永久 URL 或本机绝对路径；先谈安全读取边界 |
| 任务提交 | QNA/INVESTIGATION 平台请求 | Pipeline/Agent 为内部 Python 调用；HTTP job 包装仍属 B08 计划 | 外部请求协议不存在 | B05 先做平台 Task 与 AgentPort；B08 才接外部服务 |
| Query/Investigate | 平台两类入口 | 有 RetrievalQuery→RetrievalResult、InvestigationRequest→Answer 内部方法 | 内部 DTO 存在；产品语义未对齐 | 确认首个对外能力、同步/异步、预算和超时 |
| Import/rebuild/delete | MQ 预留逻辑命令 | 内部 DTO/数据库 job 存在；没有对外提交/查询 API | 内部可用；远程任务 API 未确认 | 冻结 jobId、状态、幂等、重试与重建命令 |
| 进度事件 | 平台 SSE 建议 | 内部 trace callback；无 MQ/HTTP 事件出口 | 未确认 | 先谈受理/运行/成功/失败；不臆造百分比 |
| 结果/证据 | ResultReference 占位 | Answer 只有 claim/evidence ID；证据正文经内部存储读取 | 内部结构存在；共享读取未确认 | 确认结果持久化者、证据解析、大小/保留；平台保存最小投影 |
| 错误 | 平台有 HTTP 错误类别 | ErrorEnvelope/错误码为内部实现 | 内部已确认；传输映射未确认 | 映射 retryable/HTTP 类别，过滤敏感 details/堆栈 |
| 幂等 | 平台 REST 建议 Idempotency-Key | ingest/delete 有 corpus 范围内部幂等；无消息键 | 部分内部确认 | 冻结外部 key 范围、摘要冲突、保留期及消费去重 |
| 取消/超时 | 平台取消 TBD | deadline_utc 和本进程 cancel flag/event；无远程取消端点 | 内部信号存在；远程语义未确认 | 定义截止传播和取消确认；未确认不显示已取消 |
| 鉴权/租户 | 平台按 space 授权 | allowlist 与 corpus/source 过滤；无对外认证/tenant claim | 未确认且安全阻断 | 外部认证和强制租户隔离验证前不接入团队数据 |
| Schema/版本 | /api/v1 是建议 | 内部 schema_version=1；计划 HTTP /v1；无外部兼容规则 | 外部未确认 | 外部合同单独版本化，说明兼容窗口和升级策略 |
| trace/correlation | 计划 traceId/correlationId/taskId | QueryContext.request_id 存在；trace 是内部 callback/in-memory | 部分内部能力 | 冻结跨边界 ID 映射、事件回传和脱敏 |
| 回调/结果存储 | 倾向平台保存投影或受控引用 | 无外部 callback；存储模型存在但服务边界未完成 | 未确认 | MQ 事件回送优先讨论；确认大结果受控存储、TTL 与删除 |

## 3. 精确协商问题与建议

以下问题需 KnowledgeWeaver 负责人书面回答；本规划不会向对方会话发送消息。

1. **KB/corpus 映射**：一个 KnowSphere KnowledgeBase 是否对应一个 corpus？创建、改名、归档、删除时谁生成/持有 corpus_id？source_id 是否由 KnowledgeWeaver 生成？建议 KnowSphere 保存不可变 KB↔corpus、Resource↔source、ResourceVersion↔source-version 映射，不强迫两边共用主键。
2. **来源及生命周期**：首期支持 PDF、DOCX、Markdown、Python/Git 仓库中的哪些？WEB_PAGE 是否明确不支持？如何表示新版本、重导入、强制重建、逻辑删除、失败补偿和旧 generation 清理？建议只启用已确认类型；网页只保留平台登记。
3. **文件/对象引用**：当前要求本机 allowlist 目录。是否接受内容流、已挂载的受控目录或短时授权下载？对象存储是否由 KnowSphere 提供读取端点？如何限制路径、大小、有效期与租户？建议不传永久 URL、bucket/key、密钥或 KnowSphere 主机绝对路径。
4. **部署与传输**：B08 的 /v1 是计划中的本机服务吗？另一进程是否可访问，绑定地址、端口、TLS、身份认证是什么？是否计划实现 RabbitMQ consumer/publisher？若用 MQ，交换机/队列/路由键、方向、持久化、DLQ、broker ownership、adapter owner 是什么？建议 KnowSphere Outbox 继续作首选异步边界；实际选择取决于 KW 可运行能力和双方评审。
5. **任务语义**：RetrievalResult 与 Answer 是两种产品能力吗？首期映射哪个？同步返回还是异步 job？重启后 running job、完成状态和 retryable 条件是什么？建议先选一种能安全展示的能力，不照搬内部预算/trace。
6. **进度事件**：能否提供稳定的受理/运行/成功/失败事件？是否支持进度/步骤/百分比？事件 ID、顺序、重复、迟到如何定义？建议无可靠量化数据时只显示文本状态。
7. **结果和证据**：Answer 的共享 schema 是什么？evidence_ids 是否能经受保护接口解析到 quote/locator/source/version？推送正文还是受控引用？谁保存、保留多久，删除空间时如何处理？建议平台保存最小投影与授权引用。
8. **错误与重试**：内部 ErrorEnvelope 是否会作为外部协议？各错误码如何映射 HTTP/MQ retryable？重试次数/间隔与 DLQ 重放权限如何定义？建议区分永久/瞬态错误并屏蔽敏感 details。
9. **幂等与并发**：外部 idempotencyKey 的生成方、唯一范围、摘要冲突与过期规则是什么？同一 corpus 并发 rebuild 如何判定？事件去重 ID 是否跨重试稳定？建议 requestId/taskId 与 commandId 分开。
10. **取消/超时**：是否支持远程取消，何时确认？deadline 由谁计算、单位与最大值是什么？超时任务是否可查询？建议未得到取消确认前保留运行/超时状态。
11. **身份与隔离**：KnowSphere user/space/tenant 如何传递？每次读取/搜索/证据解析怎样强制 corpus 隔离？当前 allowlist 是否仅支持单机信任？建议团队数据安全隔离未通过前禁用团队 Agent 任务。
12. **版本、trace 和回调**：协议版本放 URL/header/schemaVersion？是否支持 N 与 N-1？correlationId/traceId 如何贯穿消息、日志、事件和结果？MQ 结果事件/HTTP callback 如何认证与防重放？大结果从何处安全读取？

## 4. 暂行方案与进入联调门槛

- KnowledgeWeaver 外部契约版本为 **NONE / TBD**。Python Protocol、Pydantic DTO、计划中的本机 HTTP 路由都不是双方协议。
- KnowSphere 前后端候选契约标签为 **KS-PLATFORM-API-v1.0-DRAFT**。B00 产出评审通过的 OpenAPI 与 fixtures 后，才能标记为 KnowSphere 内部 FROZEN；不代表 KW 外部合同冻结。
- B05 实现平台 Task/Session/Event/ResultReference、Outbox/Inbox 领域边界和 AgentPort；开发/验收用明确标注的 FakeAgentPort。任务 QUEUED 只代表平台已保存请求。
- B07 只做通用、可配置 RabbitMQ seam 和本地 fake consumer 测试，不设置 KW routing/schema 默认值。
- B08 是唯一跨项目适配实施批次。启动条件：双方版本化合同、认证与租户审查、共享样例/契约测试、可达联调环境、失败与回滚策略均有证据。
- 外部契约未冻结时 B01–B07、B09 继续；B08 保持 BLOCKED_EXTERNAL_CONTRACT。KnowledgeWeaver 的 Gold 111 轮评测不阻塞 KnowSphere 平台底座。

## 5. 决策记录

每项仅用 CONFIRMED_INTERNAL、PROPOSED_KS、CONFIRMED_BOTH、DEFERRED_COMPAT、BLOCKED_EXTERNAL、NOT_SUPPORTED。记录证据路径/检查日期、双方确认者、合同版本、兼容影响、负责人和复核条件。无书面证据不得标 CONFIRMED_BOTH。

