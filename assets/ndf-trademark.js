(function () {
  "use strict";

  /* Page addresses, language menu, titles and alternates for NDF5.com.
     Languages: the five shared pages (Home, Saga, Story, World, Characters) exist in
     en, fr, es, it and ja; the other pages in en and fr. Wording: i18n/<lang>.js. */
  const SITE_ORIGIN = "https://www.ndf5.com";
  const ALL_LANGS = ["en", "fr", "es", "it", "ja"];
  const SHARED_FILES = ["index.html", "Saga-L2.html", "Story-L2.html", "Locations-L2.html", "Characters-L2.html"];
  const HTML_LANG = { en: "en-CA", fr: "fr-CA", es: "es", it: "it", ja: "ja" };
  const HREFLANG = { en: "en-CA", fr: "fr-CA", es: "es", it: "it", ja: "ja" };
  const OG_LOCALE = { en: "en_CA", fr: "fr_CA", es: "es_ES", it: "it_IT", ja: "ja_JP" };
  const ENDONYM = { en: "English", fr: "Français", es: "Español", it: "Italiano", ja: "日本語" };
  const SHORT = { en: "EN", fr: "FR", es: "ES", it: "IT", ja: "JA" };

  const localeFromPath = () => {
    const m = window.location.pathname.match(/\.(fr|es|it|ja)\.html$/i);
    return m ? m[1].toLowerCase() : "en";
  };
  const toEnglishPath = (path) => path.replace(/\.(fr|es|it|ja)\.html$/i, ".html");
  const toLocalePath = (path, locale) => {
    const en = toEnglishPath(path);
    return locale === "en" ? en : en.replace(/\.html$/i, `.${locale}.html`);
  };
  const fileOf = (path) => (toEnglishPath(path).split("/").pop() || "index.html");
  const langsFor = (file) => (SHARED_FILES.includes(file) ? ALL_LANGS : ["en", "fr"]);
  const prefLang = () => {
    try {
      const p = localStorage.getItem("ndf_pref_lang");
      return ALL_LANGS.includes(p) ? p : null;
    } catch (_) { return null; }
  };
  const setPref = (l) => { try { localStorage.setItem("ndf_pref_lang", l); } catch (_) {} };
  const common = (l, key) => {
    const d = window.NDF_LANG_DATA && window.NDF_LANG_DATA[l];
    return (d && d.common && d.common[key]) || "";
  };

  const routeMeta = {
    "index.html": {
      en: ["The New Drago Family | NDF5 Productions", "Discover The New Drago Family, an original multi-platform crime saga from NDF5 Productions."],
      fr: ["La Nouvelle Famille Drago | NDF5 Productions", "Découvrez La Nouvelle Famille Drago, une saga criminelle multiplateforme originale de NDF5 Productions."]
    },
    "Saga-L2.html": {
      en: ["The Saga | The New Drago Family", "Explore the dramatic foundations, format, themes and social context of The New Drago Family."],
      fr: ["La saga | La Nouvelle Famille Drago", "Découvrez les fondements dramatiques, le format, les thèmes et le contexte social de La Nouvelle Famille Drago."]
    },
    "Story-L2.html": {
      en: ["Story | The New Drago Family", "Explore the premise, central triangle and five annual chapters of The New Drago Family."],
      fr: ["Histoire | La Nouvelle Famille Drago", "Découvrez la prémisse, le triangle central et les cinq chapitres annuels de La Nouvelle Famille Drago."]
    },
    "Locations-L2.html": {
      en: ["The Drago World | The New Drago Family", "Explore the signature properties, recurring territories and production design of the Drago world."],
      fr: ["Le monde des Drago | La Nouvelle Famille Drago", "Explorez les propriétés signatures, les territoires récurrents et la conception du monde des Drago."]
    },
    "Characters-L2.html": {
      en: ["Characters | The New Drago Family", "Meet the evolving ensemble of family, staff, friends and adversaries in the saga."],
      fr: ["Personnages | La Nouvelle Famille Drago", "Découvrez la distribution évolutive de la famille, du personnel, des amis et des adversaires."]
    },
    "Timeline-L2.html": {
      en: ["Timeline | The New Drago Family", "Follow the saga chronology from its 2000s chapters to the world of 2044."],
      fr: ["Chronologie | La Nouvelle Famille Drago", "Suivez la chronologie de la saga, des chapitres des années 2000 jusqu’au monde de 2044."]
    },
    "Production-L2.html": {
      en: ["Production | The New Drago Family", "Explore the production model, creative structure, Montréal hub and premium delivery standards."],
      fr: ["Production | La Nouvelle Famille Drago", "Découvrez le modèle de production, la structure créative, le pôle montréalais et les standards premium."]
    },
    "Business-Finance-L2.html": {
      en: ["Business & Finance | The New Drago Family", "Review the high-level business, financing and franchise strategy for The New Drago Family."],
      fr: ["Affaires et financement | La Nouvelle Famille Drago", "Consultez la stratégie d’affaires, de financement et de franchise de La Nouvelle Famille Drago."]
    },
    "Talent-Reps-L2.html": {
      en: ["Talent & Representatives | The New Drago Family", "Explore the roles, creative intent, production model and collaboration process for talent representatives."],
      fr: ["Talents et représentants | La Nouvelle Famille Drago", "Découvrez les rôles, l’intention créative, le modèle de production et le processus de collaboration."]
    },
    "Creator-L2.html": {
      en: ["Creator | The New Drago Family", "Meet creator and executive producer Dominik Mario Pigeon and explore the intent behind the saga."],
      fr: ["Créateur | La Nouvelle Famille Drago", "Découvrez le créateur et producteur exécutif Dominik Mario Pigeon ainsi que l’intention de la saga."]
    },
    "Vault-L2.html": {
      en: ["Vault | NDF5 Productions", "Controlled access to confidential materials for authorized NDF5 partners."],
      fr: ["Coffre | NDF5 Productions", "Accès contrôlé aux documents confidentiels pour les partenaires autorisés de NDF5."]
    },
    "Confidentiality-Agreement.html": {
      en: ["Confidentiality Agreement | NDF5 Productions", "Confidentiality Agreement for access to the NDF Vault and to confidential material about The New Drago Family."],
      fr: ["Entente de confidentialité | NDF5 Productions", "Entente de confidentialité pour l’accès à la Voûte NDF et aux documents confidentiels de La Nouvelle Famille Drago."]
    },
    "Terms-of-Use.html": {
      en: ["Terms of Use | NDF5 Productions", "Terms of Use of NDF5.com, the website of NDF5 Productions Inc. and The New Drago Family."],
      fr: ["Conditions d’utilisation | NDF5 Productions", "Conditions d’utilisation de NDF5.com, le site de NDF5 Productions Inc. et de La Nouvelle Famille Drago."]
    },
    "Privacy-Policy.html": {
      en: ["Privacy Policy | NDF5 Productions", "How NDF5 Productions Inc. collects, uses and protects personal information on NDF5.com and in the NDF Vault."],
      fr: ["Politique de confidentialité | NDF5 Productions", "Comment NDF5 Productions Inc. recueille, utilise et protège les renseignements personnels sur NDF5.com et dans la Voûte NDF."]
    },
    "Cookie-Policy.html": {
      en: ["Cookie Policy | NDF5 Productions", "What NDF5.com and the NDF Vault keep on your device, why, for how long, how visits are counted, and what a personal link records."],
      fr: ["Politique sur les témoins (cookies) | NDF5 Productions", "Ce que NDF5.com et la Voûte NDF conservent sur votre appareil, pourquoi, pendant combien de temps, comment les visites sont comptées et ce que note un lien personnel."]
    },
    "Disclaimer.html": {
      en: ["Disclaimer & Forward-Looking Statements | NDF5 Productions", "Disclaimer and forward-looking statements for NDF5.com and The New Drago Family."],
      fr: ["Avis de non-responsabilité et énoncés prospectifs | NDF5 Productions", "Avis de non-responsabilité et énoncés prospectifs pour NDF5.com et La Nouvelle Famille Drago."]
    }
  };

  /* Legal documents (English and French only; Spanish, Italian and Japanese pages link to English). */
  const LEGAL_DOCS = ["Confidentiality-Agreement.html", "Terms-of-Use.html", "Privacy-Policy.html", "Cookie-Policy.html", "Disclaimer.html"];
  const LEGAL_LABELS = {
    en: ["Confidentiality Agreement", "Terms of Use", "Privacy Policy", "Cookie Policy", "Disclaimer & Forward-Looking Statements"],
    fr: ["Entente de confidentialité", "Conditions d’utilisation", "Politique de confidentialité", "Politique sur les témoins (cookies)", "Avis de non-responsabilité et énoncés prospectifs"],
    es: ["Acuerdo de confidencialidad", "Condiciones de uso", "Política de privacidad", "Política de cookies", "Aviso legal y declaraciones prospectivas"],
    it: ["Accordo di riservatezza", "Condizioni d'uso", "Informativa sulla privacy", "Informativa sui cookie", "Avvertenze e dichiarazioni previsionali"],
    ja: ["秘密保持契約", "利用規約", "プライバシーポリシー", "Cookieポリシー", "免責事項および将来予測に関する記述"]
  };
  // Adds the legal links under the trademark notice, except on the home page (its footer lists them)
  // and on the legal pages themselves (they list them at the top).
  function addLegalLinks(locale) {
    const box = document.querySelector(".ndf-legal-footer");
    if (!box || box.querySelector(".ndf-legal-links")) return;
    if (document.querySelector('[data-i18n="footer_legal_conf"]')) return;
    if (/\/legal\/[^/]*$/i.test(window.location.pathname)) return;
    const depth = (window.location.pathname.match(/\//g) || []).length;
    const prefix = depth > 1 ? "../" : "";
    const labels = LEGAL_LABELS[locale] || LEGAL_LABELS.en;
    const nav = document.createElement("nav");
    nav.className = "ndf-legal-links";
    nav.setAttribute("aria-label", locale === "fr" ? "Documents juridiques" : "Legal documents");
    nav.innerHTML = LEGAL_DOCS.map((f, i) => `<a href="${prefix}legal/${f}">${labels[i]}</a>`).join('<span aria-hidden="true"> · </span>');
    box.appendChild(nav);
  }

  function setLink(rel, hreflang, href) {
    let el = document.head.querySelector(`link[rel="${rel}"]${hreflang ? `[hreflang="${hreflang}"]` : ""}`);
    if (!el) {
      el = document.createElement("link");
      el.rel = rel;
      if (hreflang) el.hreflang = hreflang;
      document.head.appendChild(el);
    }
    el.href = href;
  }

  function setMeta(selector, attr, value) {
    let el = document.head.querySelector(selector);
    if (!el) {
      el = document.createElement("meta");
      const propertyMatch = selector.match(/meta\[property="([^"]+)"\]/);
      const nameMatch = selector.match(/meta\[name="([^"]+)"\]/);
      if (propertyMatch) el.setAttribute("property", propertyMatch[1]);
      if (nameMatch) el.setAttribute("name", nameMatch[1]);
      document.head.appendChild(el);
    }
    el.setAttribute(attr, value);
  }

  // Path of this page (or another file) in a language; "/" for the English home page.
  function pathIn(locale, path) {
    const current = path || window.location.pathname || "/";
    if (/\/(?:index(?:\.(?:fr|es|it|ja))?\.html)?$/i.test(current)) {
      const directory = current.replace(/(?:index(?:\.(?:fr|es|it|ja))?\.html)?$/i, "");
      return locale === "en" ? (directory || "/") : `${directory}index.${locale}.html`;
    }
    return toLocalePath(current, locale);
  }

  function homePath(locale) {
    const depth = (window.location.pathname.match(/\//g) || []).length;
    const prefix = depth > 1 ? "../" : "";
    return locale === "en" ? `${prefix}index.html` : `${prefix}index.${locale}.html`;
  }

  function rewriteInternalLinks(locale) {
    const pref = prefLang();
    document.querySelectorAll("a[href]").forEach((anchor) => {
      const raw = anchor.getAttribute("href");
      if (!raw || /^(?:https?:|mailto:|tel:|javascript:|#)/i.test(raw)) return;
      let url;
      try {
        url = new URL(raw, window.location.href);
      } catch (_) {
        return;
      }
      if (url.origin !== window.location.origin || !/\.html$/i.test(url.pathname)) return;
      const wanted = url.searchParams.get("lang");
      url.searchParams.delete("lang");
      const target = fileOf(url.pathname);
      // Language for the link: the page language; on an English or French page, a Spanish,
      // Italian or Japanese visitor goes back to their language wherever it exists.
      let l = ALL_LANGS.includes(wanted) ? wanted : locale;
      if (pref && !["en", "fr"].includes(pref) && SHARED_FILES.includes(target)) l = pref;
      if (!langsFor(target).includes(l)) l = "en";
      url.pathname = toLocalePath(url.pathname, l);
      anchor.href = `${url.pathname}${url.search}${url.hash}`;
    });
  }

  // ---- language menu (replaces the EN/FR toggle)
  function languageButton() {
    const inner = document.getElementById("lang-btn") || document.getElementById("langLabel");
    return inner ? { button: inner.closest("button, a") || inner, label: inner } : null;
  }

  function closeMenu() {
    const menu = document.getElementById("ndf-lang-menu");
    if (menu) menu.remove();
    const ctl = languageButton();
    if (ctl) ctl.button.setAttribute("aria-expanded", "false");
  }

  function openMenu(locale) {
    const ctl = languageButton();
    if (!ctl) return;
    if (document.getElementById("ndf-lang-menu")) { closeMenu(); return; }
    const file = fileOf(window.location.pathname);
    const available = langsFor(file);
    const menu = document.createElement("nav");
    menu.id = "ndf-lang-menu";
    menu.className = "ndf-lang-menu";
    menu.setAttribute("aria-label", common(locale, "lang_menu_label") || "Language");
    ALL_LANGS.forEach((l) => {
      const a = document.createElement("a");
      a.lang = HTML_LANG[l];
      a.textContent = ENDONYM[l];
      if (available.includes(l)) {
        a.href = `${pathIn(l)}${window.location.hash}`;
      } else {
        a.href = homePath(l);
        const note = document.createElement("span");
        note.className = "ndf-lang-menu-note";
        note.textContent = common(l, "lang_home_only") || "";
        if (note.textContent) a.appendChild(note);
      }
      if (l === locale) a.setAttribute("aria-current", "true");
      a.addEventListener("click", () => setPref(l));
      menu.appendChild(a);
    });
    document.body.appendChild(menu);
    const r = ctl.button.getBoundingClientRect();
    menu.style.top = `${Math.round(r.bottom + 6)}px`;
    menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    ctl.button.setAttribute("aria-expanded", "true");
    setTimeout(() => {
      document.addEventListener("click", function outside(e) {
        if (!menu.contains(e.target) && !ctl.button.contains(e.target)) {
          closeMenu();
          document.removeEventListener("click", outside);
        }
      });
    }, 0);
  }

  // ---- note on English/French-only pages for Spanish, Italian and Japanese visitors
  function showLanguageNote(locale) {
    const pref = prefLang();
    if (!pref || ["en", "fr"].includes(pref) || pref === locale) return;
    if (SHARED_FILES.includes(fileOf(window.location.pathname))) return;
    if (document.getElementById("ndf-lang-note")) return;
    const text = common(pref, "note_en_fr_only");
    if (!text) return;
    const bar = document.createElement("div");
    bar.id = "ndf-lang-note";
    bar.className = "ndf-lang-note";
    bar.lang = HTML_LANG[pref];
    const span = document.createElement("span");
    span.textContent = text + " ";
    const link = document.createElement("a");
    link.href = homePath(pref);
    link.textContent = common(pref, "note_back_home") || ENDONYM[pref];
    bar.appendChild(span);
    bar.appendChild(link);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  function applyRouteContract() {
    const locale = localeFromPath();
    const file = fileOf(window.location.pathname);
    const available = langsFor(file);
    const legacy = new URLSearchParams(window.location.search).get("lang");

    if (ALL_LANGS.includes(legacy) && legacy !== locale) {
      if (available.includes(legacy)) {
        setPref(legacy);
        window.location.replace(`${pathIn(legacy)}${window.location.hash}`);
        return;
      }
      setPref(legacy); // e.g. a Spanish visitor on an English/French-only page
    }

    document.documentElement.lang = HTML_LANG[locale];
    try {
      localStorage.setItem("ndf_lang", locale);
      if (SHARED_FILES.includes(file)) localStorage.setItem("ndf_pref_lang", locale);
    } catch (_) {}

    available.forEach((l) => setLink("alternate", HREFLANG[l], `${SITE_ORIGIN}${pathIn(l)}`));
    setLink("canonical", "", `${SITE_ORIGIN}${pathIn(locale)}`);
    setLink("alternate", "x-default", `${SITE_ORIGIN}${pathIn("en")}`);

    const i18nMeta = window.NDF_I18N && window.NDF_I18N.meta && window.NDF_I18N.meta(locale);
    const legacyMeta = (routeMeta[file] || routeMeta["index.html"])[locale] || (routeMeta[file] || routeMeta["index.html"]).en;
    const title = (i18nMeta && i18nMeta.title) || legacyMeta[0];
    const description = (i18nMeta && i18nMeta.description) || legacyMeta[1];
    document.title = title;
    setMeta('meta[name="description"]', "content", description);
    setMeta('meta[property="og:title"]', "content", title);
    setMeta('meta[property="og:description"]', "content", description);
    setMeta('meta[property="og:url"]', "content", `${SITE_ORIGIN}${pathIn(locale)}`);
    setMeta('meta[property="og:locale"]', "content", OG_LOCALE[locale]);
    setMeta('meta[property="og:locale:alternate"]', "content", locale === "en" ? "fr_CA" : "en_CA");

    window.toggleLang = function () { openMenu(locale); };

    const ctl = languageButton();
    if (ctl) {
      ctl.label.textContent = SHORT[locale];
      ctl.button.setAttribute("aria-haspopup", "true");
      ctl.button.setAttribute("aria-expanded", "false");
      ctl.button.setAttribute("aria-label", common(locale, "lang_menu_label") || "Language");
      if (!ctl.button.getAttribute("onclick")) ctl.button.addEventListener("click", (e) => { e.preventDefault(); openMenu(locale); });
    }
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

    addLegalLinks(locale);
    rewriteInternalLinks(locale);
    showLanguageNote(locale);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyRouteContract);
  } else {
    applyRouteContract();
  }
})();
