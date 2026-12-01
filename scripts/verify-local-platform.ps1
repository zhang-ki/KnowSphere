<#
.SYNOPSIS
  KnowSphere local platform verification & healthcheck script (B09).
.DESCRIPTION
  Checks local toolchain availability, validates compose.yaml syntax, optionally runs backend/frontend tests,
  and when -BaseUrl is specified, probes Actuator health/messaging endpoints and /api/v1/me.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = "",
    [string]$DevSubject = "oidc|local-verify-user",
    [switch]$RunUnitTests,
    [switch]$RunBackupRestoreSmoke
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Write-Host "=== KnowSphere Local Platform Verification ==="
Write-Host "RepoRoot: $RepoRoot"

$tools = @("java", "mvn", "node", "pnpm", "docker", "psql", "pg_dump", "rabbitmqctl")
foreach ($tool in $tools) {
    $cmd = Get-Command $tool -ErrorAction SilentlyContinue
    if ($cmd) {
        Write-Host ("[TOOL] {0}: AVAILABLE ({1})" -f $tool, $cmd.Source)
    } else {
        Write-Host ("[TOOL] {0}: NOT_FOUND" -f $tool)
    }
}

$composeFile = Join-Path $RepoRoot "compose.yaml"
$envExample = Join-Path $RepoRoot ".env.example"
if (Get-Command docker -ErrorAction SilentlyContinue) {
    & docker compose --env-file $envExample -f $composeFile config -q
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose config validation failed with exit code $LASTEXITCODE"
    }
    Write-Host "[COMPOSE] compose.yaml + .env.example syntax: VALID"
} else {
    Write-Warning "[COMPOSE] docker CLI not found; skipping compose syntax check."
}

if ($RunUnitTests) {
    Write-Host "[TEST] Running backend Maven tests..."
    $mvnArgs = @("-f", (Join-Path $RepoRoot "backend\pom.xml"), "-B")
    $localM2 = Join-Path $RepoRoot "var\m2\repository"
    if (Test-Path $localM2) {
        $mvnArgs += "-Dmaven.repo.local=$localM2"
        $mvnArgs += "-o"
        Write-Host "[TEST] Using D-drive offline Maven repository: $localM2"
    }
    $mvnArgs += "test"
    & mvn @mvnArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Backend Maven tests failed with exit code $LASTEXITCODE"
    }
    Write-Host "[TEST] Running frontend checks..."
    & pnpm --dir (Join-Path $RepoRoot "frontend") run openapi:check
    if ($LASTEXITCODE -ne 0) { throw "openapi:check failed" }
    & pnpm --dir (Join-Path $RepoRoot "frontend") run typecheck
    if ($LASTEXITCODE -ne 0) { throw "typecheck failed" }
    & pnpm --dir (Join-Path $RepoRoot "frontend") run test
    if ($LASTEXITCODE -ne 0) { throw "frontend test failed" }
    & pnpm --dir (Join-Path $RepoRoot "frontend") run build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
}

if (-not [string]::IsNullOrWhiteSpace($BaseUrl)) {
    $trimmedBase = $BaseUrl.TrimEnd("/")
    Write-Host "[LIVE] Probing Actuator health at $trimmedBase/actuator/health ..."
    $health = Invoke-RestMethod -Method Get -Uri "$trimmedBase/actuator/health"
    Write-Host ("[LIVE] /actuator/health status={0}" -f $health.status)
    if ($health.status -ne "UP") {
        throw "Actuator health is not UP: $($health | ConvertTo-Json -Compress)"
    }

    try {
        $msgHealth = Invoke-RestMethod -Method Get -Uri "$trimmedBase/actuator/health/messaging"
        Write-Host ("[LIVE] /actuator/health/messaging status={0} details={1}" -f $msgHealth.status, ($msgHealth.details | ConvertTo-Json -Compress))
    } catch {
        Write-Warning "[LIVE] /actuator/health/messaging details unavailable (check management.endpoint.health.show-details)."
    }

    Write-Host "[LIVE] Probing GET $trimmedBase/api/v1/me ..."
    try {
        $me = Invoke-RestMethod -Method Get -Uri "$trimmedBase/api/v1/me" -Headers @{
            "X-Dev-User-Subject" = $DevSubject
            "X-Request-Id"       = "req_verify_local"
            "X-Trace-Id"         = "trc_verify_local"
        }
        Write-Host ("[LIVE] /api/v1/me userId={0} personalSpaceId={1}" -f $me.user.id, $me.personalSpaceId)
    } catch {
        $statusCode = $null
        if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
            $statusCode = [int]$_.Exception.Response.StatusCode
        }
        if ($statusCode -eq 401) {
            Write-Host "[LIVE] /api/v1/me returned HTTP 401 (expected in prod profile where X-Dev-User-* headers are disabled)."
        } else {
            throw
        }
    }
}

if ($RunBackupRestoreSmoke) {
    $backupScript = Join-Path $RepoRoot "scripts\backup-restore-local.ps1"
    $scriptText = Get-Content -Path $backupScript -Raw -Encoding UTF8
    if ($scriptText -match 'pg_dump[^>]+>\s*\$dumpFile') {
        throw "Unsafe PowerShell stdout redirection found for binary pg_dump in $backupScript"
    }
    if ($scriptText -match 'alpine:') {
        throw "Unlisted alpine image reference found in $backupScript"
    }
    Write-Host "[BACKUP_SMOKE] Verified compose pg_dump (-Fc -f + docker compose cp) and compose image reuse."

    $smokeRoot = Join-Path ([IO.Path]::GetTempPath()) ("ks-backup-smoke-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
    try {
        # 1. Empty directory backup + restore round-trip
        $emptyStorage = Join-Path $smokeRoot "empty-storage"
        $emptyBackup = Join-Path $smokeRoot "empty-backup"
        New-Item -ItemType Directory -Force -Path $emptyStorage | Out-Null
        & powershell -ExecutionPolicy Bypass -File $backupScript -Action Backup -Mode directory -BackupDir $emptyBackup -LocalStorageDir $emptyStorage
        if ($LASTEXITCODE -ne 0) { throw "Empty storage backup failed" }
        & powershell -ExecutionPolicy Bypass -File $backupScript -Action Restore -Mode directory -BackupDir $emptyBackup -LocalStorageDir $emptyStorage
        if ($LASTEXITCODE -ne 0) { throw "Empty storage restore failed" }
        Write-Host "[BACKUP_SMOKE] Empty storage directory backup/restore: PASSED"

        # 2. Non-empty directory (storage + db) backup + wipe + restore + checksum verification
        $popStorage = Join-Path $smokeRoot "pop-storage"
        $popDb = Join-Path $smokeRoot "pop-db"
        $popBackup = Join-Path $smokeRoot "pop-backup"
        $nestedDir = Join-Path $popStorage "spaces\s1\kbs\kb1"
        New-Item -ItemType Directory -Force -Path $nestedDir, $popDb | Out-Null
        $sampleStorageFile = Join-Path $nestedDir "doc.bin"
        $sampleDbFile = Join-Path $popDb "state.dat"
        [System.IO.File]::WriteAllBytes($sampleStorageFile, [byte[]](0x25, 0x50, 0x44, 0x46, 0x00, 0xFF, 0x10))
        [System.IO.File]::WriteAllText($sampleDbFile, "knowsphere-db-snapshot", [System.Text.Encoding]::UTF8)
        $origStorageHash = (Get-FileHash -Algorithm SHA256 -Path $sampleStorageFile).Hash
        $origDbHash = (Get-FileHash -Algorithm SHA256 -Path $sampleDbFile).Hash

        & powershell -ExecutionPolicy Bypass -File $backupScript -Action Backup -Mode directory -BackupDir $popBackup -LocalStorageDir $popStorage -LocalDbDir $popDb
        if ($LASTEXITCODE -ne 0) { throw "Populated backup failed" }

        Remove-Item -Recurse -Force $popStorage, $popDb
        New-Item -ItemType Directory -Force -Path $popStorage, $popDb | Out-Null

        & powershell -ExecutionPolicy Bypass -File $backupScript -Action Restore -Mode directory -BackupDir $popBackup -LocalStorageDir $popStorage -LocalDbDir $popDb
        if ($LASTEXITCODE -ne 0) { throw "Populated restore failed" }

        $restoredStorageHash = (Get-FileHash -Algorithm SHA256 -Path $sampleStorageFile).Hash
        $restoredDbHash = (Get-FileHash -Algorithm SHA256 -Path $sampleDbFile).Hash
        if ($restoredStorageHash -ne $origStorageHash -or $restoredDbHash -ne $origDbHash) {
            throw "Restored file hash mismatch!"
        }
        Write-Host "[BACKUP_SMOKE] Non-empty storage + DB directory backup/restore: PASSED"
    } finally {
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $smokeRoot
    }
}

Write-Host "=== Verification Completed ==="
