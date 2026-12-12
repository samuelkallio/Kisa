// Firebase-sääntöjen emulaattoritesti pääkäyttäjälle (5.13.0). Ei osa npm testiä, koska vaatii emulaattorin.
// Ajo kuten mx-rules.emulator.js: java -jar ~/.cache/firebase/emulators/firebase-database-emulator-*.jar --port 9000
//      npm i --no-save @firebase/rules-unit-testing firebase && node tests/rules/superuser-rules.emulator.js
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
  const env = await initializeTestEnvironment({ projectId: 'kisa-rules-su', database: { host: '127.0.0.1', port: 9000, rules } });
  await env.clearDatabase();
  const su = env.authenticatedContext('su').database();        // pääkäyttäjän rankingin ylläpitäjä
  const other = env.authenticatedContext('other').database();  // toisen rankingin ylläpitäjä
  const org = env.authenticatedContext('org').database();      // tapahtuman järjestäjä
  const anon = env.unauthenticatedContext().database();
  const ts = '2026-12-12T10:00:00Z';
  const kisaEv = (code) => ({ playerCode: code, name: 'Testi', playerNames: ['A', 'B', 'C', 'D'], status: 'active', createdAt: ts, autoCloseAt: Date.now() + 3600e3 });
  const mkRanking = (db, rid, code, uid) => update(ref(db), { ['rankings/' + rid]: { id: rid, name: 'R ' + rid }, ['rankingSecret/' + rid]: code, ['rankingCodes/' + code]: rid, [`rankingClaims/${rid}/${uid}`]: code });

  await check('pääkäyttäjä luo rankingin', mkRanking(su, 'RSUPER', 'ADMIN1', 'su'), true);
  await check('toinen luo oman rankingin', mkRanking(other, 'ROTHER', 'ADMIN2', 'other'), true);
  await check('järjestäjä luo tapahtuman', update(ref(org), { 'events/EV1': kisaEv('EV1'), 'organizerCodes/ORG1': 'EV1', 'organizerSecret/EV1': 'ORG1', 'organizerClaims/EV1/org': 'ORG1' }), true);

  // Ennen kuin superuser/rankingId on asetettu, kukaan ei ole pääkäyttäjä
  await check('ei pääkäyttäjää: kaikkien tapahtumien luku estetty', get(ref(su, 'events')), false);
  await check('superuser/rankingId ei kirjoitettavissa sovelluksesta', set(ref(su, 'superuser/rankingId'), 'RSUPER'), false);
  await check('superuser/rankingId ei kirjoitettavissa (toinen)', set(ref(other, 'superuser/rankingId'), 'ROTHER'), false);
  await env.withSecurityRulesDisabled(c => set(ref(c.database(), 'superuser/rankingId'), 'RSUPER'));   // Samuel konsolissa
  await check('kirjautunut lukee pääkäyttäjän rankingin tunnuksen', get(ref(other, 'superuser/rankingId')), true);

  await check('pääkäyttäjä lukee kaikki tapahtumat', get(ref(su, 'events')), true);
  await check('pääkäyttäjä lukee järjestäjäkoodit', get(ref(su, 'organizerSecret')), true);
  await check('pääkäyttäjä lukee järjestäjien laitteet', get(ref(su, 'organizerClaims')), true);
  await check('toisen rankingin ylläpitäjä ei lue kaikkia tapahtumia', get(ref(other, 'events')), false);
  await check('toinen ei lue järjestäjäkoodeja', get(ref(other, 'organizerSecret')), false);
  await check('järjestäjä ei lue kaikkia tapahtumia', get(ref(org, 'events')), false);
  await check('kirjautumaton ei lue', get(ref(anon, 'events')), false);
  await check('yksittäinen tapahtuma luettavissa kuten ennen', get(ref(other, 'events/EV1')), true);

  const defs = { type: 'mexicano', device: false, updatedAt: ts, kisa: { seed: true }, mexicano: { scoring: 'points', pointsMode: 'total', total: 32, to: 21, pairingMode: '1+3', courts: 0 }, parisarja: { pxMode: 'all', courts: 3 } };
  await check('pääkäyttäjä tallentaa oletukset', set(ref(su, 'config/createDefaults'), defs), true);
  await check('kaikki lukevat oletukset', get(ref(other, 'config/createDefaults')), true);
  await check('toinen ei tallenna oletuksia', set(ref(other, 'config/createDefaults/type'), 'kisa'), false);
  await check('järjestäjä ei tallenna oletuksia', set(ref(org, 'config/createDefaults/mexicano/total'), 24), false);
  await check('tuntematon pelimuoto oletuksissa', set(ref(su, 'config/createDefaults/tennis'), { to: 21 }), false);
  await check('tuntematon kenttä oletuksissa', set(ref(su, 'config/createDefaults/kunkku/foo'), 1), false);
  await check('pistemäärä yli 99', set(ref(su, 'config/createDefaults/kunkku/to'), 100), false);
  await check('virheellinen pistetapa', set(ref(su, 'config/createDefaults/americano/pointsMode'), 'x'), false);
  await check('muu config-polku estetty', set(ref(su, 'config/other'), 1), false);

  // Muokkaus: pääkäyttäjä ottaa järjestäjän oikeuden lukemallaan järjestäjäkoodilla
  await check('pääkäyttäjä ei muokkaa ilman järjestäjän oikeutta', set(ref(su, 'events/EV1/name'), 'Uusi'), false);
  await check('pääkäyttäjä ottaa järjestäjän oikeuden', set(ref(su, 'organizerClaims/EV1/su'), 'ORG1'), true);
  await check('pääkäyttäjä muuttaa nimen', set(ref(su, 'events/EV1/name'), 'Uusi'), true);
  await check('pääkäyttäjä korvaa tiedot', set(ref(su, 'events/EV1'), Object.assign(kisaEv('EV1'), { name: 'JSON' })), true);
  await check('pääkäyttäjä poistaa tapahtuman', update(ref(su), { 'events/EV1': null, 'organizerSecret/EV1': null, 'organizerCodes/ORG1': null, 'organizerClaims/EV1/su': null }), true);

  // Pääkäyttäjän rankingin poisto ei jätä oikeutta (null === null)
  await check('pääkäyttäjä poistaa rankinginsa', update(ref(su), { 'rankings/RSUPER': null, 'rankingSecret/RSUPER': null, 'rankingCodes/ADMIN1': null }), true);
  await check('poistetun rankingin jälkeen ei pääkäyttäjää', get(ref(su, 'events')), false);
  await check('poistetun rankingin jälkeen kukaan ei pääkäyttäjä', get(ref(other, 'events')), false);

  console.log(`\n${pass} ok, ${fail} epäonnistui`);
  await env.cleanup();
  process.exit(fail ? 1 : 0);
})();
