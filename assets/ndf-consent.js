/* NDF5.com: consent for audience measurement.
   Cloudflare adds its Web Analytics script (static.cloudflareinsights.com) to every page as it
   delivers it; the tag is not in our files. This script holds that tag back until the visitor
   accepts, so the measurement is off by default.
   - Loaded by ndf-i18n.js in <head>, so it is watching before the tag arrives at the end of <body>.
   - The banner appears only when there is something to ask: if Web Analytics is turned off in
     Cloudflare, no tag arrives and no banner is shown.
   - The choice is kept on the visitor's device (localStorage "ndf_consent") for 12 months.
   - The Cookie Policy page has a [data-ndf-consent-panel] block to see and change the choice.
   Wording: i18n/<lang>.js, "common" block, keys consent_*. */
(function () {
  "use strict";

  var KEY = "ndf_consent";
  var VERSION = 1; // raise it when a new optional tool is added, so that everyone is asked again
  var KEEP_DAYS = 365;
  var HOST = "static.cloudflareinsights.com";

  var held = null;      // the attributes of the tag held back
  var running = false;  // the measurement was let through on this page
  var memory = null;    // the choice, for browsers that refuse storage

  function read() {
    try {
      var c = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!c || c.v !== VERSION || (c.analytics !== "yes" && c.analytics !== "no")) return memory;
      var age = Date.now() - Date.parse(c.date);
      if (!(age > -864e5 && age < KEEP_DAYS * 864e5)) { localStorage.removeItem(KEY); return memory; }
      return c.analytics;
    } catch (_) { return memory; }
  }
  function write(choice) {
    memory = choice;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: VERSION, analytics: choice, date: new Date().toISOString().slice(0, 10) }));
    } catch (_) {}
  }

  // ---- the gate
  function isMeasurement(node) {
    if (!node || node.nodeName !== "SCRIPT" || !node.src) return false;
    try { return new URL(node.src, location.href).hostname === HOST; } catch (_) { return false; }
  }
  function check(node) {
    if (!isMeasurement(node) || node.__ndfAllowed) return;
    if (read() === "yes") { running = true; return; }
    held = [].map.call(node.attributes, function (a) { return [a.name, a.value]; });
    node.remove(); // removed before the browser prepares it: a script outside the page never runs
  }
  var gate = new MutationObserver(function (changes) {
    changes.forEach(function (c) { c.addedNodes.forEach(check); });
  });
  gate.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("load", function () { gate.disconnect(); }); // the tag is always in the page itself

  function release() {
    if (!held || running) return;
    var s = document.createElement("script");
    held.forEach(function (a) { s.setAttribute(a[0], a[1]); });
    s.__ndfAllowed = true;
    running = true;
    document.body.appendChild(s);
  }

  // ---- the choice
  function choose(choice) {
    var wasRunning = running;
    write(choice);
    closeBanner();
    if (choice === "yes") release();
    else if (wasRunning) { location.reload(); return; } // a script already started only stops with the page
    renderPanels(true);
  }

  // ---- wording: the visitor's language when it is loaded, else the page language, else English
  var I = window.NDF_I18N;
  function uiLang() {
    var d = window.NDF_LANG_DATA || {};
    return I ? (d[I.pref] ? I.pref : I.lang) : "en";
  }
  function t(key) {
    var d = window.NDF_LANG_DATA || {}, l = uiLang();
    return (d[l] && d[l].common && d[l].common[key]) || (d.en && d.en.common && d.en.common[key]) || "";
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(key, choice) {
    var b = el("button", "ndf-consent-btn", t(key));
    b.type = "button";
    b.addEventListener("click", function () { choose(choice); });
    return b;
  }

  // ---- the banner
  function closeBanner() {
    var b = document.getElementById("ndf-consent");
    if (b) b.remove();
  }
  function showBanner() {
    if (document.getElementById("ndf-consent") || !t("consent_text")) return;
    var box = el("section", "ndf-consent");
    box.id = "ndf-consent";
    box.lang = (I && I.htmlLang[uiLang()]) || "en-CA";
    box.setAttribute("aria-labelledby", "ndf-consent-title");
    var words = el("div", "ndf-consent-words");
    var title = el("p", "ndf-consent-title", t("consent_title"));
    title.id = "ndf-consent-title";
    words.appendChild(title);
    var text = el("p", "ndf-consent-text", t("consent_text") + " ");
    var more = el("a", null, t("consent_more"));
    more.href = (I ? I.base : "/") + "legal/Cookie-Policy" + (uiLang() === "fr" ? ".fr" : "") + ".html";
    text.appendChild(more);
    words.appendChild(text);
    box.appendChild(words);
    var row = el("div", "ndf-consent-row");
    row.appendChild(button("consent_no", "no"));
    row.appendChild(button("consent_yes", "yes"));
    box.appendChild(row);
    document.body.insertBefore(box, document.body.firstChild); // first in keyboard order, shown at the bottom
  }

  // ---- the panel on the Cookie Policy page
  function renderPanels(announce) {
    document.querySelectorAll("[data-ndf-consent-panel]").forEach(function (host) {
      var choice = read();
      host.innerHTML = "";
      host.classList.add("ndf-consent-panel");
      host.lang = (I && I.htmlLang[uiLang()]) || "en-CA";
      var state = el("p", "ndf-consent-state");
      state.setAttribute("role", "status");
      host.appendChild(state);
      var row = el("div", "ndf-consent-row");
      [["consent_no", "no"], ["consent_yes", "yes"]].forEach(function (x) {
        var b = button(x[0], x[1]);
        b.setAttribute("aria-pressed", choice === x[1] ? "true" : "false");
        row.appendChild(b);
      });
      host.appendChild(row);
      state.textContent = t(choice === "yes" ? "consent_state_yes" : choice === "no" ? "consent_state_no" : "consent_state_none");
      if (announce) { var on = row.querySelector('[aria-pressed="true"]'); if (on) on.focus(); }
    });
  }

  function init() {
    document.querySelectorAll("script[src]").forEach(check);
    renderPanels(false);
    if (held && !read()) showBanner();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
