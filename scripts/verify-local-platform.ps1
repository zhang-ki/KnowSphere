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
    [switch]$RunUnitTests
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
    & mvn -f (Join-Path $RepoRoot "backend\pom.xml") -B clean test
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
    $me = Invoke-RestMethod -Method Get -Uri "$trimmedBase/api/v1/me" -Headers @{
        "X-Dev-User-Subject" = $DevSubject
        "X-Request-Id"       = "req_verify_local"
        "X-Trace-Id"         = "trc_verify_local"
    }
    Write-Host ("[LIVE] /api/v1/me userId={0} personalSpaceId={1}" -f $me.user.id, $me.personalSpaceId)
}

Write-Host "=== Verification Completed ==="
