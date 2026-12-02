# Сбор каталога с proftorg.kz
#   data\catalog.json  — дерево категорий + товары (цены поставщика, наличие)
#   data\details\<id>.json — фото, описание, характеристики товара
#
# Быстрый режим (по умолчанию): обходит категории (цены, наличие, новые товары),
#   карточки скачивает только для новых товаров.
# -Full: заново скачивает карточки всех товаров (описания, фото, характеристики).
param([switch]$Full, [int]$Threads = 6)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dataDir = Join-Path $root 'data'
$detDir = Join-Path $dataDir 'details'
New-Item -ItemType Directory -Force $detDir | Out-Null
$base = 'https://proftorg.kz'
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Web.Extensions
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = [int]::MaxValue

$getPage = {
    param([string]$url, [string]$ua)
    for ($i = 0; $i -lt 3; $i++) {
        try {
            $r = Invoke-WebRequest -Uri $url -UseBasicParsing -UserAgent $ua -TimeoutSec 60
            $ms = New-Object IO.MemoryStream
            $r.RawContentStream.Position = 0
            $r.RawContentStream.CopyTo($ms)
            return [Text.Encoding]::UTF8.GetString($ms.ToArray())
        } catch {
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) { return $null }
            Start-Sleep -Seconds (2 + $i * 3)
        }
    }
    return $null
}
function Get-Page([string]$url) { & $getPage $url $ua }
function Clean([string]$s) { ([System.Net.WebUtility]::HtmlDecode(($s -replace '<[^>]+>', ''))).Trim() -replace '\s+', ' ' }

# Подгруппы, показанные плиткой на странице (cs-product-groups-gallery)
function Get-Subgroups([string]$html) {
    $list = @()
    foreach ($m in [regex]::Matches($html, '<li class="cs-product-groups-gallery__item[\s\S]*?</li>')) {
        $li = $m.Value
        $slug = [regex]::Match($li, 'cs-product-groups-gallery__title" href="/(g\d+-[^"]+)"').Groups[1].Value
        if (-not $slug) { continue }
        $list += [ordered]@{
            slug  = $slug
            name  = Clean ([regex]::Match($li, 'cs-product-groups-gallery__title"[^>]*>([\s\S]*?)</a>').Groups[1].Value)
            img   = [regex]::Match($li, '<img[^>]*src="([^"]+)"').Groups[1].Value
            count = [int](('0' + ([regex]::Match($li, 'cs-product-groups-gallery__counter">\s*(\d+)').Groups[1].Value)))
        }
    }
    return $list
}

# ---------- 1. Дерево категорий и товары ----------
$products = [ordered]@{}
$groups = [ordered]@{}
$order = 0

function Visit-Group($g, [string]$parent, [int]$depth) {
    if ($script:groups.Contains($g.slug)) { return }
    $node = [ordered]@{ slug = $g.slug; name = $g.name; img = $g.img; count = $g.count; parent = $parent; order = $script:order++; children = @(); items = @() }
    $script:groups[$g.slug] = $node
    $page = 1
    $subs = @()
    while ($true) {
        $url = if ($page -eq 1) { "$base/$($g.slug)" } else { "$base/$($g.slug)/page_$page" }
        $html = Get-Page $url
        if (-not $html) { break }
        if ($page -eq 1) { $subs = Get-Subgroups $html }
        $found = 0
        # Карточки товаров в списке (все товары, включая «нет в наличии»)
        foreach ($m in [regex]::Matches($html, '<li [^>]*data-qaid="product-block"[^>]*data-product-id="(\d+)"[\s\S]*?(?=<li [^>]*data-qaid="product-block"|</ul>)')) {
            $id = $m.Groups[1].Value; $b = $m.Value
            $u = [regex]::Match($b, 'href="(/p\d+[^"]*)"').Groups[1].Value
            if (-not $u) { continue }
            $found++
            if ($node.items -notcontains $id) { $node.items += $id }
            $stM = [regex]::Match($b, '<span class="([^"]*)" data-qaid="presence_data">([\s\S]*?)</span>')
            $status = Clean $stM.Groups[2].Value
            $stClass = $stM.Groups[1].Value
            $priceText = Clean ([regex]::Match($b, '<div class="cs-goods-price">([\s\S]*?)</div>').Groups[1].Value)
            $priceTxtCur = Clean ([regex]::Match($b, 'cs-goods-price__value_type_current">([\s\S]*?)</span>').Groups[1].Value)
            $num = ($priceTxtCur -replace '[^\d,\.]', '') -replace ',', '.'
            $price = 0.0
            [double]::TryParse($num, [Globalization.NumberStyles]::Any, [Globalization.CultureInfo]::InvariantCulture, [ref]$price) | Out-Null
            $rec = [ordered]@{
                id = $id
                name = Clean ([regex]::Match($b, 'class="cs-goods-title"[^>]*>([\s\S]*?)</a>').Groups[1].Value)
                sku = Clean ([regex]::Match($b, 'class="cs-goods-sku"[^>]*>([\s\S]*?)</span>').Groups[1].Value)
                price = $price
                priceText = $priceText
                status = $status
                inStock = ($stClass -match 'state_val_avail') -or ($status -match '^(В наличии|Менее|Более)')
                image = [regex]::Match($b, '<img class="cs-product-gallery__image" src="([^"]+)"').Groups[1].Value
                source = "$base$u"
                cats = @($g.slug)
            }
            if (-not $script:products.Contains($id)) { $script:products[$id] = $rec }
            elseif ($script:products[$id].cats -notcontains $g.slug) { $script:products[$id].cats += $g.slug }
        }
        if ($found -eq 0 -or -not $html.Contains("/$($g.slug)/page_$($page + 1)`"")) { break }
        $page++
    }
    Write-Host ("{0}{1}: {2} товаров, подкатегорий: {3}" -f ('  ' * $depth), $g.name, $node.items.Count, $subs.Count)
    foreach ($s in $subs) {
        if (-not $script:groups.Contains($s.slug)) { $node.children += $s.slug; Visit-Group $s $g.slug ($depth + 1) }
    }
}

Write-Host 'Категории...'
$listHtml = Get-Page "$base/product_list"
if (-not $listHtml) { throw 'Не удалось открыть proftorg.kz/product_list' }
$top = Get-Subgroups $listHtml
if ($top.Count -lt 10) { throw "Найдено слишком мало категорий ($($top.Count)) — возможно, сайт изменился" }
foreach ($t in $top) { Visit-Group $t $null 0 }
Write-Host ("Категорий всего: {0}, товаров: {1}" -f $groups.Count, $products.Count)
if ($products.Count -lt 100) { throw 'Слишком мало товаров — сбор прерван, старые данные не тронуты' }

# ---------- 2. Карточки товаров ----------
$need = @($products.Keys | Where-Object { $Full -or -not (Test-Path (Join-Path $detDir "$_.json")) })
Write-Host ("Карточек к загрузке: {0}" -f $need.Count)

$detailScript = {
    param($id, $url, $outFile, $ua, $getPage)
    $html = & ([scriptblock]::Create($getPage)) $url $ua
    if (-not $html) { return "ERR $id" }
    function Clean([string]$s) { ([System.Net.WebUtility]::HtmlDecode(($s -replace '<[^>]+>', ''))).Trim() -replace '\s+', ' ' }
    # Вырезает содержимое элемента с учётом вложенных <div>
    function Get-Block([string]$h, [string]$marker) {
        $i = $h.IndexOf($marker); if ($i -lt 0) { return '' }
        $start = $h.IndexOf('>', $i) + 1
        $depth = 1; $pos = $start
        $rx = [regex]'<div\b|</div>'
        while ($depth -gt 0) {
            $m = $rx.Match($h, $pos); if (-not $m.Success) { break }
            if ($m.Value -eq '</div>') { $depth-- } else { $depth++ }
            $pos = $m.Index + $m.Length
            if ($depth -eq 0) { return $h.Substring($start, $m.Index - $start) }
        }
        return ''
    }
    $imgs = @()
    foreach ($m in [regex]::Matches($html, 'src="https://images\.satu\.kz/(\d+)_w\d+_h\d+_([^"]+)"[^>]*data-cspgo-image-id="\d+"')) {
        $u = "https://images.satu.kz/$($m.Groups[1].Value)_w640_h640_$($m.Groups[2].Value)"
        if ($imgs -notcontains $u) { $imgs += $u }
    }
    if (-not $imgs.Count) {
        $og = [regex]::Match($html, 'https://images\.satu\.kz/(\d+)_w\d+_h\d+_([^"''\s]+)')
        if ($og.Success) { $imgs += "https://images.satu.kz/$($og.Groups[1].Value)_w640_h640_$($og.Groups[2].Value)" }
    }
    $specs = @(); $grp = ''
    $tbl = [regex]::Match($html, '<table class="b-product-info"[\s\S]*?</table>').Value
    foreach ($row in [regex]::Matches($tbl, '<tr[\s\S]*?</tr>')) {
        $th = [regex]::Match($row.Value, '<th[^>]*>([\s\S]*?)</th>')
        if ($th.Success) { $grp = Clean $th.Groups[1].Value; continue }
        $tds = [regex]::Matches($row.Value, '<td[^>]*>([\s\S]*?)</td>')
        if ($tds.Count -ge 2) { $specs += ,@($grp, (Clean $tds[0].Groups[1].Value), (Clean $tds[1].Groups[1].Value)) }
    }
    $desc = Get-Block $html 'data-qaid="product_description"'
    $o = [ordered]@{ id = $id; images = $imgs; specs = $specs; desc = $desc; fetched = (Get-Date).ToString('s') }
    Add-Type -AssemblyName System.Web.Extensions
    $s = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $s.MaxJsonLength = [int]::MaxValue
    [IO.File]::WriteAllText($outFile, $s.Serialize($o), (New-Object Text.UTF8Encoding $false))
    return "OK $id"
}

if ($need.Count) {
    $pool = [runspacefactory]::CreateRunspacePool(1, $Threads); $pool.Open()
    $jobs = foreach ($id in $need) {
        $ps = [powershell]::Create(); $ps.RunspacePool = $pool
        [void]$ps.AddScript($detailScript).AddArgument($id).AddArgument($products[$id].source).AddArgument((Join-Path $detDir "$id.json")).AddArgument($ua).AddArgument($getPage.ToString())
        [pscustomobject]@{ ps = $ps; h = $ps.BeginInvoke() }
    }
    $done = 0; $err = 0
    foreach ($j in $jobs) {
        $r = $j.ps.EndInvoke($j.h); $j.ps.Dispose()
        $done++; if ("$r" -like 'ERR*') { $err++ }
        if ($done % 50 -eq 0 -or $done -eq $need.Count) { Write-Host ("  карточки: {0}/{1} (ошибок: {2})" -f $done, $need.Count, $err) }
    }
    $pool.Close()
}

# ---------- 3. Сохранение ----------
$result = [ordered]@{
    scrapedAt = (Get-Date).ToString('s'); source = $base
    top = @($top | ForEach-Object { $_.slug })
    groups = @($groups.Values); products = @($products.Values)
}
$tmp = Join-Path $dataDir 'catalog.tmp.json'
[IO.File]::WriteAllText($tmp, $ser.Serialize($result), (New-Object Text.UTF8Encoding $false))
Move-Item -Force $tmp (Join-Path $dataDir 'catalog.json')
Write-Host ("Готово: {0} категорий, {1} товаров" -f $groups.Count, $products.Count)
