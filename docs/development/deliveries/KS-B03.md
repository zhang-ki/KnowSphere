# KnowSphere Batch 交付报告：KS-B03

- **计划版本（`PLAN_VERSION`）**：`KNOWSPHERE-AUTONOMOUS-PLAN-2026-11-22-v1`
- **项目实例（`PROJECT_INSTANCE_ID`）**：`87cbbe64-6e6f-4be8-aad3-0a22ad06460c`
- **节点（`NODE`）**：`B03`
- **Attempt ID**：`ks-b03-attempt-001`
- **Dispatch ID**：`f129b4fd-a83c-4bca-a918-0e15ecc63ea2`
- **任务分支（`TARGET_BRANCH`）**：`task/ks-b03-backend-resources`
- **基线提交（`BASE_COMMIT`）**：`020eb98c509814778d9406a73306a6d98333276f`
- **最终 `HEAD` 说明**：真实提交 `HEAD` SHA 在 `git commit` 后通过 `git rev-parse HEAD` 核实，并随正式交付消息向 Orchestrator 报告（不在同一提交内自引用自身 SHA）。
- **交付状态**：`READY_FOR_REVIEW`（仅代表 B03 Worker 已完成开发、全量测试与交付记录提交，等待 Orchestrator 审查与候选集成；**不**自报 `INTEGRATED` 或 `COMPLETED`）。

---

## 1. 任务范围与边界

本批（B03）在 B01 身份/组织/空间底座之上，实现 KnowSphere 知识库目录、资源/版本元数据、网页与 Git 仓库来源登记、受控文件上传及私有对象存储抽象：
1. **数据库迁移 (`V2__init_kb_resource_storage.sql`)**：新增 `knowledge_bases`、`resources`、`resource_versions` 三张平台元数据表与外键、唯一、类型/状态一致性约束及查询索引。
2. **知识库与资源 API（严格匹配 `contracts/platform/openapi-v1.yaml` 全部 11 个 B03 操作）**：
   - `GET /api/v1/spaces/{spaceId}/knowledge-bases`（分页 + `status` 过滤）
   - `POST /api/v1/spaces/{spaceId}/knowledge-bases`（`201` + `Idempotency-Key`）
   - `GET /api/v1/knowledge-bases/{knowledgeBaseId}`
   - `PATCH /api/v1/knowledge-bases/{knowledgeBaseId}`（更新 `name`/`description` 或归档/恢复 `status`）
   - `GET /api/v1/knowledge-bases/{knowledgeBaseId}/resources`（分页 + `type`/`status`/`includeArchived`/`q` 过滤）
   - `POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources`（`201` + `Idempotency-Key`，仅登记 `WEB_PAGE` / `GIT_REPOSITORY` 元数据）
   - `POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources/upload`（`201` + `Idempotency-Key`，multipart 受控文件上传，新建 `FILE` 资源或为已有 `FILE` 资源追加 `ResourceVersion`）
   - `GET /api/v1/resources/{resourceId}`
   - `PATCH /api/v1/resources/{resourceId}`（更新 `displayName` 或归档/恢复归档）
   - `DELETE /api/v1/resources/{resourceId}`（平台侧软删除 `DELETED`，同步更新版本状态，不触发 KW 清理）
   - `GET /api/v1/resources/{resourceId}/versions`（按 `versionNo` 降序分页）
3. **对象存储抽象与本地适配 (`com.knowsphere.storage`)**：实现 `ObjectStoragePort`（`putObject` / `loadObject` / `deleteObject`）、`LocalObjectStorageAdapter`（防路径穿越与符号链接越界）与 `UnavailableObjectStorageAdapter`（未配置对象存储的 `prod` 默认安全失败占位）。
4. **严格边界遵守**：
   - 未修改 `contracts/**`、`frontend/**`、`docs/01`–`07`、`V1__*.sql`、B01 既有 Java 类或中央账本；未操作 `D:\agent\KnowledgeWeaver`。
   - **不**抓取网页、**不** clone Git 仓库、**不**解析/分块/向量化/索引文件；**不**在平台库引入 `Document`/`Chunk`/`Embedding`/`Entity`/`Relation`/`Evidence Graph` 表或模型。
   - **绝对不**在任何 HTTP JSON 响应或 `audit_events` 中暴露私有 `object_key`、本地绝对路径或永久下载 URL。

---

## 2. 变更文件清单与 SHA-256 校验值

全部变更严格位于 B03 `allowlist` 之内（52 个代码/配置/迁移/测试文件 + 本交付报告）：

| 操作 | 文件路径 | SHA-256 | 说明 |
|---|---|---|---|
| 修改 | `backend/src/main/resources/application.yml` | `0b378f7462e87a05159678c262358d88a9a09c7d0e3411f30f778c144c01506f` | 仅新增 `spring.servlet.multipart`（100 MiB/105 MiB、`resolve-lazily: true`）与 `knowsphere.storage` 基础配置 |
| 修改 | `backend/src/main/resources/application-local.yml` | `7b66007bbdcf98f279cb7225433b2fce7162fe85e161ccdc392ee61f67a3b049` | 仅新增本地对象存储目录配置 |
| 修改 | `backend/src/main/resources/application-prod.yml` | `740f69d33a8723d5c7d5f5c38d43b69e146ba6447949abf428fbec900ccc458e` | 仅新增生产存储占位配置（无密钥，默认 `provider: unconfigured`） |
| 新增 | `backend/src/main/resources/db/migration/V2__init_kb_resource_storage.sql` | `f5a680a1d4b455442dcd93ab21fbb570820c1836497d6b11efaf781e02578ee0` | `knowledge_bases`、`resources`、`resource_versions` 表、约束与索引迁移 |
| 新增 | `backend/src/main/java/com/knowsphere/storage/StorageProperties.java` | `4c5fba4533a33c897e1c79afcfcf99f6972aec8c7de3d6f41a9ad151c53f12ef` | `knowsphere.storage` 配置属性（含 100 MiB 默认上传上限） |
| 新增 | `backend/src/main/java/com/knowsphere/storage/StorageConfiguration.java` | `6ff7b63dd486463b98826dac48e7885b7afba63775f7da5a5270b669e3a8f838` | 按 `knowsphere.storage.provider` 装配 `ObjectStoragePort` |
| 新增 | `backend/src/main/java/com/knowsphere/storage/ObjectStoragePort.java` | `3313222cc003a16f54875182ef4b68834d177603e4de27624762ff294966e6a7` | 对象存储抽象端口（`putObject` / `loadObject` / `deleteObject`） |
| 新增 | `backend/src/main/java/com/knowsphere/storage/StoredObjectMetadata.java` | `2108a5859f52b619bcb2b382b05f6345207db21727ffb32363cd1749f859b34d` | 存储写入结果元数据 |
| 新增 | `backend/src/main/java/com/knowsphere/storage/StoredObjectContent.java` | `38b1fa7093cfe42737c2c32798422f2e56f30b13f63f814d4cbe263c9ab198ac` | 受控流式对象读取句柄 |
| 新增 | `backend/src/main/java/com/knowsphere/storage/ObjectStorageKeyGenerator.java` | `690e005a40524cb448357dab3f71c8d5fc137b99db0a4ee826e7ec64e8bc7944` | UUID 结构对象键生成（`spaces/{spaceId}/kbs/{kbId}/resources/{resourceId}/v{versionNo}/{uuid}`） |
| 新增 | `backend/src/main/java/com/knowsphere/storage/LocalObjectStorageAdapter.java` | `c641f05fa913612c5ad1a52a669b7aac0833fd23473452f246dda96997e95d0b` | 本地私有对象存储实现（路径穿越/符号链接拦截、原子写入、SHA-256 校验） |
| 新增 | `backend/src/main/java/com/knowsphere/storage/UnavailableObjectStorageAdapter.java` | `7f501f8b570a5f77cf46313e0b5a1ab25d96424af0ae889302cf4867fee610c5` | 未配置存储时的默认拒绝适配器（返回 `503 DEPENDENCY_UNAVAILABLE`） |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseStatus.java` | `f871239fb785927e934a1b64f22722015b71890d87ce1aeb22af25629a272c5c` | `ACTIVE` / `ARCHIVED` |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseEntity.java` | `2a140aed07c6a2e6a6df6d2657961ce29a2be48d3732b66b030e69838cddedc3` | `knowledge_bases` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseRepository.java` | `0196f501e577514ca26518a9c8158c2e6198b8e984c053ae29b8eafd7c943f78` | 知识库仓储与悲观写锁查询 |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseResourceCountPort.java` | `895c12fbf286b4e24e47bb6c124407b7db8841691dd66ffb88db85f1ec6213c1` | 模块解耦计数读取端口 |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseQueryRepository.java` | `68c8ca7e392801489d0b89f0bd5e3ff19a93ad7d5f939553e1c4d1f193e82c1b` | 知识库分页查询与批量 `resourceCount` 聚合 |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseResponse.java` | `b909d4155d836955269a122d82323e548a44798aeacc8f09ddf8fdfa93b7f21a` | `KnowledgeBase` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/CreateKnowledgeBaseRequest.java` | `10bb2fc0fe1a620b685092e7f950694552e5c28e2875d2804260002f3d279c57` | 创建知识库请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/UpdateKnowledgeBaseRequest.java` | `eef6206dbf67bf654d1a5b9ae8a9183eeac66ccfe2fd190d8166067db65b2d1c` | 更新/归档知识库请求 DTO（区分显式 `description: null` 清空与字段省略） |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseService.java` | `6c8dd80b6e93353433201691746641346926dae41d7031676e62f2c14d9856ea` | 知识库权限校验、幂等创建、归档/恢复与审计服务（含供 B05 复用的空间归属校验） |
| 新增 | `backend/src/main/java/com/knowsphere/knowledgebase/KnowledgeBaseController.java` | `b66c5a96e5a8d0fecefd8ed5e4f7ef2d1ae1a9f7845c3b6c5809c1cc007124e6` | `/api/v1/spaces/{spaceId}/knowledge-bases` 与 `/api/v1/knowledge-bases/{knowledgeBaseId}` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceType.java` | `aefcd90dabf06f9665dd997d4d4f2179f49c6457d2659146ea62d049291ee8c0` | `FILE` / `WEB_PAGE` / `GIT_REPOSITORY` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/RegisterableResourceType.java` | `f78b99468e54c68f0e0b9bd9b4dc45eeccab20a46abf26e66976165c3c7daacc` | `WEB_PAGE` / `GIT_REPOSITORY` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceStatus.java` | `fc2286bf09ec76978fc605db3fdb9d455654564f5dbd1e1497ed8706915db214` | `REGISTERED` / `STORED` / `ARCHIVED` / `DELETED` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourcePatchStatus.java` | `bdca1dbaa067a840afc5c2da01d0f0330a51a4ce2e1e13622c2ca9f63bb8ece8` | `REGISTERED` / `STORED` / `ARCHIVED` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceVersionStatus.java` | `340c3fec7c0ed9bbcdc66e124eb514ba3a91af1f2c83eb02f3fe10fcb5025d51` | `STORED` / `REGISTERED` / `FAILED` / `DELETED` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/AgentSyncStatus.java` | `101f9429d1cd1ca9ed08d9488dd93819458c424acb8b72145374e43126858785` | `NOT_APPLICABLE` / `SYNC_PENDING_CONTRACT` |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceEntity.java` | `3c62992955dc3795d62f27361f411e70ae7c10d55c58fe7dc7a5bc08a1e68f87` | `resources` JPA 实体 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceVersionEntity.java` | `7b90fd440216766071de6aa3dc2c747ac7e0004c8583b28d15244bcaf3d69807` | `resource_versions` JPA 实体（私有 `objectKey` 不入 DTO） |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceRepository.java` | `b42471677c889e62f33f3f6c49f065bd0a195b4411ca9ef525cd1d1a1fac7bb6` | 资源仓储与悲观写锁查询 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceVersionRepository.java` | `3f86cf74a5587cfecf269fd6cb73a08eb8b5e16a11c869c70cf7a73c87bc4bc2` | 版本仓储、最大版本号查询与软删批更新 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/KnowledgeBaseResourceCountAdapter.java` | `2578c7cd30e7580afa65f42c5dafb3dea887c2cedf1c323f72f22f7601e27a32` | 实现 `KnowledgeBaseResourceCountPort`（排除 `DELETED`） |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceQueryRepository.java` | `69e02875b5e4a4176ab8bd136583f486f99f91d17c32dea79758f9d79e32c900` | 动态过滤分页查询与 `latestVersion` 批量装载 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceSourceSpecInput.java` | `a1316c8581ce95f1cc0a8c807201bf7edaf37fb558524cced07c2e07a3110346` | 登记来源输入 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceSourceMetadata.java` | `6bd1f83d852d67613c3ec0ce8f24d493c6c282259ed2a05bacfd7481a80681d3` | 登记来源响应元数据 DTO（`METADATA_ONLY`） |
| 新增 | `backend/src/main/java/com/knowsphere/resource/RegisterResourceRequest.java` | `18b2a6b05a5250b574847a775195585db09d86f82a201340cf59a85f07128a80` | 登记资源请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/resource/UpdateResourceRequest.java` | `28811ba5eb09c63119dc051b4f42f3beafbd9c9421c3563675221f6f9a019ab3` | 更新/归档资源请求 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceVersionResponse.java` | `ee8b209f7f50a42e05fc8c0730d02fd464fe3e0813596f97293e218ac77ebadb` | `ResourceVersion` 响应 DTO（严格剔除 `objectKey`） |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceResponse.java` | `7516e7e398606acbf42315911860bd7c3ce657297770adbdde4a603172e7d69d` | `Resource` 响应 DTO |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceObjectContent.java` | `f710626b1d2d1f1a5fd0d876aa4d8866f96585c8b6c8f6f1b9849b0299bd920f` | 受控服务读取内容载体（不含 `objectKey` 或路径） |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceUrlValidator.java` | `311ea594389d6ecbaf2b6b5a40264aae59664049b33a1093ad38c81f3788663a` | 网页与 Git URL 协议及反凭据嵌入校验 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceUploadValidator.java` | `d1b6b3371b45b15ba8e4c9601b2b508f609f62e8891d8300ff366f87a6db585f` | 文件名防穿越、大小（413）、扩展名/MIME/魔数与 OOXML/UTF-8 签名校验（415）、SHA-256 计算 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceService.java` | `7ba47452017657971921295253669604548a3c904133bf25ef0f399fad4a0455` | 资源登记/上传/版本追加/更新/软删、事务回滚存储补偿与重鉴权读取服务 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceController.java` | `32a9e9e3f3b6e19c36366405dbce84b5ff43a1310603e7047cbe1d71b2b66722` | `/api/v1/knowledge-bases/{id}/resources*` 与 `/api/v1/resources/{id}*` 控制器 |
| 新增 | `backend/src/main/java/com/knowsphere/resource/ResourceUploadExceptionAdvice.java` | `2f9ac1c2b7a29129d3a4740c811b4c5032cf629261cae4a4cb29fe0af5714e1c` | 容器层 `MaxUploadSizeExceededException`/`MissingServletRequestPartException`/`MultipartException` 统一错误信封映射 |
| 修改 | `backend/src/test/resources/application-test.yml` | `b7e4941dd8f95d447d5e0d4f28d186f0b486b338521a8d07fe9cb36002398f97` | 测试临时对象存储目录与 100 MiB 上限配置 |
| 修改 | `backend/src/test/java/com/knowsphere/FlywayMigrationIntegrationTest.java` | `1c42104f8bf7a658b37f04db84f4513a36f7d80447944b7b808556a251e4185a` | 升级验证 Flyway `V1` + `V2` 迁移及 `resources`/`resource_versions` 数据库约束 |
| 新增 | `backend/src/test/java/com/knowsphere/B03ApiContractAndFlowIntegrationTest.java` | `6c92ba2b5f2661f091d49f0ab08c80fdc9af21b760d95221f071ad3f9726ffcc` | OpenAPI 与 `b03-b04-kb-resources.json` / `pagination` / `error` Fixtures 全链路与防 `objectKey` 泄漏测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B03AuthorizationAndValidationTest.java` | `e01c9536917f8ef25ffe3241669894deb03ee2f3554cf072d505e8d91fda8701` | 5 角色矩阵、跨空间 IDOR、URL 凭据拦截、上传 400/415 伪装拦截、422 状态机、幂等重放/409、4 线程并发追加版本测试 |
| 新增 | `backend/src/test/java/com/knowsphere/B03PayloadLimitIntegrationTest.java` | `d1ab83c279cb7dd60dd9f1e10d98db5a94b29633b7180b319c8f2fa9b6a69fdb` | 真实内嵌 Tomcat HTTP multipart 上传校验测试（覆盖服务层上限与容器 `MaxUploadSizeExceededException` 双层 `413`） |
| 新增 | `backend/src/test/java/com/knowsphere/B03StorageAndCompensationTest.java` | `2d6cc7a4b1c0f9f5cd431abbec5c82b0698a769d225232b29154b2cf030991fd` | `LocalObjectStorageAdapter` 路径穿越拦截、DB 回滚自动补偿清理、存储故障 503、读取重鉴权（成员被移除立即失效）测试 |
| 新增 | `docs/development/deliveries/KS-B03.md` | 本次提交生成 | B03 正式交付报告 |

---

## 3. OpenAPI / 契约版本与哈希

- **平台 API 契约标签**：`KS-PLATFORM-API-v1.0-DRAFT`
- **OpenAPI 路径**：`contracts/platform/openapi-v1.yaml`
- **OpenAPI Canonical LF SHA-256**：`040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3`（与派发基线完全一致，未做任何修改）
- **KnowledgeWeaver 外部契约状态**：`NONE/TBD`（无任何跨项目依赖或同步调用）

---

## 4. 关键实现说明

### 4.1 权限矩阵与防 IDOR（复用 B01 `SpaceAuthorizationService`）
依据 `docs/01-产品需求文档.md` 第 4 节与 B01 `SpaceAuthorizationService`：
- **非成员 / 已移除成员 / 跨空间访问**：全部 KB 与 Resource 读写接口及 `ResourceService.loadResourceVersionContent` 均返回 `404 NOT_FOUND`（不泄露 UUID 存在性）。
- **`VIEWER`**：可执行全部只读 `GET` 接口及受控读取服务；任何 KB/Resource 创建、登记、上传、修改、归档、软删均返回 `403 FORBIDDEN`。
- **`CONTRIBUTOR`**：可登记网页/Git、上传文件/追加版本、更新/归档/软删资源（`requireWriteAccess`）；**禁止**创建、编辑或归档知识库（`requireManageKnowledgeBases` 返回 `403 FORBIDDEN`）。
- **`EDITOR` / `ADMIN` / `OWNER`**：具备完整知识库与资源管理权限。
- 所有写操作在空间归档（`SpaceStatus.ARCHIVED`）、知识库归档（`KnowledgeBaseStatus.ARCHIVED`）、或资源已归档/已删除（`ARCHIVED` / `DELETED`）边界下均按状态机拦截并返回 `422 INVALID_STATE`。

### 4.2 上传校验策略（大小、路径、媒体类型与内容签名）
1. **文件名防护 (`400 INVALID_ARGUMENT`)**：拒绝空文件名、超过 255 字符、包含 `/`, `\`, `\0`, `..`, 控制字符或 `.`/`..` 的路径穿越尝试；对象键始终由 `ObjectStorageKeyGenerator` 按 `spaces/{spaceId}/kbs/{kbId}/resources/{resourceId}/v{versionNo}/{uuid}` 生成，不信任原始 `fileName` 拼接存储路径。
2. **大小限制 (`413 PAYLOAD_TOO_LARGE` / `400 INVALID_ARGUMENT`)**：默认最大 `104857600` 字节（100 MiB），通过 `knowsphere.storage.max-upload-bytes` 与 `spring.servlet.multipart.max-file-size` 双层保护。`ResourceUploadValidator` 流式读取并按 `maxUploadBytes + 1` 快速失败避免内存膨胀；0 字节空文件返回 `400 INVALID_ARGUMENT`。`ResourceUploadExceptionAdvice` 统一将容器 `MaxUploadSizeExceededException` 转换为标准 `413` JSON 错误信封。
3. **白名单与真实内容签名 (`415 UNSUPPORTED_MEDIA_TYPE`)**：

| 扩展名 | 允许声明的 `Content-Type` | 规范存储 `mediaType` | 内容签名校验 |
|---|---|---|---|
| `.pdf` | `application/pdf` | `application/pdf` | 头部魔数 `%PDF-` |
| `.docx` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | 同左 | ZIP `PK\x03\x04` 魔数且 `ZipInputStream` 含 `[Content_Types].xml` 与 `word/` 条目（条目数上限 10,000） |
| `.zip` | `application/zip`, `application/x-zip-compressed` | `application/zip` | ZIP `PK\x03\x04` 魔数且可解析出至少 1 个合法 ZIP 条目 |
| `.md`, `.markdown` | `text/markdown`, `text/x-markdown`, `text/plain` | `text/markdown` | 禁止二进制魔数、禁止 `0x00` NUL 字节及非法控制字符、严格 UTF-8 解码校验 |
| `.txt` | `text/plain` | `text/plain` | 同上严格 UTF-8 无 NUL 校验 |
| `.py` | `text/x-python`, `application/x-python-code`, `text/plain` | `text/x-python` | 同上严格 UTF-8 无 NUL 校验 |

### 4.3 网页与 Git 仓库登记安全 (`ResourceUrlValidator`)
- `WEB_PAGE` 仅允许 `http`/`https` 协议及非空主机名，拒绝任何 `userInfo`（含 `https://user:pass@...` 与 `https://token@...`）及敏感查询参数（`password`/`token`/`access_token`/`private_token`/`api_key`/`secret`）。
- `GIT_REPOSITORY` 仅允许 `https`/`http`/`ssh`（`ssh` 仅允许无密码的标准 `git@host/path` 或无 `userInfo` 格式），拒绝任何嵌入密码、token 或混合字段。
- 被拒绝的 URL 原文与凭据**不写入**数据库、错误响应体或审计日志；平台不执行网页抓取或 Git clone。

### 4.4 数据库事务、幂等与对象存储补偿恢复策略
1. **并发版本与幂等**：`uploadFileResource` 对 `resourceId` 追加版本时，在事务内先后锁定 `knowledge_bases` 与 `resources`（`PESSIMISTIC_WRITE`），保证并发追加版本号严格单调无冲突；`Idempotency-Key` 对 `upload` 使用包含 `fileName`、`mediaType`、`sizeBytes`、`checksumSha256`、`resourceId`、`displayName`、`sourceRevision` 的规范摘要，同键同内容直接重放既有 `201` 响应而不重复落盘，同键不同内容返回 `409 CONFLICT`。
2. **存储先行写入 + 事务同步回滚补偿**：
   - 若 `objectStoragePort.putObject` 失败（如磁盘 I/O 失败或生产占位 `UnavailableObjectStorageAdapter`），直接抛出 `503 DEPENDENCY_UNAVAILABLE`，事务回滚且零数据库残留。
   - 若 `objectStoragePort.putObject` 成功后，后续数据库插入（`resources` / `resource_versions` / `audit_events`）、`idempotency_records` 持久化或事务提交发生异常，通过注册 `TransactionSynchronization.afterCompletion(status)` 在 `status != STATUS_COMMITTED` 时立即执行 `objectStoragePort.deleteObject(objectKey)` 自动清理孤立文件。
3. **无法安全补偿时的孤立对象清理与恢复策略**：
   - 若回滚期间 `deleteObject(objectKey)` 本身因存储瞬时故障失败，补偿处理器**不会吞掉或掩盖**主数据库异常，而是输出结构化错误日志（标记 `ORPHAN_OBJECT_COMPENSATION_FAILED`，附带 `objectKey`、`resourceId`、`versionId`、`requestId`、`traceId`）。
   - 后续运维/对账恢复策略（可在 B09 运维定时任务或人工清扫脚本中实施）：扫描 `local-root`（或未来 S3 bucket 前缀 `spaces/`）下创建时间早于安全宽限窗口（例如 `> 15 分钟`，避开正在提交的活跃上传）的对象键，批量对照 `resource_versions.object_key` 差集，将无数据库引用的孤立对象移至隔离区或安全删除，并保留对账审计记录。

---

## 5. 测试与验证记录（命令、退出码、结果与日志 Hash）

### 5.1 测试环境说明
- **JDK**：`21.0.8+12-LTS`
- **Maven**：`3.9.15`
- **数据库测试模式**：H2 `2.3.232`（`MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）运行 Flyway `V1` + `V2` 迁移与 Hibernate `ddl-auto: validate`；`B03PayloadLimitIntegrationTest` 启动真实内嵌 Tomcat 容器验证 HTTP multipart 超限。
- **独立 PostgreSQL 实库未在当前单机会话连库**：与 B01 一致，当前环境未接入独立 PostgreSQL 实例；真实 PostgreSQL 迁移与锁行为回归留待 B09 Docker Compose 联调验证。

### 5.2 可重现验证命令、退出码与结果

| 检查项 | 执行命令 | 退出码 | 结果摘要 |
|---|---|---|---|
| 全量 Maven 构建与测试 | `mvn -f backend/pom.xml -B clean test` | `0` | **`Tests run: 20, Failures: 0, Errors: 0, Skipped: 0` (`BUILD SUCCESS`)**：<br>- `B01ApiContractAndFlowIntegrationTest`: 1 passed<br>- `SpaceAuthorizationAndIdempotencyTest`: 4 passed<br>- `SecurityProdProfileTest`: 2 passed（含 `prod` 默认装配 `UnavailableObjectStorageAdapter` 正常启动）<br>- `FlywayMigrationIntegrationTest`: 3 passed（`V1` + `V2` 迁移及约束，0 KW 表）<br>- `B03ApiContractAndFlowIntegrationTest`: 1 passed（匹配 `b03-b04-kb-resources.json` 与分页/空态/错误信封、无 `objectKey` 泄漏、审计关联）<br>- `B03AuthorizationAndValidationTest`: 4 passed（5 角色矩阵、IDOR 404、URL 凭据拦截、400/415 校验、422 状态机、幂等 409、4 线程并发追加版本）<br>- `B03PayloadLimitIntegrationTest`: 1 passed（内嵌 Tomcat HTTP 上传 413 双层验证）<br>- `B03StorageAndCompensationTest`: 4 passed（路径穿越拦截、DB 回滚自动清理对象、503 无残留、读取重鉴权） |
| OpenAPI Canonical LF SHA-256 核对 | PowerShell 计算 `contracts/platform/openapi-v1.yaml` LF SHA-256 | `0` | `040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3` |
| 边界与密钥模式扫描 | PowerShell `Select-String` 扫描 `backend/src/main` | `0` | `BOUNDARY_AND_SECRET_SCAN_CLEAN=0_HITS`（0 硬编码密钥，0 KW 内部模型泄漏） |

- **Maven 全量测试完整日志路径**：`C:\Users\lenovo\.gemini\antigravity\brain\2ec0c35a-63d0-4ce7-9487-2c6a4d49057e\scratch\b03-mvn-test.log`
- **Maven 测试日志 SHA-256**：`f4618268092365186c93f74404780262ed54768b2386d2a1db5a1a42d4ac0e84`

---

## 6. 未决事项、限制与下游影响

1. **未决事项 / 限制**：
   - 对象存储供应商（S3/MinIO 等）仍为 `TBD`；当前仅提供 `LocalObjectStorageAdapter`（`local`/`test`）与 `UnavailableObjectStorageAdapter`（`prod` 默认占位，无真实凭据）。若试点阶段需要在单机 `prod` 启用本地私有存储，可通过环境变量 `KNOWSPHERE_STORAGE_PROVIDER=local` 与 `KNOWSPHERE_STORAGE_LOCAL_ROOT` 显式配置。
   - KnowledgeWeaver 外部同步与删除清理协议（`SYNC_PENDING_CONTRACT`）仍属 `NONE/TBD`，本批严格不执行远端同步或抓取/clone/解析。
   - 未连接独立 PostgreSQL 实例；H2 `MODE=PostgreSQL` 验证了 `V2` DDL 与约束，B09 时需在真实 PostgreSQL 容器补做一次迁移与并发锁回归。
2. **下游批次（B05 / B08 / B09）复用接口说明**：
   - **B05（任务与会话）**：可直接复用 `KnowledgeBaseService.requireKnowledgeBaseInSpace(knowledgeBaseId, spaceId)` 与 `KnowledgeBaseService.requireActiveKnowledgeBaseInSpace(knowledgeBaseId, spaceId)` 校验任务 `knowledgeBaseIds` 所属空间与活跃状态；数据库后续迁移按 `V3__...` 递增。
   - **B08（KW Adapter）**：可通过 `ResourceService.loadResourceVersionContent(actor, resourceId, versionId)` / `loadLatestResourceContent(actor, resourceId)` 或经空间授权复核后的 `ObjectStoragePort.loadObject(...)` 获取文件字节流，严禁绕过权限或泄露 `object_key`。
   - **OpenAPI 无变更**：本批完全遵守 `contracts/platform/openapi-v1.yaml`，未提出任何 CR。

---

## 7. 回滚信息

- **基线提交（`BASE_COMMIT`）**：`020eb98c509814778d9406a73306a6d98333276f`
- **任务分支**：`task/ks-b03-backend-resources`
- **回滚依据**：B03 仅在独立任务分支 `task/ks-b03-backend-resources` 上新增 `knowledgebase`/`resource`/`storage` 模块、`V2__init_kb_resource_storage.sql`、storage/multipart 配置、B03 测试及 `KS-B03.md`，未触及 `integration`、`main` 或任何共享契约/前端/B01 业务代码。若候选集成失败，Orchestrator 只需保留 `integration` 原 SHA `020eb98c509814778d9406a73306a6d98333276f`；若已集成后发现问题，可针对本交付合并提交执行受审查的 `git revert`。
