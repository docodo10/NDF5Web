(() => {
  const sections = [
    ['saga','SAGA','SAGA'], ['story','STORY','HISTOIRE'],
    ['locations','The Drago World','Le monde des Drago'], ['characters','Characters','Personnages'],
    ['timeline','Timeline','Chronologie'], ['production','Production','Production'],
    ['business','Business & Finance','Affaires et finance'], ['talent','Talent & Representatives','Talents et représentants'],
    ['creator','Creator','Créateur'], ['contact','Contact','Contact']
  ];

  const nextRoutes = {
    'saga-l2.html': [['Story','Histoire','../index.html#story'],['The Drago World','Le monde des Drago','../index.html#locations']],
    'story-l2.html': [['The Drago World','Le monde des Drago','../index.html#locations'],['Characters','Personnages','../index.html#characters']],
    'locations-l2.html': [['Characters','Personnages','../index.html#characters'],['Timeline','Chronologie','../index.html#timeline']],
    'characters-l2.html': [['Timeline','Chronologie','../index.html#timeline'],['Production','Production','../index.html#production']],
    'timeline-l2.html': [['Production','Production','../index.html#production'],['Business & Finance','Affaires et finance','../index.html#business']],
    'production-l2.html': [['Business & Finance','Affaires et finance','../index.html#business'],['Talent & Representatives','Talents et représentants','../index.html#talent']],
    'business-finance-l2.html': [['Talent & Representatives','Talents et représentants','../index.html#talent'],['Creator','Créateur','../index.html#creator']],
    'talent-reps-l2.html': [['Creator','Créateur','../index.html#creator'],['Contact','Contact','../index.html#contact']],
    'creator-l2.html': [['Contact','Contact','../index.html#contact'],['The Saga','La Saga','../index.html#saga']],
    'vault-l2.html': [['Business & Finance','Affaires et finance','../index.html#business'],['Talent & Representatives','Talents et représentants','../index.html#talent']]
  };

  const backAnchors = {
    'saga-l2.html':'saga', 'story-l2.html':'story', 'locations-l2.html':'locations',
    'characters-l2.html':'characters', 'timeline-l2.html':'timeline', 'production-l2.html':'production',
    'business-finance-l2.html':'business', 'talent-reps-l2.html':'talent',
    'creator-l2.html':'creator', 'vault-l2.html':'business',
    'confidentiality-agreement.html':'legal', 'terms-of-use.html':'legal', 'privacy-policy.html':'legal', 'cookie-policy.html':'legal', 'disclaimer.html':'legal'
  };

  const pageName = location.pathname.split('/').pop().toLowerCase().replace(/\.(fr|es|it|ja)\.html$/, '.html');
  // Page language from the file name (page.fr.html, page.es.html, ...).
  const pageLang = () => ((location.pathname.match(/\.(fr|es|it|ja)\.html$/i) || [])[1] || 'en').toLowerCase();
  const currentLang = () => (pageLang() === 'fr' ? 'fr' : 'en');
  // Home page language: the page language, or a Spanish/Italian/Japanese visitor's own language.
  const homeLang = () => {
    const l = pageLang();
    if (l !== 'en' && l !== 'fr') return l;
    try { const p = localStorage.getItem('ndf_pref_lang'); if (['es', 'it', 'ja'].includes(p)) return p; } catch (_) {}
    return l;
  };
  // Label in the page language from i18n/<lang>.js, with the built-in English/French as fallback.
  const label = (key, en, fr) => {
    const d = window.NDF_LANG_DATA && window.NDF_LANG_DATA[pageLang()];
    const v = d && d.common && d.common[key];
    return v || (currentLang() === 'fr' ? fr : en);
  };
  const homeUrl = anchor => `../${homeLang() === 'en' ? 'index.html' : `index.${homeLang()}.html`}${anchor ? `#${anchor}` : ''}`;
  const withLang = path => {
    const m = path.match(/^\.\.\/index\.html(?:#(.*))?$/);
    return m ? homeUrl(m[1] || '') : path;
  };

  function stickyHeader() {
    return [...document.querySelectorAll('header')].find(h => /sticky/.test(h.className)) || document.querySelector('header');
  }

  function makeLogoHome(header) {
    const logo = [...header.querySelectorAll('img')].find(img => /ndf/i.test(`${img.alt} ${img.src}`));
    if (!logo) return;
    let link = logo.closest('a');
    if (!link) {
      link = document.createElement('a');
      logo.parentNode.insertBefore(link, logo);
      link.appendChild(logo);
    }
    link.href = homeUrl('');
    link.setAttribute('aria-label', label('gnav_logo_aria', 'Return to the top of the Home Page', 'Retour en haut de la page d’accueil'));
  }

  function languageControl(header) {
    const inner = header.querySelector('#lang-btn, #langLabel');
    if (inner) return inner.closest('button, a') || inner;
    return [...header.querySelectorAll('button,a')].find(el => /^(EN|FR)$/.test(el.textContent.trim()));
  }

  function makeMenu(header) {
    if (header.querySelector('.l2-global-menu')) return;
    const langControl = languageControl(header);
    if (!langControl || !langControl.parentNode) return;
    const details = document.createElement('details');
    details.className = 'l2-global-menu';
    details.innerHTML = '<summary><span class="l2-global-menu-icon" aria-hidden="true"></span></summary><nav class="l2-global-menu-panel"></nav>';
    langControl.parentNode.insertBefore(details, langControl);
    details.querySelector('summary').setAttribute('aria-label', label('gnav_menu_aria', 'Navigate the Home Page', 'Naviguer sur la page d’accueil'));
    details.querySelector('.l2-global-menu-panel').addEventListener('click', () => details.removeAttribute('open'));
    document.addEventListener('click', event => { if (!details.contains(event.target)) details.removeAttribute('open'); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') details.removeAttribute('open'); });
  }

  function updateMenu(header) {
    const details = header.querySelector('.l2-global-menu');
    if (!details) return;
    details.querySelector('summary').setAttribute('aria-label', label('gnav_menu_aria', 'Navigate the Home Page', 'Naviguer sur la page d’accueil'));
    details.querySelector('.l2-global-menu-panel').innerHTML = sections.map(([anchor,en,fr]) => `<a href="${homeUrl(anchor)}">${label('gnav_' + anchor, en, fr)}</a>`).join('');
  }

  function normalizeHomeLabels() {
    const backLink = document.getElementById('backLink');
    if (backLink) {
      backLink.href = homeUrl(backAnchors[pageName] || '');
      const backLabel = backLink.querySelector('[data-i18n="back"], [data-l2-back-label]');
      if (backLabel) backLabel.textContent = label('gnav_back', 'Back', 'Retour');
    }
    ['mainLinkTop','mainLink'].forEach(id => {
      const link = document.getElementById(id);
      if (!link) return;
      const lbl = link.querySelector('[data-i18n], span');
      if (lbl) lbl.textContent = label('gnav_home', 'Home Page', 'Accueil');
      link.href = homeUrl('');
      link.setAttribute('aria-label', label('gnav_back_home', 'Back to Home Page', 'Retour à la page d’accueil'));
    });
    document.querySelectorAll('[data-i18n="main"], [data-i18n="open_main"]').forEach(el => { el.textContent = label('gnav_home', 'Home Page', 'Accueil'); });
    document.querySelectorAll('[data-i18n="top_home"]').forEach(el => {
      el.textContent = label('gnav_home', 'Home Page', 'Accueil');
      const link = el.closest('a');
      if (link) { link.href = homeUrl(''); link.setAttribute('aria-label', label('gnav_back_home', 'Back to Home Page', 'Retour à la page d’accueil')); }
    });
    document.querySelectorAll('[data-i18n="loc_btn_back"]').forEach(el => { el.textContent = label('gnav_back_home', 'Back to Home Page', 'Retour à la page d’accueil'); });
  }

  function hideOldBottomNavigation() {
    document.querySelectorAll('section#next').forEach(section => {
      const controls = [...section.querySelectorAll('a,button')];
      if (!controls.length) return;
      const group = controls[0].closest('nav, .grid, .flex');
      if (group && controls.every(control => group.contains(control))) group.style.setProperty('display','none','important');
      else controls.forEach(control => { control.style.setProperty('display','none','important'); });
    });
    const labelsByPage = {
      'timeline-l2.html':['Explore the World'],
      'production-l2.html':['View timeline'],
      'creator-l2.html':['Open Main site']
    };
    (labelsByPage[pageName] || []).forEach(text => {
      const control = [...document.querySelectorAll('a,button')].find(el => el.textContent.trim() === text);
      if (!control) return;
      const group = control.closest('nav, .grid, .flex') || control.parentElement;
      if (group) group.style.setProperty('display','none','important');
    });
  }

  function makeBottomNavigation() {
    if (document.querySelector('.l2-global-next')) return;
    const routes = nextRoutes[pageName];
    const footer = document.querySelector('footer');
    if (!routes) return;
    const section = document.createElement('section');
    section.className = 'l2-global-next';
    section.setAttribute('aria-label', 'Continue exploring');
    if (footer) footer.parentNode.insertBefore(section, footer);
    else document.body.appendChild(section);
    section.dataset.routes = JSON.stringify(routes);
  }

  function updateBottomNavigation() {
    const section = document.querySelector('.l2-global-next');
    if (!section) return;
    const routes = JSON.parse(section.dataset.routes);
    const kicker = label('gnav_continue', 'Continue Exploring', 'Poursuivre l’exploration');
    section.setAttribute('aria-label', kicker);
    const anchorKey = path => 'gnext_' + ((path.split('#')[1]) || 'saga');
    section.innerHTML = `<div class="l2-global-next-inner"><p class="l2-global-next-kicker">${kicker}</p><div class="l2-global-next-grid">${routes.map(([en,fr,path]) => `<a class="l2-global-next-link" href="${withLang(path)}"><span class="l2-global-next-label">${label(anchorKey(path), en, fr)}</span></a>`).join('')}</div></div>`;
  }

  function updateAll() {
    const header = stickyHeader();
    if (!header) return;
    makeLogoHome(header);
    makeMenu(header);
    updateMenu(header);
    normalizeHomeLabels();
    updateBottomNavigation();
  }

  function init() {
    const header = stickyHeader();
    if (!header) return;
    hideOldBottomNavigation();
    makeBottomNavigation();
    updateAll();
    const langControl = languageControl(header);
    if (langControl) langControl.addEventListener('click', () => setTimeout(updateAll, 0));
    new MutationObserver(updateAll).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
    setTimeout(updateAll, 0);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
