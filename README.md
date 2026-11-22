# KnowSphere 通用智能知识平台

KnowSphere 面向个人和团队，提供知识空间、知识库、资源目录、权限、任务、会话和结果管理。PDF、DOCX、Markdown、网页资料和代码仓库都可作为知识来源，代码仓库只是其中之一。知识解析、索引、检索和推理由独立的 Python KnowledgeWeaver Agent 负责。

本项目是独立的 Spring Boot 后端。KnowledgeWeaver 可单独运行，也可在未来通过 RabbitMQ 适配边界接入。当前立项只产出文档，不实现业务代码或 KnowledgeWeaver。Agent 的接口字段、消息 schema、鉴权、结果格式、进度和取消语义尚未冻结，均为 TBD。

KnowSphere 不是学习管理系统，也不是 FlowPilot 工作流平台；不照搬 DAG 引擎、GitHub 尽调、审批系统或复杂 Worker 调度。

## 项目目录

- docs/：产品、架构、接口、技术、路线、数据模型和 MQ 预留文档。
- contracts/knowledgeweaver/：双方冻结接口契约前的占位说明。
- 当前不创建源代码目录；后续按立项和路线图创建。

## 文档索引

| 文档 | 内容 |
|---|---|
| [01 产品需求文档](docs/01-产品需求文档.md) | 目标用户、场景、功能、权限、MVP 与边界 |
| [02 系统架构设计](docs/02-系统架构设计.md) | 模块化单体、Agent 边界、部署、数据与文件流 |
| [03 接口设计文档](docs/03-接口设计文档.md) | 平台 REST/SSE API 和待定 Agent 逻辑契约 |
| [04 技术选型与实现规范](docs/04-技术选型与实现规范.md) | 技术基线、工程、安全和运维规范 |
| [05 开发路线图](docs/05-开发路线图.md) | 阶段、依赖、交付、验收和风险 |
| [06 数据模型与领域边界](docs/06-数据模型与领域边界.md) | 平台实体、字段建议和数据所有权 |
| [07 MQ集成预留设计](docs/07-MQ集成预留设计.md) | Outbox、幂等、重试、DLQ 和候选 envelope |
| [KnowledgeWeaver 契约占位](contracts/knowledgeweaver/README.md) | 适配契约待决项 |

状态：立项设计稿。平台侧建议供评审和开发准备使用；身份方案、部署规模和 Agent 合同需按决策门槛确认。任何 TBD 项在冻结前都不是已达成协议。
