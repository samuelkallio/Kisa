// Pelimuotojen (americano, mexicano, kunkku) testit: kisa-core.js PURE-LOGIC + americano.js. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');

const K = loadLogic();
const plain = (v) => JSON.parse(JSON.stringify(v));
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NAMES = (n) => ['Aino', 'Eetu', 'Helmi', 'Onni', 'Venla', 'Leo', 'Siiri', 'Elias', 'Lumi', 'Väinö', 'Ellen', 'Niilo', 'Kerttu', 'Toivo', 'Iida'].slice(0, n);
const NOW = Date.parse('2026-12-04T15:00:00Z');

function build(type, n, settings = {}, extra = {}) {
  return K.buildMxEvent(Object.assign({ type, playerCode: 'ABCDE', name: 'Testi', playerNames: NAMES(n), settings, now: NOW, rng: rng(7), schedules: SCH }, extra));
}
// Kirjaa käynnissä olevan kierroksen tulokset: score(m, c) -> [a, b]
function playRound(ev, score) {
  const rounds = K.mxRounds(ev), r = rounds.length - 1;
  ev.results = ev.results || {};
  ev.results[r] = {};
  rounds[r].matches.forEach((m, c) => { const [a, b] = score(m, c); ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' }; });
}
function nextRound(ev, seed = 3) {
  const res = K.mxNextRound(ev, { rng: rng(seed), schedules: SCH });
  assert.ok(!res.error, res.error);
  ev.games = K.mxRounds(ev).concat([res.round]);
  ev.engine = res.engine;
  return res.round;
}
const players = (round) => round.matches.flatMap(m => m.t1.concat(m.t2));

test('americano.js: jokainen kierros on kelvollinen ja pelivuorot tasan (ero enintään 1)', () => {
  for (const n of Object.keys(SCH).map(Number)) {
    const cnt = Array(n).fill(0);
    SCH[n].forEach(round => {
      assert.equal(round.length, Math.floor(n / 4), `${n} pelaajaa: kenttiä`);
      const seen = new Set();
      round.flat().forEach(x => { assert.ok(x >= 0 && x < n && !seen.has(x), `${n}: pelaaja ${x}`); seen.add(x); cnt[x]++; });
    });
    assert.ok(Math.max(...cnt) - Math.min(...cnt) <= 1, `${n}: pelivuorot ${cnt}`);
  }
  assert.deepEqual(Object.keys(SCH).map(Number), [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
});

test('tyyppi: puuttuva tai tuntematon tyyppi on kisa', () => {
  assert.equal(K.eventType({}), 'kisa');
  assert.equal(K.eventType({ type: 'tennis' }), 'kisa');
  assert.equal(K.eventType({ type: 'kunkku' }), 'kunkku');
  assert.equal(K.isMxEvent({ type: 'kisa' }), false);
});

test('asetusten tarkistus', () => {
  assert.equal(K.mxSettingsError('americano', 8, {}, SCH), null);
  assert.match(K.mxSettingsError('americano', 16, {}, SCH), /4–15/);
  assert.match(K.mxSettingsError('americano', 3, {}, SCH), /4–15/);
  assert.equal(K.mxSettingsError('mexicano', 9, { courts: 2 }, SCH), null);
  assert.match(K.mxSettingsError('mexicano', 7, { courts: 2 }, SCH), /vähintään 8/);
  assert.match(K.mxSettingsError('kunkku', 8, { courts: 1 }, SCH), /2 kenttää/);
  assert.match(K.mxSettingsError('mexicano', 8, { courts: 2, winningScore: 150 }, SCH), /Voittopisteet/);
  assert.match(K.mxSettingsError('kisa', 8, {}, SCH), /Tuntematon/);
});

test('luonti: americano 8 pelaajaa, ensimmäinen kierros aikataulusta, kentät aikataulusta', () => {
  const ev = build('americano', 8, { courts: 5, scoring: 'points', winningScore: 21 });
  assert.equal(ev.type, 'americano');
  assert.equal(ev.settings.courts, 2);
  assert.equal(ev.settings.winningScore, 21);
  assert.equal(ev.settings.pairingMode, undefined);
  assert.equal(ev.status, 'active');
  assert.equal(ev.autoCloseAt, Date.parse('2026-12-04T22:00:00Z'), 'sulkeutuu seuraavana keskiyönä Suomen aikaa');
  const names = NAMES(8);
  assert.deepEqual(plain(ev.games[0].matches), SCH[8][0].map(md => ({ t1: [names[md[0]], names[md[1]]], t2: [names[md[2]], names[md[3]]] })));
  assert.deepEqual(plain(ev.games[0].sitOuts), []);
});

test('americano: koko lohko aikataulun mukaan, sitten pelaajat arvotaan uuteen järjestykseen', () => {
  const ev = build('americano', 5, {});
  const len = SCH[5].length;
  for (let i = 1; i < len; i++) { playRound(ev, () => [11, 7]); nextRound(ev); }
  const names = NAMES(5);
  K.mxRounds(ev).forEach((round, r) => {
    assert.deepEqual(plain(round.matches[0].t1), [names[SCH[5][r][0][0]], names[SCH[5][r][0][1]]]);
    assert.equal(round.sitOuts.length, 1);
  });
  playRound(ev, () => [11, 7]);
  nextRound(ev, 11);
  assert.equal(ev.engine.americanoBlock, 1);
  assert.equal([...ev.engine.americanoMapping].sort().join(), '0,1,2,3,4');
});

test('seuraavaa kierrosta ei luoda ennen kuin kaikki tulokset on kirjattu', () => {
  const ev = build('mexicano', 8, { courts: 2 });
  assert.match(K.mxNextRound(ev, { schedules: SCH }).error, /tulokset/);
  ev.results = { 0: { 0: { team1Score: 11, team2Score: 3, timestamp: 'x' } } };
  assert.match(K.mxNextRound(ev, { schedules: SCH }).error, /tulokset/);
  playRound(ev, () => [11, 3]);
  assert.ok(!K.mxNextRound(ev, { schedules: SCH }).error);
});

test('mexicano: ensimmäinen kierros aloitustason mukaan, parit 1+4 vastaan 2+3', () => {
  const lv = { Aino: 3, Eetu: 8, Helmi: 5, Onni: 9, Venla: 1, Leo: 7, Siiri: 2, Elias: 6 };
  const ev = build('mexicano', 8, { courts: 2, pairingMode: '1+4' }, { startLevels: lv });
  const [c1, c2] = ev.games[0].matches;
  assert.deepEqual(plain(c1), { t1: ['Onni', 'Elias'], t2: ['Eetu', 'Leo'] });
  assert.deepEqual(plain(c2), { t1: ['Helmi', 'Venla'], t2: ['Aino', 'Siiri'] });
  const ev2 = build('mexicano', 8, { courts: 2, pairingMode: '1+3' }, { startLevels: lv });
  assert.deepEqual(plain(ev2.games[0].matches[0]), { t1: ['Onni', 'Leo'], t2: ['Eetu', 'Elias'] });
});

test('mexicano: seuraavat kierrokset tapahtuman tason mukaan (sama järjestys kuin sijoituksessa)', () => {
  const ev = build('mexicano', 12, { courts: 3 });
  const r = rng(5);
  for (let i = 0; i < 4; i++) {
    playRound(ev, () => [Math.floor(r() * 12), Math.floor(r() * 12)]);
    const round = nextRound(ev, 20 + i);
    const ranked = K.mxStandings(ev).map(x => x.name);
    assert.deepEqual(players(round).slice().sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b)).slice(0, 4).sort(),
      round.matches[0].t1.concat(round.matches[0].t2).slice().sort(), 'kentällä 1 neljä parasta');
    // parit 1+4 vastaan 2+3 tason mukaan (tasatasoissa järjestys voi vaihdella)
    const rt = K.computeRatings(ev), m = round.matches[0];
    const seq = [m.t1[0], m.t2[0], m.t2[1], m.t1[1]].map(p => rt[p]);
    for (let j = 1; j < 4; j++) assert.ok(seq[j - 1] >= seq[j] - 1e-9, `kierros ${i + 2}: ${seq}`);
  }
});

test('mexicano: tauot kiertävät, 9 pelaajaa ja 2 kenttää -> jokainen tauolla kerran 9 kierroksessa', () => {
  const ev = build('mexicano', 9, { courts: 2 });
  for (let i = 1; i < 9; i++) { playRound(ev, (m, c) => [11, c * 3]); nextRound(ev, i); }
  const sit = {};
  K.mxRounds(ev).forEach(round => { assert.equal(round.sitOuts.length, 1); round.sitOuts.forEach(p => { sit[p] = (sit[p] || 0) + 1; }); });
  assert.deepEqual(Object.values(sit).sort(), Array(9).fill(1));
});

test('kunkku: lähtökentät tason mukaan, voittajat nousevat ja häviäjät putoavat', () => {
  const lv = { Aino: 1, Eetu: 2, Helmi: 3, Onni: 4, Venla: 5, Leo: 6, Siiri: 7, Elias: 8, Lumi: 9, Väinö: 10, Ellen: 11, Niilo: 12 };
  const ev = build('kunkku', 12, { courts: 3, scoring: 'win' }, { startLevels: lv });
  const court = (round, i) => round.matches[i].t1.concat(round.matches[i].t2).slice().sort();
  const r0 = K.mxRounds(ev)[0];
  assert.deepEqual(court(r0, 0), ['Ellen', 'Lumi', 'Niilo', 'Väinö']);
  assert.deepEqual(court(r0, 2), ['Aino', 'Eetu', 'Helmi', 'Onni']);
  // kentällä 1 ja 2 joukkue 1 voittaa, kentällä 3 joukkue 2
  playRound(ev, (m, c) => (c === 2 ? [0, 1] : [1, 0]));
  const w = r0.matches.map((m, c) => (c === 2 ? m.t2 : m.t1)), l = r0.matches.map((m, c) => (c === 2 ? m.t1 : m.t2));
  const r1 = nextRound(ev);
  assert.deepEqual(court(r1, 0), w[0].concat(w[1]).sort(), 'kenttä 1: ykkösen ja kakkosen voittajat');
  assert.deepEqual(court(r1, 1), l[0].concat(w[2]).sort(), 'kenttä 2: ykkösen häviäjät ja kolmosen voittajat');
  assert.deepEqual(court(r1, 2), l[1].concat(l[2]).sort(), 'kenttä 3: kakkosen ja kolmosen häviäjät');
  // samalta kentältä tulleet eivät ole pari
  const prev = {}; r0.matches.forEach((m, c) => m.t1.concat(m.t2).forEach(p => { prev[p] = c; }));
  r1.matches.forEach(m => [m.t1, m.t2].forEach(t => assert.notEqual(prev[t[0]], prev[t[1]], t.join('+'))));
});

test('pelkkä voittaja -tila: erä on pistesuhde 0,6 (sama taso kuin pisteillä 6–4)', () => {
  const win = build('americano', 4, { scoring: 'win' });
  const pts = build('americano', 4, { scoring: 'points' });
  win.results = { 0: { 0: K.mxResultValue(win, { winner: 1, timestamp: 't' }) } };
  pts.results = { 0: { 0: { team1Score: 6, team2Score: 4, timestamp: 'x' } } };
  assert.deepEqual(plain(win.results[0][0]), { team1Score: 1, team2Score: 0, timestamp: 't' });
  assert.equal(K.mxGames(win)[0].wo, true);
  assert.equal(K.mxGames(pts)[0].wo, undefined);
  const a = K.computeRatings(win), b = K.computeRatings(pts);
  Object.keys(b).forEach(p => assert.ok(Math.abs(a[p] - b[p]) < 1e-9, p));
  assert.deepEqual(plain(K.mxResultValue(win, { winner: 0, timestamp: 't' })), { team1Score: 1, team2Score: 1, timestamp: 't' });
  assert.throws(() => K.mxResultValue(pts, { team1Score: 100, team2Score: 3 }), /0–99/);
});

test('aloitustaso: americanossa tasot sellaisenaan, ilman tasoja ei lähtöarvoa', () => {
  const lv = { Aino: 9, Eetu: 7, Helmi: 5, Onni: 3 };
  const ev = build('americano', 4, {}, { startLevels: lv });
  const m = K.startLevelMap(ev);
  assert.ok(m.Aino > m.Eetu && m.Eetu > m.Helmi && m.Helmi > m.Onni);
  assert.ok(Math.abs(m.Aino + m.Onni) < 1e-9 && Math.abs(m.Eetu + m.Helmi) < 1e-9, 'symmetrinen, keskiarvo 0');
  assert.deepEqual(plain(K.startLevelMap(build('mexicano', 8, { courts: 2 }))), {});
});

test('sijoitus: tason mukaan, pisteet ja taukot sarakkeina', () => {
  const ev = build('mexicano', 9, { courts: 2 });
  playRound(ev, (m, c) => (c === 0 ? [11, 2] : [5, 11]));
  const rows = K.mxStandings(ev);
  assert.equal(rows.length, 9);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].rating >= rows[i].rating - 1e-9);
  const top = rows[0];
  assert.equal(top.pointsFor, 11);
  assert.equal(rows.filter(x => x.sitOuts === 1).length, 1);
  assert.equal(rows.filter(x => x.played === 1).length, 8);
});

test('Firebasen muoto: kierrokset oliona, tyhjät taulukot puuttuvat', () => {
  const ev = { type: 'mexicano', playerNames: NAMES(8), settings: { courts: 2 },
    games: { 0: { matches: { 0: { t1: ['Aino', 'Eetu'], t2: ['Helmi', 'Onni'] }, 1: { t1: ['Venla', 'Leo'], t2: ['Siiri', 'Elias'] } } } },
    results: [[{ team1Score: 11, team2Score: 9, timestamp: 'x' }, { team1Score: 3, team2Score: 11, timestamp: 'x' }]] };
  const rounds = K.mxRounds(ev);
  assert.equal(rounds.length, 1);
  assert.deepEqual(plain(rounds[0].sitOuts), []);
  assert.equal(K.mxGames(ev).length, 2);
  assert.ok(K.mxRoundComplete(ev, 0));
  assert.ok(!K.mxNextRound(ev, { rng: rng(1), schedules: SCH }).error);
});

test('tauolle merkitty pelaaja ei pelaa seuraavalla kierroksella', () => {
  const ev = build('mexicano', 9, { courts: 2 });
  playRound(ev, () => [11, 5]);
  ev.inactive = K.encodeMap({ Aino: true });
  const r = nextRound(ev);
  assert.ok(!players(r).includes('Aino') && !r.sitOuts.includes('Aino'));
  assert.equal(players(r).length, 8);
});

test('seuraava kierros backend.update-muodossa', () => {
  const ev = build('kunkku', 8, { courts: 2 });
  playRound(ev, () => [11, 4]);
  const u = K.mxNextRoundUpdate(ev, { rng: rng(2), schedules: SCH });
  assert.deepEqual(Object.keys(u.update).sort(), ['engine', 'games/1']);
  assert.equal(u.update['games/1'].matches.length, 2);
  assert.ok(u.update.engine.kocInitialOrder.length === 8);
});

test('nimen vaihto: kierrokset, tauot, tasot ja moottorin tila; tyyppi ei muutu', () => {
  const ev = build('kunkku', 8, { courts: 2 }, { playerNames: ['kisa', ...NAMES(7)], startLevels: { kisa: 5 } });
  ev.inactive = K.encodeMap({ kisa: true });
  const out = K.renamePlayerFields(ev, 'kisa', 'Kissa');
  assert.ok(!('type' in out) && !('settings' in out));
  assert.ok(JSON.stringify(out.games).includes('Kissa') && !JSON.stringify(out.games).includes('"kisa"'));
  assert.ok(out.engine.kocInitialOrder.includes('Kissa'));
  assert.deepEqual(plain(K.decodeMap(out.startLevels)), { Kissa: 5 });
  assert.deepEqual(plain(K.decodeMap(out.inactive)), { Kissa: true });
});

test('Kisa-tapahtuma ei muutu: collectGames ja taso kuten ennen', () => {
  const names = NAMES(8);
  const ev = { playerNames: names, courts: K.computeInitialCourts(names), seedByCourt: true, rounds: [0, 1, 2].map(i => ({ roundIndex: i, results: {} })), previousCycles: [] };
  ev.courts.forEach(c => c.rounds.forEach((p, i) => { ev.rounds[i].results[c.courtIndex] = { team1Score: 11, team2Score: 5, timestamp: 'x' }; }));
  assert.equal(K.collectGames(ev).length, 6);
  assert.ok(K.collectGames(ev).every(g => !g.wo));
  assert.equal(K.eventType(ev), 'kisa');
});
