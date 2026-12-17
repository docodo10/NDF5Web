/* NDF5.com reader paths.
   A path is a suggested route through the same pages; it never hides anything.
   Choose it on the home page (bar under the hero) or with ?path=studio|producer|talent|press.
   Labels live in i18n/<lang>.js ("common" block, keys path_* and pstep_*). */
(function () {
  "use strict";

  var ROUTES = {
    studio:   ["saga", "timeline", "production", "business", "parties", "access"],
    producer: ["production", "business", "timeline", "creator", "parties", "access"],
    talent:   ["story", "characters", "production", "talent", "parties", "access"],
    press:    ["saga", "story", "locations", "characters"]
  };
  var ORDER = ["studio", "producer", "talent", "press"];
  // Home anchor for each step, and the second-level page that belongs to it.
  var ANCHOR = { saga: "saga", story: "story", locations: "locations", characters: "characters", timeline: "timeline",
                 production: "production", business: "business", talent: "talent", creator: "creator",
                 parties: "parties", access: "contact" };
  var PAGE_STEP = { "saga-l2.html": "saga", "story-l2.html": "story", "locations-l2.html": "locations",
                    "characters-l2.html": "characters", "timeline-l2.html": "timeline", "production-l2.html": "production",
                    "business-finance-l2.html": "business", "talent-reps-l2.html": "talent", "creator-l2.html": "creator" };

  var I = window.NDF_I18N;
  // Labels in the visitor's language when it is loaded, else the page language.
  var uiLang = I ? (window.NDF_LANG_DATA && window.NDF_LANG_DATA[I.pref] ? I.pref : I.lang) : "en";
  function t(key) {
    var d = window.NDF_LANG_DATA || {};
    var v = (d[uiLang] && d[uiLang].common && d[uiLang].common[key]) || (d.en && d.en.common && d.en.common[key]);
    return v || key;
  }

  function current() {
    var q = new URLSearchParams(window.location.search).get("path");
    try {
      if (q === "none") { sessionStorage.removeItem("ndf_path"); return null; }
      if (ROUTES[q]) { sessionStorage.setItem("ndf_path", q); return q; }
      var s = sessionStorage.getItem("ndf_path");
      return ROUTES[s] ? s : null;
    } catch (_) { return ROUTES[q] ? q : null; }
  }
  function set(p) {
    try { if (p) sessionStorage.setItem("ndf_path", p); else sessionStorage.removeItem("ndf_path"); } catch (_) {}
  }

  function isHome() { return /\/(?:index(?:\.(?:fr|es|it|ja))?\.html)?$/i.test(window.location.pathname); }
  function homeHref(anchor) {
    var l = I ? (I.shared ? I.lang : I.pref) : "en";
    var file = l === "en" ? "index.html" : "index." + l + ".html";
    return (isHome() ? "" : "../" + file) + "#" + anchor;
  }

  window.NDF_PATHS = { active: function () { return !!current(); }, current: current, routes: ROUTES };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---- home page: bar, route, section markers
  function renderBar() {
    var host = document.getElementById("ndf-paths");
    if (!host) return;
    var active = current();
    host.innerHTML = "";
    host.className += " ndf-paths";
    var row = el("div", "ndf-paths-row");
    row.appendChild(el("span", "ndf-paths-label", t("path_bar_label")));
    var choices = el("div", "ndf-paths-choices");
    row.appendChild(choices);
    ORDER.forEach(function (p) {
      var b = el("button", "ndf-paths-btn" + (p === active ? " is-active" : ""), t("path_" + p));
      b.type = "button";
      b.setAttribute("aria-pressed", p === active ? "true" : "false");
      b.addEventListener("click", function () { set(p === active ? null : p); renderBar(); markSections(); });
      choices.appendChild(b);
    });
    host.appendChild(row);
    if (!active) return;
    var route = el("ol", "ndf-paths-route");
    route.setAttribute("aria-label", t("path_your"));
    ROUTES[active].forEach(function (step, i) {
      var li = el("li");
      var a = el("a", null, (i + 1) + ". " + t("pstep_" + step));
      a.href = "#" + ANCHOR[step];
      li.appendChild(a);
      route.appendChild(li);
    });
    var wrap = el("div", "ndf-paths-routewrap");
    wrap.appendChild(el("span", "ndf-paths-label", t("path_your")));
    wrap.appendChild(route);
    var clear = el("button", "ndf-paths-clear", t("path_clear"));
    clear.type = "button";
    clear.addEventListener("click", function () { set(null); renderBar(); markSections(); });
    wrap.appendChild(clear);
    host.appendChild(wrap);
  }

  function markSections() {
    document.querySelectorAll(".ndf-path-mark").forEach(function (m) { m.remove(); });
    var active = current();
    if (!active) return;
    var steps = ROUTES[active];
    steps.forEach(function (step, i) {
      var section = document.getElementById(ANCHOR[step]);
      if (!section) return;
      var mark = el("div", "ndf-path-mark", t("path_step").replace("{n}", i + 1).replace("{total}", steps.length) + " · " + t("pstep_" + step));
      var container = section.querySelector(".container") || section;
      container.insertBefore(mark, container.firstChild);
      if (i < steps.length - 1) {
        var next = el("a", "ndf-path-mark ndf-path-next", t("path_next") + " → " + t("pstep_" + steps[i + 1]));
        next.href = "#" + ANCHOR[steps[i + 1]];
        container.appendChild(next);
      }
    });
  }

  // ---- second-level pages: "Next on your path"
  function renderNext() {
    var active = current();
    if (!active) return;
    var name = (window.location.pathname.split("/").pop() || "").toLowerCase().replace(/\.(fr|es|it|ja)\.html$/, ".html");
    var step = PAGE_STEP[name];
    var steps = ROUTES[active];
    var i = steps.indexOf(step);
    if (i === -1 || i === steps.length - 1) return;
    var box = el("section", "ndf-path-l2");
    box.lang = document.documentElement.lang;
    box.appendChild(el("p", "ndf-path-l2-kicker", t("path_step").replace("{n}", i + 1).replace("{total}", steps.length) + " · " + t("path_" + active)));
    var a = el("a", "ndf-path-l2-link", t("path_next") + " → " + t("pstep_" + steps[i + 1]));
    a.href = homeHref(ANCHOR[steps[i + 1]]);
    box.appendChild(a);
    var footer = document.querySelector(".ndf-legal-footer") || document.querySelector("footer");
    if (footer && footer.parentNode) footer.parentNode.insertBefore(box, footer);
    else document.body.appendChild(box);
  }

  function init() {
    if (isHome()) { renderBar(); markSections(); }
    else renderNext();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
