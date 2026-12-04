// Tapahtuman päättämisen testit (kisa-core.js PURE-LOGIC). Ajo: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'kisa-core.js'), 'utf8');
const K = vm.runInNewContext('const LOCAL_LATENCY = 0;' + src.slice(src.indexOf('// ==== PURE-LOGIC-START'), src.indexOf('// ==== PURE-LOGIC-END')) +
  ';({ nextMidnightMs, eventAutoCloseAt, isEventClosed })', { Intl, Date });

const iso = (ms) => new Date(ms).toISOString();

test('talviaika: ilta-tapahtuma päättyy keskiyöllä Suomen aikaa (22:00 UTC)', () => {
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-11-28T17:30:00Z'))), '2026-11-28T22:00:00.000Z');
});

test('UTC-päivä eri kuin Suomen päivä: 23:30 UTC on jo seuraava päivä Suomessa', () => {
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-11-28T23:30:00Z'))), '2026-11-29T22:00:00.000Z');
});

test('kesäaika: keskiyö on 21:00 UTC', () => {
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-06-10T09:00:00Z'))), '2026-06-10T21:00:00.000Z');
});

test('kesäaikaan siirtymisen päivä ja paluu talviaikaan', () => {
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-03-28T12:00:00Z'))), '2026-03-28T22:00:00.000Z');
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-03-29T12:00:00Z'))), '2026-03-29T21:00:00.000Z');
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-10-24T12:00:00Z'))), '2026-10-24T21:00:00.000Z');
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-10-25T12:00:00Z'))), '2026-10-25T22:00:00.000Z');
});

test('tasan keskiyöllä seuraava keskiyö on vuorokauden päästä', () => {
  assert.equal(iso(K.nextMidnightMs(Date.parse('2026-11-28T22:00:00Z'))), '2026-11-29T22:00:00.000Z');
});

test('isEventClosed: käsin päätetty, automaattinen ja uudelleen avattu', () => {
  const created = '2026-11-28T17:00:00Z';
  const before = Date.parse('2026-11-28T21:59:00Z'), after = Date.parse('2026-11-28T22:00:00Z');
  assert.equal(K.isEventClosed({ status: 'active', createdAt: created }, before), false);
  assert.equal(K.isEventClosed({ status: 'active', createdAt: created }, after), true);
  assert.equal(K.isEventClosed({ status: 'closed', createdAt: created }, before), true);
  const reopened = { status: 'active', createdAt: created, autoCloseAt: Date.parse('2026-11-29T22:00:00Z') };
  assert.equal(K.isEventClosed(reopened, after), false);
  assert.equal(K.eventAutoCloseAt(reopened), Date.parse('2026-11-29T22:00:00Z'));
  assert.equal(K.isEventClosed({ status: 'active' }, after), false, 'ilman luontiaikaa ei päätetä automaattisesti');
});
