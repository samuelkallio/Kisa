// "Vain tällä laitteella" -tapahtumat: tietokannan valinta, Lähetä verkkoon, vienti ja tuonti. Ajo: npm test
// Koko kisa-core.js ladataan selainta jäljittelevään hiekkalaatikkoon (testitila: verkkona toimii paikallinen tietokanta).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadLogic } = require('./load-logic');

const CORE = fs.readFileSync(path.join(__dirname, '..', 'kisa-core.js'), 'utf8');
const { AMERICANO_SCHEDULES } = require('../americano.js');

function browser() {
  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  const ctx = {
    window: { location: { search: '?local=1', hostname: '' }, addEventListener() {}, isSecureContext: false },
    localStorage, navigator: {}, console, setTimeout, clearTimeout, URLSearchParams, Promise, JSON, Math, Date,
    AMERICANO_SCHEDULES
  };
  vm.createContext(ctx);
  vm.runInContext(CORE + '\n;globalThis.__k = { backend, uploadDeviceEvent, writeDeviceEvent, buildMxEvent };', ctx);
  return { k: ctx.__k, store };
}
const plain = v => JSON.parse(JSON.stringify(v));

test('tietokannan valinta: laite ja verkko ovat erillään, ja tila kertoo kumpi on käytössä', async () => {
  const { k, store } = browser();
  const b = k.backend;
  assert.equal(b.isDevice(), false);
  await b.set('x/a', 1);
  b.useDevice(true);
  assert.equal(b.isDevice(), true);
  assert.equal(b.mode, 'device');
  assert.equal(await b.get('x/a'), null);
  await b.set('x/a', 2);
  b.useDevice(false);
  assert.equal(await b.get('x/a'), 1);
  assert.ok(store.has('APPL_localdb') && store.has('APPL_devicedb'));
  // kirjoitusten seuranta toimii molemmissa
  assert.equal(b.pendingWrites(), 0);
});

test('yhteyden tila: laitteella aina kunnossa, verkossa verkon tila', () => {
  const K = loadLogic();
  let netCb = null;
  const net = { onConnection(cb) { netCb = cb; } }, dev = {};
  const r = K.createRoutedBackend(net, dev);
  const seen = [];
  r.onConnection(c => seen.push(c));
  netCb(false);
  r.useDevice(true);
  netCb(false);              // verkon tila ei näy laitteen tapahtumassa
  r.useDevice(false);        // palataan verkon viimeisimpään tilaan
  assert.deepEqual(seen, [false, true, false]);
});

test('laitteen koodi on 6 merkkiä eikä sekoitu verkon koodeihin', () => {
  const K = loadLogic();
  for (let i = 0; i < 50; i++) {
    const c = K.generateDeviceId();
    assert.match(c, /^[A-Z0-9]{6}$/);
    assert.equal(K.generateId().length, 5);
  }
});

test('Lähetä verkkoon: tapahtuma verkkoon uusilla koodeilla, laitteen kopio poistuu', async () => {
  const { k } = browser();
  const b = k.backend;
  const mx = k.buildMxEvent({ type: 'mexicano', playerCode: '_', name: 'Laite', playerNames: ['A', 'B', 'C', 'D', 'E'], settings: { courts: 1, scoring: 'points' }, schedules: AMERICANO_SCHEDULES });
  mx.results = { 0: { 0: { team1Score: 21, team2Score: 15, timestamp: 'x' } } };
  const dev = await k.writeDeviceEvent(mx);
  assert.equal(dev.playerCode.length, 6);
  assert.equal(await b.device.get('organizerSecret/' + dev.playerCode), dev.organizerCode);
  const res = await k.uploadDeviceEvent(dev.playerCode);
  assert.match(res.playerCode, /^[A-Z0-9]{5}$/);
  const onNet = await b.net.get('events/' + res.playerCode);
  assert.equal(onNet.playerCode, res.playerCode);
  assert.equal(onNet.type, 'mexicano');
  assert.equal(onNet.results[0][0].team1Score, 21);
  assert.ok(onNet.uploadedAt);
  assert.equal(onNet.upload, undefined);
  assert.equal(await b.net.get('organizerCodes/' + res.organizerCode), res.playerCode);
  assert.equal(await b.net.get('organizerSecret/' + res.playerCode), res.organizerCode);
  assert.equal(await b.net.get(`organizerClaims/${res.playerCode}/local-user`), res.organizerCode);
  assert.equal(await b.device.get('events/' + dev.playerCode), null);
  assert.equal(await b.device.get('organizerCodes/' + dev.organizerCode), null);
});

test('Lähetä verkkoon: keskeytynyt lähetys ei tee tapahtumasta kahta kopiota', async () => {
  const { k } = browser();
  const b = k.backend;
  const ev = { name: 'K', playerNames: ['A', 'B', 'C', 'D'], courts: [{ courtIndex: 0 }], rounds: [{ roundIndex: 0 }], status: 'active' };
  const dev = await k.writeDeviceEvent(ev);
  // Edellinen yritys ehti verkkoon, mutta laitteen kopio jäi (esim. yhteys katkesi vahvistuksen aikana)
  const codes = { playerCode: 'ABCDE', organizerCode: 'FGHJK' };
  await b.device.set(`events/${dev.playerCode}/upload`, codes);
  await b.net.update('', { 'events/ABCDE': Object.assign({}, ev, { playerCode: 'ABCDE' }), 'organizerCodes/FGHJK': 'ABCDE', 'organizerSecret/ABCDE': 'FGHJK' });
  const res = await k.uploadDeviceEvent(dev.playerCode);
  assert.deepEqual(plain(res), codes);
  const all = await b.net.get('events');
  assert.deepEqual(Object.keys(all), ['ABCDE']);
  assert.equal(await b.device.get('events/' + dev.playerCode), null);
});

test('Lähetä verkkoon: jos tallennetut koodit ehti käyttää muu tapahtuma, luodaan uudet', async () => {
  const { k } = browser();
  const b = k.backend;
  const dev = await k.writeDeviceEvent({ name: 'K', playerNames: ['A', 'B', 'C', 'D'], courts: [{ courtIndex: 0 }], rounds: [{ roundIndex: 0 }] });
  await b.device.set(`events/${dev.playerCode}/upload`, { playerCode: 'ABCDE', organizerCode: 'FGHJK' });
  await b.net.set('events/ABCDE', { name: 'Toinen', playerCode: 'ABCDE' });
  const res = await k.uploadDeviceEvent(dev.playerCode);
  assert.notEqual(res.playerCode, 'ABCDE');
  assert.equal((await b.net.get('events/ABCDE')).name, 'Toinen');
  assert.equal((await b.net.get('events/' + res.playerCode)).name, 'K');
});

test('vienti ja tuonti: tiedosto palautuu samaksi tapahtumaksi, virheellinen hylätään', () => {
  const K = loadLogic();
  const ev = { name: 'T', type: 'americano', playerNames: ['A', 'B', 'C', 'D'], games: [{ matches: [{ t1: ['A', 'B'], t2: ['C', 'D'] }] }], upload: { playerCode: 'X' } };
  const file = K.eventExportData(ev, Date.parse('2026-12-04T12:00:00Z'));
  assert.equal(file.kind, 'kisa-event');
  assert.equal(file.exportedAt, '2026-12-04T12:00:00.000Z');
  assert.equal(file.event.upload, undefined);
  const back = K.parseEventImport(JSON.stringify(file));
  assert.deepEqual(back.games, ev.games);
  assert.throws(() => K.parseEventImport('{'), /vientitiedosto/);
  assert.throws(() => K.parseEventImport(JSON.stringify({ kind: 'muu', event: ev })), /vientitiedosto/);
  assert.throws(() => K.parseEventImport(JSON.stringify(K.eventExportData(Object.assign({}, ev, { type: 'tennis' })))), /pelimuoto/);
  assert.throws(() => K.parseEventImport(JSON.stringify(K.eventExportData(Object.assign({}, ev, { games: null })))), /kierrokset/);
  assert.throws(() => K.parseEventImport(JSON.stringify(K.eventExportData(Object.assign({}, ev, { playerNames: ['A'] })))), /pelaajalista/);
});
