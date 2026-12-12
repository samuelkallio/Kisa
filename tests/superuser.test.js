// Pääkäyttäjäsivun (paakayttaja.html, 5.13.0) ja luonnin oletusarvojen testit. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadLogic } = require('./load-logic');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const K = loadLogic();
const plain = (v) => JSON.parse(JSON.stringify(v));

test('ilman tallennettuja oletuksia käytetään sovelluksen omia (sama kuin ennen 5.13.0)', () => {
  const d = K.normalizeCreateDefaults(null);
  assert.equal(d.type, 'kisa');
  assert.equal(d.device, false);
  assert.equal(d.kisa.seed, true);
  assert.deepEqual(plain(K.createTypeState(null, 'kisa')), { seed: true, scoring: 'points', pointsMode: null, target: {}, pairingMode: '1+4', pxMode: 'series', courts: null });
  assert.deepEqual(plain(K.createTypeState(null, 'mexicano')), { seed: true, scoring: 'points', pointsMode: 'total', target: { to: 21, total: 24 }, pairingMode: '1+4', pxMode: 'series', courts: null });
  assert.equal(K.createTypeState(null, 'kunkku').pointsMode, 'to');
});

test('tallennetut oletukset siirtyvät luontilomakkeelle pelimuodon mukaan', () => {
  const raw = { type: 'parisarja', device: true, kisa: { seed: false },
    parisarja: { scoring: 'win', pointsMode: 'to', total: 32, to: 11, pxMode: 'all', courts: 3 },
    mexicano: { pairingMode: '1+3', courts: 0 } };
  const d = K.normalizeCreateDefaults(raw);
  assert.equal(d.type, 'parisarja');
  assert.equal(d.device, true);
  assert.equal(K.createTypeState(raw, 'kisa').seed, false);
  assert.deepEqual(plain(K.createTypeState(raw, 'parisarja')), { seed: true, scoring: 'win', pointsMode: 'to', target: { to: 11, total: 32 }, pairingMode: '1+4', pxMode: 'all', courts: 3 });
  const mx = K.createTypeState(raw, 'mexicano');
  assert.equal(mx.pairingMode, '1+3');
  assert.equal(mx.courts, null, '0 = automaattinen kenttämäärä');
  assert.equal(mx.pointsMode, 'total', 'puuttuva arvo -> sovelluksen oma');
});

test('virheelliset arvot korvataan sovelluksen omilla', () => {
  const d = K.normalizeCreateDefaults({ type: 'tennis', device: 'yes', kisa: { seed: 'x' },
    americano: { scoring: 'x', pointsMode: 'kaikki', total: 0, to: 120 },
    kunkku: { pointsMode: 'total', to: 15.5, courts: 99 }, mexicano: 'roskaa' });
  assert.equal(d.type, 'kisa');
  assert.equal(d.device, false);
  assert.equal(d.kisa.seed, true);
  assert.deepEqual(plain(d.americano), { scoring: 'points', pointsMode: 'total', total: 24, to: 21 });
  assert.equal(d.kunkku.pointsMode, 'to', 'kunkussa ei Yhteensä-tapaa (ei tasapeliä)');
  assert.equal(d.kunkku.to, 21);
  assert.equal(d.kunkku.courts, 0);
  assert.equal(d.mexicano.pairingMode, '1+4');
  assert.ok(!('total' in d.kunkku));
});

test('oletuksista luotu tapahtuma kelpaa pelimoottorille kaikissa pelimuodoissa', () => {
  const d = K.normalizeCreateDefaults(null);
  ['americano', 'mexicano', 'kunkku'].forEach(t => {
    const cs = K.createTypeState(d, t);
    const settings = { courts: 2, scoring: cs.scoring, pointsMode: cs.pointsMode, winningScore: cs.target[cs.pointsMode] || 0 };
    assert.equal(K.mxSettingsError(t, 8, settings, { 8: [[[0, 1], [2, 3]], [[4, 5], [6, 7]]] }), null, t);
  });
});

test('pääkäyttäjäsivu lataa ytimen ja käyttöliittymän samalla versiolla kuin sovellus', () => {
  const app = read('index.html').match(/const APP_VERSION = '([^']+)'/)[1];
  const h = read('paakayttaja.html');
  assert.equal(h.match(/const SUPER_VERSION = '([^']+)'/)[1], app);
  assert.ok(h.includes(`<script src="kisa-core.js?v=${app}"></script>`));
  assert.ok(h.includes(`<script src="kisa-ui.js?v=${app}"></script>`));
  assert.ok(h.includes(`<link rel="stylesheet" href="kisa-ui.css?v=${app}">`));
  assert.ok(read('sw.js').includes("'paakayttaja.html'"), 'sivu toimii palvelutyöntekijän välimuistista');
});

test('index.html käyttää oletuksia luonnissa ja hakee ne käynnistyksessä', () => {
  const h = read('index.html');
  assert.ok(h.includes("net.get('config/createDefaults')"));
  assert.ok(/function newCreateState[\s\S]*?createTypeState\(d, type\)/.test(h));
  assert.ok(!h.includes('cs.courts = null'), 'pelimuodon vaihto käyttää setCreateType-funktiota');
});

test('säännöt: kaikkien tapahtumien luku ja oletusten kirjoitus vain pääkäyttäjälle', () => {
  const r = JSON.parse(read('database.rules.json')).rules;
  const su = r.config.createDefaults['.write'];
  assert.ok(su.includes("root.child('superuser/rankingId')"));
  assert.ok(su.includes("root.child('rankingSecret').child(root.child('superuser/rankingId').val()).isString()"), 'poistettu ranking ei anna oikeutta (null === null)');
  [r.events['.read'], r.organizerSecret['.read'], r.organizerClaims['.read']].forEach(x => assert.equal(x, su));
  assert.equal(r.superuser['.write'], false, 'pääkäyttäjän rankingia ei voi asettaa sovelluksesta');
  assert.equal(r.config.createDefaults['.read'], 'auth != null');
});
