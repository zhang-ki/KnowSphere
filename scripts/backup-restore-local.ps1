<#
.SYNOPSIS
  KnowSphere local backup and restore helper for PostgreSQL + local object storage (B09).
.DESCRIPTION
  Supports two modes:
  1. Compose mode (-Mode compose): runs binary pg_dump (-Fc -f) / pg_restore inside the running
     compose postgres service and copies via `docker compose cp` (avoiding PowerShell stdout encoding
     corruption), and archives/restores the storage volume using the compose postgres image.
  2. Directory mode (-Mode directory): creates or restores an offline snapshot of a local storage directory
     and optional database file directory (including empty directories), generating and verifying a SHA-256 manifest.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("Backup", "Restore")]
    [string]$Action,

    [ValidateSet("compose", "directory")]
    [string]$Mode = "compose",

    [Parameter(Mandatory = $true)]
    [string]$BackupDir,

    [string]$ComposeFile = "",
    [string]$PostgresService = "postgres",
    [string]$DbName = "knowsphere",
    [string]$DbUser = "knowsphere",
    [string]$StorageVolume = "knowsphere-local_knowsphere-storage",
    [string]$VolumeHelperImage = "postgres:16.16-bookworm",
    [string]$LocalStorageDir = "",
    [string]$LocalDbDir = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ComposeFile)) {
    $ComposeFile = Join-Path (Resolve-Path (Join-Path $PSScriptRoot "..")).Path "compose.yaml"
}

function Write-Manifest {
    param([string]$TargetDir)
    $manifestPath = Join-Path $TargetDir "MANIFEST.sha256"
    $entries = @(Get-ChildItem -Path $TargetDir -Recurse -File | Where-Object { $_.Name -ne "MANIFEST.sha256" } | Sort-Object FullName)
    $lines = @(foreach ($file in $entries) {
        $rel = $file.FullName.Substring($TargetDir.Length).TrimStart("\", "/").Replace("\", "/")
        $hash = (Get-FileHash -Algorithm SHA256 -Path $file.FullName).Hash.ToLowerInvariant()
        "$hash  $rel"
    })
    [System.IO.File]::WriteAllLines($manifestPath, $lines, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[MANIFEST] Wrote $manifestPath ($($lines.Count) files)"
}

function Verify-Manifest {
    param([string]$TargetDir)
    $manifestPath = Join-Path $TargetDir "MANIFEST.sha256"
    if (-not (Test-Path $manifestPath)) {
        throw "Missing MANIFEST.sha256 in $TargetDir"
    }
    $lines = @(Get-Content -Path $manifestPath -Encoding UTF8 | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
    foreach ($line in $lines) {
        if ($line -match "^([0-9a-fA-F]{64})\s+(.+)$") {
            $expected = $Matches[1].ToLowerInvariant()
            $rel = $Matches[2].Replace("/", [IO.Path]::DirectorySeparatorChar)
            $full = Join-Path $TargetDir $rel
            if (-not (Test-Path $full)) {
                throw "Backup file missing: $full"
            }
            $actual = (Get-FileHash -Algorithm SHA256 -Path $full).Hash.ToLowerInvariant()
            if ($actual -ne $expected) {
                throw "Checksum mismatch for $rel (expected $expected, got $actual)"
            }
        } else {
            throw "Malformed manifest line: $line"
        }
    }
    Write-Host "[MANIFEST] Verified $($lines.Count) backup files cleanly."
}

if ($Mode -eq "directory") {
    if ([string]::IsNullOrWhiteSpace($LocalStorageDir)) {
        throw "-LocalStorageDir is required in directory mode."
    }
    if ($Action -eq "Backup") {
        New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
        $storageBackup = Join-Path $BackupDir "storage"
        if (Test-Path $storageBackup) { Remove-Item -Recurse -Force $storageBackup }
        New-Item -ItemType Directory -Force -Path $storageBackup | Out-Null
        if ((Test-Path $LocalStorageDir) -and (Get-ChildItem -Force -Path $LocalStorageDir | Select-Object -First 1)) {
            Copy-Item -Path (Join-Path $LocalStorageDir "*") -Destination $storageBackup -Recurse -Force
        }
        if (-not [string]::IsNullOrWhiteSpace($LocalDbDir) -and (Test-Path $LocalDbDir) -and (Get-ChildItem -Force -Path $LocalDbDir | Select-Object -First 1)) {
            $dbBackup = Join-Path $BackupDir "db"
            if (Test-Path $dbBackup) { Remove-Item -Recurse -Force $dbBackup }
            New-Item -ItemType Directory -Force -Path $dbBackup | Out-Null
            Copy-Item -Path (Join-Path $LocalDbDir "*") -Destination $dbBackup -Recurse -Force
        }
        Write-Manifest -TargetDir $BackupDir
        Write-Host "[BACKUP] Directory snapshot created at $BackupDir"
    } else {
        Verify-Manifest -TargetDir $BackupDir
        $storageBackup = Join-Path $BackupDir "storage"
        if (-not (Test-Path $storageBackup)) {
            throw "Backup storage directory not found: $storageBackup"
        }
        New-Item -ItemType Directory -Force -Path $LocalStorageDir | Out-Null
        Get-ChildItem -Path $LocalStorageDir -Force | Remove-Item -Recurse -Force
        if (Get-ChildItem -Force -Path $storageBackup | Select-Object -First 1) {
            Copy-Item -Path (Join-Path $storageBackup "*") -Destination $LocalStorageDir -Recurse -Force
        }
        $dbBackup = Join-Path $BackupDir "db"
        if (-not [string]::IsNullOrWhiteSpace($LocalDbDir) -and (Test-Path $dbBackup)) {
            New-Item -ItemType Directory -Force -Path $LocalDbDir | Out-Null
            Get-ChildItem -Path $LocalDbDir -Force | Remove-Item -Recurse -Force
            if (Get-ChildItem -Force -Path $dbBackup | Select-Object -First 1) {
                Copy-Item -Path (Join-Path $dbBackup "*") -Destination $LocalDbDir -Recurse -Force
            }
        }
        Write-Host "[RESTORE] Directory snapshot restored from $BackupDir"
    }
    exit 0
}

# Compose mode
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "docker CLI is required for compose backup/restore mode."
}

$resolvedBackupDir = (New-Item -ItemType Directory -Force -Path $BackupDir).FullName
$containerDumpPath = "/tmp/knowsphere.pg.dump"

if ($Action -eq "Backup") {
    $dumpFile = Join-Path $resolvedBackupDir "knowsphere.pg.dump"
    Write-Host "[BACKUP] Dumping PostgreSQL database '$DbName' to $dumpFile ..."
    try {
        & docker compose -f $ComposeFile exec -T $PostgresService pg_dump -U $DbUser -Fc -f $containerDumpPath $DbName
        if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

        & docker compose -f $ComposeFile cp "${PostgresService}:${containerDumpPath}" $dumpFile
        if ($LASTEXITCODE -ne 0) { throw "docker compose cp failed with exit code $LASTEXITCODE" }
    } finally {
        & docker compose -f $ComposeFile exec -T $PostgresService rm -f $containerDumpPath 2>$null | Out-Null
    }

    Write-Host "[BACKUP] Archiving Docker storage volume '$StorageVolume' using '$VolumeHelperImage' to storage.tar.gz ..."
    & docker run --rm --pull=never -v "${StorageVolume}:/source:ro" -v "${resolvedBackupDir}:/backup" $VolumeHelperImage tar -czf /backup/storage.tar.gz -C /source .
    if ($LASTEXITCODE -ne 0) { throw "Storage volume backup failed with exit code $LASTEXITCODE" }

    Write-Manifest -TargetDir $resolvedBackupDir
    Write-Host "[BACKUP] Compose backup completed at $resolvedBackupDir"
} else {
    Verify-Manifest -TargetDir $resolvedBackupDir
    $dumpFile = Join-Path $resolvedBackupDir "knowsphere.pg.dump"
    $storageArchive = Join-Path $resolvedBackupDir "storage.tar.gz"

    Write-Host "[RESTORE] Restoring PostgreSQL database '$DbName' from $dumpFile ..."
    try {
        & docker compose -f $ComposeFile cp $dumpFile "${PostgresService}:${containerDumpPath}"
        if ($LASTEXITCODE -ne 0) { throw "docker compose cp to container failed with exit code $LASTEXITCODE" }

        & docker compose -f $ComposeFile exec -T $PostgresService pg_restore -U $DbUser -d $DbName --clean --if-exists $containerDumpPath
        if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }
    } finally {
        & docker compose -f $ComposeFile exec -T $PostgresService rm -f $containerDumpPath 2>$null | Out-Null
    }

    Write-Host "[RESTORE] Restoring Docker storage volume '$StorageVolume' using '$VolumeHelperImage' from $storageArchive ..."
    & docker run --rm --pull=never -v "${StorageVolume}:/target" -v "${resolvedBackupDir}:/backup:ro" $VolumeHelperImage sh -c "rm -rf /target/* /target/.[!.]* /target/..?* 2>/dev/null || true; tar -xzf /backup/storage.tar.gz -C /target"
    if ($LASTEXITCODE -ne 0) { throw "Storage volume restore failed with exit code $LASTEXITCODE" }

    Write-Host "[RESTORE] Compose restore completed from $resolvedBackupDir"
}
