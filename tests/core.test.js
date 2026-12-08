// Yhteisen ytimen (kisa-core.js) testit: lataus, versio ja kirjoitusten seuranta. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadLogic } = require('./load-logic');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const core = fs.readFileSync(path.join(root, 'kisa-core.js'), 'utf8');
const K = loadLogic();

test('index.html lataa kisa-core.js:n samalla versiolla kuin APP_VERSION', () => {
  const app = html.match(/const APP_VERSION = '([^']+)'/)[1];
  const tag = html.match(/<script src="kisa-core\.js\?v=([^"]+)"><\/script>/);
  assert.ok(tag, 'script-tagi puuttuu');
  assert.equal(tag[1], app);
  assert.ok(html.indexOf(tag[0]) < html.indexOf('<script type="module">'), 'ydin ladataan ennen sovellusta');
  assert.ok(core.includes(`versio ${app}`), 'kisa-core.js:n otsikon versio');
});

test('peli.html ja americano.js ladataan samalla versiolla', () => {
  const app = html.match(/const APP_VERSION = '([^']+)'/)[1];
  const peli = fs.readFileSync(path.join(root, 'peli.html'), 'utf8');
  assert.equal(peli.match(/const PELI_VERSION = '([^']+)'/)[1], app);
  [html, peli].forEach(h => {
    assert.ok(h.includes(`<script src="kisa-core.js?v=${app}"></script>`));
    assert.ok(h.includes(`<script src="americano.js?v=${app}"></script>`));
    assert.ok(h.includes(`<script src="qrcode.js?v=${app}"></script>`), 'QR-kirjasto omasta tiedostosta (toimii myös ilman CDN:ää)');
    assert.ok(h.indexOf('americano.js?v=') < h.indexOf('<script type="module">'));
    assert.ok(h.includes(`<script src="kisa-ui.js?v=${app}"></script>`), 'yhteinen käyttöliittymä (kisa-ui.js)');
    assert.ok(h.includes(`<link rel="stylesheet" href="kisa-ui.css?v=${app}">`), 'yhteiset tyylit (kisa-ui.css)');
    assert.ok(h.indexOf('kisa-ui.js?v=') < h.indexOf('<script type="module">'));
  });
});

test('index.html ei enää määrittele ytimen osia itse', () => {
  ['// ==== PURE-LOGIC-START', 'function createFirebaseBackend', 'function withAuthRetry', 'const firebaseConfig']
    .forEach(s => assert.ok(!html.includes(s), s));
  ['function createFirebaseBackend', 'function withAuthRetry', 'const firebaseConfig', 'const backend = trackPendingWrites(']
    .forEach(s => assert.ok(core.includes(s), s));
});

test('kisa-core.js on kelvollista JavaScriptia', () => {
  assert.doesNotThrow(() => new Function(core));
});

function fakeBackend() {
  const calls = [];
  const pend = [];
  const b = {
    get: async (p) => 'v:' + p,
    async refresh(p) { return this.get(p); },
    set: (p, v) => new Promise((res, rej) => { calls.push(['set', p, v]); pend.push({ res, rej }); }),
    update: (p, v) => new Promise((res, rej) => { calls.push(['update', p, v]); pend.push({ res, rej }); }),
    remove: (p) => new Promise((res, rej) => { calls.push(['remove', p]); pend.push({ res, rej }); })
  };
  return { b, calls, pend };
}
const tick = () => new Promise(r => setImmediate(r));

test('trackPendingWrites laskee vahvistamattomat kirjoitukset', async () => {
  const { b, calls, pend } = fakeBackend();
  const t = K.trackPendingWrites(b);
  const seen = [];
  t.onPending(n => seen.push(n));
  const p1 = t.set('a', 1);
  const p2 = t.update('b', { x: 1 });
  t.remove('c').catch(() => {});
  assert.equal(t.pendingWrites(), 3);
  assert.deepEqual(calls.map(c => c[0]), ['set', 'update', 'remove']);
  pend[0].res(); await p1; await tick();
  assert.equal(t.pendingWrites(), 2);
  pend[2].rej(new Error('PERMISSION_DENIED')); await tick();
  assert.equal(t.pendingWrites(), 1, 'epäonnistunut kirjoitus ei jää jonoon');
  pend[1].res(); await p2; await tick();
  assert.equal(t.pendingWrites(), 0);
  assert.deepEqual(seen, [1, 2, 3, 2, 1, 0]);
});

test('trackPendingWrites säilyttää muut metodit ja palauttaa alkuperäisen virheen', async () => {
  const { b, pend } = fakeBackend();
  const t = K.trackPendingWrites(b);
  assert.equal(await t.get('x'), 'v:x');
  assert.equal(await t.refresh('events/A'), 'v:events/A');
  const p = t.set('a', 1);
  pend[0].rej(new Error('boom'));
  await assert.rejects(p, /boom/);
});

test('paikallinen backend: refresh palauttaa saman kuin get', async () => {
  const store = {};
  global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
  try {
    const lb = K.trackPendingWrites(K.createLocalBackend());
    await lb.ensureAuth();
    await lb.set('events/ABCDE', { name: 'Testi', playerNames: ['A', 'B'] });
    assert.equal(lb.pendingWrites(), 0);
    assert.deepEqual(JSON.parse(JSON.stringify(await lb.refresh('events/ABCDE'))), JSON.parse(JSON.stringify(await lb.get('events/ABCDE'))));
  } finally { delete global.localStorage; }
});
