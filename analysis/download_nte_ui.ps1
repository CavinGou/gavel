param()
$ErrorActionPreference = 'Continue'
$base = 'https://git.yuuki.me/Backup/NTE_Data/raw/branch/main'
$root = 'D:\workspace\gavel\analysis\nte\ui'
New-Item -ItemType Directory -Force -Path $root | Out-Null

function Get-Asset([string]$rel, [string]$outRel) {
  $out = Join-Path $root $outRel
  New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
  if ((Test-Path $out) -and ((Get-Item $out).Length -gt 500)) { return $true }
  for ($i = 1; $i -le 4; $i++) {
    curl.exe -sS -L -m 60 -o $out "$base/$rel" 2>$null
    if ((Test-Path $out) -and ((Get-Item $out).Length -gt 500)) { return $true }
    Start-Sleep -Milliseconds 300
  }
  Write-Output "FAIL $rel"
  return $false
}

Get-Asset 'UI/Bid/MainBGImage/YH_UI_Auction_Main_L1.png' 'main/bg-main.png' | Out-Null
for ($i = 1; $i -le 3; $i++) {
  Get-Asset "UI/Bid/MainBGImage/YH_UI_Auction_Main_s$i.png" "main/venue-s$i.png" | Out-Null
}

$players = @('player_015','player_020','player_005','player_104','player_073','player_012','player_021','player_013','player_012heiyu')
foreach ($p in $players) {
  Get-Asset "UI_Icon/AvatarImage/200/$p.png" "avatars/$p.png" | Out-Null
}

$map = Get-Content 'D:\workspace\gavel\analysis\nte\instruments-map.json' -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($entry in $map) {
  Get-Asset "UI/Bid/ItemIcon/$($entry.iconFile)" "instruments/$($entry.iconFile)" | Out-Null
}
Write-Output "done"
