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
  await env.clearDatabase();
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
  await check('pelaaja ei voi luoda kierrosta väliin jättäen', set(ref(pl, 'events/MX1/games/2'), { matches: [{ t1: ['A', 'B'], t2: ['C', 'D'] }] }), false);
  await check('pelaaja ei voi muuttaa asetuksia', set(ref(pl, 'events/MX1/settings/courts'), 2), false);
  await check('pelaaja ei voi muuttaa moottorin tilaa', set(ref(pl, 'events/MX1/engine/tiebreakOrder'), ['E']), false);
  await check('pelaaja ei voi merkitä pelaajaa tauolle', set(ref(pl, 'events/MX1/inactive/A'), true), false);
  await check('kirjautumaton ei voi kirjata tulosta', set(ref(anon, 'events/MX1/results/0/0'), res(21, 15)), false);
  const T0 = Date.now() - 600e3;
  await check('järjestäjä luo seuraavan kierroksen', update(ref(org, 'events/MX1'), { 'games/1': { sitOuts: ['A'], matches: [{ t1: ['B', 'E'], t2: ['C', 'D'] }], startedAt: T0 }, engine: { tiebreakOrder: ['B', 'A'] }, roundStartedAt: T0 }), true);
  // 5.3.0: automaattinen kierroksen vaihto – kuka tahansa tapahtuman laite saa luoda seuraavan kierroksen kerran.
  // roundStartedAt (ms) kasvaa jokaisessa vaihdossa; moottori ja Kisan kentät avautuvat vain samassa päivityksessä.
  const g2 = (t) => ({ sitOuts: ['B'], matches: [{ t1: ['A', 'E'], t2: ['C', 'D'] }], startedAt: t });
  const mxNext = (i, t, more = {}) => Object.assign({ ['games/' + i]: g2(t), engine: { tiebreakOrder: ['C', 'A'] }, roundStartedAt: t }, more);
  const T1 = T0 + 1000;
  await check('pelaaja ei voi korvata olemassa olevaa kierrosta', update(ref(pl, 'events/MX1'), mxNext(1, T1)), false);
  await check('järjestäjä ei voi korvata kierrosta toisella (eri alkamisaika)', update(ref(org, 'events/MX1'), mxNext(1, T1)), false);
  await check('järjestäjä voi ohittaa kentän käynnissä olevalla kierroksella', set(ref(org, 'events/MX1/games/1/skipped/0'), true), true);
  await check('järjestäjä palauttaa kentän', set(ref(org, 'events/MX1/games/1/skipped/0'), null), true);
  await check('pelaaja ei voi muuttaa moottoria ilman uutta kierrosta', update(ref(pl, 'events/MX1'), { engine: { tiebreakOrder: ['E'] } }), false);
  await check('pelaaja ei voi luoda kierrosta ilman alkamisaikaa', update(ref(pl, 'events/MX1'), { 'games/2': { sitOuts: ['B'], matches: [{ t1: ['A', 'E'], t2: ['C', 'D'] }] }, engine: { tiebreakOrder: ['E'] } }), false);
  await check('pelaaja ei voi luoda kierrosta ilman otteluita', update(ref(pl, 'events/MX1'), { 'games/2': { sitOuts: ['A'], startedAt: T1 }, engine: { tiebreakOrder: ['E'] }, roundStartedAt: T1 }), false);
  await check('alkamisaika ei voi pienentyä', update(ref(pl, 'events/MX1'), mxNext(2, T0 - 5)), false);
  await check('alkamisaika ei voi olla kaukana tulevaisuudessa', update(ref(pl, 'events/MX1'), mxNext(2, Date.now() + 3600e3)), false);
  await check('pelaaja luo seuraavan kierroksen moottorin kanssa', update(ref(pl, 'events/MX1'), mxNext(2, T1)), true);
  await check('toinen laite yrittää samaa kierrosta myöhemmin (pelaaja)', update(ref(pl, 'events/MX1'), mxNext(2, T1 + 5, { engine: { tiebreakOrder: ['D'] } })), false);
  await check('toinen laite yrittää samaa kierrosta myöhemmin (järjestäjä)', update(ref(org, 'events/MX1'), mxNext(2, T1 + 9, { engine: { tiebreakOrder: ['D'] } })), false);
  const eng = await get(ref(org, 'events/MX1/engine/tiebreakOrder/0'));
  if (eng.val() === 'C') { pass++; console.log('ok   moottori jäi ensimmäisen luojan tilaan'); } else { fail++; console.log('FAIL moottori muuttui', eng.val()); }
  await check('pelaaja kirjaa tuloksen pelaajan luomalle kierrokselle', set(ref(pl, 'events/MX1/results/2/0'), res(21, 3)), true);
  await check('pelaaja korjaa edellisen kierroksen tulosta', set(ref(pl, 'events/MX1/results/1/0'), res(2, 1)), true)
  await check('pelaaja kirjaa uuden kierroksen tuloksen', set(ref(pl, 'events/MX1/results/1/0'), res(1, 1)), true);
  await check('järjestäjä ei voi vaihtaa tyyppiä', set(ref(org, 'events/MX1/type'), 'kunkku'), false);
  await check('tuntematon tyyppi uudessa tapahtumassa', create(org, 'MX2', 'ORG2', mxEvent('MX2', { type: 'tennis' }), 'org'), false);
  await check('järjestäjä päättää tapahtuman', set(ref(org, 'events/MX1/status'), 'closed'), true);
  await check('päätetyssä tapahtumassa pelaaja ei kirjaa', set(ref(pl, 'events/MX1/results/1/0'), res(2, 1)), false);
  await check('päätetyssä tapahtumassa pelaaja ei luo kierrosta', update(ref(pl, 'events/MX1'), mxNext(3, T1 + 2000)), false);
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
  // 5.3.0: Kisa – seuraava kierros kenen tahansa laitteelta kerran (roundStartedAt kasvaa samassa päivityksessä)
  const cyc = (t) => ({ courts: kisa.courts, rounds: [{ roundIndex: 0, results: { 0: res(11, 5) } }], completedAt: t });
  const newCourts = [{ courtIndex: 0, courtNumber: 1, players: ['B', 'A', 'D', 'C'] }];
  const kisaNext = (i, t) => ({ ['previousCycles/' + i]: cyc(new Date(t).toISOString()), courts: newCourts, rounds: [{ roundIndex: 0 }, { roundIndex: 1 }, { roundIndex: 2 }], restCounts: { A: 1 }, lastRestCycle: { A: 0 }, roundStartedAt: t });
  await check('Kisa: pelaaja ei voi vaihtaa kenttiä ilman kierroksen vaihtoa', set(ref(pl, 'events/KS1/courts'), newCourts), false);
  await check('Kisa: pelaaja ei voi tyhjentää eriä ilman kierroksen vaihtoa', set(ref(pl, 'events/KS1/rounds'), [{ roundIndex: 0 }]), false);
  await check('Kisa: pelaaja aloittaa seuraavan kierroksen', update(ref(pl, 'events/KS1'), kisaNext(0, T0)), true);
  await check('Kisa: toinen laite samaa kierrosta myöhemmin (pelaaja)', update(ref(pl, 'events/KS1'), kisaNext(0, T0 + 10)), false);
  await check('Kisa: toinen laite samaa kierrosta myöhemmin (järjestäjä)', update(ref(org, 'events/KS1'), kisaNext(0, T0 + 20)), false);
  await check('Kisa: pelaaja aloittaa sitä seuraavan kierroksen', update(ref(pl, 'events/KS1'), kisaNext(1, T0 + 30)), true);
  await check('Kisa: järjestäjä kirjoittaa koko historian vanhaan tapaan', update(ref(org, 'events/KS1'), { previousCycles: [cyc(new Date(T0).toISOString()), cyc(new Date(T0 + 30).toISOString()), cyc('x')], courts: newCourts }), true);
  await check('Kisa: järjestäjä korjaa historian tulosta', set(ref(org, 'events/KS1/previousCycles/0/rounds/0/results/0'), res(9, 11)), true);
  await check('Kisa: pelaaja ei korjaa historian tulosta', set(ref(pl, 'events/KS1/previousCycles/0/rounds/0/results/0'), res(11, 9)), false);
  await check('Kisa: mexicanon kierrospolku ei aukea Kisalle', update(ref(pl, 'events/KS1'), { 'games/1': g2(T0 + 40), engine: { x: 1 }, roundStartedAt: T0 + 40 }), false);
  await check('mexicano: Kisan kierrospolku ei aukea', update(ref(pl, 'events/MX1'), kisaNext(0, T1 + 100)), false);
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
