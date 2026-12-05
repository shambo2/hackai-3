# Shared helpers for the demo scripts. Dot-source it: . "$PSScriptRoot\_common.ps1"
# Windows PowerShell 5.1 compatible. ASCII only (5.1 reads BOM-less files as ANSI).
# Never prints secrets: ADMIN_SECRET is read into a variable and only sent as a header.

$ErrorActionPreference = 'Stop'
# trycloudflare.com needs TLS 1.2; 5.1 defaults can be older.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
# data/ is already gitignored, so everything the scripts write lives under data/demo.
$script:DemoDir = Join-Path $script:RepoRoot 'data\demo'
$script:QrDir = Join-Path $script:DemoDir 'qr'
$script:UrlFile = Join-Path $script:DemoDir 'public-url.txt'
$script:PidFile = Join-Path $script:DemoDir 'pids.json'
$script:EnvFile = Join-Path $script:RepoRoot '.env.local'

$script:CloudflaredInstallHint = @'
cloudflared is not installed. Install it (needs your approval), then open a NEW terminal:
    winget install --id Cloudflare.cloudflared -e
  or download the Windows MSI from https://github.com/cloudflare/cloudflared/releases/latest
  (cloudflared-windows-amd64.msi). Check with: cloudflared --version
Until then run:  .\scripts\demo\start-demo.ps1 -Tunnel lan   (hotspot / same Wi-Fi)
           or:  .\scripts\demo\start-demo.ps1 -Tunnel none  (laptop only)
'@

function Initialize-DemoDir {
  foreach ($d in @($script:DemoDir, $script:QrDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
  }
}

function Write-Status {
  param([string]$Result, [string]$Text)
  $color = 'Gray'
  if ($Result -eq 'PASS') { $color = 'Green' }
  elseif ($Result -eq 'FAIL') { $color = 'Red' }
  elseif ($Result -eq 'WARN') { $color = 'Yellow' }
  Write-Host ('[{0}] {1}' -f $Result, $Text) -ForegroundColor $color
}

# Value of KEY from .env.local, or $null. Never echoes it.
function Get-EnvFileValue {
  param([string]$Name)
  if (-not (Test-Path $script:EnvFile)) { return $null }
  foreach ($line in Get-Content -LiteralPath $script:EnvFile) {
    $t = $line.Trim()
    if ($t.StartsWith('#') -or -not $t.Contains('=')) { continue }
    $i = $t.IndexOf('=')
    if ($t.Substring(0, $i).Trim() -ne $Name) { continue }
    $v = $t.Substring($i + 1).Trim()
    if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) {
      $v = $v.Substring(1, $v.Length - 2)
    }
    if ($v -eq '') { return $null }
    return $v
  }
  return $null
}

# ADMIN_SECRET from .env.local, else from the process env. Returns $null if neither.
function Get-AdminSecret {
  $s = Get-EnvFileValue 'ADMIN_SECRET'
  if (-not $s) { $s = $env:ADMIN_SECRET }
  if ($s) { return $s }
  return $null
}

# Full path to cloudflared.exe, or $null. Also checks the default MSI/winget folders,
# because PATH is only refreshed in a new terminal after install.
function Find-Cloudflared {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'cloudflared\cloudflared.exe'),
    (Join-Path $env:ProgramFiles 'cloudflared\cloudflared.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\cloudflared.exe')
  )
  foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
  return $null
}

# First private IPv4 on an "Up" adapter (hotspot / venue Wi-Fi), or $null.
function Get-LanIp {
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' }
    $up = @()
    foreach ($ip in $ips) {
      $a = Get-NetAdapter -InterfaceIndex $ip.InterfaceIndex -ErrorAction SilentlyContinue
      if ($a -and $a.Status -eq 'Up' -and $a.InterfaceDescription -notmatch 'Hyper-V|VirtualBox|VMware|WSL|Loopback') { $up += $ip.IPAddress }
    }
    if ($up.Count -gt 0) { return $up[0] }
  } catch { }
  return $null
}

# Base URL for links/QR/health: explicit param > data/demo/public-url.txt > localhost.
function Resolve-BaseUrl {
  param([string]$BaseUrl, [int]$Port = 3000)
  if ($BaseUrl) { return $BaseUrl.TrimEnd('/') }
  if (Test-Path $script:UrlFile) {
    $u = (Get-Content -LiteralPath $script:UrlFile -TotalCount 1)
    if ($u) { return $u.Trim().TrimEnd('/') }
  }
  return "http://localhost:$Port"
}

function Read-Pids {
  if (-not (Test-Path $script:PidFile)) { return $null }
  try { return (Get-Content -Raw -LiteralPath $script:PidFile | ConvertFrom-Json) } catch { return $null }
}

function Stop-DemoProcesses {
  $p = Read-Pids
  if ($p) {
    foreach ($name in @('server', 'tunnel')) {
      $id = $p.$name
      if ($id) {
        $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($proc) {
          try { Stop-Process -Id $id -Force -ErrorAction Stop; Write-Host "Stopped $name (pid $id)" } catch { }
        }
      }
    }
  }
  if (Test-Path $script:PidFile) { Remove-Item -LiteralPath $script:PidFile -Force }
}

# One timed HTTP GET. Returns @{ Status; Ms; Body; Error }. Status 0 = no response.
function Invoke-TimedGet {
  param([string]$Url, [hashtable]$Headers = @{}, [int]$TimeoutSec = 15)
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $r = @{ Status = 0; Ms = 0; Body = ''; Error = $null }
  try {
    $req = [Net.HttpWebRequest]::Create($Url)
    $req.Method = 'GET'
    $req.Timeout = $TimeoutSec * 1000
    $req.AllowAutoRedirect = $true
    $req.UserAgent = 'demo-health'
    foreach ($k in $Headers.Keys) { $req.Headers.Add($k, $Headers[$k]) }
    try { $resp = $req.GetResponse() } catch [Net.WebException] {
      $resp = $_.Exception.Response
      if (-not $resp) { throw }
    }
    $r.Status = [int]$resp.StatusCode
    $sr = New-Object IO.StreamReader($resp.GetResponseStream())
    $r.Body = $sr.ReadToEnd()
    $sr.Close(); $resp.Close()
  } catch {
    $r.Error = $_.Exception.Message
  }
  $sw.Stop()
  $r.Ms = [int]$sw.ElapsedMilliseconds
  return $r
}

# Admin API call with the x-admin-secret header and an optional JSON body.
# Returns @{ Status; Body }. Status 0 = no response. Never prints the secret.
function Invoke-AdminRequest {
  param([string]$Method, [string]$Url, [string]$Secret, [string]$Body = $null, [int]$TimeoutSec = 30)
  $r = @{ Status = 0; Body = '' }
  try {
    $req = [Net.HttpWebRequest]::Create($Url)
    $req.Method = $Method
    $req.Timeout = $TimeoutSec * 1000
    $req.UserAgent = 'demo-ops'
    $req.Headers.Add('x-admin-secret', $Secret)
    if ($null -ne $Body -and $Body -ne '') {
      $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
      $req.ContentType = 'application/json'
      $req.ContentLength = $bytes.Length
      $s = $req.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
    } elseif ($Method -eq 'POST') {
      $req.ContentType = 'application/json'
      $req.ContentLength = 2
      $s = $req.GetRequestStream(); $s.Write([byte[]](123, 125), 0, 2); $s.Close()
    }
    try { $resp = $req.GetResponse() } catch [Net.WebException] {
      $resp = $_.Exception.Response
      if (-not $resp) { throw }
    }
    $r.Status = [int]$resp.StatusCode
    $sr = New-Object IO.StreamReader($resp.GetResponseStream())
    $r.Body = $sr.ReadToEnd()
    $sr.Close(); $resp.Close()
  } catch {
    $r.Body = $_.Exception.Message
  }
  return $r
}

# Wait until GET url answers (any HTTP status) or timeout. Returns $true/$false.
function Wait-HttpUp {
  param([string]$Url, [int]$TimeoutSec = 60)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $r = Invoke-TimedGet -Url $Url -TimeoutSec 5
    if ($r.Status -gt 0) { return $true }
    Start-Sleep -Milliseconds 700
  }
  return $false
}
