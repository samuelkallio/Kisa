// Amexi – yhteinen käyttöliittymä (kisa-ui.js). Tavallinen skripti: funktiot ovat globaaleja, kuten kisa-core.js:ssä.
// Käytössä index.html:ssä (Kisa) ja peli.html:ssä (americano, mexicano, kunkku), jotta ikkunat, ilmoitukset, asetukset,
// jakaminen (QR), koodit, Hallinnan ruudut ja pelaajan lomake näyttävät ja toimivat samalla tavalla pelimuodosta riippumatta.
// Tyylit: kisa-ui.css. Sivulla pitää olla <div id="sheetHost"> ja <div id="toastHost">.
// Ladataan kisa-core.js:n ja qrcode.js:n jälkeen (käyttää LOCAL_MODE, backend, esc, parsePlayerEntry, levelLabel).

// ---------- Leikepöytä ----------
async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    try { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); resolve(); } catch (e) { reject(e); }
  });
}
async function copyText(text, okMsg) { try { await copyToClipboard(text); showToast(okMsg || 'Kopioitu'); } catch (e) { notify('Kopiointi ei onnistunut: ' + text); } }


// ---------- Ikonit, ilmoitukset, alalaidan paneelit ----------
const ICONS = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  court: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14M3 12h18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6M17 4.5a3.5 3.5 0 0 1 0 7M22 20c0-2.5-1.5-4.5-4-5.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>',
  rename: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7 1.4 0 2.6.3 3.6.9"/><path d="M18.5 13.5l2 2-5 5H13.5v-2z"/>',
  tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  rest: '<path d="M17 18a5 5 0 0 1-10 0M12 2v4M4.9 6.9l1.4 1.4M19.1 6.9l-1.4 1.4M2 13h2M20 13h2"/>',
  coffee: '<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8zM6 2v2M10 2v2M14 2v2"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/>',
  flag: '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.01"/>'
};
function icon(name, cls) {
  return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

function showToast(msg, opts = {}) {
  if (typeof opts === 'string') opts = { type: opts };
  const host = document.getElementById('toastHost');
  if (!host) return;
  const type = opts.type || 'info';
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const m = document.createElement('span');
  m.textContent = msg;
  t.appendChild(m);
  const close = () => { if (t.parentNode) t.remove(); };
  if (opts.action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = opts.action.label;
    b.onclick = () => { close(); opts.action.fn(); };
    t.appendChild(b);
  }
  host.appendChild(t);
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(close, opts.ms || (type === 'error' ? 5000 : (opts.action ? 6000 : 2200)));
}
function notify(msg, type = 'error') { showToast(msg, { type }); }

// ---------- Alalaidan paneelit (sheet) ----------
const sheets = [];
function openSheet(o) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet${o.full ? ' full' : ''}" role="dialog" aria-modal="true">
    <div class="sheet-handle"></div>
    <div class="sheet-head"><h2></h2><button class="icon-btn" type="button" aria-label="Sulje">${icon('close')}</button></div>
    <div class="sheet-body"></div><div class="sheet-foot"></div></div>`;
  const s = {
    el: wrap, o, state: o.state || {},
    body: wrap.querySelector('.sheet-body'), foot: wrap.querySelector('.sheet-foot'),
    setTitle(t) { wrap.querySelector('h2').textContent = t; },
    refresh() {
      const fs = captureFocus(s.body);
      s.body.innerHTML = ''; s.foot.innerHTML = '';
      if (o.title) s.setTitle(typeof o.title === 'function' ? o.title(s) : o.title);
      o.render(s);
      s.foot.classList.toggle('hidden', !s.foot.childNodes.length);
      restoreFocus(s.body, fs);
    },
    close(v) {
      const i = sheets.indexOf(s);
      if (i >= 0) sheets.splice(i, 1);
      wrap.remove();
      if (o.onClose) o.onClose(v);
    }
  };
  wrap.querySelector('.sheet-head .icon-btn').onclick = () => s.close();
  if (o.noClose) wrap.querySelector('.sheet-head .icon-btn').classList.add('hidden');
  wrap.addEventListener('click', (e) => { if (e.target === wrap && !o.noClose) s.close(); });
  // Pyyhkäisy alas sulkee
  const handle = wrap.querySelector('.sheet-handle'), panel = wrap.querySelector('.sheet');
  handle.addEventListener('pointerdown', (e) => {
    if (o.noClose) return;
    const y0 = e.clientY; let dy = 0;
    panel.style.transition = 'none';
    const move = (ev) => { dy = Math.max(0, ev.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      panel.style.transition = ''; panel.style.transform = '';
      if (dy > 80) s.close();
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });
  document.getElementById('sheetHost').appendChild(wrap);
  sheets.push(s);
  s.refresh();
  return s;
}
function closeAllSheets() { [...sheets].reverse().forEach(s => s.close()); }
function refreshLiveSheets() { sheets.forEach(s => { if (s.o.live) s.refresh(); }); }

function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html !== undefined) n.innerHTML = html; return n; }
function btn(label, cls, onClick, ic) {
  const b = el('button', 'btn' + (cls ? ' ' + cls : ''), (ic ? icon(ic) : '') + `<span>${label}</span>`);
  b.type = 'button';
  if (onClick) b.onclick = onClick;
  return b;
}

function askConfirm(text, o = {}) {
  return new Promise(resolve => {
    let answered = false;
    openSheet({
      title: o.title || 'Vahvista',
      onClose: (v) => { if (!answered) resolve(false); },
      render(s) {
        const p = el('p', 'info-text');
        p.style.whiteSpace = 'pre-line';
        p.textContent = text;
        s.body.appendChild(p);
        const row = el('div', 'btn-row');
        row.appendChild(btn('Peruuta', 'ghost', () => s.close()));
        row.appendChild(btn(o.ok || 'Jatka', o.danger ? 'danger' : '', () => { answered = true; resolve(true); s.close(); }));
        s.foot.appendChild(row);
      }
    });
  });
}

// ---------- Teema, zoom ja tiivis tila ----------
function applyTheme(theme) {
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  else if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem('APP_ui_theme', theme); } catch (e) {}
  updateThemeColorMeta();
}
function getThemeSetting() { try { return localStorage.getItem('APP_ui_theme') || 'auto'; } catch (e) { return 'auto'; } }
function updateThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (document.documentElement.getAttribute('data-theme') !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  meta.setAttribute('content', isDark ? '#171a23' : '#ffffff');
}
if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateThemeColorMeta);

let uiScaleAdjust = 0;
const UI_ZOOM_BASE = 1.25, UI_ZOOM_MIN = -30, UI_ZOOM_MAX = 40;
function applyUiScale(adj) {
  adj = Math.max(UI_ZOOM_MIN, Math.min(UI_ZOOM_MAX, Math.round(adj / 5) * 5));
  uiScaleAdjust = adj;
  document.documentElement.style.setProperty('--text-scale', String(UI_ZOOM_BASE * (100 + adj) / 100));
  try { localStorage.setItem('APP_ui_zoom', String(adj)); } catch (e) {}
  updateCompact();
}
// Tiivis tila: näkymän leveys tekstikokoon nähden pieni (suuri zoom / kapea näyttö).
// Silloin otsikot lyhennetään (Erä 1 → E1, Kenttä 1 → K1) ja ruudukot kapenevat.
function updateCompact() {
  const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const c = Math.min(window.innerWidth, 640) / fs < 18;
  document.documentElement.classList.toggle('compact', c);
  return c;
}
function isCompact() { return document.documentElement.classList.contains('compact'); }
window.addEventListener('resize', updateCompact);
updateCompact();

// ---------- Fokuksen säilytys uudelleenpiirrossa ----------
function captureFocus(container) {
  const act = document.activeElement;
  if (act && act.dataset && act.dataset.draft && container.contains(act)) {
    let s = null, e = null;
    try { s = act.selectionStart; e = act.selectionEnd; } catch (_) {}
    return { key: act.dataset.draft, s, e };
  }
  return null;
}
function restoreFocus(container, st) {
  if (!st) return;
  const inp = Array.from(container.querySelectorAll('input[data-draft]')).find(i => i.dataset.draft === st.key);
  if (!inp) return;
  inp.focus();
  try { if (st.s != null) inp.setSelectionRange(st.s, st.e); } catch (_) {}
}

// ---------- Sovelluksen päivitys ja asetukset ----------
async function updateApp() {
  if (!(await askConfirm('Lataa sovellus uudelleen? Tallentamattomat muutokset menetetään.', { ok: 'Lataa uudelleen' }))) return;
  try {
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.map(n => caches.delete(n)));
    }
  } catch (e) {}
  location.reload();
}
// Asetukset (yläpalkin ratas): teema, zoom, versio. opts: { version, onZoom() (piirrä uudelleen), resetUrl (paikallinen tila) }
function openSettingsSheet(opts = {}) {
  openSheet({
    title: 'Asetukset',
    render(s) {
      const theme = getThemeSetting();
      s.body.innerHTML = `<div class="label">Teema</div>
        <div class="radio-seg">${[['auto', 'Auto'], ['light', 'Vaalea'], ['dark', 'Tumma']].map(([val, l]) => `<label><input type="radio" name="uiTheme" value="${val}" ${theme === val ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <div class="label">Zoom</div>
        <div class="size-ctl"><button class="step" type="button" id="szM" aria-label="Pienempi">${icon('minus')}</button><div class="v" id="szV"></div><button class="step" type="button" id="szP" aria-label="Suurempi">${icon('plus')}</button></div>`;
      const upd = () => { s.body.querySelector('#szV').textContent = (uiScaleAdjust > 0 ? '+' : '') + uiScaleAdjust + ' %'; s.body.querySelector('#szM').disabled = uiScaleAdjust <= UI_ZOOM_MIN; s.body.querySelector('#szP').disabled = uiScaleAdjust >= UI_ZOOM_MAX; };
      const zoom = (d) => { applyUiScale(uiScaleAdjust + d); upd(); if (opts.onZoom) opts.onZoom(); };
      s.body.querySelectorAll('input[name="uiTheme"]').forEach(r => { r.onchange = () => { if (r.checked) applyTheme(r.value); }; });
      s.body.querySelector('#szM').onclick = () => zoom(-5);
      s.body.querySelector('#szP').onclick = () => zoom(5);
      upd();
      if (LOCAL_MODE) {
        s.body.appendChild(el('div', 'label', 'Testityökalut (paikallinen tila)'));
        s.body.appendChild(btn('Tyhjennä paikallinen data', 'danger-ghost', async () => {
          if (!(await askConfirm('Tyhjennetäänkö kaikki paikallinen testidata?', { ok: 'Tyhjennä', danger: true }))) return;
          backend._reset();
          try { sessionStorage.removeItem('APP_events'); } catch (e) {}
          window.location.href = opts.resetUrl || (window.location.pathname + '?local=1');
        }, 'trash'));
      }
      const ver = el('button', 'btn sm ghost', `Versio ${esc(opts.version || '')}${LOCAL_MODE ? ' · paikallinen' : ''} · lataa uudelleen`);
      ver.type = 'button'; ver.style.alignSelf = 'center';
      ver.onclick = () => { s.close(); updateApp(); };
      s.foot.appendChild(ver);
    }
  });
}
// Alustus sivun käynnistyessä: tallennettu zoom ja teeman väri
function initUiPrefs() {
  try {
    const num = parseFloat(localStorage.getItem('APP_ui_zoom') || '0');
    if (!isNaN(num)) applyUiScale(num);
  } catch (e) {}
  updateThemeColorMeta();
}

// ---------- Ylätunnisteen valikko (5.34.0) ----------
// Hampurilaisnappi avaa oikeasta yläkulmasta valikon, jossa jokaisella toiminnolla on kuvake ja nimi.
// items: [{ icon, label, onClick, hidden }]. Napautus taustaan, Esc tai valinta sulkee.
function openTopMenu(anchor, items) {
  const old = document.querySelector('.top-menu-wrap');
  if (old) { old.remove(); return; }
  const wrap = el('div', 'top-menu-wrap');
  const menu = el('div', 'top-menu');
  menu.setAttribute('role', 'menu');
  const r = anchor.getBoundingClientRect();
  menu.style.top = Math.round(r.bottom + 4) + 'px';
  menu.style.right = Math.max(6, Math.round(window.innerWidth - r.right)) + 'px';
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); anchor.setAttribute('aria-expanded', 'false'); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  items.filter(it => it && !it.hidden).forEach(it => {
    const b = el('button', 'top-menu-item', icon(it.icon) + `<span>${esc(it.label)}</span>`);
    b.type = 'button'; b.setAttribute('role', 'menuitem');
    b.onclick = () => { close(); it.onClick(); };
    menu.appendChild(b);
  });
  wrap.appendChild(menu);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  anchor.setAttribute('aria-expanded', 'true');
  const first = menu.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
// Hampurilaisnapin pyörivä päivitystila: kuvake vaihtuu päivitysnuoleksi, kunnes haku on valmis
function setMenuBusy(b, busy) {
  if (!b) return;
  b.innerHTML = icon(busy ? 'refresh' : 'menu');
  b.classList.toggle('spin', !!busy);
  b.disabled = !!busy;
}

// ---------- Pelimuodon ohje pelaajalle (5.34.0) ----------
// Lyhyt selostus siitä, miten valittu pelimuoto toimii. type = tapahtuman tyyppi (kisa, americano, mexicano, kunkku,
// parisarja); ev = tapahtuma, jos sellainen on auki (asetukset tarkentavat tekstiä). Ilman tyyppiä näytetään kaikki muodot.
const MODE_HELP_COMMON_MX = 'Kuka tahansa kentän pelaajista kirjaa tuloksen puhelimella heti pelin jälkeen. Kun kierroksen viimeinen tulos on tallennettu, seuraava kierros alkaa automaattisesti ja näet uuden kenttäsi Peli-välilehdellä.';
const MODE_HELP_STANDINGS = 'Sijoitus: voittoprosentti (tasapeli = puoli voittoa), tasatilanteessa piste-eron keskiarvo per peli.';
function modeHelp(type, ev) {
  const set = ev && typeof mxSettings === 'function' && type !== 'kisa' ? mxSettings(ev) : null;
  const target = ev && set && typeof mxTargetLabel === 'function' ? mxTargetLabel(ev) : '';
  const tgt = target ? `<b>Pisteet:</b> ${esc(target)}.` : '';
  const label = (t) => (typeof EVENT_TYPE_LABELS !== 'undefined' && EVENT_TYPE_LABELS[t]) || t;
  if (type === 'kisa') return { title: label('kisa'), short: 'Kentät tason mukaan, kolme erää vaihtuvin parein, paras nousee ja heikoin putoaa.', paras: [
    'Pelaajat jaetaan kentille tason mukaan, vahvimmat kentälle 1.',
    'Kierroksella kentällä pelataan <b>kolme erää</b>, ja joka erässä on eri parikaveri, joten pelaat jokaisen kenttäsi pelaajan kanssa. Viiden pelaajan kentällä yksi on vuorollaan tauolla.',
    'Kirjaa erän tulos puhelimella heti erän jälkeen. Kun kaikki kentät ovat valmiit, <b>kentän paras nousee</b> ylemmälle kentälle ja <b>heikoin putoaa</b> alemmalle, ja uusi kierros alkaa.',
    'Sijoitus: taso, joka lasketaan kaikista peleistäsi. Se huomioi parikaverit, vastustajat ja pistesuhteen.'
  ] };
  if (type === 'americano' && !(ev && typeof mxEngineType === 'function' && mxEngineType(ev) === 'mexicano')) return { title: label('americano'), short: 'Valmis aikataulu: pelaat jokaisen kanssa, pari vaihtuu joka kierros.', paras: [
    'Kierrokset tulevat <b>valmiista aikataulusta</b>: pari ja vastustajat vaihtuvat joka kierros, ja pelaat tapahtuman aikana jokaisen kanssa. Tulokset eivät vaikuta pareihin, joten näet seuraavan kenttäsi heti, kun kenttäsi tulos on kirjattu.',
    'Jos pelaajia on enemmän kuin kentille mahtuu, tauot kiertävät tasaisesti.',
    tgt, MODE_HELP_COMMON_MX, MODE_HELP_STANDINGS
  ] };
  if (type === 'mexicano' || type === 'americano') {
    const p13 = set && set.pairingMode === '1+3';
    return { title: label('mexicano'), short: 'Kentät ja parit sijoituksen mukaan, joten vastus on tasainen.', paras: [
      (type === 'americano' ? 'Tapahtuma aloitettiin Amerina ja jatkuu Mexinä. Nyt' : 'Ensimmäinen kierros muodostetaan aloitustasojen mukaan. Sen jälkeen') + ' pelaajat jaetaan joka kierros kentille <b>sijoituksen mukaan</b>: neljä parasta kentälle 1, seuraavat neljä kentälle 2 ja niin edelleen.',
      `Kentällä ${p13 ? 'sijat 1 ja 3 pelaavat sijoja 2 ja 4' : 'sijat 1 ja 4 pelaavat sijoja 2 ja 3'} vastaan, ja samaa parikaveria vältetään. Ylimääräiset pelaajat ovat vuorotellen tauolla.`,
      tgt, MODE_HELP_COMMON_MX, MODE_HELP_STANDINGS
    ] };
  }
  if (type === 'kunkku') return { title: label('kunkku'), short: 'Voittajat nousevat kentän ylöspäin, häviäjät putoavat. Kenttä 1 on kuninkaiden kenttä.', paras: [
    'Kenttä 1 on ylin. Pelin jälkeen <b>voittajat nousevat</b> yhden kentän ylöspäin ja <b>häviäjät putoavat</b> yhden alaspäin. Kentän 1 voittajat jäävät kentälle 1, ja alimman kentän häviäjät jäävät alimmalle. Tasapeli ei siirrä ketään.',
    'Parit vaihtuvat joka kierros: samalta kentältä tulleet eivät pelaa yhdessä. Kentän 1 viimeisimmät voittajat ovat Kingit.',
    tgt, MODE_HELP_COMMON_MX, MODE_HELP_STANDINGS
  ] };
  if (type === 'parisarja' && set && set.pxMix) {
    const pct = Math.round((set.pxTarget || 0.75) * 100);
    return { title: label('parisarja') + ' + yksilöt', short: 'Kiinteät parit ja yksittäiset pelaajat, pelit tasoitetaan tasojen mukaan.', paras: [
      `Osa pelaajista pelaa <b>kiinteissä pareissa</b>, jotka ovat yhdessä noin ${pct} % kierroksista. Muuten parit ja vastustajat muodostetaan tasojen mukaan niin, että pelit ovat mahdollisimman tasaisia.`,
      'Tauot kiertävät tasaisesti. Näet seuraavan kenttäsi heti, kun kenttäsi tulos on kirjattu.',
      tgt, MODE_HELP_COMMON_MX,
      'Sijoitus: suoritustaso, joka lasketaan vain tämän tapahtuman peleistä. Voitto vahvoja vastaan tai heikomman parikaverin kanssa nostaa enemmän.'
    ] };
  }
  if (type === 'parisarja') {
    const cross = !set || set.pxCross;
    return { title: label('parisarja'), short: 'Kiinteät parit, sarjat miehet, seka ja naiset.', paras: [
      'Pelaat <b>kiinteän parisi</b> kanssa. Sarja tulee parista: miehet, seka tai naiset. Voit olla useammassa parissa.',
      cross ? 'Vastustajana voi olla pari mistä tahansa sarjasta, ja vastustajat jaetaan tasaisesti eri sarjoista.' : 'Parit pelaavat oman sarjansa pareja vastaan.',
      'Tauot kiertävät pelaaja kerrallaan: kun parikaverisi on tauolla, pelaat tilapäisparina jonkun muun kanssa. Näet seuraavan kenttäsi heti, kun kenttäsi tulos on kirjattu.',
      tgt, MODE_HELP_COMMON_MX,
      'Sijoitus pareittain: voittoprosentti, tasatilanteessa piste-eron keskiarvo. Tilapäisparina pelatut pelit näkyvät vain pelaajalistassa.'
    ] };
  }
  return null;
}
function openModeHelp(type, ev) {
  const h = type ? modeHelp(type, ev) : null;
  openSheet({ title: h ? 'Ohje: ' + h.title : 'Ohje', render(s) {
    if (h) {
      s.body.innerHTML = h.paras.filter(Boolean).map(t => `<p class="info-text">${t}</p>`).join('') +
        '<p class="info-text muted small">Sijoituksen tarkka laskutapa: Sijoitus-välilehden (i)-nappi.</p>';
      return;
    }
    const types = typeof EVENT_TYPES !== 'undefined' ? EVENT_TYPES : ['americano', 'mexicano', 'kunkku', 'parisarja', 'kisa'];
    s.body.innerHTML = '<p class="info-text">Järjestäjä luo tapahtuman ja jakaa koodin. Pelaajat liittyvät koodilla, valitsevat nimensä ja kirjaavat tulokset puhelimella heti pelin jälkeen.</p>' +
      types.map(t => { const x = modeHelp(t, null); return x ? `<p class="info-text"><b>${esc(x.title)}</b>: ${x.short}</p>` : ''; }).join('') +
      '<p class="info-text muted small">Kun tapahtuma on auki, Ohje kertoo sen pelimuodon tarkemmin.</p>';
  } });
}

// ---------- Jakaminen: QR-koodi, pelaajakoodi ja linkki ----------
// Liittymislinkki: index.html?event=KOODI ohjaa oikeaan näkymään pelimuodon mukaan (Kisa tai peli.html).
function joinUrl(code) {
  const base = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  return `${base}index.html?event=${encodeURIComponent(code)}${LOCAL_MODE ? '&local=1' : ''}`;
}
function qrImg(text, cell) {
  if (typeof qrcode !== 'function') return '';
  try { const qr = qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createImgTag(cell || 6, 0); } catch (e) { return ''; }
}
// Koko näytön QR (näytä puhelin ryhmälle). Napautus sulkee.
function showBigQr(text, caption) {
  const wrap = el('div', 'qr-full');
  wrap.setAttribute('role', 'dialog');
  wrap.innerHTML = `<div class="qr-full-img">${qrImg(text, 10)}</div>${caption ? `<div class="qr-full-cap">${caption}</div>` : ''}<div class="qr-full-hint">Napauta sulkeaksesi</div>`;
  wrap.onclick = () => wrap.remove();
  document.body.appendChild(wrap);
}
// opts: { code, title }
function openShareSheet(opts) {
  const code = opts.code, url = joinUrl(code);
  openSheet({
    title: opts.title || 'Jaa tapahtuma',
    render(s) {
      const qrBox = el('div', 'qr-box', qrImg(url, 6));
      qrBox.onclick = () => showBigQr(url, `<span class="label">Pelaajakoodi</span><b>${esc(code)}</b>`);
      s.body.appendChild(qrBox);
      s.body.appendChild(el('div', 'center', `<div class="label">Pelaajakoodi</div><div class="cv" style="font-family:ui-monospace,monospace;font-size:2rem;font-weight:900;letter-spacing:.2em;">${esc(code)}</div>`));
      s.body.appendChild(el('div', 'url-box', esc(url)));
      s.foot.appendChild(btn('Näytä isona', 'ghost', () => showBigQr(url, `<span class="label">Pelaajakoodi</span><b>${esc(code)}</b>`), 'fullscreen'));
      const row = el('div', 'btn-row');
      row.appendChild(btn('Kopioi koodi', 'ghost', () => copyText(code, 'Pelaajakoodi kopioitu'), 'copy'));
      row.appendChild(btn('Kopioi linkki', '', () => copyText(url, 'Linkki kopioitu'), 'share'));
      s.foot.appendChild(row);
    }
  });
}
// Järjestäjäkoodi ja hallintalinkki (toinen järjestäjä voi skannata QR:n). opts: { code, adminUrl }
function openOrgCodeSheet(opts) {
  openSheet({
    title: 'Järjestäjäkoodi',
    state: { qr: false },
    render(s) {
      s.body.appendChild(el('div', 'code-box org center', `<div class="label">Järjestäjäkoodi</div><div class="cv" style="font-size:2rem;">${esc(opts.code)}</div>`));
      s.body.appendChild(el('p', 'info-text', 'Hallintalinkki avaa tapahtuman suoraan järjestäjänä toisella laitteella. Älä jaa sitä pelaajille.'));
      if (s.state.qr) s.body.appendChild(el('div', 'qr-box', qrImg(opts.adminUrl, 6)));
      s.foot.appendChild(btn(s.state.qr ? 'Piilota QR-koodi' : 'Näytä hallintalinkin QR-koodi', 'ghost', () => { s.state.qr = !s.state.qr; s.refresh(); }, 'qr'));
      const row = el('div', 'btn-row');
      row.appendChild(btn('Kopioi koodi', 'ghost', () => copyText(opts.code, 'Järjestäjäkoodi kopioitu'), 'copy'));
      row.appendChild(btn('Hallintalinkki', '', () => copyText(opts.adminUrl, 'Hallintalinkki kopioitu'), 'key'));
      s.foot.appendChild(row);
    }
  });
}
function adminUrlFor(orgCode) {
  const base = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  return `${base}index.html?admin=${encodeURIComponent(orgCode)}${LOCAL_MODE ? '&local=1' : ''}`;
}

// ---------- Hallinta: koodirivi ja ruudukko ----------
// opts: { playerCode, orgCode, onPlayer(), onOrg() }
function renderCodesRow(container, opts) {
  const codes = el('div', 'codes-row');
  codes.innerHTML = `<button class="code-box" type="button" data-c="p"><div class="label">${isCompact() ? 'Pelaajat' : 'Pelaajakoodi'}</div><div class="cv">${esc(opts.playerCode)}</div><div class="tiny muted">Jaa kaikille</div></button>
    <button class="code-box org" type="button" data-c="o"><div class="label">${isCompact() ? 'Järjestäjä' : 'Järjestäjäkoodi'}</div><div class="cv">${opts.orgCode ? esc(opts.orgCode) : '…'}</div><div class="tiny">Älä jaa pelaajille</div></button>`;
  codes.querySelector('[data-c=p]').onclick = opts.onPlayer;
  codes.querySelector('[data-c=o]').onclick = () => { if (opts.orgCode) opts.onOrg(); };
  container.appendChild(codes);
  return codes;
}
// Laitteelle tallennettu tapahtuma: ei koodeja, vaan vienti ja Lähetä verkkoon. opts: { onExport, onUpload }
function renderDeviceCard(container, opts) {
  const card = el('div', 'card col');
  card.innerHTML = `<div class="label">Vain tällä laitteella</div>
    <div class="small muted">Tapahtuma on tallessa vain tällä laitteella, eikä pelaajat näe sitä omilla puhelimillaan. Kun verkko on käytössä, lähetä tapahtuma verkkoon: se saa koodit, ja pelaajat ja ranking löytävät sen.</div>`;
  const row = el('div', 'btn-row');
  row.appendChild(btn('Vie tiedostoon', 'ghost', opts.onExport, 'download'));
  const up = btn('Lähetä verkkoon', '', opts.onUpload, 'upload');
  up.id = 'dvUpload';
  row.appendChild(up);
  card.appendChild(row);
  container.appendChild(card);
  return card;
}
// Ruudut: [ikoni, otsikko, alarivi, toiminto, luokka ('warn' | 'danger')]. Sama järjestys kaikissa pelimuodoissa.
function renderLaunchTiles(container, tiles) {
  const grid = el('div', 'launch');
  tiles.filter(Boolean).forEach(([ic, title, sub, fn, cls]) => {
    const b = el('button', 'launch-btn' + (cls ? ' ' + cls : ''), `<div class="lb-ic">${icon(ic)}</div><div><b>${esc(title)}</b><br><span>${esc(sub)}</span></div>`);
    b.type = 'button'; b.onclick = fn;
    grid.appendChild(b);
  });
  container.appendChild(grid);
  return grid;
}

// ---------- Tapahtuman nimi ----------
// opts: { name, save: async (uusiNimi) => void (heittää virheen) }
function openEventNameSheet(opts) {
  openSheet({
    title: 'Tapahtuman nimi',
    render(s) {
      s.body.innerHTML = `<input id="rnName" class="field" type="text" maxlength="60" enterkeyhint="done" placeholder="Tapahtuman nimi" value="${esc(opts.name || '')}"><div class="hint" id="rnErr"></div>`;
      const inp = s.body.querySelector('#rnName');
      const save = async () => {
        const name = inp.value.trim().slice(0, 60);
        if (!name) { s.body.querySelector('#rnErr').textContent = 'Anna tapahtumalle nimi.'; return; }
        if (name === opts.name) { s.close(); return; }
        sv.disabled = true;
        try { await opts.save(name); s.close(); showToast('Nimi vaihdettu', { type: 'success' }); }
        catch (e) { sv.disabled = false; notify('Virhe: ' + ((e && e.message) || e)); }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      const row = el('div', 'btn-row');
      row.appendChild(btn('Peruuta', 'ghost', () => s.close()));
      const sv = btn('Tallenna', '', save, 'check');
      row.appendChild(sv);
      s.foot.appendChild(row);
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 50);
    }
  });
}

// ---------- Pelaajat: lomake, usean lisäys, haku ----------
// Pelaaja-lomake (nimi ja aloitustaso). opts: { name, level, showLevel, levelHint, onSave: async (uusiNimi, uusiTaso)
// => virheteksti tai null, onBack (valinnainen) }. Sama lomake kaikissa pelimuodoissa.
function renderPlayerForm(s, opts) {
  s.body.innerHTML = `<div class="muted small">Nykyinen nimi: <b>${esc(opts.name)}</b></div>
    <label class="label" for="prName">Nimi</label><input id="prName" class="field" type="text" maxlength="30" enterkeyhint="${opts.showLevel ? 'next' : 'done'}" placeholder="Uusi nimi">
    ${opts.showLevel ? `<label class="label" for="prLevel">Aloitustaso</label><input id="prLevel" class="field" type="text" inputmode="decimal" maxlength="10" enterkeyhint="done" placeholder="esim. 7 (tyhjä = ei tasoa)">` : ''}
    <div class="hint" id="prErr" style="text-align:left;">${esc(opts.hint || 'Nimi vaihtuu kaikkialle: kentät, tulokset, sijoitus ja historia.')}</div>`;
  const inp = s.body.querySelector('#prName');
  const lvInp = s.body.querySelector('#prLevel');
  inp.value = opts.name;
  if (lvInp) lvInp.value = levelLabel(opts.level);
  const err = (m) => { const e = s.body.querySelector('#prErr'); e.className = 'hint err'; e.style.textAlign = 'left'; e.textContent = m; };
  const save = async () => {
    const newName = inp.value.trim();
    const newLevel = lvInp ? parseLevel(lvInp.value) : opts.level;
    if (Number.isNaN(newLevel)) return err(`Taso "${lvInp.value.trim()}" ei ole luku.`);
    if (newName !== opts.name) { const ne = playerNameError(newName); if (ne) return err(ne); }
    if (newName === opts.name && newLevel === opts.level) { s.close(); return; }
    sv.disabled = true;
    let e = null;
    try { e = await opts.onSave(newName, newLevel); } catch (x) { e = 'Virhe: ' + ((x && x.message) || x); }
    if (e) { sv.disabled = false; err(e); }
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (lvInp) lvInp.focus(); else save(); } });
  if (lvInp) lvInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  const row = el('div', 'btn-row');
  row.appendChild(btn(opts.onBack ? 'Takaisin' : 'Peruuta', 'ghost', () => { if (opts.onBack) opts.onBack(); else s.close(); }));
  const sv = btn('Tallenna', '', save, 'check');
  row.appendChild(sv);
  s.foot.appendChild(row);
  setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 50);
}
// Usean pelaajan lisäys kerralla: rivi per pelaaja. opts: { levels (Nimi;taso sallittu), taken (Set), note, onAdd(entries) => virhe tai null,
// parse (oma rivin jäsennys, esim. parisarjan Nimi;M), format (muototeksti), placeholder }
function openBulkAddSheet(opts) {
  openSheet({
    title: 'Lisää pelaajia',
    render(s) {
      const fmt = opts.format != null ? opts.format : (opts.levels ? ', halutessasi taso muodossa Nimi;taso' : '');
      const ph = opts.placeholder || (opts.levels ? 'Matti;7&#10;Pekka' : 'Matti&#10;Pekka');
      s.body.innerHTML = `<div class="small muted">Yksi pelaaja per rivi${esc(fmt)}.${opts.note ? ' ' + esc(opts.note) : ''}</div>
        <textarea id="baNames" class="field" rows="7" placeholder="${ph}"></textarea><div class="hint" id="baErr" style="text-align:left;"></div>`;
      const ta = s.body.querySelector('#baNames');
      const err = (m) => { const e = s.body.querySelector('#baErr'); e.className = 'hint err'; e.style.textAlign = 'left'; e.textContent = m; };
      const add = async () => {
        const lines = ta.value.split('\n').map(x => x.trim()).filter(Boolean);
        if (!lines.length) return err('Kirjoita vähintään yksi nimi.');
        const entries = [], seen = new Set();
        for (const line of lines) {
          const pe = opts.parse ? opts.parse(line) : opts.levels ? parsePlayerEntry(line) : { name: line, level: null, error: playerNameError(line) };
          if (pe.error) return err(pe.error);
          if (seen.has(pe.name) || (opts.taken && opts.taken.has(pe.name))) return err(`Nimi "${pe.name}" on jo käytössä.`);
          seen.add(pe.name); entries.push(pe);
        }
        sv.disabled = true;
        let e = null;
        try { e = await opts.onAdd(entries); } catch (x) { e = 'Virhe: ' + ((x && x.message) || x); }
        if (e) { sv.disabled = false; err(e); } else s.close();
      };
      const row = el('div', 'btn-row');
      row.appendChild(btn('Peruuta', 'ghost', () => s.close()));
      const sv = btn('Lisää', '', add, 'plus');
      row.appendChild(sv);
      s.foot.appendChild(row);
      setTimeout(() => { try { ta.focus(); } catch (e) {} }, 50);
    }
  });
}
// Osallistujien kopiointi leikepöydälle (5.25.0, kaikki pelimuodot): valitaan, mitä tietoja otetaan mukaan, ja
// teksti on samassa muodossa kuin uuden tapahtuman luonnin Pelaajat-kentässä (formatParticipants, kisa-core.js).
// opts: { names, genders, levels, pairs, inactive (Set: pois peleistä) }. Valinnat muistetaan laitteella.
const COPY_PREF_KEY = 'APP_copy_players';
function openCopyPlayersSheet(opts) {
  const names = opts.names || [], g = opts.genders || {}, lv = opts.levels || {}, pairs = opts.pairs || [];
  const ina = opts.inactive || new Set();
  const has = {
    gender: names.some(n => g[n] === 'M' || g[n] === 'N'),
    level: names.some(n => lv[n] != null),
    pairs: pairs.length > 0,
    inactive: names.some(n => ina.has(n))
  };
  let pref = {};
  try { pref = JSON.parse(localStorage.getItem(COPY_PREF_KEY) || '{}') || {}; } catch (e) { pref = {}; }
  const st = { gender: pref.gender !== false, level: pref.level !== false, pairs: pref.pairs !== false, inactive: !!pref.inactive };
  const savePref = () => { try { localStorage.setItem(COPY_PREF_KEY, JSON.stringify(st)); } catch (e) {} };
  const textNow = () => {
    const list = names.filter(n => st.inactive || !ina.has(n));
    return formatParticipants({ names: list, genders: g, levels: lv, pairs },
      { gender: has.gender && st.gender, level: has.level && st.level, pairs: has.pairs && st.pairs });
  };
  openSheet({
    title: 'Kopioi osallistujat',
    render(s) {
      const opt = (key, title, sub) => `<label class="toggle-line"><input type="checkbox" data-k="${key}" ${st[key] ? 'checked' : ''}><span class="small"><b>${title}</b>${sub ? `<br><span class="muted">${sub}</span>` : ''}</span></label>`;
      const rows = [
        `<label class="toggle-line" style="opacity:.75;cursor:default;"><input type="checkbox" checked disabled><span class="small"><b>Nimet</b><br><span class="muted">Aina mukana, yksi pelaaja per rivi.${has.gender || has.level || has.pairs ? ' Ilman muita valintoja kopioidaan pelkät nimet.' : ''}</span></span></label>`,
        has.gender ? opt('gender', 'Sukupuoli', 'Nimi;M tai Nimi;N') : '',
        has.level ? opt('level', 'Taso', has.gender ? 'Nimi;M;taso, esim. Matti;M;1250' : 'Nimi;taso, esim. Matti;7') : '',
        has.pairs ? opt('pairs', 'Paritiedot', 'Pari per rivi: Kalle + Ville. Pelaaja voi olla useassa parissa.') : '',
        has.inactive ? opt('inactive', 'Myös pois peleistä olevat', '') : ''
      ].filter(Boolean).join('');
      const txt = textNow();
      const count = names.filter(n => st.inactive || !ina.has(n)).length;
      s.body.innerHTML = `<div class="small muted">Valitse, mitkä tiedot kopioidaan. Liitä teksti uuden tapahtuman luonnissa Pelaajat-kenttään.${has.gender || has.pairs ? ' Muut pelimuodot kuin Parit ohittavat sukupuolet, ja parit puretaan pelaajiksi.' : ''}</div>
        <div class="col" style="gap:8px;">${rows}</div>
        <div class="row between"><span class="label">Esikatselu</span><span class="count-badge">${count} pelaajaa</span></div>
        <textarea class="field copy-preview" rows="8" readonly spellcheck="false" style="font-family:ui-monospace,monospace;font-size:.9rem;">${esc(txt)}</textarea>`;
      s.body.querySelectorAll('input[data-k]').forEach(inp => {
        inp.onchange = () => { st[inp.dataset.k] = inp.checked; savePref(); s.refresh(); };
      });
      const row = el('div', 'btn-row');
      row.appendChild(btn('Sulje', 'ghost', () => s.close()));
      row.appendChild(btn('Kopioi', '', async () => {
        try { await copyToClipboard(txt); showToast(`${count} pelaajaa kopioitu leikepöydälle`); s.close(); }
        catch (e) {
          const ta = s.body.querySelector('.copy-preview');
          if (ta) { ta.focus(); ta.select(); }
          notify('Kopiointi ei onnistunut. Teksti on valittuna: kopioi se itse.');
        }
      }, 'copy'));
      s.foot.appendChild(row);
    }
  });
}
// Pelaajat-näkymän Kopioi-painike (ikoni otsikkorivillä), sama kaikissa pelimuodoissa
function copyPlayersButton(getOpts) {
  const b = el('button', 'icon-btn', icon('copy'));
  b.type = 'button';
  b.onclick = () => openCopyPlayersSheet(getOpts());
  b.title = 'Kopioi osallistujat leikepöydälle';
  b.setAttribute('aria-label', b.title);
  return b;
}
// Otsikkorivin oikea reuna: Kopioi-painike ja tilamerkki rinnakkain
function appendCopyToInfo(info, getOpts) {
  const right = info.lastElementChild;
  const wrap = el('div', 'row');
  wrap.style.gap = '6px'; wrap.style.flex = '0 0 auto';
  wrap.appendChild(copyPlayersButton(getOpts));
  if (right && right.tagName === 'SPAN') wrap.appendChild(right);
  info.appendChild(wrap);
}
// Hakukenttä Pelaajat-näkymään (yli 20 pelaajaa): korostaa osuvat nimet (.pchip[data-name]) ja himmentää muut.
// state = { q } säilyy uudelleenpiirrossa.
const PM_SEARCH_MIN = 20;
function renderPlayerSearch(container, state, root) {
  const box = el('div', 'pm-search');
  box.innerHTML = `${icon('search')}<input class="field" type="search" placeholder="Hae pelaajaa" data-draft="pmSearch" value="${esc(state.q || '')}">`;
  const inp = box.querySelector('input');
  const apply = () => {
    const q = (state.q || '').trim().toLowerCase();
    (root || document).querySelectorAll('.pchip[data-name]').forEach(c => {
      const hit = q && c.dataset.name.toLowerCase().includes(q);
      c.classList.toggle('hit', !!hit);
      c.classList.toggle('miss', !!q && !hit);
    });
  };
  inp.addEventListener('input', () => { state.q = inp.value; apply(); });
  container.appendChild(box);
  setTimeout(apply, 0);
  return box;
}

// ---------- Pisteiden syöttö (5.6.0): −/arvo/+ -syöttö, sama kaikissa pelimuodoissa ----------
// scoreStepperHtml: yhden joukkueen syöttö. o.draft: data-draft-avain (Kisa), o.label: ruudunlukijan nimi.
// Tyhjä arvo näkyy viivana (–). Painikkeet sidotaan bindScoreSteppers-funktiolla; ne lähettävät input-tapahtuman.
function scoreStepperHtml(value, o = {}) {
  const max = o.max || 99;
  return `<div class="stepper">
          <button type="button" class="step" data-step="-1" aria-label="Vähennä pistettä">${icon('minus')}</button>
          <input class="score-in" type="number" min="0" max="${max}" inputmode="numeric" placeholder="–" value="${esc(value === undefined || value === null ? '' : value)}"${o.draft ? ` data-draft="${esc(o.draft)}"` : ''} aria-label="Pisteet${o.label ? ': ' + esc(o.label) : ''}">
          <button type="button" class="step" data-step="1" aria-label="Lisää piste">${icon('plus')}</button>
        </div>`;
}
// Joukkuekortti nimillä ja syötöllä (peli.html:n tulosikkuna). names: pelaajien nimet, o.mine: oma joukkue, o.tag: merkintä.
function scoreTeamHtml(names, value, o = {}) {
  return `<div class="score-team${o.mine ? ' mine' : ''}">
        <div class="t-names">${o.tag ? `<span class="t-tag">${esc(o.tag)}</span>` : ''}${(names || []).map(p => `<b>${esc(p)}</b>`).join('')}</div>
        ${scoreStepperHtml(value, Object.assign({ label: (names || []).join(' ja ') }, o))}
      </div>`;
}
function bindScoreSteppers(root, max = 99) {
  root.querySelectorAll('.stepper .step').forEach(b => {
    b.onclick = () => {
      const inp = b.parentNode.querySelector('input');
      const cur = parseInt(inp.value, 10);
      inp.value = String(Math.max(0, Math.min(max, (isNaN(cur) ? 0 : cur) + parseInt(b.dataset.step, 10))));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
}
// Vie tiedostoon (5.26.0, Samuelin pyyntö 17.12.2026): vain järjestäjän Hallinnassa, kaikissa pelimuodoissa.
// Koko tapahtuma (varmuuskopio, tuonti palauttaa sellaisenaan), pohja uudelle tapahtumalle (valitut tiedot, tuonti
// esitäyttää luontilomakkeen) tai tulokset CSV:nä (Excel, ei tuoda takaisin). Valinnat muistetaan laitteella.
const EXPORT_PREF_KEY = 'APP_export_prefs';
function openExportSheet(ev) {
  const P = eventParticipants(ev);
  const has = {
    gender: P.names.some(n => P.genders[n]),
    level: P.names.some(n => P.levels[n] != null),
    pairs: P.pairs.length > 0,
    inactive: P.names.some(n => P.inactive.has(n))
  };
  let pref = {};
  try { pref = JSON.parse(localStorage.getItem(EXPORT_PREF_KEY) || '{}') || {}; } catch (e) { pref = {}; }
  const st = {
    what: ['event', 'template', 'csv'].includes(pref.what) ? pref.what : 'event',
    gender: pref.gender !== false, level: pref.level !== false, pairs: pref.pairs !== false, inactive: !!pref.inactive,
    settings: pref.settings !== false, name: !!pref.name
  };
  const savePref = () => { try { localStorage.setItem(EXPORT_PREF_KEY, JSON.stringify(st)); } catch (e) {} };
  const opts = () => ({ gender: has.gender && st.gender, level: has.level && st.level, pairs: has.pairs && st.pairs, inactive: st.inactive, settings: st.settings, name: st.name });
  const base = String(ev.name || ev.playerCode || 'tapahtuma').replace(/[^\wåäöÅÄÖ-]+/g, '_').slice(0, 40);
  const day = (ev.createdAt || new Date().toISOString()).slice(0, 10);
  openSheet({
    title: 'Vie tiedostoon',
    render(s) {
      const radio = (v, title, sub) => `<label class="toggle-line"><input type="radio" name="exWhat" value="${v}" ${st.what === v ? 'checked' : ''}><span class="small"><b>${title}</b><br><span class="muted">${sub}</span></span></label>`;
      const opt = (key, title, sub) => `<label class="toggle-line"><input type="checkbox" data-k="${key}" ${st[key] ? 'checked' : ''}><span class="small"><b>${title}</b>${sub ? `<br><span class="muted">${sub}</span>` : ''}</span></label>`;
      let extra = '';
      if (st.what === 'template') {
        const t = eventTemplateData(ev, opts());
        const rows = [
          `<label class="toggle-line" style="opacity:.75;cursor:default;"><input type="checkbox" checked disabled><span class="small"><b>Osallistujat</b><br><span class="muted">Aina mukana</span></span></label>`,
          has.inactive ? opt('inactive', 'Myös pois peleistä olevat', '') : '',
          has.gender ? opt('gender', 'Sukupuoli', 'Nimi;M tai Nimi;N') : '',
          has.level ? opt('level', 'Taso', has.gender ? 'Nimi;M;taso' : 'Nimi;taso') : '',
          has.pairs ? opt('pairs', 'Parit', 'Voimassa olevat parit, pari per rivi') : '',
          opt('settings', 'Pelimuoto ja asetukset', `${EVENT_TYPE_LABELS[eventType(ev)]}: pisteytys, kentät ym.`),
          opt('name', 'Tapahtuman nimi', ev.name ? ev.name : '')
        ].filter(Boolean).join('');
        extra = `<div class="col" style="gap:8px;">${rows}</div>
          <div class="row between"><span class="label">Esikatselu</span><span class="count-badge">${t.players.length} pelaajaa</span></div>
          <textarea class="field" rows="7" readonly spellcheck="false" style="font-family:ui-monospace,monospace;font-size:.9rem;">${esc(t.text)}</textarea>`;
      }
      s.body.innerHTML = `<div class="small muted">Valitse, mitä tiedostoon tallennetaan. Tiedoston voi tuoda etusivun napilla Tuo tiedostosta.</div>
        <div class="col" style="gap:8px;">
          ${radio('event', 'Koko tapahtuma', 'Varmuuskopio tai siirto toiselle laitteelle: osallistujat, kierrokset, tulokset ja asetukset. Tuonti palauttaa tapahtuman sellaisenaan.')}
          ${radio('template', 'Pohja uudelle tapahtumalle', 'Valitut tiedot ilman tuloksia. Tuonti avaa uuden tapahtuman lomakkeen valmiiksi täytettynä.')}
          ${radio('csv', 'Tulokset (CSV)', 'Sijoitus ja ottelut Exceliin tai arkistoon. Tätä ei voi tuoda takaisin.')}
        </div>${extra}`;
      s.body.querySelectorAll('input[name=exWhat]').forEach(inp => { inp.onchange = () => { st.what = inp.value; savePref(); s.refresh(); }; });
      s.body.querySelectorAll('input[data-k]').forEach(inp => { inp.onchange = () => { st[inp.dataset.k] = inp.checked; savePref(); s.refresh(); }; });
      const row = el('div', 'btn-row');
      row.appendChild(btn('Sulje', 'ghost', () => s.close()));
      row.appendChild(btn('Tallenna', '', () => {
        try {
          if (st.what === 'csv') downloadFile(`${base}_tulokset_${day}.csv`, '\ufeff' + eventResultsCsv(ev), 'text/csv;charset=utf-8');
          else if (st.what === 'template') downloadFile(`${base}_pohja_${day}.json`, JSON.stringify(eventTemplateData(ev, opts()), null, 2), 'application/json');
          else downloadEventFile(ev);
          showToast('Tiedosto tallennettu');
          s.close();
        } catch (e) { notify('Tallennus ei onnistunut: ' + ((e && e.message) || e)); }
      }, 'download'));
      s.foot.appendChild(row);
    }
  });
}
