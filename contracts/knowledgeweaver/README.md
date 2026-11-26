# KnowledgeWeaver 接口契约

本目录保存 KnowSphere 与 KnowledgeWeaver 双方确认的跨项目集成契约：

- 正式契约：**[kw-external-v1.md](kw-external-v1.md)**（版本 `kw-external-v1`，状态 `CONFIRMED_BOTH`）。
- 通信方式：RabbitMQ (`knowsphere.agent.exchange`、`kw.commands`、`knowsphere.agent.events`、`knowsphere.agent.dlq`)。
- 租户与空间隔离：`spaceId`（UUID）1:1 映射为规范化小写 UUID `corpus_id`（非 UUID 测试标识按 `uuid5(NAMESPACE_URL, "knowsphere:space:" + spaceId)` 确定性映射）。
