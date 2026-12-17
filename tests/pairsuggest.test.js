// Parisarjan pariehdotus, tason syöttö, Kaikki parit -oletus ja historian suodatus (5.15.0). Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');

const K = loadLogic();
const plain = (x) => JSON.parse(JSON.stringify(x));
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NOW = Date.parse('2026-12-12T15:00:00Z');

function players(m, w, lev = true) {
  const names = [], g = {}, L = {};
  for (let i = 0; i < m; i++) { const n = 'M' + i; names.push(n); g[n] = 'M'; if (lev) L[n] = 1500 - i * 50; }
  for (let i = 0; i < w; i++) { const n = 'N' + i; names.push(n); g[n] = 'N'; if (lev) L[n] = 1300 - i * 40; }
  return { names, g, L };
}
function kinds(res, names) {
  const c = {}; names.forEach(n => { c[n] = { same: 0, mixed: 0 }; });
  res.pairs.forEach(p => [p.a, p.b].forEach(n => { c[n][p.series === 'S' ? 'mixed' : 'same']++; }));
  return c;
}

test('tasainen määrä: jokaisella yksi saman sukupuolen pari ja yksi sekapari, vahvin heikoimman kanssa', () => {
  const { names, g, L } = players(6, 6);
  const res = K.pxSuggestPairs(names, g, L, rng(1));
  assert.equal(res.pairs.length, 12);
  Object.values(kinds(res, names)).forEach(k => assert.deepEqual(k, { same: 1, mixed: 1 }));
  const sums = (sr) => res.pairs.filter(p => p.series === sr).map(p => p.sum);
  assert.deepEqual([...new Set(sums('M'))], [2750]);
  assert.deepEqual([...new Set(sums('N'))], [2400]);
  assert.ok(Math.max(...sums('S')) - Math.min(...sums('S')) <= 50);
  assert.ok(res.pairs.some(p => p.a === 'M0' && p.b === 'M5'));
  assert.ok(res.pairs.some(p => p.a === 'M0' && p.b === 'N5'));
  // sekaparissa mies ensin, ei toistuvia pareja
  assert.ok(res.pairs.filter(p => p.series === 'S').every(p => g[p.a] === 'M' && g[p.b] === 'N'));
  assert.equal(new Set(res.pairs.map(p => [p.a, p.b].sort().join())).size, res.pairs.length);
});

test('pariton ja eri määrä: jokaisella 2–3 paria, kaikilla mahdollisuuksien mukaan kumpaakin tyyppiä', () => {
  for (const [m, w] of [[7, 5], [5, 5], [9, 3], [4, 6], [5, 7], [1, 7], [8, 0]]) {
    const { names, g, L } = players(m, w);
    const res = K.pxSuggestPairs(names, g, L, rng(2));
    const c = kinds(res, names);
    names.forEach(n => {
      const t = c[n].same + c[n].mixed;
      assert.ok(t >= 2 && t <= 3, `${m}+${w} ${n} ${t}`);
      // sekapari kaikille, kun vähemmistö riittää (enintään 3 paria / pelaaja); muuten vähemmistö täyttyy
      if (m && w && Math.max(m, w) <= 2 * Math.min(m, w)) assert.ok(c[n].mixed >= 1, `${m}+${w} ${n} mixed`);
      if ((g[n] === 'M' ? m : w) >= 2 && Math.max(m, w) <= 2 * Math.min(m, w)) assert.ok(c[n].same >= 1, `${m}+${w} ${n} same`);
    });
    assert.deepEqual(plain(res.short), []);
    assert.equal(new Set(res.pairs.map(p => [p.a, p.b].sort().join())).size, res.pairs.length);
  }
});

test('ilman tasoja parit arvotaan, tasoton saa muiden keskiarvon, yksi sukupuoli = vain saman sukupuolen parit', () => {
  const a = players(6, 6, false);
  const r1 = K.pxSuggestPairs(a.names, a.g, {}, rng(3)), r2 = K.pxSuggestPairs(a.names, a.g, {}, rng(99));
  assert.equal(r1.hasLevels, false);
  assert.notDeepEqual(r1.pairs.map(p => p.a + p.b), r2.pairs.map(p => p.a + p.b));
  Object.values(kinds(r1, a.names)).forEach(k => assert.deepEqual(k, { same: 1, mixed: 1 }));
  const b = players(4, 4);
  delete b.L.M3;
  const r3 = K.pxSuggestPairs(b.names, b.g, b.L, rng(4));
  assert.deepEqual(plain(r3.missing), ['M3']);
  assert.equal(r3.levels.M3, Math.round((1500 + 1450 + 1400 + 1300 + 1260 + 1220 + 1180) / 7 * 100) / 100);
  const c = players(5, 0);
  const r4 = K.pxSuggestPairs(c.names, c.g, c.L, rng(5));
  assert.ok(r4.pairs.every(p => p.series === 'M'));
  assert.equal(r4.pairs.length, 5);
  Object.values(r4.counts).forEach(n => assert.equal(n, 2));
});

test('luonti: Nimi;M;taso ja Nimi;taso;M, taso tallentuu, ehdotus täydentää parit ennen aloitusta', () => {
  assert.deepEqual(plain(K.pxParseEntry('Kalle;M;1250')), { name: 'Kalle', gender: 'M', level: 1250, error: null });
  assert.deepEqual(plain(K.pxParseEntry('Maija;7,5;n')), { name: 'Maija', gender: 'N', level: 7.5, error: null });
  assert.equal(K.pxParseEntry('Kalle;M;x').error.includes('sukupuoli'), true);
  assert.equal(K.pxParseEntry('Kalle;M;N').error.includes('kahdesti'), true);
  const r = K.pxParseCreate('Kalle;M;1500 + Ville;M;1300\nPekka;M;1400\nJussi;M;1350\nMaija;N;1200\nTiina;N;1100\nAnna;N;1000\nLiisa;N;900\nKalle + Maija');
  assert.equal(r.error, null);
  assert.deepEqual(plain(r.levels), { Kalle: 1500, Ville: 1300, Pekka: 1400, Jussi: 1350, Maija: 1200, Tiina: 1100, Anna: 1000, Liisa: 900 });
  assert.ok(K.pxParseCreate('Kalle;M;1 + Ville;M\nKalle;2 + Maija;N').error.includes('taso'));
  const ev = K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'T', playerNames: r.names, genders: r.genders, pairs: r.pairs, startLevels: r.levels, settings: { courts: 2, scoring: 'points', pxCross: true }, now: NOW });
  assert.equal(K.decodeMap(ev.startLevels).Kalle, 1500);
  assert.equal(K.pxPairs(ev).length, 2);
  const u = K.pxSuggestUpdate(ev, rng(6));
  assert.ok(!u.error);
  assert.equal(u.kept.length, 2);
  const before = plain(ev.pairs);
  Object.assign(ev, u.update);
  // käsin tehdyt parit säilyvät samoilla tunnuksilla, uudet saavat seuraavat tunnukset
  Object.keys(before).forEach(k => assert.deepEqual(plain(ev.pairs[k]), before[k]));
  assert.equal(K.pxPairs(ev).length, 2 + u.pairs.length);
  assert.ok(K.pxFindPair(ev, 'Kalle', 'Ville') && K.pxFindPair(ev, 'Kalle', 'Maija'));
  r.names.forEach(n => { const k = K.pxPairs(ev).filter(p => p.a === n || p.b === n).length; assert.ok(k >= 2 && k <= 3, n + ' ' + k); });
  // taso ei vaikuta parisarjan luokitukseen
  assert.equal(K.seedPriorOf(ev), null);
  const res = K.mxNextRound(ev, { rng: rng(7) });
  ev.games = [res.round];
  assert.ok(K.pxSuggestUpdate(ev).error);
});

test('Kaikki parit on parisarjan luonnin oletus, tallennettu valinta säilyy', () => {
  assert.equal(K.normalizeCreateDefaults(null).parisarja.pxMode, 'all');
  assert.equal(K.createTypeState(null, 'parisarja').pxMode, 'all');
  assert.equal(K.createTypeState({ parisarja: { pxMode: 'series' } }, 'parisarja').pxMode, 'series');
});

test('historian suodatus: pelaaja ja pari (kiinteät ensin, myös vaihtuvat pelikaverit)', () => {
  const ev = { type: 'mexicano', playerNames: ['A', 'B', 'C', 'D', 'E'], games: [
    { matches: [{ t1: ['A', 'B'], t2: ['C', 'D'] }], sitOuts: ['E'] },
    { matches: [{ t1: ['B', 'A'], t2: ['E', 'C'] }], sitOuts: ['D'] }
  ] };
  const o = K.mxHistoryFilterOptions(ev);
  assert.deepEqual(plain(o.players), ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(plain(o.pairs.map(p => p.a + p.b)), ['AB', 'CD', 'CE']);
  const ms = ev.games.map(r => r.matches[0]);
  assert.deepEqual(ms.map(m => K.mxHistoryMatch(m, { player: 'D' })), [true, false]);
  assert.deepEqual(ms.map(m => K.mxHistoryMatch(m, { pair: o.pairs[0].key })), [true, true]);
  assert.deepEqual(ms.map(m => K.mxHistoryMatch(m, { pair: o.pairs[2].key })), [false, true]);
  assert.equal(K.mxHistoryMatch(ms[0], null), true);
  const px = { type: 'parisarja', playerNames: ['A', 'B', 'C', 'D'], genders: { A: 'M', B: 'M', C: 'N', D: 'N' }, pairs: { p1: { a: 'C', b: 'A', from: 0 } }, games: [] };
  const po = K.mxHistoryFilterOptions(px);
  assert.deepEqual(plain(po.pairs), [{ key: 'A\nC', a: 'A', b: 'C', fixed: true }]);
});

test('tasot: ranking nimimerkin mukaan, muuten tapahtuman taso, muuten puuttuu; tallennus aloitustasoiksi', () => {
  const ev = { type: 'parisarja', playerNames: ['Kalle', 'Ville', 'Maija', 'Tiina', 'Olli'], genders: { Kalle: 'M', Ville: 'M', Maija: 'N', Tiina: 'N', Olli: 'M' },
    startLevels: { Ville: 1100 }, inactive: { Olli: true }, pairs: {}, games: [] };
  const st = K.pxSuggestLevels(ev, { Kalle: 1250, Ville: 1180 });
  assert.deepEqual(plain(st.names), ['Kalle', 'Ville', 'Maija', 'Tiina']);
  assert.deepEqual(plain(st.levels), { Kalle: 1250, Ville: 1180 });
  assert.deepEqual(plain(st.source), { Kalle: 'ranking', Ville: 'ranking' });
  assert.deepEqual(plain(st.missing), ['Maija', 'Tiina']);
  assert.deepEqual(plain(K.pxSuggestLevels(ev, {}).source), { Ville: 'event' });
  const u = K.pxSuggestUpdate(ev, rng(1), { Kalle: 1250, Ville: 1180, Maija: 1000 });
  assert.deepEqual(plain(K.decodeMap(u.update.startLevels)), { Ville: 1180, Kalle: 1250, Maija: 1000 });
  assert.equal(K.pxSuggestUpdate(ev, rng(1)).update.startLevels, undefined);
});

test('täydentävä ehdotus (5.23.0): käsin tehdyt parit säilyvät, vain puuttuvat lisätään, enintään 3 paria', () => {
  const { names, g, L } = players(6, 6);
  const existing = [{ a: 'M0', b: 'M1' }, { a: 'M0', b: 'N0' }, { a: 'M0', b: 'N1' }, { a: 'N2', b: 'N3' }];
  const res = K.pxSuggestPairs(names, g, L, rng(8), { existing });
  assert.equal(res.kept.length, 4);
  // M0:lla on jo 3 paria: ei uusia
  assert.ok(!res.pairs.some(p => p.a === 'M0' || p.b === 'M0'));
  const all = res.kept.concat(res.pairs);
  assert.equal(new Set(all.map(p => [p.a, p.b].sort().join())).size, all.length);
  names.forEach(n => { const k = res.counts[n]; assert.ok(k >= 2 && k <= 3, n + ' ' + k); });
  // jokaisella saman sukupuolen pari ja sekapari
  const c = kinds({ pairs: all }, names);
  names.forEach(n => { assert.ok(c[n].same >= 1 && c[n].mixed >= 1, n); });
  // kaikilla jo 2 paria -> ei uusia
  const full = K.pxSuggestPairs(names, g, L, rng(8), { existing: all });
  assert.equal(full.pairs.length, 0);
});

test('täydentävä ehdotus: Saman sarjan parit -tilassa yksinäinen sarja saa toisen parin', () => {
  const { names, g, L } = players(6, 6);
  // kaikilla jo sekapari, naisilla yksi naispari: täydennys antaa saman sukupuolen parit
  const existing = [0, 1, 2, 3, 4, 5].map(i => ({ a: 'M' + i, b: 'N' + i }));
  const r1 = K.pxSuggestPairs(names, g, L, rng(9), { existing, cross: false });
  assert.equal(r1.pairs.filter(p => p.series === 'M').length, 3);
  assert.equal(r1.pairs.filter(p => p.series === 'N').length, 3);
  // 4 + 4, kaikilla jo kaksi saman sukupuolen paria ja vain yksi sekapari: Saman sarjan tilassa sekapari ei saisi
  // vastustajaa, joten lisätään toinen sekapari pelaajista, joilla on alle 3 paria
  const b = players(4, 4);
  const ex2 = [['M0', 'M1'], ['M2', 'M3'], ['M0', 'M2'], ['M1', 'M3'], ['N0', 'N1'], ['N2', 'N3'], ['N0', 'N2'], ['N1', 'N3'], ['M0', 'N0']].map(([a, b]) => ({ a, b }));
  const r2 = K.pxSuggestPairs(b.names, b.g, b.L, rng(9), { existing: ex2, cross: false });
  assert.equal(r2.pairs.length, 1);
  assert.equal(r2.pairs[0].series, 'S');
  assert.ok(![r2.pairs[0].a, r2.pairs[0].b].some(n => n === 'M0' || n === 'N0'));
  // Kaikki parit -tilassa sama lähtötilanne ei lisää mitään
  assert.equal(K.pxSuggestPairs(b.names, b.g, b.L, rng(9), { existing: ex2, cross: true }).pairs.length, 0);
});
