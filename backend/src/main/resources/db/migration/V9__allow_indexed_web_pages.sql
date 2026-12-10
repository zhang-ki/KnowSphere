ALTER TABLE resources DROP CONSTRAINT chk_resources_type_source;

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_type_source CHECK (
        (type = 'FILE' AND source_uri IS NULL AND registration_mode IS NULL
            AND agent_sync_status IN ('SYNC_PENDING_CONTRACT', 'SYNC_PENDING', 'SYNCED', 'SYNC_FAILED'))
        OR
        (type = 'WEB_PAGE' AND source_uri IS NOT NULL AND (
            (registration_mode = 'METADATA_ONLY' AND agent_sync_status = 'NOT_APPLICABLE'
                AND latest_version_id IS NULL)
            OR
            (registration_mode = 'KW_SYNCED' AND agent_sync_status IN ('SYNC_PENDING', 'SYNCED', 'SYNC_FAILED'))
        ))
        OR
        (type = 'GIT_REPOSITORY' AND source_uri IS NOT NULL
            AND registration_mode IN ('METADATA_ONLY', 'KW_SYNCED')
            AND agent_sync_status IN ('NOT_APPLICABLE', 'SYNC_PENDING', 'SYNCED', 'SYNC_FAILED')
            AND latest_version_id IS NULL)
    );
