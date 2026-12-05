<#
.SYNOPSIS
  Regenerate the judge QR codes (data/demo/qr/judge-a.png, judge-b.png, index.html).

.EXAMPLE
  .\scripts\demo\qr.ps1                                   # uses data/demo/public-url.txt
  .\scripts\demo\qr.ps1 -BaseUrl https://x.trycloudflare.com
  .\scripts\demo\qr.ps1 -Lan                              # hotspot fallback: LAN IP of this laptop
  .\scripts\demo\qr.ps1 -Open                             # also open the full-screen page
#>
param(
  [string]$BaseUrl,
  [switch]$Lan,
  [int]$Port = 3000,
  [switch]$Open
)

. "$PSScriptRoot\_common.ps1"
Set-Location $script:RepoRoot
Initialize-DemoDir

if ($Lan) {
  $ip = Get-LanIp
  if (-not $ip) { Write-Status FAIL 'no LAN IPv4 found: connect to the hotspot first'; exit 1 }
  $BaseUrl = "http://${ip}:$Port"
  Set-Content -LiteralPath $script:UrlFile -Value $BaseUrl -Encoding ascii
}
$base = Resolve-BaseUrl -BaseUrl $BaseUrl -Port $Port
if ($base -match 'localhost|127\.0\.0\.1') {
  Write-Status WARN "QR points at ${base} - phones cannot open localhost. Use the tunnel URL or -Lan."
}

& node (Join-Path $PSScriptRoot 'qr.mjs') $base $script:QrDir
if ($LASTEXITCODE -ne 0) { Write-Status FAIL 'QR generation failed'; exit 1 }
Write-Status PASS "QR codes for $base/join?slot=a and ?slot=b in $script:QrDir"
if ($Open) { Start-Process (Join-Path $script:QrDir 'index.html') }
