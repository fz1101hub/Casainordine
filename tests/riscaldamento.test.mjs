// Pellet, legna, GPL e gasolio (26 dicembre 2026; migrate_v110).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FUEL_UNIT, HEATING_FUELS, HEATING_UNITS, burnDays, heatingSummary, normalizeMove, normalizeStock, pendingHeating } from '../lib/heating.mjs';
import { heatingAlertCopy } from '../lib/heating-alerts.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2027-01-20', pellet = { id: 'p', name: 'Pellet', fuel: 'pellet', unit: 'bag', low_level: 10, remind: true };
let n = 0; const m = (kind, on_date, quantity, total_cents = null) => ({ id: `m${++n}`, stock_id: 'p', kind, on_date, quantity: String(quantity), total_cents, created_at: `${on_date}T10:00:0${n % 10}Z` });

test('quanto se ne consuma, quanto ne resta e quando finisce', () => {
  const s = heatingSummary(pellet, [m('delivery', '2026-10-31', 70, 37800), m('level', '2027-01-09', 35)], TODAY);
  assert.deepEqual([burnDays('pellet', '2026-10-31', '2027-01-09'), s.perDay, s.left, s.asOf, s.estimated], [70, 0.5, 29.5, '2027-01-09', true]); assert.deepEqual([s.lowOn, s.emptyOn, s.low], ['2027-02-28', '2027-03-20', false]);
  assert.deepEqual([s.year, s.price, s.change], [{ quantity: 70, cents: 37800 }, { cents: 540, on: '2026-10-31' }, null]);
  const more = heatingSummary(pellet, [m('delivery', '2025-10-31', 60, 30000), m('delivery', '2026-10-31', 70, 37800), m('level', '2026-12-31', 40), m('delivery', '2027-01-10', 10, 5670), m('level', '2027-01-20', 30)], TODAY); assert.equal(more.perDay, 1, 'le consegne in mezzo si sommano'); assert.deepEqual([more.left, more.estimated, more.change], [30, false, 5]);
});

test('d\'estate non si consuma, tranne il GPL', () => {
  assert.deepEqual([burnDays('pellet', '2026-04-30', '2026-09-30'), burnDays('pellet', '2026-04-29', '2026-10-01'), burnDays('lpg', '2026-06-01', '2026-06-11')], [0, 2, 10]);
  const moves = [m('level', '2026-03-31', 40), m('level', '2026-04-30', 10)], s = heatingSummary({ ...pellet, low_level: 5 }, moves, '2026-08-15'); assert.deepEqual([s.perDay, s.left, s.lowOn, s.emptyOn], [1, 10, '2026-10-05', '2026-10-10']);
  assert.equal(heatingSummary({ ...pellet, fuel: 'lpg' }, moves, '2026-05-05').left, 5);
});

test('casi strani: niente, solo una consegna, più di quanto dovrebbe essercene, finito', () => {
  assert.deepEqual([heatingSummary(pellet, [], TODAY).left, heatingSummary(pellet, [], TODAY).perDay, heatingSummary(pellet, [], TODAY).low], [null, null, false]); const one = heatingSummary(pellet, [m('delivery', '2026-12-01', 50)], TODAY); assert.deepEqual([one.left, one.perDay, one.counted, one.price], [50, null, false, null]);
  const up = heatingSummary(pellet, [m('level', '2026-12-01', 20), m('level', '2026-12-20', 45)], TODAY); assert.deepEqual([up.left, up.perDay], [45, null], 'mancava una consegna: non si inventa un consumo');
  const gone = heatingSummary(pellet, [m('level', '2026-11-01', 20), m('level', '2026-11-21', 0)], TODAY); assert.deepEqual([gone.left, gone.low, gone.emptyOn], [0, true, TODAY]); assert.equal(heatingSummary(pellet, [m('level', '2027-01-21', 5)], TODAY).left, null, 'le date future non contano');
});

test('avviso: sotto il limite o entro due settimane, una volta per conteggio, non con dati vecchi', () => {
  const soon = [m('level', '2027-01-01', 40), m('level', '2027-01-15', 20)]; const due = pendingHeating([pellet], soon, TODAY); assert.equal(due.length, 1); assert.deepEqual([due[0].event_date, due[0].left > 10], ['2027-01-15', true]);
  assert.equal(pendingHeating([{ ...pellet, remind: false }], soon, TODAY).length, 0); assert.equal(pendingHeating([pellet], [m('level', '2027-01-01', 80), m('level', '2027-01-15', 73)], TODAY).length, 0); assert.equal(pendingHeating([pellet], [m('level', '2026-11-01', 5)], TODAY).length, 0, 'nessuno scrive da due mesi: la stima non vale'); assert.equal(pendingHeating([pellet], [m('level', '2027-01-18', 10)], TODAY).length, 1); assert.equal(pendingHeating([pellet], [], TODAY).length, 0);
});

test('testi dell\'avviso in tutte le lingue', () => {
  assert.deepEqual(heatingAlertCopy({ name: 'Pellet', unit: 'bag', left: 12.5, emptyOn: '2027-02-01', supplier: 'Rossi' }), { title: 'Sta per finire: Pellet', body: 'Restano circa 12,5 sacchi · fino al 1 feb 2027 circa · Per riordinare: Rossi' });
  assert.deepEqual(heatingAlertCopy({ name: 'Pellet', unit: 'bag', left: 0 }), { title: 'Finito: Pellet', body: 'È ora di riordinare' });
  for (const lang of Object.keys(TRANSLATIONS)) for (const unit of HEATING_UNITS) for (const left of [0, 1, 20]) { const c = heatingAlertCopy({ name: 'X', unit, left, emptyOn: TODAY, supplier: '' }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|heating\.|\{/.test(c.title + c.body), lang + unit); }
  assert.throws(() => heatingAlertCopy({ name: '', left: 1 }), TypeError);
});

test('controlli prima di salvare', () => {
  const s = form => normalizeStock({ name: 'Pellet', fuel: 'pellet', unit: 'bag', low_level: '10', ...form }); assert.deepEqual([s().value.low_level, s({ low_level: '' }).value.low_level, s({ unit: 'boh', fuel: 'lpg' }).value.unit, s().value.remind, s({ remind: false }).value.remind], [10, 0, 'litre', true, false]); assert.ok(HEATING_FUELS.every(f => HEATING_UNITS.includes(FUEL_UNIT[f])));
  assert.deepEqual([s({ name: ' ' }), s({ low_level: '-1' }), s({ phone: 'boh' })].map(r => r.error?.replace('heating.error.', '')), ['name', 'low', 'phone']);
  const v = form => normalizeMove({ kind: 'delivery', on_date: TODAY, quantity: '70', total: '378', ...form }, { today: TODAY }); assert.deepEqual(v().value, { kind: 'delivery', on_date: TODAY, quantity: 70, total_cents: 37800 }); assert.deepEqual([v({ total: '' }).value.total_cents, v({ kind: 'level', quantity: '0' }).value.quantity, v({ kind: 'level' }).value.total_cents], [null, 0, null]);
  assert.deepEqual([v({ on_date: '2027-01-21' }), v({ quantity: '0' }), v({ quantity: '' }), v({ kind: 'level', quantity: '' }), v({ total: '-1' })].map(r => r.error?.replace('heating.error.', '')), ['date', 'quantity', 'quantity', 'quantity', 'total']);
});

test('collegate a backup, cestino, notifiche e lavoro giornaliero', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) for (const t of ['home_heating_stocks', 'home_heating_moves']) assert.match(read(path), new RegExp(`'${t}'`), path + t);
  assert.match(read('lib/backup-restore.mjs'), /stock_id: 'home_heating_stocks'/); assert.match(read('lib/push-preferences.mjs'), /heating:'push_heating'/); assert.match(read('app/HomeExtra.jsx'), /'push_heating'/); assert.match(read('lib/daily-jobs.mjs'), /processHeatingAlerts\(admin,today/);
});
