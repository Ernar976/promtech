# Автообновление: забирает свежие цены/наличие/новые товары с proftorg.kz и пересобирает сайт.
# По воскресеньям (или с -Full) заново скачивает описания, фото и характеристики всех товаров.
param([switch]$Full)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$log = Join-Path $root 'data\update.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
function Log($m) { $line = "{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'), $m; Write-Host $line; Add-Content -Path $log -Value $line -Encoding UTF8 }

try {
    $now = Get-Date
    $isFull = $true   # обновление раз в 3 дня — каждый раз заново берём описания, фото и характеристики
    Log ("Старт обновления" + $(if ($isFull) { ' (полное)' } else { '' }))
    $args1 = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'scrape.ps1'))
    if ($isFull) { $args1 += '-Full' }
    & powershell @args1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "scrape.ps1 завершился с ошибкой ($LASTEXITCODE)" }
    $out = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'build.ps1')
    if ($LASTEXITCODE -ne 0) { throw "build.ps1 завершился с ошибкой ($LASTEXITCODE)" }
    Log ($out | Select-Object -Last 1)

    # Публикация на хостинг: если рядом лежит deploy.ps1 — запускаем его
    $deploy = Join-Path $PSScriptRoot 'deploy.ps1'
    if (Test-Path $deploy) { & powershell -NoProfile -ExecutionPolicy Bypass -File $deploy; Log 'Сайт опубликован' }
} catch {
    Log ("ОШИБКА: " + $_.Exception.Message + " — сайт оставлен со старыми ценами")
    exit 1
}
