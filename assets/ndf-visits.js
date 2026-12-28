/* NDF5.com: visits and personal links. The counter itself is ndf-visits/worker.js, at /visits/.
   1. Every visitor: each page view, and the time the page is really looked at, adds to totals.
      Nothing is kept on the device and nothing is sent that could recognize a person.
   2. Personal links (…?for=code), sent by NDF5 to one person: that person is asked once if NDF5
      may note what they read. Only after "Accept" does the code travel with the page views.
      The answer stays on the device (localStorage "ndf_link") for 12 months.
   The Cookie Policy page has a [data-ndf-link-panel] block to see and stop this.
   Loaded by ndf-i18n.js. Wording: i18n/<lang>.js, "common" block, keys plink_*.
   While the counter is not connected in Cloudflare, the calls fail quietly and nothing else changes. */
(function () {
  "use strict";

  var API = "/visits/api/";
  var KEY = "ndf_link";
  var KEEP_DAYS = 365;
  var IDLE = 120000;   // two minutes without a move, a scroll or a key: no longer reading
  var CODE = /^[a-z2-9]{12}$/;

  // ---- the answer to a personal link: { k: code, yes: true|false, date: "2026-12-28" }
  var memory = null; // for browsers that refuse storage
  function read() {
    try {
      var a = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!a || !CODE.test(a.k)) return memory;
      var age = Date.now() - Date.parse(a.date);
      if (!(age > -864e5 && age < KEEP_DAYS * 864e5)) { localStorage.removeItem(KEY); return memory; }
      return a;
    } catch (_) { return memory; }
  }
  function write(k, yes) {
    memory = { k: k, yes: yes, date: new Date().toISOString().slice(0, 10) };
    try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch (_) {}
  }
  function forget() { memory = null; try { localStorage.removeItem(KEY); } catch (_) {} }
  function code() { var a = read(); return a && a.yes ? a.k : undefined; }

  function post(what, body) {
    return fetch(API + what, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  }

  // ---- counting
  var view, spent, sent, tick, moved;
  function begin(entry) {
    view = [].map.call(crypto.getRandomValues(new Uint8Array(8)), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
    spent = sent = 0; tick = moved = Date.now(); // the number above names this page view only; a new one is made for every page
    var from = "";
    try { from = document.referrer && new URL(document.referrer).hostname !== location.hostname ? new URL(document.referrer).hostname : ""; } catch (_) {}
    post("view", { p: location.pathname, e: entry, r: entry ? from : "", v: code() && view, k: code() })
      .then(function (a) { if (a.stopped) { forget(); renderPanels(); } }).catch(function () {});
  }
  function send() {
    var s = Math.round(spent - sent);
    if (!view || s < 1) return;
    sent += s;
    var body = JSON.stringify({ p: location.pathname, s: s, v: code() && view, k: code() });
    if (navigator.sendBeacon) navigator.sendBeacon(API + "time", new Blob([body], { type: "application/json" }));
  }
  // A visit starts when someone arrives from outside: a link, an email, a typed address. An old ?lang= address
  // sends the visitor on to the right page: that second page is the one counted.
  function arrives() {
    var nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (nav && nav.type !== "navigate") return false;
    try { var r = document.referrer && new URL(document.referrer); return !r || r.hostname !== location.hostname || /[?&]lang=/.test(r.search); } catch (_) { return true; }
  }
  function start() {
    var I = window.NDF_I18N, wanted = new URLSearchParams(location.search).get("lang");
    if (navigator.webdriver || (I && wanted && wanted !== I.lang && I.langs.indexOf(wanted) !== -1 && (I.shared || /^(en|fr)$/.test(wanted)))) return;
    begin(arrives());
    ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"].forEach(function (n) { window.addEventListener(n, function () { moved = Date.now(); }, { passive: true, capture: true }); });
    setInterval(function () {
      var now = Date.now();
      if (document.visibilityState === "visible" && now - moved < IDLE) spent += Math.min(now - tick, 2000) / 1000;
      tick = now;
    }, 1000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") send(); else moved = Date.now(); });
    window.addEventListener("pagehide", send);
    window.addEventListener("pageshow", function (e) { if (e.persisted) begin(false); }); // back to a page the browser had kept
  }
  if (document.visibilityState === "visible") start();
  else document.addEventListener("visibilitychange", function once() { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", once); start(); } });

  // ---- wording: the visitor's language when it is loaded, else the page language, else English
  var I = window.NDF_I18N;
  function uiLang() { var d = window.NDF_LANG_DATA || {}; return I ? (d[I.pref] ? I.pref : I.lang) : "en"; }
  function t(key) {
    var d = window.NDF_LANG_DATA || {}, l = uiLang();
    return (d[l] && d[l].common && d[l].common[key]) || (d.en && d.en.common && d.en.common[key]) || "";
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(key, act) { var b = el("button", "ndf-ask-btn", t(key)); b.type = "button"; b.addEventListener("click", act); return b; }

  // ---- the question, shown only to someone who opened a personal link
  var pending = null;
  function settle(k, yes) {
    if (yes) send(); // the time before the answer goes to the totals only
    write(k, yes);
    pending = null;
    var box = document.getElementById("ndf-ask");
    if (box) box.remove();
    cleanAddress();
    renderPanels();
    if (yes) post("answer", { k: k, yes: true, p: location.pathname, v: view }).catch(forget);
  }
  function cleanAddress() { // so that a copied address no longer carries the personal code
    var u = new URL(location.href);
    if (!u.searchParams.has("for")) return;
    u.searchParams.delete("for");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  }
  function ask(k, who) {
    var box = el("section", "ndf-ask"), words = el("div", "ndf-ask-words"), title = el("p", "ndf-ask-title", t("plink_title").replace("{name}", who.name + (who.org ? " (" + who.org + ")" : "")));
    box.id = "ndf-ask"; title.id = "ndf-ask-title";
    box.lang = (I && I.htmlLang[uiLang()]) || "en-CA";
    box.setAttribute("aria-labelledby", title.id);
    var text = el("p", "ndf-ask-text", t("plink_text") + " "), more = el("a", null, t("footer_cookies_name"));
    more.href = (I ? I.base : "/") + "legal/Cookie-Policy" + (uiLang() === "fr" ? ".fr" : "") + ".html";
    text.appendChild(more);
    words.appendChild(title); words.appendChild(text);
    var row = el("div", "ndf-ask-row");
    row.appendChild(button("plink_no", function () { settle(k, false); }));
    row.appendChild(button("plink_yes", function () { settle(k, true); }));
    box.appendChild(words); box.appendChild(row);
    document.body.insertBefore(box, document.body.firstChild); // first in keyboard order, shown at the bottom
    pending = k;
  }
  // Until the person answers, the code follows them in the address of the site's own links, not in storage.
  document.addEventListener("click", function (e) {
    var a = pending && e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    try {
      var u = new URL(a.href, location.href);
      if (u.origin !== location.origin || (u.pathname === location.pathname && u.hash)) return;
      u.searchParams.set("for", pending);
      a.href = u.href;
    } catch (_) {}
  }, true);

  // ---- the panel on the Cookie Policy page
  function renderPanels() {
    document.querySelectorAll("[data-ndf-link-panel]").forEach(function (host) {
      var k = code();
      host.innerHTML = "";
      host.classList.add("ndf-ask-panel");
      host.lang = (I && I.htmlLang[uiLang()]) || "en-CA";
      var state = el("p", "ndf-ask-state", t(k ? "plink_on" : "plink_off"));
      state.setAttribute("role", "status");
      host.appendChild(state);
      if (k) host.appendChild(button("plink_stop", function () {
        send();
        write(k, false);
        post("answer", { k: k, yes: false }).catch(function () {});
        renderPanels();
      }));
    });
  }

  function init() {
    renderPanels();
    var k = new URLSearchParams(location.search).get("for");
    if (!k) return;
    var a = read();
    if (!CODE.test(k) || (a && a.k === k)) { cleanAddress(); return; }
    fetch(API + "link?k=" + k).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (who) { ask(k, who); }).catch(cleanAddress);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
