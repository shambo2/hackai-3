<#
.SYNOPSIS
  Stop the server and tunnel started by start-demo.ps1 (pids in data/demo/pids.json).
#>
. "$PSScriptRoot\_common.ps1"
Stop-DemoProcesses
if (Test-Path $script:UrlFile) { Remove-Item -LiteralPath $script:UrlFile -Force }
Write-Status PASS 'demo processes stopped'
