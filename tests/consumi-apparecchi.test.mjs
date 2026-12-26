// Quanto consuma ogni cosa (26 dicembre 2026; migrate_v104).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APPLIANCE_KINDS, APPLIANCE_PRESETS, applianceReport, billPrice, householdKwh, normalizeAppliance, normalizePrice, presetOf, onceCost, yearlyUse } from '../lib/appliances.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2027-02-10', near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`);
const tv = { id: 't', name: 'TV', mode: 'hours', quantity: 1, watts: 100, hours_per_day: 4, days_per_week: 7, months_per_year: 12, standby_watts: 0.5 };
const washer = { id: 'w', name: 'Lavatrice', mode: 'cycles', quantity: 1, kwh_per_cycle: '0.8', cycles_per_week: '3.5', months_per_year: 12, standby_watts: 0 }, fridge = { id: 'f', name: 'Frigo', mode: 'label', quantity: 2, kwh_year: '250.0', months_per_year: 12, standby_watts: 3 };

test('un anno per ogni modo di dirlo', () => {
  const use = yearlyUse(tv); near(use.active, 146); near(use.standby, 0.0005 * (8760 - 1460)); near(use.total, use.active + use.standby);
  near(yearlyUse(washer).total, 0.8 * 3.5 / 7 * 365); assert.deepEqual(yearlyUse(fridge), { active: 500, standby: 0, total: 500 }, 'con l\'etichetta l\'attesa è già compresa');
  near(yearlyUse({ ...tv, months_per_year: 3, standby_watts: 0 }).total, 36.5); near(yearlyUse({ ...tv, days_per_week: 5, standby_watts: 0 }).total, 146 * 5 / 7);
  assert.equal(yearlyUse({ ...tv, hours_per_day: 24 }).standby, 0, 'sempre acceso: mai in attesa');
});

test('dal più caro, con costi, attesa e parte del totale', () => {
  const r = applianceReport([tv, washer, fridge], { price: 0.3 });
  assert.deepEqual(r.rows.map(x => x.row.id), ['f', 't', 'w']); near(r.rows[0].cost, 150); near(r.rows.reduce((s, x) => s + x.share, 0), 1); near(r.cost, r.total * 0.3); near(r.standbyCost, 3.65 * 0.3);
  const none = applianceReport([tv]); assert.deepEqual([none.cost, none.rows[0].cost], [null, null]); assert.deepEqual(applianceReport([]), { total: 0, standby: 0, cost: null, standbyCost: null, rows: [] });
  near(onceCost(tv, 0.3).cost, 0.03); assert.equal(onceCost(washer, 0.3).per, 'cycle'); near(onceCost(washer, 0.3).cost, 0.24); assert.deepEqual([onceCost(fridge, 0.3), onceCost(tv, null)], [null, null]);
});

const bill = (start, end, kwh, extra) => ({ id: start, category: 'Luce', supplier: 'Enel', amount: kwh * 0.28, due_date: end, period_start: start, period_end: end, consumption_value: kwh, consumption_unit: 'kWh', ...extra });
const months = n => Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2027, 0 - i, 1)), last = new Date(Date.UTC(2027, 1 - i, 0)); return bill(d.toISOString().slice(0, 10), last.toISOString().slice(0, 10), 200); });
test('prezzo e consumo di casa dalle bollette', () => {
  near(billPrice(months(4), TODAY), 0.28); assert.equal(billPrice([], TODAY), null);
  assert.deepEqual(householdKwh(months(12), TODAY), { months: 12, kwh: 2400 }); assert.deepEqual(householdKwh(months(4), TODAY), { months: 4, kwh: 2400 }, 'quattro mesi: stima di un anno');
  assert.equal(householdKwh(months(2), TODAY), null); assert.equal(householdKwh(months(12).map(b => ({ ...b, period_start: null })), TODAY), null, 'senza periodo non si sa quanti mesi copre'); assert.equal(householdKwh(months(4).map(b => ({ ...b, is_estimate: true })), TODAY), null);
  assert.deepEqual(householdKwh([...months(14), bill('2027-02-01', '2027-02-09', 900)], TODAY), { months: 12, kwh: 2400 }, 'il mese in corso e quelli di più di un anno fa no');
});

test('valori di partenza: tutti salvabili e con un nome in ogni lingua', () => {
  for (const kind of APPLIANCE_KINDS) {
    if (kind !== 'other') { const { value, error } = normalizeAppliance({ kind, name: 'x', ...presetOf(kind) }); assert.equal(error, undefined, kind); const kwh = yearlyUse(value).total; assert.ok(kwh > 10 && kwh < 1500, `${kind}: ${kwh}`); }
    for (const lang of Object.keys(TRANSLATIONS)) assert.ok(TRANSLATIONS[lang][`appliances.kind.${kind}`], lang + kind);
  }
  assert.equal(APPLIANCE_PRESETS.fridge.mode, 'label'); assert.equal(presetOf('boh').watts, '');
});

test('controlli prima di salvare', () => {
  const check = form => normalizeAppliance({ ...presetOf('tv'), kind: 'tv', name: 'TV', ...form });
  assert.deepEqual([check({ name: ' ' }), check({ watts: '' }), check({ hours_per_day: '25' }), check({ days_per_week: 8 }), check({ quantity: '0' }), check({ months_per_year: 13 }), check({ standby_watts: '501' }), check({ mode: 'label' }), check({ mode: 'cycles' }), check({ mode: 'cycles', kwh_per_cycle: '1' })].map(r => r.error?.replace('appliances.error.', '')), ['name', 'watts', 'hours', 'days', 'quantity', 'months', 'standby', 'kwhYear', 'kwhCycle', 'cycles']);
  const { value } = check({ mode: 'cycles', kwh_per_cycle: '0.805', cycles_per_week: '3,5', kind: 'boh' }); assert.deepEqual([value.kwh_per_cycle, value.cycles_per_week, value.watts, value.hours_per_day, value.kind], [0.805, 3.5, null, null, 'other'], 'tre decimali; i campi dell\'altro modo si svuotano');
  assert.equal(check({ standby_watts: '' }).value.standby_watts, 0); assert.deepEqual([normalizePrice('0,2875'), normalizePrice('0'), normalizePrice('9'), normalizePrice(null), normalizePrice('x')], [0.2875, null, null, null, null]);
});

test('collegato a backup, cestino e testi', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) assert.match(read(path), /'home_appliances'/, path);
  assert.match(read('app/HomeExtra.jsx'), /<Appliances /);
});
