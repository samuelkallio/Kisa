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
  assert.match(K.mxSettingsError('americano', 16, {}, SCH), /enintään 15.*3-erää tai Mexi/);
  assert.match(K.mxSettingsError('americano', 3, {}, SCH), /4–15/);
  assert.equal(K.mxSettingsError('mexicano', 9, { courts: 2 }, SCH), null);
  assert.match(K.mxSettingsError('mexicano', 7, { courts: 2 }, SCH), /vähintään 8/);
  assert.match(K.mxSettingsError('kunkku', 8, { courts: 1 }, SCH), /2 kenttää/);
  assert.match(K.mxSettingsError('mexicano', 8, { courts: 2, winningScore: 150 }, SCH), /Pistemäärä/);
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
  const slots = ev.engine.americanoSlots;
  assert.deepEqual([...slots].sort(), NAMES(8).slice().sort(), 'kaikki pelaajat aikataulun paikoilla');
  assert.deepEqual(plain(ev.games[0].matches), SCH[8][0].map(md => ({ t1: [slots[md[0]], slots[md[1]]], t2: [slots[md[2]], slots[md[3]]] })));
  assert.deepEqual(plain(ev.games[0].sitOuts), []);
  // aloitusjärjestys arvotaan: eri arvonnoilla eri paikat
  const other = build('americano', 8, {}, {}).engine.americanoSlots;
  const seeds = [1, 2, 3, 4, 5].map(sd => K.buildMxEvent({ type: 'americano', playerCode: 'ABCDE', name: 'T', playerNames: NAMES(8), settings: {}, now: NOW, rng: rng(sd), schedules: SCH }).engine.americanoSlots.join());
  assert.ok(new Set(seeds.concat([other.join()])).size > 1, 'arvottu');
});

test('americano: koko lohko aikataulun mukaan, sitten uusi arvonta, jossa parit toistuvat vähiten', () => {
  const ev = build('americano', 5, {});
  const len = SCH[5].length, slots = ev.engine.americanoSlots;
  for (let i = 1; i < len; i++) { playRound(ev, () => [11, 7]); nextRound(ev); }
  K.mxRounds(ev).forEach((round, r) => {
    assert.deepEqual(plain(round.matches[0].t1), [slots[SCH[5][r][0][0]], slots[SCH[5][r][0][1]]]);
    assert.equal(round.sitOuts.length, 1);
  });
  playRound(ev, () => [11, 7]);
  nextRound(ev, 11);
  assert.equal(ev.engine.americanoBlock, 1);
  assert.equal(ev.engine.americanoStart, 0);
  assert.deepEqual([...ev.engine.americanoSlots].sort(), NAMES(5).slice().sort());
});

test('americano: pelaajamäärän muutos aloittaa uuden aikataulun ilman toistoja saman aikataulun sisällä', () => {
  const ev = build('americano', 9, {});
  for (let i = 1; i < 3; i++) { playRound(ev, () => [11, 7]); nextRound(ev, i); }
  playRound(ev, () => [11, 7]);
  ev.inactive = K.encodeMap({ [NAMES(9)[0]]: true });
  for (let i = 0; i < 7; i++) { nextRound(ev, 30 + i); playRound(ev, () => [11, 7]); }
  assert.equal(ev.engine.americanoStart, 3, 'uusi aikataulu alkoi 4. kierroksesta');
  const after = K.mxRounds(ev).slice(3);
  const pc = K.mxPartnerCounts(after);
  assert.ok(Object.values(pc).every(v => v === 1), 'uudessa aikataulussa jokainen pari kerran');
  assert.equal(Object.keys(pc).length, 28);
  assert.deepEqual(plain(K.mxAmericanoInfo(ev, SCH)), { round: 7, len: 7 });
});

test('americano: vanha tapahtuma (americanoMapping) jatkuu samalla aikataululla', () => {
  const ev = build('americano', 5, {});
  const names = NAMES(5);
  ev.engine = { americanoMapping: [0, 1, 2, 3, 4], americanoBlock: 0 };
  ev.games = [{ sitOuts: [], matches: SCH[5][0].map(md => ({ t1: [names[md[0]], names[md[1]]], t2: [names[md[2]], names[md[3]]] })) }];
  ev.games[0].sitOuts = names.filter(p => !ev.games[0].matches[0].t1.concat(ev.games[0].matches[0].t2).includes(p));
  playRound(ev, () => [11, 7]);
  const r = nextRound(ev);
  assert.deepEqual(plain(r.matches[0]), { t1: [names[SCH[5][1][0][0]], names[SCH[5][1][0][1]]], t2: [names[SCH[5][1][0][2]], names[SCH[5][1][0][3]]] });
});

test('americano: yli 15 pelaajaa -> jatko mexicanona sijoituksen mukaan', () => {
  const ev = build('americano', 15, {});
  playRound(ev, (m, c) => [21, 10 + c]);
  assert.match(K.mxNextRound(Object.assign({}, ev, { playerNames: NAMES(15).concat(['Uusi']) }), { rng: rng(1), schedules: SCH }).error, /enintään 15/);
  const order = K.mxContinueOrder(ev, ['Uusi']);
  assert.equal(order.length, 16);
  assert.equal(order[15], 'Uusi');
  assert.deepEqual(order.slice(0, 15), K.mxStandings(ev).map(x => x.name));
  const u = K.mxSwitchToMexicanoUpdate(ev, 16);
  assert.equal(u['engine/switchedTo'], 'mexicano');
  assert.equal(u['engine/switchedAt'], 1);
  assert.equal(u['settings/courts'], 3, 'kenttiä yhtä monta kuin americanossa');
  ev.playerNames = NAMES(15).concat(['Uusi']); ev.engine = Object.assign({}, ev.engine, { switchedTo: 'mexicano', switchedAt: 1 }); ev.settings = Object.assign({}, ev.settings, { courts: 3, pairingMode: '1+4' });
  assert.equal(K.mxEngineType(ev), 'mexicano');
  assert.equal(K.eventType(ev), 'americano');
  assert.equal(K.mxFormatLabel(ev), 'Ameri → Mexi');
  const r = nextRound(ev);
  const st = K.mxStandings(ev).map(x => x.name).filter(p => players(r).includes(p));
  assert.equal(r.sitOuts.length, 4);
  assert.deepEqual(r.matches[0].t1.concat(r.matches[0].t2).sort(), st.slice(0, 4).sort(), 'kentällä 1 pelaavista sijoituksen neljä parasta');
  assert.ok(players(r).includes('Uusi'));
  playRound(ev, () => [21, 15]);
  assert.ok(!K.mxNextRound(ev, { rng: rng(3), schedules: SCH }).error, 'mexicano jatkuu');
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

test('mexicano: seuraavat kierrokset sijoituksen mukaan, sama nelikko ei pelaa kahta kierrosta peräkkäin', () => {
  const ev = build('mexicano', 12, { courts: 3 });
  const r = rng(5);
  for (let i = 0; i < 6; i++) {
    playRound(ev, () => { const a = Math.floor(r() * 12); return [a, a === 0 ? 12 : Math.floor(r() * 12)]; });
    const prev = K.mxRounds(ev).slice(-1)[0];
    const round = nextRound(ev, 20 + i);
    const four = m => m.t1.concat(m.t2).slice().sort().join();
    const prevFours = new Set(prev.matches.map(four));
    round.matches.forEach(m => assert.ok(!prevFours.has(four(m)), `kierros ${i + 2}: sama nelikko`));
    const st = K.mxStandings(Object.assign({}, ev, { games: ev.games.slice(0, -1) })).map(x => x.name);
    const top4 = st.filter(p => players(round).includes(p)).slice(0, 4);
    assert.ok(round.matches[0].t1.concat(round.matches[0].t2).filter(p => top4.includes(p)).length >= 3, 'kentällä 1 sijoituksen kärki (enintään yksi vaihto)');
  }
});

test('mexicano: sama pari enintään 4 kertaa 8 kierroksessa (12 pelaajaa, tasot)', () => {
  for (let t = 0; t < 20; t++) {
    const R = rng(100 + t), lv = {};
    NAMES(12).forEach((p, i) => { lv[p] = 12 - i; });
    const ev = K.buildMxEvent({ type: 'mexicano', playerCode: 'ABCDE', name: 'T', playerNames: NAMES(12), startLevels: lv, settings: { courts: 3 }, now: NOW, rng: rng(t + 1), schedules: SCH });
    for (let i = 0; i < 8; i++) {
      playRound(ev, (m) => { const s = (x) => x.reduce((a, p) => a + lv[p], 0); return s(m.t1) >= s(m.t2) ? [21, 15 + Math.floor(R() * 5)] : [15 + Math.floor(R() * 5), 21]; });
      if (i < 7) nextRound(ev, t * 10 + i);
    }
    const max = Math.max(...Object.values(K.mxPartnerCounts(K.mxRounds(ev))));
    assert.ok(max <= 4, `tapahtuma ${t}: sama pari ${max} kertaa`);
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

test('aloitustaso: americanossa tasoa ei käytetä, mexicanossa ilman tasoja ei lähtöarvoa', () => {
  const lv = { Aino: 9, Eetu: 7, Helmi: 5, Onni: 3 };
  const ev = build('americano', 4, {}, { startLevels: lv });
  assert.equal(ev.startLevels, undefined);
  assert.equal(ev.useSeedPrior, false);
  assert.equal(K.seedPriorOf(Object.assign({}, ev, { startLevels: K.encodeMap(lv), useSeedPrior: true })), null, 'myös vanhassa americanossa');
  assert.deepEqual(plain(K.startLevelMap(build('mexicano', 8, { courts: 2 }))), {});
});

test('sijoitus: voittoprosentti, sitten piste-eron keskiarvo; tasoa ei käytetä', () => {
  const ev = build('mexicano', 9, { courts: 2 });
  playRound(ev, (m, c) => (c === 0 ? [11, 2] : [5, 11]));
  const rows = K.mxStandings(ev);
  assert.equal(rows.length, 9);
  assert.equal(rows[0].rating, undefined);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (a.ranked !== b.ranked) { assert.ok(a.ranked); continue; }
    assert.ok(a.winRate > b.winRate || (a.winRate === b.winRate && a.avgPointDiff >= b.avgPointDiff), `${a.name} ennen ${b.name}`);
  }
  assert.equal(rows[0].pointsFor, 11);
  assert.equal(rows[0].avgPointDiff, 9);
  assert.equal(rows[0].place, 1);
  assert.equal(rows[1].place, 1, 'sama voittoprosentti ja piste-ero -> jaettu sija');
  assert.equal(rows[2].place, 3);
  const sat = rows.find(x => x.sitOuts === 1);
  assert.equal(sat.ranked, false, 'tauolla ollut (0 peliä) listan lopussa');
  assert.equal(sat.place, null);
  assert.equal(rows[8], sat);
});

test('sijoitus: 7–0 pelaaja on ensimmäinen aloitustasosta riippumatta', () => {
  const lv = {}; NAMES(8).forEach((p, i) => { lv[p] = 10 - i; });
  const ev = build('mexicano', 8, { courts: 2 }, { startLevels: lv });
  const hero = NAMES(8)[7];
  for (let i = 0; i < 7; i++) {
    playRound(ev, (m) => (m.t1.includes(hero) ? [21, 15] : m.t2.includes(hero) ? [15, 21] : [21, 19]));
    if (i < 6) nextRound(ev, i + 1);
  }
  const rows = K.mxStandings(ev);
  assert.equal(rows[0].name, hero);
});

test('sijoitus: vähän pelannut pelaaja listan lopussa (alle puolet eniten pelanneen peleistä)', () => {
  const ev = build('mexicano', 9, { courts: 2 });
  playRound(ev, (m) => (m.t1.includes(ev.games[0].matches[0].t1[0]) ? [21, 3] : [11, 9]));
  const early = ev.games[0].matches[0].t1[0];
  ev.inactive = K.encodeMap({ [early]: true });
  for (let i = 1; i < 4; i++) { nextRound(ev, i); playRound(ev, () => [11, 9]); }
  const rows = K.mxStandings(ev);
  const row = rows.find(x => x.name === early);
  assert.equal(row.played, 1);
  assert.equal(row.ranked, false);
  assert.equal(row.inactive, true);
  assert.ok(rows.indexOf(row) >= rows.filter(x => x.ranked).length);
});

test('tulos: 0–0 estetty, pisteytystapa yhteensä / voittoon tarkistetaan', () => {
  const free = build('mexicano', 8, { courts: 2 });
  assert.equal(K.mxSettings(free).pointsMode, 'free');
  assert.throws(() => K.mxResultValue(free, { team1Score: 0, team2Score: 0 }), /0–0/);
  assert.equal(K.mxResultValue(free, { team1Score: 7, team2Score: 7, by: ' Aino ' }).by, 'Aino');
  const tot = build('americano', 8, { pointsMode: 'total', winningScore: 24 });
  assert.equal(K.mxSettings(tot).pointsMode, 'total');
  assert.equal(K.mxTargetLabel(tot), 'Pelataan yhteensä 24 pistettä');
  assert.throws(() => K.mxResultValue(tot, { team1Score: 13, team2Score: 10 }), /yhteensä 24/);
  assert.equal(K.mxResultValue(tot, { team1Score: 12, team2Score: 12 }).team1Score, 12);
  const to = build('mexicano', 8, { courts: 2, pointsMode: 'to', winningScore: 21 });
  assert.throws(() => K.mxResultValue(to, { team1Score: 15, team2Score: 12 }), /vähintään 21/);
  assert.throws(() => K.mxResultValue(to, { team1Score: 21, team2Score: 21 }), /tasapeliä/);
  assert.deepEqual(plain(K.mxResultCheck(to, 21, 17)), {});
  assert.deepEqual(plain(K.mxResultCheck(to, 23, 21)), {});
  assert.match(K.mxResultCheck(to, 30, 2).warn, /kahden pisteen/);
  assert.match(K.mxSettingsError('kunkku', 8, { courts: 2, pointsMode: 'total', winningScore: 24 }, SCH), /voittaja/);
  assert.match(K.mxSettingsError('mexicano', 8, { courts: 2, pointsMode: 'to' }, SCH), /pistemäärä/);
  // vanha tapahtuma, jossa winningScore ilman pointsModea: vapaa
  assert.equal(K.mxSettings({ settings: { winningScore: 21 } }).pointsMode, 'free');
});

test('kunkku: ei tasapeliä, kunkut = viimeisimmän kenttä 1 -pelin voittajat', () => {
  const ev = build('kunkku', 8, { courts: 2, scoring: 'win' });
  assert.throws(() => K.mxResultValue(ev, { winner: 0 }), /voittaja/);
  const pts = build('kunkku', 8, { courts: 2 });
  assert.throws(() => K.mxResultValue(pts, { team1Score: 9, team2Score: 9 }), /voittaja/);
  assert.equal(K.mxKunkkuChampions(ev), null);
  playRound(ev, () => [1, 0]);
  assert.deepEqual(plain(K.mxKunkkuChampions(ev)), { round: 0, names: plain(ev.games[0].matches[0].t1) });
});

test('ohitettu kenttä: ei tulosta, kierros valmis, ei vaikuta sijoitukseen', () => {
  const ev = build('mexicano', 8, { courts: 2 });
  ev.results = { 0: { 0: { team1Score: 21, team2Score: 10, timestamp: 'x' } } };
  assert.ok(!K.mxRoundComplete(ev, 0));
  ev.games[0].skipped = { 1: true };
  assert.ok(K.mxRoundComplete(ev, 0));
  assert.equal(K.mxGames(ev).length, 1);
  assert.deepEqual(plain(K.mxRounds(ev)[0].skipped), [1]);
  ev.results[0][1] = { team1Score: 21, team2Score: 3, timestamp: 'x', by: 'Leo' };
  assert.equal(K.mxResult(ev, 0, 1), null, 'ohitus voittaa tuloksen');
  assert.equal(K.mxResultInfo(ev, 0, 1).by, 'Leo');
  nextRound(ev);
  assert.deepEqual(K.mxIncompleteRounds(ev), []);
  delete ev.games[0].skipped; delete ev.results[0][1];
  assert.deepEqual(K.mxIncompleteRounds(ev), [0]);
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
  const u = K.mxNextRoundUpdate(ev, { rng: rng(2), schedules: SCH, now: NOW });
  assert.deepEqual(Object.keys(u.update).sort(), ['engine', 'games/1', 'roundStartedAt']);
  assert.equal(u.update['games/1'].startedAt, NOW);
  assert.equal(u.update.roundStartedAt, NOW);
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

// ---------- 5.5.0: paikkojen vaihto Pelaajat-näkymässä ----------
function applyUpdate(ev, upd) {
  for (const [p, v] of Object.entries(upd)) {
    const keys = p.split('/'); let o = ev;
    keys.slice(0, -1).forEach(k => { o = o[k]; });
    o[keys[keys.length - 1]] = v;
  }
}
test('mxSwapUpdate: mexicano vaihtaa parin ja tauolla olevan, lukitsee tuloksellisen kentän', () => {
  const ev = plain(build('mexicano', 9, { courts: 2 }));
  const round = K.mxRounds(ev)[0];
  const [a, b] = round.matches[0].t1, [c] = round.matches[0].t2, sit = round.sitOuts[0];
  let u = K.mxSwapUpdate(ev, b, c);
  assert.ok(!u.error, u.error);
  applyUpdate(ev, u.update);
  let r0 = K.mxRounds(ev)[0];
  assert.deepEqual(r0.matches[0].t1, [a, c]);
  assert.equal(r0.matches[0].t2[0], b);
  u = K.mxSwapUpdate(ev, a, sit);
  assert.ok(!u.error, u.error);
  applyUpdate(ev, u.update);
  r0 = K.mxRounds(ev)[0];
  assert.deepEqual(r0.sitOuts, [a]);
  assert.equal(r0.matches[0].t1[0], sit);
  // tulos kentälle 1 lukitsee sen
  ev.results = { 0: { 0: { team1Score: 5, team2Score: 3, timestamp: 'x' } } };
  assert.match(K.mxSwapUpdate(ev, sit, r0.matches[1].t1[0]).error, /Kentän 1/);
  assert.ok(!K.mxSwapUpdate(ev, r0.matches[1].t1[0], a).error);
  assert.match(K.mxSwapUpdate(ev, a, a).error, /kaksi eri/);
});
test('mxSwapUpdate: americanossa ei vaihdeta, kunkussa vaihto kentältä toiselle', () => {
  const am = plain(build('americano', 8));
  const ra = K.mxRounds(am)[0];
  assert.match(K.mxSwapUpdate(am, ra.matches[0].t1[0], ra.matches[1].t1[0]).error, /Amerissa/);
  const ku = plain(build('kunkku', 8, { courts: 2 }));
  const rk = K.mxRounds(ku)[0];
  const x = rk.matches[0].t1[0], y = rk.matches[1].t2[1];
  const u = K.mxSwapUpdate(ku, x, y);
  assert.ok(!u.error);
  applyUpdate(ku, u.update);
  const r2 = K.mxRounds(ku)[0];
  assert.equal(r2.matches[0].t1[0], y);
  assert.equal(r2.matches[1].t2[1], x);
  assert.deepEqual(players(r2).slice().sort(), players(rk).slice().sort());
});

test('pelimuotojen näyttönimet ja luontilomakkeen järjestys (5.19.0), tyyppitunnisteet ennallaan', () => {
  assert.deepEqual(K.EVENT_TYPES, ['americano', 'mexicano', 'kunkku', 'parisarja', 'kisa']);
  assert.deepEqual(K.EVENT_TYPES.map(t => K.EVENT_TYPE_LABELS[t]), ['Ameri', 'Mexi', 'King', 'Parit', '3-erää']);
  assert.equal(K.eventType({}), 'kisa');
  assert.equal(K.eventType({ type: 'kunkku' }), 'kunkku');
});
