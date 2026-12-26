// Rifornimenti e consumi dell'auto (26 dicembre 2026; migrate_v102).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fuelAverage, fuelLegs, fuelYear, normalizeFuel, vehicleCosts } from '../lib/fuel.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2027-01-20';
const log = (id, on_date, km, quantity, total_cents, extra = {}) => ({ id, vehicle_id: 'v', on_date, km, unit: 'l', quantity, total_cents, full_tank: true, ...extra });
const logs = [log('c', '2027-01-15', 11200, 30, 5400), log('a', '2026-12-01', 10000, 40, 7200), log('b', '2026-12-20', 10500, 10, 1800, { full_tank: false }), log('b2', '2026-12-28', 10800, 38, 6840)];

test('da un pieno all\'altro: i rifornimenti a metà si sommano al pieno dopo', () => {
  assert.deepEqual(fuelLegs(logs).map(l => [l.from.id, l.to.id, l.km, l.quantity, Math.round(l.per100 * 100) / 100]), [['a', 'b2', 800, 48, 6], ['b2', 'c', 400, 30, 7.5]]);
  const avg = fuelAverage(logs); assert.deepEqual([avg.km, avg.quantity, avg.per100, Math.round(avg.kmPerUnit * 100) / 100, avg.last.to.id], [1200, 78, 6.5, 15.38, 'c']);
  assert.equal(fuelAverage([logs[1]]), null, 'un pieno solo non basta'); assert.equal(fuelAverage([logs[1], logs[2]]), null, 'il secondo non è un pieno');
  assert.deepEqual(fuelLegs([logs[1], log('x', '2026-12-02', 10000, 1, 100)]), [], 'stessi chilometri: niente divisioni per zero');
});

test('ibrida: litri e kWh non si mescolano', () => {
  const hybrid = [...logs, log('e1', '2026-12-05', 10100, 10, 400, { unit: 'kwh' }), log('e2', '2026-12-15', 10200, 15, 600, { unit: 'kwh' })];
  assert.equal(fuelAverage(hybrid).per100, 6.5); assert.equal(fuelAverage(hybrid, 'kwh').per100, 15);
});

test('un anno: spesa, prezzo medio e costo al chilometro', () => {
  const year = fuelYear(logs, TODAY);
  assert.deepEqual([year.count, year.cents, year.km], [4, 21240, 1200]); assert.equal(Math.round(year.perKm * 1e4), Math.round((21240 - 7200) / 100 / 1200 * 1e4), 'il primo pieno è per la strada dopo');
  assert.equal(Math.round(year.prices[0].price * 1000), 1800);
  const older = fuelYear([log('z', '2025-12-01', 9000, 40, 7000), ...logs], TODAY); assert.deepEqual([older.km, older.cents, older.perKm], [2200, 21240, 212.4 / 2200], 'da quello prima del periodo');
  assert.equal(fuelYear([], TODAY), null); assert.equal(fuelYear([logs[1]], TODAY).perKm, null);
});

test('le altre spese: bollo, assicurazione e tagliando di quel veicolo, anche quelle che si ripetono', () => {
  const deadlines = [{ vehicle_id: 'v', bill_id: 'b1', utility_id: 'u1' }, { vehicle_id: 'altro', bill_id: 'b3', utility_id: null }];
  const bills = [{ id: 'b1', due_date: '2026-06-01', amount: 200.5 }, { id: 'b2', utility_id: 'u1', due_date: '2027-01-10', amount: 210 }, { id: 'b3', due_date: '2026-06-01', amount: 99 }, { id: 'b4', due_date: '2026-06-01', amount: 50 }, { id: 'b5', utility_id: 'u1', due_date: '2027-06-01', amount: 220 }];
  assert.deepEqual(vehicleCosts('v', deadlines, bills, TODAY), { count: 2, cents: 41050 }); assert.deepEqual(vehicleCosts('x', deadlines, bills, TODAY), { count: 0, cents: 0 });
});

test('controlli: chilometri in ordine con le date', () => {
  const check = form => normalizeFuel({ on_date: '2027-01-18', km: '11.600', quantity: '35,5', total: '63,90', unit: 'l', full_tank: true, ...form }, { today: TODAY, logs });
  assert.deepEqual(check().value, { on_date: '2027-01-18', km: 11600, unit: 'l', quantity: 35.5, total_cents: 6390, full_tank: true, station: '', notes: '' });
  assert.deepEqual([check({ km: '11000' }), check({ on_date: '2026-12-10', km: '10900' })], [{ error: 'fuel.error.kmLow', params: { km: 11200, date: '2027-01-15' } }, { error: 'fuel.error.kmHigh', params: { km: 10500, date: '2026-12-20' } }]);
  assert.deepEqual([check({ on_date: '2027-01-21' }).error, check({ km: '' }).error, check({ quantity: '0' }).error, check({ total: 'x' }).error], ['fuel.error.date', 'fuel.error.km', 'fuel.error.quantity', 'fuel.error.total']);
  assert.equal(check({ id: 'c', km: '11100' }).value.km, 11100, 'modificando, non si confronta con sé stesso'); assert.equal(check({ on_date: '2027-01-15', km: '11150' }).value.km, 11150, 'due nello stesso giorno');
});

test('collegato a backup, cestino e testi', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) assert.match(read(path), /'home_fuel_logs'/, path);
  for (const lang of Object.keys(TRANSLATIONS)) for (const key of ['news.title.fuel', 'news.item.fuel', 'undo.kind.home_fuel_logs', 'history.table.home_fuel_logs', 'fuel.title']) assert.ok(TRANSLATIONS[lang][key], lang + key);
});
