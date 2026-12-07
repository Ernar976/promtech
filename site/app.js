// Правки из админки (site/overrides.json): снять с продажи, наличие, своя цена, своё название.
// Применяются поверх данных поставщика, поэтому не пропадают при автообновлении.
function promtechApplyOverrides(ov) {
  var D = window.CATALOG || { products: [] }, list = (ov && ov.products) || {};
  D.all = D.all || D.products;
  D.all.forEach(function (p) {
    var o = list[p.id];
    if (!o) return;
    if (o.hidden) p.h = 1;
    if (o.n) p.n = o.n;
    if (o.p > 0) { p.p = +o.p; delete p.pt; }
    if (o.st) { p.st = o.st; p.s = !/^(Нет в наличии|Под заказ)/.test(o.st); }
  });
  D.products = D.all.filter(function (p) { return !p.h; });
}

function promtechBoot() {
  "use strict";
  var S = window.SHOP, D = window.CATALOG || { top: [], groups: {}, products: [] };
  var app = document.getElementById("app");
  var PER_PAGE = 24;
  var G = D.groups;

  // ---------- данные ----------
  var byId = {}, direct = {};
  (D.all || D.products).forEach(function (p) { byId[p.id] = p; });
  D.products.forEach(function (p) {
    (p.c || []).forEach(function (c) { (direct[c] = direct[c] || []).push(p); });
  });
  var memo = {};
  function productsOf(slug) {           // товары категории вместе со всеми подкатегориями
    if (memo[slug]) return memo[slug];
    var seen = {}, out = [];
    (function walk(s) {
      (direct[s] || []).forEach(function (p) { if (!seen[p.id]) { seen[p.id] = 1; out.push(p); } });
      ((G[s] || {}).ch || []).forEach(walk);
    })(slug);
    return (memo[slug] = out);
  }
  function countOf(slug) { return productsOf(slug).length; }
  function path(slug) { var a = []; while (slug && G[slug]) { a.unshift(slug); slug = G[slug].parent; } return a; }
  function groupImg(slug) {
    var g = G[slug]; if (g.img) return g.img;
    var p = productsOf(slug)[0]; return p ? img(p.img, 300) : "";
  }

  // ---------- утилиты ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); }
  function money(n, p) { return n > 0 ? Math.round(n).toLocaleString("ru-RU") + " <small>₸</small>" : '<span class="ask">' + esc((p && p.pt) || "Цену уточняйте") + "</span>"; }
  function stock(p, dot) {   // статус наличия — дословно как у поставщика
    var t = p.st || (p.s ? "В наличии" : "Нет в наличии");
    return '<span class="stock' + (p.s ? "" : " no") + '">' + (dot ? "● " : "") + esc(t) + "</span>";
  }
  function moneyTxt(n) { return Math.round(n).toLocaleString("ru-RU") + " ₸"; }
  function img(u, size) { return esc((u || "").replace(/_w\d+_h\d+_/, "_w" + size + "_h" + size + "_")); }
  function purl(p) { return p.u ? "tovar/" + p.u + ".html" : "#/p/" + p.id; }   // отдельная страница товара
  function curl(s) { return "kategoriya/" + s + ".html"; }                      // отдельная страница категории
  function route() { return decodeURIComponent(location.hash.slice(1) || window.ROUTE || "/"); }
  function digits(s) { return String(s).replace(/\D/g, ""); }
  function wa(text) { return "https://wa.me/" + digits(S.whatsapp) + (text ? "?text=" + encodeURIComponent(text) : ""); }
  function toast(t) { var el = document.getElementById("toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.remove("show"); }, 1800); }
  function norm(s) { return String(s).toLowerCase().replace(/ё/g, "е"); }
  function pluralTov(n) { var a = n % 10, b = n % 100; return n + " " + (a === 1 && b !== 11 ? "товар" : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? "товара" : "товаров"); }
  var CART_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CHECK_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="m5 12 5 5 9-10" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ---------- корзина ----------
  var cart = {};
  try { cart = JSON.parse(localStorage.getItem("pt_cart") || "{}"); } catch (e) { cart = {}; }
  function saveCart() {
    Object.keys(cart).forEach(function (id) { if (!byId[id] || byId[id].h || cart[id] < 1) delete cart[id]; });
    localStorage.setItem("pt_cart", JSON.stringify(cart));
    document.getElementById("cart-count").textContent = Object.keys(cart).reduce(function (s, id) { return s + cart[id]; }, 0);
  }
  function addToCart(id, q) { cart[id] = (cart[id] || 0) + (q || 1); saveCart(); toast("Добавлено в корзину"); }

  // ---------- шапка / подвал ----------
  function telLinks(sep) { return S.phones.map(function (p) { return '<a href="tel:+' + digits(p) + '">' + esc(p) + "</a>"; }).join(sep || ""); }
  document.getElementById("tb-hours").textContent = S.address + " · " + S.hours;
  document.getElementById("tb-phones").innerHTML = telLinks() + '<a href="' + wa() + '" target="_blank" rel="noopener">WhatsApp</a>';
  document.getElementById("ftr-slogan").textContent = S.slogan;
  document.getElementById("ftr-contacts").innerHTML = "<h4>Контакты</h4>" + telLinks() +
    '<a href="' + wa() + '" target="_blank" rel="noopener">WhatsApp</a>' +
    (S.email ? '<a href="mailto:' + esc(S.email) + '">' + esc(S.email) + "</a>" : "") +
    '<p class="muted">' + esc(S.address) + "<br>" + esc(S.hours) + "</p>";
  document.getElementById("copy").textContent = "© " + new Date().getFullYear() + " " + S.name + ". Все цены указаны в тенге." + (D.updated ? " Цены обновлены " + new Date(D.updated).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + "." : "");
  document.getElementById("wa-float").href = wa("Здравствуйте! Интересует оборудование.");

  // Меню «Каталог» — порядок категорий как у поставщика
  var mega = document.getElementById("mega"), btnCat = document.getElementById("btn-cat");
  mega.innerHTML = '<div class="wrap mega-in">' + D.top.map(function (s) {
    var g = G[s];
    return '<div class="mg"><a class="mg-top" href="' + esc(curl(s)) + '">' + esc(g.n) + "<span>" + countOf(s) + "</span></a>" +
      (g.ch || []).map(function (c) { return '<a class="mg-sub" href="' + esc(curl(c)) + '">' + esc(G[c].n) + "</a>"; }).join("") + "</div>";
  }).join("") + "</div>";
  function toggleMega(open) { mega.hidden = !open; btnCat.setAttribute("aria-expanded", open); }
  btnCat.onclick = function () { toggleMega(mega.hidden); };
  mega.onclick = function (e) { if (e.target.closest("a")) toggleMega(false); };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") toggleMega(false); });

  document.getElementById("search-form").onsubmit = function (e) {
    e.preventDefault();
    location.hash = "#/search/" + encodeURIComponent(document.getElementById("search-input").value.trim());
  };

  // ---------- шаблоны ----------
  function card(p) {
    var inC = cart[p.id];
    return '<div class="card">' +
      '<a class="ph" href="' + esc(purl(p)) + '"><img loading="lazy" src="' + img(p.img, 300) + '" alt="' + esc(p.n) + '"></a>' +
      '<div class="bd">' +
      stock(p) +
      '<a class="nm" href="' + esc(purl(p)) + '">' + esc(p.n) + "</a>" +
      (p.sku ? '<span class="sku">Код: ' + esc(p.sku) + "</span>" : "") +
      '<div class="ft"><span class="price">' + money(p.p, p) + "</span>" +
      '<button class="add' + (inC ? " in" : "") + '" data-add="' + p.id + '" aria-label="В корзину">' + (inC ? CHECK_SVG : CART_SVG) + "</button></div></div></div>";
  }
  function tiles(slugs) {
    return '<div class="cat-grid">' + slugs.map(function (s) {
      var u = groupImg(s);
      return '<a class="cat-tile" href="' + esc(curl(s)) + '"><div class="ph">' + (u ? '<img loading="lazy" src="' + esc(u) + '" alt="">' : "") + "</div><b>" + esc(G[s].n) + "</b><span>" + pluralTov(countOf(s)) + "</span></a>";
    }).join("") + "</div>";
  }
  function crumbs(items) {
    return '<div class="crumbs"><a href="#/">Главная</a>' + items.map(function (i) {
      return "<span>›</span>" + (i[1] ? '<a href="' + i[1] + '">' + esc(i[0]) + "</a>" : esc(i[0]));
    }).join("") + "</div>";
  }
  function catCrumbs(slug, last) {
    var items = [["Товары", "#/catalog"]];
    path(slug).forEach(function (s, i, a) { items.push([G[s].n, (i < a.length - 1 || last) ? curl(s) : null]); });
    if (last) items.push([last]);
    return crumbs(items);
  }
  function sidebar(active) {
    var open = {}; path(active).forEach(function (s) { open[s] = 1; });
    function item(s, lvl) {
      var g = G[s], html = '<a class="lv' + lvl + (s === active ? " on" : "") + '" href="' + esc(curl(s)) + '">' + esc(g.n) + "<span>" + countOf(s) + "</span></a>";
      if (open[s] && g.ch && g.ch.length) html += g.ch.map(function (c) { return item(c, lvl + 1); }).join("");
      return html;
    }
    return '<aside class="side"><h4>Категории</h4><a href="#/catalog"' + (!active ? ' class="on"' : "") + ">Все товары<span>" + D.products.length + "</span></a>" +
      D.top.map(function (s) { return item(s, 0); }).join("") + "</aside>";
  }

  var state = { sort: "pop", stock: false };
  function listing(o) {
    var arr = o.list.slice();
    if (state.stock) arr = arr.filter(function (p) { return p.s; });
    if (state.sort === "asc") arr.sort(function (a, b) { return (a.p || 1e12) - (b.p || 1e12); });
    if (state.sort === "desc") arr.sort(function (a, b) { return b.p - a.p; });
    if (state.sort === "name") arr.sort(function (a, b) { return a.n.localeCompare(b.n, "ru"); });
    var pages = Math.max(1, Math.ceil(arr.length / PER_PAGE)), page = Math.min(Math.max(1, o.page || 1), pages);
    var slice = arr.slice((page - 1) * PER_PAGE, page * PER_PAGE), pager = "";
    if (pages > 1) {
      pager = '<div class="pager">';
      for (var i = 1; i <= pages; i++) {
        if (i === 1 || i === pages || Math.abs(i - page) <= 2) pager += i === page ? '<span class="on">' + i + "</span>" : '<a href="' + o.base + "/" + i + '">' + i + "</a>";
        else if (Math.abs(i - page) === 3) pager += "<span>…</span>";
      }
      pager += "</div>";
    }
    app.innerHTML = o.crumbs + "<h1>" + esc(o.title) + "</h1>" +
      '<div class="listing">' + sidebar(o.active) + "<section>" + (o.top || "") +
      '<div class="toolbar"><span class="muted">' + pluralTov(arr.length) + "</span>" +
      '<div style="display:flex;gap:14px;flex-wrap:wrap"><label><input type="checkbox" id="f-stock"' + (state.stock ? " checked" : "") + "> Только в наличии</label>" +
      '<label>Сортировка <select id="f-sort">' +
      [["pop", "по умолчанию"], ["asc", "сначала дешевле"], ["desc", "сначала дороже"], ["name", "по названию"]].map(function (x) {
        return '<option value="' + x[0] + '"' + (state.sort === x[0] ? " selected" : "") + ">" + x[1] + "</option>";
      }).join("") + "</select></label></div></div>" +
      (slice.length ? '<div class="grid">' + slice.map(card).join("") + "</div>" : '<div class="empty">Ничего не найдено. <a href="' + wa("Здравствуйте! Ищу: " + o.title) + '" style="color:var(--accent-d)">Напишите нам в WhatsApp</a> — подберём.</div>') +
      pager + '<div id="seo-box"></div></section></div>';
    if (o.active) seoText(function (j) { return j.c && j.c[o.active]; });
    document.getElementById("f-sort").onchange = function () { state.sort = this.value; render(true); };
    document.getElementById("f-stock").onchange = function () { state.stock = this.checked; render(true); };
  }

  // Текст для поисковиков (site/seo.json): другие названия товара, города доставки, цены
  var seoCache = null;
  function seoText(pick) {
    var at = route();
    function put(j) { var box = document.getElementById("seo-box"), h = j && pick(j); if (box && h && route() === at) box.innerHTML = h; }
    if (seoCache) return put(seoCache);
    fetch("seo.json?v=" + encodeURIComponent(D.updated || "")).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { seoCache = j; put(j); }).catch(function () { });
  }

  // ---------- страницы ----------
  function home() {
    var inStock = D.products.filter(function (p) { return p.s; }).length;
    var hits = D.products.filter(function (p) { return p.s && p.p > 0; }).slice(0, 12);
    app.innerHTML =
      '<section class="hero"><div style="position:relative;z-index:1"><h1>Оборудование для общепита и пищевых производств</h1>' +
      "<p>" + esc(S.slogan) + ". Подбор, доставка по Казахстану, гарантия.</p>" +
      '<div class="hero-btns"><a class="btn" href="#/catalog">Перейти в каталог</a><a class="btn ghost" href="' + wa("Здравствуйте! Помогите подобрать оборудование.") + '" target="_blank" rel="noopener">Консультация в WhatsApp</a></div></div>' +
      '<div class="hero-stats"><div><b>' + D.products.length.toLocaleString("ru-RU") + "</b><span>товаров в каталоге</span></div><div><b>" + D.top.length + "</b><span>категорий</span></div>" +
      "<div><b>" + inStock.toLocaleString("ru-RU") + "</b><span>в наличии</span></div><div><b>РК</b><span>доставка по всему Казахстану</span></div></div></section>" +
      '<div class="perks">' +
      '<div class="perk"><i>✓</i><div><b>Гарантия</b><span>на всё оборудование</span></div></div>' +
      '<div class="perk"><i>⛟</i><div><b>Доставка</b><span>по Алматы и всему РК</span></div></div>' +
      '<div class="perk"><i>₸</i><div><b>Любая оплата</b><span>наличные, Kaspi, безнал</span></div></div>' +
      '<div class="perk"><i>☏</i><div><b>Консультация</b><span>поможем с выбором</span></div></div></div>' +
      "<h2>Категории товаров</h2>" + tiles(D.top) +
      "<h2>Популярные товары</h2><div class=\"grid\">" + hits.map(card).join("") + "</div>" + '<div id="seo-box"></div>';
    seoText(function (j) { return j.home; });
  }

  function product(id) {
    var p = byId[id];
    if (!p) { app.innerHTML = '<div class="empty" style="margin-top:30px">Товар не найден. <a href="#/catalog">В каталог</a></div>'; return; }
    if (p.h) { app.innerHTML = '<div class="empty" style="margin-top:30px">Товар «' + esc(p.n) + '» снят с продажи. <a href="#/catalog" style="color:var(--accent-d)">Посмотреть другие товары</a> или <a href="' + wa("Здравствуйте! Интересует: " + p.n) + '" style="color:var(--accent-d)">спросите нас в WhatsApp</a> — подберём замену.</div>'; return; }
    var cslug = (p.c || [])[0];
    var same = cslug ? productsOf(cslug).filter(function (x) { return x.id !== p.id; }).slice(0, 8) : [];
    app.innerHTML = (cslug ? catCrumbs(cslug, p.n) : crumbs([[p.n]])) +
      '<div class="pd"><div class="gal"><div class="ph"><img id="main-img" src="' + img(p.img, 640) + '" alt="' + esc(p.n) + '"></div><div class="thumbs" id="thumbs"></div></div><div>' +
      "<h1>" + esc(p.n) + "</h1>" +
      '<div class="meta">' + stock(p, true) +
      (p.sku ? '<span class="sku">Код: ' + esc(p.sku) + "</span>" : "") + "</div>" +
      '<div class="price">' + money(p.p, p) + "</div>" +
      '<div class="acts"><div class="qty"><button data-q="-1" aria-label="Меньше">−</button><input id="q" value="1" inputmode="numeric" aria-label="Количество"><button data-q="1" aria-label="Больше">+</button></div>' +
      '<button class="btn" id="buy">В корзину</button>' +
      '<a class="btn wa" target="_blank" rel="noopener" href="' + wa("Здравствуйте! Хочу заказать: " + p.n + (p.sku ? " (код " + p.sku + ")" : "") + " — " + (p.p ? moneyTxt(p.p) : "цена?")) + '">Заказать в WhatsApp</a></div>' +
      '<div class="note"><ul style="margin:0"><li>Доставка по Алматы и во все города Казахстана</li><li>Оплата: наличные, Kaspi, безналичный расчёт</li><li>Гарантия, помощь с подключением</li></ul></div>' +
      '<div class="call">Есть вопросы? <a href="tel:+' + digits(S.phones[0]) + '">' + esc(S.phones[0]) + "</a></div>" +
      "</div></div>" +
      '<div class="tabs" id="tabs"><div class="tab-h"><button class="on" data-tab="desc">Описание</button><button data-tab="specs">Характеристики</button><button data-tab="dlv">Доставка и оплата</button></div>' +
      '<div class="tab-b" id="tab-b"><p class="muted">Загрузка…</p></div></div>' +
      (same.length ? "<h2>Похожие товары</h2><div class=\"grid\">" + same.map(card).join("") + "</div>" : "") +
      '<p class="seo">' + esc(p.n) + " — купить в " + esc(S.city) + (p.p ? " по цене " + moneyTxt(p.p) : "") + " в магазине " + esc(S.name) + ". Доставка в Астану, Шымкент, Караганду, Актобе, Атырау и другие города Казахстана. Оплата наличными, Kaspi или безнал для ТОО и ИП." +
      (cslug ? ' Другие товары категории: <a href="' + esc(curl(cslug)) + '">' + esc(G[cslug].n) + "</a>." : "") + "</p>";
    var q = document.getElementById("q");
    app.querySelectorAll("[data-q]").forEach(function (b) { b.onclick = function () { q.value = Math.max(1, (parseInt(q.value, 10) || 1) + +b.dataset.q); }; });
    document.getElementById("buy").onclick = function () { addToCart(p.id, Math.max(1, parseInt(q.value, 10) || 1)); };

    var det = { images: [p.img], specs: [], desc: "" };
    function specsHtml() {
      if (!det.specs.length) return '<p class="muted">Характеристики указаны в описании товара.</p>';
      var g = null, h = '<table class="specs">';
      det.specs.forEach(function (r) {
        if (r[0] && r[0] !== g) { g = r[0]; h += '<tr><th colspan="2">' + esc(g) + "</th></tr>"; }
        h += "<tr><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td></tr>";
      });
      return h + "</table>";
    }
    var tabs = {
      desc: function () { return det.desc ? '<div class="desc">' + det.desc + "</div>" : '<p class="muted">Описание уточняйте у менеджера.</p>'; },
      specs: specsHtml,
      dlv: function () { return deliveryHtml(); }
    };
    var tb = document.getElementById("tab-b"), cur = "desc";
    function showTab(t) {
      cur = t; tb.innerHTML = tabs[t]();
      app.querySelectorAll("[data-tab]").forEach(function (b) { b.classList.toggle("on", b.dataset.tab === t); });
    }
    app.querySelectorAll("[data-tab]").forEach(function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });
    function gallery() {
      var th = document.getElementById("thumbs"), main = document.getElementById("main-img");
      if (!th) return;
      th.innerHTML = det.images.length > 1 ? det.images.map(function (u, i) { return '<button class="' + (i ? "" : "on") + '" data-i="' + i + '"><img src="' + img(u, 150) + '" alt=""></button>'; }).join("") : "";
      th.querySelectorAll("button").forEach(function (b) {
        b.onclick = function () { main.src = img(det.images[+b.dataset.i], 640); th.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); }); };
      });
    }
    fetch("products/" + p.id + ".json?v=" + encodeURIComponent(D.updated || "")).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || route() !== "/p/" + p.id) return;
      det = { images: d.images && d.images.length ? d.images : [p.img], specs: d.specs || [], desc: d.desc || "" };
      gallery(); showTab(cur);
    }).catch(function () { showTab(cur); });
  }

  function cartPage() {
    var ids = Object.keys(cart);
    if (!ids.length) { app.innerHTML = crumbs([["Корзина"]]) + "<h1>Корзина</h1><div class=\"empty\">Корзина пуста. <a href=\"#/catalog\" style=\"color:var(--accent-d)\">Перейти в каталог</a></div>"; return; }
    var total = 0, unpriced = false;
    var rows = ids.map(function (id) {
      var p = byId[id], q = cart[id]; total += p.p * q; if (!p.p) unpriced = true;
      return '<div class="ci"><img src="' + img(p.img, 200) + '" alt=""><div><a class="nm" href="' + esc(purl(p)) + '">' + esc(p.n) + "</a><div class=\"sku\">" + (p.p ? moneyTxt(p.p) + " / шт." : esc(p.pt || "Цену уточняйте")) + " · " + esc(p.st || "") + "</div></div>" +
        '<div class="qty"><button data-cq="-1" data-id="' + id + '">−</button><input value="' + q + '" data-ci="' + id + '"><button data-cq="1" data-id="' + id + '">+</button></div>' +
        '<div class="sum">' + (p.p ? moneyTxt(p.p * q) : "—") + '</div><button class="rm" data-rm="' + id + '" aria-label="Удалить">×</button></div>';
    }).join("");
    app.innerHTML = crumbs([["Корзина"]]) + "<h1>Корзина</h1><div class=\"cart\"><div class=\"cart-items\">" + rows + "</div>" +
      '<form class="order" id="order"><div class="muted">Итого (' + pluralTov(ids.reduce(function (s, id) { return s + cart[id]; }, 0)) + ")</div>" +
      '<div class="tot"><span>К оплате</span><span>' + moneyTxt(total) + (unpriced ? "*" : "") + "</span></div>" +
      (unpriced ? '<div class="sku">* цену части товаров уточнит менеджер</div>' : "") +
      '<label for="o-name">Имя</label><input id="o-name" required autocomplete="name">' +
      '<label for="o-phone">Телефон</label><input id="o-phone" required type="tel" autocomplete="tel" placeholder="+7">' +
      '<label for="o-city">Город доставки</label><input id="o-city" value="' + esc(S.city) + '">' +
      '<label for="o-com">Комментарий</label><textarea id="o-com" rows="2"></textarea>' +
      '<button class="btn wa" type="submit">Оформить заказ в WhatsApp</button>' +
      '<p class="sku" style="margin:10px 0 0">Менеджер свяжется с вами для подтверждения наличия и доставки.</p></form></div>';
    app.querySelectorAll("[data-cq]").forEach(function (b) { b.onclick = function () { cart[b.dataset.id] = Math.max(1, cart[b.dataset.id] + +b.dataset.cq); saveCart(); cartPage(); }; });
    app.querySelectorAll("[data-ci]").forEach(function (i) { i.onchange = function () { cart[i.dataset.ci] = Math.max(1, parseInt(i.value, 10) || 1); saveCart(); cartPage(); }; });
    app.querySelectorAll("[data-rm]").forEach(function (b) { b.onclick = function () { delete cart[b.dataset.rm]; saveCart(); cartPage(); }; });
    document.getElementById("order").onsubmit = function (e) {
      e.preventDefault();
      var lines = ids.map(function (id, i) { var p = byId[id]; return (i + 1) + ". " + p.n + (p.sku ? " (код " + p.sku + ")" : "") + " — " + cart[id] + " шт." + (p.p ? " × " + moneyTxt(p.p) : ""); });
      var txt = "Заказ с сайта " + S.name + "\n\n" + lines.join("\n") + "\n\nИтого: " + moneyTxt(total) + (unpriced ? " + товары по запросу" : "") +
        "\n\nИмя: " + document.getElementById("o-name").value + "\nТелефон: " + document.getElementById("o-phone").value +
        "\nГород: " + document.getElementById("o-city").value + (document.getElementById("o-com").value ? "\nКомментарий: " + document.getElementById("o-com").value : "");
      window.open(wa(txt), "_blank");
    };
  }

  function deliveryHtml() {
    return "<h3>Доставка</h3><ul><li>По " + esc(S.city) + " — доставка до вашего заведения, срок и стоимость уточняйте у менеджера</li><li>По Казахстану — транспортными компаниями до вашего города</li><li>Самовывоз — " + esc(S.address) + "</li></ul>" +
      "<h3>Оплата</h3><ul><li>Наличными при получении</li><li>Kaspi (перевод, Kaspi QR, рассрочка/кредит)</li><li>Безналичный расчёт для юридических лиц</li></ul>" +
      "<h3>Гарантия</h3><p>На оборудование действует гарантия. Сохраняйте документы о покупке.</p>" +
      '<h3>Возврат и обмен</h3><p>14 дней по закону РК, обратную доставку оплачивает покупатель. <a href="vozvrat.html" style="color:var(--accent-d)">Подробные условия возврата</a></p>';
  }
  function textPage(kind) {
    var html = {
      about: "<h1>О компании " + esc(S.name) + "</h1><p>" + esc(S.name) + " — поставщик профессионального оборудования для кафе, ресторанов, столовых, пекарен, кондитерских и пищевых производств.</p>" +
        "<p>В каталоге — более " + Math.floor(D.products.length / 100) * 100 + " позиций: тепловое, холодильное, механическое, барное и нейтральное оборудование, а также запчасти.</p>" +
        "<ul><li>Поможем подобрать оборудование под ваш проект и бюджет</li><li>Доставим в любой город Казахстана</li><li>Работаем с физическими и юридическими лицами</li></ul>",
      delivery: "<h1>Доставка и оплата</h1>" + deliveryHtml(),
      contacts: "<h1>Контакты</h1><div class=\"contacts-grid\"><div><b>Телефон</b>" + telLinks("<br>") + "</div><div><b>WhatsApp</b><a href=\"" + wa() + "\" target=\"_blank\" rel=\"noopener\" style=\"color:var(--accent-d)\">Написать в WhatsApp</a></div>" +
        "<div><b>Адрес</b>" + esc(S.address) + "</div><div><b>Режим работы</b>" + esc(S.hours) + "</div>" +
        (S.email ? "<div><b>E-mail</b><a href=\"mailto:" + esc(S.email) + "\">" + esc(S.email) + "</a></div>" : "") +
        (S.instagram ? "<div><b>Instagram</b><a href=\"https://instagram.com/" + esc(S.instagram) + "\" target=\"_blank\" rel=\"noopener\">@" + esc(S.instagram) + "</a></div>" : "") + "</div>" +
        '<iframe class="map" title="Карта" loading="lazy" src="https://maps.google.com/maps?q=' + encodeURIComponent(S.address) + '&z=15&output=embed"></iframe>'
    }[kind];
    var title = { about: "О компании", delivery: "Доставка и оплата", contacts: "Контакты" }[kind];
    document.title = title + " | " + S.name;
    app.innerHTML = crumbs([[title]]) + '<div class="page">' + html + "</div>";
  }

  // ---------- роутер ----------
  function render(keepScroll) {
    var h = route().split("/").filter(Boolean);
    var r = h[0] || "", a = h[1];
    if (r === "c" && G[a]) {
      var g = G[a];
      document.title = g.n + " — купить в " + S.city + ", цены | " + S.name;
      listing({ title: g.n, list: productsOf(a), crumbs: catCrumbs(a), active: a, base: "#/c/" + a, page: parseInt(h[2], 10),
        top: g.ch && g.ch.length ? tiles(g.ch) + '<div style="height:20px"></div>' : "" });
    } else if (r === "catalog") {
      document.title = "Каталог | " + S.name;
      listing({ title: "Товары и услуги", list: D.products, crumbs: crumbs([["Товары"]]), active: null, base: "#/catalog", page: parseInt(a, 10) });
    } else if (r === "search") {
      var q = a || "", words = norm(q).split(/\s+/).filter(Boolean);
      document.getElementById("search-input").value = q;
      var res = D.products.filter(function (p) { var t = norm(p.n + " " + p.sku); return words.every(function (w) { return t.indexOf(w) >= 0; }); });
      document.title = "Поиск: " + q + " | " + S.name;
      listing({ title: "Поиск: «" + q + "»", list: res, crumbs: crumbs([["Поиск"]]), active: null, base: "#/search/" + encodeURIComponent(q), page: parseInt(h[2], 10) });
    } else if (r === "p") {
      var pp = byId[a];
      document.title = pp ? pp.n + " — купить в " + S.city + ", цена " + (pp.p ? moneyTxt(pp.p) : "по запросу") + " | " + S.name : "Товар | " + S.name;
      product(a);
    }
    else if (r === "cart") { document.title = "Корзина | " + S.name; cartPage(); }
    else if (r === "about" || r === "delivery" || r === "contacts") textPage(r);
    else { document.title = "Оборудование для кафе, ресторанов и пекарен в " + S.city + " — " + S.name; home(); }
    toggleMega(false);
    if (keepScroll !== true) window.scrollTo(0, 0);
  }

  app.addEventListener("click", function (e) {
    var b = e.target.closest("[data-add]");
    if (b) { addToCart(b.dataset.add); b.classList.add("in"); b.innerHTML = CHECK_SVG; }
  });
  window.addEventListener("hashchange", render);
  saveCart();
  render();
}

// Сначала забираем свежие правки из админки, потом показываем каталог.
(function () {
  var started = false;
  function go(ov) {
    if (started) return;
    started = true;
    try { promtechApplyOverrides(ov); } catch (e) { }
    promtechBoot();
  }
  setTimeout(function () { go(null); }, 4000);   // если файл правок не загрузился — показываем как есть
  try {
    fetch("overrides.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(go, function () { go(null); });
  } catch (e) { go(null); }
})();
