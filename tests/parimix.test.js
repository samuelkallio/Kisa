// Parit + yksilöt (5.29.0, Samuelin pyyntö 19.12.2026): kiinteät parit (1–2 per pelaaja) pelaavat yhdessä
// tavoiteosuuden eristään, yksilöt saavat tasonsa mukaiset parit, ottelut tasoikkunassa, sijoitus suoritustason mukaan.
// Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');

const K = loadLogic();
const NOW = Date.parse('2026-12-19T15:00:00Z');
const NAMES = Array.from({ length: 20 }, (_, i) => 'P' + i);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// 5 sekaparia (P0–P4 + P5–P9) ja kaksi saman sukupuolen paria (P0+P1, P7+P8), yksilöt P10–P19
const PAIRS = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9], [0, 1], [7, 8]].map(([a, b]) => ['P' + a, 'P' + b]);
function mixEvent(opts = {}) {
  const names = NAMES.slice(0, opts.n || 20), lv = {};
  names.forEach((p, i) => { lv[p] = 1400 - 20 * i; });
  const ev = K.buildMxEvent({ type: 'parisarja', playerCode: opts.code || 'MIXED', name: 'T', playerNames: names, startLevels: opts.noLevels ? {} : lv,
    pairs: opts.pairs || PAIRS, genders: opts.genders || {}, now: NOW,
    settings: Object.assign({ courts: opts.courts || 5, scoring: 'points', pxMix: true, pxTarget: 0.75, pxChem: 'low' }, opts.settings || {}) });
  ev.createdAt = NOW; ev.autoCloseAt = NOW + 86400e3;
  return ev;
}
function advance(ev) {
  ev.results = ev.results || {};
  const res = K.mxNextRound(ev, { force: true });
  assert.ok(!res.error, res.error);
  ev.games = K.mxRounds(ev).concat([res.round]);
  ev.engine = res.engine;
  return res.round;
}
// Tulokset: vahvempi joukkue (pienempi indeksi) voittaa useimmin
function playRound(ev, r, R) {
  ev.results = ev.results || {}; ev.results[r] = {};
  const str = (t) => t.reduce((s, p) => s - Number(p.slice(1)), 0);
  K.mxRounds(ev)[r].matches.forEach((m, c) => {
    const p = 1 / (1 + Math.exp(-0.05 * (str(m.t1) - str(m.t2))));
    const w = R() < p;
    ev.results[r][c] = { team1Score: w ? 11 : 4 + Math.floor(R() * 6), team2Score: w ? 4 + Math.floor(R() * 6) : 11, timestamp: 'x' };
  });
}
function runEvent(ev, rounds, seed = 1) {
  const R = rng(seed);
  for (let r = 0; r < rounds; r++) { advance(ev); playRound(ev, r, R); }
  return ev;
}
function counts(ev) {
  const G = {}, F = {}, pg = {};
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => [[m.t1, m.p1], [m.t2, m.p2]].forEach(([t, id]) => {
    t.forEach(p => { G[p] = (G[p] || 0) + 1; if (id) F[p] = (F[p] || 0) + 1; });
    if (id) pg[id] = (pg[id] || 0) + 1;
  })));
  return { G, F, pg };
}

test('luonti: asetukset, sukupuolet valinnaisia, ei ensimmäistä kierrosta', () => {
  const ev = mixEvent();
  assert.equal(ev.settings.pxMix, true);
  assert.equal(ev.settings.pxTarget, 0.75);
  assert.equal(ev.settings.pxChem, 'low');
  const s = K.mxSettings(ev);
  assert.equal(s.pxCross, true);
  assert.equal(K.pxMix(ev), true);
  assert.ok(K.pxNotStarted(ev));
  assert.equal(K.pxActivePairs(ev, 0).length, 7);
  assert.throws(() => mixEvent({ pairs: PAIRS.concat([['P0', 'P2']]) }), /yli 2 kiinteää paria/);
  assert.equal(K.mxSettings({ type: 'parisarja', settings: { pxMix: true, pxTarget: 0.6, pxChem: 'x' } }).pxTarget, 0.75);
  assert.equal(K.mxSettings({ type: 'parisarja', settings: { pxMix: true, pxChem: 'x' } }).pxChem, 'low');
});

test('parin muodostus: ei sukupuolivaatimusta, enintään kaksi paria pelaajalle', () => {
  const ev = mixEvent();
  assert.ok(!K.pxPairCheck(ev, 'P10', 'P11').error);
  assert.match(K.pxPairCheck(ev, 'P0', 'P12').error, /jo 2 kiinteää paria/);
  assert.ok(!K.pxPairCheck(ev, 'P5', 'P12').error);
});

test('kierros: kaikki pelaavat 5 kentällä, kiinteät parit ja yksilöt sekaisin', () => {
  const ev = mixEvent();
  const rd = advance(ev);
  assert.equal(rd.matches.length, 5);
  assert.equal(rd.sitOuts.length, 0);
  const all = rd.matches.flatMap(m => m.t1.concat(m.t2));
  assert.equal(new Set(all).size, 20);
  rd.matches.forEach(m => assert.equal(m.series, 'A'));
  // ensimmäisellä kierroksella kiinteät parit pelaavat yhdessä: vähintään 4 paria
  assert.ok(rd.matches.reduce((s, m) => s + (m.p1 ? 1 : 0) + (m.p2 ? 1 : 0), 0) >= 4);
});

test('16 kierrosta: kiinteitä pelejä tavoiteosuus, kahden parin pelaajalla jaettuna tasan pareille (5.30.0)', () => {
  const ev = runEvent(mixEvent(), 16);
  const { G, F, pg } = counts(ev);
  Object.keys(G).forEach(p => assert.equal(G[p], 16));
  // yhden parin pelaajat, joiden kumppanilla on yksi pari: ~75 %
  ['P4', 'P9'].forEach(p => assert.ok(F[p] / G[p] >= 0.68 && F[p] / G[p] <= 0.8, `${p} ${F[p]}/${G[p]}`));
  // kahden parin pelaajat: yhteensä ~75 %, ei enää kaikkia eriä
  ['P0', 'P1', 'P7', 'P8'].forEach(p => assert.ok(F[p] / G[p] >= 0.68 && F[p] / G[p] <= 0.82, `${p} ${F[p]}/${G[p]}`));
  // jokainen kahden parin pelaajan pari saa noin puolet (myös saman sukupuolen parit p6 = P0+P1, p7 = P7+P8)
  ['p1', 'p2', 'p3', 'p6', 'p7'].forEach(id => assert.ok(pg[id] >= 5 && pg[id] <= 8, `${id} ${pg[id]}`));
});

test('yksilöt: sama pari enintään 4 kertaa, vastustajia paljon', () => {
  const ev = runEvent(mixEvent(), 16, 7);
  const pc = {}, opp = {};
  K.mxRounds(ev).forEach(rd => rd.matches.forEach(m => {
    [m.t1, m.t2].forEach(t => { const k = t.slice().sort().join('+'); pc[k] = (pc[k] || 0) + 1; });
    m.t1.forEach(a => m.t2.forEach(b => { (opp[a] = opp[a] || new Set()).add(b); (opp[b] = opp[b] || new Set()).add(a); }));
  }));
  const fixed = new Set(PAIRS.map(p => p.slice().sort().join('+')));
  Object.keys(pc).filter(k => !fixed.has(k)).forEach(k => assert.ok(pc[k] <= 4, `${k} ${pc[k]}`));
  const avg = NAMES.reduce((s, p) => s + opp[p].size, 0) / NAMES.length;
  assert.ok(avg >= 11, 'eri vastustajia ' + avg);
});

test('tasoikkuna: vahvin ja heikoin joukkue eivät kohtaa ensimmäisellä kierroksella', () => {
  const ev = mixEvent({ pairs: [] });
  const rd = advance(ev);
  const str = (t) => t.reduce((s, p) => s - Number(p.slice(1)), 0);
  rd.matches.forEach(m => assert.ok(Math.abs(str(m.t1) - str(m.t2)) <= 8, JSON.stringify(m)));
  // yksilöt pelaavat lähellä omaa tasoaan olevan kanssa
  rd.matches.forEach(m => [m.t1, m.t2].forEach(t => assert.ok(Math.abs(Number(t[0].slice(1)) - Number(t[1].slice(1))) <= 3, t.join('+'))));
});

test('4 kenttää: kiinteän parin jäsenet tauolle yhdessä, kaikilla yhtä monta taukoa', () => {
  const ev = runEvent(mixEvent({ courts: 4 }), 10, 3);
  const sit = {};
  K.mxRounds(ev).forEach(rd => {
    assert.equal(rd.sitOuts.length, 4);
    rd.sitOuts.forEach(p => { sit[p] = (sit[p] || 0) + 1; });
  });
  NAMES.forEach(p => assert.equal(sit[p] || 0, 2, p));
  const together = K.mxRounds(ev).filter(rd => ['P2+P7', 'P3+P8', 'P4+P9'].some(k => { const [a, b] = k.split('+'); return rd.sitOuts.includes(a) && rd.sitOuts.includes(b); })).length;
  assert.ok(together >= 2, 'yhteistauot ' + together);
});

test('pariton taukomäärä (17 pelaajaa, 4 kenttää): kierros muodostuu, pari hajoaa tauon ajaksi', () => {
  const ev = runEvent(mixEvent({ n: 17, courts: 4 }), 8, 5);
  K.mxRounds(ev).forEach(rd => {
    assert.equal(rd.sitOuts.length, 1);
    assert.equal(rd.matches.length, 4);
    rd.matches.forEach(m => [m.t1, m.t2].forEach(t => {
      const pid = m.t1 === t ? m.p1 : m.p2;
      if (!pid) return;
      const p = K.pxPairs(ev).find(x => x.id === pid);
      assert.deepEqual([p.a, p.b].sort(), t.slice().sort());
    }));
  });
});

test('seuraava kierros ennakkoon: ennuste ei riipu käynnissä olevan kierroksen tuloksista', () => {
  for (const seed of [1, 2, 3]) {
    const ev = runEvent(mixEvent({ code: 'PRE' + seed }), 4, seed);
    advance(ev); // kierros 5 käynnissä, ei tuloksia
    const before = JSON.stringify(K.mxNextRound(ev, { force: true }).round);
    playRound(ev, 4, rng(seed + 100));
    const after = K.mxNextRound(ev, {});
    assert.ok(!after.error, after.error);
    assert.equal(JSON.stringify(after.round), before);
    // eri tulokset kierroksella 5 -> sama ennuste
    playRound(ev, 4, rng(seed + 999));
    assert.equal(JSON.stringify(K.mxNextRound(ev, {}).round), before);
  }
});

test('kierrokset 1 ja 2 aloitustasoilla, kierros 3 käyttää kierroksen 1 tuloksia', () => {
  const ev = mixEvent({ pairs: [] });
  advance(ev);
  const r2a = JSON.stringify(K.mxNextRound(ev, { force: true }).round);
  playRound(ev, 0, rng(1));
  assert.equal(JSON.stringify(K.mxNextRound(ev, { force: true }).round), r2a);
});

test('suoritustaso: voitto vahvoja vastaan arvokkaampi, aloitustasot eivät vaikuta', () => {
  // Kaksi pelaajaa samalla voittomäärällä: A voittaa vahvoja, B heikkoja vastaan
  const ev = mixEvent({ pairs: [], n: 8, courts: 2 });
  ev.games = [
    { sitOuts: [], matches: [{ t1: ['P6', 'P7'], t2: ['P0', 'P1'], series: 'A' }, { t1: ['P2', 'P3'], t2: ['P4', 'P5'], series: 'A' }] },
    { sitOuts: [], matches: [{ t1: ['P0', 'P2'], t2: ['P1', 'P3'], series: 'A' }, { t1: ['P4', 'P6'], t2: ['P5', 'P7'], series: 'A' }] },
    { sitOuts: [], matches: [{ t1: ['P0', 'P4'], t2: ['P1', 'P5'], series: 'A' }, { t1: ['P2', 'P6'], t2: ['P3', 'P7'], series: 'A' }] }
  ];
  const s = (a, b) => ({ team1Score: a, team2Score: b, timestamp: 'x' });
  // P0, P1 vahvoja: voittavat muut paitsi kierroksen 1 tappion P6+P7:lle
  ev.results = { 0: { 0: s(11, 9), 1: s(11, 5) }, 1: { 0: s(11, 9), 1: s(11, 8) }, 2: { 0: s(9, 11), 1: s(11, 4) } };
  const rows = K.mxStandings(ev);
  rows.forEach(x => { assert.equal(typeof x.perf, 'number'); assert.equal(x.level, Math.round(1000 + 100 * x.perf)); });
  const mean = rows.reduce((t, x) => t + x.perf, 0) / rows.length;
  assert.ok(Math.abs(mean) < 0.05, 'keskiarvo ~0: ' + mean);
  // aloitustasojen muutos ei muuta järjestystä
  const ev2 = JSON.parse(JSON.stringify(ev)); ev2.startLevels = {};
  assert.deepEqual(K.mxStandings(ev2).map(x => x.name), rows.map(x => x.name));
  // järjestys suoritustason mukaan
  for (let i = 1; i < rows.length; i++) if (rows[i].ranked && rows[i - 1].ranked) assert.ok(rows[i - 1].perf >= rows[i].perf - 1e-9);
});

test('suoritustaso kuvaa tasoa paremmin kuin voitto-% (10 tapahtumaa)', () => {
  const sp = (x, y) => {
    const rk = (v) => { const o = v.map((a, i) => [a, i]).sort((a, b) => a[0] - b[0]), q = []; o.forEach(([, i], k) => { q[i] = k; }); return q; };
    const A = rk(x), B = rk(y), n = A.length; let d = 0; for (let i = 0; i < n; i++) d += (A[i] - B[i]) ** 2; return 1 - 6 * d / (n * (n * n - 1));
  };
  let perf = 0, win = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const rows = K.mxStandings(runEvent(mixEvent({ code: 'S' + seed }), 16, seed));
    const truth = rows.map(x => -Number(x.name.slice(1)));
    perf += sp(rows.map(x => x.perf), truth) / 10;
    win += sp(rows.map(x => x.winRate + x.avgPointDiff / 1000), truth) / 10;
  }
  assert.ok(perf > win + 0.1, `suoritustaso ${perf.toFixed(2)}, voitto-% ${win.toFixed(2)}`);
});

test('parilista: yksi lista suoritustason mukaan, ei sarjoittaisia listoja', () => {
  const ev = runEvent(mixEvent(), 8, 2);
  const st = K.pxStandings(ev);
  assert.deepEqual(Object.keys(st), ['A']);
  assert.equal(st.A.length, 7);
  st.A.forEach(x => { assert.equal(typeof x.perf, 'number'); assert.ok(x.played > 0); });
  const by = K.pxStandings(ev, { bySeries: true });
  assert.deepEqual([by.M.length, by.S.length, by.N.length], [0, 0, 0]);
  for (let i = 1; i < st.A.length; i++) if (st.A[i].ranked && st.A[i - 1].ranked) assert.ok(st.A[i - 1].perf >= st.A[i].perf - 1e-9);
});

test('ilman aloitustasoja ja ilman kiinteitä pareja kierrokset muodostuvat', () => {
  const ev = runEvent(mixEvent({ noLevels: true, pairs: [] }), 6, 4);
  assert.equal(K.mxRounds(ev).length, 6);
});

test('aloitustasot muulla asteikolla standardoidaan', () => {
  const ev = { startLevels: K.encodeMap({ A: 1, B: 2, C: 3 }) };
  const mu = K.pxMixStartMu(ev, ['A', 'B', 'C', 'D']);
  assert.ok(mu.A < mu.B && mu.B < mu.C);
  assert.ok(Math.abs(mu.D - mu.B) < 1e-9);
  const ev2 = { startLevels: K.encodeMap({ A: 1100, B: 900 }) };
  const mu2 = K.pxMixStartMu(ev2, ['A', 'B']);
  assert.ok(Math.abs(mu2.A - 1) < 1e-9 && Math.abs(mu2.B + 1) < 1e-9);
});

test('vienti ja pohja: Parit + yksilöt säilyy', () => {
  const ev = mixEvent({ settings: { pxTarget: 1, pxChem: 'high' } });
  const cs = K.eventCreateSettings(ev);
  assert.equal(cs.pxMode, 'mix');
  assert.equal(cs.pxTarget, 1);
  assert.equal(cs.pxChem, 'high');
  const t = K.parseTemplateImport({ kind: K.TEMPLATE_KIND, type: 'parisarja', settings: cs, text: 'A\nB\nC\nD' });
  assert.equal(t.settings.pxMode, 'mix');
  assert.equal(t.settings.pxTarget, 1);
});

// 5.30.0 (Samuelin pyyntö 19.12.2026): kemia sovitetaan omana terminään, jotta se ei valu pelaajien tasoihin
test('pxChemFit: yhdessä onnistunut yksilöpari saa positiivisen kemian, kiinteä pari ei kemiatermiä', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const g = (t1, t2, a, b) => ({ t1, t2, a, b });
  const games = [g(['A', 'B'], ['C', 'D'], 11, 4), g(['A', 'B'], ['E', 'F'], 11, 5), g(['A', 'C'], ['B', 'E'], 8, 11),
    g(['A', 'D'], ['B', 'F'], 9, 11), g(['C', 'E'], ['D', 'F'], 11, 9), g(['A', 'E'], ['C', 'F'], 10, 11), g(['B', 'D'], ['C', 'E'], 9, 11)];
  const fit = K.pxChemFit(names, {}, 1, games, 0.2, new Set([K.mxPairKey('C', 'D')]));
  assert.ok(fit.c[K.mxPairKey('A', 'B')] > 0.2, 'A+B kemia ' + fit.c[K.mxPairKey('A', 'B')]);
  assert.equal(fit.c[K.mxPairKey('C', 'D')], undefined);
});

test('kemia Iso: oikean kemian yksilöpari pelaa yhdessä useammin kuin kemia pois', () => {
  const together = (chem) => {
    let sum = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const ev = mixEvent({ code: 'CHEM' + seed, settings: { pxChem: chem } });
      const R = rng(seed);
      for (let r = 0; r < 16; r++) {
        advance(ev);
        ev.results[r] = {};
        K.mxRounds(ev)[r].matches.forEach((m, c) => {
          // P12+P13 ovat yhdessä 150 pistettä vahvempia, muuten tasot nimen mukaan
          const str = (t) => t.reduce((s, p) => s - 20 * Number(p.slice(1)), 0) / 100 + (K.mxPairKey(t[0], t[1]) === K.mxPairKey('P12', 'P13') ? 1.5 : 0);
          const p = 1 / (1 + Math.exp(-0.35 * (str(m.t1) - str(m.t2))));
          let a = 0, b = 0; while (!((a >= 11 || b >= 11) && Math.abs(a - b) >= 2)) { if (R() < p) a++; else b++; }
          ev.results[r][c] = { team1Score: a, team2Score: b, timestamp: 'x' };
        });
        sum += K.mxRounds(ev)[r].matches.filter(m => [m.t1, m.t2].some(t => K.mxPairKey(t[0], t[1]) === K.mxPairKey('P12', 'P13'))).length;
      }
    }
    return sum / 6;
  };
  const off = together('off'), high = together('high');
  assert.ok(high > off + 0.5, `pois ${off}, iso ${high}`);
});
