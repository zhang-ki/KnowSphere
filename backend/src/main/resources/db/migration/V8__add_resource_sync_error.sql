ALTER TABLE resources
    ADD COLUMN IF NOT EXISTS last_sync_error VARCHAR(500);
