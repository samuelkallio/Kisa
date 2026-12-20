// Ranking-laskennan testit. Ajo: node --test tests/
// Lataa ranking-core.js:n RANKING-LOGIC-lohkon (ja vertailua varten kisa-core.js:n PURE-LOGIC-lohkon) ilman build-vaihetta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function block(file, start, end) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const a = src.indexOf(start), b = src.indexOf(end);
  if (a < 0 || b < 0) throw new Error(`${file}: merkkejä ${start}/${end} ei löytynyt`);
  return src.slice(a, b);
}
const R = vm.runInNewContext(block('ranking-core.js', '// ==== RANKING-LOGIC-START', '// ==== RANKING-LOGIC-END') +
  ';({ rkCompute, rkApply, rkParams, rkLabel, rkSuggest, rkAliasKey, rkParseGames, rkParseLevels, rkParsePlacement, rkFromKisaEvent, rkFromMexiEvent, rkTableRows, rkMergeImports, rkImportPids, rkDuprMap, rkMuToDupr, rkParseDupr, rkCopyList, rkEventPlaces, rkSourceLabel, rkLevelsForNames, rkMatchNames })', {});
const K = vm.runInNewContext('const LOCAL_LATENCY = 0;' + block('kisa-core.js', '// ==== PURE-LOGIC-START', '// ==== PURE-LOGIC-END') +
  ';({ computeRatings, computeInitialCourts, computeOverallStandings, buildMxEvent, mxNextRoundUpdate, mxResultValue, mxStandings, encodeMap })', {});
const { AMERICANO_SCHEDULES } = require('../americano.js');

function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function kisaEvent(names, seed, createdAt = '2026-11-01T16:00:00Z') {
  const r = rng(seed);
  const courts = K.computeInitialCourts(names);
  const rounds = [0, 1, 2].map(i => ({ roundIndex: i, results: {} }));
  courts.forEach(c => c.rounds.forEach((p, i) => { rounds[i].results[c.courtIndex] = { team1Score: Math.floor(r() * 22), team2Score: Math.floor(r() * 22), timestamp: 'x' }; }));
  return { playerCode: 'ABCDE', name: 'Testi', createdAt, seedByCourt: true, playerNames: names, courts, rounds, previousCycles: [] };
}
// vm-kontekstin taulukoilla on eri prototyyppi, joten vertailu JSON-muodossa
const same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const reg = (...names) => Object.fromEntries(names.map((n, i) => ['p' + i, { name: n }]));

test('Kisa-tuonti uusilla pelaajilla antaa saman tason kuin Kisan tapahtumataso', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
  const ev = kisaEvent(names, 7);
  const kr = K.computeRatings(ev);
  const imp = Object.assign(R.rkFromKisaEvent(ev), { id: 'i1', source: 'kisa' });
  const st = { players: {} };
  R.rkApply(st, imp, Object.assign(R.rkParams({}), { lambdaNew: 0.5 }));
  names.forEach(n => assert.ok(Math.abs(kr[n] - st.players[n].mu) < 1e-6, n));
});

test('Nimien kohdistus: alias, sama nimi, lyhenne ja epäselvä', () => {
  const players = reg('Jukka Holopainen', 'Anna Virtanen', 'Mikko Mäki', 'Mikko Mattila');
  assert.equal(R.rkSuggest('JukkaH', players, {}).pid, 'p0');
  assert.equal(R.rkSuggest('Jukka', players, {}).pid, 'p0');
  assert.equal(R.rkSuggest('J. Holopainen', players, {}).pid, 'p0');
  assert.equal(R.rkSuggest('holopainen', players, {}).pid, 'p0');
  assert.equal(R.rkSuggest('anna virtanen', players, {}).how, 'exact');
  const amb = R.rkSuggest('Mikko', players, {});
  assert.equal(amb.pid, null); assert.equal(amb.how, 'ambiguous'); same([...amb.candidates].sort(), ['p2', 'p3']);
  const al = R.rkSuggest('Mikko', players, { [R.rkAliasKey('mikko')]: 'p3' });
  assert.equal(al.pid, 'p3'); assert.equal(al.how, 'alias');
  assert.equal(R.rkSuggest('Kalle', players, {}).pid, null);
});

test('CSV-jäsennys: nelin- ja kaksinpeli, otsikko, virheet', () => {
  const g = R.rkParseGames('p1;p2;p3;p4;s1;s2\nA;B;C;D;21;15\nA,C,21-18\nA\tB\tC\tD\t10\t21');
  same(g.errors, []);
  assert.equal(g.games.length, 3);
  same(g.games[1], { t1: ['A'], t2: ['C'], a: 21, b: 18 });
  assert.ok(R.rkParseGames('A;B;C;21;15').errors.length);
  const l = R.rkParseLevels('Anna; 1043\n2; Mikko; 987');
  same(l.levels, [{ name: 'Anna', value: 1043 }, { name: 'Mikko', value: 987 }]);
  const p = R.rkParsePlacement('Anna\nMikko\nJukka');
  same(p.places.map(x => x.place), [1, 2, 3]);
  assert.ok(R.rkParsePlacement('1;Anna\nMikko').errors.length);
});

function gamesImport(id, date, games) { return { id, date, name: id, source: 'games', games: games.map(([t1, t2, a, b]) => ({ t1, t2, a, b })) }; }

test('Uusi pelaaja suhteutetaan rankattuihin: vahvoja voittava nousee heidän yläpuolelleen', () => {
  const P = R.rkParams({});
  const st = { players: {} };
  const g1 = [];
  for (let i = 0; i < 6; i++) { g1.push([['s1', 's2'], ['w1', 'w2'], 21, 8]); g1.push([['s1', 'w1'], ['s2', 'w2'], 21, 15]); }
  R.rkApply(st, gamesImport('i1', '2026-01-05', g1), P);
  assert.ok(st.players.s1.mu > st.players.w1.mu);
  const g2 = [];
  for (let i = 0; i < 4; i++) { g2.push([['n', 'w1'], ['s1', 's2'], 21, 14]); g2.push([['n', 'w2'], ['s1', 'w1'], 21, 13]); }
  R.rkApply(st, gamesImport('i2', '2026-01-12', g2), P);
  assert.ok(st.players.n.mu > st.players.s1.mu, 'uusi pelaaja voitti vahvimmat');
});

test('Tauko pienentää varmuutta, joten seuraava tapahtuma liikuttaa enemmän', () => {
  const P = R.rkParams({});
  const base = [];
  for (let i = 0; i < 8; i++) base.push([['a', 'b'], ['c', 'd'], 15, 15]);
  const run = (gapDate) => {
    const st = { players: {} };
    ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02'].forEach((d, w) => R.rkApply(st, gamesImport('w' + w, d, base), P));
    const before = st.players.a.mu;
    R.rkApply(st, gamesImport('x', gapDate, [[['a', 'b'], ['c', 'd'], 21, 5]]), P);
    return st.players.a.mu - before;
  };
  assert.ok(run('2026-12-01') > run('2026-02-09'));
});

test('Lopputasot siirretään asteikolle rankattujen avulla', () => {
  const P = R.rkParams({});
  const st = { players: {} };
  const g = [];
  for (let i = 0; i < 8; i++) { g.push([['a', 'b'], ['c', 'd'], 21, 10]); g.push([['a', 'c'], ['b', 'd'], 18, 15]); }
  R.rkApply(st, gamesImport('i1', '2026-03-01', g), P);
  const muA = st.players.a.mu, muD = st.players.d.mu;
  // Tapahtumassa kaikki 50 pistettä "liian korkealla": korjaus poistaa sen, uusi pelaaja asettuu suhteessa
  const lv = { a: 1000 + 100 * muA + 50, d: 1000 + 100 * muD + 50, n: 1000 + 100 * muA + 50 };
  const res = R.rkApply(st, { id: 'i2', date: '2026-03-08', name: 'x', source: 'levels', scale: 'kisa', levels: lv }, P);
  assert.ok(Math.abs(st.players.n.mu - muA) < 1e-9, 'uusi samalle tasolle kuin a');
  assert.ok(Math.abs(st.players.a.mu - muA) < 1e-9 && Math.abs(st.players.d.mu - muD) < 1e-9, 'rankatut eivät muutu');
  assert.equal(res.ranked, 2);
});

test('Sijoitustuonti järjestää pelaajat sijoituksen mukaan', () => {
  const st = { players: {} };
  R.rkApply(st, { id: 'i1', date: '2026-04-01', name: 'x', source: 'placement', places: { a: 1, b: 2, c: 3, d: 4 } }, R.rkParams({}));
  assert.ok(st.players.a.mu > st.players.b.mu && st.players.b.mu > st.players.c.mu && st.players.c.mu > st.players.d.mu);
  assert.equal(st.players.a.games, 0);
});

test('Uudelleenlaskenta käyttää päivämääräjärjestystä, ei tuontijärjestystä', () => {
  const g = [[['a', 'b'], ['c', 'd'], 21, 12], [['a', 'c'], ['b', 'd'], 21, 19]];
  const players = reg('A', 'B', 'C', 'D');
  const map = { p0: 'a', p1: 'b', p2: 'c', p3: 'd' };
  const registry = Object.fromEntries(Object.entries(map).map(([k, v]) => [v, players[k]]));
  const i1 = gamesImport('x1', '2026-05-01', g), i2 = gamesImport('x2', '2026-05-08', g.map(([t1, t2, a, b]) => [t2, t1, a, b]));
  const r1 = R.rkCompute({ players: registry, imports: { x1: i1, x2: i2 } });
  const r2 = R.rkCompute({ players: registry, imports: { x2: Object.assign({}, i2, { importedAt: '1' }), x1: Object.assign({}, i1, { importedAt: '2' }) } });
  ['a', 'b', 'c', 'd'].forEach(p => assert.ok(Math.abs(r1.players[p].mu - r2.players[p].mu) < 1e-12));
  const rows = R.rkTableRows(r1, registry, '2026-05-10');
  assert.equal(rows.length, 4); assert.equal(rows[0].rank, 1);
  assert.ok(R.rkTableRows(r1, registry, '2027-05-10').length === 0, 'passiiviset piilossa oletuksena');
});

test('Pelaajien yhdistäminen korvaa tunnisteen ja estää päällekkäisyyden', () => {
  const imports = { i1: gamesImport('i1', '2026-01-01', [[['a', 'b'], ['c', 'd'], 21, 10]]), i2: gamesImport('i2', '2026-01-08', [[['x', 'b'], ['c', 'd'], 21, 10]]) };
  imports.i2.names = { x: 'Jukka', b: 'B' };
  const m = R.rkMergeImports(imports, 'x', 'a');
  same(Object.keys(m.imports), ['i2']);
  same([...m.imports.i2.games[0].t1], ['a', 'b']);
  assert.equal(m.imports.i2.names.a, 'Jukka');
  assert.ok(R.rkMergeImports(imports, 'b', 'a').error);
});

test('Tapahtuman sija ja päivän muutos: järjestys seuraa päivää', () => {
  const registry = { a: { name: 'A' }, b: { name: 'B' }, c: { name: 'C' }, d: { name: 'D' } };
  const i1 = gamesImport('x1', '2026-05-01', [[['a', 'b'], ['c', 'd'], 21, 10]]);
  const i2 = gamesImport('x2', '2026-05-08', [[['a', 'c'], ['b', 'd'], 10, 21]]);
  const r = R.rkCompute({ players: registry, imports: { x1: i1, x2: i2 } });
  same(r.imports.map(i => i.id), ['x1', 'x2']);
  assert.equal(r.results.x1.total, 4);
  const ranks = Object.values(r.results.x1.rank).sort();
  same(ranks, [1, 2, 3, 4]);
  assert.equal(r.players.a.history[0].rank, r.results.x1.rank.a);
  // x2:n päivä siirretään ennen x1:tä -> järjestys vaihtuu
  const r2 = R.rkCompute({ players: registry, imports: { x1: i1, x2: Object.assign({}, i2, { date: '2026-04-20' }) } });
  same(r2.imports.map(i => i.id), ['x2', 'x1']);
  assert.equal(r2.players.a.history[0].iid, 'x2');
});

test('DUPR: muunnos oletuskertoimella ja datasta sovitettuna', () => {
  const reg = {}, players = {};
  for (let i = 0; i < 10; i++) { const v = 3 + i * 0.2; reg['p' + i] = { name: 'P' + i, dupr: { doubles: v, reliability: 80 } }; players['p' + i] = { mu: 1.5 * (v - 4), lambda: 2 }; }
  const m = R.rkDuprMap(players, reg);
  assert.ok(m.fitted); assert.ok(Math.abs(m.b - 1.5) < 1e-9); assert.ok(Math.abs(m.d0 - 4) < 1e-9);
  Object.values(reg).forEach(r => { r.dupr.reliability = 30; });
  const m2 = R.rkDuprMap(players, reg);
  assert.ok(!m2.fitted); assert.equal(m2.b, 2.25);
  assert.ok(Math.abs(R.rkMuToDupr(0, m2) - (3.9 - 0 / 2.25)) < 0.5);
  assert.equal(R.rkDuprMap(players, {}), null);
});

test('DUPR uuden pelaajan lähtötasona, vain jos tiedossa tapahtuman päivänä', () => {
  const g = [];
  for (let i = 0; i < 6; i++) { g.push([['a', 'b'], ['c', 'd'], 21, 12]); g.push([['a', 'c'], ['b', 'd'], 21, 18]); }
  const g2 = [[['a', 'n'], ['b', 'c'], 15, 15]];
  const base = { a: { name: 'A', dupr: { doubles: 4.2, reliability: 80, date: '2026-01-01' } }, b: { name: 'B', dupr: { doubles: 3.8, reliability: 80, date: '2026-01-01' } }, c: { name: 'C' }, d: { name: 'D' } };
  const run = (nDupr) => R.rkCompute({ players: Object.assign({}, base, { n: Object.assign({ name: 'N' }, nDupr ? { dupr: nDupr } : {}) }),
    imports: { i1: gamesImport('i1', '2026-02-01', g), i2: gamesImport('i2', '2026-02-08', g2) } }).results.i2.prior.n;
  const hi = run({ doubles: 5.0, reliability: 90, date: '2026-02-01' }), lo = run({ doubles: 3.0, reliability: 90, date: '2026-02-01' });
  assert.ok(hi - lo > 3, 'DUPR-ero 2,0 näkyy lähtötasossa (≈ 4,5 yksikköä)');
  const late = run({ doubles: 5.0, reliability: 90, date: '2026-03-01' }), none = run(null);
  assert.ok(Math.abs(late - none) < 1e-12, 'myöhemmin syötetty DUPR ei muuta historiaa');
});

test('DUPR-luvut tekstinä', () => {
  const r = R.rkParseDupr('Jukka Holopainen; 3,845; 72\nAnna; 3.5\nMikko; 9.5');
  same(r.rows, [{ name: 'Jukka Holopainen', doubles: 3.845, reliability: 72 }, { name: 'Anna', doubles: 3.5, reliability: 0 }]);
  assert.equal(r.errors.length, 1);
});

test('DUPR tapahtumana syöttöpäivänä: vaikuttaa rankattuun pelaajaan ja luo pelaajan ilman pelejä', () => {
  const g = [];
  for (let i = 0; i < 6; i++) { g.push([['a', 'b'], ['c', 'd'], 21, 12]); g.push([['a', 'c'], ['b', 'd'], 21, 18]); }
  const base = { a: { name: 'A', dupr: { doubles: 4.2, reliability: 80, date: '2026-01-01' } }, b: { name: 'B', dupr: { doubles: 3.8, reliability: 80, date: '2026-01-01' } }, c: { name: 'C' }, d: { name: 'D' } };
  const imports = { i1: gamesImport('i1', '2026-02-01', g) };
  const ref = R.rkCompute({ players: base, imports });
  // c saa korkean DUPRin tapahtuman jälkeen: taso nousee, historiaan tulee DUPR-rivi, tapahtumamäärä ei muutu
  const withC = R.rkCompute({ players: Object.assign({}, base, { c: { name: 'C', dupr: { doubles: 5.5, reliability: 100, date: '2026-03-01' } } }), imports });
  assert.ok(withC.players.c.mu > ref.players.c.mu + 0.3);
  const h = withC.players.c.history;
  assert.equal(h[h.length - 1].iid, 'dupr:c'); assert.equal(h[h.length - 1].date, '2026-03-01');
  assert.equal(withC.players.c.events, 1); assert.equal(withC.players.c.lastPlay, '2026-02-01');
  // luotettavuus 0 % ei muuta tasoa
  const rel0 = R.rkCompute({ players: Object.assign({}, base, { c: { name: 'C', dupr: { doubles: 5.5, reliability: 0, date: '2026-03-01' } } }), imports });
  assert.ok(Math.abs(rel0.players.c.mu - ref.players.c.mu) < 1e-12);
  // uusi pelaaja pelkällä DUPRilla saa tason muunnoksesta, mutta ei vaikuta muunnokseen
  const withN = R.rkCompute({ players: Object.assign({}, base, { n: { name: 'N', dupr: { doubles: 4.2, reliability: 90, date: '2026-03-01' } } }), imports });
  assert.equal(withN.players.n.events, 0);
  assert.ok(Math.abs(withN.players.n.mu - withN.duprMap.b * (4.2 - withN.duprMap.d0)) < 1e-9);
  same(withN.duprMap, JSON.parse(JSON.stringify(ref.duprMap)));
  const rows = R.rkTableRows(withN, withN.P.reg, '2026-03-02', { eventless: true });
  assert.equal(rows.find(r => r.pid === 'n').last, null);
});

test('Pelaaja ilman tapahtumia (vain DUPR) ei ole rankinglistassa eikä vie sijaa, mutta löytyy erillisestä listasta ja pariehdotukselle', () => {
  const g = [];
  for (let i = 0; i < 6; i++) { g.push([['a', 'b'], ['c', 'd'], 21, 12]); g.push([['a', 'c'], ['b', 'd'], 21, 18]); }
  const players = { a: { name: 'A', dupr: { doubles: 4.2, reliability: 80, date: '2026-01-01' } }, b: { name: 'B', dupr: { doubles: 3.8, reliability: 80, date: '2026-01-01' } }, c: { name: 'C' }, d: { name: 'D' },
    n: { name: 'Niko Nieminen', dupr: { doubles: 6.5, reliability: 90, date: '2026-03-01' } }, e: { name: 'Eero Ei-tasoa' } };
  const ranking = { players, aliases: { nikke: 'n' }, imports: { i1: gamesImport('i1', '2026-02-01', g), i2: gamesImport('i2', '2026-03-05', g) } };
  const comp = R.rkCompute(ranking);
  assert.equal(comp.players.n.events, 0);
  const rows = R.rkTableRows(comp, players, '2026-03-06');
  same(rows.map(r => r.pid).sort(), ['a', 'b', 'c', 'd']);
  same(rows.map(r => r.rank), [1, 2, 3, 4]);
  const only = R.rkTableRows(comp, players, '2026-03-06', { onlyEventless: true });
  same(only.map(r => r.pid), ['n']); assert.equal(only[0].rank, null); assert.equal(only[0].eventless, true);
  const withAll = R.rkTableRows(comp, players, '2026-03-06', { eventless: true });
  same(withAll.map(r => r.pid).slice(-1), ['n'], 'ilman tapahtumia viimeisenä, vaikka taso on korkein');
  // Tapahtumien ranking-sijat eivät laske pelkän DUPRin pelaajaa
  assert.equal(comp.results.i2.total, 4);
  assert.ok(comp.players.n.mu > Math.max(...['a', 'b', 'c', 'd'].map(p => comp.players[p].mu)));
  same(Object.values(comp.results.i2.rank).sort(), [1, 2, 3, 4]);
  // Kisan pariehdotus löytää yhä nimimerkillä ja nimellä
  const lv = R.rkLevelsForNames(ranking, ['nikke', 'Niko Nieminen', 'Eero Ei-tasoa'], comp);
  assert.equal(lv.found.nikke.pid, 'n'); assert.equal(lv.levels.nikke, R.rkLabel(comp.players.n.mu));
  assert.equal(lv.found['Niko Nieminen'].pid, 'n');
  same(lv.missing, ['Eero Ei-tasoa']);
});

test('Kopiolista: nimimerkki tai etunimi ja taso, samat nimet erotetaan', () => {
  const reg = {
    a: { name: 'Jukka Holopainen', nick: 'Hoppe', nicks: { jukkah: 'JukkaH', hoppe: 'Hoppe' } },
    f: { name: 'Pekka Puu', nicks: { pp: 'PP' } },
    b: { name: 'Anna Virtanen' },
    c: { name: 'Jukka Mäki' },
    d: { name: 'Jukka Mänty' },
    e: { name: 'Madonna' }
  };
  const rows = [{ pid: 'a', label: 1120 }, { pid: 'b', label: 1040 }, { pid: 'c', label: 1001 }, { pid: 'd', label: 990 }, { pid: 'e', label: 950 }];
  assert.equal(R.rkCopyList(rows, reg), 'Hoppe;1120\nAnna;1040\nJukka Mäki;1001\nJukka Mänty;990\nMadonna;950');
  assert.equal(R.rkCopyList([{ pid: 'c', label: 1001 }, { pid: 'b', label: 1040 }, { pid: 'f', label: 900 }], reg), 'Jukka;1001\nAnna;1040\nPekka;900');
  reg.d.name = 'Jukka Nieminen';
  assert.equal(R.rkCopyList(rows.slice(2, 4), reg), 'Jukka M;1001\nJukka N;990');
});

// ---------- Mexi-tuonti ----------
function mexiEvent(scoringMode, matches, extra = {}) {
  return { createdAt: Date.parse('2026-11-20T17:00:00Z'), state: Object.assign({
    players: ['Anna', 'Bea', 'Cia', 'Dan', 'Eki'].map(name => ({ name, active: true })),
    scoringMode, winningScore: 0, courts: 1,
    rounds: [{ sitOuts: [4], matches }], currentRound: null }, extra) };
}

test('Mexi: pisteillä pelatut erät tuodaan pisteinä, keskeneräiset ohitetaan', () => {
  const ev = mexiEvent('score', [{ p1: [0, 1], p2: [2, 3], winner: 0, score1: 21, score2: 14 }],
    { currentRound: { sitOuts: [0], matches: [{ p1: [1, 4], p2: [2, 3], winner: 2, score1: 15, score2: 15 }, { p1: [0, 4], p2: [1, 2], winner: null, score1: null, score2: null }] } });
  const k = R.rkFromMexiEvent(ev, 'ABCDE');
  same(k.games, [{ t1: ['Anna', 'Bea'], t2: ['Cia', 'Dan'], a: 21, b: 14 }, { t1: ['Bea', 'Eki'], t2: ['Cia', 'Dan'], a: 15, b: 15 }]);
  assert.equal(k.name, 'Mexi ABCDE');
  assert.equal(k.date, '2026-11-20');
});

test('Mexi: voitto-tilan erät merkitään wo:ksi ja tasapeli 1–1', () => {
  const ev = mexiEvent('win', [
    { p1: [0, 1], p2: [2, 3], winner: 1, score1: 0, score2: 1 },
    { p1: [0, 2], p2: [1, 3], winner: 2, score1: 1, score2: 1 }]);
  same(R.rkFromMexiEvent(ev, 'X').games, [
    { t1: ['Anna', 'Bea'], t2: ['Cia', 'Dan'], a: 0, b: 1, wo: true },
    { t1: ['Anna', 'Cia'], t2: ['Bea', 'Dan'], a: 1, b: 1, wo: true }]);
});

test('Mexi: saman nimen toinen esiintymä erotetaan numerolla', () => {
  const ev = mexiEvent('win', [{ p1: [0, 1], p2: [2, 3], winner: 0 }]);
  ev.state.players[1].name = 'anna';
  same(R.rkFromMexiEvent(ev, 'X').games[0].t1, ['Anna', 'anna (2)']);
});

test('wo-erä liikuttaa tasoa kuin pistesuhde 0,6 eikä kuin 1–0', () => {
  const P = R.rkParams({});
  const run = g => { const st = { players: {} }; R.rkApply(st, { id: 'i', source: 'mexi', date: '2026-11-20', games: [g] }, P); return st.players.a.mu - st.players.c.mu; };
  const base = { t1: ['a', 'b'], t2: ['c', 'd'] };
  const wo = run(Object.assign({ a: 1, b: 0, wo: true }, base));
  const pts = run(Object.assign({ a: 6, b: 4 }, base));
  const crush = run(Object.assign({ a: 1, b: 0 }, base));
  assert.ok(Math.abs(wo - pts) < 1e-9, `${wo} vs ${pts}`);
  assert.ok(crush > wo * 2);
});

test('Sija tapahtumassa: Kisa-tuonti vastaa Kisan loppusijoitusta, ei ranking-sijaa', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
  const ev = kisaEvent(names, 11);
  const kisaOrder = K.computeOverallStandings(ev).map(r => r.name);
  const imp = Object.assign(R.rkFromKisaEvent(ev), { id: 'i1', source: 'kisa' });
  const ep = R.rkEventPlaces(imp, R.rkParams({}));
  assert.equal(ep.total, names.length);
  same(names.slice().sort((a, b) => ep.place[a] - ep.place[b]), JSON.parse(JSON.stringify(kisaOrder)));
  // Aiempi tapahtuma muuttaa ranking-sijoja, mutta ei tämän tapahtuman sijoja
  const ev0 = kisaEvent(names, 3, '2026-10-01T16:00:00Z');
  const ranking = { players: Object.fromEntries(names.map(n => [n, { name: n }])), imports: {
    i0: Object.assign(R.rkFromKisaEvent(ev0), { source: 'kisa' }), i1: Object.assign(R.rkFromKisaEvent(ev), { source: 'kisa' }) } };
  const comp = R.rkCompute(ranking);
  same(comp.results.i1.place, JSON.parse(JSON.stringify(ep.place)));
  assert.equal(comp.results.i1.placeTotal, names.length);
  const h = comp.players.A.history.find(x => x.iid === 'i1');
  assert.equal(h.place, ep.place.A);
});

test('Sija tapahtumassa: sijoitus- ja tasotuonti, tasasijat', () => {
  const P = R.rkParams({});
  const pl = R.rkEventPlaces({ source: 'placement', places: { a: 2, b: 1, c: 2, d: 4 } }, P);
  same(pl.place, { b: 1, a: 2, c: 2, d: 4 }); assert.equal(pl.total, 4);
  const lv = R.rkEventPlaces({ source: 'levels', levels: { a: 1100, b: 1250, c: 1100 } }, P);
  same(lv.place, { b: 1, a: 2, c: 2 });
  const gm = R.rkEventPlaces({ source: 'games', games: [{ t1: ['a', 'b'], t2: ['c', 'd'], a: 21, b: 10 }] }, P);
  assert.equal(gm.place.a, 1); assert.equal(gm.place.b, 1); assert.equal(gm.place.c, 3); assert.equal(gm.place.d, 3);
});


// Kisan americano-, mexicano- ja kunkku-tapahtuma: rakennetaan kisa-core.js:llä ja pelataan kierroksia
function mxEvent(type, scoring, rounds, seed, extra = {}) {
  const r = rng(seed);
  const names = ['Aino', 'Eetu', 'Helmi', 'Onni', 'Venla', 'Leo', 'Siiri', 'Elias', 'Lumi'];
  const ev = K.buildMxEvent(Object.assign({ type, playerCode: 'MX1234', name: 'Testi ' + type, playerNames: names,
    settings: { courts: 2, scoring, winningScore: 21 }, now: Date.parse('2026-12-04T15:00:00Z'), rng: r, schedules: AMERICANO_SCHEDULES }, extra));
  for (let k = 0; k < rounds; k++) {
    ev.results[k] = {};
    ev.games[k].matches.forEach((m, c) => {
      let a = Math.floor(r() * 22), b = Math.floor(r() * 22);
      if (a + b === 0 || (type === 'kunkku' && a === b)) a = b + 1; // 0–0 ei ole tulos, kunkussa ei tasapeliä
      ev.results[k][c] = K.mxResultValue(ev, scoring === 'win' ? { winner: a > b ? 1 : a < b ? 2 : 0, timestamp: 'x' } : { team1Score: a, team2Score: b, timestamp: 'x' });
    });
    if (k < rounds - 1) { const u = K.mxNextRoundUpdate(ev, { rng: r, schedules: AMERICANO_SCHEDULES }).update; ev.games.push(u['games/' + (k + 1)]); ev.engine = u.engine; }
  }
  return JSON.parse(JSON.stringify(ev));
}

for (const type of ['americano', 'mexicano', 'kunkku']) {
  test(`Kisa-tuonti (${type}): erät, pelimuoto ja sama taso kuin tapahtumassa`, () => {
    const ev = mxEvent(type, 'points', 3, 5);
    const k = R.rkFromKisaEvent(ev);
    assert.equal(k.format, type);
    assert.equal(k.name, 'Testi ' + type);
    assert.equal(k.date, '2026-12-04');
    assert.equal(k.games.length, 3 * 2);
    assert.ok(k.games.every(g => !g.wo && g.t1.length === 2 && g.t2.length === 2));
    same(k.starts, {});
    const kr = K.computeRatings(ev);
    const st = { players: {} };
    // Ilman lähtötasoja tapahtuman taso lasketaan ilman aloitustasoa (lambda 0,02): sama uusille pelaajille rankingissa
    R.rkApply(st, Object.assign(k, { id: 'i1', source: 'kisa' }), Object.assign(R.rkParams({}), { lambdaNew: 0.02 }));
    Object.keys(st.players).forEach(n => assert.ok(Math.abs(kr[n] - st.players[n].mu) < 1e-3, `${n}: ${kr[n]} vs ${st.players[n].mu}`));
  });
}

test('Kisa-tuonti: sija tapahtumassa vastaa peli.html:n sijoitusta', () => {
  const ev = mxEvent('mexicano', 'points', 4, 9);
  const imp = Object.assign(R.rkFromKisaEvent(ev), { id: 'i1', source: 'kisa' });
  const ep = R.rkEventPlaces(imp, R.rkParams({}));
  const order = K.mxStandings(ev).map(r => r.name);
  same(order.slice().sort((a, b) => ep.place[a] - ep.place[b]), JSON.parse(JSON.stringify(order)));
});

test('Kisa-tuonti: pelkkä voittaja -erät wo:ksi, kirjaamattomat, ohitetut ja 0–0 ohitetaan', () => {
  const ev = mxEvent('kunkku', 'win', 2, 3);
  delete ev.results[1][0];
  const k = R.rkFromKisaEvent(ev);
  assert.equal(k.games.length, 3);
  const ev2 = mxEvent('mexicano', 'points', 2, 3);
  ev2.games[0].skipped = { 1: true };
  ev2.results[1][0] = { team1Score: 0, team2Score: 0, timestamp: 'x' };
  assert.equal(R.rkFromKisaEvent(ev2).games.length, 2);
  assert.ok(k.games.every(g => g.wo === true && [0, 1].includes(g.a) && [0, 1].includes(g.b)));
});

test('Kisa-tuonti: lähtötasoista aloitusjärjestys (suurin taso = 1), koodatut nimet puretaan', () => {
  const ev = mxEvent('mexicano', 'points', 1, 2, { startLevels: { Aino: 9, Eetu: 9, Helmi: 7, Onni: 5 } });
  ev.playerNames[0] = 'A.ino'; ev.startLevels = K.encodeMap({ 'A.ino': 9, Eetu: 9, Helmi: 7, Onni: 5 });
  same(R.rkFromKisaEvent(ev).starts, { 'A.ino': 1, Eetu: 1, Helmi: 2, Onni: 3 });
});

test('Kisa-tuonti: tuonnin lähde näyttää pelimuodon', () => {
  assert.equal(R.rkSourceLabel({ source: 'kisa', format: 'mexicano' }), 'Amexi · Mexi');
  assert.equal(R.rkSourceLabel({ source: 'kisa', format: 'kisa' }), 'Amexi · 3-erää');
  assert.equal(R.rkSourceLabel({ source: 'kisa' }), 'Amexi');
  assert.equal(R.rkSourceLabel({ source: 'mexi' }), 'Mexi');
  assert.equal(R.rkFromKisaEvent(kisaEvent(['A', 'B', 'C', 'D', 'E'], 1)).format, 'kisa');
});

test('rkLevelsForNames: nimimerkki, sama nimi ja yksiselitteinen lyhyt nimi; muuten puuttuva', () => {
  const ranking = {
    players: { p1: { name: 'Jukka Holopainen', nick: 'JukkaH' }, p2: { name: 'Jukka Virtanen' }, p3: { name: 'Maija Mäki' }, p4: { name: 'Tiina Talo' }, p5: { name: 'Uusi Pelaaja' } },
    aliases: { [R.rkAliasKey('JukkaH')]: 'p1', [R.rkAliasKey('Mäkkäri')]: 'p3' },
    imports: { i1: { name: 'T', date: '2026-11-01', source: 'games', games: [{ t1: ['p1', 'p2'], t2: ['p3', 'p4'], a: 21, b: 15 }] } }
  };
  const r = R.rkLevelsForNames(ranking, ['jukkah', 'Mäkkäri', 'Tiina Talo', 'Tiina', 'Jukka', 'Uusi Pelaaja', 'Kalle']);
  same(Object.keys(r.levels), ['jukkah', 'Mäkkäri', 'Tiina Talo', 'Tiina', 'Jukka']);
  same(r.missing, ['Uusi Pelaaja', 'Kalle']);
  assert.equal(r.found.Jukka.pid, 'p2'); // p1:n lyhyt nimi on päänimimerkki JukkaH, joten Jukka on yksiselitteinen
  assert.equal(r.found.jukkah.how, 'alias');
  assert.equal(r.found['Tiina Talo'].how, 'exact');
  assert.equal(r.found.Tiina.how, 'short');
  assert.ok(r.levels.jukkah > r.levels['Mäkkäri']);
});

test('rkMatchNames: ehdokkaat ja peruste, useampi etunimiosuma ei valitse ketään', () => {
  const ranking = {
    players: { p1: { name: 'Jukka Holopainen', nick: 'JukkaH', nicks: { [R.rkAliasKey('JukkaH')]: 'JukkaH' } }, p2: { name: 'Jukka Virtanen' }, p3: { name: 'Maija Mäki' }, p4: { name: 'Tiina Talo' }, p5: { name: 'Ei Tasoa' } },
    aliases: { [R.rkAliasKey('JukkaH')]: 'p1', [R.rkAliasKey('Mäkkäri')]: 'p3' },
    imports: { i1: { name: 'T', date: '2026-11-01', source: 'games', games: [{ t1: ['p1', 'p2'], t2: ['p3', 'p4'], a: 21, b: 15 }] } }
  };
  const m = R.rkMatchNames(ranking, ['jukkah', 'Jukka H', 'Jukka', 'Mäkkäri', 'Tiina', 'Tiina Talo', 'Ei Tasoa', 'Kalle']);
  same(m.players.map(p => p.name), ['Jukka Holopainen', 'Jukka Virtanen', 'Maija Mäki', 'Tiina Talo']); // vain tasolliset
  same(m.players[0].nicks, ['JukkaH']);
  assert.equal(m.byName.jukkah.pick, 'p1'); assert.equal(m.byName.jukkah.how, 'alias');
  assert.equal(m.byName['Jukka H'].pick, 'p1'); // välilyönti ei estä nimimerkin osumaa
  assert.equal(m.byName.Jukka.pick, null); assert.equal(m.byName.Jukka.how, 'many');
  same(m.byName.Jukka.cands.map(c => c.pid).sort(), ['p1', 'p2']);
  assert.equal(m.byName['Mäkkäri'].pick, 'p3');
  assert.equal(m.byName.Tiina.pick, 'p4'); assert.equal(m.byName.Tiina.how, 'short');
  assert.equal(m.byName['Tiina Talo'].how, 'exact');
  assert.equal(m.byName['Ei Tasoa'].how, 'none');
  assert.equal(m.byName.Kalle.pick, null); same(m.byName.Kalle.cands, []);
  assert.equal(m.players.find(p => p.pid === 'p1').level, R.rkLevelsForNames(ranking, ['jukkah']).levels.jukkah);
});
