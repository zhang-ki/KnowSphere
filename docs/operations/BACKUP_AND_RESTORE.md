# KnowSphere Backup and Restore Guide

KnowSphere platform state spans **two coupled persistence stores** that must always be backed up and restored together as a consistent pair:
1. **PostgreSQL database** (`users`, `organizations`, `spaces`, `space_members`, `knowledge_bases`, `resources`, `resource_versions`, `sessions`, `tasks`, `task_events`, `task_results`, `result_references`, `outbox_messages`, `inbox_receipts`, `idempotency_records`, `audit_events`).
2. **Private Object Storage** (`KNOWSPHERE_STORAGE_LOCAL_ROOT` / Docker volume `knowsphere-storage`, keyed by `resource_versions.object_key`).

> **Consistency Rule**: Restoring a database snapshot that is newer than the storage backup causes missing file blobs (`503` / `404` on content load). Always stop writes (or stop the `backend` container) before taking a coordinated local backup, or reconcile orphans afterward.

## 1. Docker Compose Backup Procedure

1. Pause incoming writes (recommended for exact DB + storage consistency):
   ```powershell
   docker compose -f compose.yaml stop backend
   ```
2. Run the backup script (creates `knowsphere.pg.dump`, `storage.tar.gz`, and `MANIFEST.sha256`):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/backup-restore-local.ps1 `
     -Action Backup `
     -Mode compose `
     -BackupDir .\backups\ks-local-20261122
   ```
3. Start the backend again:
   ```powershell
   docker compose -f compose.yaml start backend
   ```

## 2. Docker Compose Restore Procedure

1. Stop `backend` so no active transactions or Flyway locks interfere:
   ```powershell
   docker compose -f compose.yaml stop backend
   ```
2. Run restore (verifies `MANIFEST.sha256` before mutating DB or storage):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/backup-restore-local.ps1 `
     -Action Restore `
     -Mode compose `
     -BackupDir .\backups\ks-local-20261122
   ```
3. Start `backend` and verify `/actuator/health` and data integrity:
   ```powershell
   docker compose -f compose.yaml start backend
   powershell -ExecutionPolicy Bypass -File scripts/verify-local-platform.ps1 -BaseUrl http://127.0.0.1:3000
   ```

## 3. Local Directory Snapshot Backup & Restore (Non-Container Dev)

When running Spring Boot directly with a local storage root (and optionally a local file-backed DB directory):
```powershell
# Backup
powershell -ExecutionPolicy Bypass -File scripts/backup-restore-local.ps1 `
  -Action Backup `
  -Mode directory `
  -BackupDir .\backups\ks-dir-20261122 `
  -LocalStorageDir .\var\knowsphere-storage-local

# Restore
powershell -ExecutionPolicy Bypass -File scripts/backup-restore-local.ps1 `
  -Action Restore `
  -Mode directory `
  -BackupDir .\backups\ks-dir-20261122 `
  -LocalStorageDir .\var\knowsphere-storage-local
```

## 4. Verification Checklist After Restore

1. Confirm `MANIFEST.sha256` verification passed with 0 errors.
2. Confirm `backend` starts cleanly with `spring.flyway.enabled=true` and `spring.jpa.hibernate.ddl-auto=validate`.
3. Verify `/actuator/health` and `/actuator/health/messaging` return `UP`.
4. Verify existing Spaces, KnowledgeBases, ResourceVersions (byte checksums match `resource_versions.checksum_sha256`), Tasks, and `ResultReference` reads succeed for authorized members and continue returning `404` to non-members.
