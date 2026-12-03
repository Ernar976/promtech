// Счётчики посещений: Яндекс Метрика и Google Analytics 4.
// Номера счётчиков задаются в config.js: ymId и gaId. Пустое поле — счётчик не подключается.
// Цели (заявки), которые считаются автоматически:
//   whatsapp — нажатие на любую ссылку WhatsApp
//   phone    — нажатие на номер телефона
//   order    — отправка заказа из корзины
//   cart     — добавление товара в корзину
(function () {
  var S = window.SHOP || {};
  var ym_id = S.ymId ? +S.ymId : 0, ga_id = S.gaId || "";
  if (!ym_id && !ga_id) return;
  if (!/(^|\.)promtech\.shop$/.test(location.hostname)) return; // не считаем просмотры на своём компьютере

  function load(src) { var s = document.createElement("script"); s.async = true; s.src = src; document.head.appendChild(s); }
  // Страницы каталога открываются как #/p/123 — для отчётов превращаем их в обычный адрес /p/123
  function url() {
    var h = location.hash.replace(/^#/, "");
    return location.origin + (/^\//.test(h) ? location.pathname.replace(/(index\.html)?$/, "").replace(/\/$/, "") + h : location.pathname);
  }

  if (ym_id) {
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = +new Date();
    load("https://mc.yandex.ru/metrika/tag.js");
    window.ym(ym_id, "init", { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true, trackHash: true });
  }
  if (ga_id) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // Тег Google (GTM-…): настройки Google Analytics хранятся в самом теге
    load("https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(ga_id));
    window.gtag("js", new Date());
    // Каталог открывается без перезагрузки страницы (#/...), поэтому сообщаем Google о каждом переходе
    window.addEventListener("hashchange", function () {
      setTimeout(function () { window.gtag("event", "page_view", { page_location: url(), page_title: document.title }); }, 0);
    });
  }

  function goal(name, params) {
    if (ym_id) window.ym(ym_id, "reachGoal", name, params || {});
    if (ga_id) window.gtag("event", name, params || {});
  }
  window.trackGoal = goal;

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (a) {
      var h = a.getAttribute("href") || "";
      if (/wa\.me|whatsapp/i.test(h)) goal("whatsapp", { where: a.id === "wa-float" ? "button" : "link" });
      else if (/^tel:/i.test(h)) goal("phone");
      return;
    }
    if (e.target.closest && e.target.closest("[data-add]")) goal("cart");
  }, true);

  document.addEventListener("submit", function (e) {
    if (e.target && e.target.id === "order") goal("order");
  }, true);
})();
