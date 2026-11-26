<#
.SYNOPSIS
  一键关闭 KnowSphere 公网隧道（cpolar），可选同时停止本地全部服务。
.EXAMPLE
  D:\agent\KnowSphere\scripts\stop-public.ps1
  D:\agent\KnowSphere\scripts\stop-public.ps1 -StopServices
#>
[CmdletBinding()]
param(
    [switch]$StopServices,
    [switch]$ForceAll
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StateFile = Join-Path $RepoRoot "var\cpolar-public.json"

Write-Host "=== 关闭 KnowSphere 公网隧道 (cpolar) ===" -ForegroundColor Cyan

if (Test-Path $StateFile) {
    try {
        $state = Get-Content $StateFile -Raw | ConvertFrom-Json
        if ($state.pid) {
            $p = Get-Process -Id $state.pid -ErrorAction SilentlyContinue
            if ($p) {
                Stop-Process -Id $state.pid -Force -ErrorAction SilentlyContinue
                Write-Host "[PUBLIC] 已停止 cpolar 隧道 (PID=$($state.pid))。" -ForegroundColor Green
            }
        }
    } catch {
        Write-Warning "[PUBLIC] 读取状态文件失败: $_"
    }
    Remove-Item -Path $StateFile -Force -ErrorAction SilentlyContinue
}

if ($ForceAll) {
    Get-Process -Name "cpolar" -ErrorAction SilentlyContinue | ForEach-Object {
        Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
        Write-Host "[PUBLIC] 已清理 cpolar 进程 PID=$($_.Id)。"
    }
}

if ($StopServices) {
    & (Join-Path $PSScriptRoot "stop-all.ps1")
}

Write-Host "[PUBLIC] 公网隧道已关闭。" -ForegroundColor Green
