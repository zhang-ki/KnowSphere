function Wait-KwAnswerReady {
    param([int]$ApiPort, [int]$TimeoutSeconds = 90)
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        try {
            $state = Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/readyz" -TimeoutSec 3 -ErrorAction Stop
            if ($state.status -eq 'ready' -and $true.Equals($state.can_answer)) { return $true }
        } catch {
            # Connection refused and HTTP 503 are transient during cold start.
        }
        if ($timer.Elapsed.TotalSeconds -ge $TimeoutSeconds) { return $false }
        Write-Host "正在等待知识问答服务就绪…" -ForegroundColor Yellow
        Start-Sleep -Seconds 2
    } while ($timer.Elapsed.TotalSeconds -lt $TimeoutSeconds)
    return $false
}
