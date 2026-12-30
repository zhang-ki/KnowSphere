<#
.SYNOPSIS
  一键启动 KnowSphere 全栈服务（自动拉起 Docker Desktop、Postgres、RabbitMQ、Backend、Frontend 并等待就绪）。
.EXAMPLE
  .\scripts\start-ks.ps1
  .\scripts\start-ks.ps1 -Build
#>
[CmdletBinding()]
param(
    [switch]$Build,
    [switch]$SkipDockerLaunch,
    [int]$WaitTimeoutSeconds = 120
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ComposeFile = Join-Path $RepoRoot "compose.yaml"
$EnvFile = Join-Path $RepoRoot ".env"
$EnvExample = Join-Path $RepoRoot ".env.example"

function Read-DotEnvMap {
    param([string]$Path)
    $map = @{}
    if (-not (Test-Path $Path)) { return $map }
    foreach ($line in (Get-Content -Path $Path -Encoding UTF8)) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }
        $k = $trimmed.Substring(0, $idx).Trim()
        $v = $trimmed.Substring($idx + 1).Trim()
        if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        $map[$k] = $v
    }
    return $map
}

function Test-DockerEngineReady {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & docker info 2>$null | Out-Null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Ensure-DockerReady {
    param([int]$TimeoutSec, [bool]$SkipLaunch)
    if (Test-DockerEngineReady) {
        Write-Host "[KS] Docker 引擎已就绪。" -ForegroundColor Green
        return
    }
    if ($SkipLaunch) {
        throw "Docker 引擎未运行，请先启动 Docker Desktop 或移除 -SkipDockerLaunch。"
    }
    $candidates = @(
        "D:\Program Files\Docker\Docker\Docker Desktop.exe",
        (Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"),
        "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    )
    $dockerExe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $dockerExe) {
        throw "未找到 Docker Desktop 可执行文件，请手动启动 Docker Desktop 后重试。"
    }
    Write-Host "[KS] 正在自动启动 Docker Desktop ..." -ForegroundColor Yellow
    Start-Process -FilePath $dockerExe
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 3
        if (Test-DockerEngineReady) {
            Write-Host "[KS] Docker 引擎已就绪。" -ForegroundColor Green
            return
        }
    }
    throw "等待 Docker 引擎就绪超时（${TimeoutSec}s）。"
}

Write-Host "=== 一键启动 KnowSphere (KS) ===" -ForegroundColor Cyan

if (-not (Test-Path $EnvFile)) {
    if (Test-Path $EnvExample) {
        Copy-Item -Path $EnvExample -Destination $EnvFile
        Write-Warning "[KS] 未检测到 .env，已从 .env.example 生成默认配置。如需 QQ 邮箱发信，请编辑 $EnvFile。"
    } else {
        throw "未找到 $EnvFile 或 $EnvExample。"
    }
}

$envMap = Read-DotEnvMap -Path $EnvFile
$backendPort = if ($envMap["KNOWSPHERE_BACKEND_PORT"]) { $envMap["KNOWSPHERE_BACKEND_PORT"] } else { "8080" }
$frontendPort = if ($envMap["KNOWSPHERE_FRONTEND_PORT"]) { $envMap["KNOWSPHERE_FRONTEND_PORT"] } else { "3000" }
$rmqMgmtPort = if ($envMap["KNOWSPHERE_RABBITMQ_MGMT_PORT"]) { $envMap["KNOWSPHERE_RABBITMQ_MGMT_PORT"] } else { "15672" }

# 持久化本地内部资源同步 Token（优先级：环境变量 > .env > 本地未跟踪 var/internal_sync_token）
if (-not $env:KNOWSPHERE_INTERNAL_SYNC_TOKEN) {
    if ($envMap["KNOWSPHERE_INTERNAL_SYNC_TOKEN"]) {
        $env:KNOWSPHERE_INTERNAL_SYNC_TOKEN = $envMap["KNOWSPHERE_INTERNAL_SYNC_TOKEN"]
    } else {
        $varDir = Join-Path $RepoRoot "var"
        $tokenFile = Join-Path $varDir "internal_sync_token"
        New-Item -ItemType Directory -Path $varDir -Force | Out-Null
        if (Test-Path $tokenFile) {
            $persistedToken = ([System.IO.File]::ReadAllText($tokenFile, [System.Text.Encoding]::UTF8)).Trim([char]0xFEFF, ' ', "`t", "`r", "`n")
        } else {
            $persistedToken = ""
        }
        if (-not $persistedToken) {
            $bytes = New-Object byte[] 32
            $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
            try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
            $persistedToken = ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
            [System.IO.File]::WriteAllText($tokenFile, $persistedToken, (New-Object System.Text.UTF8Encoding($false)))
        }
        $env:KNOWSPHERE_INTERNAL_SYNC_TOKEN = $persistedToken
    }
}

Ensure-DockerReady -TimeoutSec $WaitTimeoutSeconds -SkipLaunch:$SkipDockerLaunch

Push-Location $RepoRoot
try {
    $composeArgs = @("compose", "--env-file", $EnvFile, "-f", $ComposeFile, "up", "-d")
    if ($Build) {
        $composeArgs += "--build"
        Write-Host "[KS] 正在重新构建并启动 KnowSphere 容器栈..." -ForegroundColor Cyan
    } else {
        Write-Host "[KS] 正在启动 KnowSphere 容器栈 (postgres, rabbitmq, backend, frontend)..." -ForegroundColor Cyan
    }
    & docker @composeArgs
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose up 失败，退出码: $LASTEXITCODE"
    }

    $healthUrl = "http://127.0.0.1:$backendPort/actuator/health"
    $frontendUrl = "http://127.0.0.1:$frontendPort/"
    $deadline = (Get-Date).AddSeconds($WaitTimeoutSeconds)

    Write-Host "[KS] 等待后端健康检查通过 ($healthUrl)..."
    $backendUp = $false
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
            if ($resp.status -eq "UP") {
                $backendUp = $true
                break
            }
        } catch {
            # retry
        }
        Start-Sleep -Seconds 2
    }
    if (-not $backendUp) {
        throw "KnowSphere 后端在 ${WaitTimeoutSeconds}s 内未达到 UP 状态，请检查 docker logs knowsphere-backend。"
    }

    Write-Host "[KS] 等待前端服务就绪 ($frontendUrl)..."
    $frontendUp = $false
    while ((Get-Date) -lt $deadline) {
        try {
            $fResp = Invoke-WebRequest -Uri $frontendUrl -UseBasicParsing -TimeoutSec 3
            if ($fResp.StatusCode -eq 200) {
                $frontendUp = $true
                break
            }
        } catch {
            # retry
        }
        Start-Sleep -Seconds 1
    }
    if (-not $frontendUp) {
        throw "KnowSphere 前端在 ${WaitTimeoutSeconds}s 内未就绪，请检查 docker logs knowsphere-frontend。"
    }

    Write-Host ""
    Write-Host "[KS] KnowSphere 启动成功！" -ForegroundColor Green
    Write-Host "  前端界面:     $frontendUrl"
    Write-Host "  后端健康检查: $healthUrl"
    Write-Host "  RabbitMQ 后台: http://127.0.0.1:$rmqMgmtPort/"
    Write-Host ""
    & docker compose -f $ComposeFile ps --format "table {{.Name}}`t{{.Status}}`t{{.Ports}}"
} finally {
    Pop-Location
}
