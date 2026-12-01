<#
.SYNOPSIS
  一键联合启动 KnowSphere (KS) + KnowledgeWeaver (KW) + 本地模型服务 (llama-server) + RabbitMQ Bridge。
  统一入口位于 D:\agent\KnowSphere\scripts\start-all.ps1。
.EXAMPLE
  D:\agent\KnowSphere\scripts\start-all.ps1
  D:\agent\KnowSphere\scripts\start-all.ps1 -BuildKs -RestartKw
  D:\agent\KnowSphere\scripts\start-all.ps1 -ApiPort 18082 -UiPort 18502 -NoKwUi
#>
[CmdletBinding()]
param(
    [string]$KnowledgeWeaverDir = "D:\agent\KnowledgeWeaver",
    [string]$KwSourceDir = "",
    [int]$ApiPort = 8000,
    [int]$UiPort = 8501,
    [switch]$BuildKs,
    [switch]$RestartKw,
    [switch]$NoKwUi,
    [switch]$NoLocalModels,
    [string]$CorpusId = "",
    [string]$AllowedRoots = ""
)

$ErrorActionPreference = "Stop"

$KnowSphereDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ksStart = Join-Path $PSScriptRoot "start-ks.ps1"
$kwStart = Join-Path $KnowledgeWeaverDir "scripts\start-kw.ps1"

if (-not (Test-Path $ksStart)) {
    throw "未找到 KnowSphere 启动脚本: $ksStart"
}
if (-not (Test-Path $kwStart)) {
    throw "未找到 KnowledgeWeaver 启动脚本: $kwStart"
}

function Read-PortFromDotEnv {
    param([string]$Path, [string]$Key, [string]$DefaultValue)
    if (-not (Test-Path $Path)) { return $DefaultValue }
    foreach ($line in (Get-Content -Path $Path -Encoding UTF8)) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }
        if ($trimmed.Substring(0, $idx).Trim() -eq $Key) {
            $v = $trimmed.Substring($idx + 1).Trim().Trim('"').Trim("'")
            if ($v) { return $v }
        }
    }
    return $DefaultValue
}

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  一键联合启动 KnowSphere + KnowledgeWeaver" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

$ksParams = @{}
if ($BuildKs) { $ksParams["Build"] = $true }
& $ksStart @ksParams
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
$kwParams = @{
    KnowSphereDir    = $KnowSphereDir
    SkipDockerLaunch = $true
    ApiPort          = $ApiPort
    UiPort           = $UiPort
}
if ($KwSourceDir)   { $kwParams["KwSourceDir"] = $KwSourceDir }
if ($RestartKw)     { $kwParams["Restart"] = $true }
if ($NoKwUi)        { $kwParams["NoUi"] = $true }
if ($NoLocalModels) { $kwParams["NoLocalModels"] = $true }
if ($CorpusId)      { $kwParams["CorpusId"] = $CorpusId }
if ($AllowedRoots)  { $kwParams["AllowedRoots"] = $AllowedRoots }

& $kwStart @kwParams
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$ksEnvFile = Join-Path $KnowSphereDir ".env"
$frontendPort = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_FRONTEND_PORT" -DefaultValue "3000"
$backendPort  = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_BACKEND_PORT" -DefaultValue "8080"
$rmqMgmtPort  = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_RABBITMQ_MGMT_PORT" -DefaultValue "15672"

Write-Host ""
Write-Host "=== 全部服务已就绪 ===" -ForegroundColor Green
Write-Host "  KnowSphere Web:       http://127.0.0.1:$frontendPort/"
Write-Host "  KnowSphere Backend:   http://127.0.0.1:$backendPort/actuator/health"
Write-Host "  RabbitMQ Management:  http://127.0.0.1:$rmqMgmtPort/"
Write-Host "  KnowledgeWeaver API:  http://127.0.0.1:$ApiPort/readyz  (/healthz)"
if (-not $NoKwUi) {
    Write-Host "  KnowledgeWeaver UI:   http://127.0.0.1:$UiPort/"
}
Write-Host "  启动清单与排障说明:   $(Join-Path $PSScriptRoot 'README.md')"
