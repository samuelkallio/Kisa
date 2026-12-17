// Parisarjan (kiinteät parit, sarjat miehet / seka / naiset) testit: kisa-core.js PURE-LOGIC. Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');

const K = loadLogic();
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NOW = Date.parse('2026-12-10T15:00:00Z');
const MEN = ['Kalle', 'Ville', 'Pekka', 'Jussi', 'Matti', 'Antti', 'Timo', 'Eero', 'Lauri'];
const WOMEN = ['Maija', 'Tiina', 'Anna', 'Liisa', 'Sari', 'Hanna', 'Kaisa', 'Noora', 'Elina'];

// m miestä ja w naista: miesparit ja naisparit peräkkäin (pariton jäljelle jäänyt saa parin ensimmäisen kanssa),
// sekaparit mies i + nainen i. rich: lisäksi toinen sekapari mies i + nainen i+1 (useita pareja, jotta kentät täyttyvät).
function setup(m, w, rich) {
  const men = MEN.slice(0, m), women = WOMEN.slice(0, w);
  const genders = {}; men.forEach(n => { genders[n] = 'M'; }); women.forEach(n => { genders[n] = 'N'; });
  const pairs = [];
  const same = (list) => { for (let i = 0; i + 1 < list.length; i += 2) pairs.push([list[i], list[i + 1]]); if (list.length % 2 && list.length > 2) pairs.push([list[list.length - 1], list[0]]); };
  same(men); same(women);
  for (let i = 0; i < Math.min(m, w); i++) pairs.push([men[i], women[i]]);
  if (rich) for (let i = 0; i < Math.max(m, w); i++) { const p = [men[i % m], women[(i + 1) % w]]; if (!pairs.some(q => q[0] === p[0] && q[1] === p[1])) pairs.push(p); }
  return { names: men.concat(women), genders, pairs };
}
// Parisarja luodaan ilman kierroksia (5.12.0): järjestäjä aloittaa ensimmäisen kierroksen, kun parit ovat valmiit
function startPx(ev, R) {
  assert.ok(K.pxNotStarted(ev));
  const res = K.mxNextRound(ev, { rng: R });
  assert.ok(!res.error, res.error);
  ev.games = [res.round]; ev.engine = res.engine;
  return ev;
}
function build(m, w, courts = 3, seed = 7, extra = {}, rich = false) {
  const s = setup(m, w, rich), R = rng(seed);
  return startPx(K.buildMxEvent(Object.assign({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: s.names, genders: s.genders, pairs: s.pairs, settings: { courts, scoring: 'points' }, now: NOW, rng: R }, extra)), R);
}
function playRound(ev, score = (m, c) => [11, 5 + c]) {
  const rounds = K.mxRounds(ev), r = rounds.length - 1;
  ev.results = ev.results || {};
  ev.results[r] = {};
  rounds[r].matches.forEach((m, c) => { const [a, b] = score(m, c); ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' }; });
}
function nextRound(ev, seed = 3) {
  const res = K.mxNextRound(ev, { rng: rng(seed) });
  assert.ok(!res.error, res.error);
  ev.games = (ev.games || []).concat([res.round]);
  return res.round;
}
function checkRound(ev, round) {
  const g = K.pxGenders(ev), seen = new Set(), pairs = K.pxPairs(ev), cross = K.pxCross(ev);
  // Saman sarjan tilassa enintään yksi sarjojen välinen ottelu (5.12.0), ja vain kun pelaavia miehiä on pariton määrä
  if (!cross) {
    const nA = round.matches.filter(m => m.series === 'A').length;
    const men = round.matches.flatMap(m => m.t1.concat(m.t2)).filter(p => g[p] === 'M').length;
    assert.equal(nA, men % 2, `sarjojen välisiä otteluita ${nA}, pelaavia miehiä ${men}`);
  }
  round.matches.forEach(m => {
    m.t1.concat(m.t2).forEach(p => { assert.ok(!seen.has(p), `${p} pelaa kahdesti`); seen.add(p); });
    if (!cross && m.series === 'A') assert.notEqual(K.pxSeriesOf(g[m.t1[0]], g[m.t1[1]]), K.pxSeriesOf(g[m.t2[0]], g[m.t2[1]]), 'sarjojen välinen ottelu');
    [[m.p1, m.t1], [m.p2, m.t2]].forEach(([id, t]) => {
      if (m.series !== 'A') assert.equal(K.pxSeriesOf(g[t[0]], g[t[1]]), m.series, `${t} sarjassa ${m.series}`);
      if (id) { const p = pairs.find(x => x.id === id); assert.deepEqual([p.a, p.b], t); }
      else assert.ok(!pairs.some(p => p.to == null && ((p.a === t[0] && p.b === t[1]) || (p.a === t[1] && p.b === t[0]))), `${t}: kiinteä pari ilman id:tä`);
    });
  });
  round.sitOuts.forEach(p => assert.ok(!seen.has(p), `${p} sekä tauolla että pelissä`));
  assert.equal(seen.size + round.sitOuts.length, K.mxActiveNames(ev).length, 'jokainen aktiivinen pelaa tai on tauolla');
}
// Pelatut pelit pelaajittain
function gamesOf(ev) {
  const games = {};
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(x => x.t1.concat(x.t2).forEach(p => { games[p] = (games[p] || 0) + 1; })));
  return games;
}

test('pxParseCreate: parit, sukupuoli kerran per pelaaja, virheet', () => {
  const r = K.pxParseCreate('Kalle;M + Ville;M\nKalle + Maija;N\nMaija + Tiina;n\nPekka;mies');
  assert.equal(r.error, null);
  assert.deepEqual(r.names, ['Kalle', 'Ville', 'Maija', 'Tiina', 'Pekka']);
  assert.deepEqual(r.genders, { Kalle: 'M', Ville: 'M', Maija: 'N', Tiina: 'N', Pekka: 'M' });
  assert.deepEqual(r.pairs, [['Kalle', 'Ville'], ['Kalle', 'Maija'], ['Maija', 'Tiina']]);
  assert.match(K.pxParseCreate('Kalle + Ville;M').error, /Kalle;M/);
  assert.match(K.pxParseCreate('Kalle;M\nKalle;N').error, /kahdesti eri tavalla/);
  assert.match(K.pxParseCreate('Kalle;M + Kalle').error, /itsensä/);
  assert.match(K.pxParseCreate('Kalle;M + Ville;M\nVille + Kalle').error, /kahdesti/);
  assert.match(K.pxParseCreate('Kalle;X').error, /M \(mies\)/);
  assert.match(K.pxParseCreate('A;M + B;M + C;M').error, /kaksi pelaajaa/);
});

test('pxParseCreate ilman pakollista sukupuolta + pxMergeGenders (5.22.0 sukupuolivaihe)', () => {
  const r = K.pxParseCreate('Kalle + Ville\nKalle + Maija;N\nPekka;1250', { requireGender: false });
  assert.equal(r.error, null);
  assert.deepEqual(r.names, ['Kalle', 'Ville', 'Maija', 'Pekka']);
  assert.deepEqual(r.genders, { Maija: 'N' });
  assert.deepEqual(r.levels, { Pekka: 1250 });
  assert.match(K.pxParseCreate('Kalle;M\nKalle;N', { requireGender: false }).error, /kahdesti eri tavalla/);
  // Aiemmat valinnat säilyvät listassa oleville, nimilistan ;M / ;N voittaa, poistetut nimet putoavat pois
  assert.deepEqual(K.pxMergeGenders(['Kalle', 'Ville', 'Maija'], { Kalle: 'M', Maija: 'M', Poistettu: 'N' }, { Maija: 'N' }),
    { Kalle: 'M', Maija: 'N' });
  assert.equal(K.pxBuildError(r.names, K.pxMergeGenders(r.names, { Kalle: 'M', Ville: 'M', Pekka: 'N' }, r.genders), r.pairs), null);
});

test('luonti: tallentaa sukupuolet ja parit, ensimmäinen kierros sarjoittain M, S, N', () => {
  const ev = build(6, 6);
  assert.equal(ev.type, 'parisarja');
  assert.equal(ev.useSeedPrior, false);
  assert.equal(ev.startLevels, undefined);
  assert.equal(Object.keys(ev.pairs).length, 3 + 3 + 6);
  const r0 = K.mxRounds(ev)[0];
  assert.equal(r0.matches.length, 3);
  checkRound(ev, r0);
  assert.equal(r0.sitOuts.length, 0, '6+6 pelaajaa: kaikki pelaavat');
  const order = r0.matches.map(m => K.PX_SERIES.indexOf(m.series));
  assert.deepEqual(order, order.slice().sort());
});

test('luonti: virheet ilman sukupuolta; kiinteitä pareja ei tarvita', () => {
  assert.throws(() => K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'M', C: 'M' }, pairs: [['A', 'B']], settings: {} }), /sukupuoli/);
  assert.throws(() => K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'N', C: 'N', D: 'N' }, pairs: [], settings: {} }), /vähintään 4/);
  const ev = startPx(K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'M', C: 'N', D: 'N' }, pairs: [['A', 'B'], ['C', 'D']], settings: { courts: 1 }, rng: rng(1) }), rng(1));
  const m = K.mxRounds(ev)[0].matches[0];
  assert.equal(m.series, 'S', 'A+B ja C+D eivät voi pelata keskenään: tilapäiset sekaparit');
  assert.equal(m.p1, null); assert.equal(m.p2, null);
});

test('simulaatio 12–15 pelaajaa: tauot kiertävät pelaaja kerrallaan, kentät täynnä, sarjat vaihtelevat', () => {
  const splits = [[6, 6], [7, 6], [6, 7], [8, 6], [7, 7], [8, 7], [9, 6], [9, 5], [5, 8], [4, 8], [7, 5]];
  for (const [m, w] of splits) {
    for (const rich of [false, true]) for (const seed of [1, 7, 42]) {
      const ev = build(m, w, 3, seed, {}, rich);
      checkRound(ev, K.mxRounds(ev)[0]);
      for (let r = 1; r < 10; r++) { playRound(ev); checkRound(ev, nextRound(ev, seed + r)); }
      const rounds = K.mxRounds(ev), tag = `${m}+${w}${rich ? ' rich' : ''} siemen ${seed}`;
      // 5.12.0: kentät aina täynnä (pariton miesten ja naisten määrä -> yksi sarjojen välinen ottelu)
      rounds.forEach((rd, i) => assert.equal(rd.matches.length, 3, `${tag} kierros ${i + 1}: kentät`));
      // Pelivuorot: kaikkien pelaajien kesken ero enintään 1 (tauot eivät kasaudu yhdelle sukupuolelle)
      const games = gamesOf(ev);
      const c = K.mxActiveNames(ev).map(p => games[p] || 0);
      assert.ok(Math.max(...c) - Math.min(...c) <= 1, `${tag}: pelivuorot ${c}`);
      const series = new Set(rounds.flatMap(rd => rd.matches.map(x => x.series)));
      if (m >= 2 && w >= 2) assert.ok(series.has('S'), `${tag}: sekapelejä pelattiin`);
      if (m >= 6) assert.ok(series.has('M'), `${tag}: miesten pelejä`);
      if (w >= 6) assert.ok(series.has('N'), `${tag}: naisten pelejä`);
    }
  }
});

test('9 miestä + 5 naista: eri sarjoja samalla kierroksella, seka mukana', () => {
  const ev = build(9, 5, 3, 3);
  for (let r = 1; r < 10; r++) { playRound(ev); checkRound(ev, nextRound(ev, r)); }
  const rounds = K.mxRounds(ev);
  rounds.forEach(rd => { assert.equal(rd.sitOuts.length, 2); assert.ok(new Set(rd.matches.map(x => x.series)).size >= 2, 'eri sarjoja samalla kierroksella'); });
  const cnt = { M: 0, S: 0, N: 0 }; rounds.forEach(rd => rd.matches.forEach(x => { cnt[x.series]++; }));
  assert.ok(cnt.S >= 5 && cnt.M >= 5 && cnt.N >= 2, JSON.stringify(cnt));
});

test('kiinteät parit: 6+6 ilman taukoja pelaavat aina kiinteinä pareina, sarjat yleensä samalla kierroksella', () => {
  const ev = build(6, 6, 3, 2);
  for (let r = 1; r < 9; r++) { playRound(ev); nextRound(ev, r); }
  let mixedRounds = 0;
  K.mxRounds(ev).forEach(rd => {
    rd.matches.forEach(x => assert.ok(x.p1 && x.p2, `${x.t1} – ${x.t2} kiinteinä`));
    if (new Set(rd.matches.map(x => x.series)).size >= 2) mixedRounds++;
  });
  // 6 sekaparia vs 3 + 3 miesten ja naisten paria: sekaparit saavat välillä oman kierroksen, jotta pelit pysyvät tasan
  assert.ok(mixedRounds >= 6, `eri sarjoja samalla kierroksella ${mixedRounds}/9`);
  const pg = {};
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => [m.p1, m.p2].forEach(id => { pg[id] = (pg[id] || 0) + 1; })));
  assert.ok(Math.max(...Object.values(pg)) - Math.min(...Object.values(pg)) <= 2, JSON.stringify(pg));
});

test('tauon aikana pari hajoaa: parin toinen pelaa parittoman kanssa', () => {
  const ev = build(7, 6, 3, 5);
  for (let r = 1; r < 8; r++) { playRound(ev); nextRound(ev, r); }
  let temp = 0;
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(x => { if (!x.p1) temp++; if (!x.p2) temp++; }));
  assert.ok(temp > 0, 'tilapäispareja');
});

test('vastustajat: 6+6 pelaajaa, miesten 3 paria kohtaavat kaikki ennen toistoa', () => {
  const ev = build(6, 6, 3, 5);
  for (let r = 1; r < 6; r++) { playRound(ev); nextRound(ev, 10 + r); }
  const men = K.mxRounds(ev).map(rd => rd.matches.find(x => x.series === 'M')).filter(Boolean).map(x => [x.p1, x.p2].sort().join('|'));
  // Kolme ensimmäistä miesten ottelua ovat kaikki eri vastakkainasetteluja
  assert.equal(new Set(men.slice(0, 3)).size, Math.min(3, men.length), men.join(', '));
});

test('pari kesken tapahtuman: pelaaja ilman paria pelaa tilapäisparina, uusi pari pelaa seuraavilla kierroksilla', () => {
  const ev = build(6, 6, 3, 9);
  ev.playerNames = ev.playerNames.concat(['Olli', 'Ritva']);
  ev.genders = Object.assign({}, ev.genders, { Olli: 'M', Ritva: 'N' });
  playRound(ev);
  let rd = nextRound(ev, 2);
  checkRound(ev, rd);
  assert.equal(rd.sitOuts.length, 2);
  assert.match(K.pxPairCheck(ev, 'Olli', 'Olli').error, /kaksi eri/);
  const u = K.pxPairUpdate(ev, 'Olli', 'Ritva');
  assert.equal(u.series, 'S');
  assert.deepEqual(u.update, { 'pairs/p13': { a: 'Olli', b: 'Ritva', from: 2 } });
  ev.pairs = Object.assign({}, ev.pairs, { p13: u.update['pairs/p13'] });
  assert.match(K.pxPairCheck(ev, 'Ritva', 'Olli').error, /jo pari/);
  for (let r = 0; r < 4; r++) { playRound(ev); rd = nextRound(ev, 4 + r); checkRound(ev, rd); }
  assert.ok(K.mxRounds(ev).slice(2).some(x => x.matches.some(m => m.p1 === 'p13' || m.p2 === 'p13')), 'uusi pari pelaa');
});

test('parin poisto: pelannut pari lopettaa (tulokset säilyvät), pelaamaton poistetaan kokonaan, palautus jatkaa', () => {
  const ev = build(6, 6, 3, 11);
  const r0 = K.mxRounds(ev)[0];
  const playedId = r0.matches[0].p1;
  playRound(ev);
  const rm = K.pxRemovePairUpdate(ev, playedId);
  assert.deepEqual(rm.update, { [`pairs/${playedId}/to`]: 1 });
  ev.pairs[playedId] = Object.assign({}, ev.pairs[playedId], { to: 1 });
  const rd = nextRound(ev, 6);
  assert.ok(!rd.matches.some(x => x.p1 === playedId || x.p2 === playedId));
  const st = K.pxStandings(ev);
  const row = st[r0.matches[0].series].find(x => x.id === playedId);
  assert.equal(row.played, 1); assert.equal(row.inactive, true);
  const p = K.pxPairs(ev).find(x => x.id === playedId);
  const back = K.pxPairUpdate(ev, p.b, p.a);
  assert.equal(back.restored, true);
  assert.deepEqual(back.update, { [`pairs/${playedId}/to`]: null });
  // Pelaamaton pari
  const fresh = K.pxPairUpdate(ev, 'Ville', 'Anna');
  assert.ok(!fresh.error, fresh.error);
  ev.pairs = Object.assign({}, ev.pairs, { [fresh.id]: fresh.update['pairs/' + fresh.id] });
  assert.deepEqual(K.pxRemovePairUpdate(ev, fresh.id).update, { ['pairs/' + fresh.id]: null });
});

test('sijoitus sarjoittain: voitto-%, piste-ero, tauot ja vähimmäispelimäärä', () => {
  const ev = build(6, 6, 3, 13);
  for (let r = 1; r < 6; r++) { playRound(ev, (m) => (m.t1.includes('Kalle') ? [11, 3] : [4, 11])); nextRound(ev, r); }
  playRound(ev, (m) => (m.t1.includes('Kalle') ? [11, 3] : [4, 11]));
  const st = K.pxStandings(ev);
  assert.deepEqual(Object.keys(st), ['M', 'S', 'N']);
  ['M', 'S', 'N'].forEach(sr => {
    const rows = st[sr];
    assert.ok(rows.length > 0);
    rows.forEach(x => assert.equal(x.series, sr));
    for (let i = 1; i < rows.length; i++) if (rows[i].ranked && rows[i - 1].ranked) assert.ok(rows[i - 1].winRate >= rows[i].winRate - 1e-9);
    const played = K.mxRounds(ev).reduce((n, rd) => n + rd.matches.filter(x => x.series === sr).length * 2, 0);
    assert.equal(rows.reduce((n, x) => n + x.played, 0), played, `${sr}: pelit`);
    rows.forEach(x => assert.equal(x.played + x.sitOuts, K.mxRounds(ev).length, `${x.name}: pelit + tauot = kierrokset`));
  });
  assert.equal(st.M[0].name.includes('Kalle'), true);
});

test('nimen vaihto päivittää sukupuolen, parit ja ottelut; paikkojen vaihto estetty', () => {
  const ev = build(6, 6);
  const f = K.renamePlayerFields(ev, 'Kalle', 'Kaarle');
  assert.equal(K.decodeMap(f.genders).Kaarle, 'M');
  assert.equal(K.decodeMap(f.genders).Kalle, undefined);
  assert.ok(Object.values(f.pairs).some(p => p.a === 'Kaarle'));
  assert.ok(!JSON.stringify(f.pairs).includes('"Kalle"'));
  assert.match(K.mxSwapCheck(ev, 'Ville').error, /kiinteät/);
  assert.equal(K.mxUsesLevels(ev), false);
});

test('kierroksen vaihto ja kierrosilmoitus: sarja näkyy kentän otsikossa', () => {
  const ev = build(6, 6);
  playRound(ev);
  const u = K.mxNextRoundUpdate(ev, { now: NOW + 60000, rng: rng(2) });
  assert.ok(!u.error, u.error);
  assert.ok(u.update['games/1'].matches.every(x => x.series && x.p1 && x.p2));
  ev.games = ev.games.concat([u.update['games/1']]);
  const info = K.roundPopupInfo(ev, 'Kalle');
  assert.equal(info.overview[0].label, 'Kenttä 1');
  assert.match(info.overview[0].text, /^(Miehet|Seka|Naiset): /);
  assert.match(info.personal.headline, /· (Miehet|Seka|Naiset)/);
});

// ---------- Kaikki parit -tila (5.9.0, settings.pxCross) ----------
const crossBuild = (m, w, seed = 7, rich = true) => build(m, w, 3, seed, { settings: { courts: 3, scoring: 'points', pxCross: true } }, rich);
function checkCross(ev, round) {
  const seen = new Set(), pairs = K.pxPairs(ev);
  round.matches.forEach(m => {
    assert.equal(m.series, 'A');
    m.t1.concat(m.t2).forEach(p => { assert.ok(!seen.has(p), `${p} pelaa kahdesti`); seen.add(p); });
    [[m.p1, m.t1], [m.p2, m.t2]].forEach(([id, t]) => { if (id) { const p = pairs.find(x => x.id === id); assert.deepEqual([p.a, p.b], t); } });
  });
  round.sitOuts.forEach(p => assert.ok(!seen.has(p)));
  assert.equal(seen.size + round.sitOuts.length, K.mxActiveNames(ev).length);
}

test('kaikki parit: asetus tallentuu, 7+5 täyttää 3 kenttää, eri sarjojen parit vastakkain', () => {
  const ev = crossBuild(7, 5);
  assert.equal(ev.settings.pxCross, true);
  assert.equal(K.pxCross(ev), true);
  assert.equal(build(7, 5).settings.pxCross, undefined);
  let mixedMatches = 0;
  for (let i = 0; i < 12; i++) {
    const rd = K.mxRounds(ev)[i];
    assert.equal(rd.matches.length, 3, `kierros ${i + 1}: 3 kenttää`);
    checkCross(ev, rd);
    rd.matches.forEach(m => { if (K.pxMatchClass(ev, m) === 'A') mixedMatches++; });
    playRound(ev); nextRound(ev, 11 + i);
  }
  assert.ok(mixedMatches > 0, 'eri sarjojen pareja vastakkain');
  const g = Object.values(gamesOf(ev));
  assert.ok(Math.max(...g) - Math.min(...g) <= 1, 'pelivuorot tasan');
});

test('kaikki parit: kiinteän parin vastustajat jakautuvat tasaisesti sarjoittain', () => {
  // 3 miesparia, 6 sekaparia, 3 naisparia: jokainen pari kohtaa kaikkia sarjoja (ilman tasausta ero oli jopa 6)
  const ev = crossBuild(6, 6, 5, false);
  for (let i = 0; i < 11; i++) { playRound(ev); nextRound(ev, 21 + i); }
  const os = {};
  const g = K.pxGenders(ev);
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => [[m.p1, m.t2], [m.p2, m.t1]].forEach(([id, opp]) => {
    if (!id) return; const sr = K.pxSeriesOf(g[opp[0]], g[opp[1]]);
    os[id] = os[id] || { M: 0, S: 0, N: 0 }; os[id][sr]++;
  })));
  Object.entries(os).forEach(([id, c]) => {
    const v = Object.values(c);
    assert.ok(Math.max(...v) - Math.min(...v) <= 3, `${id}: vastustajat sarjoittain ${JSON.stringify(c)}`);
  });
});

test('kaikki parit: yksi yhteinen sijoitus, vastusten taso ratkaisee tasatilanteen, ottelun nimi', () => {
  const ev = crossBuild(6, 6, 9, false);
  for (let i = 0; i < 4; i++) { playRound(ev, () => [11, 7]); nextRound(ev, 31 + i); }
  playRound(ev, () => [11, 7]);
  const st = K.pxStandings(ev);
  assert.deepEqual(Object.keys(st), ['A']);
  assert.equal(st.A.length, K.pxPairs(ev).length);
  st.A.forEach(x => assert.ok(x.oppWinRate === null || (x.oppWinRate >= 0 && x.oppWinRate <= 1)));
  for (let i = 1; i < st.A.length; i++) {
    const a = st.A[i - 1], b = st.A[i];
    if (a.ranked && b.ranked && a.winRate === b.winRate && a.avgPointDiff === b.avgPointDiff)
      assert.ok((a.oppWinRate ?? -1) >= (b.oppWinRate ?? -1), 'tasatilanteessa vahvempia vastaan pelannut ensin');
  }
  // Saman sarjan tilassa sijoitus sarjoittain kuten ennen
  assert.deepEqual(Object.keys(K.pxStandings(build(6, 6))), ['M', 'S', 'N']);
  const m = { series: 'A', t1: ['Kalle', 'Ville'], t2: ['Kalle', 'Maija'] };
  const ev2 = crossBuild(6, 6);
  assert.equal(K.pxMatchLabel(ev2, m), 'Miehet – Seka');
  assert.equal(K.pxMatchLabel(ev2, { series: 'A', t1: ['Maija', 'Tiina'], t2: ['Anna', 'Liisa'] }), 'Naiset');
  assert.equal(K.pxMatchLabel(ev2, { series: 'S', t1: ['Kalle', 'Maija'], t2: ['Ville', 'Tiina'] }), 'Seka');
  const info = K.roundPopupInfo(ev2, 'Kalle');
  assert.ok(info.overview.every(o => /^(Miehet|Seka|Naiset)( – (Seka|Naiset))?: /.test(o.text)), JSON.stringify(info.overview));
});

test('kaikki parit: 15 pelaajaa, nopeus', () => {
  const ev = crossBuild(8, 7, 3);
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) { checkCross(ev, K.mxRounds(ev)[i]); playRound(ev); nextRound(ev, 41 + i); }
  assert.ok(Date.now() - t0 < 5000, `kesto ${Date.now() - t0} ms`);
});

// ---------- Toissijaiset parit pääsevät pelaamaan (5.10.0) ----------
// Samuelin tapahtuma 10.12.2026: 8 pelaajaa ilman taukoja, 4 erillistä paria + Samu + JukkaH ja Anne + Tiina.
// Ennen 5.10.0:aa toissijaiset parit eivät saaneet yhtään peliä, koska 4 kiinteää paria mahtui aina kentälle.
function samuelEvent(cross, seed = 4) {
  const g = { Tiina: 'N', Mikko: 'M', TiinaE: 'N', Samu: 'M', Essi: 'N', 'Könö': 'M', Anne: 'N', JukkaH: 'M' };
  const pairs = [['Tiina', 'Mikko'], ['TiinaE', 'Samu'], ['Essi', 'Könö'], ['Anne', 'JukkaH'], ['Samu', 'JukkaH'], ['Anne', 'Tiina']];
  const R = rng(seed);
  return startPx(K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: Object.keys(g), genders: g, pairs,
    settings: { courts: 3, scoring: 'points', pxCross: cross }, now: NOW, rng: R }), R);
}
const pairGames = (ev) => { const pg = {}; K.pxPairs(ev).forEach(p => { pg[p.id] = 0; }); K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => [m.p1, m.p2].forEach(id => { if (id) pg[id]++; }))); return pg; };

test('toissijaiset parit: kaikki parit pelaavat, pelimäärät lähellä toisiaan (kaikki parit ja saman sarjan tila)', () => {
  for (const cross of [true, false]) for (const seed of [1, 4, 9]) {
    const ev = samuelEvent(cross, seed);
    for (let r = 1; r < 9; r++) { playRound(ev); nextRound(ev, seed * 10 + r); }
    // Essi + Könö eivät ole muissa pareissa, joten he pelaavat aina yhdessä; muut 5 paria jakavat 6 pelaajaa
    const pg = pairGames(ev), v = Object.keys(pg).filter(id => id !== 'p3').map(id => pg[id]);
    assert.ok(Math.min(...v) >= 3, `${cross ? 'kaikki' : 'sarjat'} ${seed}: jokainen pari pelaa ${JSON.stringify(pg)}`);
    assert.ok(Math.max(...v) - Math.min(...v) <= 2, `${cross ? 'kaikki' : 'sarjat'} ${seed}: ${JSON.stringify(pg)}`);
    K.mxRounds(ev).forEach(rd => assert.equal(rd.matches.length, cross ? 2 : rd.matches.length));
  }
});

test('toissijaiset parit: 5 kierroksen jälkeen ilman pelejä olevat parit pelaavat heti seuraavalla kierroksella', () => {
  const ev = samuelEvent(true);
  // Pakotetaan Samuelin tilanne: 5 kierrosta pelkillä ensisijaisilla pareilla
  ev.games = [];
  for (let r = 0; r < 5; r++) ev.games.push({ sitOuts: [], matches: [
    { t1: ['Tiina', 'Mikko'], t2: ['TiinaE', 'Samu'], series: 'A', p1: 'p1', p2: 'p2' },
    { t1: ['Essi', 'Könö'], t2: ['Anne', 'JukkaH'], series: 'A', p1: 'p3', p2: 'p4' }] });
  ev.results = {};
  for (let r = 0; r < 5; r++) ev.results[r] = { 0: { team1Score: 11, team2Score: 7, timestamp: 'x' }, 1: { team1Score: 9, team2Score: 11, timestamp: 'x' } };
  const rd = nextRound(ev, 77);
  const ids = rd.matches.flatMap(m => [m.p1, m.p2]).filter(Boolean);
  assert.ok(ids.includes('p5') && ids.includes('p6'), JSON.stringify(rd.matches));
});

// ---------- Sijoitus kaikille pareille ja sarjoittain (5.11.0) ----------
test('sijoitus: jokainen pari, jolla on pelejä, saa sijan pelimäärästä riippumatta; Kaikki parit -tilassa myös sarjoittain', () => {
  const ev = samuelEvent(true);
  ev.games = [];
  for (let r = 0; r < 5; r++) ev.games.push({ sitOuts: [], matches: [
    { t1: ['Tiina', 'Mikko'], t2: ['TiinaE', 'Samu'], series: 'A', p1: 'p1', p2: 'p2' },
    { t1: ['Essi', 'Könö'], t2: ['Anne', 'JukkaH'], series: 'A', p1: 'p3', p2: 'p4' }] });
  ev.games.push({ sitOuts: [], matches: [
    { t1: ['Samu', 'JukkaH'], t2: ['Anne', 'Tiina'], series: 'A', p1: 'p5', p2: 'p6' },
    { t1: ['Essi', 'Könö'], t2: ['Mikko', 'TiinaE'], series: 'A', p1: 'p3' }] });
  ev.results = {};
  for (let r = 0; r < 6; r++) ev.results[r] = { 0: { team1Score: 11, team2Score: 7, timestamp: 'x' }, 1: { team1Score: 9, team2Score: 11, timestamp: 'x' } };
  const st = K.pxStandings(ev).A;
  assert.equal(st.length, 6);
  assert.ok(st.every(x => x.ranked && x.place >= 1), JSON.stringify(st.map(x => [x.name, x.played, x.place])));
  // Samu + JukkaH: 1 peli, 1 voitto (100 %) on kärjessä Tiina + Mikko -parin (5/5) kanssa, vaikka pelejä on vähemmän
  assert.ok(st.find(x => x.id === 'p5').place <= 2);
  const by = K.pxStandings(ev, { bySeries: true });
  assert.deepEqual(Object.keys(by), ['M', 'S', 'N']);
  assert.deepEqual(by.S.map(x => x.id).sort(), ['p1', 'p2', 'p3', 'p4'].sort());
  assert.deepEqual(by.M.map(x => x.id), ['p5']);
  assert.deepEqual(by.N.map(x => x.id), ['p6']);
  assert.ok(Object.values(by).every(rows => rows.every((x, i) => x.place <= i + 1)));
  // Saman sarjan tilassa bySeries ei muuta tulosta
  assert.deepEqual(Object.keys(K.pxStandings(build(6, 6), { bySeries: true })), ['M', 'S', 'N']);
});

// ---------- 5.12.0: aloitus ilman kierrosta, sarjojen välinen ottelu, parien pelimäärät, toistot ----------
test('aloitus: parisarja luodaan ilman kierrosta, parit muodostetaan ennen ensimmäistä kierrosta', () => {
  const g = { Kalle: 'M', Ville: 'M', Pekka: 'M', Jussi: 'M', Maija: 'N', Tiina: 'N', Anna: 'N', Liisa: 'N' };
  const ev = K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: Object.keys(g), genders: g, pairs: [['Kalle', 'Ville']], settings: { courts: 2 }, now: NOW, rng: rng(3) });
  assert.ok(K.pxNotStarted(ev));
  assert.deepEqual(ev.games, []);
  assert.deepEqual(K.roundState(ev), { index: 0, complete: false, startedAt: null });
  assert.deepEqual(K.pxStartSummary(ev), { counts: { M: 1, S: 0, N: 0 }, pairs: 1, unpaired: ['Pekka', 'Jussi', 'Maija', 'Tiina', 'Anna', 'Liisa'] });
  // Parit ennen aloitusta: alkavat kierroksesta 0, pelaamaton pari poistuu kokonaan
  const u = K.pxPairUpdate(ev, 'Maija', 'Tiina');
  assert.deepEqual(u.update, { 'pairs/p2': { a: 'Maija', b: 'Tiina', from: 0 } });
  ev.pairs.p2 = u.update['pairs/p2'];
  const u2 = K.pxPairUpdate(ev, 'Pekka', 'Anna');
  ev.pairs.p3 = u2.update['pairs/p3'];
  assert.deepEqual(K.pxRemovePairUpdate(ev, 'p3').update, { 'pairs/p3': null });
  delete ev.pairs.p3;
  assert.deepEqual(K.pxStartSummary(ev).counts, { M: 1, S: 0, N: 1 });
  const nu = K.mxNextRoundUpdate(ev, { rng: rng(5), now: NOW });
  assert.ok(!nu.error, nu.error);
  assert.ok(nu.update['games/0'].matches.length === 2 && nu.update.roundStartedAt === nu.update['games/0'].startedAt);
  ev.games = [nu.update['games/0']]; ev.engine = nu.update.engine;
  assert.ok(!K.pxNotStarted(ev));
  const ids = K.mxRounds(ev)[0].matches.flatMap(m => [m.p1, m.p2]).filter(Boolean).sort();
  assert.deepEqual(ids, ['p1', 'p2'], 'molemmat parit pelaavat heti');
});

test('saman sarjan tila: 7+5 käyttää kaikki kentät yhdellä sarjojen välisellä ottelulla, pelit tasan', () => {
  for (const seed of [1, 2, 3]) {
    const ev = build(7, 5, 3, seed);
    for (let r = 1; r < 17; r++) { playRound(ev); checkRound(ev, nextRound(ev, seed * 100 + r)); }
    const rounds = K.mxRounds(ev);
    rounds.forEach(rd => {
      assert.equal(rd.matches.length, 3);
      assert.equal(rd.sitOuts.length, 0);
      const a = rd.matches.filter(m => m.series === 'A');
      assert.equal(a.length, 1);
      assert.match(K.pxMatchLabel(ev, a[0]), / – /);
    });
    assert.equal(rounds[0].matches[2].series, 'A', 'sarjojen välinen ottelu viimeisenä');
    // 5.17.0: sarjojen välinen peli ei kuulu sarjan sijoitukseen, vain parin kaikkiin peleihin (allGames)
    // (viimeisellä kierroksella ei vielä tuloksia)
    const sum = (st) => Object.values(st).flat().reduce((s, x) => s + x.played, 0);
    const slots = (f) => rounds.slice(0, -1).reduce((s, rd) => s + rd.matches.filter(f).reduce((t, m) => t + (m.p1 ? 1 : 0) + (m.p2 ? 1 : 0), 0), 0);
    assert.equal(sum(K.pxStandings(ev, { allGames: true })), slots(() => true));
    assert.equal(sum(K.pxStandings(ev)), slots(m => m.series !== 'A'));
    assert.ok(slots(m => m.series === 'A') > 0);
  }
});

test('saman sarjan tila: pariton pelaajamäärä ei kasaa taukoja yhdelle sukupuolelle (7+6, 5+4)', () => {
  for (const [m, w, courts] of [[7, 6, 3], [5, 4, 2], [9, 5, 3]]) {
    const ev = build(m, w, courts, 4);
    for (let r = 1; r < 17; r++) { playRound(ev); checkRound(ev, nextRound(ev, r)); }
    const c = Object.values(gamesOf(ev));
    assert.ok(Math.max(...c) - Math.min(...c) <= 1, `${m}+${w}: ${c}`);
  }
});

test('parien pelimäärät: pari, jonka pelaajilla ei ole muita pareja, ei karkaa muiden edelle (9+5)', () => {
  for (const cross of [false, true]) for (const seed of [1, 2]) {
    const ev = build(9, 5, 3, seed, cross ? { settings: { courts: 3, scoring: 'points', pxCross: true } } : {});
    for (let r = 1; r < 17; r++) { playRound(ev); nextRound(ev, seed * 50 + r); }
    const v = Object.values(pairGames(ev));
    assert.ok(Math.max(...v) - Math.min(...v) <= 4, `${cross ? 'kaikki' : 'sarjat'} ${seed}: ${v}`);
  }
});

test('parien pelimäärät: 8 pelaajaa Kaikki parit, toissijaiset ja ensisijaiset parit lähellä toisiaan', () => {
  const g = { M1: 'M', M2: 'M', M3: 'M', M4: 'M', N1: 'N', N2: 'N', N3: 'N', N4: 'N' };
  const pairs = [['M1', 'N1'], ['M2', 'N2'], ['M3', 'N3'], ['M4', 'N4'], ['M1', 'M2'], ['N1', 'N2']];
  const R = rng(8);
  const ev = startPx(K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'T', playerNames: Object.keys(g), genders: g, pairs, settings: { courts: 2, scoring: 'points', pxCross: true }, now: NOW, rng: R }), R);
  for (let r = 1; r < 17; r++) { playRound(ev); nextRound(ev, r); }
  const v = Object.values(pairGames(ev));
  assert.ok(Math.max(...v) - Math.min(...v) <= 4, JSON.stringify(pairGames(ev)));
});

test('toistot: Kaikki parit -tilassa 9+5 jokainen pari kohtaa kaikki mahdolliset vastustajat ennen toistoa', () => {
  const ev = build(9, 5, 3, 6, { settings: { courts: 3, scoring: 'points', pxCross: true } });
  for (let r = 1; r < 17; r++) { playRound(ev); nextRound(ev, r); }
  const pairs = K.pxPairs(ev), met = {};
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => { if (m.p1 && m.p2) { [[m.p1, m.p2], [m.p2, m.p1]].forEach(([a, b]) => { met[a] = met[a] || {}; met[a][b] = (met[a][b] || 0) + 1; }); } }));
  pairs.forEach(p => {
    const poss = pairs.filter(o => o.id !== p.id && ![o.a, o.b].some(x => x === p.a || x === p.b)).map(o => o.id);
    const counts = poss.map(id => (met[p.id] || {})[id] || 0);
    if (Math.max(...counts) >= 2) assert.ok(Math.min(...counts) >= 1, `${p.a}+${p.b}: toisto ennen kuin kaikki kohdattu ${counts}`);
  });
});

// Pelaajan vaihto kesken tapahtuman (5.14.0, K1 ja K4): Maija loukkaantuu 6. kierroksen jälkeen, Anna muodostaa
// uudet parit Maijan parien (Tiina, Kalle) kanssa
function applyUpdate(ev, u) {
  Object.entries(u).forEach(([k, v]) => {
    const parts = k.split('/'); let o = ev;
    for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]]; }
    if (v === null) delete o[parts[parts.length - 1]]; else o[parts[parts.length - 1]] = v;
  });
}
function replaceMaija(ev) {
  ev.inactive = Object.assign({}, ev.inactive || {}, { [K.encKey('Maija')]: true });
  const ids = {};
  [['Tiina', 'Anna'], ['Kalle', 'Anna']].forEach(([a, b]) => { const u = K.pxPairUpdate(ev, a, b); assert.ok(!u.error, u.error); applyUpdate(ev, u.update); ids[a] = u.id; });
  return ids;
}

test('vaihto: korvaavat parit saavat merkinnän korvattavasta pelaajasta (K4)', () => {
  const ev = build(6, 6, 3, 4);
  for (let r = 1; r < 6; r++) { playRound(ev); nextRound(ev, r); }
  playRound(ev);
  // Pelaajan pari muodostettu kesken ilman korvausta: ei merkintää
  const plain = K.pxPairUpdate(ev, 'Ville', 'Liisa'); applyUpdate(ev, plain.update);
  const ids = replaceMaija(ev);
  nextRound(ev, 9); playRound(ev); nextRound(ev, 10);
  const rows = Object.values(K.pxStandings(ev)).flat(), byId = {};
  rows.forEach(x => { byId[x.id] = x; });
  const all = K.pxPairs(ev);
  assert.deepEqual(K.pxReplaces(ev, all.find(p => p.id === ids.Tiina)), ['Maija']);
  assert.deepEqual(K.pxReplaces(ev, all.find(p => p.id === ids.Kalle)), ['Maija']);
  assert.deepEqual(K.pxReplaces(ev, all.find(p => p.id === plain.id)), []);
  if (byId[ids.Tiina]) assert.deepEqual(byId[ids.Tiina].replaces, ['Maija']);
  // Alkuperäiset parit eivät ole korvaavia
  all.filter(p => p.from === 0).forEach(p => assert.deepEqual(K.pxReplaces(ev, p), []));
  // Lopetetun parin tilalle tullut pari on korvaava, vaikka pelaaja ei ole pois peleistä
  const ev2 = build(6, 6, 3, 5);
  for (let r = 1; r < 4; r++) { playRound(ev2); nextRound(ev2, r); }
  playRound(ev2);
  const p2 = K.pxPairs(ev2).find(p => p.a === 'Anna' && p.b === 'Liisa');
  applyUpdate(ev2, K.pxRemovePairUpdate(ev2, p2.id).update);
  const nu = K.pxPairUpdate(ev2, 'Anna', 'Sari'); applyUpdate(ev2, nu.update);
  assert.deepEqual(K.pxReplaces(ev2, K.pxPairs(ev2).find(p => p.id === nu.id)).sort(), ['Liisa']);
});

test('vaihto: kesken muodostettu pari ei vie pelejä korvaajan muilta pareilta (K1)', () => {
  let nNew = 0, sNew = 0, nOwn = 0, sOwn = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const ev = build(6, 6, 3, seed);
    for (let r = 1; r < 6; r++) { playRound(ev); nextRound(ev, seed * 100 + r); }
    playRound(ev);
    replaceMaija(ev);
    const from = K.mxRounds(ev).length;
    for (let r = 0; r < 8; r++) { nextRound(ev, seed * 100 + 50 + r); playRound(ev); }
    const pg = {};
    K.mxRounds(ev).forEach((rd, r) => { if (r >= from) rd.matches.forEach(m => [m.p1, m.p2].forEach(id => { if (id) pg[id] = (pg[id] || 0) + 1; })); });
    K.pxPairs(ev).filter(p => p.to == null && !K.decodeMap(ev.inactive)[p.a] && !K.decodeMap(ev.inactive)[p.b]).forEach(p => {
      if (p.from === from) { nNew++; sNew += pg[p.id] || 0; }
      else if ([p.a, p.b].some(x => x === 'Anna' || x === 'Tiina' || x === 'Kalle')) { nOwn++; sOwn += pg[p.id] || 0; }
    });
  }
  // Ennen 5.14.0: uudet parit ~2,5 peliä ja korvaajan omat parit ~1,0 peliä 8 kierroksessa
  assert.ok(sNew / nNew <= 2.1, `uudet parit ${(sNew / nNew).toFixed(2)}`);
  assert.ok(sOwn / nOwn >= 1.1, `korvaajan omat parit ${(sOwn / nOwn).toFixed(2)}`);
});

// ---------- Sarjoittaiset sijoitukset vain sarjan sisäisistä eristä (5.16.0) ----------
test('Kaikki parit: sarjoittainen sijoitus laskee vain sarjan sisäiset erät, yhteinen lista kaikki', () => {
  const ev = samuelEvent(true);
  // p1 Tiina+Mikko S, p2 TiinaE+Samu S, p3 Essi+Könö S, p4 Anne+JukkaH S, p5 Samu+JukkaH M, p6 Anne+Tiina N
  ev.games = [
    { sitOuts: [], matches: [
      { t1: ['Tiina', 'Mikko'], t2: ['TiinaE', 'Samu'], series: 'A', p1: 'p1', p2: 'p2' },
      { t1: ['Essi', 'Könö'], t2: ['Anne', 'JukkaH'], series: 'A', p1: 'p3', p2: 'p4' }] },
    { sitOuts: [], matches: [{ t1: ['Samu', 'JukkaH'], t2: ['Essi', 'Könö'], series: 'A', p1: 'p5', p2: 'p3' }] },
    { sitOuts: [], matches: [
      { t1: ['Tiina', 'Mikko'], t2: ['Anne', 'JukkaH'], series: 'A', p1: 'p1', p2: 'p4' },
      { t1: ['Anne', 'Tiina'], t2: ['Essi', 'TiinaE'], series: 'A', p1: 'p6' }] },
    { sitOuts: [], matches: [{ t1: ['Anne', 'Tiina'], t2: ['Essi', 'Könö'], series: 'A', p1: 'p6', p2: 'p3' }] }
  ];
  const sc = (a, b) => ({ team1Score: a, team2Score: b, timestamp: 'x' });
  ev.results = { 0: { 0: sc(11, 7), 1: sc(5, 11) }, 1: { 0: sc(11, 3) }, 2: { 0: sc(11, 9), 1: sc(11, 6) }, 3: { 0: sc(2, 11) } };
  const all = K.pxStandings(ev).A, by = K.pxStandings(ev, { bySeries: true });
  const row = (rows, id) => rows.find(x => x.id === id);
  // Yhteinen lista: kaikki erät (p3: sarjan sisäinen + kaksi sarjojen välistä)
  assert.equal(row(all, 'p3').played, 3);
  assert.equal(row(all, 'p5').played, 1);
  assert.equal(row(all, 'p6').played, 2);
  // Seka: vain S–S-erät
  assert.deepEqual(by.S.map(x => [x.id, x.played, x.wins]), [['p1', 2, 2], ['p4', 2, 1], ['p2', 1, 0], ['p3', 1, 0]]);
  assert.equal(row(by.S, 'p3').pointDiffSum, -6);
  // Miehet: Samu + JukkaH pelasi vain Seka-paria vastaan -> ei sarjan pelejä, ei sijaa
  assert.equal(by.M.length, 1);
  assert.equal(by.M[0].played, 0);
  assert.equal(by.M[0].ranked, false);
  // Naiset: tilapäinen naispari on sarjan sisäinen vastustaja, Seka-pari ei
  assert.deepEqual([by.N[0].played, by.N[0].wins], [1, 1]);
  // Vastusten taso vain sarjan sisäisistä eristä: tilapäisparilla ei muita pelejä -> null; yhteisessä listassa p3 mukana
  assert.equal(by.N[0].oppWinRate, null);
  assert.equal(row(all, 'p6').oppWinRate, 0);
  assert.equal(row(by.S, 'p1').oppWinRate, 1);
});

// ---------- Saman sarjan tila: sijoitus vain sarjan sisäisistä eristä (5.17.0) ----------
test('saman sarjan tila: sarjan sijoitus laskee vain sarjan sisäiset erät, allGames kaikki', () => {
  const ev = samuelEvent(false);
  // p1 Tiina+Mikko S, p2 TiinaE+Samu S, p3 Essi+Könö S, p4 Anne+JukkaH S, p5 Samu+JukkaH M, p6 Anne+Tiina N
  ev.games = [
    { sitOuts: [], matches: [
      { t1: ['Tiina', 'Mikko'], t2: ['TiinaE', 'Samu'], series: 'S', p1: 'p1', p2: 'p2' },
      { t1: ['Essi', 'Könö'], t2: ['Anne', 'JukkaH'], series: 'S', p1: 'p3', p2: 'p4' }] },
    { sitOuts: [], matches: [
      { t1: ['Samu', 'JukkaH'], t2: ['Essi', 'Könö'], series: 'A', p1: 'p5', p2: 'p3' },
      { t1: ['Anne', 'Tiina'], t2: ['Essi', 'TiinaE'], series: 'N', p1: 'p6' }] },
    { sitOuts: [], matches: [{ t1: ['Tiina', 'Mikko'], t2: ['Essi', 'Samu'], series: 'S', p1: 'p1' }] }
  ];
  const sc = (a, b) => ({ team1Score: a, team2Score: b, timestamp: 'x' });
  ev.results = { 0: { 0: sc(11, 7), 1: sc(5, 11) }, 1: { 0: sc(11, 3), 1: sc(11, 6) }, 2: { 0: sc(4, 11) } };
  const st = K.pxStandings(ev), all = K.pxStandings(ev, { allGames: true });
  const row = (rows, id) => rows.find(x => x.id === id);
  // Sarjojen välinen erä (Miehet – Seka) ei kuulu kummankaan sarjan sijoitukseen
  assert.equal(row(st.M, 'p5').played, 0);
  assert.equal(row(st.M, 'p5').ranked, false);
  assert.deepEqual([row(st.S, 'p3').played, row(st.S, 'p3').pointDiffSum], [1, -6]);
  assert.deepEqual([row(all.M, 'p5').played, row(all.S, 'p3').played], [1, 2]);
  // Tilapäinen saman sarjan joukkue on sarjan sisäinen vastustaja
  assert.deepEqual([row(st.N, 'p6').played, row(st.N, 'p6').wins], [1, 1]);
  assert.deepEqual([row(st.S, 'p1').played, row(st.S, 'p1').wins], [2, 1]);
  // Pelaajalista (mxStandings) laskee edelleen kaikki erät
  const pl = K.mxStandings(ev);
  assert.equal(pl.find(x => x.name === 'Samu').played, 3);
});
