# KnowSphere 前后端同步开发 Batch 计划

计划版本：KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1  
平台 API 候选：KS-PLATFORM-API-v1.0-DRAFT；B00 评审后才能标为 KnowSphere 内部冻结。  
KnowledgeWeaver 外部合同：NONE / TBD。  
源码起点：D:/agent/KnowSphere 目前只有立项文档，无 .git、后端或前端代码。先建立本地 Git 基线，再开始 B00。

## 1. 原则与独立验收

前后端共用版本化 OpenAPI、mock fixtures、错误/状态模型。前端不等未冻结的 KnowledgeWeaver 协议；后端不把 Agent 内部 DTO 塞进平台 API。KnowSphere 持有用户、空间、权限、目录、任务和结果引用。KnowledgeWeaver 独立持有解析、索引、检索、推理、文档块、向量、实体关系和证据图；不得在 KnowSphere 复制其内部实现。

当前 KnowledgeWeaver 没有已确认 MQ/HTTP 外部契约。B00 可将未确认项明确标为 DEFERRED_COMPAT 后释放平台批次；B08 联调保持外部门禁。B07 不定义 KW wire schema。每个 Batch 开一个独立 Work 会话和 worktree，开发/审查总并发不超过 3。

## 2. DAG

```mermaid
flowchart TD
  BOOT[本地 Git 基线与 runtime ledger] --> B00[B00 合同对齐与平台 API v1]
  B00 --> B01[B01 后端身份/空间]
  B00 --> B02[B02 前端壳/空间]
  B01 --> B03[B03 后端 KB/资源]
  B02 --> B04[B04 前端 KB/资源]
  B01 --> B05[B05 后端任务/Outbox]
  B03 --> B05
  B02 --> B06[B06 前端任务/结果/SSE]
  B04 --> B06
  B05 --> B07[B07 RabbitMQ seam]
  B00 --> B08[B08 KW adapter]
  B05 --> B08
  B07 --> B08
  CONTRACT[双方确认的 KW 契约与联调门禁] --> B08
  B01 --> B09[B09 平台 E2E 与交付]
  B02 --> B09
  B03 --> B09
  B04 --> B09
  B05 --> B09
  B06 --> B09
  B07 --> B09
```

B08 不阻塞 B09 平台 MVP；B09 通过 FakeAgentPort 验收平台完整路径，并将真实 KW 联调单独标记。B08 未通过时不得宣称“已接入 KnowledgeWeaver”。

## 3. Batch 划分

| Batch | 目标/范围 | 依赖与并行 | 交付文件/模块 | 验收标准与测试 |
|---|---|---|---|---|
| B00 | 核对两边资料/实际能力；冻结 KnowSphere OpenAPI 和 mock 边界；逐项确认、暂缓或阻塞 Agent 契约 | Bootstrap；其余开发等 B00 | docs/integration 矩阵/decision log；contracts/platform/openapi-v1.yaml；共享 JSON fixtures；本批交付报告 | OpenAPI 覆盖平台域、权限错误与 SSE；前后端只依赖此合同；KW 未确认项有状态、证据、owner，不冒充冻结 |
| B01 | Spring Boot 模块化单体、身份主体抽象、组织、个人/团队空间、成员角色与授权 | B00；与 B02 并行 | 后端构建、迁移、identity/organization/space 模块 | 服务端逐对象授权；开发身份仅限 local/test；生产默认拒绝；迁移可在空库初始化 |
| B02 | 前端应用壳、导航、用户/空间切换、组织和成员页面、空态 | B00；与 B01 并行 | 前端构建、路由、API client、状态、mock server 和页面 | 只用 OpenAPI；loading/empty/error/forbidden 状态齐全；切空间不泄漏缓存 |
| B03 | 知识库、资源/版本元数据、网页/仓库登记、受控文件上传和对象存储抽象 | B01；与 B04 并行 | knowledgebase/resource 模块、迁移、对象存储 port/本地适配 | 校验空间权限、文件大小/类型/hash；版本与逻辑删除可追溯；不抓网页、不 clone、不解析 |
| B04 | 前端知识库目录、资源列表/详情、网页/仓库登记、上传、版本与归档状态 | B02；与 B03 并行 | 页面、表单、上传状态、mock fixtures | 与 B00 API 一致；不臆造上传进度；覆盖空态、失败、无权和版本状态 |
| B05 | Session/Task/TaskEvent/ResultReference、权限、幂等、持久事件/SSE 后端、Outbox/Inbox 与 AgentPort | B01+B03；与 B06 并行 | task/session/result 模块、消息 ports、FakeAgentPort | 任务+Outbox 原子提交；重复/迟到/乱序不重复副作用/倒退终态；未冻结 KW schema 时不发 Agent 消息 |
| B06 | 前端会话、问答/调查入口、历史/详情/结果引用、SSE 重连和状态页 | B02+B04；与 B05 并行 | Session/Task 页面、事件客户端和 fixtures | 仅显示服务器观察状态；断线后快照/Last-Event-ID 恢复；引用查询复核空间权限 |
| B07 | RabbitMQ publisher confirm、有限重试、Inbox 去重、DLQ/告警、通用载荷 seam、本地 fake consumer contract tests | B05；可与 B06 并行 | messaging adapter、配置、指标与测试 | 真实本地 broker 下测重复/失败/重试/DLQ；消息不含正文/密钥；无 KW 路由/schema 配置时安全停用 |
| B08 | 唯一 KW adapter、外部 ID 映射、双方样例/contract tests 和最小联调 | B00+B05+B07+双方合同/部署/安全门禁 | adapter、共享 schema/examples、联调/回滚记录 | 认证/租户、文件访问、任务/错误/幂等/超时/结果均过双边合同测试；任何 TBD 未闭合则仍 BLOCKED_EXTERNAL |
| B09 | FakeAgentPort 完整平台 E2E、本地 Compose、健康/队列告警、备份恢复及用户/运维文档 | B01–B07；B08 是条件性附加 smoke | E2E、开发部署配置、运维和验收文档 | 平台完整路径可在本地重演；权限/恢复正确；明确报告真实 KW 是否未集成 |

具体启动提示词为 prompts/batches/B00_KW_CONTRACT_ALIGNMENT.md 至 B09_PLATFORM_E2E.md。

## 4. 并行组与首个可执行序列

1. **Bootstrap（Orchestrator 主会话）**：核对目录、用户修改和项目注册；若无 .git，建立本地 main 基线与 integration；不创建 remote。
2. **B00**：单独启动契约核查和平台 OpenAPI。外部答复若缺席，将 KW 项标成 DEFERRED_COMPAT 或 BLOCKED_EXTERNAL；只要平台 API 稳定且适配层隔离，B00 可结束。
3. **并行组 A：B01 + B02**：前后端独立 Work，按同一 OpenAPI 开发。
4. **并行组 B：B03 + B04**：资源后端与 UI 并行，前端使用 mock。
5. **并行组 C：B05 + B06**：任务后端与页面并行。
6. **并行组 D：B07 + B09**：MQ seam 和平台 E2E/交付可并行排期；B09 不等待外部 Agent。
7. **B08**：只在书面外部合同、隔离、存储、传输和测试环境确认后启动。不等待 KnowledgeWeaver Gold 111 轮评测即可开始平台批次；不绕过 B08 的安全门槛做真实联调。

## 5. Git/worktree 策略

建议批次分支：task/ks-b00-contract、task/ks-b01-backend-spaces、task/ks-b02-frontend-spaces、task/ks-b03-backend-resources、task/ks-b04-frontend-resources、task/ks-b05-backend-tasks、task/ks-b06-frontend-tasks、task/ks-b07-mq-seam、task/ks-b08-kw-adapter、task/ks-b09-e2e。

一次一个 node/attempt/thread/worktree。Worktree 必须从派发时 integration SHA 创建并核实 HEAD/base；合并在候选 worktree 中完成，测试 candidate，再 CAS 更新未 checkout 的 integration ref。失败保留原 integration SHA、candidate 与日志；不强推、不 reset --hard、不自动清理未知 worktree。main 只在里程碑审查后 fast-forward。PR/remote/云部署不是门禁。

每批将唯一交付记录写入 docs/development/deliveries/KS-Bxx.md，含 base/head、文件清单、测试命令/退出码/日志 hash、OpenAPI/Agent 契约版本、限制与下游影响。Work 不改中央账本、不自行合并；公共合同变更先走 CR，再由唯一 Work 修改并重发受影响依赖任务。

