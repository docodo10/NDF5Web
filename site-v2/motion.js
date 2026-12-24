/* NDF5 v2: motion layer. No dependencies.
   1 menu and header   2 text splitting   3 hero ink press (WebGL)   4 scroll loop   5 poster wall */
(function () {
  'use strict';
  var root = document.documentElement, $ = function (s, p) { return (p || document).querySelector(s); };
  var $$ = function (s, p) { return Array.prototype.slice.call((p || document).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var ramp = function (v, a, b) { return clamp((v - a) / (b - a), 0, 1); };
  var mix = function (a, b, t) { return a + (b - a) * t; };
  var soft = function (t) { return t * t * (3 - 2 * t); };

  /* 1. Menu and header: always on, with or without motion ------------------ */
  var top = $('.top'), btn = $('[data-menu-toggle]'), menu = $('#mobile-menu');
  $$('a', menu).forEach(function (a, i) {
    var s = document.createElement('span'); s.textContent = a.textContent; a.textContent = ''; a.appendChild(s); a.style.setProperty('--i', i);
    a.addEventListener('click', function () { setMenu(false); });
  });
  function setMenu(open) {
    menu.classList.toggle('open', open); top.classList.toggle('open', open); menu.inert = !open;
    btn.setAttribute('aria-expanded', open); btn.textContent = open ? 'Close' : 'Menu'; root.style.overflow = open ? 'hidden' : '';
  }
  setMenu(false);
  btn.addEventListener('click', function () { setMenu(!menu.classList.contains('open')); });
  addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); btn.focus(); } });
  matchMedia('(min-width: 821px)').addEventListener('change', function () { setMenu(false); });

  var stage = $('.stage'), lastY = scrollY, sections = $$('.top nav a[href^="#"]').map(function (a) { return { a: a, el: $(a.getAttribute('href')) }; });
  function header() {
    var y = scrollY, past = y > stage.offsetHeight * .55;
    if (Math.abs(y - lastY) > 6 || !past) {
      top.classList.toggle('away', past && y > lastY && !top.contains(document.activeElement));
      top.classList.toggle('bar', past); lastY = y; if (past) top.classList.add('in'); /* also when someone scrolls away during the opening */
    }
    var now = null;
    sections.forEach(function (s) { if (s.el.getBoundingClientRect().top < innerHeight * .4) now = s; });
    sections.forEach(function (s) { s.a.classList.toggle('here', s === now); });
  }
  top.addEventListener('focusin', function () { top.classList.remove('away'); });
  addEventListener('scroll', header, { passive: true }); header();

  /* Motion stops here for people who asked their device for less of it. */
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (calm.matches || !root.classList.contains('js')) { root.classList.remove('js'); return; }
  calm.addEventListener('change', function () { location.reload(); });
  root.classList.add('ready');

  /* 2. Split text into words or letters ------------------------------------ */
  function split(el, letters) {
    var i = 0; if (letters) el.setAttribute('aria-label', el.innerText.replace(/\s+/g, ' ').trim());
    $$('br', el).forEach(function (b) { b.setAttribute('aria-hidden', 'true'); });
    Array.prototype.slice.call(el.childNodes).forEach(function (n) {
      if (n.nodeType !== 3) return;
      var f = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach(function (w) {
        if (!w) return; if (/^\s+$/.test(w)) { f.appendChild(document.createTextNode(' ')); return; }
        var o = document.createElement('span'); o.className = 'ln'; if (letters) o.setAttribute('aria-hidden', 'true');
        (letters ? Array.from(w) : [w]).forEach(function (c) { var s = document.createElement('span'); s.textContent = c; s.style.setProperty('--i', i++); o.appendChild(s); });
        f.appendChild(o);
      });
      el.replaceChild(f, n);
    });
  }
  $$('.roll').forEach(function (el) { split(el, el.hasAttribute('data-letters')); });
  $$('.ink-in').forEach(function (el) {
    el.innerHTML = el.textContent.trim().split(/\s+/).map(function (w) { var s = document.createElement('span'); s.className = 'w'; s.textContent = w; return s.outerHTML; }).join(' ');
  });
  $$('.t tbody tr').forEach(function (tr) { Array.prototype.forEach.call(tr.children, function (c, i) { c.style.setProperty('--c', i); }); });
  $$('.t.years tbody th > span').forEach(function (s) {
    var y = s.textContent, roll = ''; for (var d = 0; d < 20; d++) roll += '<u>' + d % 10 + '</u>';
    s.className = 'yr'; s.dataset.year = y;
    s.innerHTML = '<span class="sr">' + y + '</span>' + y.split('').map(function (d, k) { return '<i aria-hidden="true" style="--k:' + k + '"><b style="--n:' + (10 + +d) + '">' + roll + '</b></i>'; }).join('');
  });
  /* 3. Hero: open on DRAGO inside Domenico's pupil, pull back to the poster, then a
        loupe under the pointer or finger. On the way out the dots merge two by two, on
        the artwork's own grid, so they stay the same size and end as the printed ones.
        hero-eye.webp holds, top to bottom: the portrait's tones, the eye in detail, the word. */
  var FRAG = '#version 300 es\nprecision highp float;uniform sampler2D t,e;uniform vec4 box;uniform vec3 lens;uniform vec2 focus,tex;uniform float zoom,grow,dpr,H,W,rad,fine;out vec4 o;' +
    'vec4 soft(sampler2D t,vec2 uv,vec2 tex){vec2 s=uv*tex-.5,f=fract(s);s-=f;vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,w2=1.-w0-w1-w3;' +
    'vec2 a=w0+w1,b=w2+w3,p=(s-.5+w1/a)/tex,q=(s+1.5+w3/b)/tex;' +
    'return mix(mix(textureLod(t,q,0.),textureLod(t,vec2(p.x,q.y),0.),a.x),mix(textureLod(t,vec2(q.x,p.y),0.),textureLod(t,p,0.),a.x),a.y);}' +
    'float dots(vec2 a,float n){vec2 c=cos(6.2831853*fract((mod(n,2.)<.5?vec2(a.x+a.y,a.x-a.y)*.70710678:a)*exp2(n*.5)/11.4));return(c.x+c.y)*.25+.5;}' +
    'float deep(vec2 uv,vec2 s){vec2 a=uv*tex,z=vec2(1536.,2626.),q=(uv-vec2(.53916,.36235))/vec2(.10000,.13081),b=min(q,1.-q);' +
    'float d=0.,k=smoothstep(0.,.14,min(b.x,b.y))*smoothstep(5.,11.,zoom);' +
    'if(k<1.){vec2 v=vec2(uv.x,uv.y*.35948);d=zoom>4.?soft(e,v,z).r:textureLod(e,v,0.).r;}' +
    'if(k>0.)d=mix(d,soft(e,vec2(q.x,.37167+q.y*.46992),z).r,k);' +
    'd*=clamp(grow*2.4-length(s-box.xy-box.zw*vec2(.58916,.42567))*zoom/W*1.6,0.,1.);' +
    'float px=zoom*box.z/tex.x,L=max(0.,2.*log2(11.4*px/clamp(W*.012,8.5,14.))),n=floor(L),w=1.1*exp2(L*.5)/(11.4*px*dpr);' +
    'float c=smoothstep(-w,w,d*1.14-.08-(1.-mix(dots(a,n),dots(a,n+1.),L-n))*.95);' +
    'vec2 g=(a-tex*vec2(.58916,.42567))/4.851;g*=1.+.13*dot(g,g);' +
    'if(max(abs(g.x),abs(g.y)*4.)<1.){float m=1250.6/(9.702*px*dpr),v=(textureLod(e,vec2(.5+g.x*.40711,.92688+g.y*1.62844*.14623),max(0.,log2(m))).r-.5)*128./m;c*=1.-clamp(v+.5,0.,1.)*smoothstep(3.5,8.,zoom);}' +
    'return c;}' +
    'vec4 ink(vec2 p,float m){vec2 d=p-lens.xy;' +
    'vec2 s=focus+(lens.xy+d/m-focus)/zoom,uv=(s-box.xy)/box.zw;float z=zoom*m;' +
    'if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)return vec4(0.);' +
    'if(fine>0.&&m==1.&&z>1.7){float c=deep(uv,s);return vec4(vec3(.0706,.0392,.0314)*c,c);}' +
    'vec4 raw=texture(t,uv);if(z<1.04)return raw*grow;' +
    'if(fine>0.&&m==1.){float c=deep(uv,s);return mix(raw,vec4(vec3(.0706,.0392,.0314)*c,c),smoothstep(1.04,1.7,z));}' +
    'float k=clamp(.7/(z*box.z*dpr/tex.x),.03,.5),h=mix(1.06,mix(.5,.36,smoothstep(3.,12.,z)),grow),a=smoothstep(h-k,h+k,soft(t,uv,tex).a);' +
    'return mix(raw,vec4(vec3(.0706,.0392,.0314)*a,a),smoothstep(1.04,1.7,z));}' +
    'void main(){vec2 p=vec2(gl_FragCoord.x,H-gl_FragCoord.y)/dpr;float r=rad*lens.z,q=length(p-lens.xy),e=.75/dpr;' +
    'if(r<2.||q>r+3.){o=ink(p,1.);return;}' +
    'vec4 c=q<r?ink(p,mix(3.1,2.7,pow(q/r,6.))):ink(p,1.);float rim=smoothstep(r-1.6-e,r-1.6+e,q)*(1.-smoothstep(r-e,r+e,q));o=mix(c,vec4(1.),rim);}';

  var hero = { zoom: 1, grow: 1, lens: 0, x: 0, y: 0, tx: 0, ty: 0, want: 0, t0: 0, live: false, dirty: true };
  (function press() {
    var img = $('.ink', stage), title = $('h1', stage);
    function lit() { title.classList.add('in'); stage.classList.add('lit'); }
    function flat() { stage.classList.add('flat'); lit(); top.classList.add('in'); }
    function start(eye) {
      var cv = document.createElement('canvas'), gl; cv.className = 'press'; cv.setAttribute('aria-hidden', 'true');
      try {
        gl = cv.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'high-performance' }); if (!gl) return flat();
        var pr = gl.createProgram();
        [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.))[gl_VertexID],0.,1.);}'], [gl.FRAGMENT_SHADER, FRAG]].forEach(function (s) {
          var h = gl.createShader(s[0]); gl.shaderSource(h, s[1]); gl.compileShader(h);
          if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(pr, h);
        });
        gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr)); gl.useProgram(pr);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        [img, eye].forEach(function (pic, i) {
          if (!pic) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        });
      } catch (e) { return flat(); } /* no WebGL, or the page was opened straight from disk */
      var U = {}; ['box', 'lens', 'focus', 'tex', 'zoom', 'grow', 'dpr', 'H', 'W', 'rad', 'e', 'fine'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
      gl.uniform2f(U.tex, img.naturalWidth, img.naturalHeight); gl.uniform1i(U.e, 1); gl.uniform1f(U.fine, eye ? 1 : 0); stage.insertBefore(cv, img); stage.classList.add('gl');
      cv.addEventListener('webglcontextlost', function () { cv.remove(); stage.classList.remove('gl'); stage.classList.add('flat'); hero.live = false; });

      var W, H, r, box, far = 30, HOLD = eye ? 1600 : 0, PULL = eye ? 3900 : 2900;
      hero.size = function () {
        W = stage.clientWidth; H = stage.clientHeight; r = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.6e6 / (W * H)));
        cv.width = Math.round(W * r); cv.height = Math.round(H * r); gl.viewport(0, 0, cv.width, cv.height);
        box = [img.offsetLeft, img.offsetTop, img.offsetWidth, img.offsetHeight];
        gl.uniform4f(U.box, box[0], box[1], box[2], box[3]);
        var fx = box[0] + box[2] * .58916, fy = box[1] + box[3] * .42567; /* the word: it opens mid-screen and drifts to its place in the eye */
        if (eye) { far = Math.min(W * (W < 821 ? .74 : .5), 900) / (8.73 * box[2] / img.naturalWidth); fx = (fx * far - W / 2) / (far - 1); fy = (fy * far - Math.min(H, innerHeight) / 2) / (far - 1); }
        gl.uniform2f(U.focus, fx, fy); gl.uniform1f(U.W, W);
        gl.uniform1f(U.dpr, r); gl.uniform1f(U.H, cv.height); gl.uniform1f(U.rad, clamp(W * .098, 60, 150)); hero.dirty = true;
      };
      var EYES = [[.31, .35], [.404, .31], [.521, .445], [.593, .419], [.725, .576], [.788, .539]];
      function demo(now) {
        var p = (now - hero.demo) / 4200; if (p < 0) return; if (p >= 1) { hero.demo = 0; hero.want = 0; return; }
        var s = soft(p) * (EYES.length - 1), i = Math.min(s | 0, EYES.length - 2), f = soft(s - i);
        hero.tx = box[0] + box[2] * mix(EYES[i][0], EYES[i + 1][0], f); hero.ty = box[1] + box[3] * mix(EYES[i][1], EYES[i + 1][1], f);
        if (hero.lens < .02) { hero.x = hero.tx; hero.y = hero.ty; } hero.want = p < .84 ? 1 : 0;
      }
      hero.draw = function (now, out) {
        if (hero.demo) demo(now);
        var intro = 1;
        if (hero.t0) {
          var t = now - hero.t0; intro = ramp(t, HOLD, HOLD + PULL);
          var e = eye ? 1 - Math.pow(1 - Math.pow(intro, 1.4), 2.05) : 1 - Math.pow(1 - Math.pow(intro, 1.35), 3.4);
          hero.zoom = Math.exp(Math.log(far) * (1 - e)) * (eye ? 1 + .07 * (1 - soft(ramp(t, 0, HOLD + 400))) : 1); hero.grow = eye ? soft(ramp(t, 0, 1000)) : soft(ramp(t, 0, 620));
          if (intro > (eye ? .58 : .5)) lit();
          if (intro > (eye ? .68 : .62)) top.classList.add('in');
          if (intro === 1) { hero.t0 = 0; hero.demo = now + 900; } hero.dirty = true;
        }
        var l = hero.lens; hero.lens += (hero.want - hero.lens) * .09; hero.x += (hero.tx - hero.x) * .13; hero.y += (hero.ty - hero.y) * .13;
        if (Math.abs(l - hero.lens) > .0005 || (hero.lens > .01 && Math.abs(hero.tx - hero.x) + Math.abs(hero.ty - hero.y) > .1) || hero.out !== out) hero.dirty = true;
        hero.out = out; if (!hero.dirty) return; hero.dirty = false;
        gl.uniform3f(U.lens, hero.x, hero.y, hero.lens * ramp(intro, .85, 1)); gl.uniform1f(U.zoom, hero.zoom * (1 + out * out * .9)); gl.uniform1f(U.grow, hero.grow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      hero.size(); hero.live = true;
      if (scrollY < H * .6) { hero.t0 = performance.now(); hero.zoom = far; hero.grow = 0; } else { lit(); top.classList.add('in'); }

      function aim(e) {
        hero.demo = 0;
        var b = stage.getBoundingClientRect(); hero.tx = e.clientX - b.left; hero.ty = e.clientY - b.top;
        if (hero.lens < .02) { hero.x = hero.tx; hero.y = hero.ty; } hero.want = 1;
      }
      stage.addEventListener('pointermove', aim); stage.addEventListener('pointerdown', aim);
      ['pointerleave', 'pointercancel'].forEach(function (n) { stage.addEventListener(n, function () { hero.want = 0; }); });
      stage.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') hero.want = 0; });
    }
    function ready(i) { return i.decode ? i.decode().then(function () { return i; }) : Promise.resolve(i); }
    var eye = new Image(); eye.src = img.dataset.eye; /* if it is slow or missing, the opening does without the word */
    var word = Promise.race([ready(eye), new Promise(function (ok) { setTimeout(ok, 3000); })]).catch(function () {});
    Promise.all([word, ready(img)]).then(function (a) { start(a[0]); }, flat);
  })();

  /* 4. Scroll loop: reveals fire once; scrubbed pieces follow a smoothed scroll */
  var seen = [], scrubs = [], vh = innerHeight, docH = 1e9, stageH = 1, y = scrollY, title = $('.stage h1');
  function pageTop(el) { var t = 0; while (el) { t += el.offsetTop; el = el.offsetParent; } return t; }
  function reveal(sel, o) { $$(sel).forEach(function (el, i) { if (el.closest('.stage')) return; var at = o && o.at ? el.closest(o.at) || el : el; if (o && o.d) el.style.setProperty('--d', o.d(el, i) + 's'); seen.push({ el: el, at: at, edge: o && o.edge || .88, done: o && o.done && function () { o.done(el); } }); }); }
  reveal('.roll'); reveal('.up'); reveal('.rule', { edge: .95 }); reveal('.t tbody tr', { edge: .92, done: function (tr) { var s = $('.yr', tr); if (s) setTimeout(function () { s.textContent = s.dataset.year; s.className = 'set'; }, 2300); } }); reveal('.wipe', { edge: innerWidth > 820 ? .9 : .98 });
  function scrub(sel, fn, wide) { $$(sel).forEach(function (el) { scrubs.push({ el: el, fn: fn, wide: wide }); }); }

  /* words ink in as they cross the middle of the screen */
  scrub('.ink-in', function (el, a, h) {
    var w = el._w || (el._w = $$('.w', el)), n = w.length, p = ramp(vh * .86 - a, 0, h + vh * .3) * (n + 7);
    for (var i = 0; i < n; i++) { var o = .13 + .87 * clamp((p - i) / 7, 0, 1); if (w[i]._o !== o) { w[i]._o = o; w[i].style.opacity = o; } }
  });
  /* the dinner opens from a small frame to the full width of the screen */
  scrub('.opens', function (el, a, h) {
    var p = 1 - Math.pow(1 - ramp(vh - a, vh * .05, vh * .78), 2), q = 1 - p, s = innerWidth > 820 ? 27 : 13;
    el.style.clipPath = 'inset(' + (q * 17).toFixed(2) + '% ' + (q * s).toFixed(2) + '%)';
    $('img', el).style.transform = 'translate3d(0,' + ((ramp(vh - a, 0, vh + h) - .5) * 7).toFixed(2) + '%,0) scale(' + (1.09 + q * .34).toFixed(4) + ')';
  });
  /* pictures drift inside their frames */
  scrub('.wipe img', function (el, a, h) { el.style.transform = 'translate3d(0,' + ((ramp(vh - a, 0, vh + h) - .5) * 11).toFixed(2) + '%,0) scale(1.13)'; });
  /* the three columns of the world travel at different speeds */
  scrub('[data-speed]', function (el, a, h) { el.style.transform = 'translate3d(0,' + ((.5 - ramp(vh - a, 0, vh + h)) * +el.dataset.speed).toFixed(1) + 'px,0)'; }, true);
  /* the jet flies its own heading, away from us, towards the island */
  scrub('.jet', function (el, a, h) {
    var p = ramp(vh - a, 0, vh + h), t = mix(-1, 1, p), b = el.firstElementChild.offsetWidth;
    $('.cam', el).style.transform = 'scale(' + mix(1.02, 1.17, p).toFixed(4) + ')';
    $('.plane', el).style.transform = 'translate3d(' + (b * (t < 0 ? t * .34 : t * .145)).toFixed(1) + 'px,' + (b * (t < 0 ? -t * .175 : -t * .078)).toFixed(1) + 'px,0) rotate(' + (t * -3.2).toFixed(2) + 'deg) scale(' + Math.exp(-t * .62).toFixed(4) + ')';
  });
  /* portraits sit a little deeper than their panels */
  scrub('.po', function (el, a, h) { el._s = (1 - ramp(vh - a, 0, vh * .5 + h)) * 7; });
  /* the last logo prints as the page runs out */
  var sign = $('.sign');
  function last(y) {
    var h = sign.offsetHeight, p = clamp(1 - (docH - vh - y) / (h * 1.05), 0, 1);
    if (sign._p === p) return; sign._p = p; sign.classList.toggle('full', p > .985);
    sign.style.setProperty('--dot', (p * 17.5).toFixed(2) + 'px'); sign.style.transform = 'translate3d(0,' + ((1 - p) * 42).toFixed(2) + '%,0)';
  }

  function measure() {
    if (!vh || innerWidth > 820 || Math.abs(innerHeight - vh) >= 140) vh = innerHeight; docH = root.scrollHeight; stageH = stage.offsetHeight; seen.concat(scrubs).forEach(function (s) { var e = s.at || s.el; s.top = pageTop(e); s.h = e.offsetHeight; });
    if (hero.live && (stage.clientWidth !== hero.w || stage.clientHeight !== hero.h)) { hero.w = stage.clientWidth; hero.h = stage.clientHeight; hero.size(); }
    wake();
  }
  var seenW = innerWidth;
  function resized() { if (innerWidth === seenW && Math.abs(innerHeight - vh) < 140 && matchMedia('(hover: none)').matches) return; seenW = innerWidth; measure(); }

  /* 5. Poster wall -------------------------------------------------------- */
  var wall = $('.wall'), posters = $$('.po', wall).map(function (el) { return { el: el, img: $('.pt img', el), cap: $('figcaption', el), x: 0, y: 0, tx: 0, ty: 0 }; });
  posters.forEach(function (p, i) {
    var wide = innerWidth > 820; p.el.style.setProperty('--d', (wide ? [0, .14, .24, .34, 0, .1, .2, .3][i] : i % 2 ? 0 : .1) + 's');
    seen.push({ el: p.el, at: p.el, edge: wide ? .78 : .99, done: function () { setTimeout(function () { p.el.classList.add('done'); }, 2700); } });
    if (matchMedia('(hover: hover)').matches) {
      p.el.addEventListener('pointermove', function (e) { var b = p.el.getBoundingClientRect(); p.tx = (e.clientX - b.left) / b.width - .5; p.ty = (e.clientY - b.top) / b.height - .5; wake(); });
      p.el.addEventListener('pointerleave', function () { p.tx = p.ty = 0; wake(); });
    }
  });
  function wallMove() {
    var busy = false;
    posters.forEach(function (p) {
      p.x += (p.tx - p.x) * .1; p.y += (p.ty - p.y) * .1; if (Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y) > .001) busy = true;
      var k = (p.x.toFixed(3) + p.y.toFixed(3) + (p.el._s || 0).toFixed(2)); if (p.k === k) return; p.k = k;
      p.img.style.transform = 'translate3d(' + (p.x * -26).toFixed(1) + 'px,calc(' + (p.el._s || 0).toFixed(2) + '% + ' + ((p.y + .5) * (p.x || p.y ? 10 : 0)).toFixed(1) + 'px),0)';
      p.cap.style.translate = (p.x * 14).toFixed(1) + 'px ' + (p.y * 8).toFixed(1) + 'px';
    });
    return busy;
  }

  var running = false, idle = 0;
  function wake() { idle = 0; if (!running) { running = true; requestAnimationFrame(tick); } }
  function tick(now) {
    var target = scrollY, moved = Math.abs(target - y) > .15; y = moved ? y + (target - y) * .16 : target;
    for (var i = seen.length; i--;) if (target + vh * seen[i].edge > seen[i].top || target + vh >= docH - 4) { seen[i].el.classList.add('in'); if (seen[i].done) seen[i].done(); seen.splice(i, 1); }
    if (moved || idle < 2) {
      scrubs.forEach(function (s) {
        var a = s.top - y; if (a > vh * 1.15 || a + s.h < -vh * .3) return;
        if (s.wide && innerWidth <= 820) { s.el.style.transform = ''; return; } s.fn(s.el, a, s.h);
      });
      last(y);
    }
    var out = ramp(y, 0, stageH), onHero = out < 1;
    if (onHero) { title.style.transform = 'translate3d(0,' + (-out * 150).toFixed(1) + 'px,0)'; if (hero.live) hero.draw(now, out); }
    var wallBusy = wallMove();
    if (moved || wallBusy || (onHero && hero.live && (hero.t0 || hero.demo || hero.dirty || hero.want || hero.lens > .002))) idle = 0; else idle++;
    if (idle < 6 || (onHero && !hero.live && !stage.classList.contains('flat'))) requestAnimationFrame(tick); else running = false;
  }
  addEventListener('scroll', wake, { passive: true }); stage.addEventListener('pointermove', wake); stage.addEventListener('pointerdown', wake);
  addEventListener('resize', resized); addEventListener('load', measure); new ResizeObserver(measure).observe($('.m'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  measure();
})();
