<#
.SYNOPSIS
  Hit every demo endpoint through the public URL and hold the SSE stream open for 20 s.
  Prints PASS / FAIL / WARN per line with latency. Read-only: changes no demo state.

.EXAMPLE
  .\scripts\demo\health.ps1                          # public URL from data/demo/public-url.txt
  .\scripts\demo\health.ps1 -BaseUrl http://localhost:3000
  .\scripts\demo\health.ps1 -CheckId chk_abc -SseSeconds 30

.NOTES
  SSE through a Cloudflare QUICK tunnel is expected to FAIL (Quick Tunnels do not support
  Server-Sent Events). That is fine as long as the board runs on the laptop at localhost.
  The script then also tests SSE on localhost, which MUST pass.
#>
param(
  [string]$BaseUrl,
  [int]$Port = 3000,
  [string]$CheckId,
  [int]$SseSeconds = 20
)

. "$PSScriptRoot\_common.ps1"
Add-Type -AssemblyName System.Net.Http

$base = Resolve-BaseUrl -BaseUrl $BaseUrl -Port $Port
$script:baseUrlResolved = $base
$local = "http://localhost:$Port"
$isQuickTunnel = $base -match 'trycloudflare\.com'
$script:fails = 0
$script:lat = @()

Write-Host "== health: $base ==" -ForegroundColor Cyan

function Test-Get {
  param([string]$Label, [string]$Path, [int[]]$Expect = @(200), [hashtable]$Headers = @{}, [string]$Root = '', [string]$Hint = '')
  if (-not $Root) { $Root = $script:baseUrlResolved }
  $r = Invoke-TimedGet -Url ($Root + $Path) -Headers $Headers
  $script:lat += $r.Ms
  $detail = "{0,-34} {1} {2,5} ms" -f $Label, $r.Status, $r.Ms
  if ($Expect -contains $r.Status) { Write-Status PASS $detail }
  else {
    $script:fails++
    $extra = ''
    if ($r.Error) { $extra = " ($($r.Error))" }
    if ($Hint) { $extra += "  -> $Hint" }
    Write-Status FAIL ($detail + " expected $($Expect -join '/')" + $extra)
  }
  return $r
}

# ---- pages
[void](Test-Get 'GET /' '/')
[void](Test-Get 'GET /join?slot=a' '/join?slot=a' -Hint 'join page missing (frontend)')
[void](Test-Get 'GET /join?slot=b' '/join?slot=b' -Hint 'join page missing (frontend)')
[void](Test-Get 'GET /admin' '/admin' -Hint 'admin page missing (frontend)')

# ---- API
[void](Test-Get 'GET /api/admin/state (no secret)' '/api/admin/state' -Expect @(401))
$secret = Get-AdminSecret
$latest = $null
if ($secret) {
  $st = Test-Get 'GET /api/admin/state (secret)' '/api/admin/state' -Headers @{ 'x-admin-secret' = $secret }
  if ($st.Status -eq 200) {
    try {
      $j = $st.Body | ConvertFrom-Json
      $latest = $j.latestCheckId
      $names = ($j.judges | ForEach-Object { "$($_.slot)=$($_.name)$(if ($_.joined) { ' (joined)' } else { '' })" }) -join ', '
      Write-Status INFO "demoMode=$($j.demoMode) latestCheck=$latest judges: $names"
    } catch { Write-Status WARN 'admin state body is not JSON' }
  }
} else {
  Write-Status WARN 'ADMIN_SECRET not found in .env.local or env: skipped the authorized admin check'
}
$secret = $null
# A well-formed unknown token: proves the judge waiting-room poll route is reachable.
[void](Test-Get 'GET /api/join/<unknown token>' '/api/join/health_check_unknown_token_000' -Expect @(404))

if (-not $CheckId) { $CheckId = $latest }
if (-not $CheckId) {
  # Fresh seed or right after /admin reset: no check has events yet, so the snapshot route
  # answers 404 by design. Not a failure; the SSE checks below still use the seeded check.
  $CheckId = 'chk_seed_bg'
  Write-Status INFO 'no latest check (fresh reset, or admin state unavailable above): skipped GET /api/checks/<id>'
} else {
  [void](Test-Get "GET /api/checks/$CheckId" "/api/checks/$CheckId")
}

# ---- SSE: hold the stream open and time every line
function Test-Sse {
  param([string]$Base, [string]$Label, [bool]$Required)
  $url = "$Base/api/checks/$CheckId/stream"
  $client = New-Object System.Net.Http.HttpClient
  $client.Timeout = [TimeSpan]::FromSeconds($SseSeconds + 15)
  $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, $url)
  $req.Headers.Accept.ParseAdd('text/event-stream')
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $events = 0; $pings = 0; $firstByteMs = -1; $firstPingMs = -1; $err = $null; $ctype = ''
  try {
    $resp = $client.SendAsync($req, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
    $status = [int]$resp.StatusCode
    $ctype = "$($resp.Content.Headers.ContentType)"
    if ($status -ne 200) { throw "HTTP $status" }
    $reader = New-Object IO.StreamReader($resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
    while ($true) {
      $left = ($SseSeconds * 1000) - $sw.ElapsedMilliseconds
      if ($left -le 0) { break }
      $task = $reader.ReadLineAsync()
      if (-not $task.Wait([int]$left)) { break }
      $line = $task.Result
      if ($null -eq $line) { $err = 'stream closed by server'; break }
      if ($firstByteMs -lt 0) { $firstByteMs = $sw.ElapsedMilliseconds }
      if ($line.StartsWith('data:')) { $events++ }
      elseif ($line.StartsWith(':')) { $pings++; if ($firstPingMs -lt 0) { $firstPingMs = $sw.ElapsedMilliseconds } }
    }
  } catch {
    $err = $_.Exception.Message
    if ($_.Exception.InnerException) { $err += ' / ' + $_.Exception.InnerException.Message }
  } finally {
    $client.Dispose()
  }
  $held = [int]$sw.Elapsed.TotalSeconds
  $summary = "{0,-34} held {1}s, {2} events, {3} heartbeats, first ping at {4} ms" -f $Label, $held, $events, $pings, $firstPingMs
  $ok = (-not $err) -and $pings -ge 1 -and $ctype -like 'text/event-stream*'
  if ($ok) {
    Write-Status PASS $summary
    if ($events -eq 0) { Write-Status WARN "  no stored events for $CheckId yet (start a check, then re-run to see events flow)" }
    if ($firstPingMs -gt 17000) { Write-Status WARN '  first heartbeat later than 17 s: something may be buffering' }
  } else {
    if ($err) { $summary += " error: $err" }
    if ($Required) { $script:fails++; Write-Status FAIL $summary }
    else { Write-Status WARN ($summary + '  (expected on a quick tunnel; keep the board on localhost)') }
  }
}

Write-Host "Holding SSE for $SseSeconds s (heartbeat every 15 s)..."
if ($base -ne $local) {
  Test-Sse -Base $base -Label 'SSE via public URL' -Required (-not $isQuickTunnel)
}
Test-Sse -Base $local -Label 'SSE via localhost (board)' -Required $true

# ---- summary
if ($script:lat.Count -gt 0) {
  $m = $script:lat | Measure-Object -Average -Maximum
  Write-Status INFO ("HTTP latency avg {0:N0} ms, max {1} ms over {2} requests" -f $m.Average, $m.Maximum, $m.Count)
}
if ($script:fails -gt 0) { Write-Status FAIL "$($script:fails) check(s) failed"; exit 1 }
Write-Status PASS 'all required checks passed'
