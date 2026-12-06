<#
.SYNOPSIS
  Start the demo: check env, seed, build, `next start`, tunnel, QR codes, print URLs.

.EXAMPLE
  .\scripts\demo\start-demo.ps1                       # quick tunnel, DEMO_MODE off
  .\scripts\demo\start-demo.ps1 -DemoMode on          # cached LLM output only (bad venue internet)
  .\scripts\demo\start-demo.ps1 -Tunnel lan           # hotspot fallback: judges use the laptop's LAN IP
  .\scripts\demo\start-demo.ps1 -Tunnel none -SkipBuild

.NOTES
  Production mode only (`next build` + `next start`), never `next dev`.
  The board must be opened on the laptop at http://localhost:<port>: Cloudflare Quick Tunnels
  do not carry Server-Sent Events. Judges' phone pages poll, so they work through the tunnel.
  Stop everything with .\scripts\demo\stop-demo.ps1
#>
param(
  [ValidateSet('quick', 'lan', 'none')] [string]$Tunnel = 'quick',
  [ValidateSet('on', 'off')] [string]$DemoMode = 'off',
  [int]$Port = 3000,
  [switch]$SkipBuild,
  [switch]$SkipSeed,
  [ValidateSet('auto', 'http2', 'quic')] [string]$TunnelProtocol = 'auto'
)

. "$PSScriptRoot\_common.ps1"
Set-Location $script:RepoRoot
Initialize-DemoDir

Write-Host '== Demo start ==' -ForegroundColor Cyan

# ---- 1. prerequisites
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Status FAIL 'node not found on PATH'; exit 1 }
Write-Status PASS ("node " + (& node -v))

$nextBin = Join-Path $script:RepoRoot 'node_modules\next\dist\bin\next'
if (-not (Test-Path $nextBin)) { Write-Status FAIL 'node_modules missing: run npm ci first'; exit 1 }

$cloudflared = $null
if ($Tunnel -eq 'quick') {
  $cloudflared = Find-Cloudflared
  if (-not $cloudflared) {
    Write-Status FAIL 'cloudflared not found'
    Write-Host $script:CloudflaredInstallHint -ForegroundColor Yellow
    exit 1
  }
  Write-Status PASS "cloudflared at $cloudflared"
}

# ---- 2. .env.local / ADMIN_SECRET (never printed)
if (-not (Test-Path $script:EnvFile)) {
  Write-Status WARN '.env.local not found (copy .env.example to .env.local and fill it in)'
}
$fileSecret = Get-EnvFileValue 'ADMIN_SECRET'
if ($fileSecret) {
  if ($fileSecret.Length -lt 16) { Write-Status WARN 'ADMIN_SECRET in .env.local is shorter than 16 characters' }
  else { Write-Status PASS 'ADMIN_SECRET set in .env.local (value hidden)' }
} elseif ($env:ADMIN_SECRET) {
  Write-Status WARN 'ADMIN_SECRET not in .env.local; using the one from this shell (value hidden)'
} else {
  Write-Status FAIL 'ADMIN_SECRET missing: add ADMIN_SECRET=<long random string> to .env.local. /admin will not work without it.'
  exit 1
}
$fileSecret = $null

if ($DemoMode -eq 'on') { $env:DEMO_MODE = '1' } else { $env:DEMO_MODE = '0' }
Write-Status INFO "DEMO_MODE=$($env:DEMO_MODE) (on = cached/fixture LLM output only; toggle live at /admin)"
if ($DemoMode -eq 'off' -and -not (Get-EnvFileValue 'OPENROUTER_API_KEY') -and -not $env:OPENROUTER_API_KEY) {
  Write-Status WARN 'OPENROUTER_API_KEY not set: live LLM calls will fail. Consider -DemoMode on.'
}

# ---- 3. stop a previous run (frees the port and the DB)
Stop-DemoProcesses
$busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($busy) {
  $owner = ($busy | Select-Object -First 1).OwningProcess
  Write-Status FAIL "port $Port is already in use by pid $owner. Stop it (Stop-Process -Id $owner) or pass -Port."
  exit 1
}

# ---- 4. seed + build
if (-not $SkipSeed) {
  Write-Host 'Seeding the database (npm run seed)...'
  & npm run seed | Out-Host
  if ($LASTEXITCODE -ne 0) { Write-Status FAIL 'npm run seed failed'; exit 1 }
  Write-Status PASS 'seeded (LLM cache kept)'
}
if (-not $SkipBuild) {
  Write-Host 'Building (npm run build), about a minute...'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  & npm run build | Out-Host
  if ($LASTEXITCODE -ne 0) { Write-Status FAIL 'npm run build failed'; exit 1 }
  Write-Status PASS ("build done in {0:N0} s" -f $sw.Elapsed.TotalSeconds)
} elseif (-not (Test-Path (Join-Path $script:RepoRoot '.next\BUILD_ID'))) {
  Write-Status FAIL 'no production build found (.next/BUILD_ID); run without -SkipBuild'
  exit 1
}

# ---- 5. tunnel first, so the server starts with PUBLIC_BASE_URL set
$publicUrl = "http://localhost:$Port"
$tunnelPid = $null
if ($Tunnel -eq 'quick') {
  $tOut = Join-Path $script:DemoDir 'tunnel.out.log'
  $tErr = Join-Path $script:DemoDir 'tunnel.err.log'
  foreach ($f in @($tOut, $tErr)) { if (Test-Path $f) { Remove-Item -LiteralPath $f -Force } }
  $cfArgs = @('tunnel', '--no-autoupdate')
  if ($TunnelProtocol -ne 'auto') { $cfArgs += @('--protocol', $TunnelProtocol) }
  $cfArgs += @('--url', "http://localhost:$Port")
  # Cloudflare sometimes refuses a new quick tunnel (429 "Tunnelstore request failed"); a
  # retry a few seconds later usually works, so try up to 3 times before giving up.
  $found = $null
  $tries = 3
  for ($try = 1; $try -le $tries -and -not $found; $try++) {
    if ($try -gt 1) {
      $wait = 5 * $try
      Write-Status WARN "no tunnel URL on try $($try - 1) of $tries; retrying in $wait s"
      Start-Sleep -Seconds $wait
    }
    foreach ($f in @($tOut, $tErr)) { if (Test-Path $f) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue } }
    $tp = Start-Process -FilePath $cloudflared -ArgumentList $cfArgs -WindowStyle Hidden -PassThru `
      -RedirectStandardOutput $tOut -RedirectStandardError $tErr
    $tunnelPid = $tp.Id
    Write-Host "Waiting for the quick tunnel URL (up to 40 s, try $try of $tries)..."
    $deadline = (Get-Date).AddSeconds(40)
    while (-not $found -and (Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 500
      foreach ($f in @($tErr, $tOut)) {
        if (Test-Path $f) {
          $txt = Get-Content -Raw -LiteralPath $f -ErrorAction SilentlyContinue
          if ($txt) {
            $m = [regex]::Match($txt, 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com')
            if ($m.Success) { $found = $m.Value }
          }
        }
      }
      if ($tp.HasExited) { break }
    }
    if (-not $found -and -not $tp.HasExited) { Stop-Process -Id $tp.Id -Force -ErrorAction SilentlyContinue }
  }
  if (-not $found) {
    Write-Status FAIL "no trycloudflare URL after $tries tries. See $tErr. Fallback: .\scripts\demo\start-demo.ps1 -Tunnel lan -SkipBuild -SkipSeed"
    exit 1
  }
  $publicUrl = $found
  Write-Status PASS "tunnel $publicUrl (pid $tunnelPid)"
} elseif ($Tunnel -eq 'lan') {
  $ip = Get-LanIp
  if (-not $ip) { Write-Status FAIL 'no LAN IPv4 found: connect to the hotspot first'; exit 1 }
  $publicUrl = "http://${ip}:$Port"
  Write-Status INFO "LAN mode: phones must be on the same network (hotspot). Allow node in Windows Firewall if asked."
}
$env:PUBLIC_BASE_URL = $publicUrl
Set-Content -LiteralPath $script:UrlFile -Value $publicUrl -Encoding ascii

# ---- 6. next start (production)
$sOut = Join-Path $script:DemoDir 'server.out.log'
$sErr = Join-Path $script:DemoDir 'server.err.log'
$env:NODE_ENV = 'production'
$nextArgs = @("`"$nextBin`"", 'start', '-p', "$Port")
if ($Tunnel -eq 'lan') { $nextArgs += @('-H', '0.0.0.0') }
$sp = Start-Process -FilePath $node.Source -ArgumentList $nextArgs -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $sOut -RedirectStandardError $sErr -WorkingDirectory $script:RepoRoot
@{ server = $sp.Id; tunnel = $tunnelPid; port = $Port; mode = $Tunnel; demoMode = $env:DEMO_MODE; publicUrl = $publicUrl; startedAt = (Get-Date).ToString('o') } |
  ConvertTo-Json | Set-Content -LiteralPath $script:PidFile -Encoding ascii

if (-not (Wait-HttpUp -Url "http://localhost:$Port/" -TimeoutSec 60)) {
  Write-Status FAIL "server did not answer on port $Port within 60 s. See $sErr"
  exit 1
}
Write-Status PASS "next start on port $Port (pid $($sp.Id)); logs in data\demo\server.*.log"

# ---- 7. QR codes for the judge links
& node (Join-Path $PSScriptRoot 'qr.mjs') $publicUrl $script:QrDir | Out-Host
if ($LASTEXITCODE -ne 0) { Write-Status WARN 'QR generation failed; run .\scripts\demo\qr.ps1' }

# ---- 8. URLs
$local = "http://localhost:$Port"
Write-Host ''
Write-Host '== URLs ==' -ForegroundColor Cyan
Write-Host "Board (projector, open on THIS laptop): $local/"
Write-Host "Admin (second tab, this laptop):        $local/admin"
Write-Host "Judge A join (mutual):                  $publicUrl/join?slot=a"
Write-Host "Judge B join (insider):                 $publicUrl/join?slot=b"
Write-Host "QR page (full screen):                  $(Join-Path $script:QrDir 'index.html')"
Write-Host ''
Write-Host 'Next: .\scripts\demo\health.ps1   (checks every endpoint through the public URL)'
Write-Host 'Stop: .\scripts\demo\stop-demo.ps1'
