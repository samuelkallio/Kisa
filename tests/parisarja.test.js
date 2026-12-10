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
function build(m, w, courts = 3, seed = 7, extra = {}, rich = false) {
  const s = setup(m, w, rich);
  return K.buildMxEvent(Object.assign({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: s.names, genders: s.genders, pairs: s.pairs, settings: { courts, scoring: 'points' }, now: NOW, rng: rng(seed) }, extra));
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
  const g = K.pxGenders(ev), seen = new Set(), pairs = K.pxPairs(ev);
  round.matches.forEach(m => {
    m.t1.concat(m.t2).forEach(p => { assert.ok(!seen.has(p), `${p} pelaa kahdesti`); seen.add(p); });
    const p1 = pairs.find(p => p.id === m.p1), p2 = pairs.find(p => p.id === m.p2);
    assert.deepEqual([p1.a, p1.b], m.t1); assert.deepEqual([p2.a, p2.b], m.t2);
    assert.equal(p1.series, m.series); assert.equal(p2.series, m.series);
    assert.equal(K.pxSeriesOf(g[m.t1[0]], g[m.t1[1]]), m.series);
  });
  round.sitOuts.forEach(p => assert.ok(!seen.has(p), `${p} sekä tauolla että pelissä`));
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

test('luonti: virheet ilman sukupuolta tai ilman mahdollista ottelua', () => {
  assert.throws(() => K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'M', C: 'M' }, pairs: [['A', 'B']], settings: {} }), /sukupuoli/);
  assert.throws(() => K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'M', C: 'N', D: 'N' }, pairs: [['A', 'B'], ['C', 'D']], settings: {} }), /ainakin yksi ottelu/);
  assert.throws(() => K.buildMxEvent({ type: 'parisarja', playerNames: ['A', 'B', 'C'], genders: { A: 'M', B: 'M', C: 'M' }, pairs: [['A', 'B'], ['B', 'C']], settings: {} }), /ainakin yksi ottelu/);
});

test('simulaatio 12–15 pelaajaa: ei tuplapelejä, kentät täynnä, tauot tasan, parien pelit tasaisesti', () => {
  const splits = [[6, 6], [7, 6], [6, 7], [8, 6], [7, 7], [8, 7], [9, 6], [5, 8], [4, 8]];
  for (const [m, w] of splits) {
    for (const seed of [1, 7, 42]) {
      const ev = build(m, w, 3, seed, {}, true);
      checkRound(ev, K.mxRounds(ev)[0]);
      for (let r = 1; r < 8; r++) { playRound(ev); checkRound(ev, nextRound(ev, seed + r)); }
      const rounds = K.mxRounds(ev);
      const n = m + w;
      rounds.forEach((rd, i) => assert.equal(rd.matches.length, 3, `${m}+${w} kierros ${i + 1}: kentät`));
      // Pelivuorot: jokainen kentät täyttävä kierros jättää n-12 tauolle, ja tauot kiertävät (ero enintään 1)
      const games = {}; rounds.forEach(rd => rd.matches.forEach(x => x.t1.concat(x.t2).forEach(p => { games[p] = (games[p] || 0) + 1; })));
      // Ero saman sukupuolen kesken (pariton miesmäärä pakottaa miehen tauolle joka kierros): tasaisilla määrillä enintään 1,
      // muuten enintään 2, koska kentät täytetään ensin ja kaikki parit eivät aina mahdu samaan kierrokseen.
      const strict = m === w;
      const g = K.pxGenders(ev);
      ['M', 'N'].forEach(sx => {
        const c = Object.keys(g).filter(p => g[p] === sx).map(p => games[p] || 0);
        assert.ok(Math.max(...c) - Math.min(...c) <= (strict ? 1 : 2), `${m}+${w} siemen ${seed} ${sx}: pelivuorot ${c}`);
      });
      const cnt = Object.keys(g).map(p => games[p] || 0);
      assert.equal(cnt.reduce((a, b) => a + b, 0), 8 * 12, `${m}+${w}: ${n} pelaajaa, 8 × 12 paikkaa`);
      // Parien pelit: vähiten pelanneella parilla on pelejä
      const pg = {}; rounds.forEach(rd => rd.matches.forEach(x => { pg[x.p1] = (pg[x.p1] || 0) + 1; pg[x.p2] = (pg[x.p2] || 0) + 1; }));
      const pcnt = K.pxPairs(ev).map(p => pg[p.id] || 0);
      // Pelaajien vuorot menevät parien edelle: pari, jonka molemmat pelaajat ovat aina kiinni toisissa pareissa
      // (esim. Kalle + Tiina, kun Timon ainoat parit ovat Kallen ja Tiinan kanssa), voi jäädä ilman peliä.
      assert.ok(pcnt.filter(x => x === 0).length <= (strict ? 0 : 2), `${m}+${w} siemen ${seed}: parien pelit (${pcnt})`);
      if (strict) assert.ok(Math.max(...pcnt) - Math.min(...pcnt) <= 2, `${m}+${w} siemen ${seed}: parien pelit (${pcnt})`);
    }
  }
});

test('niukat parit: kentät täyteen ensin, kukaan ei pelaa kahdesti', () => {
  for (const [m, w] of [[7, 6], [6, 7], [8, 7], [5, 8]]) {
    const ev = build(m, w, 3, 3);
    for (let r = 1; r < 8; r++) { playRound(ev); checkRound(ev, nextRound(ev, r)); }
    K.mxRounds(ev).forEach((rd, i) => assert.equal(rd.matches.length, 3, `${m}+${w} kierros ${i + 1}`));
  }
});

test('vastustajat: 6+6 pelaajaa, miesten 3 paria kohtaavat kaikki ennen toistoa', () => {
  const ev = build(6, 6, 3, 5);
  for (let r = 1; r < 6; r++) { playRound(ev); nextRound(ev, 10 + r); }
  const men = K.mxRounds(ev).map(rd => rd.matches.find(x => x.series === 'M')).filter(Boolean).map(x => [x.p1, x.p2].sort().join('|'));
  // Kolme ensimmäistä miesten ottelua ovat kaikki eri vastakkainasetteluja
  assert.equal(new Set(men.slice(0, 3)).size, Math.min(3, men.length), men.join(', '));
});

test('pari kesken tapahtuman: vapaa pelaaja saa parin, uusi pari pelaa seuraavalla kierroksella', () => {
  const ev = build(6, 6, 3, 9);
  ev.playerNames = ev.playerNames.concat(['Olli', 'Ritva']);
  ev.genders = Object.assign({}, ev.genders, { Olli: 'M', Ritva: 'N' });
  // Vapaat pelaajat eivät pelaa eivätkä ole tauolla
  playRound(ev);
  let rd = nextRound(ev, 2);
  assert.ok(!rd.matches.some(x => x.t1.concat(x.t2).includes('Olli')));
  assert.ok(!rd.sitOuts.includes('Olli'));
  assert.match(K.pxPairCheck(ev, 'Olli', 'Olli').error, /kaksi eri/);
  const u = K.pxPairUpdate(ev, 'Olli', 'Ritva');
  assert.equal(u.series, 'S');
  assert.deepEqual(u.update, { 'pairs/p13': { a: 'Olli', b: 'Ritva', from: 2 } });
  ev.pairs = Object.assign({}, ev.pairs, { p13: u.update['pairs/p13'] });
  assert.match(K.pxPairCheck(ev, 'Ritva', 'Olli').error, /jo pari/);
  playRound(ev);
  rd = nextRound(ev, 4);
  checkRound(ev, rd);
  assert.ok(rd.matches.some(x => x.p1 === 'p13' || x.p2 === 'p13') || rd.sitOuts.includes('Olli'), 'uusi pari mukana kierroksella');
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
