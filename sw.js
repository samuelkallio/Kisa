// Palvelutyöntekijä: vain saman alkuperän staattiset tiedostot (verkko ensin, välimuisti varalla).
// Firebase- ja CDN-pyyntöjä ei käsitellä, joten tulokset haetaan aina suoraan verkosta.
// Välimuistin nimi seuraa sovelluksen versiota: index.html rekisteröi tiedoston muodossa sw.js?v=APP_VERSION.
// Uusi versio = uusi skriptin URL, joten selain asentaa palvelutyöntekijän uudelleen ja vanhat välimuistit poistetaan.
const CACHE_PREFIX = '3era-';
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = CACHE_PREFIX + VERSION;

// Sovelluksen tiedostot tallennetaan heti asennuksessa, jotta sovellus (myös peli.html ja ranking) aukeaa ilman
// verkkoa, vaikka sivua ei olisi vielä avattu. kisa-core.js, kisa-ui.js/.css ja americano.js ladataan sivuilla ?v=VERSIO-muodossa.
const PRECACHE = ['./', 'index.html', 'peli.html', 'ranking.html', 'paakayttaja.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon-32.png',
  'kisa-core.js?v=' + VERSION, 'americano.js?v=' + VERSION, 'qrcode.js?v=' + VERSION,
  'kisa-ui.js?v=' + VERSION, 'kisa-ui.css?v=' + VERSION, 'ranking-core.js?v=' + VERSION];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(PRECACHE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req)
        // Sivu kyselyparametreilla (peli.html?event=…) löytyy välimuistista ilman parametreja
        .then(m => m || (req.mode === 'navigate' ? caches.match(req, { ignoreSearch: true }) : null))
        .then(m => m || caches.match('./')))
  );
});
