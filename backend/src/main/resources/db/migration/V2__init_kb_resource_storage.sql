CREATE TABLE knowledge_bases (
    id UUID NOT NULL PRIMARY KEY,
    space_id UUID NOT NULL,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(2000),
    status VARCHAR(32) NOT NULL,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT fk_knowledge_bases_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_knowledge_bases_created_by FOREIGN KEY (created_by) REFERENCES users (id),
    CONSTRAINT chk_knowledge_bases_status CHECK (status IN ('ACTIVE', 'ARCHIVED'))
);

CREATE TABLE resources (
    id UUID NOT NULL PRIMARY KEY,
    knowledge_base_id UUID NOT NULL,
    space_id UUID NOT NULL,
    type VARCHAR(32) NOT NULL,
    display_name VARCHAR(200) NOT NULL,
    source_uri VARCHAR(2048),
    source_branch VARCHAR(128),
    source_revision_hint VARCHAR(128),
    registration_mode VARCHAR(32),
    status VARCHAR(32) NOT NULL,
    agent_sync_status VARCHAR(32) NOT NULL,
    latest_version_id UUID,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    archived_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT fk_resources_kb FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id),
    CONSTRAINT fk_resources_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_resources_created_by FOREIGN KEY (created_by) REFERENCES users (id),
    CONSTRAINT chk_resources_type CHECK (type IN ('FILE', 'WEB_PAGE', 'GIT_REPOSITORY')),
    CONSTRAINT chk_resources_status CHECK (status IN ('REGISTERED', 'STORED', 'ARCHIVED', 'DELETED')),
    CONSTRAINT chk_resources_agent_sync_status CHECK (agent_sync_status IN ('NOT_APPLICABLE', 'SYNC_PENDING_CONTRACT')),
    CONSTRAINT chk_resources_registration_mode CHECK (registration_mode IS NULL OR registration_mode IN ('METADATA_ONLY')),
    CONSTRAINT chk_resources_type_source CHECK (
        (type = 'FILE' AND source_uri IS NULL AND registration_mode IS NULL AND agent_sync_status = 'SYNC_PENDING_CONTRACT')
        OR
        (type IN ('WEB_PAGE', 'GIT_REPOSITORY') AND source_uri IS NOT NULL AND registration_mode = 'METADATA_ONLY' AND agent_sync_status = 'NOT_APPLICABLE' AND latest_version_id IS NULL)
    )
);

CREATE TABLE resource_versions (
    id UUID NOT NULL PRIMARY KEY,
    resource_id UUID NOT NULL,
    version_no INTEGER NOT NULL,
    source_revision VARCHAR(128),
    object_key VARCHAR(512) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    media_type VARCHAR(255) NOT NULL,
    size_bytes BIGINT NOT NULL,
    checksum_sha256 VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_resource_versions_res_ver UNIQUE (resource_id, version_no),
    CONSTRAINT uq_resource_versions_object_key UNIQUE (object_key),
    CONSTRAINT fk_resource_versions_resource FOREIGN KEY (resource_id) REFERENCES resources (id),
    CONSTRAINT fk_resource_versions_created_by FOREIGN KEY (created_by) REFERENCES users (id),
    CONSTRAINT chk_resource_versions_version_no CHECK (version_no >= 1),
    CONSTRAINT chk_resource_versions_size_bytes CHECK (size_bytes >= 0),
    CONSTRAINT chk_resource_versions_checksum_len CHECK (LENGTH(checksum_sha256) = 64),
    CONSTRAINT chk_resource_versions_status CHECK (status IN ('STORED', 'REGISTERED', 'FAILED', 'DELETED'))
);

ALTER TABLE resources
    ADD CONSTRAINT fk_resources_latest_version
    FOREIGN KEY (latest_version_id) REFERENCES resource_versions (id);

CREATE INDEX idx_knowledge_bases_space_status ON knowledge_bases (space_id, status, created_at);
CREATE INDEX idx_resources_kb_status_type ON resources (knowledge_base_id, status, type, created_at);
CREATE INDEX idx_resources_space_id ON resources (space_id);
CREATE INDEX idx_resource_versions_res_ver ON resource_versions (resource_id, version_no DESC);
