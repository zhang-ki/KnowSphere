<#
.SYNOPSIS
  一键联合启动 KnowSphere (KS) + KnowledgeWeaver (KW) + RabbitMQ Bridge 全部服务与容器。
  统一入口位于 D:\agent\KnowSphere\scripts\start-all.ps1。
.EXAMPLE
  D:\agent\KnowSphere\scripts\start-all.ps1
  D:\agent\KnowSphere\scripts\start-all.ps1 -BuildKs -RestartKw
#>
[CmdletBinding()]
param(
    [string]$KnowledgeWeaverDir = "D:\agent\KnowledgeWeaver",
    [string]$KwSourceDir = "",
    [switch]$BuildKs,
    [switch]$RestartKw,
    [switch]$NoKwUi,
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
}
if ($KwSourceDir)  { $kwParams["KwSourceDir"] = $KwSourceDir }
if ($RestartKw)    { $kwParams["Restart"] = $true }
if ($NoKwUi)       { $kwParams["NoUi"] = $true }
if ($CorpusId)     { $kwParams["CorpusId"] = $CorpusId }
if ($AllowedRoots) { $kwParams["AllowedRoots"] = $AllowedRoots }

& $kwStart @kwParams
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "=== 全部服务已就绪 ===" -ForegroundColor Green
Write-Host "  KnowSphere Web:       http://127.0.0.1:3000/"
Write-Host "  KnowledgeWeaver UI:   http://127.0.0.1:8501/"
Write-Host "  KnowledgeWeaver API:  http://127.0.0.1:8000/healthz"
