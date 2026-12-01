param(
  [string]$Kind = "256"
)
$ErrorActionPreference = 'Continue'
$base = 'https://git.yuuki.me/Backup/NTE_Data/raw/branch/main'
$ids = Get-Content 'D:\workspace\gavel\analysis\nte\icon-ids.txt' -Encoding UTF8
if ($Kind -eq '256') {
  $urlDir = 'UI/Bid/CollectionsIcon/256'
  $outDir = 'D:\workspace\gavel\analysis\nte\icons\256'
  $suffixes = @('', '_256')
  $outSuffix = ''
} else {
  $urlDir = 'UI/Bid/CollectionsIcon/Grids'
  $outDir = 'D:\workspace\gavel\analysis\nte\icons\Grids'
  $suffixes = @('_Grid')
  $outSuffix = '_Grid'
}
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$ok = 0; $fail = 0; $skipped = 0; $failed = @()
foreach ($id in $ids) {
  $out = Join-Path $outDir ($id + $outSuffix + '.png')
  if ((Test-Path $out) -and ((Get-Item $out).Length -gt 1000)) { $skipped++; continue }
  $done = $false
  foreach ($suffix in $suffixes) {
    $url = "$base/$urlDir/$id$suffix.png"
    for ($try = 1; $try -le 2 -and -not $done; $try++) {
      curl.exe -sS -L -m 10 -o $out "$url" 2>$null
      if ((Test-Path $out) -and ((Get-Item $out).Length -gt 1000)) { $done = $true; $ok++ }
      else { Start-Sleep -Milliseconds 250 }
    }
    if ($done) { break }
  }
  if (-not $done) { $fail++; $failed += $id; Write-Output "FAIL $id" }
}
Write-Output "kind=$Kind ok=$ok skipped=$skipped fail=$fail"
if ($failed.Count) { Write-Output ("failed ids: " + ($failed -join ',')) }
