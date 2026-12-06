// Firebase-sääntöjen emulaattoritesti uusille pelimuodoille (ei osa npm testiä, koska vaatii emulaattorin).
// Ajo: 1) java -jar ~/.cache/firebase/emulators/firebase-database-emulator-*.jar --port 9000
//      (jar: npx firebase setup:emulators:database)
//      2) npm i --no-save @firebase/rules-unit-testing firebase && node tests/rules/mx-rules.emulator.js
const fs = require('fs');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { ref, set, update, get } = require('firebase/database');

const rules = fs.readFileSync(require('path').join(__dirname, '..', '..', 'database.rules.json'), 'utf8');
let pass = 0, fail = 0;
async function check(name, p, ok) {
  try { await (ok ? assertSucceeds(p) : assertFails(p)); pass++; console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name, e.message); }
}

(async () => {
  const env = await initializeTestEnvironment({ projectId: 'kisa-rules-test', database: { host: '127.0.0.1', port: 9000, rules } });
  const org = env.authenticatedContext('org').database();
  const pl = env.authenticatedContext('p1').database();
  const anon = env.unauthenticatedContext().database();
  const ts = '2026-12-04T15:00:00Z';
  const future = Date.now() + 3600e3;
  const mxEvent = (code, extra = {}) => Object.assign({ playerCode: code, name: 'Mexi-testi', type: 'mexicano', playerNames: ['A', 'B', 'C', 'D', 'E'],
    settings: { courts: 1, scoring: 'points', winningScore: 21 },
    games: [{ sitOuts: ['E'], matches: [{ t1: ['A', 'D'], t2: ['B', 'C'] }] }],
    engine: { tiebreakOrder: ['A', 'B', 'C', 'D', 'E'] }, status: 'active', createdAt: ts, autoCloseAt: future }, extra);
  const create = (db, code, oc, ev, uid) => update(ref(db), {
    ['events/' + code]: ev, ['organizerCodes/' + oc]: code, ['organizerSecret/' + code]: oc, [`organizerClaims/${code}/${uid}`]: oc });
  const res = (a, b, more = {}) => Object.assign({ team1Score: a, team2Score: b, timestamp: ts }, more);

  await check('järjestäjä luo mexicano-tapahtuman', create(org, 'MX1', 'ORG1', mxEvent('MX1'), 'org'), true);
  await check('pelaaja kirjaa tuloksen olemassa olevaan otteluun', set(ref(pl, 'events/MX1/results/0/0'), res(21, 15)), true);
  await check('pelaaja korjaa tuloksen', set(ref(pl, 'events/MX1/results/0/0'), res(21, 17)), true);
  await check('pelaaja lukee tapahtuman', get(ref(pl, 'events/MX1')), true);
  await check('tulos kentälle, jota ei ole', set(ref(pl, 'events/MX1/results/0/1'), res(21, 15)), false);
  await check('tulos kierrokselle, jota ei ole', set(ref(pl, 'events/MX1/results/1/0'), res(21, 15)), false);
  await check('pisteet yli 99', set(ref(pl, 'events/MX1/results/0/0'), res(100, 15)), false);
  await check('desimaalipisteet', set(ref(pl, 'events/MX1/results/0/0'), res(10.5, 15)), false);
  await check('aikaleima puuttuu', set(ref(pl, 'events/MX1/results/0/0'), { team1Score: 1, team2Score: 0 }), false);
  await check('ylimääräinen kenttä tuloksessa', set(ref(pl, 'events/MX1/results/0/0'), res(1, 0, { winner: 1 })), false);
  await check('kirjaaja tuloksessa (5.2.0)', set(ref(pl, 'events/MX1/results/0/0'), res(21, 15, { by: 'Aino' })), true);
  await check('liian pitkä kirjaaja', set(ref(pl, 'events/MX1/results/0/0'), res(21, 15, { by: 'x'.repeat(41) })), false);
  await check('pelaaja ei voi ohittaa kenttää', set(ref(pl, 'events/MX1/games/0/skipped/0'), true), false);
  await check('pelaaja ei voi luoda kierrosta', set(ref(pl, 'events/MX1/games/1'), { matches: [{ t1: ['A', 'B'], t2: ['C', 'D'] }] }), false);
  await check('pelaaja ei voi muuttaa asetuksia', set(ref(pl, 'events/MX1/settings/courts'), 2), false);
  await check('pelaaja ei voi muuttaa moottorin tilaa', set(ref(pl, 'events/MX1/engine/tiebreakOrder'), ['E']), false);
  await check('pelaaja ei voi merkitä pelaajaa tauolle', set(ref(pl, 'events/MX1/inactive/A'), true), false);
  await check('kirjautumaton ei voi kirjata tulosta', set(ref(anon, 'events/MX1/results/0/0'), res(21, 15)), false);
  await check('järjestäjä luo seuraavan kierroksen', update(ref(org, 'events/MX1'), { 'games/1': { sitOuts: ['A'], matches: [{ t1: ['B', 'E'], t2: ['C', 'D'] }] }, engine: { tiebreakOrder: ['B', 'A'] } }), true);
  await check('pelaaja kirjaa uuden kierroksen tuloksen', set(ref(pl, 'events/MX1/results/1/0'), res(1, 1)), true);
  await check('järjestäjä ei voi vaihtaa tyyppiä', set(ref(org, 'events/MX1/type'), 'kunkku'), false);
  await check('tuntematon tyyppi uudessa tapahtumassa', create(org, 'MX2', 'ORG2', mxEvent('MX2', { type: 'tennis' }), 'org'), false);
  await check('järjestäjä päättää tapahtuman', set(ref(org, 'events/MX1/status'), 'closed'), true);
  await check('päätetyssä tapahtumassa pelaaja ei kirjaa', set(ref(pl, 'events/MX1/results/1/0'), res(2, 1)), false);
  await check('päätetyssä tapahtumassa järjestäjä korjaa', set(ref(org, 'events/MX1/results/1/0'), res(2, 1)), true);
  await check('järjestäjä luo kunkku-tapahtuman, jonka sulkemisaika on mennyt',
    create(org, 'MX3', 'ORG3', mxEvent('MX3', { type: 'kunkku', autoCloseAt: Date.now() - 1000 }), 'org'), true);
  await check('automaattisesti suljetussa pelaaja ei kirjaa', set(ref(pl, 'events/MX3/results/0/0'), res(1, 0)), false);
  // Kisa-tapahtuma (ei tyyppiä): uusi results-polku ei ole pelaajille auki, vanha rounds-polku toimii
  const kisa = { playerCode: 'KS1', name: 'Kisa', playerNames: ['A', 'B', 'C', 'D'], courts: [{ courtIndex: 0, courtNumber: 1, players: ['A', 'B', 'C', 'D'] }],
    rounds: [{ roundIndex: 0 }], games: [{ matches: [{ t1: ['A', 'B'], t2: ['C', 'D'] }] }], status: 'active', createdAt: ts, autoCloseAt: future };
  await check('järjestäjä luo Kisa-tapahtuman ilman tyyppiä', create(org, 'KS1', 'ORGK', kisa, 'org'), true);
  await check('Kisa: pelaaja ei voi käyttää results-polkua', set(ref(pl, 'events/KS1/results/0/0'), res(11, 5)), false);
  await check('Kisa: pelaaja kirjaa tuloksen kuten ennen', set(ref(pl, 'events/KS1/rounds/0/results/0'), res(11, 5)), true);
  const kisa2 = Object.assign({}, kisa, { playerCode: 'KS2', type: 'kisa' });
  await check('järjestäjä luo Kisa-tapahtuman tyypillä kisa', create(org, 'KS2', 'ORGK2', kisa2, 'org'), true);
  await check('tyyppi kisa: pelaaja ei voi käyttää results-polkua', set(ref(pl, 'events/KS2/results/0/0'), res(11, 5)), false);
  await check('toinen käyttäjä ei ole järjestäjä', set(ref(pl, 'events/MX1/name'), 'X'), false);
  // Lähetä verkkoon: laitteella pelattu, suljettu ja vanhentunut tapahtuma luodaan verkkoon kuten uusi
  const up = mxEvent('UP1', { status: 'closed', autoCloseAt: Date.now() - 86400e3, uploadedAt: ts, results: { 0: { 0: res(21, 15) } } });
  await check('laitteelta lähetetty suljettu mexicano tuloksineen', create(org, 'UP1', 'ORGU', up, 'org'), true);
  const upK = Object.assign({}, kisa, { playerCode: 'UP2', status: 'closed', autoCloseAt: Date.now() - 86400e3, uploadedAt: ts,
    rounds: [{ roundIndex: 0, results: { 0: res(11, 7) } }], previousCycles: [{ courts: kisa.courts, rounds: [{ roundIndex: 0, results: { 0: res(5, 11) } }] }] });
  await check('laitteelta lähetetty suljettu Kisa-tapahtuma tuloksineen', create(org, 'UP2', 'ORGU2', upK, 'org'), true);
  await check('lähetetyn tapahtuman koodia ei voi ottaa toiseen kertaan', create(pl, 'UP1', 'ORGX', up, 'p1'), false);

  await env.cleanup();
  console.log(`\n${pass} ok, ${fail} epäonnistui`);
  process.exit(fail ? 1 : 0);
})();
