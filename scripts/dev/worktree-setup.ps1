<#
.SYNOPSIS
  Make a fresh git worktree runnable in one command (Windows PowerShell 5.1).

.DESCRIPTION
  npm ci fails in new worktrees on this machine (better-sqlite3 runs node-gyp, no Windows SDK).
  This script:
    1. runs `npm ci --ignore-scripts`, unless node_modules already matches package-lock.json
       (stamp file node_modules\.worktree-setup.sha256); -Force reinstalls anyway;
    2. copies node_modules\better-sqlite3\build from the main checkout if it has one
       (better-sqlite3 13.x also ships prebuilds\win32-x64.node, which is used first);
    3. installs Playwright Chromium only if it is missing (-SkipPlaywright to skip);
    4. smoke-checks: node -e "require('better-sqlite3')(':memory:')".
  Never copies or touches data\app.db or .env.local.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\dev\worktree-setup.ps1
  powershell -ExecutionPolicy Bypass -File scripts\dev\worktree-setup.ps1 -Force
#>
[CmdletBinding()]
param(
  [switch]$Force,
  [switch]$SkipPlaywright
)

$ErrorActionPreference = 'Stop'
$started = Get-Date

function Write-Step([string]$msg) { Write-Host ("[setup] " + $msg) }
function Fail([string]$msg) { Write-Host ("[setup] FAIL: " + $msg) -ForegroundColor Red; exit 1 }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'node is not on PATH.' }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail 'git is not on PATH.' }

# This worktree's root (the script may be called from any folder inside it).
$root = (git -C $PSScriptRoot rev-parse --show-toplevel).Trim()
if (-not $root) { Fail 'not inside a git worktree.' }
$root = (Resolve-Path $root).Path
Set-Location $root

# Main checkout = first entry of `git worktree list --porcelain`.
$main = $null
foreach ($line in (git worktree list --porcelain)) {
  if ($line -like 'worktree *') { $main = $line.Substring(9).Trim(); break }
}
if ($main) { $main = (Resolve-Path $main).Path }
$isMain = ($main -and ($main.TrimEnd('\') -ieq $root.TrimEnd('\')))
Write-Step ("worktree: " + $root)
Write-Step ("main checkout: " + $main + $(if ($isMain) { ' (this is it)' } else { '' }))

# 1. npm ci --ignore-scripts, skipped when node_modules matches the lockfile.
$lock = Join-Path $root 'package-lock.json'
if (-not (Test-Path $lock)) { Fail 'package-lock.json not found.' }
$lockHash = (Get-FileHash -Algorithm SHA256 $lock).Hash
$stamp = Join-Path $root 'node_modules\.worktree-setup.sha256'
$current = $false
if ((Test-Path $stamp) -and (Test-Path (Join-Path $root 'node_modules\.package-lock.json'))) {
  $current = ((Get-Content $stamp -Raw).Trim() -eq $lockHash)
}
if ($isMain -and -not $Force) {
  Write-Step 'main checkout: not touching node_modules here (use -Force to reinstall).'
} elseif ($current -and -not $Force) {
  Write-Step 'node_modules matches package-lock.json, skipping npm ci (use -Force to reinstall).'
} else {
  Write-Step 'npm ci --ignore-scripts ...'
  $t = Get-Date
  & npm ci --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { Fail ("npm ci exited with " + $LASTEXITCODE) }
  Set-Content -Path $stamp -Value $lockHash -Encoding ascii
  Write-Step ("npm ci done in {0:n0} s" -f ((Get-Date) - $t).TotalSeconds)
}

# 2. better-sqlite3 native build from the main checkout (if it has one).
$bsDir = Join-Path $root 'node_modules\better-sqlite3'
if (-not (Test-Path $bsDir)) { Fail 'node_modules\better-sqlite3 missing after install.' }
if (-not $isMain -and $main) {
  $srcBuild = Join-Path $main 'node_modules\better-sqlite3\build'
  $ver = { param($d) try { (Get-Content (Join-Path $d 'package.json') -Raw | ConvertFrom-Json).version } catch { $null } }
  $srcVer = & $ver (Join-Path $main 'node_modules\better-sqlite3')
  $dstVer = & $ver $bsDir
  if ($srcVer -ne $dstVer) {
    Write-Step ("main checkout has better-sqlite3 " + $srcVer + ", this worktree " + $dstVer + "; not copying its build.")
  } elseif (Test-Path (Join-Path $srcBuild 'Release\better_sqlite3.node')) {
    Copy-Item -Path $srcBuild -Destination $bsDir -Recurse -Force
    Write-Step 'copied better-sqlite3\build from the main checkout.'
  } else {
    Write-Step 'main checkout has no better-sqlite3\build; relying on the bundled prebuild.'
  }
}

# 3. Playwright Chromium, only if missing.
if (-not $SkipPlaywright) {
  $pwCli = Join-Path $root 'node_modules\@playwright\test\cli.js'
  if (Test-Path $pwCli) {
    # Resolve the exact Chromium path Playwright expects and check it exists.
    $exe = & node -e "try{const {chromium}=require('@playwright/test');process.stdout.write(chromium.executablePath())}catch(e){}"
    if ($exe -and (Test-Path $exe)) {
      Write-Step 'Playwright Chromium already installed.'
    } else {
      Write-Step 'installing Playwright Chromium ...'
      & node $pwCli install chromium
      if ($LASTEXITCODE -ne 0) { Fail 'playwright install chromium failed.' }
    }
  } else {
    Write-Step 'no @playwright/test in node_modules, skipping browsers.'
  }
}

# 4. Smoke check.
& node -e "const D=require('better-sqlite3');const db=new D(':memory:');db.prepare('select 1 as x').get();db.close();"
if ($LASTEXITCODE -ne 0) { Fail "better-sqlite3 does not load. Copy node_modules\better-sqlite3\build from a working checkout." }
Write-Step 'better-sqlite3 loads: OK'

Write-Step '.env.local is not copied. DEMO_MODE works without it; copy it yourself only if you need real AI calls.'
Write-Step ("ready in {0:n0} s" -f ((Get-Date) - $started).TotalSeconds)
