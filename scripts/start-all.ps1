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
    [switch]$WithLocalChatModel,
    [switch]$NoLocalModels,
    [switch]$NoPause,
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
if ($NoKwUi)             { $kwParams["NoUi"] = $true }
if ($WithLocalChatModel) { $kwParams["WithLocalChatModel"] = $true }
if ($NoLocalModels)      { $kwParams["NoLocalModels"] = $true }
if ($CorpusId)      { $kwParams["CorpusId"] = $CorpusId }
if ($AllowedRoots)  { $kwParams["AllowedRoots"] = $AllowedRoots }

& $kwStart @kwParams
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$ksEnvFile = Join-Path $KnowSphereDir ".env"
$frontendPort = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_FRONTEND_PORT" -DefaultValue "3000"
$backendPort  = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_BACKEND_PORT" -DefaultValue "8080"
$rmqMgmtPort  = Read-PortFromDotEnv -Path $ksEnvFile -Key "KNOWSPHERE_RABBITMQ_MGMT_PORT" -DefaultValue "15672"

Write-Host ""
. (Join-Path $PSScriptRoot "wait-kw-ready.ps1")
$answerReady = Wait-KwAnswerReady -ApiPort $ApiPort
if ($answerReady) {
    Write-Host "=== 全部服务已就绪 ===" -ForegroundColor Green
} else {
    Write-Warning "服务已启动，但知识问答尚未就绪。请检查下方 /readyz 的 status 和 can_answer。"
}
$summaryLines = @(
    "KnowSphere Web:       http://127.0.0.1:$frontendPort/",
    "KnowSphere Backend:   http://127.0.0.1:$backendPort/actuator/health",
    "RabbitMQ Management:  http://127.0.0.1:$rmqMgmtPort/",
    "KnowledgeWeaver API:  http://127.0.0.1:$ApiPort/readyz  (/healthz)"
)
if (-not $NoKwUi) {
    $summaryLines += "KnowledgeWeaver UI:   http://127.0.0.1:$UiPort/"
}
$summaryLines += "启动清单与排障说明:   $(Join-Path $PSScriptRoot 'README.md')"
foreach ($line in $summaryLines) {
    Write-Host "  $line"
}

$varDir = Join-Path $KnowSphereDir "var"
New-Item -ItemType Directory -Path $varDir -Force | Out-Null
$urlsFile = Join-Path $varDir "LOCAL_URLS.txt"
Set-Content -Path $urlsFile -Value ($summaryLines -join "`r`n") -Encoding UTF8
Write-Host "  网址已保存至:         $urlsFile"
Write-Host ""
if (-not $answerReady) { exit 1 }
if (-not $NoPause -and [Environment]::UserInteractive) {
    Read-Host "按回车键关闭窗口（全部服务会继续在后台运行）" | Out-Null
}
