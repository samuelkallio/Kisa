// Peruuttaneen pelaajan poisto tapahtumasta (5.37.0, mxRemovePlayerUpdate). Ajo: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./load-logic');

const K = loadLogic();
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const NOW = Date.parse('2026-12-21T10:00:00Z');
const NAMES = ['Aino', 'Eetu', 'Helmi', 'Onni', 'Venla', 'Leo', 'Siiri', 'Elias', 'Lumi', 'Väinö'];
const plain = (v) => JSON.parse(JSON.stringify(v));
function applyUpdate(ev, u) {
  Object.entries(u).forEach(([k, v]) => {
    const parts = k.split('/'); let o = ev;
    for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]]; }
    if (v === null) delete o[parts[parts.length - 1]]; else o[parts[parts.length - 1]] = v;
  });
}
function mexi(n) {
  return plain(K.buildMxEvent({ type: 'mexicano', playerCode: 'ABCDE', name: 'Testi', playerNames: NAMES.slice(0, n), settings: { courts: 2 }, now: NOW, rng: rng(5) }));
}

test('poisto: tauolla ollut, pois peleistä siirretty pelaaja poistuu kokonaan', () => {
  const ev = mexi(9);
  const r0 = K.mxRounds(ev)[0];
  assert.equal(r0.sitOuts.length, 1);
  const p = r0.sitOuts[0];
  ev.inactive = { [K.encKey(p)]: true };
  ev.startLevels = Object.assign({}, ev.startLevels, { [K.encKey(p)]: 7 });
  ev.nameChanges = { Vanha: p, Muu: 'Aino' };
  const res = K.mxRemovePlayerUpdate(ev, p);
  assert.ok(!res.error, res.error);
  applyUpdate(ev, res.update);
  assert.ok(!ev.playerNames.includes(p));
  assert.equal(ev.playerNames.length, 8);
  assert.ok(!JSON.stringify(ev.games).includes(p), 'ei taukomerkintää');
  assert.ok(!(K.encKey(p) in (ev.inactive || {})));
  assert.ok(!(K.encKey(p) in (ev.startLevels || {})));
  assert.deepEqual(ev.nameChanges, { Muu: 'Aino' });
  assert.ok(!K.mxList(ev.engine.tiebreakOrder).includes(p));
  assert.ok(!K.mxStandings(ev).some(x => x.name === p), 'ei sijoituksessa');
  // Seuraava kierros toimii jäljelle jääneillä
  Object.assign(ev, { results: { 0: { 0: { team1Score: 11, team2Score: 7 }, 1: { team1Score: 9, team2Score: 11 } } } });
  const nx = K.mxNextRound(ev, { rng: rng(3) });
  assert.ok(!nx.error, nx.error);
  assert.equal(nx.round.matches.length, 2);
  assert.equal(nx.round.sitOuts.length, 0);
});

test('poisto estetään: pelaaja ei ole pois peleistä tai on ollut ottelussa', () => {
  const ev = mexi(9);
  const r0 = K.mxRounds(ev)[0], inMatch = r0.matches[0].t1[0], sit = r0.sitOuts[0];
  assert.match(K.mxRemovePlayerUpdate(ev, sit).error, /pois peleistä/);
  ev.inactive = { [K.encKey(inMatch)]: true };
  // Toisella kentällä on jo tulos -> 1. kierrosta ei arvota uudelleen
  ev.results = { 0: { 1: { team1Score: 11, team2Score: 4 } } };
  assert.match(K.mxRemovePlayerUpdate(ev, inMatch).error, /käynnissä olevan kierroksen 1 ottelussa.*tauolla olevan/);
  // Paikanvaihto tauolla olevan kanssa -> poisto onnistuu
  const sw = K.mxSwapUpdate(ev, inMatch, sit);
  assert.ok(!sw.error, sw.error);
  applyUpdate(ev, sw.update);
  const ok = K.mxRemovePlayerUpdate(ev, inMatch);
  assert.ok(!ok.error, ok.error);
  // Pelattu ottelu estää poiston
  const ev2 = mexi(9), m2 = K.mxRounds(ev2)[0].matches[0].t1[0];
  ev2.inactive = { [K.encKey(m2)]: true };
  ev2.results = { 0: { 0: { team1Score: 11, team2Score: 4 } } };
  assert.match(K.mxRemovePlayerUpdate(ev2, m2).error, /ollut ottelussa kierroksella 1/);
  assert.match(K.mxRemovePlayerUpdate(ev, 'Eiole').error, /ei löydy/);
});

test('poisto: Parit-pelaaja ja hänen pelaamattomat parinsa poistuvat', () => {
  const men = ['Kalle', 'Ville', 'Pekka', 'Jussi'], women = ['Maija', 'Tiina', 'Anna', 'Liisa'];
  const genders = {}; men.forEach(n => { genders[n] = 'M'; }); women.forEach(n => { genders[n] = 'N'; });
  const pairs = [['Kalle', 'Ville'], ['Pekka', 'Jussi'], ['Maija', 'Tiina'], ['Anna', 'Liisa'], ['Kalle', 'Maija'], ['Ville', 'Tiina']];
  const ev = plain(K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: men.concat(women, ['Olli']), genders: Object.assign(genders, { Olli: 'M' }), pairs: pairs.concat([['Olli', 'Anna']]), settings: { courts: 2, scoring: 'points' }, now: NOW, rng: rng(7) }));
  const olliPair = K.pxPairs(ev).find(p => p.a === 'Olli' || p.b === 'Olli');
  assert.ok(olliPair);
  ev.inactive = { Olli: true };
  const res = K.mxRemovePlayerUpdate(ev, 'Olli');
  assert.ok(!res.error, res.error);
  assert.equal(res.update['pairs/' + olliPair.id], null);
  assert.equal(res.update['genders/Olli'], null);
  applyUpdate(ev, res.update);
  assert.ok(!K.pxPairs(ev).some(p => p.a === 'Olli' || p.b === 'Olli'));
  assert.ok(!('Olli' in (ev.genders || {})));
  assert.equal(K.pxPairs(ev).length, pairs.length);
});

test('poisto: pelaamaton 1. kierros arvotaan uudelleen ilman pelaajaa (Mexi, King, Ameri)', () => {
  const { AMERICANO_SCHEDULES: SCH } = require('../americano.js');
  [['mexicano', 9, { courts: 2 }], ['kunkku', 9, { courts: 2 }], ['americano', 9, {}]].forEach(([type, n, settings]) => {
    const ev = plain(K.buildMxEvent({ type, playerCode: 'ABCDE', name: 'Testi', playerNames: NAMES.slice(0, n), settings, now: NOW, rng: rng(5), schedules: SCH }));
    const p = K.mxRounds(ev)[0].matches[0].t1[0];
    ev.inactive = { [K.encKey(p)]: true };
    const res = K.mxRemovePlayerUpdate(ev, p, { rng: rng(9), schedules: SCH });
    assert.ok(!res.error, type + ': ' + res.error);
    assert.equal(res.redraw, true);
    assert.ok(!Object.keys(res.update).some(k => k.startsWith('games/')), 'ei päällekkäisiä polkuja');
    applyUpdate(ev, res.update);
    const r0 = K.mxRounds(ev);
    assert.equal(r0.length, 1);
    assert.ok(!JSON.stringify(ev.games).includes(p), type + ': poistettu ei kierroksella');
    assert.ok(!JSON.stringify(ev.engine).includes(p), type + ': poistettu ei moottorissa');
    const inRound = r0[0].matches.flatMap(m => m.t1.concat(m.t2)).concat(r0[0].sitOuts);
    assert.deepEqual(inRound.slice().sort(), ev.playerNames.slice().sort(), type + ': kaikki 8 mukana');
  });
});

test('poisto: Parit 1. kierros arvotaan uudelleen, pelaajan parit poistuvat', () => {
  const men = ['Kalle', 'Ville', 'Pekka', 'Jussi', 'Olli'], women = ['Maija', 'Tiina', 'Anna', 'Liisa'];
  const genders = {}; men.forEach(n => { genders[n] = 'M'; }); women.forEach(n => { genders[n] = 'N'; });
  const pairs = [['Kalle', 'Ville'], ['Pekka', 'Jussi'], ['Maija', 'Tiina'], ['Anna', 'Liisa'], ['Olli', 'Kalle']];
  const ev = plain(K.buildMxEvent({ type: 'parisarja', playerCode: 'ABCDE', name: 'Testi', playerNames: men.concat(women), genders, pairs, settings: { courts: 2, scoring: 'points' }, now: NOW, rng: rng(7) }));
  const st = K.mxNextRound(ev, { rng: rng(3) }); assert.ok(!st.error, st.error);
  ev.games = [st.round]; ev.engine = st.engine;
  const p = K.mxRounds(ev)[0].matches[0].t1[0];
  ev.inactive = { [p]: true };
  const res = K.mxRemovePlayerUpdate(ev, p);
  assert.ok(!res.error, res.error);
  assert.equal(res.redraw, true);
  applyUpdate(ev, res.update);
  assert.ok(!JSON.stringify(ev.games).includes(p));
  assert.ok(!K.pxPairs(ev).some(q => q.a === p || q.b === p));
  assert.ok(K.mxRounds(ev)[0].matches.length >= 1);
});
