// Automaattinen kierroksen vaihto ja kierrosilmoitus (5.3.0): kisa-core.js PURE-LOGIC. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');

const K = loadLogic();
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NAMES = (n) => ['Aino', 'Eetu', 'Helmi', 'Onni', 'Venla', 'Leo', 'Siiri', 'Elias', 'Lumi', 'Väinö'].slice(0, n);
const NOW = Date.parse('2026-12-08T10:00:00Z');
const future = NOW + 12 * 3600e3;

function mx(type, n, settings = {}) {
  const ev = K.buildMxEvent({ type, playerCode: 'ABCDE', name: 'Testi', playerNames: NAMES(n), settings, now: NOW, rng: rng(7), schedules: SCH });
  ev.status = 'active'; ev.autoCloseAt = future;
  return ev;
}
function playMx(ev, score) {
  const rounds = K.mxRounds(ev), r = rounds.length - 1;
  ev.results = ev.results || {};
  ev.results[r] = {};
  rounds[r].matches.forEach((m, c) => { const [a, b] = score(m, c); ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' }; });
}
// backend.update-polut tapahtumaan (vain games/N ja juuritason kentät)
function applyUpdate(ev, u) {
  Object.entries(u).forEach(([k, v]) => {
    const [a, b] = k.split('/');
    if (b === undefined) ev[a] = v;
    else { ev[a] = Array.isArray(ev[a]) ? ev[a].slice() : (ev[a] ? Object.assign({}, ev[a]) : []); ev[a][Number(b)] = v; }
  });
}
function kisa(n = 8) {
  const names = NAMES(n);
  return { playerNames: names, courts: K.computeInitialCourts(names), seedByCourt: true, rounds: [0, 1, 2].map(i => ({ roundIndex: i, results: {} })),
    previousCycles: [], status: 'active', autoCloseAt: future, createdAt: new Date(NOW).toISOString() };
}
function playKisa(ev, score = () => [11, 5]) {
  ev.courts.forEach(c => [0, 1, 2].forEach(r => { const [a, b] = score(c, r); ev.rounds[r].results = ev.rounds[r].results || {}; ev.rounds[r].results[c.courtIndex] = { team1Score: a, team2Score: b, timestamp: 'x' }; }));
}

test('roundState: mexicano – valmis vasta kun kaikki tulokset kirjattu tai kenttä ohitettu', () => {
  const ev = mx('mexicano', 8, { courts: 2 });
  assert.deepEqual(K.roundState(ev), { index: 0, complete: false, startedAt: null });
  ev.results = { 0: { 0: { team1Score: 11, team2Score: 3, timestamp: 'x' } } };
  assert.equal(K.roundState(ev).complete, false);
  ev.games[0].skipped = { 1: true };
  assert.equal(K.roundState(ev).complete, true);
});

test('mexicano: seuraava kierros saa alkamisajan, ja roundStartedAt kasvaa aina', () => {
  const ev = mx('mexicano', 8, { courts: 2 });
  playMx(ev, () => [11, 5]);
  const u = K.nextRoundUpdate(ev, NOW + 1000);
  assert.ok(!u.error, u.error);
  assert.equal(u.update['games/1'].startedAt, NOW + 1000);
  assert.equal(u.update.roundStartedAt, NOW + 1000);
  applyUpdate(ev, u.update);
  const st = K.roundState(ev);
  assert.equal(st.index, 1);
  assert.equal(st.complete, false);
  assert.equal(st.startedAt, NOW + 1000);
  // Laitteen kello jäljessä: alkamisaika silti suurempi kuin edellinen (säännöt vaativat kasvun)
  playMx(ev, () => [5, 11]);
  const u2 = K.nextRoundUpdate(ev, NOW - 50000);
  assert.equal(u2.update.roundStartedAt, NOW + 1001);
  assert.ok(u2.update['games/2']);
});

test('ei uutta kierrosta keskeneräisestä tai päätetystä tapahtumasta', () => {
  const ev = mx('kunkku', 8, { courts: 2 });
  assert.ok(K.nextRoundUpdate(ev, NOW).error);
  playMx(ev, () => [11, 5]);
  ev.status = 'closed';
  assert.ok(K.nextRoundUpdate(ev, NOW).error);
  ev.status = 'active'; ev.autoCloseAt = NOW - 1;
  assert.ok(K.nextRoundUpdate(ev, NOW).error);
  const k = kisa();
  assert.ok(K.nextRoundUpdate(k, NOW).error);
});

test('Kisa: seuraava kierros lisää historiaan oman polkunsa ja tyhjentää erät', () => {
  const ev = kisa(9);
  playKisa(ev);
  assert.equal(K.roundState(ev).complete, true);
  const u = K.nextRoundUpdate(ev, NOW);
  assert.ok(!u.error, u.error);
  assert.deepEqual(Object.keys(u.update).sort(), ['courts', 'lastRestCycle', 'previousCycles/0', 'restCounts', 'roundStartedAt', 'rounds']);
  assert.equal(u.update['previousCycles/0'].completedAt, new Date(NOW).toISOString());
  assert.equal(u.update['previousCycles/0'].standings.length, 9);
  assert.deepEqual(u.update.rounds.map(r => r.roundIndex), [0, 1, 2]);
  // Sama tulos kuin järjestäjän aiemmalla vahvistuksella (computeNextCycle)
  assert.deepEqual(JSON.parse(JSON.stringify(u.update.courts)), JSON.parse(JSON.stringify(K.computeNextCycle(ev).courts)));
  applyUpdate(ev, u.update);
  const st = K.roundState(ev);
  assert.deepEqual(st, { index: 1, complete: false, startedAt: NOW });
});

test('pelaaja voi korjata edellisen kierroksen tulosta 3 min ajan', () => {
  const ev = mx('mexicano', 8, { courts: 2 });
  playMx(ev, () => [11, 5]);
  applyUpdate(ev, K.nextRoundUpdate(ev, NOW).update);
  assert.equal(K.mxPlayerCanEdit(ev, 1, NOW + 10 * 60000), true);
  assert.equal(K.mxPlayerCanEdit(ev, 0, NOW + 60000), true);
  assert.equal(K.mxPlayerCanEdit(ev, 0, NOW + K.RESULT_FIX_MS + 1), false);
  playMx(ev, () => [11, 5]);
  applyUpdate(ev, K.nextRoundUpdate(ev, NOW + 60000).update);
  assert.equal(K.mxPlayerCanEdit(ev, 0, NOW + 61000), false);
  ev.status = 'closed';
  assert.equal(K.mxPlayerCanEdit(ev, 2, NOW + 61000), false);
});

test('kierrosilmoitus: mexicano – edellinen tulos, uusi kenttä, pari ja vastustajat', () => {
  const ev = mx('mexicano', 9, { courts: 2 });
  playMx(ev, () => [11, 5]);
  applyUpdate(ev, K.nextRoundUpdate(ev, NOW).update);
  const round = K.mxRounds(ev)[1];
  const info = K.roundPopupInfo(ev, null);
  assert.equal(info.title, 'Kierros 1 päättyi');
  assert.equal(info.subtitle, 'Kierros 2 alkaa');
  assert.equal(info.personal, null);
  assert.equal(info.overview.length, 2);
  assert.deepEqual(info.sitOuts, round.sitOuts);
  const p0 = K.mxRounds(ev)[0].matches[0].t1[0];
  const me = K.roundPopupInfo(ev, p0).personal;
  assert.equal(me.last.text, 'Voitto 11–5');
  assert.equal(me.last.tone, 'up');
  const c = round.matches.findIndex(m => m.t1.includes(p0) || m.t2.includes(p0));
  if (c >= 0) {
    assert.equal(me.headline, `Kenttä ${c + 1}`);
    assert.ok(me.lines[0].startsWith('Parisi: '));
    assert.ok(me.lines[1].startsWith('Vastassa: '));
  } else assert.equal(me.headline, 'Tauko');
  const rester = round.sitOuts[0];
  assert.equal(K.roundPopupInfo(ev, rester).personal.headline, 'Tauko');
});

test('kierrosilmoitus: kunkku näyttää nousun ja vain voittaja -tilassa ei pisteitä', () => {
  const ev = mx('kunkku', 8, { courts: 2, scoring: 'win' });
  const r0 = K.mxRounds(ev)[0];
  playMx(ev, () => [1, 0]);
  applyUpdate(ev, K.nextRoundUpdate(ev, NOW).update);
  const winner2 = r0.matches[1].t1[0];
  const me = K.roundPopupInfo(ev, winner2).personal;
  assert.equal(me.last.text, 'Voitto');
  assert.equal(me.move.text, '▲ Nousit kentälle 1');
  const loser1 = r0.matches[0].t2[0];
  assert.equal(K.roundPopupInfo(ev, loser1).personal.move.text, '▼ Siirryt kentälle 2');
});

test('kierrosilmoitus: Kisa – kierroksen V–T–H, siirto ja ensimmäinen erä', () => {
  const ev = kisa(8);
  // Kentällä 2 kaikki tulokset 11–5 joukkueelle 1, kentällä 1 samoin
  playKisa(ev);
  const before = ev.courts.map(c => c.players.slice());
  applyUpdate(ev, K.nextRoundUpdate(ev, NOW).update);
  const info = K.roundPopupInfo(ev, null);
  assert.equal(info.title, 'Kierros 1 päättyi');
  assert.equal(info.overview.length, 2);
  before.flat().forEach(name => {
    const p = K.roundPopupInfo(ev, name).personal;
    const oc = before.findIndex(l => l.includes(name)) + 1;
    const nc = ev.courts.find(c => c.players.includes(name)).courtNumber;
    assert.ok(p.last.text.startsWith(`Kenttä ${oc}, `), p.last.text);
    assert.equal(p.headline, `Kenttä ${nc}`);
    assert.equal(p.move.tone, nc < oc ? 'up' : nc > oc ? 'down' : 'stay');
    assert.ok(p.lines.some(l => l.startsWith('Erä 1: ')));
  });
  assert.equal(K.roundPopupInfo(ev, 'Tuntematon').personal.headline, 'Et pelaa');
});
