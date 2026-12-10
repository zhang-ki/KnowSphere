ALTER TABLE resources DROP CONSTRAINT chk_resources_agent_sync_status;
ALTER TABLE resources DROP CONSTRAINT chk_resources_registration_mode;
ALTER TABLE resources DROP CONSTRAINT chk_resources_type_source;

ALTER TABLE resources ADD COLUMN source_ref_kind VARCHAR(32);
ALTER TABLE resources ADD COLUMN source_ref_name VARCHAR(256);
ALTER TABLE resources ADD COLUMN source_is_private BOOLEAN;
ALTER TABLE resources ADD COLUMN external_source_id VARCHAR(128);
ALTER TABLE resources ADD COLUMN last_synced_commit_sha VARCHAR(64);
ALTER TABLE resources ADD COLUMN last_synced_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_agent_sync_status
    CHECK (agent_sync_status IN ('NOT_APPLICABLE', 'SYNC_PENDING_CONTRACT', 'SYNC_PENDING', 'SYNCED', 'SYNC_FAILED'));

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_registration_mode
    CHECK (registration_mode IS NULL OR registration_mode IN ('METADATA_ONLY', 'KW_SYNCED'));

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_source_ref_kind
    CHECK (source_ref_kind IS NULL OR source_ref_kind IN ('branch', 'tag', 'commit'));

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_type_source CHECK (
        (type = 'FILE' AND source_uri IS NULL AND registration_mode IS NULL
            AND agent_sync_status IN ('SYNC_PENDING_CONTRACT', 'SYNC_PENDING', 'SYNCED', 'SYNC_FAILED'))
        OR
        (type = 'WEB_PAGE' AND source_uri IS NOT NULL AND registration_mode = 'METADATA_ONLY'
            AND agent_sync_status = 'NOT_APPLICABLE' AND latest_version_id IS NULL)
        OR
        (type = 'GIT_REPOSITORY' AND source_uri IS NOT NULL
            AND registration_mode IN ('METADATA_ONLY', 'KW_SYNCED')
            AND agent_sync_status IN ('NOT_APPLICABLE', 'SYNC_PENDING', 'SYNCED', 'SYNC_FAILED')
            AND latest_version_id IS NULL)
    );

CREATE INDEX idx_resources_external_source_id ON resources (space_id, external_source_id);

ALTER TABLE task_results ADD COLUMN tool_traces_json VARCHAR(65536);

ALTER TABLE result_references ADD COLUMN is_historical BOOLEAN;
ALTER TABLE result_references ADD COLUMN source_revision_id VARCHAR(128);
ALTER TABLE result_references ADD COLUMN commit_sha VARCHAR(64);
