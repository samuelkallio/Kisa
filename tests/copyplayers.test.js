// Osallistujien kopiointi (5.25.0): formatParticipants tuottaa luonnin kentän muotoa, joka jäsentyy takaisin
// samoiksi tiedoiksi (pxParseCreate Parit-muodossa, parseCreateList muissa).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');
const K = loadLogic();

const data = {
  names: ['Kalle', 'Ville', 'Maija', 'Tiina', 'Pekka'],
  genders: { Kalle: 'M', Ville: 'M', Maija: 'N', Tiina: 'N', Pekka: 'M' },
  levels: { Kalle: 1250, Ville: 1180.5, Maija: 1100 },
  pairs: [['Kalle', 'Ville'], ['Kalle', 'Maija'], ['Maija', 'Tiina'], ['Ville', 'Kalle']]
};

test('pelkät nimet', () => {
  assert.equal(K.formatParticipants(data, {}), 'Kalle\nVille\nMaija\nTiina\nPekka');
});

test('sukupuoli ja taso ilman pareja', () => {
  assert.equal(K.formatParticipants(data, { gender: true, level: true }),
    'Kalle;M;1250\nVille;M;1180.5\nMaija;N;1100\nTiina;N\nPekka;M');
  assert.equal(K.formatParticipants(data, { level: true }), 'Kalle;1250\nVille;1180.5\nMaija;1100\nTiina\nPekka');
});

test('parit ensin, toistuva pari kerran, pariton omalla rivillään', () => {
  assert.equal(K.formatParticipants(data, { pairs: true, gender: true }),
    'Kalle;M + Ville;M\nKalle;M + Maija;N\nMaija;N + Tiina;N\nPekka;M');
});

test('pari, jonka pelaaja ei ole listalla, jätetään pois', () => {
  const d = { ...data, names: ['Kalle', 'Ville', 'Maija'] };
  assert.equal(K.formatParticipants(d, { pairs: true }), 'Kalle + Ville\nKalle + Maija');
});

test('Parit: kopio jäsentyy takaisin samoiksi tiedoiksi', () => {
  const txt = K.formatParticipants(data, { pairs: true, gender: true, level: true });
  const r = K.pxParseCreate(txt);
  assert.equal(r.error, null);
  assert.deepEqual(r.names.slice().sort(), data.names.slice().sort());
  assert.deepEqual(r.genders, data.genders);
  assert.deepEqual(r.levels, data.levels);
  assert.deepEqual(r.pairs, [['Kalle', 'Ville'], ['Kalle', 'Maija'], ['Maija', 'Tiina']]);
});

test('muut pelimuodot: Parit-kopio puretaan pelaajiksi, sukupuoli ohitetaan', () => {
  const txt = K.formatParticipants(data, { pairs: true, gender: true, level: true });
  const e = K.parseCreateList(txt);
  assert.ok(e.every(x => !x.error));
  assert.deepEqual(e.map(x => x.name), ['Kalle', 'Ville', 'Maija', 'Tiina', 'Pekka']);
  assert.equal(e.find(x => x.name === 'Ville').level, 1180.5);
  assert.equal(e.find(x => x.name === 'Tiina').level, null);
});

test('parsePlayerEntry: sukupuoli sallitaan ja taso löytyy kummassa järjestyksessä tahansa', () => {
  assert.deepEqual(K.parsePlayerEntry('Matti;M;7'), { name: 'Matti', level: 7, gender: 'M', error: null });
  assert.equal(K.parsePlayerEntry('Matti;7;N').level, 7);
  assert.equal(K.parsePlayerEntry('Matti;7,5').level, 7.5);
  assert.ok(K.parsePlayerEntry('Matti;abc').error);
});

test('parseCreateList ilman paririvejä: toistuva nimi säilyy (luonti näyttää virheen)', () => {
  assert.equal(K.parseCreateList('A\nB\nA').length, 3);
});
