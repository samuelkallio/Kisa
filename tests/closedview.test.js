// Päätetyn tapahtuman näkymä (5.18.0): closedDisplayEvent näyttää viimeisen pelatun kierroksen eikä jo arvottua,
// pelaamatonta kierrosta. Tietokannan tila ei muutu, joten avattu tapahtuma jatkuu arvotulla kierroksella. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { L, names, createEvent, playCycle, applyPromotions } = require('./helpers');
const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');

const NOW = Date.parse('2026-12-04T15:00:00Z');
const LATER = NOW + 3600e3;
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NAMES = ['Aino', 'Eetu', 'Helmi', 'Onni', 'Venla', 'Leo', 'Siiri', 'Elias', 'Lumi', 'Väinö'];
const plain = (v) => JSON.parse(JSON.stringify(v));

function buildMx(type, n, extra = {}) {
  const ev = L.buildMxEvent(Object.assign({ type, playerCode: 'ABCDE', name: 'Testi', playerNames: NAMES.slice(0, n), settings: { courts: 2 }, now: NOW, rng: rng(7), schedules: SCH }, extra));
  ev.autoCloseAt = NOW + 86400e3;
  return ev;
}
function playRound(ev, score = () => [11, 5]) {
  const rounds = L.mxRounds(ev), r = rounds.length - 1;
  ev.results = ev.results || {};
  ev.results[r] = {};
  rounds[r].matches.forEach((m, c) => { const [a, b] = score(m, c); ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' }; });
}
function nextRound(ev, seed = 3) {
  const res = L.mxNextRound(ev, { rng: rng(seed), schedules: SCH });
  assert.ok(!res.error, res.error);
  ev.games = L.mxRounds(ev).concat([res.round]);
  ev.engine = res.engine;
}

for (const type of ['americano', 'mexicano', 'kunkku']) {
  test(`${type}: päätetty tapahtuma näyttää viimeisen pelatun kierroksen, ei arvottua seuraavaa`, () => {
    const ev = buildMx(type, 8);
    playRound(ev); nextRound(ev); playRound(ev); nextRound(ev, 5);
    assert.equal(L.mxRounds(ev).length, 3);
    // Käynnissä: kolmas kierros näkyy
    assert.equal(L.closedDisplayEvent(ev, LATER), ev);
    const closed = Object.assign({}, ev, { status: 'closed' });
    const before = plain(closed);
    const view = L.closedDisplayEvent(closed, LATER);
    assert.equal(L.mxRounds(view).length, 2);
    assert.equal(view.shownClosedRound, 1);
    assert.equal(L.roundState(view).index, 1);
    assert.ok(L.roundState(view).complete);
    assert.deepEqual(plain(closed), before, 'tietokannan tila ei muutu');
    // Sijoituksessa ei lasketa pelaamattoman kierroksen taukoja
    const sit = (e) => Object.fromEntries(L.mxStandings(e).map(x => [x.name, x.sitOuts]));
    const playedSits = {};
    L.mxRounds(view).forEach(r => r.sitOuts.forEach(p => { playedSits[p] = (playedSits[p] || 0) + 1; }));
    Object.entries(sit(view)).forEach(([p, n]) => assert.equal(n, playedSits[p] || 0, p));
    // Avattu uudelleen: arvottu kierros näkyy taas
    const reopened = Object.assign({}, closed, { status: 'active', autoCloseAt: LATER + 86400e3 });
    assert.equal(L.mxRounds(L.closedDisplayEvent(reopened, LATER)).length, 3);
  });
}

test('mx: kierros, jolla on yksikin tulos tai ohitettu kenttä, näytetään sellaisenaan', () => {
  const ev = buildMx('mexicano', 8);
  playRound(ev); nextRound(ev);
  ev.status = 'closed';
  ev.results[1] = { 0: { team1Score: 11, team2Score: 3 } };
  assert.equal(L.mxRounds(L.closedDisplayEvent(ev, LATER)).length, 2);
  delete ev.results[1];
  ev.games[1].skipped = { 1: true };
  assert.equal(L.mxRounds(L.closedDisplayEvent(ev, LATER)).length, 2);
});

test('mx: ensimmäinen kierros näkyy, vaikka siinä ei ole tuloksia', () => {
  const ev = buildMx('americano', 8);
  ev.status = 'closed';
  assert.equal(L.closedDisplayEvent(ev, LATER), ev);
});

test('mx: automaattinen päättyminen keskiyöllä riittää (status ei muutu)', () => {
  const ev = buildMx('kunkku', 8);
  playRound(ev); nextRound(ev);
  assert.equal(L.mxRounds(L.closedDisplayEvent(ev, LATER)).length, 2);
  assert.equal(L.mxRounds(L.closedDisplayEvent(ev, ev.autoCloseAt + 1)).length, 1);
});

test('parisarja: päätetty tapahtuma näyttää viimeisen pelatun kierroksen', () => {
  const men = ['Aki', 'Bo', 'Cai', 'Dan'], women = ['Eve', 'Fia', 'Gun', 'Hel'];
  const genders = {}; men.forEach(n => { genders[n] = 'M'; }); women.forEach(n => { genders[n] = 'N'; });
  const pairs = [['Aki', 'Bo'], ['Cai', 'Dan'], ['Eve', 'Fia'], ['Gun', 'Hel'], ['Aki', 'Eve'], ['Bo', 'Fia'], ['Cai', 'Gun'], ['Dan', 'Hel']];
  const R = rng(3);
  const ev = L.buildMxEvent({ type: 'parisarja', playerCode: 'PXPXP', name: 'Px', playerNames: men.concat(women), genders, pairs, settings: { courts: 2, scoring: 'points' }, now: NOW, rng: R });
  ev.autoCloseAt = NOW + 86400e3;
  const first = L.mxNextRound(ev, { rng: R });
  assert.ok(!first.error, first.error);
  ev.games = [first.round]; ev.engine = first.engine;
  playRound(ev);
  const res = L.mxNextRound(ev, { rng: rng(5) });
  assert.ok(!res.error, res.error);
  ev.games = ev.games.concat([res.round]);
  ev.status = 'closed';
  const view = L.closedDisplayEvent(ev, LATER);
  assert.equal(L.mxRounds(view).length, 1);
  assert.equal(L.eventType(view), 'parisarja');
  assert.ok(L.roundState(view).complete);
});

test('Kisa: päätetty tapahtuma näyttää edellisen kierroksen kentät ja erätulokset', () => {
  const ev = createEvent(names(12));
  ev.autoCloseAt = NOW + 86400e3;
  playCycle(ev, () => [11, 7]);
  const playedCourts = plain(ev.courts), playedRounds = plain(ev.rounds);
  applyPromotions(ev);
  const nextCourts = plain(ev.courts);
  assert.equal(L.closedDisplayEvent(ev, LATER), ev, 'käynnissä: uusi kierros näkyy');
  ev.status = 'closed';
  const before = plain(ev);
  const view = L.closedDisplayEvent(ev, LATER);
  assert.deepEqual(plain(view.courts), playedCourts);
  assert.deepEqual(plain(view.rounds), playedRounds);
  assert.equal(view.previousCycles.length, 0);
  assert.equal(view.closedArchivedCycle, 0);
  assert.ok(L.isCycleComplete(view));
  assert.deepEqual(plain(ev), before, 'tietokannan tila ei muutu');
  // Kokonaissijoitus sama kuin raakadatasta (samat pelit lasketaan kerran)
  const ov = (e) => L.computeOverallStandings(e).map(x => [x.name, x.wins, x.played]);
  assert.deepEqual(ov(view).sort(), ov(ev).sort());
  // Siirtoennuste = jo arvottu kenttäjako
  const proj = L.projectedCourtMap(view);
  nextCourts.forEach(c => c.players.forEach(p => assert.equal(proj[p], c.courtNumber, p)));
  // Avattu: uusi kierros näkyy taas
  ev.status = 'active'; ev.autoCloseAt = LATER + 86400e3;
  assert.equal(L.closedDisplayEvent(ev, LATER), ev);
});

test('Kisa: kierros, jolla on tuloksia, tai ensimmäinen kierros näytetään sellaisenaan', () => {
  const ev = createEvent(names(8));
  ev.status = 'closed';
  assert.equal(L.closedDisplayEvent(ev, LATER), ev);
  playCycle(ev, () => [11, 7]);
  applyPromotions(ev);
  ev.rounds[0].results[0] = { team1Score: 5, team2Score: 11 };
  assert.equal(L.closedDisplayEvent(ev, LATER), ev);
});
