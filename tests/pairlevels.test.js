// Parien yhteistaso (5.28.0): järjestäjän Pelaajat-näkymässä parin tasojen summa, järjestys summan mukaan
// laskevasti ja korostus, jos summa on yli 20 % alle sarjan keskiarvon. Lisäksi Kuka olet -nimien aakkosjärjestys.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const K = loadLogic();

const P = (id, a, b, to = null) => ({ id, a, b, to });

test('summa, keskiarvo ja korostus yli 20 % alle keskiarvon', () => {
  const pairs = [P('p1', 'A', 'B'), P('p2', 'C', 'D'), P('p3', 'E', 'F'), P('p4', 'G', 'H')];
  const lv = { A: 5, B: 5, C: 4.5, D: 4.5, E: 4, F: 4, G: 3, H: 3.1 };
  const r = K.pxPairLevels(pairs, lv);
  assert.equal(r.byId.p1.sum, 10);
  assert.equal(r.byId.p4.sum, 6.1);
  assert.ok(Math.abs(r.mean - 8.275) < 1e-9);
  // raja 0.8 * 8.275 = 6.62
  assert.deepEqual(pairs.map(p => r.byId[p.id].low), [false, false, false, true]);
  assert.deepEqual(r.sorted.map(p => p.id), ['p1', 'p2', 'p3', 'p4']);
});

test('järjestys laskevasti, tasoton ja lopettanut viimeisenä', () => {
  const pairs = [P('p1', 'A', 'B'), P('p2', 'C', 'X'), P('p3', 'E', 'F'), P('p4', 'G', 'H', 2), P('p5', 'I', 'J')];
  const lv = { A: 1000, B: 1000, C: 1200, E: 1300, F: 1300, G: 2000, H: 2000, I: 1000, J: 1000 };
  const r = K.pxPairLevels(pairs, lv, (p) => p.to == null);
  assert.equal(r.byId.p2.sum, null);
  assert.equal(r.byId.p2.low, false);
  // lopettanut pari ei vaikuta keskiarvoon
  assert.ok(Math.abs(r.mean - (2000 + 2600 + 2000) / 3) < 1e-9);
  assert.deepEqual(r.sorted.map(p => p.id), ['p3', 'p1', 'p5', 'p2', 'p4']);
});

test('ilman tasoja ei keskiarvoa eikä korostusta', () => {
  const r = K.pxPairLevels([P('p1', 'A', 'B'), P('p2', 'C', 'D')], {});
  assert.equal(r.mean, null);
  assert.deepEqual(r.sorted.map(p => p.id), ['p1', 'p2']);
  assert.ok(!r.byId.p1.low && !r.byId.p2.low);
});

test('nimet aakkosjärjestykseen suomen mukaan, alkuperäinen lista ennallaan', () => {
  const src = ['Önni', 'jukkaT', 'Anne', 'Ähtäri', 'JukkaH', 'Zeta', 'Åke'];
  assert.deepEqual(K.namesAlpha(src), ['Anne', 'JukkaH', 'jukkaT', 'Zeta', 'Åke', 'Ähtäri', 'Önni']);
  assert.equal(src[0], 'Önni');
  assert.deepEqual(K.namesAlpha(undefined), []);
});
