-- V10: Track finer-grained sync progress stage (QUEUED vs INDEXING) while agent_sync_status = SYNC_PENDING.

ALTER TABLE resources
    ADD COLUMN sync_stage VARCHAR(32);

ALTER TABLE resources
    ADD CONSTRAINT chk_resources_sync_stage
    CHECK (sync_stage IS NULL OR sync_stage IN ('QUEUED', 'INDEXING'));
