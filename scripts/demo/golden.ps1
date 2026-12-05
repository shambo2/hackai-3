<#
.SYNOPSIS
  Golden run: save a good rehearsal and replay it later. The file survives /admin reset and
  npm run seed, and replay needs no restart.

.EXAMPLE
  .\scripts\demo\golden.ps1 -Save                 # saves the active check (latestCheckId)
  .\scripts\demo\golden.ps1 -Save -CheckId chk_x
  .\scripts\demo\golden.ps1 -Restore              # replays the golden run into a new check (speed 1)
  .\scripts\demo\golden.ps1 -Restore -Speed 2
  .\scripts\demo\golden.ps1 -Info

.NOTES
  Talks to the server on localhost (port from data/demo/pids.json, else -Port, default 3000)
  with the x-admin-secret header from .env.local (never printed).
  Server side: POST /api/admin/golden/save writes data/demo/golden.json (or DEMO_GOLDEN_PATH);
  POST /api/admin/replay { source: "golden" } replays it. The file holds events only, no tokens.
#>
param(
  [switch]$Save,
  [switch]$Restore,
  [switch]$Info,
  [string]$CheckId,
  [double]$Speed = 1,
  [int]$Port = 0
)

. "$PSScriptRoot\_common.ps1"
Set-Location $script:RepoRoot

if ($Port -le 0) {
  $p = Read-Pids
  if ($p -and $p.port) { $Port = [int]$p.port } else { $Port = 3000 }
}
$local = "http://localhost:$Port"

function Get-GoldenFile {
  $gp = $env:DEMO_GOLDEN_PATH
  if (-not $gp) { $gp = Get-EnvFileValue 'DEMO_GOLDEN_PATH' }
  if (-not $gp) { $gp = 'data/demo/golden.json' }
  return [IO.Path]::GetFullPath((Join-Path $script:RepoRoot $gp))
}

function Get-Secret {
  $s = Get-AdminSecret
  if (-not $s) { Write-Status FAIL 'ADMIN_SECRET not found in .env.local'; exit 1 }
  return $s
}

if ($Info) {
  $f = Get-GoldenFile
  if (-not (Test-Path $f)) { Write-Host 'none saved'; exit 0 }
  try {
    $g = Get-Content -Raw -LiteralPath $f | ConvertFrom-Json
    Write-Host "file:          $f"
    Write-Host "sourceCheckId: $($g.sourceCheckId)"
    Write-Host "savedAt:       $($g.savedAt)"
    Write-Host "events:        $(@($g.events).Count)"
  } catch { Write-Status FAIL "golden file is not valid JSON: $f (save it again)"; exit 1 }
  exit 0
}

if ($Save) {
  $secret = Get-Secret
  if (-not $CheckId) {
    $st = Invoke-AdminRequest -Method GET -Url "$local/api/admin/state" -Secret $secret
    if ($st.Status -ne 200) { Write-Status FAIL "admin state returned $($st.Status) on $local; is the server running?"; exit 1 }
    $CheckId = ($st.Body | ConvertFrom-Json).latestCheckId
    if (-not $CheckId) { Write-Status FAIL 'no active check to save (run the demo first, or pass -CheckId)'; exit 1 }
  }
  $r = Invoke-AdminRequest -Method POST -Url "$local/api/admin/golden/save" -Secret $secret -Body (@{ checkId = $CheckId } | ConvertTo-Json -Compress)
  $secret = $null
  if ($r.Status -ne 200) { Write-Status FAIL "golden save returned $($r.Status): $($r.Body)"; exit 1 }
  $j = $r.Body | ConvertFrom-Json
  Write-Status PASS ("saved golden run from {0}: {1} events, {2:N1} s at speed 1 ({3})" -f $j.checkId, $j.eventCount, ($j.durationMs / 1000), $j.savedAt)
  exit 0
}

if ($Restore) {
  $secret = Get-Secret
  $body = @{ source = 'golden'; speed = $Speed } | ConvertTo-Json -Compress
  $r = Invoke-AdminRequest -Method POST -Url "$local/api/admin/replay" -Secret $secret -Body $body
  $secret = $null
  if ($r.Status -ne 200) {
    $hint = ''
    if ($r.Status -eq 404) { $hint = ' (nothing saved: run -Save after a good rehearsal)' }
    Write-Status FAIL "replay returned $($r.Status)$hint $($r.Body)"; exit 1
  }
  $j = $r.Body | ConvertFrom-Json
  Write-Status PASS ("replaying {0} events over {1:N1} s" -f $j.eventCount, ($j.durationMs / 1000))
  Write-Host "Open: $local/check/$($j.checkId)"
  exit 0
}

Write-Host 'Use -Save, -Restore or -Info. See: Get-Help .\scripts\demo\golden.ps1'
