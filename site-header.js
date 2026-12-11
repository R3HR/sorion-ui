/*
 * SORION Kopfzeile, EINE fuer alle Seiten (24.10.2026)
 *
 * Anlass (Nutzer-Feedback): "Wenn man oben die Seiten durchklickt, veraendert sich
 * immer die Breite bzw. Hoehe vom Header. Das Logo springt die ganze Zeit durch die
 * Gegend. Bei Leaderboard fehlt es komplett."
 *
 * Ursache: Jede Seite brachte ihre eigene Kopfzeile mit. Vier Bauarten (Logo mit
 * und ohne Untertitel, verschiedene Schriftgroessen und Abstaende), zwei Seiten
 * ganz ohne Logo, und weil die Kopfzeile INNERHALB des Inhaltsrahmens sass, wanderte
 * das Logo mit dessen Breite mit (640 px auf dem Profil, 1600 px auf dem Markt).
 *
 * Deshalb: Dieses Skript steht als ERSTES Element im <body> jeder Seite, laeuft
 * synchron und setzt die Kopfzeile ausserhalb des Inhaltsrahmens ein, immer gleich
 * breit, gleich hoch, mit denselben Eintraegen. Eigene Klassen mit Praefix "sx-"
 * und keine Tag-Selektoren (header, nav), damit das CSS der Seiten nicht hineinwirkt.
 *
 * Seitenspezifische Knoepfe: Eine Seite kann VOR diesem Skript ein
 * <template id="page-header-actions"> ablegen, dessen Inhalt rechts eingesetzt wird.
 */

/*
 * SITZUNG, EINE fuer alle Seiten (11.12.2026, BUG-0xx "stilles Ausloggen")
 *
 * Anlass (Jonas): "Wir werden automatisch ausgeloggt wenn unser Token ablaeuft,
 * bekommen dafuer aber keine Info und landen nicht wieder beim Login-Screen."
 *
 * Ursachen:
 *  1. Die Kopfzeile zeigte "◉ <SLUG>" allein anhand von `sorion_own` (dem
 *     gemerkten Slug) und pruefte nie, ob die Sitzung noch lebt.
 *  2. Erneuerung des Supabase-Tokens gab es nur als Insel in profile.html,
 *     portfolio.html und rewards.html (drei Varianten), auf allen anderen Seiten
 *     gar nicht - und keine schickte bei endgueltig ungueltiger Sitzung zum Login.
 *  3. portfolio.html las fuer die Manager-RPCs (SEC-006) den Token ROH aus, ohne
 *     Erneuerung -> nach 1 Std. 401, still leere bzw. alte Daten.
 *
 * Deshalb: window.SorionAuth. Liefert einen GUELTIGEN Token (erneuert bei Bedarf),
 * beendet die Sitzung sauber, wenn Supabase die Erneuerung ablehnt, und merkt sich
 * den Grund, damit die Kopfzeile den Hinweis zeigen kann. Alle Seiten nutzen das.
 */
window.SorionAuth = (function () {
  var URL = 'https://jxhdlcpdupmkpsoytzes.supabase.co';
  var KEY = 'sb_publishable_cplVdUDlMw1S5IcjlwxPTA_Mx8G7016';
  var SK  = 'sorion_session';

  function read() {
    try { return JSON.parse(localStorage.getItem(SK) || 'null'); } catch (e) { return null; }
  }
  // Ablauf in ms. Beide Speicherformate verstehen: eigenes `expires_at` (Sekunden)
  // oder - falls eine Seite die rohe Supabase-Antwort abgelegt hat - das `exp` im JWT.
  function expiresMs(s) {
    if (s && s.expires_at) return Number(s.expires_at) * 1000;
    try { return JSON.parse(atob(s.access_token.split('.')[1])).exp * 1000; } catch (e) { return 0; }
  }
  function save(d, prev) {
    var s = {
      access_token:  d.access_token,
      refresh_token: d.refresh_token || (prev && prev.refresh_token),
      expires_at:    Math.floor(Date.now() / 1000) + (d.expires_in || 3600) - 60,
    };
    localStorage.setItem(SK, JSON.stringify(s));
    return s;
  }
  // Sitzung beenden: alles Sitzungsgebundene raeumen, Grund fuer den Hinweis merken.
  function end(reason) {
    ['sorion_session', 'sorion_own', 'sorare_access_token', 'sorare_refresh_token']
      .forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    try { sessionStorage.setItem('sorion_logout_reason', reason || 'expired'); } catch (e) {}
  }

  // Nur EINE Erneuerung gleichzeitig: Supabase rotiert Refresh-Tokens. Zwei parallele
  // Anfragen mit demselben Refresh-Token koennen sich gegenseitig ausloggen.
  var inflight = null;
  function refresh(s) {
    if (inflight) return inflight;
    inflight = fetch(URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': KEY },
      body: JSON.stringify({ refresh_token: s.refresh_token }),
    }).then(function (r) {
      // Supabase lehnt ab (Token widerrufen/abgelaufen) -> Sitzung ist wirklich tot
      if (r.status === 400 || r.status === 401 || r.status === 403) return { dead: true };
      if (!r.ok) return { transient: true };
      return r.json().then(function (d) { return d && d.access_token ? { session: save(d, s) } : { dead: true }; });
    }).catch(function () {
      return { transient: true };   // Netzwerkfehler: NICHT ausloggen, spaeter erneut versuchen
    }).then(function (res) { inflight = null; return res; });
    return inflight;
  }

  // Gueltigen Token liefern. null = nicht (mehr) angemeldet bzw. gerade nicht erneuerbar.
  function token() {
    var s = read();
    if (!s || !s.access_token) return Promise.resolve(null);
    if (Date.now() < expiresMs(s) - 30000) return Promise.resolve(s.access_token);
    if (!s.refresh_token) { end('expired'); return Promise.resolve(null); }
    return refresh(s).then(function (res) {
      if (res.session) return res.session.access_token;
      if (res.dead) end('expired');
      return null;
    });
  }

  // Fuer Seiten: ein angemeldeter Request kam trotz frischem Token mit 401 zurueck.
  function expired() {
    end('expired');
    if (!/profile\.html$/i.test(location.pathname)) location.href = 'profile.html?expired=1';
  }

  return { read: read, token: token, save: save, end: end, expired: expired, hasSession: function () { return !!(read() || {}).access_token; } };
})();

(function () {
  var file = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  if (file.indexOf('.') < 0) file = 'index.html';

  var SUB = {
    'index.html': 'Market Intelligence',
    'portfolio.html': 'Portfolio',
    'rewards.html': 'Leaderboards',
    'thresholds.html': 'Thresholds',
    'gameweeks.html': 'Gameweek History',
    'accuracy.html': 'Accuracy',
    'profile.html': 'Account',
    'legal.html': 'Legal & Privacy'
  };

  var NAV = [
    { href: 'index.html',      label: 'Market',       page: 'index.html' },
    { href: 'rewards.html',    label: 'Leaderboards', page: 'rewards.html' },
    { href: 'thresholds.html', label: 'Thresholds',   page: 'thresholds.html' },
    { href: '#',               label: 'Manager Search', action: 'search' },
    { href: 'https://craftlog.pro', label: 'Craft_LOG', external: true }
  ];

  var css = [
    // Platz fuer die Scrollleiste immer freihalten: sonst ruecken Kopfzeile und
    // Navigation um ihre Breite, je nachdem ob eine Seite scrollt oder nicht.
    // scrollbar-width hat in aktuellem Chrome VORRANG vor ::-webkit-scrollbar. Drei
    // Seiten setzten es am html-Element, die uebrigen nicht: 2 px Unterschied.
    'html{scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:rgba(176,96,255,.35) transparent}',
    // Dieselbe Scrollleiste auf allen Seiten: drei Seiten hatten eine eigene mit 8 px,
    // die uebrigen die Standardbreite. Der Unterschied verschob die Navigation um 5 px.
    '::-webkit-scrollbar{width:8px;height:8px}',
    '::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}',
    '::-webkit-scrollbar-thumb{background:#2a2a45;border-radius:4px}',
    '::-webkit-scrollbar-thumb:hover{background:#b060ff}',
    '.sx-head-outer{position:relative;z-index:5;max-width:1600px;margin:0 auto;padding:0 32px;box-sizing:border-box}',
    // Zeilenhoehe fest: sonst erbt die Navigation die der Seite und wird mobil je
    // nach Seite 159 bis 171 px hoch.
    '.sx-head{line-height:1.2;font-size:16px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;',
    '  min-height:96px;padding:20px 0;border-bottom:1px solid #2a2a45;margin-bottom:32px;position:relative;box-sizing:border-box}',
    '.sx-head::after{content:"";position:absolute;bottom:-1px;left:0;height:1px;width:40%;',
    '  background:linear-gradient(90deg,#b060ff,transparent);animation:sx-scan 3s ease-in-out infinite}',
    '@keyframes sx-scan{0%{width:0;opacity:1}50%{width:60%;opacity:.8}100%{width:100%;opacity:0}}',
    '.sx-logo{display:flex;flex-direction:column;justify-content:center;text-decoration:none;line-height:1}',
    '.sx-mark{font-family:"Orbitron",monospace;font-size:38px;font-weight:900;letter-spacing:4px;',
    '  color:#e8e8ff;text-shadow:0 0 20px rgba(176,96,255,.5);white-space:nowrap}',
    '.sx-cur{color:#b060ff;animation:sx-blink 1.2s steps(2) infinite}',
    '@keyframes sx-blink{50%{opacity:0}}',
    '.sx-sub{margin-top:8px;font-family:"Share Tech Mono",monospace;font-size:9px;letter-spacing:.3em;',
    '  text-transform:uppercase;color:#b060ff;opacity:.8;white-space:nowrap}',
    '.sx-nav{display:flex;align-items:center;gap:24px;flex-wrap:wrap}',
    '.sx-link{font-family:"Exo 2",sans-serif;font-size:12px;font-weight:500;letter-spacing:.1em;',
    '  text-transform:uppercase;color:#9090c0;text-decoration:none;padding:12px 6px;margin:-12px -6px;',
    '  background:none;border:0;cursor:pointer;transition:color .2s}',
    '.sx-link:hover{color:#b060ff}',
    '.sx-link.sx-active{color:#e8e8ff}',
    // Alles ausdruecklich setzen: profile.html gestaltet `button` global (12 px
    // Abstand oben, andere Schrift) und machte die Kopfzeile dort 12 px hoeher.
    '.sx-support{margin:0;width:auto;display:inline-block;font-weight:400;line-height:1.2;filter:none;',
    '  font-family:"Share Tech Mono",monospace;font-size:12px;letter-spacing:.1em;',
    '  text-transform:uppercase;cursor:pointer;color:#b060ff;background:rgba(176,96,255,.10);',
    '  border:1px solid rgba(176,96,255,.55);border-radius:6px;padding:10px 16px;white-space:nowrap;transition:all .15s}',
    '.sx-support:hover{background:#b060ff;color:#0d0d1a;border-color:#b060ff;',
    '  box-shadow:0 0 18px rgba(176,96,255,.4);transform:translateY(-1px)}',
    '@media (max-width:720px){',
    '  .sx-head-outer{padding:0 14px}',
    '  .sx-head{min-height:64px;padding:14px 0;margin-bottom:22px}',
    '  .sx-mark{font-size:20px;letter-spacing:2px}',
    '  .sx-sub{display:none}',
    '  .sx-nav{gap:14px}',
    '}',
    // Hinweis "Sitzung abgelaufen" (SorionAuth) - direkt unter der Kopfzeile
    '.sx-expired{max-width:1600px;margin:-16px auto 20px;padding:10px 14px;box-sizing:border-box;',
    '  display:flex;align-items:center;gap:12px;border:1px solid rgba(255,90,110,.45);',
    '  background:rgba(255,90,110,.08);border-radius:8px;color:#f0f0f5;',
    '  font-family:"IBM Plex Mono",monospace;font-size:12px;letter-spacing:.02em}',
    '.sx-expired a{color:#ff7a8a;font-weight:600}',
    '.sx-expired button{margin-left:auto;background:none;border:0;color:#9a9aae;font-size:16px;',
    '  line-height:1;cursor:pointer;padding:0 2px}',
    '.sx-expired button:hover{color:#f0f0f5}'
  ].join('\n');

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var links = NAV.map(function (n) {
    var cls = 'sx-link' + (n.page === file ? ' sx-active' : '');
    if (n.action === 'search') {
      return '<a class="' + cls + '" href="#" onclick="sxManagerSearch();return false;">' + esc(n.label) + '</a>';
    }
    var ext = n.external ? ' target="_blank" rel="noopener"' : '';
    var cur = n.page === file ? ' aria-current="page"' : '';
    return '<a class="' + cls + '" href="' + n.href + '"' + ext + cur + '>' + esc(n.label) + '</a>';
  }).join('');

  var html =
    '<style id="sx-header-css">' + css + '</style>' +
    '<div class="sx-head-outer"><div class="sx-head" role="banner">' +
      '<a class="sx-logo" href="index.html" aria-label="SORION home">' +
        '<span class="sx-mark">SORION<span class="sx-cur">_</span></span>' +
        '<span class="sx-sub">// ' + esc(SUB[file] || 'Market Intelligence') + '</span>' +
      '</a>' +
      '<div class="sx-nav" role="navigation" aria-label="Main">' +
        links +
        '<span id="sx-actions" style="display:contents"></span>' +
        '<button class="sx-support" type="button" onclick="sxSupport()" title="Support SORION">&#9749; Support</button>' +
        '<a class="sx-link' + (file === 'profile.html' ? ' sx-active' : '') + '" id="btn-profile" href="profile.html">&#9673; Profile</a>' +
      '</div>' +
    '</div></div>';

  var me = document.currentScript;
  if (me) me.insertAdjacentHTML('afterend', html);
  else document.body.insertAdjacentHTML('afterbegin', html);

  // Seitenspezifische Knoepfe (falls die Seite welche mitbringt)
  var tpl = document.getElementById('page-header-actions');
  var slot = document.getElementById('sx-actions');
  if (tpl && slot && tpl.content) slot.appendChild(tpl.content.cloneNode(true));

  // Eigener Manager statt "Profile". Sofort aus dem Speicher (kein Flackern), danach
  // pruefen, ob die Sitzung wirklich noch lebt. Vorher blieb "◉ SLUG" auch nach
  // abgelaufener Sitzung stehen: man sah eingeloggt aus, war es aber nicht.
  function showOwn(own) {
    var b = document.getElementById('btn-profile');
    if (!b) return;
    if (own) {
      b.textContent = '◉ ' + String(own).toUpperCase();
      b.href = 'portfolio.html?manager=' + encodeURIComponent(own);
    } else {
      b.innerHTML = '&#9673; Sign in';
      b.href = 'profile.html';
    }
  }

  // Hinweisbalken. Erscheint, wenn SorionAuth die Sitzung beendet hat - auf dieser
  // Seite oder auf der vorherigen (Grund steht dann in sessionStorage).
  function showExpiredNotice() {
    if (document.getElementById('sx-expired')) return;
    var outer = document.querySelector('.sx-head-outer');
    if (!outer) return;
    var bar = document.createElement('div');
    bar.id = 'sx-expired';
    bar.className = 'sx-expired';
    bar.setAttribute('role', 'status');
    bar.innerHTML = 'Your session has expired. <a href="profile.html">Please sign in again</a>.' +
                    '<button type="button" aria-label="Dismiss">&times;</button>';
    bar.querySelector('button').onclick = function () { bar.parentNode.removeChild(bar); };
    outer.parentNode.insertBefore(bar, outer.nextSibling);
    try { sessionStorage.removeItem('sorion_logout_reason'); } catch (e) {}
  }

  try {
    var own = localStorage.getItem('sorion_own');
    var hadSession = !!(window.SorionAuth && SorionAuth.hasSession());

    // Nach einer Weiterleitung (oder einem Abbruch auf der Vorseite) Hinweis zeigen
    var reason = null;
    try { reason = sessionStorage.getItem('sorion_logout_reason'); } catch (e) {}
    if (reason || /[?&]expired=1/.test(location.search)) showExpiredNotice();

    if (!hadSession) {
      // Slug gemerkt, aber keine Sitzung: alle Stellen, die sorion_own setzen, verlangen
      // eine Sitzung - der Slug ist also veraltet. Nicht eingeloggt darstellen.
      // (Gaeste ohne gemerkten Slug behalten die normale "Profile"-Beschriftung.)
      if (own) {
        try { localStorage.removeItem('sorion_own'); } catch (e) {}
        showOwn(null);
      }
    } else {
      if (own) showOwn(own);
      SorionAuth.token().then(function (tok) {
        // Erneuerung endgueltig abgelehnt -> SorionAuth hat die Sitzung schon beendet
        if (!tok && !SorionAuth.hasSession()) { showOwn(null); showExpiredNotice(); }
      });
    }
  } catch (e) {}

  // Manager Search gibt es als Fenster nur auf Markt und Portfolio. Ueberall sonst
  // auf den Markt wechseln und das Fenster dort oeffnen.
  window.sxManagerSearch = function () {
    if (typeof window.openManagerSearch === 'function') return window.openManagerSearch();
    location.href = 'index.html?search=1';
  };

  // Support-Fenster: support.js nachladen, falls die Seite es nicht hat.
  window.sxSupport = function () {
    if (typeof window.openSupport === 'function') return window.openSupport();
    var s = document.createElement('script');
    s.src = 'support.js';
    s.onload = function () { if (typeof window.openSupport === 'function') window.openSupport(); };
    document.head.appendChild(s);
  };
})();
