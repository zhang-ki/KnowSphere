<#
.SYNOPSIS
  一键开启 KnowSphere 公网安全访问（无需管理员权限）：
  1. 校验 .env 为公网安全模式（SPRING_PROFILES_ACTIVE=prod）
  2. 自动拉起 KnowSphere + KnowledgeWeaver 全部服务（加 -KsOnly 可只启动 KnowSphere）
  3. 仅对前端 Nginx 端口 (3000) 启动 cpolar HTTP/HTTPS 隧道，并自动打印并探测公网 HTTPS 网址
.EXAMPLE
  D:\agent\KnowSphere\scripts\start-public.ps1
  D:\agent\KnowSphere\scripts\start-public.ps1 -KsOnly
  D:\agent\KnowSphere\scripts\start-public.ps1 -RestartTunnel
  D:\agent\KnowSphere\scripts\start-public.ps1 -Subdomain myknowsphere
#>
[CmdletBinding()]
param(
    [switch]$KsOnly,
    [string]$Subdomain = "",
    [string]$Region = "",
    [switch]$RestartTunnel,
    [switch]$AllowUnsafeLocalProfile,
    [switch]$NoPause,
    [int]$WaitTimeoutSeconds = 45
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$EnvFile = Join-Path $RepoRoot ".env"
$VarDir = Join-Path $RepoRoot "var"
$StateFile = Join-Path $VarDir "cpolar-public.json"
$OutLog = Join-Path $VarDir "cpolar-public.out.log"
$ErrLog = Join-Path $VarDir "cpolar-public.err.log"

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

function Get-CpolarPublicUrl {
    param([string]$LogPath, [switch]$AllowHttpFallback)
    # 1. 优先查询 cpolar 本地状态接口 (4040)
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
        if ($resp -and $resp.tunnels) {
            $httpsTunnel = $resp.tunnels | Where-Object { $_.public_url -like "https://*" } | Select-Object -First 1
            if ($httpsTunnel -and $httpsTunnel.public_url) {
                return $httpsTunnel.public_url.TrimEnd("/")
            }
            if ($AllowHttpFallback) {
                $anyTunnel = $resp.tunnels | Where-Object { $_.public_url } | Select-Object -First 1
                if ($anyTunnel -and $anyTunnel.public_url) {
                    return $anyTunnel.public_url.TrimEnd("/")
                }
            }
        }
    } catch { }

    # 2. 回退解析 cpolar stdout 日志（优先匹配 https://）
    if ($LogPath -and (Test-Path $LogPath)) {
        $raw = Get-Content -Path $LogPath -Raw -ErrorAction SilentlyContinue
        if ($raw) {
            $httpsMatch = [regex]::Match($raw, 'https://[a-zA-Z0-9._-]+\.cpolar\.[a-zA-Z]+')
            if ($httpsMatch.Success) {
                return $httpsMatch.Value.TrimEnd("/")
            }
            if ($AllowHttpFallback) {
                $httpMatch = [regex]::Match($raw, 'http://[a-zA-Z0-9._-]+\.cpolar\.[a-zA-Z]+')
                if ($httpMatch.Success) {
                    return $httpMatch.Value.TrimEnd("/")
                }
            }
        }
    }
    return $null
}

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  KnowSphere 一键公网安全访问 (cpolar)" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

# 1. 检查 cpolar 可执行文件
$cpolarExe = $null
$cmd = Get-Command cpolar -ErrorAction SilentlyContinue
if ($cmd) {
    $cpolarExe = $cmd.Source
} elseif (Test-Path "D:\cpolar.exe") {
    $cpolarExe = "D:\cpolar.exe"
}
if (-not $cpolarExe) {
    throw "未找到 cpolar.exe，请确认已安装 cpolar 并加入 PATH。"
}

# 2. 安全门禁：禁止在 local 免密开发模式下直接暴露公网
$envMap = Read-DotEnvMap -Path $EnvFile
$activeProfile = if ($envMap["SPRING_PROFILES_ACTIVE"]) { $envMap["SPRING_PROFILES_ACTIVE"] } else { "local" }
$cookieSecure = if ($envMap["KNOWSPHERE_AUTH_COOKIE_SECURE"]) { $envMap["KNOWSPHERE_AUTH_COOKIE_SECURE"] } else { "false" }
$frontendPort = if ($envMap["KNOWSPHERE_FRONTEND_PORT"]) { [int]$envMap["KNOWSPHERE_FRONTEND_PORT"] } else { 3000 }

if (($activeProfile -eq "local" -or $activeProfile -eq "test") -and (-not $AllowUnsafeLocalProfile)) {
    throw "安全拦截：当前 .env 中 SPRING_PROFILES_ACTIVE=$activeProfile（开发态免密请求头未关闭），禁止暴露到公网！请先在 $EnvFile 中改为 SPRING_PROFILES_ACTIVE=prod 与 KNOWSPHERE_AUTH_COOKIE_SECURE=true。"
}
if (($cookieSecure -ne "true") -and (-not $AllowUnsafeLocalProfile)) {
    throw "安全拦截：当前 .env 中 KNOWSPHERE_AUTH_COOKIE_SECURE=$cookieSecure，公网暴露必须开启 Secure Cookie！请先在 $EnvFile 中改为 KNOWSPHERE_AUTH_COOKIE_SECURE=true。"
}
Write-Host "[PUBLIC] 安全检查通过: SPRING_PROFILES_ACTIVE=$activeProfile, COOKIE_SECURE=$cookieSecure, 仅暴露端口=$frontendPort" -ForegroundColor Green

# 3. 启动本地 KnowSphere (+ KnowledgeWeaver) 服务
if ($KsOnly) {
    & (Join-Path $PSScriptRoot "start-ks.ps1")
} else {
    & (Join-Path $PSScriptRoot "start-all.ps1") -NoPause
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. 启动或复用 cpolar 隧道（仅映射前端 3000 端口）
New-Item -ItemType Directory -Path $VarDir -Force | Out-Null

if ($RestartTunnel) {
    & (Join-Path $PSScriptRoot "stop-public.ps1")
}

$existingPid = $null
if (Test-Path $StateFile) {
    try {
        $prev = Get-Content $StateFile -Raw | ConvertFrom-Json
        if ($prev.pid -and (Get-Process -Id $prev.pid -ErrorAction SilentlyContinue)) {
            $existingPid = $prev.pid
        }
    } catch { }
}

if ($existingPid) {
    $publicUrl = Get-CpolarPublicUrl -LogPath $OutLog -AllowHttpFallback
    Write-Host ""
    Write-Host "[PUBLIC] cpolar 公网隧道已在运行 (PID=$existingPid)！" -ForegroundColor Yellow
    if ($publicUrl) {
        try { Set-Clipboard -Value $publicUrl } catch { }
        Set-Content -Path (Join-Path $VarDir "PUBLIC_URL.txt") -Value $publicUrl -Encoding UTF8
        Write-Host "  公网访问网址: $publicUrl  (已自动复制到剪贴板)" -ForegroundColor Green
        Write-Host "  网址记录文件: $(Join-Path $VarDir 'PUBLIC_URL.txt')"
    } else {
        Write-Host "  暂未解析到公网 URL，请查看日志或使用 -RestartTunnel 重启隧道: $OutLog" -ForegroundColor Yellow
    }
    if (-not $NoPause -and [Environment]::UserInteractive) {
        Write-Host ""
        Read-Host "按回车键关闭窗口（公网隧道会继续在后台运行）" | Out-Null
    }
    exit 0
}

Remove-Item -Path $OutLog, $ErrLog -Force -ErrorAction SilentlyContinue

$cpolarArgs = @("http", "-log=stdout")
if ($Region)    { $cpolarArgs += "-region=$Region" }
if ($Subdomain) { $cpolarArgs += "-subdomain=$Subdomain" }
$cpolarArgs += "127.0.0.1:$frontendPort"

Write-Host ""
Write-Host "[PUBLIC] 正在启动 cpolar 隧道 ($cpolarExe http -> 127.0.0.1:$frontendPort)..." -ForegroundColor Cyan
$proc = Start-Process -FilePath $cpolarExe `
    -ArgumentList $cpolarArgs `
    -WorkingDirectory $RepoRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $OutLog `
    -RedirectStandardError $ErrLog `
    -PassThru

$publicUrl = $null
$deadline = (Get-Date).AddSeconds($WaitTimeoutSeconds)
while ((Get-Date) -lt $deadline) {
    if ($proc.HasExited) {
        $outTail = Get-Content $OutLog -Tail 20 -ErrorAction SilentlyContinue
        $errTail = Get-Content $ErrLog -Tail 20 -ErrorAction SilentlyContinue
        throw "cpolar 隧道进程意外退出 (exit=$($proc.ExitCode))：`n$($outTail -join "`n")`n$($errTail -join "`n")"
    }
    $publicUrl = Get-CpolarPublicUrl -LogPath $OutLog
    if ($publicUrl) { break }
    Start-Sleep -Seconds 1
}
if (-not $publicUrl) {
    $publicUrl = Get-CpolarPublicUrl -LogPath $OutLog -AllowHttpFallback
}

if (-not $publicUrl) {
    throw "在 ${WaitTimeoutSeconds}s 内未能获取到 cpolar 公网网址，请检查日志: $OutLog 与 $ErrLog"
}

$state = [ordered]@{
    started_at  = (Get-Date).ToString("o")
    pid         = $proc.Id
    local_port  = $frontendPort
    public_url  = $publicUrl
    log_out     = $OutLog
    log_err     = $ErrLog
}
$state | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8

# 5. 等待隧道在本地路由表就绪并探测公网网址可达性
$probeStatus = "未探测"
Start-Sleep -Seconds 2
for ($attempt = 1; $attempt -le 5; $attempt++) {
    try {
        $probe = Invoke-WebRequest -Uri "$publicUrl/" -UseBasicParsing -TimeoutSec 10
        if ($probe.StatusCode -eq 200) {
            $probeStatus = "HTTP 200 OK"
            break
        }
        $probeStatus = "HTTP $($probe.StatusCode)"
    } catch {
        $probeStatus = "等待隧道路由就绪中（可稍等 3 秒刷新浏览器）"
    }
    Start-Sleep -Seconds 2
}

$urlFile = Join-Path $VarDir "PUBLIC_URL.txt"
Set-Content -Path $urlFile -Value $publicUrl -Encoding UTF8
$copiedNote = ""
try {
    Set-Clipboard -Value $publicUrl
    $copiedNote = "（已自动复制到剪贴板，直接 Ctrl+V 粘贴）"
} catch { }

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  KnowSphere 公网访问已就绪！" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  公网 HTTPS 网址: $publicUrl  $copiedNote" -ForegroundColor Green
Write-Host "  网址记录文件:    $urlFile"
Write-Host "  公网探测结果:    $probeStatus"
Write-Host "  本机访问网址:    http://127.0.0.1:$frontendPort/"
Write-Host "  安全模式:        SPRING_PROFILES_ACTIVE=$activeProfile, COOKIE_SECURE=$cookieSecure"
Write-Host "  隧道进程 PID:    $($proc.Id)"
Write-Host "  隧道日志:        $OutLog"
Write-Host "  关闭公网命令:    D:\agent\KnowSphere\scripts\stop-public.ps1"
Write-Host ""
if (-not $NoPause -and [Environment]::UserInteractive) {
    Read-Host "按回车键关闭窗口（公网隧道会继续在后台运行）" | Out-Null
}
