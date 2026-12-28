/* NDF5.com language runtime.
   - The page language comes from the file name: page.html = English, page.fr.html, page.es.html,
     page.it.html, page.ja.html.
   - All wording lives in one file per language: /i18n/en.js, fr.js, es.js, it.js, ja.js.
   - Load this script in <head>, before any page script. It loads the needed language files
     synchronously, so page scripts can call NDF_I18N.dicts('<page>').
   - Shared pages (Home, Saga, Story, World, Characters) exist in all five languages.
     The other pages exist in English and French only. */
(function () {
  "use strict";

  var LANGS = ["en", "fr", "es", "it", "ja"];
  var HTML_LANG = { en: "en-CA", fr: "fr-CA", es: "es", it: "it", ja: "ja" };
  var SHARED_FILES = ["index.html", "Saga-L2.html", "Story-L2.html", "Locations-L2.html", "Characters-L2.html"];
  var PAGE_KEYS = { "index.html": "index", "Saga-L2.html": "saga", "Story-L2.html": "story",
                    "Locations-L2.html": "locations", "Characters-L2.html": "characters" };

  var path = window.location.pathname || "/";
  var match = path.match(/\.(fr|es|it|ja)\.html$/i);
  var lang = match ? match[1].toLowerCase() : "en";
  var file = path.split("/").pop() || "index.html";
  file = file.replace(/\.(fr|es|it|ja)\.html$/i, ".html");
  if (!/\.html$/i.test(file)) file = "index.html";
  var shared = SHARED_FILES.indexOf(file) !== -1;

  // Site root, from this script's own address (…/assets/ndf-i18n.js).
  var me = document.currentScript && document.currentScript.src;
  var base = me ? me.replace(/assets\/ndf-i18n\.js(\?.*)?$/, "") : "/";
  // The page asks for a dated copy of this script (?v=…, set by tools/build-language-pages.py). The files below
  // are asked for with the same mark, so that a browser never joins a new page to the old wording it had kept.
  var mark = (me && (me.match(/\?.*$/) || [])[0]) || "";

  // Visitor preference: the language last chosen on a shared page or in the language menu.
  var pref = lang;
  try {
    if (shared) localStorage.setItem("ndf_pref_lang", lang);
    else pref = localStorage.getItem("ndf_pref_lang") || lang;
    if (LANGS.indexOf(pref) === -1) pref = lang;
    localStorage.setItem("ndf_lang", lang);
  } catch (_) {}

  document.documentElement.lang = HTML_LANG[lang];
  if (lang !== "en" && shared) document.documentElement.classList.add("ndf-i18n-pending");

  window.NDF_LANG_DATA = window.NDF_LANG_DATA || {};
  var needed = ["en"];
  if (lang !== "en") needed.push(lang);
  if (pref !== lang && pref !== "en") needed.push(pref);
  needed.forEach(function (l) {
    document.write('<script src="' + base + "i18n/" + l + '.js' + mark + '"><\/script>');
  });
  // Visits and personal links.
  document.write('<script src="' + base + 'assets/ndf-visits.js' + mark + '"><\/script>');

  function data(l) { return window.NDF_LANG_DATA[l || lang] || {}; }
  function merged(l, page) {
    var en = data("en"), d = data(l), out = {};
    [en.common, en[page], d.common, d[page]].forEach(function (src) {
      if (!src) return;
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    });
    return out;
  }

  window.NDF_I18N = {
    lang: lang,
    pref: pref,
    langs: LANGS,
    htmlLang: HTML_LANG,
    file: file,
    page: PAGE_KEYS[file] || null,
    shared: shared,
    sharedFiles: SHARED_FILES,
    base: base,
    data: data,
    // { en: {...}, fr: {...}, ... } with English as fallback for any missing key.
    dicts: function (page) {
      var out = {};
      LANGS.forEach(function (l) { if (window.NDF_LANG_DATA[l]) out[l] = merged(l, page); });
      return out;
    },
    // One string, in the page language (or another language), English fallback.
    t: function (key, l) {
      var d = data(l), en = data("en");
      var page = PAGE_KEYS[file];
      var v = (d.common && d.common[key]) || (page && d[page] && d[page][key]);
      if (v == null) v = (en.common && en.common[key]) || (page && en[page] && en[page][key]);
      return v == null ? "" : v;
    },
    alt: function (englishAlt) {
      var d = data(lang);
      return (d.alt && d.alt[englishAlt]) || englishAlt || "";
    },
    meta: function (l) {
      var d = data(l), en = data("en"), page = PAGE_KEYS[file];
      return (page && d.meta && d.meta[page]) || (page && en.meta && en.meta[page]) || null;
    },
    cast: function (key) {
      var d = data(lang), en = data("en");
      return (d.cast && d.cast[key]) || (en.cast && en.cast[key]) || null;
    },
    portal: function (key) {
      var d = data(lang), en = data("en");
      return (d.portals && d.portals[key]) || (en.portals && en.portals[key]) || null;
    },
    // Address of a page in a language: falls back to English when the page has no such version.
    urlFor: function (targetFile, l, relativePrefix) {
      var hasLang = SHARED_FILES.indexOf(targetFile) !== -1 || l === "en" || l === "fr";
      var useLang = hasLang ? l : "en";
      var name = useLang === "en" ? targetFile : targetFile.replace(/\.html$/i, "." + useLang + ".html");
      return (relativePrefix || "") + name;
    },
    ready: function () { document.documentElement.classList.remove("ndf-i18n-pending"); }
  };

  // Shared strings (footer notice, overlay labels…) are applied here, after the page script,
  // so they also reach elements placed after it.
  function applyCommon() {
    if (!shared) return;
    var d = data(lang).common || {}, en = data("en").common || {};
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var k = el.getAttribute("data-i18n");
      var page = PAGE_KEYS[file], pd = page && data(lang)[page], pe = page && data("en")[page];
      if ((pd && k in pd) || (pe && k in pe)) return; // page keys are applied by the page itself
      var v = Object.prototype.hasOwnProperty.call(d, k) ? d[k] : (Object.prototype.hasOwnProperty.call(en, k) ? en[k] : null);
      if (v != null) el.innerHTML = v;
    });
  }

  // Lines made of items separated by " · " (data-ndf-items): each item is kept whole, so a line
  // only breaks between items; on phones each item gets its own line (styles in ndf-trademark.css).
  function itemize(el) {
    if (el.querySelector(".ndf-item")) return;
    var parts = el.innerHTML.trim().split(/\s+·\s+/);
    if (parts.length < 2) return;
    el.innerHTML = parts.map(function (t, i) {
      return '<span class="ndf-item">' + t.trim() + (i < parts.length - 1 ? '<span class="ndf-sep">\u00a0·</span>' : '') + '</span>';
    }).join(" ");
  }
  // Paragraphs marked data-ndf-sentences: each sentence starts on its own line.
  function sentences(el) {
    if (el.querySelector(".ndf-sentence")) return;
    var t = el.innerHTML.trim();
    var parts = t.replace(/([.!?])\s+(?=[A-ZÀ-ÖØ-Þ¿¡])/g, "$1\u0001").replace(/。/g, "。\u0001")
      .split("\u0001").filter(function (x) { return x.trim(); });
    if (parts.length < 2) return;
    el.innerHTML = parts.map(function (x) { return '<span class="ndf-sentence">' + x.trim() + '</span>'; }).join(" ");
  }
  function itemizeAll() {
    document.querySelectorAll("[data-ndf-sentences]").forEach(function (el) {
      sentences(el);
      if (el.__ndfSent || !window.MutationObserver) return;
      el.__ndfSent = true;
      new MutationObserver(function () { sentences(el); }).observe(el, { childList: true });
    });
    document.querySelectorAll("[data-ndf-items]").forEach(function (el) {
      itemize(el);
      if (el.__ndfItems || !window.MutationObserver) return;
      el.__ndfItems = true;
      new MutationObserver(function () { itemize(el); }).observe(el, { childList: true });
    });
  }

  // Never leave text hidden: reveal after the page has applied its language, or after 1.5 s at most.
  document.addEventListener("DOMContentLoaded", function () { setTimeout(function () { applyCommon(); itemizeAll(); window.NDF_I18N.ready(); }, 0); });
  setTimeout(window.NDF_I18N.ready, 1500);
})();
