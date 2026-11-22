# KnowSphere Batch 交付报告：KS-B01

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **项目实例（`PROJECT_INSTANCE_ID`）**：`87cbbe64-6e6f-4be8-aad3-0a22ad06460c`
- **节点（`NODE`）**：`B01`
- **Attempt ID**：`ks-b01-attempt-001`
- **Dispatch ID**：`27f32fcd-c8ab-44f0-95d8-310aab2021bb`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b01-backend-spaces`
- **基线提交（`BASE_COMMIT`）**：`cafd9afaf7c0a73ee9455698a321e49d764ea568`
- **最终 `HEAD` 说明**：最终真实 `HEAD` SHA 在执行 `git commit` 后通过 `git rev-parse HEAD` 核实并随正式交付消息向 Orchestrator 报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表 B01 Worker 已完成开发、自测与交付记录提交，等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批交付 KnowSphere Spring Boot 模块化单体的工程基线、身份主体抽象、组织管理、个人/团队空间、成员角色与服务端逐对象授权（B01）：
1. 基于 `Java 21 LTS` + `Apache Maven 3.9.15` + `Spring Boot 3.4.5` 构建独立后端工程 `backend/`，集成 Web、Security、Data JPA、Validation、Actuator、Flyway（`flyway-core` + `flyway-database-postgresql`）、PostgreSQL 运行时驱动与 H2（`MODE=PostgreSQL`）测试依赖。
2. 落地 `V1__init_identity_org_space.sql` 数据库迁移与 JPA 实体（`users`、`organizations`、`organization_members`、`spaces`、`space_members`、`idempotency_records`、`audit_events`）。
3. 严格按 `contracts/platform/openapi-v1.yaml`（`KS-PLATFORM-API-v1.0-DRAFT`）实现 B01 全部 11 个操作（`/api/v1/me`、`/api/v1/organizations*`、`/api/v1/spaces*`）。
4. 实现跨模块复用的 `shared` 基础设施（`ErrorResponse`、`GlobalExceptionHandler`、`RequestCorrelationFilter`、`PageResponse`、`PaginationParams`、`IdempotencyService`、`AuditService`）与 `SpaceAuthorizationService`（供 B03/B05 直接复用）。
5. 严格隔离边界：未修改 `contracts/**`、`frontend/**`、`docs/01`–`07` 或中央台账；未向 `KnowledgeWeaver` 写入/拷贝任何模型；未引入 `Document`/`Chunk`/`Embedding`/`Entity`/`Relation`/`Evidence Graph` 表或依赖。

---

## 2. 变更文件清单与 SHA-256 校验值

全部变更严格位于 B01 `allowlist`（`backend/**` 与 `docs/development/deliveries/KS-B01.md`）之内，共计 73 个 `backend/**` 文件及本交付报告：

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 新增 | `backend/.gitignore` | `8181a1ce5dbe45f65f201136a11e523fc36ca10f3bcded8f75a698c4ee410b9e` | 忽略 `target/` 构建产物与日志 |
| 新增 | `backend/pom.xml` | `b8496c187044d36b5b500d78963fd27ea992d8f83fd7e53fcdf37541623f6d59` | Spring Boot 3.4.5 + Java 21 Maven 构建配置 |
| 新增 | `backend/src/main/java/com/knowsphere/KnowSphereApplication.java` | `941578458da7eac1529ce6113eca679f266996eadec83bfb3b2f6500ce35f410` | Spring Boot 启动入口 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/ApiException.java` | `83648e00663fbe2d6272c61572dc08bb2577ffa35768d558625643c3b8f6b295` | 平台业务异常与错误工厂 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/AuditEventEntity.java` | `39c47717523be48a3a735910464228e6723d1e67598c416f7817b0be6b4489d4` | `audit_events` 持久化实体 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/AuditEventRepository.java` | `37bbf621e83e9cc4facfc7439cb311f8ec5a42dfe4b16a3349625f12c2d3806c` | 审计事件仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/AuditService.java` | `db0a636a39749b855f0f9363a50e3057c95aac58b665c87306301222a816561f` | 事务内审计写入（关联 `requestId`/`traceId`） |
| 新增 | `backend/src/main/java/com/knowsphere/shared/ErrorCode.java` | `5894cc821a9ae1a71e551be09373f3692ccd842f73441ed39d8c94ee07692db6` | OpenAPI 11 类错误枚举及 HTTP 状态映射 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/ErrorDetail.java` | `834f0ba263b934098a9bf42b1ec664e020a46bbd9d40a3f0d3605081e7da0ee0` | 错误明细 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/shared/ErrorPayload.java` | `6a59cd41b67d5292bfff972c8809abd7efbffb631fc9fcecf9466e4f7a9cf45f` | 错误载荷 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/shared/ErrorResponse.java` | `08468b0860db76e99183e4aafbb23bd62ae85bb131486d56727ea8c6dc113f62` | 统一 `{ "error": ... }` 响应信封 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/GlobalExceptionHandler.java` | `ad4fc875a13d8e908a54d1b127ee9fb945b05f175889b40e8c09863ddb85e2e3` | 全局 REST 异常与严格 JSON 字段映射 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/IdempotencyRecordEntity.java` | `80e093c5df10fcc85aa1b69ee6fa8ee71c59ca9c463b15eca40ed26201d80b42` | `idempotency_records` 持久化实体 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/IdempotencyRecordRepository.java` | `2eed62da6cd8bcf1b39cfeccb5b97dbecbd08e31dd189aade5ee66695c61ac65` | 幂等记录仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/IdempotencyService.java` | `ec87c2d1be2c548ab0fa461704e488be51917203a1b9bcd33a7a614a81df7e6a` | `Idempotency-Key` 规范摘要重放、并发竞态保护与 409 冲突检测 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/PageResponse.java` | `2620a718fedd5ba37e79ed0e513c93c8dd3d22c8e2cf17f29a6a0623c4a2ccd9` | `{ items, page, pageSize, total }` 分页信封 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/PaginationParams.java` | `648620d4d75b998b02104e66e976a5f448a7dc8f81a0d309f6af196283f3d43c` | `page>=1`、`1<=pageSize<=100` 校验器 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/RequestCorrelation.java` | `f4feb769c97f9e44882b31bfe4f824402bad40e8dd87a2b62b6162a25cc3e9b1` | 线程上下文追踪 ID 管理 |
| 新增 | `backend/src/main/java/com/knowsphere/shared/RequestCorrelationFilter.java` | `6c0b43b9ae3f2a48d86740cb355b41c44beca6f4622d19edbeaa3bded00e8dc6` | 最高优先级 `requestId`/`traceId` 过滤器与 MDC 绑定 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/ActorPrincipal.java` | `246a7b05df22cbb7597769ad663a863c38907cd2a0d4afe701e0027ebef77937` | 平台认证主体模型 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/ApiAccessDeniedHandler.java` | `c200463b6fb58eebe18e75628f34b518b47f413ceef04e9e4e59f418d932b467` | Security 403 JSON 错误响应处理器 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/ApiAuthenticationEntryPoint.java` | `33e04f5127f8125aa79091aa213c4d1e0704e14ce183c8b1bd576e6a54d9db0b` | Security 401 JSON 错误响应处理器 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/CurrentActorService.java` | `fbca5d47b530dba063153293cdacb0fb085750a199b06965d60b068bffb8b569` | 安全上下文主体解析服务 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/DevActorAuthenticationFilter.java` | `9e38d58e73fd3bad15f1d1720b2b2d1aadb30ae6abd6dd7d59d432e1fa460d17` | 严格 `@Profile({"local", "test"})` 的 `X-Dev-User-*` 适配器 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/ExternalAuthenticator.java` | `55aa95f0d45e09bb5ecbe717dd70a96ca37e17c7a6004f984b6eed9ce3874814` | 生产 OIDC / 会话认证预留端口（TBD） |
| 新增 | `backend/src/main/java/com/knowsphere/identity/IdentityProvisioningService.java` | `e7b2d064dc0a8eaddb5b13fd407d9a50a02d75d1dbd1d42c1250941185c20192` | 并发安全的外部主体映射与状态校验 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/PortAuthenticationFilter.java` | `5c6b5fb32e714d692256493aeb1f25640d1248b009fe16fce31c4efeaf9f475d` | 面向 `ExternalAuthenticator` 端口的通用过滤器 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/SecurityConfig.java` | `611384f47d3e41876a7c7e72986e8896e056b745c0da2e4d8d315a53adfd0d38` | 无状态默认拒绝安全链，仅在 `local`/`test` 挂载 dev 过滤器 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/UserEntity.java` | `7ee70a399487ca32ebcbb84313def404cccf53af4fc4213cc959d4f296ffdead` | `users` 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/UserRepository.java` | `7472961cc317fc44bf5f27e4a6944a50e52061bdd0676a54e5f90c335232793d` | 用户仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/UserStatus.java` | `3c750c8a72de60efc6532776418b998521c8456f0ca4d5c90a824d988a482ce5` | `ACTIVE` / `DISABLED` 枚举 |
| 新增 | `backend/src/main/java/com/knowsphere/identity/UserSummaryResponse.java` | `2173e03f30d09fa28938e11e74b6767d559e79d1ba76e958d5f0eb9abbbd8f66` | `UserSummary` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/organization/CreateOrganizationRequest.java` | `b079fbde31a84d1159de5163ab8d441122bb1d1d30b0e273040f51119b1f9921` | 创建组织请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationController.java` | `5ec2f4d70ebbf29a787ad31cbb0de47973254a7e46ab309aba305a508fbce078` | `/api/v1/organizations` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationEntity.java` | `bebf77d685c66f52c24c5a809eb3ab4a8729b4341a57dcf049f3acf05da58e2c` | `organizations` 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationMemberEntity.java` | `d6428d5db1f9e53ec86aaf3d04c317fc08d705e03b4ec4277822a03dc357e1bb` | `organization_members` 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationMemberRepository.java` | `7ee14d72c959331d6a7511536f5f93ae3fa412b83eebf71be951c8798fe5300e` | 组织成员仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationMemberRole.java` | `96d65810e6dcccb7971ffc38203d4aff6b2b74ae8339e1057368a41d870e0488` | `OWNER` / `ADMIN` / `MEMBER` |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationMemberStatus.java` | `b607b1401358118708759a861a90b07d212dbb801ba6235820cc4ed2ab44ed12` | `ACTIVE` / `REMOVED` |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationRepository.java` | `2b218b87f4f185abec1fb229bbc1f48fc328341e1cf6d81843f4dee7630da5a5` | 组织可见性查询与仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationResponse.java` | `93c6cb33290a278890fa11abb5875d56245edc85493330ace0adc59df2352d5e` | `Organization` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationService.java` | `abe9c6e9c62421d237bdc20eb071919d5bb8e4353a659846fe6c15b452f1f1f8` | 组织创建、可见性校验与列表服务 |
| 新增 | `backend/src/main/java/com/knowsphere/organization/OrganizationStatus.java` | `2a4c54b42afd604c0ad28ac28d95f400d0366b80ffa0bb55ec0ca4635dd890de` | `ACTIVE` / `ARCHIVED` |
| 新增 | `backend/src/main/java/com/knowsphere/space/AddSpaceMemberRequest.java` | `92ba7086390570d3f3251573623f506a4c49a9a15f1ab855e58ecfbe15bc9dca` | 添加成员请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/space/CreateSpaceRequest.java` | `2eccb885cd32c7103ef6787a3e6122ef87e404247583b70145e52d103b8338d2` | 创建空间请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/space/CurrentActorResponse.java` | `69aaaad4cb8f3c2447daf488c47a6ffcc9415892a51a8aa4aae338ea3889ae02` | `GET /api/v1/me` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/space/MeController.java` | `d21320f73ab63c5414971fb71023ab304f06e5f802196cfa3b141436a018207b` | `GET /api/v1/me` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/space/MembershipStatus.java` | `1e8aaf38a799452d82353de812c0dd9a1d6eab14205f159e7f21cb12a4eeb273` | `ACTIVE` / `INVITED` / `REMOVED` |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceAuthorizationService.java` | `8fd9561793bb99bc6bf9579265b970a65eaf8c8c2aeea288f2e08629a79aeeee` | 服务端逐对象空间/角色权限校验器（供 B01/B03/B05 复用） |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceController.java` | `980984b0ac1bc9128013203336b46e40f29e58469e8aa32029a3cde5181b14f0` | `/api/v1/spaces*` 与 `/api/v1/organizations/{id}/spaces` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceEntity.java` | `a0bece232089a9fb0bee132c4f97ba76ce02603754696c4e11c9b5fc76239395` | `spaces` 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceMemberEntity.java` | `a51a7dc662a6d95e310a8ba97a2a1ca9f40275da8003a7b95b0710ad3dcaa460` | `space_members` 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceMemberQueryRepository.java` | `3979b80daffbaf34949fd85f0348b820ecd617e97485f02c2bfbe61de19b2738` | 成员分页查询仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceMemberRepository.java` | `4a33e659012f9f55097f8622a5f5e8aa0beb5a4561fff494602460c99bec8361` | 空间成员仓储 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceMemberResponse.java` | `35aab9e3a316eb5e767907e71151e3c83fe51cc456adab1a7f51863e84c36c11` | `SpaceMember` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceMemberService.java` | `826a1d0f067b2f6ff3deb9d3824254c91680b80e6fc68d87b010883d1545077e` | 成员添加、调角色、移除与最后 OWNER 保护 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceQueryRepository.java` | `6ae4b586caf27eab034039c34338ed8951f878cf21914afcbe94879e1e07e026` | 空间可见性动态条件分页查询 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceRepository.java` | `48504a650f3ff38b55e61014be97ca66bca68e23fab9a818c3c78664caa36557` | 空间仓储与悲观写锁查询 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceResponse.java` | `e34cc58c2377acfa4f1046b05e0aa3a472fb1ef6d1b2fcfbbb4de604e6fcd2e1` | `Space` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceRole.java` | `54696f2819528dbcc57a47c583007b872ac44f7c064e63cf20ab4b9c23a62896` | `OWNER`/`ADMIN`/`EDITOR`/`CONTRIBUTOR`/`VIEWER` 角色能力矩阵 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceService.java` | `45772d67d7b07359ca202026a853c7e41709f72e7508eda24614409f830022f6` | 个人空间并发幂等初始化与空间创建/查询服务 |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceStatus.java` | `d5938185bda466983525c010bb093cd1a047802f349e5573a7e8f07f885dd95c` | `ACTIVE` / `ARCHIVED` |
| 新增 | `backend/src/main/java/com/knowsphere/space/SpaceType.java` | `6f31ec969eaa01acfeb6419cd76c8e80960fce056dc6f8a458965efe9f61596b` | `PERSONAL` / `TEAM` |
| 新增 | `backend/src/main/java/com/knowsphere/space/UpdateSpaceMemberRequest.java` | `61b0f2c21fcd5f3c02a64bf4dd917d0c96904eded94edd93aaa5d7d6a2f35750` | 修改成员角色/状态请求 DTO |
| 新增 | `backend/src/main/resources/application.yml` | `43f5b994e8c6aa89fa5d3e7726f1d012187609f6ce194bce23ec20136f6a77ba` | 基础配置（PostgreSQL、Flyway `validate`、严格 Jackson） |
| 新增 | `backend/src/main/resources/application-local.yml` | `80335baab519cb6f797c8e2cdf61e3084b9d1567e9a7d7f78b9a16de04d5fa40` | 本地开发日志配置 |
| 新增 | `backend/src/main/resources/application-prod.yml` | `476aebef4b2d63e05d2dc15926f77223680906a6ca3c5b1491e86f471fc86fc0` | 生产 profile 安全配置 |
| 新增 | `backend/src/main/resources/db/migration/V1__init_identity_org_space.sql` | `15b2f5a5413d0701294a64c52ed3d8f88b9649cf620f646ecb35862a4f59e379` | 初始平台身份/组织/空间/幂等/审计迁移 |
| 新增 | `backend/src/test/resources/application-test.yml` | `b92285be6f1d304bee7fcf09f7faa05eb5c1812d101b290529afd4dab4fe4387` | H2 `MODE=PostgreSQL` 集成测试配置 |
| 新增 | `backend/src/test/java/com/knowsphere/FlywayMigrationIntegrationTest.java` | `3e018131188e7e14e38cbff9e471d881c3072159cb9a8162ecb62999d7ae4ef9` | Flyway `V1` 迁移与数据库约束测试 |
| 新增 | `backend/src/test/java/com/knowsphere/SecurityProdProfileTest.java` | `44b0e510c59d7decfb32d660ab6f6626c0d10a45457fc712de4e9df6b6b2be96` | `prod` profile 默认拒绝与 `X-Dev-User-*` 失效测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B01ApiContractAndFlowIntegrationTest.java` | `bf5e292a370f54064c4b798ad19ef77f66b4e1e8a629327314a8b277f205c4a2` | 契约/Fixture 全链路、分页、错误信封与审计测试 |
| 新增 | `backend/src/test/java/com/knowsphere/SpaceAuthorizationAndIdempotencyTest.java` | `6ab5a8cfb6c659ae0b43615a90f64a349bb08314e690b6aa772f7b0bf20d14ff` | 并发 `/me`、空间一致性、5 角色矩阵、IDOR、最后 OWNER 与幂等冲突测试 |
| 新增 | `docs/development/deliveries/KS-B01.md` | 本次提交生成 | B01 正式交付报告 |

---

## 3. 契约版本与哈希

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`
- **OpenAPI 路径**：`contracts/platform/openapi-v1.yaml`
- **OpenAPI Canonical LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（本批无任何 KnowledgeWeaver 依赖或调用）

---

## 4. 关键实现说明

1. **身份与 Profile 安全边界**：
   - 生产与默认 profile 下仅挂载面向 `ExternalAuthenticator` port 的 `PortAuthenticationFilter`（在生产 IdP 选型冻结前无默认实现），任何未认证请求均返回 `401 UNAUTHENTICATED` 标准错误信封；`DISABLED` 状态用户亦被拒绝。
   - `DevActorAuthenticationFilter` 严格标注 `@Profile({"local", "test"})`，仅当请求携带合法 `X-Dev-User-Subject` 时在本地/测试环境中按数据库 `external_subject` 解析或并发安全创建用户；无 header 请求在 `local`/`test` 下同样返回 `401 UNAUTHENTICATED`。任何接口均不信任客户端请求体中的 `userId`/`ownerUserId` 作为授权身份。
   - Jackson 开启 `fail-on-unknown-properties: true`，严格执行 OpenAPI `additionalProperties: false`，阻断未声明字段注入，同时保留可空字段（如 `organizationId: null`、`invitedBy: null`）的显式输出。
2. **个人空间与团队空间一致性**：
   - `V1` 迁移通过 `personal_owner_user_id UUID UNIQUE` 与 `chk_spaces_type_consistency` 约束同时在 PostgreSQL 与 H2 `MODE=PostgreSQL` 下强制“每用户最多一个 `PERSONAL` 空间”、“`PERSONAL` 禁止绑定 `organization_id`”、“`TEAM` 必须绑定 `organization_id`”。
   - `GET /api/v1/me` 通过 `REQUIRES_NEW` 事务与唯一约束兜底实现并发安全幂等初始化个人空间。
3. **逐对象授权、IDOR 防护与最后 OWNER 保护**：
   - 非活跃成员或无成员关系者访问空间、成员列表或不可见组织统一返回 `404 NOT_FOUND`，防止 UUID 存在性枚举；可见成员权限不足返回 `403 FORBIDDEN`。
   - `SpaceMemberService` 通过 `SpaceRepository.findByIdForUpdate`（`PESSIMISTIC_WRITE`）串行化同一空间的成员变更：阻止 `ADMIN` 添加/修改 `OWNER`，并在任何降级或移除 `OWNER` 时校验活跃 `OWNER` 数至少保留 1 名（否则返回 `422 INVALID_STATE`）。
4. **原子幂等与审计关联**：
   - `IdempotencyService` 对 `POST /organizations`、`POST /spaces`、`POST /spaces/{spaceId}/members` 在同一 `REQUIRES_NEW` 事务中原子写入业务实体、审计记录与 `idempotency_records`；同键同规范摘要重放原响应，同键不同摘要返回 `409 CONFLICT`（`IDEMPOTENCY_PAYLOAD_CONFLICT`），并正确处理并发重放竞态。
   - `RequestCorrelationFilter`（最高优先级）生成/透传 `X-Request-Id` 与 `X-Trace-Id`，与 `ErrorResponse.error.requestId` 及 `audit_events` 记录贯通。

---

## 5. 测试与验证记录（命令、退出码、结果与日志 Hash）

### 5.1 工具与环境验证结论
- **JDK**：`21.0.8+12-LTS-250`（`D:\java\jdk21`）
- **Maven**：`3.9.15`（`D:\maven\apache-maven-3.9.15`）
- **数据库测试模式**：通过 H2 `2.3.232`（`MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）运行完整的 Spring Boot + Flyway `V1` + Hibernate `ddl-auto: validate` 集成测试。

### 5.2 可重现验证命令、退出码与结果

| 检查项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 全量 Maven 测试 | `mvn -f backend/pom.xml -B clean test` | `0` | `Tests run: 9, Failures: 0, Errors: 0, Skipped: 0`, `BUILD SUCCESS`（覆盖 Flyway `V1` 迁移与约束、OpenAPI/Fixture 全链路与错误信封、分页边界、`prod` profile 拒登、8 线程并发 `/me`、空间类型/组织一致性、5 角色矩阵、IDOR、并发最后 `OWNER` 保护、并发幂等重放与 409 冲突、`audit_events`）。 |
| OpenAPI LF SHA-256 核对 | Node/PowerShell 计算 `contracts/platform/openapi-v1.yaml` LF SHA-256 | `0` | `040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`（与派发基线完全一致）。 |
| 边界与敏感信息扫描 | PowerShell `Select-String` 扫描 `backend/src` | `0` | `BOUNDARY_AND_SECRET_SCAN_CLEAN=0_HITS`（0 密钥/硬编码凭据、0 KnowledgeWeaver 实体泄漏）。 |

- **Maven 测试完整日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\c9396b1b-b1be-4d3e-9a41-2d29810ea076\scratch\b01-mvn-test.log`
- **Maven 测试日志 SHA-256**：`e28ee3a7694e51b79fd69643d7ec73a72bb5d9b3ad5fe168fb47efe7fb34a021`

---

## 6. 未决事项、限制与下游影响

1. **未决事项 / 限制**：
   - 本批测试基于 H2 `MODE=PostgreSQL` 验证 Flyway `V1` 迁移、唯一/检查约束与悲观锁；当前未连接独立 PostgreSQL 实例，建议在具备本地 PostgreSQL / Docker Compose 环境（B09）时补充真实 PostgreSQL 实库迁移与并发锁回归验证。
   - 生产身份认证提供方（OIDC JWT / HttpOnly Cookie）仍按计划保持为 `ExternalAuthenticator` port（`TBD`），在绑定具体实现前生产 profile 默认拒绝所有 API 请求。
   - 未引入独立限流器（`429`）或分布式缓存（Redis）；按 B00/技术选型规范延后。
2. **下游批次（B03 / B05 / B07）复用说明**：
   - B03（KB/资源）与 B05（会话/任务）应直接复用 `SpaceAuthorizationService`（`requireMember` / `requireManageKnowledgeBases` / `requireWriteAccess`）、`CurrentActorService`、`IdempotencyService`、`AuditService`、`PaginationParams` 与 `GlobalExceptionHandler`；数据库新增迁移按 Flyway `V2__...`、`V3__...` 递增。
   - **OpenAPI 无变更**：本批未提出或需要任何 OpenAPI 变更请求（CR）。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`cafd9afaf7c0a73ee9455698a321e49d764ea568`
- **任务分支**：`task/ks-b01-backend-spaces`
- **回滚依据**：B01 仅在独立任务分支 `task/ks-b01-backend-spaces` 上新增 `backend/**` 与 `docs/development/deliveries/KS-B01.md`，未触及 `integration`、`main` 或任何共享契约/前端/规划文件。若候选集成不通过，Orchestrator 可直接保留 `integration` 原 SHA `cafd9afaf7c0a73ee9455698a321e49d764ea568`；若集成后发现问题，可针对合并提交执行受审查的 `git revert`。
