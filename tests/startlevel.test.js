// Aloitustason testit (kisa-core.js PURE-LOGIC). Ajo: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'kisa-core.js'), 'utf8');
const K = vm.runInNewContext('const LOCAL_LATENCY = 0;' + src.slice(src.indexOf('// ==== PURE-LOGIC-START'), src.indexOf('// ==== PURE-LOGIC-END')) +
  ';({ startLevelMap, computeInitialCourts, encodeMap, orderByStartLevel, parsePlayerEntry })', {});

const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const ev = (levels) => ({ playerNames: names, courts: K.computeInitialCourts(names), seedByCourt: true, ...(levels ? { startLevels: K.encodeMap(levels) } : {}) });

test('ilman tasoja: saman kentän pelaajilla sama aloitustaso', () => {
  const m = K.startLevelMap(ev(null));
  assert.equal(m.A, m.D); assert.equal(m.E, m.H); assert.ok(m.A > m.E);
});

test('annetut tasot: pelaajakohtainen aloitustaso, järjestys säilyy', () => {
  const m = K.startLevelMap(ev({ A: 10, B: 8, C: 7, D: 6, E: 5, F: 4, G: 3, H: 1 }));
  const order = names.slice().sort((x, y) => m[y] - m[x]);
  assert.deepEqual([...order], names);
  assert.ok(Math.abs(Object.values(m).reduce((a, b) => a + b, 0)) < 1e-9, 'keskiarvo 0');
});

test('asteikko ei vaikuta: 1–10 ja 1000–1900 antavat saman tuloksen', () => {
  const a = K.startLevelMap(ev({ A: 10, B: 8, C: 7, D: 6, E: 5, F: 4, G: 3, H: 1 }));
  const b = K.startLevelMap(ev({ A: 1900, B: 1700, C: 1600, D: 1500, E: 1400, F: 1300, G: 1200, H: 1000 }));
  names.forEach(n => assert.ok(Math.abs(a[n] - b[n]) < 1e-9, n));
});

test('tasoton pelaaja saa kentän muiden keskiarvon', () => {
  const m = K.startLevelMap(ev({ A: 10, B: 8, C: 6, E: 5, F: 3 }));
  assert.ok(Math.abs(m.D - (m.A + m.B + m.C) / 3) < 1e-9);
  assert.ok(Math.abs(m.G - (m.E + m.F) / 2) < 1e-9);
  assert.equal(m.G, m.H);
});

test('kentällä ei yhtään tasoa: kentän järjestystaso', () => {
  const court = K.startLevelMap(ev(null));
  const m = K.startLevelMap(ev({ A: 10, B: 8 }));
  assert.ok(Math.abs(m.E - court.E) < 1e-9); assert.equal(m.E, m.H);
});

test('alle kaksi eri tasoa: käytetään kenttätasoa', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(K.startLevelMap(ev({ A: 5 })))), JSON.parse(JSON.stringify(K.startLevelMap(ev(null)))));
  assert.deepEqual(JSON.parse(JSON.stringify(K.startLevelMap(ev({ A: 5, B: 5 })))), JSON.parse(JSON.stringify(K.startLevelMap(ev(null)))));
});

test('Nimi;taso ja kenttäjärjestys', () => {
  const e = ['Ville;3', 'Matti;7,5', 'Pekka', 'Jussi;9'].map(K.parsePlayerEntry);
  assert.equal(e[1].level, 7.5);
  assert.deepEqual([...K.orderByStartLevel(e).map(x => x.name)], ['Jussi', 'Matti', 'Ville', 'Pekka']);
  assert.ok(K.parsePlayerEntry('X;abc').error);
});

test('kentän sisäiset erot puolitettu, kenttien väliset säilyvät', () => {
  const m = K.startLevelMap(ev({ A: 10, B: 8, C: 7, D: 6, E: 5, F: 4, G: 3, H: 1 }));
  const raw = { A: 10, B: 8, C: 7, D: 6, E: 5, F: 4, G: 3, H: 1 };
  const mean = 44 / 8, sd = Math.sqrt(Object.values(raw).reduce((a, v) => a + (v - mean) ** 2, 0) / 8);
  const z = n => (raw[n] - mean) / sd;
  const cm1 = ['A', 'B', 'C', 'D'].reduce((a, n) => a + m[n], 0) / 4;
  const ratio = (m.A - m.D) / (z('A') - z('D'));
  const zr = (cm1 - ['E', 'F', 'G', 'H'].reduce((a, n) => a + m[n], 0) / 4) / ((z('A') + z('B') + z('C') + z('D') - z('E') - z('F') - z('G') - z('H')) / 4);
  assert.ok(Math.abs(ratio / zr - 0.5) < 1e-9);
});
