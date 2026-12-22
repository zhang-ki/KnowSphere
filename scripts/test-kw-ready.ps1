& {
    . (Join-Path $PSScriptRoot "wait-kw-ready.ps1")
    function Start-Sleep { param($Seconds) if (!$replies.Count) { throw "unexpected retry" } }
    function Invoke-RestMethod {
        param($Uri, $TimeoutSec, $ErrorAction)
        if ($Uri -ne 'http://127.0.0.1:18082/readyz') { throw 'wrong port' }
        $reply = $replies.Dequeue()
        if ($reply -eq 'offline') { throw '503' }
        return $reply
    }
    $replies = [Collections.Queue]::new()
    foreach ($reply in @(@{status='ready';can_answer=$false}, @{status='degraded';can_answer=$true},
                         @{status='ready';can_answer='false'}, 'offline')) {
        $replies.Enqueue($reply)
        if (Wait-KwAnswerReady -ApiPort 18082 -TimeoutSeconds 0) { throw 'false ready' }
    }
    $replies.Enqueue('offline')
    $replies.Enqueue(@{status='degraded';can_answer=$false})
    $replies.Enqueue(@{status='ready';can_answer=$true})
    if (!(Wait-KwAnswerReady -ApiPort 18082 -TimeoutSeconds 2) -or $replies.Count) { throw 'retry failed' }
    Write-Host 'KW readiness tests passed'
}
