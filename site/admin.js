// Админка PromTech: правки товаров сохраняются в site/overrides.json в хранилище GitHub.
// Сайт применяет их поверх данных поставщика (см. promtechApplyOverrides в app.js).
(function () {
  "use strict";
  var REPO = "Ernar976/promtech", FILE = "site/overrides.json", BRANCH = "main";
  var API = "https://api.github.com/repos/" + REPO;
  var PER_PAGE = 40;
  var STATUSES = ["В наличии", "Нет в наличии", "Под заказ"];

  var C = window.CATALOG || { products: [], groups: {}, top: [] };
  var P = C.products, G = C.groups;
  var ACCESS = "site/admin-access.json";   // зашифрованный ключ GitHub (расшифровывается логином и паролем)
  var token = localStorage.getItem("pt_admin_token") || sessionStorage.getItem("pt_admin_token") || "";
  if (token && !/^[A-Za-z0-9_]+$/.test(token)) {   // испорченный сохранённый ключ — забываем
    token = ""; localStorage.removeItem("pt_admin_token"); sessionStorage.removeItem("pt_admin_token");
  }
  var saved = {}, edits = {}, sha = null, page = 1;

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); }
  function money(n) { return n > 0 ? Math.round(n).toLocaleString("ru-RU") + " ₸" : "цену уточняйте"; }
  function norm(s) { return String(s || "").toLowerCase().replace(/ё/g, "е"); }
  function img(u) { return (u || "").replace(/_w\d+_h\d+_/, "_w150_h150_"); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function same(a, b) { return JSON.stringify(a || null) === JSON.stringify(b || null); }
  function show(el, text, kind) { el.textContent = text; el.className = "msg show " + (kind || ""); }
  function hide(el) { el.className = "msg"; }

  // ---------- GitHub ----------
  function gh(path, opt) {
    opt = opt || {};
    opt.headers = { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json" };
    if (opt.body) opt.headers["Content-Type"] = "application/json";
    opt.cache = "no-store";
    return fetch(API + path, opt).then(function (r) {
      if (r.ok) return r.json();
      return r.json().catch(function () { return {}; }).then(function (j) {
        var e = new Error(j.message || "Ошибка GitHub"); e.status = r.status; throw e;
      });
    });
  }
  function b64encode(s) { return btoa(unescape(encodeURIComponent(s))); }
  function b64decode(s) { return decodeURIComponent(escape(atob(s.replace(/\s/g, "")))); }
  function loadOverrides() {
    return gh("/contents/" + FILE + "?ref=" + BRANCH).then(function (f) {
      sha = f.sha;
      var j = JSON.parse(b64decode(f.content) || "{}");
      return j.products || {};
    }, function (e) {
      if (e.status === 404) { sha = null; return {}; }
      throw e;
    });
  }
  function errText(e) {
    if (e.status === 401) return "Ключ не подходит или удалён. Создайте новый ключ и войдите снова.";
    if (e.status === 403 || e.status === 404) return "У ключа нет доступа к сайту. При создании ключа должна стоять галочка public_repo, вход — под аккаунтом Ernar976.";
    if (e.status === 409) return "Файл правок только что изменился. Нажмите «Сохранить» ещё раз.";
    return "Не получилось: " + e.message + (e.status ? " (" + e.status + ")" : "") + ". Проверьте интернет и попробуйте ещё раз.";
  }

  // ---------- шифрование ключа логином и паролем (WebCrypto: PBKDF2 + AES-GCM) ----------
  var te = new TextEncoder(), td = new TextDecoder();
  function toB64(buf) { var s = "", a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function fromB64(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function deriveKey(user, pass, salt, iter) {
    return crypto.subtle.importKey("raw", te.encode(user.trim().toLowerCase() + "\n" + pass), "PBKDF2", false, ["deriveKey"])
      .then(function (base) {
        return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      });
  }
  function encryptToken(tok, user, pass) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 310000;
    return deriveKey(user, pass, salt, iter)
      .then(function (k) { return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, te.encode(tok)); })
      .then(function (ct) { return { v: 1, iter: iter, salt: toB64(salt), iv: toB64(iv), data: toB64(ct) }; });
  }
  function decryptToken(acc, user, pass) {
    return deriveKey(user, pass, fromB64(acc.salt), acc.iter)
      .then(function (k) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(acc.iv) }, k, fromB64(acc.data)); })
      .then(function (pt) { return td.decode(pt); });
  }
  function loadAccess() {   // берём с сайта; если не нашли — из GitHub (сразу после настройки сайт ещё не обновился)
    return fetch("admin-access.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) {
        if (j && j.data) return j;
        return fetch("https://raw.githubusercontent.com/" + REPO + "/" + BRANCH + "/" + ACCESS + "?t=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
      });
  }
  function saveAccess(acc) {
    return gh("/contents/" + ACCESS + "?ref=" + BRANCH).then(function (f) { return f.sha; }, function (e) { if (e.status === 404) return null; throw e; })
      .then(function (s) {
        return gh("/contents/" + ACCESS, { method: "PUT", body: JSON.stringify({ message: "Админка: настройка входа", content: b64encode(JSON.stringify(acc) + "\n"), sha: s || undefined, branch: BRANCH }) });
      });
  }

  // ---------- вход ----------
  function screen(name) {
    ["login", "setup", "panel"].forEach(function (s) { $(s).hidden = s !== name; });
    $("btn-save").hidden = name !== "panel";
  }
  function remember(tok, keep) {
    localStorage.removeItem("pt_admin_token"); sessionStorage.removeItem("pt_admin_token");
    (keep ? localStorage : sessionStorage).setItem("pt_admin_token", tok);
  }
  function openPanel(tok) {   // проверяем ключ и загружаем правки
    token = tok;
    return gh("").then(function (repo) {
      if (!repo.permissions || !repo.permissions.push) { var e = new Error("no push"); e.status = 403; throw e; }
      return loadOverrides();
    }).then(function (ov) {
      saved = ov; edits = clone(ov);
      screen("panel"); fillCats(); draw();
    });
  }
  function login(e) {
    if (e) e.preventDefault();
    var msg = $("login-msg"), btn = $("btn-login"); hide(msg);
    var user = $("l-user").value, pass = $("l-pass").value;
    if (!user.trim() || !pass) { show(msg, "Введите логин и пароль.", "err"); return; }
    btn.disabled = true; btn.textContent = "Вхожу…";
    loadAccess().then(function (acc) {
      if (!acc) { var x = new Error("no access"); x.code = "nosetup"; throw x; }
      return decryptToken(acc, user, pass).catch(function () { var x = new Error("bad"); x.code = "bad"; throw x; });
    }).then(function (tok) {
      remember(tok, $("l-remember").checked);
      return openPanel(tok);
    }).catch(function (x) {
      if (x.code === "bad") show(msg, "Неверный логин или пароль.", "err");
      else if (x.code === "nosetup") show(msg, "Вход ещё не настроен. Нажмите «Настроить вход» ниже.", "err");
      else show(msg, errText(x), "err");
    }).then(function () { btn.disabled = false; btn.textContent = "Войти"; });
  }
  $("login-form").onsubmit = login;

  var changing = false;   // true — меняем логин/пароль уже вошедшего пользователя (ключ не нужен)
  function openSetup(change) {
    changing = !!change;
    $("setup-title").textContent = change ? "Смена логина и пароля" : "Настройка входа";
    $("setup-token").hidden = changing;
    hide($("setup-msg"));
    screen("setup");
  }
  $("go-setup").onclick = function (e) { e.preventDefault(); openSetup(false); };
  $("go-login").onclick = function (e) { e.preventDefault(); if (changing) screen("panel"); else screen("login"); };
  $("btn-chpass").onclick = function () { openSetup(true); };
  $("btn-setup").onclick = function () {
    var msg = $("setup-msg"), btn = $("btn-setup"); hide(msg);
    // убираем пробелы, переносы и невидимые символы, которые часто попадают при копировании
    var tok = changing ? token : $("s-token").value.replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, "");
    var user = $("s-user").value.trim(), p1 = $("s-pass").value, p2 = $("s-pass2").value;
    if (!tok) { show(msg, "Вставьте ключ GitHub.", "err"); return; }
    if (!/^[A-Za-z0-9_]+$/.test(tok)) {
      show(msg, "Это не похоже на ключ GitHub: в нём есть русские буквы или другие лишние символы. Ключ состоит только из латинских букв и цифр и начинается с ghp_ (например ghp_A1b2C3…). Скопируйте его на странице GitHub заново и вставьте в поле «Ключ GitHub».", "err");
      return;
    }
    if (user.length < 3) { show(msg, "Логин — не короче 3 символов.", "err"); return; }
    if (p1.length < 8) { show(msg, "Пароль — не короче 8 символов.", "err"); return; }
    if (p1 !== p2) { show(msg, "Пароли не совпадают.", "err"); return; }
    btn.disabled = true; btn.textContent = "Сохраняю…";
    token = tok;
    gh("").then(function (repo) {
      if (!repo.permissions || !repo.permissions.push) { var e = new Error("no push"); e.status = 403; throw e; }
      return encryptToken(tok, user, p1);
    }).then(saveAccess).then(function () {
      remember(tok, true);
      $("s-token").value = ""; $("s-pass").value = ""; $("s-pass2").value = "";
      return openPanel(tok);
    }).then(function () {
      show($("msg"), "Готово! Теперь входите по логину «" + user + "» и вашему паролю — с любого телефона или компьютера (на других устройствах заработает через 1–3 минуты).", "ok");
    }).catch(function (e) {
      show(msg, errText(e), "err");
    }).then(function () { btn.disabled = false; btn.textContent = "Сохранить и войти"; });
  };

  $("btn-logout").onclick = function () {
    if (dirtyCount() && !confirm("Есть несохранённые изменения. Всё равно выйти?")) return;
    localStorage.removeItem("pt_admin_token"); sessionStorage.removeItem("pt_admin_token"); token = ""; location.reload();
  };

  // ---------- список ----------
  function descendants(slug) {
    var out = {};
    (function walk(s) { out[s] = 1; ((G[s] || {}).ch || []).forEach(walk); })(slug);
    return out;
  }
  function fillCats() {
    var h = '<option value="">Все категории</option>';
    (C.top || []).forEach(function (s) {
      if (!G[s]) return;
      h += '<option value="' + esc(s) + '">' + esc(G[s].n) + "</option>";
      (G[s].ch || []).forEach(function (c) { if (G[c]) h += '<option value="' + esc(c) + '">— ' + esc(G[c].n) + "</option>"; });
    });
    $("cat").innerHTML = h;
  }
  function eff(p) {   // как товар выглядит на сайте с учётом правок
    var o = edits[p.id] || {};
    return { n: o.n || p.n, p: o.p > 0 ? +o.p : p.p, st: o.st || p.st, hidden: !!o.hidden };
  }
  function filtered() {
    var words = norm($("q").value).split(/\s+/).filter(Boolean);
    var cat = $("cat").value, inCat = cat ? descendants(cat) : null, mode = $("mode").value;
    return P.filter(function (p) {
      var o = edits[p.id], e = eff(p);
      if (inCat && !(p.c || []).some(function (c) { return inCat[c]; })) return false;
      if (mode === "changed" && !o) return false;
      if (mode === "hidden" && !e.hidden) return false;
      if (mode === "nostock" && !/^(Нет в наличии|Под заказ)/.test(e.st)) return false;
      if (words.length) { var t = norm(e.n + " " + p.n + " " + (p.sku || "")); if (!words.every(function (w) { return t.indexOf(w) >= 0; })) return false; }
      return true;
    });
  }
  function itemHtml(p) {
    var o = edits[p.id] || {}, e = eff(p), changed = !same(edits[p.id], saved[p.id]);
    var tags = (e.hidden ? '<span class="tag no">снят с продажи</span>' : "") +
      '<span class="tag ' + (/^(Нет в наличии|Под заказ)/.test(e.st) ? "no" : "ok") + '">' + esc(e.st) + "</span>" +
      (o.n || o.p || o.st ? '<span class="tag edit">есть ваши правки</span>' : "") +
      (changed ? '<span class="tag edit">не сохранено</span>' : "");
    return '<div class="item' + (changed ? " changed" : "") + (e.hidden ? " off" : "") + '" data-id="' + esc(p.id) + '">' +
      '<img loading="lazy" src="' + esc(img(p.img)) + '" alt="">' +
      "<div>" +
      '<div class="top"><a href="' + (p.u ? "tovar/" + esc(p.u) + ".html" : "./#/p/" + esc(p.id)) + '" target="_blank" rel="noopener">' + esc(e.n) + "</a>" +
      (p.sku ? '<span class="muted">код ' + esc(p.sku) + "</span>" : "") + "</div>" +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' + tags + "</div>" +
      '<div class="fields">' +
      '<div class="wide"><label>Название на сайте</label><input type="text" data-f="n" value="' + esc(o.n || "") + '" placeholder="' + esc(p.n) + '"></div>' +
      '<div><label>Цена, ₸ (сейчас ' + esc(money(p.p)) + ")</label><input type=\"number\" min=\"0\" step=\"10\" data-f=\"p\" value=\"" + esc(o.p || "") + '" placeholder="' + esc(p.p || "") + '"></div>' +
      '<div><label>Наличие</label><select data-f="st"><option value="">Авто (' + esc(p.st) + ")</option>" +
      STATUSES.map(function (s) { return '<option' + (o.st === s ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") + "</select></div>" +
      '<label class="chk"><input type="checkbox" data-f="hidden"' + (o.hidden ? " checked" : "") + "> Снять с продажи</label>" +
      "</div></div></div>";
  }
  function draw(keepPage) {
    if (!keepPage) page = 1;
    var arr = filtered(), pages = Math.max(1, Math.ceil(arr.length / PER_PAGE));
    page = Math.min(page, pages);
    $("found").textContent = "Найдено: " + arr.length;
    $("list").innerHTML = arr.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(itemHtml).join("") ||
      '<div class="box muted">Ничего не найдено.</div>';
    var ph = "";
    if (pages > 1) for (var i = 1; i <= pages; i++) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 3) ph += '<button data-pg="' + i + '"' + (i === page ? ' class="on"' : "") + ">" + i + "</button>";
      else if (Math.abs(i - page) === 4) ph += "<span>…</span>";
    }
    $("pager").innerHTML = ph;
    counts();
  }
  function dirtyCount() {
    var ids = {}; Object.keys(edits).concat(Object.keys(saved)).forEach(function (k) { ids[k] = 1; });
    return Object.keys(ids).filter(function (k) { return !same(edits[k], saved[k]); }).length;
  }
  function counts() {
    var all = Object.keys(edits), hidden = all.filter(function (k) { return edits[k].hidden; }).length;
    $("counts").textContent = "Всего " + P.length + " · с вашими правками " + all.length + " · снято с продажи " + hidden;
    var d = dirtyCount();
    $("btn-save").disabled = !d;
    $("btn-save").textContent = d ? "Сохранить изменения (" + d + ")" : "Всё сохранено";
  }

  $("q").oninput = function () { draw(); };
  $("cat").onchange = function () { draw(); };
  $("mode").onchange = function () { draw(); };
  $("pager").onclick = function (e) {
    var b = e.target.closest("[data-pg]"); if (!b) return;
    page = +b.dataset.pg; draw(true); window.scrollTo(0, 0);
  };
  $("list").addEventListener("change", function (e) {
    var f = e.target.dataset.f, item = e.target.closest(".item"); if (!f || !item) return;
    var id = item.dataset.id, o = clone(edits[id] || {});
    if (f === "hidden") { if (e.target.checked) o.hidden = true; else delete o.hidden; }
    else if (f === "p") { var v = Math.round(+e.target.value); if (v > 0) o.p = v; else delete o.p; }
    else { var t = e.target.value.trim(); if (t) o[f] = t; else delete o[f]; }
    if (Object.keys(o).length) edits[id] = o; else delete edits[id];
    var p = P.filter(function (x) { return String(x.id) === id; })[0];
    var tmp = document.createElement("div"); tmp.innerHTML = itemHtml(p);
    item.replaceWith(tmp.firstChild);
    counts();
  });

  // ---------- сохранение ----------
  $("btn-save").onclick = function () {
    var btn = $("btn-save"), msg = $("msg"); hide(msg);
    btn.disabled = true; btn.textContent = "Сохраняю…";
    var n = dirtyCount();
    loadOverrides().then(function (remote) {
      // правки, сделанные в другом окне, не затираем: берём их и сверху кладём свои изменения
      var merged = clone(remote);
      var ids = {}; Object.keys(edits).concat(Object.keys(saved)).forEach(function (k) { ids[k] = 1; });
      Object.keys(ids).forEach(function (k) {
        if (same(edits[k], saved[k])) return;
        if (edits[k]) merged[k] = edits[k]; else delete merged[k];
      });
      var body = { updated: new Date().toISOString(), products: merged };
      return gh("/contents/" + FILE, {
        method: "PUT",
        body: JSON.stringify({ message: "Админка: изменено товаров — " + n, content: b64encode(JSON.stringify(body, null, 1) + "\n"), sha: sha || undefined, branch: BRANCH })
      }).then(function (res) { sha = res.content && res.content.sha; saved = clone(merged); edits = clone(merged); });
    }).then(function () {
      draw(true);
      show(msg, "Сохранено. На сайте изменения появятся через 1–3 минуты (обновите страницу сайта).", "ok");
    }).catch(function (e) {
      counts();
      show(msg, errText(e), "err");
    });
  };
  window.addEventListener("beforeunload", function (e) { if (dirtyCount()) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- старт ----------
  if (token) {
    openPanel(token).catch(function (e) {
      localStorage.removeItem("pt_admin_token"); sessionStorage.removeItem("pt_admin_token"); token = "";
      screen("login"); show($("login-msg"), errText(e), "err");
    });
  } else {
    screen("login");
    loadAccess().then(function (acc) { if (!acc) openSetup(false); });   // вход ещё не настроен — сразу показываем настройку
  }
})();
