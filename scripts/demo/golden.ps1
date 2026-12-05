<#
.SYNOPSIS
  Keep a copy of a good rehearsal run so /admin replay still works after a reset.

  /admin reset (and npm run seed) DROP every table, including the event log, so a
  rehearsed run cannot be replayed after a reset. This script saves the whole SQLite DB
  after a good rehearsal and restores it in about 10 s when everything else has failed.

.EXAMPLE
  .\scripts\demo\golden.ps1 -Save            # right after a clean rehearsal run (server may be running)
  .\scripts\demo\golden.ps1 -Restore         # stops the server, restores, restarts (no rebuild)
  .\scripts\demo\golden.ps1 -Info            # show the saved run's check id

.NOTES
  The golden DB holds rehearsal judge tokens and the warmed LLM cache. It lives in
  data/demo (gitignored). Never commit it.
#>
param(
  [switch]$Save,
  [switch]$Restore,
  [switch]$Info
)

. "$PSScriptRoot\_common.ps1"
Set-Location $script:RepoRoot
Initialize-DemoDir

$dbRel = $env:DATABASE_PATH
if (-not $dbRel) { $dbRel = Get-EnvFileValue 'DATABASE_PATH' }
if (-not $dbRel) { $dbRel = 'data/app.db' }
$db = [IO.Path]::GetFullPath((Join-Path $script:RepoRoot $dbRel))
$golden = Join-Path $script:DemoDir 'golden.db'
$goldenInfo = Join-Path $script:DemoDir 'golden.txt'

if ($Save) {
  if (-not (Test-Path $db)) { Write-Status FAIL "no database at $db"; exit 1 }
  # SQLite online backup: safe while the server holds the DB open (WAL).
  $out = & node (Join-Path $PSScriptRoot 'golden-save.cjs') $db $golden
  if ($LASTEXITCODE -ne 0) { Write-Status FAIL 'backup failed'; exit 1 }
  $checkId = "$out".Trim()
  Set-Content -LiteralPath $goldenInfo -Value ("checkId=$checkId`r`nsavedAt=" + (Get-Date).ToString('o')) -Encoding ascii
  Write-Status PASS "saved $golden (newest check: $checkId)"
  Write-Host "To replay later: .\scripts\demo\golden.ps1 -Restore, then /admin -> Replay -> check id $checkId"
  exit 0
}

if ($Info) {
  if (Test-Path $goldenInfo) { Get-Content -LiteralPath $goldenInfo } else { Write-Status WARN 'no golden run saved' }
  exit 0
}

if ($Restore) {
  if (-not (Test-Path $golden)) { Write-Status FAIL 'no golden DB saved (run -Save after a good rehearsal)'; exit 1 }
  $p = Read-Pids
  $port = 3000
  if ($p -and $p.port) { $port = [int]$p.port }
  $wasRunning = $false
  if ($p -and $p.server -and (Get-Process -Id $p.server -ErrorAction SilentlyContinue)) {
    $wasRunning = $true
    Stop-Process -Id $p.server -Force
    Start-Sleep -Milliseconds 800
  }
  foreach ($suffix in @('', '-wal', '-shm')) {
    $f = "$db$suffix"
    if (Test-Path $f) { Remove-Item -LiteralPath $f -Force }
  }
  Copy-Item -LiteralPath $golden -Destination $db -Force
  Write-Status PASS "restored $db from the golden run"
  if ($wasRunning) {
    # Restart only the server, same env as start-demo (tunnel keeps running, same URL).
    $nextBin = Join-Path $script:RepoRoot 'node_modules\next\dist\bin\next'
    $env:NODE_ENV = 'production'
    if ($p.demoMode) { $env:DEMO_MODE = "$($p.demoMode)" }
    if ($p.publicUrl) { $env:PUBLIC_BASE_URL = "$($p.publicUrl)" }
    $nextArgs = @("`"$nextBin`"", 'start', '-p', "$port")
    if ($p.mode -eq 'lan') { $nextArgs += @('-H', '0.0.0.0') }
    $sp = Start-Process -FilePath (Get-Command node).Source -ArgumentList $nextArgs -WindowStyle Hidden -PassThru `
      -RedirectStandardOutput (Join-Path $script:DemoDir 'server.out.log') -RedirectStandardError (Join-Path $script:DemoDir 'server.err.log') `
      -WorkingDirectory $script:RepoRoot
    $p.server = $sp.Id
    $p | ConvertTo-Json | Set-Content -LiteralPath $script:PidFile -Encoding ascii
    if (Wait-HttpUp -Url "http://localhost:$port/" -TimeoutSec 60) { Write-Status PASS "server back on port $port (pid $($sp.Id))" }
    else { Write-Status FAIL 'server did not come back; see data\demo\server.err.log'; exit 1 }
  }
  if (Test-Path $goldenInfo) { Get-Content -LiteralPath $goldenInfo }
  Write-Host 'Now: /admin -> Replay -> the check id above (speed 1, or 2 to save time).'
  exit 0
}

Write-Host 'Use -Save, -Restore or -Info. See: Get-Help .\scripts\demo\golden.ps1'
