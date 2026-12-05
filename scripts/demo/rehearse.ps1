<#
.SYNOPSIS
  Rehearsal timer for the 4-minute demo. Shows the next cue, you press Enter when each
  beat actually happens; it prints the slip against the plan and appends the splits to
  data/demo/rehearsal-log.csv (gitignored).

.EXAMPLE
  .\scripts\demo\rehearse.ps1 -Note "run 1, live LLM, two phones"
#>
param([string]$Note = '')

. "$PSScriptRoot\_common.ps1"
Initialize-DemoDir

# Planned beats (seconds from 0:00), from docs/DEMO_RUNBOOK.md.
$beats = @(
  @{ t = 0;   cue = 'Hook spoken' },
  @{ t = 30;  cue = 'Lumen Skincare typed, Find insiders pressed' },
  @{ t = 60;  cue = 'Board up: 3 insiders + paths on the map' },
  @{ t = 105; cue = 'Judge A tapped Forward' },
  @{ t = 140; cue = 'Judge B answer card on the board ($1,500-$2,000)' },
  @{ t = 150; cue = 'Route stalled + rerouted' },
  @{ t = 165; cue = '"Agency paid 97 days late" on the board' },
  @{ t = 180; cue = 'Brief shown ($1,800 cited to the invoice), intro through Judge A' },
  @{ t = 210; cue = 'Offer pasted, red flags lit' },
  @{ t = 235; cue = 'Closing line done (Reach any brand through the creators who''ve already worked with it.)' }
)

function Format-Clock([double]$s) { '{0}:{1:00}' -f [math]::Floor($s / 60), [math]::Floor($s % 60) }

Write-Host 'Press Enter to start the clock at 0:00 (the first word of the hook).' -ForegroundColor Cyan
[void](Read-Host)
$sw = [Diagnostics.Stopwatch]::StartNew()
$rows = @()
foreach ($b in $beats) {
  Write-Host ('Next: {0,-5} {1}   (Enter when it happens, s+Enter = skipped)' -f (Format-Clock $b.t), $b.cue)
  $k = Read-Host
  $now = $sw.Elapsed.TotalSeconds
  $slip = [int]($now - $b.t)
  $skipped = $k -eq 's'
  $color = 'Green'
  if ($skipped) { $color = 'Yellow' } elseif ($slip -gt 10) { $color = 'Red' } elseif ($slip -gt 0) { $color = 'Yellow' }
  $txt = if ($skipped) { 'SKIPPED (fallback?)' } else { 'at {0}  slip {1:+0;-0;0} s' -f (Format-Clock $now), $slip }
  Write-Host ('  {0}' -f $txt) -ForegroundColor $color
  $rows += [pscustomobject]@{ cue = $b.cue; planned = $b.t; actual = [int]$now; slip = $slip; skipped = $skipped }
}
$total = $sw.Elapsed.TotalSeconds
$verdict = if ($total -le 230) { 'PASS (<= 3:50)' } else { 'OVER (target <= 3:50)' }
Write-Host ('Total {0}  {1}' -f (Format-Clock $total), $verdict) -ForegroundColor Cyan

$log = Join-Path $script:DemoDir 'rehearsal-log.csv'
$stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm')
$rows | ForEach-Object { $_ | Add-Member -NotePropertyName run -NotePropertyValue $stamp -PassThru | Add-Member -NotePropertyName note -NotePropertyValue $Note -PassThru } |
  Export-Csv -LiteralPath $log -Append -NoTypeInformation -Encoding ascii
Write-Host "Splits appended to $log. Copy the total and the worst slip into docs/DEMO_RUNBOOK.md (Rehearsal log)."
