<#
.SYNOPSIS
  一键停止 KnowSphere 容器栈（保留所有数据库/存储卷数据）。
.EXAMPLE
  .\scripts\stop-ks.ps1
  .\scripts\stop-ks.ps1 -Down
#>
[CmdletBinding()]
param(
    [switch]$Down
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ComposeFile = Join-Path $RepoRoot "compose.yaml"

docker info 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[KS] Docker 引擎未运行，无需停止容器。" -ForegroundColor Yellow
    exit 0
}

Push-Location $RepoRoot
try {
    if ($Down) {
        Write-Host "[KS] 正在停止并移除 KnowSphere 容器（数据卷保留）..." -ForegroundColor Cyan
        & docker compose -f $ComposeFile down
    } else {
        Write-Host "[KS] 正在停止 KnowSphere 容器..." -ForegroundColor Cyan
        & docker compose -f $ComposeFile stop
    }
    if ($LASTEXITCODE -ne 0) {
        throw "停止 KnowSphere 容器失败，退出码: $LASTEXITCODE"
    }
    Write-Host "[KS] KnowSphere 已停止。" -ForegroundColor Green
} finally {
    Pop-Location
}
