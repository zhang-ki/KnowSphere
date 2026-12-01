<#
.SYNOPSIS
  一键联合停止 KnowledgeWeaver + KnowSphere 全部服务与容器（保留所有持久化数据卷）。
  统一入口位于 D:\agent\KnowSphere\scripts\stop-all.ps1。
.EXAMPLE
  D:\agent\KnowSphere\scripts\stop-all.ps1
  D:\agent\KnowSphere\scripts\stop-all.ps1 -KeepContainers
  D:\agent\KnowSphere\scripts\stop-all.ps1 -StopModels
#>
[CmdletBinding()]
param(
    [string]$KnowledgeWeaverDir = "D:\agent\KnowledgeWeaver",
    [switch]$KeepContainers,
    [switch]$StopModels
)

$ErrorActionPreference = "Stop"
$kwStop = Join-Path $KnowledgeWeaverDir "scripts\stop-kw.ps1"
$ksStop = Join-Path $PSScriptRoot "stop-ks.ps1"

if (Test-Path $kwStop) {
    $kwParams = @{ ForceAll = $true }
    if (-not $KeepContainers) { $kwParams["StopContainers"] = $true }
    if ($StopModels)          { $kwParams["StopModels"] = $true }
    & $kwStop @kwParams
}

if (-not $KeepContainers -and (Test-Path $ksStop)) {
    & $ksStop
}

Write-Host "=== 全部服务已停止 ===" -ForegroundColor Green
