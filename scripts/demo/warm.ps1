<#
.SYNOPSIS
  Warm the LLM cache for the rehearsed demo inputs with the judges' names
  (wraps `npm run llm:warm -- --judge-a <name> --judge-b <name>`).

.EXAMPLE
  .\scripts\demo\warm.ps1 -JudgeA "Sam" -JudgeB "Priya"
  .\scripts\demo\warm.ps1 -FromServer          # use the names judges typed at /join (server running)
  .\scripts\demo\warm.ps1                      # default seeded names

.NOTES
  Needs OPENROUTER_API_KEY in .env.local and internet. Writes llm_cache rows into
  data/app.db (or DATABASE_PATH); seed and /admin reset keep that cache. Never commit the DB.
  Names must match exactly what the judges type at /join, or the brief/intro keys miss
  (DEMO_MODE then serves the fixture instead of the warmed output).
#>
param(
  [string]$JudgeA,
  [string]$JudgeB,
  [switch]$FromServer,
  [string]$BaseUrl,
  [int]$Port = 3000
)

. "$PSScriptRoot\_common.ps1"
Set-Location $script:RepoRoot

# Count ok calls and the total. Uses warm-cli's summary line "[llm:warm] N/M ok, ..." and
# falls back to counting the per-call lines if the summary is missing.
function Get-WarmCount {
  param([object[]]$Lines)
  $summary = @($Lines | Where-Object { "$_" -match '^\[llm:warm\] \d+/\d+ ok' } | Select-Object -Last 1)
  if ($summary.Count -eq 1 -and "$($summary[0])" -match '^\[llm:warm\] (\d+)/(\d+) ok') {
    return @{ Ok = [int]$Matches[1]; Total = [int]$Matches[2] }
  }
  $ok = @($Lines | Where-Object { "$_" -match '^\[llm:warm\] .+: ok' }).Count
  $all = @($Lines | Where-Object { "$_" -match '^\[llm:warm\] .+: (ok|error)' }).Count
  return @{ Ok = $ok; Total = $all }
}

if ($FromServer) {
  $secret = Get-AdminSecret
  if (-not $secret) { Write-Status FAIL 'ADMIN_SECRET not found (.env.local)'; exit 1 }
  $r = Invoke-TimedGet -Url "http://localhost:$Port/api/admin/state" -Headers @{ 'x-admin-secret' = $secret }
  $secret = $null
  if ($r.Status -ne 200) { Write-Status FAIL "admin state returned $($r.Status); is the server running?"; exit 1 }
  $state = $r.Body | ConvertFrom-Json
  foreach ($j in $state.judges) {
    if (-not $j.joined) { Write-Status WARN "Judge $($j.slot) has not joined yet; using '$($j.name)'" }
    if ($j.slot -eq 'A' -and -not $JudgeA) { $JudgeA = $j.name }
    if ($j.slot -eq 'B' -and -not $JudgeB) { $JudgeB = $j.name }
  }
}

if (-not (Get-EnvFileValue 'OPENROUTER_API_KEY') -and -not $env:OPENROUTER_API_KEY) {
  Write-Status FAIL 'OPENROUTER_API_KEY not set in .env.local: cannot warm (DEMO_MODE will use fixtures)'
  exit 1
}

$npmArgs = @('run', 'llm:warm', '--')
foreach ($pair in @(@('--judge-a', $JudgeA), @('--judge-b', $JudgeB))) {
  $name = $pair[1]
  if (-not $name) { continue }
  $name = $name.Trim()
  if ($name.Length -gt 40) { Write-Status FAIL "name '$name' is longer than 40 characters (JOIN_NAME_MAX)"; exit 1 }
  if ($name -match '["`$%^&|<>]') { Write-Status FAIL "name '$name' has characters the shell would mangle; use letters and spaces"; exit 1 }
  $npmArgs += @($pair[0], "`"$name`"")
}
$shownA = if ($JudgeA) { $JudgeA } else { '(default)' }
$shownB = if ($JudgeB) { $JudgeB } else { '(default)' }
Write-Host "Warming LLM cache: Judge A = $shownA, Judge B = $shownB"

$env:DEMO_MODE = '0'
$sw = [Diagnostics.Stopwatch]::StartNew()
# stdout only (warm-cli prints its per-call results there); errors still show on the console.
& npm @npmArgs | Tee-Object -Variable warmLines | Out-Host
$code = $LASTEXITCODE
$counts = Get-WarmCount -Lines $warmLines
$okCount = $counts.Ok
$total = $counts.Total
Write-Host ("{0} ok of {1} calls (demo DB today: 31 = 12 Lumen + 19 managers)" -f $okCount, $total)
if ($code -ne 0) { Write-Status FAIL ("llm:warm failed (exit $code) after {0:N0} s; see the lines above" -f $sw.Elapsed.TotalSeconds); exit $code }
if ($total -eq 0) { Write-Status WARN 'llm:warm reported no calls: check the lines above' }
elseif ($okCount -lt $total) { Write-Status WARN "only $okCount of $total ok: some steps will fall back to (demo)" }
Write-Status PASS ("cache warmed in {0:N0} s" -f $sw.Elapsed.TotalSeconds)
