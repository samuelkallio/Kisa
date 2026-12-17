// Vientiruutu (5.26.0): pohja uudelle tapahtumalle (amexi-template), tuonnin tunnistus ja tulokset CSV:nä.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');
const H = require('./helpers');

const K = loadLogic();
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NOW = Date.parse('2026-12-17T15:00:00Z');

function pxEvent() {
  const g = { Kalle: 'M', Ville: 'M', Pekka: 'M', Jussi: 'M', Maija: 'N', Tiina: 'N', Anna: 'N', Liisa: 'N' };
  const pairs = [['Kalle', 'Ville'], ['Pekka', 'Jussi'], ['Maija', 'Tiina'], ['Anna', 'Liisa'], ['Kalle', 'Maija']];
  const ev = K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'Parit-ilta', playerNames: Object.keys(g), genders: g, pairs,
    startLevels: { Kalle: 1250, Maija: 1100 }, settings: { courts: 2, scoring: 'points', pxCross: true, pointsMode: 'to', winningScore: 11 }, now: NOW, rng: rng(3) });
  const res = K.mxNextRound(ev, { rng: rng(3) });
  ev.games = [res.round]; ev.engine = res.engine;
  ev.results = { 0: {} };
  res.round.matches.forEach((m, c) => { ev.results[0][c] = { team1Score: 11, team2Score: 4 + c }; });
  ev.inactive = K.encodeMap({ Liisa: true });
  return ev;
}

test('pohja: osallistujat luontikentän muodossa, valinnat ja asetukset', () => {
  const ev = pxEvent();
  const all = K.eventTemplateData(ev, { gender: true, level: true, pairs: true, inactive: true, settings: true, name: true }, NOW);
  assert.equal(all.kind, 'amexi-template');
  assert.equal(all.type, 'parisarja');
  assert.equal(all.name, 'Parit-ilta');
  assert.deepEqual(all.settings, { scoring: 'points', pointsMode: 'to', pairingMode: '1+4', pxMode: 'all', target: { to: 11 }, courts: 2 });
  assert.equal(all.players.length, 8);
  assert.deepEqual(all.players[0], { name: 'Kalle', gender: 'M', level: 1250 });
  assert.match(all.text, /^Kalle;M;1250 \+ Ville;M$/m);
  const r = K.pxParseCreate(all.text);
  assert.equal(r.error, null);
  assert.equal(r.pairs.length, 5);

  const bare = K.eventTemplateData(ev, {}, NOW);
  assert.equal(bare.type, undefined);
  assert.equal(bare.name, undefined);
  assert.equal(bare.pairs, undefined);
  assert.ok(!bare.text.includes('Liisa'), 'pois peleistä oleva jätetään pois');
  assert.ok(!bare.text.includes(';') && !bare.text.includes('+'));
  assert.equal(bare.text.split('\n').length, 7);
});

test('tuonti tunnistaa pohjan ja koko tapahtuman', () => {
  const ev = pxEvent();
  const file = K.eventTemplateData(ev, { gender: true, pairs: true, settings: true, name: true }, NOW);
  const t = K.parseImportFile(JSON.stringify(file));
  assert.equal(t.kind, 'template');
  assert.equal(t.template.type, 'parisarja');
  assert.equal(t.template.name, 'Parit-ilta');
  assert.equal(t.template.names, file.text);
  assert.deepEqual(t.template.settings, file.settings);
  const e = K.parseImportFile(JSON.stringify(K.eventExportData(ev, NOW)));
  assert.equal(e.kind, 'event');
  assert.equal(e.event.name, 'Parit-ilta');
  // Pelkät pelaajat ilman tekstiä, asetuksia ei ilman pelimuotoa, virheelliset arvot pois
  const t2 = K.parseImportFile(JSON.stringify({ kind: 'amexi-template', players: [{ name: 'A' }, { name: 'B' }], settings: { courts: 3 } }));
  assert.deepEqual(t2.template, { type: null, name: '', names: 'A\nB', settings: {} });
  const t3 = K.parseImportFile(JSON.stringify({ kind: 'amexi-template', type: 'mexicano', text: 'A\nB', settings: { scoring: 'x', courts: 0, target: { to: 500, total: 24 } } }));
  assert.deepEqual(t3.template.settings, { target: { total: 24 } });
  assert.throws(() => K.parseImportFile(JSON.stringify({ kind: 'amexi-template', text: '' })), /pelaajalista/);
  assert.throws(() => K.parseImportFile(JSON.stringify({ kind: 'amexi-template', type: 'tennis', text: 'A' })), /pelimuoto/);
  assert.throws(() => K.parseImportFile('x'), /vientitiedosto/);
});

test('asetukset muissa pelimuodoissa', () => {
  const mx = K.buildMxEvent({ type: 'mexicano', playerCode: 'A', name: 'M', playerNames: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], settings: { courts: 2, scoring: 'win', pairingMode: '1+3' }, now: NOW, rng: rng(1) });
  assert.deepEqual(K.eventCreateSettings(mx), { scoring: 'win', pointsMode: 'free', pairingMode: '1+3', pxMode: 'series', seed: true, courts: 2 });
  const am = K.buildMxEvent({ type: 'americano', playerCode: 'A', name: 'A', playerNames: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], settings: { scoring: 'points', pointsMode: 'total', winningScore: 24 }, now: NOW, rng: rng(1), schedules: SCH });
  const s = K.eventCreateSettings(am);
  assert.deepEqual(s.target, { total: 24 });
  assert.equal(s.courts, undefined);
  assert.deepEqual(K.eventCreateSettings(H.createEvent(H.names(8))), { seed: true });
});

test('CSV: Kisa (3-erää) sijoitus ja ottelut', () => {
  const ev = H.createEvent(H.names(8));
  ev.createdAt = '2026-12-17T15:00:00Z';
  H.playCycle(ev, (t1, t2, c, r) => [11, r + c]);
  const csv = K.eventResultsCsv(ev);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Tapahtuma;Test');
  assert.equal(lines[1], 'Pelimuoto;3-erää');
  assert.equal(lines[2], 'Päivä;17.12.2026');
  assert.ok(lines.includes('Sija;Pelaaja;Pelit;Voitot;Tasapelit;Tappiot;Pisteet;Vastustajien pisteet;Piste-ero'));
  const games = lines.slice(lines.indexOf('Kierros;Erä;Kenttä;Joukkue 1;Joukkue 2;Pisteet 1;Pisteet 2') + 1).filter(Boolean);
  assert.equal(games.length, 6);
  assert.match(games[0], /^1;1;1;.+;11;0$/);
});

test('CSV: Parit parisijoitus, pelaajien tilastot, ohitetut ja lainausmerkit', () => {
  const ev = pxEvent();
  ev.name = 'Ilta; "paras"';
  const csv = K.eventResultsCsv(ev);
  assert.ok(csv.startsWith('Tapahtuma;"Ilta; ""paras"""\r\n'));
  assert.ok(csv.includes('Parisijoitus: Kaikki parit'));
  assert.ok(csv.includes('Pelaajien tilastot'));
  assert.ok(csv.includes('Kierros;Kenttä;Joukkue 1;Joukkue 2;Pisteet 1;Pisteet 2;Tauolla'));
  assert.match(csv, /\r\n1;1;[^;]+ \+ [^;]+;[^;]+ \+ [^;]+;11;4;/);
});
