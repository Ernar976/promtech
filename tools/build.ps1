# Собирает сайт из data\: добавляет наценку, чистит описания и меняет контакты поставщика на ваши.
#   site\data.js            — категории и товары с ценами PromTech
#   site\products\<id>.json — фото, описание, характеристики
param(
    [double]$Markup = 15,      # наценка в процентах
    [int]$RoundTo = 10,        # округление цены вверх до N тенге (1 = без округления)
    [bool]$AllInStock = $true  # все товары показываются «В наличии», даже если у поставщика нет
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dataDir = Join-Path $root 'data'
$site = Join-Path $root 'site'
$outDir = Join-Path $site 'products'
New-Item -ItemType Directory -Force $outDir | Out-Null
Add-Type -AssemblyName System.Web.Extensions
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = [int]::MaxValue
$utf8 = New-Object Text.UTF8Encoding $false

# Контакты магазина берём из site\config.js
$cfg = [IO.File]::ReadAllText((Join-Path $site 'config.js'), [Text.Encoding]::UTF8)
$myName = [regex]::Match($cfg, 'name:\s*"([^"]*)"').Groups[1].Value
$myPhone = [regex]::Match($cfg, 'phones:\s*\[\s*"([^"]*)"').Groups[1].Value
$myEmail = [regex]::Match($cfg, 'email:\s*"([^"]*)"').Groups[1].Value
$myAddr = [regex]::Match($cfg, 'address:\s*"([^"]*)"').Groups[1].Value
$myCity = [regex]::Match($cfg, 'city:\s*"([^"]*)"').Groups[1].Value
$siteUrl = [regex]::Match($cfg, 'siteUrl:\s*"([^"]*)"').Groups[1].Value.TrimEnd('/')
if (-not $siteUrl) { $siteUrl = 'https://promtech.kz' }

# ---------- отдельные страницы товаров и категорий для Google и Яндекса ----------
$tr = @{ 'а'='a';'б'='b';'в'='v';'г'='g';'д'='d';'е'='e';'ё'='e';'ж'='zh';'з'='z';'и'='i';'й'='y';'к'='k';'л'='l';'м'='m';'н'='n';'о'='o';'п'='p';'р'='r';'с'='s';'т'='t';'у'='u';'ф'='f';'х'='h';'ц'='ts';'ч'='ch';'ш'='sh';'щ'='sch';'ъ'='';'ы'='y';'ь'='';'э'='e';'ю'='yu';'я'='ya';'ә'='a';'ғ'='g';'қ'='k';'ң'='n';'ө'='o';'ұ'='u';'ү'='u';'һ'='h';'і'='i' }
function Get-Slug([string]$s) {
    $sb = New-Object Text.StringBuilder
    foreach ($ch in $s.ToLower().ToCharArray()) {
        $c = [string]$ch
        if ($tr.ContainsKey($c)) { [void]$sb.Append($tr[$c]) } elseif ($c -match '[a-z0-9]') { [void]$sb.Append($c) } else { [void]$sb.Append('-') }
    }
    $r = ($sb.ToString() -replace '-+', '-').Trim('-')
    if ($r.Length -gt 60) { $r = $r.Substring(0, 60).Trim('-') }
    return $r
}
function Esc-Html([string]$s) { return [Net.WebUtility]::HtmlEncode($s) }
$ru = [Globalization.CultureInfo]'ru-RU'
function Fmt($n) { return [string]::Format($ru, '{0:N0}', [double]$n) }
function Img640([string]$u) { return ($u -replace '_w\d+_h\d+_', '_w640_h640_') }
function Plain([string]$h, [int]$max) {
    $t = [Net.WebUtility]::HtmlDecode(([regex]::Replace($h, '<[^>]+>', ' ')))
    $t = ([regex]::Replace($t, '\s+', ' ')).Trim()
    if ($t.Length -gt $max) { $t = $t.Substring(0, $max).TrimEnd() + '…' }
    return $t
}
$myTel = ($myPhone -replace '\D', '')

function Fix-Text([string]$s) {
    if (-not $s) { return $s }
    # Телефоны поставщика -> ваш телефон
    foreach ($p in @('705\D{0,3}871\D{0,2}13\D{0,2}99', '707\D{0,3}530\D{0,2}35\D{0,2}9[01]')) {
        $s = [regex]::Replace($s, '(?:\+?7|8)?[\s\-\(\)]*' + $p, $myPhone)
    }
    $ep = [regex]::Escape($myPhone)
    $s = [regex]::Replace($s, "$ep(?:(?:\s|<[^>]*>|&nbsp;|[,;])*$ep)+", $myPhone)   # несколько номеров подряд -> один
    $s = [regex]::Replace($s, '[\w.\-]*proftorg[\w.\-]*@[\w.\-]+', $myEmail, 'IgnoreCase')
    $s = [regex]::Replace($s, '(?:https?://)?(?:www\.)?proftorg\.kz', $myName, 'IgnoreCase')
    $s = [regex]::Replace($s, 'prof\s*torg|профторг', $myName, 'IgnoreCase')
    $s = [regex]::Replace($s, 'Ангарская,?\s*133/20', ($myAddr -replace '^г\.\s*Алматы,\s*ул\.\s*', ''), 'IgnoreCase')
    return $s
}

function Clean-Html([string]$h) {
    if (-not $h) { return '' }
    $h = [regex]::Replace($h, '<(script|style|iframe|noscript|form|object|embed|svg)\b[\s\S]*?</\1>', '', 'IgnoreCase')
    $h = [regex]::Replace($h, '<!--[\s\S]*?-->', '')
    $h = [regex]::Replace($h, '</?(a|font|span|input|button|link|meta)\b[^>]*>', '', 'IgnoreCase')   # ссылки убираем, текст оставляем
    # Оставляем только безопасные теги без атрибутов (кроме src у img и colspan/rowspan)
    $h = [regex]::Replace($h, '<(/?)([a-zA-Z0-9]+)([^>]*)>', {
        param($m)
        $tag = $m.Groups[2].Value.ToLower()
        $ok = 'p','br','strong','b','em','i','u','ul','ol','li','table','thead','tbody','tr','td','th','h2','h3','h4','h5','h6','div','img','sup','sub','hr','blockquote'
        if ($ok -notcontains $tag) { return '' }
        if ($m.Groups[1].Value) { return "</$tag>" }
        if ($tag -eq 'img') {
            $src = [regex]::Match($m.Groups[3].Value, 'src="(https://[^"]+)"').Groups[1].Value
            if (-not $src) { return '' }
            return "<img src=`"$src`" loading=`"lazy`" alt=`"`">"
        }
        $span = [regex]::Match($m.Groups[3].Value, '(colspan|rowspan)="\d+"').Value
        return "<$tag$(if ($span) { ' ' + $span })>"
    })
    $h = [regex]::Replace($h, '(<div>\s*</div>|<p>\s*(&nbsp;|\s)*</p>)', '')
    $h = [regex]::Replace($h, '\s{2,}', ' ')
    return (Fix-Text $h).Trim()
}

$cat = $ser.DeserializeObject([IO.File]::ReadAllText((Join-Path $dataDir 'catalog.json'), [Text.Encoding]::UTF8))
$k = 1 + $Markup / 100

$groups = [ordered]@{}
foreach ($g in $cat['groups']) {
    $groups[$g['slug']] = [ordered]@{ n = (Fix-Text $g['name']); img = $g['img']; cnt = $g['count']; parent = $g['parent']; ch = @($g['children']) }
}
# Метка версии, чтобы браузеры покупателей сразу брали новые цены, а не старые из кэша
$ver = Get-Date -Format 'yyyyMMddHHmm'
$idx = Join-Path $site 'index.html'
$html = [IO.File]::ReadAllText($idx, [Text.Encoding]::UTF8)
$html = [regex]::Replace($html, '<main id="app" class="wrap">[\s\S]*?</main>', '<main id="app" class="wrap"></main>')   # текст главной вставляется ниже заново
$html = [regex]::Replace($html, '(src|href)="(data\.js|app\.js|config\.js|analytics\.js|style\.css)(\?v=\d+)?"', "`$1=`"`$2?v=$ver`"")
[IO.File]::WriteAllText($idx, $html, $utf8)

# Шаблон отдельной страницы: та же шапка и подвал, но свой заголовок, описание и готовый текст для поисковиков
$tpl = $html.Replace('<meta charset="utf-8">', "<meta charset=`"utf-8`">`n<base href=`"../`">")
$tpl = [regex]::Replace($tpl, '<title>[\s\S]*?</title>', '<title>{{TITLE}}</title>')
$tpl = [regex]::Replace($tpl, '<meta name="description" content="[^"]*">', '<meta name="description" content="{{DESC}}">')
$tpl = $tpl.Replace('</head>', "{{HEAD}}`n</head>").Replace('<main id="app" class="wrap"></main>', '<main id="app" class="wrap">{{MAIN}}</main>')
$tpl = [regex]::Replace($tpl, '<script src="config\.js', '<script>window.ROUTE = "{{ROUTE}}";</script>' + "`n" + '<script src="config.js')
function Write-Page($file, $title, $desc, $head, $main, $route) {
    $t = $tpl.Replace('{{TITLE}}', (Esc-Html $title)).Replace('{{DESC}}', (Esc-Html $desc)).Replace('{{ROUTE}}', $route).Replace('{{HEAD}}', $head).Replace('{{MAIN}}', $main)
    [IO.File]::WriteAllText($file, $t, $utf8)
}
function Get-Crumbs($slug) {
    $chain = @(); $x = $slug
    while ($x -and $groups.Contains($x)) { $chain = @($x) + $chain; $x = $groups[$x].parent }
    $h = '<div class="crumbs"><a href="./">Главная</a>'
    foreach ($c in $chain) { $h += "<span>›</span><a href=`"kategoriya/$c.html`">$(Esc-Html $groups[$c].n)</a>" }
    return $h
}
$tovarDir = Join-Path $site 'tovar'; $katDir = Join-Path $site 'kategoriya'
New-Item -ItemType Directory -Force $tovarDir, $katDir | Out-Null
$pages = @{}; $direct = @{}
$today = Get-Date -Format 'yyyy-MM-dd'

# Правки из админки (site/overrides.json): снять с продажи, наличие, своя цена, своё название.
# В data.js товары идут как у поставщика (правки накладывает сам сайт), а страницы для поисковиков — уже с правками.
$ovp = @{}
$ovFile = Join-Path $site 'overrides.json'
if (Test-Path $ovFile) {
    try { $ovj = $ser.DeserializeObject([IO.File]::ReadAllText($ovFile, [Text.Encoding]::UTF8)); if ($ovj -and $ovj['products']) { $ovp = $ovj['products'] } }
    catch { Write-Host "Не удалось прочитать overrides.json: $($_.Exception.Message)" }
}

$products = New-Object Collections.ArrayList; $ids = @{}
# Фид товаров для Google Merchant Center (товары в Google Покупках и торговая реклама)
$feed = New-Object Text.StringBuilder; $feedCount = 0
[void]$feed.Append("<?xml version=`"1.0`" encoding=`"UTF-8`"?>`n<rss version=`"2.0`" xmlns:g=`"http://base.google.com/ns/1.0`">`n<channel>`n<title>$(Esc-Html $myName)</title>`n<link>$siteUrl/</link>`n<description>Каталог $(Esc-Html $myName)</description>`n")
foreach ($p in $cat['products']) {
    $price = 0
    if ($p['price'] -gt 0) { $price = [math]::Ceiling([double]$p['price'] * $k / $RoundTo) * $RoundTo }
    $inStock = [bool]$p['inStock']; $status = [string]$p['status']
    if ($AllInStock -and -not $inStock) { $inStock = $true; $status = 'В наличии' }
    $rec = [ordered]@{ id = $p['id']; n = (Fix-Text $p['name']); sku = $p['sku']; p = $price; s = $inStock; st = $status; img = $p['image']; c = @($p['cats']) }
    if ($price -eq 0 -and $p['priceText']) { $rec.pt = [string]$p['priceText'] }   # например «Цену уточняйте»
    $rec.u = "$($p['id'])-$(Get-Slug $rec.n)"
    $raw = [ordered]@{}; foreach ($kk in $rec.Keys) { $raw[$kk] = $rec[$kk] }
    [void]$products.Add($raw)
    $ids[$p['id']] = 1
    $isHidden = $false; $prodId = [string]$p['id']
    if ($ovp.ContainsKey($prodId)) {
        $o = $ovp[$prodId]
        if ($o['hidden']) { $isHidden = $true }
        if ($o['n']) { $rec.n = [string]$o['n'] }
        if ($o['p'] -and [double]$o['p'] -gt 0) { $price = [double]$o['p']; $rec.p = $price; $rec.Remove('pt') }
        if ($o['st']) { $status = [string]$o['st']; $inStock = -not ($status -match '^(Нет в наличии|Под заказ)'); $rec.st = $status; $rec.s = $inStock }
    }
    if (-not $isHidden) { foreach ($c in $rec.c) { if (-not $direct[$c]) { $direct[$c] = New-Object Collections.ArrayList }; [void]$direct[$c].Add($rec) } }

    $detFile = Join-Path $dataDir "details\$($p['id']).json"
    $out = [ordered]@{ images = @($p['image']); specs = @(); desc = '' }
    if (Test-Path $detFile) {
        $d = $ser.DeserializeObject([IO.File]::ReadAllText($detFile, [Text.Encoding]::UTF8))
        if ($d['images'] -and $d['images'].Count) { $out.images = @($d['images']) }
        $out.specs = @($d['specs'] | ForEach-Object { , @($_[0], (Fix-Text $_[1]), (Fix-Text $_[2])) })
        $out.desc = Clean-Html $d['desc']
    }
    [IO.File]::WriteAllText((Join-Path $outDir "$($p['id']).json"), $ser.Serialize($out), $utf8)
    if ($isHidden) { continue }   # снят с продажи: отдельной страницы и строки в карте сайта нет

    # --- страница товара tovar/<id>-<название>.html ---
    $url = "$siteUrl/tovar/$($rec.u).html"
    $priceTxt = if ($price -gt 0) { "$(Fmt $price) ₸" } elseif ($rec.pt) { $rec.pt } else { 'Цену уточняйте' }
    $img = Img640 $out.images[0]
    $cs = @($rec.c)[0]
    $title = "$($rec.n) — купить в $myCity, цена $priceTxt | $myName"
    $mdesc = "$($rec.n): цена $priceTxt, $($status.ToLower()). Купить в $myCity с доставкой по Казахстану. $myName, тел. $myPhone"
    $ld = [ordered]@{ '@context' = 'https://schema.org'; '@type' = 'Product'; name = $rec.n; image = @($out.images | Select-Object -First 5 | ForEach-Object { Img640 $_ }); url = $url }
    if ($rec.sku) { $ld.sku = [string]$rec.sku }
    $pd = Plain $out.desc 500; if ($pd) { $ld.description = $pd }
    if ($price -gt 0) { $ld.offers = [ordered]@{ '@type' = 'Offer'; url = $url; priceCurrency = 'KZT'; price = $price; availability = $(if ($inStock) { 'https://schema.org/InStock' } else { 'https://schema.org/PreOrder' }); seller = @{ '@type' = 'Organization'; name = $myName } } }
    $head = "<link rel=`"canonical`" href=`"$url`">`n<meta property=`"og:type`" content=`"product`"><meta property=`"og:site_name`" content=`"$(Esc-Html $myName)`"><meta property=`"og:title`" content=`"$(Esc-Html "$($rec.n) — $priceTxt")`"><meta property=`"og:description`" content=`"$(Esc-Html $mdesc)`"><meta property=`"og:image`" content=`"$(Esc-Html $img)`"><meta property=`"og:url`" content=`"$url`">`n<script type=`"application/ld+json`">$($ser.Serialize($ld))</script>"
    $specs = ''
    if ($out.specs.Count) {
        $g = $null; $specs = '<h2>Характеристики</h2><table class="specs">'
        foreach ($r in $out.specs) {
            if ($r[0] -and $r[0] -ne $g) { $g = $r[0]; $specs += "<tr><th colspan=`"2`">$(Esc-Html $g)</th></tr>" }
            $specs += "<tr><td>$(Esc-Html $r[1])</td><td>$(Esc-Html $r[2])</td></tr>"
        }
        $specs += '</table>'
    }
    $skuHtml = if ($rec.sku) { ' <span class="sku">Код: ' + (Esc-Html $rec.sku) + '</span>' } else { '' }
    $main = $(if ($cs) { Get-Crumbs $cs } else { '<div class="crumbs"><a href="./">Главная</a>' }) + "<span>›</span>$(Esc-Html $rec.n)</div>" +
        "<div class=`"pd`"><div class=`"gal`"><div class=`"ph`"><img src=`"$(Esc-Html $img)`" alt=`"$(Esc-Html $rec.n)`"></div></div><div><h1>$(Esc-Html $rec.n)</h1>" +
        "<div class=`"meta`"><span class=`"stock`">● $(Esc-Html $status)</span>$skuHtml</div>" +
        "<div class=`"price`">$(Esc-Html $priceTxt)</div><div class=`"call`">Заказ и консультация: <a href=`"tel:+$myTel`">$(Esc-Html $myPhone)</a>, $(Esc-Html $myAddr)</div></div></div>" +
        $(if ($out.desc) { "<h2>Описание</h2><div class=`"desc`">$($out.desc)</div>" }) + $specs
    Write-Page (Join-Path $tovarDir "$($rec.u).html") $title $mdesc $head $main "/p/$($p['id'])"
    $pages["$($rec.u).html"] = 1

    # --- строка для Google Merchant Center (только товары с ценой) ---
    if ($price -gt 0) {
        $ptype = ''; $x = $cs; $chain = @()
        while ($x -and $groups.Contains($x)) { $chain = @($groups[$x].n) + $chain; $x = $groups[$x].parent }
        $ptype = $chain -join ' > '
        $fdesc = Plain $out.desc 4900
        if ($fdesc.Length -lt 30) { $fdesc = "$($rec.n). $ptype. Профессиональное оборудование для кафе, ресторанов и пищевых производств. Купить в $myCity с доставкой по Казахстану." }
        $fi = New-Object Text.StringBuilder
        [void]$fi.Append("<item>`n<g:id>$($p['id'])</g:id>`n<g:title>$(Esc-Html ($(if ($rec.n.Length -gt 150) { $rec.n.Substring(0, 150) } else { $rec.n })))</g:title>`n")
        [void]$fi.Append("<g:description>$(Esc-Html $fdesc)</g:description>`n<g:link>$url</g:link>`n<g:image_link>$(Esc-Html $img)</g:image_link>`n")
        foreach ($ai in @($out.images | Select-Object -Skip 1 -First 10)) { [void]$fi.Append("<g:additional_image_link>$(Esc-Html (Img640 $ai))</g:additional_image_link>`n") }
        [void]$fi.Append("<g:availability>$(if ($inStock) { 'in_stock' } else { 'preorder' })</g:availability>`n")
        if (-not $inStock) { [void]$fi.Append("<g:availability_date>$((Get-Date).AddDays(14).ToString('yyyy-MM-dd'))T00:00+05:00</g:availability_date>`n") }
        [void]$fi.Append("<g:price>$price KZT</g:price>`n<g:condition>new</g:condition>`n<g:identifier_exists>no</g:identifier_exists>`n")
        if ($rec.sku) { [void]$fi.Append("<g:mpn>$(Esc-Html ([string]$rec.sku))</g:mpn>`n") }
        if ($ptype) { [void]$fi.Append("<g:product_type>$(Esc-Html $ptype)</g:product_type>`n<g:custom_label_0>$(Esc-Html $chain[0])</g:custom_label_0>`n") }
        [void]$fi.Append("</item>`n")
        [void]$feed.Append($fi.ToString())
        $feedCount++
    }
}
[void]$feed.Append("</channel>`n</rss>`n")
[IO.File]::WriteAllText((Join-Path $site 'google-feed.xml'), ([regex]::Replace($feed.ToString(), '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')), $utf8)
Write-Host "Фид для Google Merchant: $feedCount товаров (site/google-feed.xml)"
# Удаляем карточки товаров, которых больше нет у поставщика
Get-ChildItem $outDir -Filter *.json | Where-Object { -not $ids.ContainsKey($_.BaseName) } | Remove-Item -Force
Get-ChildItem $tovarDir -Filter *.html | Where-Object { -not $pages.ContainsKey($_.Name) } | Remove-Item -Force

# --- тексты для поиска: как ещё называют товар, города доставки, цены (tools/keywords.json) ---
$kw = @{}
$kwFile = Join-Path $PSScriptRoot 'keywords.json'
if (Test-Path $kwFile) { $kw = $ser.DeserializeObject([IO.File]::ReadAllText($kwFile, [Text.Encoding]::UTF8)) }
$cities = 'Астану, Шымкент, Караганду, Актобе, Атырау, Актау, Павлодар, Усть-Каменогорск, Семей, Костанай, Кызылорду, Тараз, Уральск, Петропавловск, Талдыкорган, Туркестан, Кокшетау, Экибастуз, Жезказган'
function Plural([int]$n, $one, $few, $many) { $a = $n % 10; $b = $n % 100; if ($a -eq 1 -and $b -ne 11) { $one } elseif ($a -ge 2 -and $a -le 4 -and ($b -lt 10 -or $b -ge 20)) { $few } else { $many } }
function Get-AllRecs($slug, $seen) {
    $r = @(); if (-not $seen) { $seen = @{} }
    if ($seen[$slug]) { return $r }; $seen[$slug] = 1
    if ($direct[$slug]) { $r += @($direct[$slug]) }
    foreach ($c in $groups[$slug].ch) { if ($c -and $groups.Contains($c)) { $r += Get-AllRecs $c $seen } }
    return $r
}
function Get-Syn([string]$name) {
    $low = $name.ToLower(); $out = New-Object Collections.ArrayList
    $keys = if ($low -match 'запчаст') { @('запчаст') } else { @($kw.Keys) }
    foreach ($k in $keys) { if ($k -ne '_как' -and $low.Contains($k)) { foreach ($s in $kw[$k]) { if (-not $out.Contains($s)) { [void]$out.Add($s) } } } }
    return $out
}
$seo = [ordered]@{}
foreach ($slug in $groups.Keys) {
    $gr = $groups[$slug]
    $all = @(Get-AllRecs $slug $null)
    $n = $all.Count; if (-not $n) { $n = [int]$gr.cnt }
    $pr = @($all | Where-Object { $_.p -gt 0 } | ForEach-Object { $_.p })
    $range = ''
    if ($pr.Count) { $m = $pr | Measure-Object -Minimum -Maximum; $range = if ($m.Minimum -eq $m.Maximum) { ", цена $(Fmt $m.Minimum) ₸" } else { ", цены от $(Fmt $m.Minimum) до $(Fmt $m.Maximum) ₸" } }
    $nm = Esc-Html $gr.n; $lowN = Esc-Html ($gr.n.Substring(0, 1).ToLower() + $gr.n.Substring(1))
    $syn = @(Get-Syn $gr.n)
    $h = "<div class=`"seo`"><h2>$nm — купить в $myCity с доставкой по Казахстану</h2>" +
        "<p>В каталоге $(Esc-Html $myName) $n $(Plural $n 'товар' 'товара' 'товаров') в категории «$nm»$range. Оборудование для кафе, ресторанов, столовых, пекарен, кондитерских, фастфуда и пищевых производств. Большинство моделей в наличии на складе в $(Esc-Html $myCity) ($(Esc-Html ($myAddr -replace '^г\.\s*[^,]+,\s*', ''))).</p>" +
        "<p>Доставляем $lowN в $cities и другие города Казахстана. Оплата наличными, через Kaspi (перевод, QR, рассрочка) или безналичным расчётом для ТОО и ИП. Поможем подобрать модель под ваше заведение — напишите в WhatsApp или позвоните $(Esc-Html $myPhone).</p>"
    if ($syn.Count) { $h += "<p class=`"syn`">Также ищут: " + (($syn | ForEach-Object { Esc-Html $_ }) -join ', ') + ", $(Esc-Html $syn[0]) купить в $(Esc-Html $myCity), $(Esc-Html $syn[0]) цена.</p>" }
    $seo[$slug] = $h + '</div>'
}
$topLinks = ($cat['top'] | Where-Object { $groups.Contains($_) } | ForEach-Object { "<a href=`"kategoriya/$_.html`">$(Esc-Html $groups[$_].n)</a>" }) -join ', '
$seoHome = "<div class=`"seo`"><h2>Оборудование для общепита в $myCity и по всему Казахстану</h2>" +
    "<p>$(Esc-Html $myName) — магазин профессионального оборудования для кафе, ресторанов, столовых, пекарен, кондитерских, кофеен, фастфуда, мясных цехов и пищевых производств. В каталоге $($products.Count) товаров с ценами: тепловое, холодильное, механическое, барное, упаковочное и нейтральное оборудование, посуда из нержавейки и запчасти.</p>" +
    "<p>Купить оборудование для ресторана или открыть кафе под ключ: поможем подобрать пароконвектомат, печь, тестомес, фритюрницу, холодильный стол или шкаф, мясорубку, вакуумный упаковщик и всё для кухни. Склад и самовывоз — $(Esc-Html $myAddr). Доставка в $cities. Оплата наличными, Kaspi, безнал для ТОО и ИП. Қазақстан бойынша жеткізу.</p>" +
    "<p class=`"syn`">Разделы каталога: $topLinks.</p></div>"
[IO.File]::WriteAllText((Join-Path $site 'seo.json'), $ser.Serialize([ordered]@{ home = $seoHome; c = $seo }), $utf8)
# главная страница без скриптов (для поисковиков) — тот же текст
$html2 = [regex]::Replace($html, '<main id="app" class="wrap">[\s\S]*?</main>', { param($m) "<main id=`"app`" class=`"wrap`">$seoHome</main>" })
[IO.File]::WriteAllText($idx, $html2, $utf8)

# --- страницы категорий kategoriya/<slug>.html ---
$sitemap = New-Object Text.StringBuilder
[void]$sitemap.Append("<?xml version=`"1.0`" encoding=`"UTF-8`"?>`n<urlset xmlns=`"http://www.sitemaps.org/schemas/sitemap/0.9`">`n<url><loc>$siteUrl/</loc><lastmod>$today</lastmod><priority>1.0</priority></url>`n")
foreach ($slug in $groups.Keys) {
    $gr = $groups[$slug]
    $list = if ($direct[$slug]) { @($direct[$slug]) } else { @() }
    $priced = @($list | Where-Object { $_.p -gt 0 } | ForEach-Object { $_.p })
    $from = if ($priced.Count) { " Цены от $(Fmt (($priced | Measure-Object -Minimum).Minimum)) ₸." } else { '' }
    $url = "$siteUrl/kategoriya/$slug.html"
    $title = "$($gr.n) — купить в $myCity, цены | $myName"
    $mdesc = "$($gr.n) в ${myCity}: $($gr.cnt) товаров в каталоге $myName.$from Доставка по Казахстану, тел. $myPhone"
    $head = "<link rel=`"canonical`" href=`"$url`">`n<meta property=`"og:type`" content=`"website`"><meta property=`"og:site_name`" content=`"$(Esc-Html $myName)`"><meta property=`"og:title`" content=`"$(Esc-Html $gr.n)`"><meta property=`"og:description`" content=`"$(Esc-Html $mdesc)`"><meta property=`"og:url`" content=`"$url`">" + $(if ($gr.img) { "<meta property=`"og:image`" content=`"$(Esc-Html $gr.img)`">" })
    $main = (Get-Crumbs $gr.parent) + "<span>›</span>$(Esc-Html $gr.n)</div><h1>$(Esc-Html $gr.n)</h1>"
    if ($gr.ch.Count) { $main += '<ul>' + (($gr.ch | Where-Object { $_ -and $groups.Contains($_) } | ForEach-Object { "<li><a href=`"kategoriya/$_.html`">$(Esc-Html $groups[$_].n)</a></li>" }) -join '') + '</ul>' }
    if ($list.Count) { $main += '<ul>' + (($list | ForEach-Object { "<li><a href=`"tovar/$($_.u).html`">$(Esc-Html $_.n)</a> — $(if ($_.p -gt 0) { "$(Fmt $_.p) ₸" } else { 'цену уточняйте' })</li>" }) -join '') + '</ul>' }
    $main += $seo[$slug]
    Write-Page (Join-Path $katDir "$slug.html") $title $mdesc $head $main "/c/$slug"
    [void]$sitemap.Append("<url><loc>$url</loc><lastmod>$today</lastmod><priority>0.8</priority></url>`n")
}
Get-ChildItem $katDir -Filter *.html | Where-Object { -not $groups.Contains($_.BaseName) } | Remove-Item -Force
foreach ($pf in ($pages.Keys | Sort-Object)) { [void]$sitemap.Append("<url><loc>$siteUrl/tovar/$pf</loc><lastmod>$today</lastmod></url>`n") }
[void]$sitemap.Append('</urlset>')
[IO.File]::WriteAllText((Join-Path $site 'sitemap.xml'), $sitemap.ToString(), $utf8)
[IO.File]::WriteAllText((Join-Path $site 'robots.txt'), "User-agent: *`nAllow: /`nDisallow: /admin.html`n`nSitemap: $siteUrl/sitemap.xml`n", $utf8)

$data = [ordered]@{ updated = $cat['scrapedAt']; markup = $Markup; top = @($cat['top']); groups = $groups; products = $products.ToArray() }
[IO.File]::WriteAllText((Join-Path $site 'data.js'), "window.CATALOG = " + $ser.Serialize($data) + ";", $utf8)
Write-Host ("Готово: {0} товаров, {1} категорий, наценка {2}%, страниц для поиска: {3}" -f $products.Count, $groups.Count, $Markup, ($products.Count + $groups.Count))
