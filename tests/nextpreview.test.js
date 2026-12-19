// Seuraavaksi (5.27.0): Parit- ja Ameri-muodossa seuraava kierros lasketaan ennakkoon kiinteällä arvonnan
// siemenellä, joten valmiin kentän pelaajille näytetään heti seuraava paikka. Ennusteen pitää olla sama kuin
// kierros, joka lopulta luodaan. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');

const K = loadLogic();
const NOW = Date.parse('2026-12-18T15:00:00Z');
const MEN = ['Kalle', 'Ville', 'Pekka', 'Jussi', 'Matti', 'Antti', 'Timo', 'Eero'];
const WOMEN = ['Maija', 'Tiina', 'Anna', 'Liisa', 'Sari', 'Hanna', 'Kaisa'];

function pxEvent(m, w, cross, code = 'ABCDE') {
  const men = MEN.slice(0, m), women = WOMEN.slice(0, w), g = {};
  men.forEach(n => { g[n] = 'M'; }); women.forEach(n => { g[n] = 'N'; });
  const pairs = [];
  for (let i = 0; i + 1 < men.length; i += 2) pairs.push([men[i], men[i + 1]]);
  for (let i = 0; i + 1 < women.length; i += 2) pairs.push([women[i], women[i + 1]]);
  for (let i = 0; i < Math.min(m, w); i++) pairs.push([men[i], women[i]]);
  const ev = K.buildMxEvent({ type: 'parisarja', playerCode: code, name: 'T', playerNames: Object.keys(g), genders: g, pairs, settings: { courts: 3, scoring: 'points', pxCross: cross }, now: NOW });
  ev.autoCloseAt = NOW + 86400e3;
  ev.createdAt = NOW;
  return ev;
}
function amEvent(n) {
  const ev = K.buildMxEvent({ type: 'americano', playerCode: 'AMERI', name: 'T', playerNames: MEN.concat(WOMEN).slice(0, n), settings: { courts: 3 }, now: NOW, schedules: SCH });
  ev.autoCloseAt = NOW + 86400e3;
  return ev;
}
const plain = (v) => JSON.parse(JSON.stringify(v));
function advance(ev, opts = {}) {
  const res = K.mxNextRound(ev, opts);
  assert.ok(!res.error, res.error);
  ev.games = K.mxRounds(ev).concat([res.round]);
  ev.engine = res.engine;
  return res.round;
}
function score(ev, r, c, a = 11, b = 6) {
  ev.results = ev.results || {}; ev.results[r] = ev.results[r] || {};
  ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' };
}

for (const [label, make] of [
  ['Parit, saman sarjan parit 8+7', () => pxEvent(8, 7, false)],
  ['Parit, kaikki parit 8+7', () => pxEvent(8, 7, true)],
  ['Parit, kaikki parit 6+6', () => pxEvent(6, 6, true)],
  ['Ameri 13', () => amEvent(13)],
  ['Ameri 8', () => amEvent(8)]
]) {
  test(`${label}: ennuste ensimmäisen kentän tuloksen jälkeen on sama kuin luotu kierros`, () => {
    const ev = make();
    const opt = ev.type === 'americano' ? { schedules: SCH } : {};
    if (!K.mxRounds(ev).length) advance(ev, opt);
    for (let i = 0; i < 12; i++) {
      const r = K.mxRounds(ev).length - 1, n = K.mxRounds(ev)[r].matches.length;
      score(ev, r, 0, 11, i % 11);
      const pre = K.mxNextPreview(plain(ev), Object.assign({ now: NOW }, opt));
      assert.ok(pre, 'ennuste puuttuu');
      for (let c = 1; c < n; c++) score(ev, r, c, i % 7, 11);
      const real = advance(ev, opt);
      assert.deepEqual(plain(pre.round), plain(real), `kierros ${r + 2}`);
    }
  });
}

test('Ennuste päivittyy, kun järjestäjä ottaa pelaajan pois peleistä', () => {
  const ev = pxEvent(8, 7, true);
  advance(ev); score(ev, 0, 0);
  const before = K.mxNextPreview(plain(ev), { now: NOW });
  const out = before.round.matches[0].t1[0];
  ev.inactive = { [out]: true };
  const after = K.mxNextPreview(plain(ev), { now: NOW });
  assert.equal(K.mxNextSlot(after, out), null);
  [0, 1, 2].forEach(c => score(ev, 0, c));
  assert.deepEqual(plain(after.round), plain(advance(ev)));
});

test('Ei ennustetta päätetyssä tapahtumassa, Mexissä tai ennen ensimmäistä kierrosta', () => {
  const ev = pxEvent(6, 6, true);
  assert.equal(K.mxNextPreview(ev, { now: NOW }), null);
  advance(ev);
  assert.ok(K.mxNextPreview(plain(ev), { now: NOW }));
  const closed = plain(ev); closed.status = 'closed';
  assert.equal(K.mxNextPreview(closed, { now: NOW }), null);
  const mx = K.buildMxEvent({ type: 'mexicano', playerCode: 'MEXIC', name: 'T', playerNames: MEN, settings: { courts: 2 }, now: NOW });
  mx.autoCloseAt = NOW + 86400e3;
  assert.equal(K.mxNextPreview(mx, { now: NOW }), null);
});

test('Siemen: sama tapahtuma ja kierros = sama jako, eri tapahtumakoodi voi arpoa toisin', () => {
  const a = K.mxSeededRng({ playerCode: 'ABCDE', createdAt: 1 }, 3), b = K.mxSeededRng({ playerCode: 'ABCDE', createdAt: 1 }, 3);
  const c = K.mxSeededRng({ playerCode: 'ABCDF', createdAt: 1 }, 3);
  const xa = [a(), a(), a()], xb = [b(), b(), b()], xc = [c(), c(), c()];
  assert.deepEqual(xa, xb);
  assert.notDeepEqual(xa, xc);
  xa.forEach(x => assert.ok(x >= 0 && x < 1));
});

test('mxNextMoves: kentän pelaajat seuraavalle kierrokselle, yhdessä jatkava pari yhdellä rivillä', () => {
  const pre = { round: { sitOuts: ['E'], matches: [{ t1: ['A', 'B'], t2: ['F', 'G'] }, { t1: ['C', 'H'], t2: ['I', 'J'] }] } };
  const mv = K.mxNextMoves(pre, ['A', 'B', 'C', 'E']);
  assert.deepEqual(plain(mv.map(x => x.sit ? { sit: x.name } : { team: x.team, c: x.c, partner: x.partner, opp: x.opp })), [
    { team: ['A', 'B'], c: 0, partner: [], opp: ['F', 'G'] },
    { team: ['C'], c: 1, partner: ['H'], opp: ['I', 'J'] },
    { sit: 'E' }
  ]);
});

test('mxNextRows (5.31.0): rivit kenttänumeron mukaan, koko joukkue, tauko viimeisenä', () => {
  const pre = { round: { sitOuts: ['E'], matches: [{ t1: ['C', 'H'], t2: ['I', 'J'] }, { t1: ['A', 'B'], t2: ['F', 'G'] }, { t1: ['K', 'L'], t2: ['D', 'M'] }] } };
  const rows = K.mxNextRows(pre, ['E', 'D', 'A', 'B', 'C'], null);
  assert.deepEqual(plain(rows), [
    { c: 0, team: ['C', 'H'], opp: ['I', 'J'], fixed: false },
    { c: 1, team: ['A', 'B'], opp: ['F', 'G'], fixed: false },
    { c: 2, team: ['D', 'M'], opp: ['K', 'L'], fixed: false },
    { sit: true, name: 'E' }
  ]);
});
