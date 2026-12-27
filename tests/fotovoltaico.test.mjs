// Fotovoltaico (26 dicembre 2026; migrate_v109).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHARE, monthAt, monthToAdd, normalizeReading, normalizeSystem, solarSummary } from '../lib/solar.mjs';

const TODAY = '2027-02-10', near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`), system = { power_kwp: '4.50', installed_on: '2024-05-01', cost_cents: 900000, support_cents: 450000 };
const r = (month, produced, exported = 0, earned = 0) => ({ id: month, month: `${month}-01`, produced_kwh: String(produced), exported_kwh: String(exported), earned_cents: earned });
// Un anno che segue proprio le stagioni medie: 5400 kWh in tutto, metà in rete.
const year = Array.from({ length: 12 }, (_, i) => { const m = monthAt(2027 * 12 - 11 + i); return r(m, SHARE[Number(m.slice(5)) - 1] * 54, SHARE[Number(m.slice(5)) - 1] * 27, 500); });

test('un anno intero: prodotto, usato in casa, risparmio e quando si ripaga', () => {
  near(SHARE.reduce((s, x) => s + x, 0), 100); assert.deepEqual([year[0].month, year[11].month], ['2026-02-01', '2027-01-01']);
  const s = solarSummary(system, year, { price: 0.3, today: TODAY, gridKwh: 2700 }); near(s.produced, 5400); near(s.self, 2700); near(s.selfShare, 0.5); near(s.perKwp, 1200); near(s.cover, 0.5); assert.equal(s.estimated, false); near(s.saved, 81000 + 6000, 12);
  near(s.payback.years, 4500 / 870, 0.01); assert.equal(s.payback.date, '2029-08-01'); assert.ok(s.payback.share > 0.5 && s.payback.share < 0.6); assert.equal(s.rows[0].month, '2027-01-01', 'dal più recente');
  assert.deepEqual([solarSummary(system, year, { today: TODAY }).saved, solarSummary(system, year, { today: TODAY }).payback, solarSummary({ ...system, cost_cents: 0, support_cents: 0 }, year, { price: 0.3, today: TODAY }).payback], [null, null, null]);
  assert.equal(solarSummary({ ...system, installed_on: '2010-01-01' }, year, { price: 0.3, today: TODAY }).payback.share, 1);
});

test('con pochi mesi l\'anno si stima dalle stagioni; con meno di tre non si dice', () => {
  const winter = solarSummary(system, year.slice(-3), { price: 0.3, today: TODAY }); near(winter.produced, 5400, 1); assert.equal(winter.estimated, true); assert.equal(solarSummary(system, year.slice(-2), { price: 0.3, today: TODAY }).produced, null);
  assert.equal(solarSummary(system, [...year, r('2027-02', 100), r('2025-01', 999)], { today: TODAY }).months, 12, 'il mese in corso e quelli di più di un anno fa no');
});

test('un calo forte rispetto agli altri anni si segnala', () => {
  const low = solarSummary(system, [r('2027-01', 150), r('2026-01', 240), r('2025-01', 260), r('2026-12', 10)], { today: TODAY }); assert.deepEqual(low.low, { month: '2027-01-01', percent: 40 });
  assert.equal(solarSummary(system, [r('2027-01', 200), r('2026-01', 240)], { today: TODAY }).low, null); assert.equal(solarSummary(system, [r('2027-01', 1)], { today: TODAY }).low, null); assert.equal(solarSummary(system, [r('2027-02', 1), r('2026-02', 300)], { today: TODAY }).low, null, 'il mese in corso non è finito');
});

test('il mese da proporre', () => {
  assert.deepEqual([monthToAdd([], TODAY), monthToAdd([r('2027-01', 1)], TODAY), monthToAdd([r('2027-01', 1)], TODAY, '2027-01-05'), monthToAdd([], '2027-01-10')], ['2027-01', '2026-12', '2027-02', '2026-12']);
});

test('controlli prima di salvare', () => {
  const s = form => normalizeSystem({ name: 'Tetto', power_kwp: '4.5', installed_on: '2024-05-01', cost: '9000', support: '', ...form }, { today: TODAY }); assert.deepEqual([s().value.power_kwp, s().value.cost_cents, s().value.support_cents], [4.5, 900000, 0]);
  assert.deepEqual([s({ name: '' }), s({ power_kwp: '0' }), s({ installed_on: '2027-02-11' }), s({ cost: '-1' }), s({ support: '9001' })].map(x => x.error?.replace('solar.error.', '')), ['name', 'power', 'date', 'cost', 'support']);
  const m = form => normalizeReading({ month: '2027-01', produced: '310.5', exported: '200', earned: '18.4', ...form }, { today: TODAY, readings: [r('2026-12', 1)] }); assert.deepEqual(m().value, { month: '2027-01-01', produced_kwh: 310.5, exported_kwh: 200, earned_cents: 1840 }); assert.deepEqual([m({ exported: '', earned: '' }).value.exported_kwh, m({ exported: '', earned: '' }).value.earned_cents], [0, 0]);
  assert.deepEqual([m({ month: '2027-13' }), m({ month: '2027-03' }), m({ month: '2026-12' }), m({ produced: '' }), m({ exported: 'x' }), m({ exported: '311' }), m({ earned: '-1' })].map(x => x.error?.replace('solar.error.', '')), ['month', 'month', 'taken', 'produced', 'exportedValue', 'exported', 'earned']); assert.equal(normalizeReading({ id: '2026-12', month: '2026-12', produced: '5' }, { today: TODAY, readings: [r('2026-12', 1)] }).error, undefined);
});

test('collegato a backup e cestino', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) for (const t of ['home_solar_systems', 'home_solar_readings']) assert.match(read(path), new RegExp(`'${t}'`), path + t);
  assert.match(read('lib/backup-restore.mjs'), /system_id: 'home_solar_systems'/);
});
