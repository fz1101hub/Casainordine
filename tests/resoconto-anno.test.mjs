import test from 'node:test';
import assert from 'node:assert/strict';
import { change, punctuality, reportYears, spendingEntries, yearConsumption, yearReport } from '../lib/year-report.mjs';

const bill = (id, category, amount, due, paid, extra = {}) => ({ id, category, amount, due_date: due, paid_at: paid, title: id, supplier: 'Fornitore', ...extra });

test('resoconto: variazione intera rispetto all\'anno prima, niente se prima non c\'era niente', () => {
  assert.equal(change(110, 100), 10);
  assert.equal(change(50, 200), -75);
  assert.equal(change(100, 0), null);
});

test('resoconto: le spese di ogni sezione diventano voci con il giorno del pagamento (a Roma)', () => {
  const entries = spendingEntries({
    bills: [bill('b1', 'Luce', '84.50', '2026-01-10', '2025-12-31T23:30:00Z'), bill('b2', 'Gas', 50, '2026-02-01', null), bill('b3', 'Acqua', 0, '2026-02-01', '2026-01-20T10:00:00Z')],
    expenses: [{ id: 'e1', amount: 30.2, incurred_on: '2026-03-04', category: 'Spesa' }],
    installments: [{ id: 'i1', plan_id: 'p1', amount_cents: 12000, paid_cents: 10000, paid_on: '2026-04-01' }, { id: 'i2', plan_id: 'p1', amount_cents: 12000, paid_on: null }],
    plans: [{ id: 'p1', title: 'Retta' }],
    healthExpenses: [{ id: 'h1', amount_cents: 2550, spent_on: '2026-05-02', kind: 'pharmacy' }],
    petLog: [{ id: 'l1', cost_cents: 4000, done_on: '2026-06-03' }, { id: 'l2', cost_cents: 0, done_on: '2026-06-04' }],
    projectExpenses: [{ id: 'x1', amount: '1200', paid_on: '2026-07-01' }],
  });
  assert.deepEqual(entries.map(e => [e.area, e.date, e.cents, e.group]), [
    ['bills', '2026-01-01', 8450, 'Luce'], // pagata alle 00:30 del 1° gennaio, ora di Roma
    ['home', '2026-03-04', 3020, 'Spesa'],
    ['installments', '2026-04-01', 10000, 'Retta'], // quanto pagato davvero
    ['health', '2026-05-02', 2550, 'pharmacy'],
    ['pets', '2026-06-03', 4000, ''],
    ['projects', '2026-07-01', 120000, ''],
  ]);
});

test('resoconto: bollette pagate in tempo, in ritardo, scadute e ancora da pagare', () => {
  const bills = [
    bill('a', 'Luce', 10, '2026-03-10', '2026-03-10T21:00:00Z'), // 22:00 a Roma: in tempo
    bill('b', 'Luce', 10, '2026-03-10', '2026-03-10T23:30:00Z'), // 00:30 dell'11 a Roma: in ritardo
    bill('c', 'Gas', 10, '2026-11-20', null),
    bill('d', 'Gas', 10, '2026-12-20', null),
    bill('e', 'Gas', 10, '2025-12-20', '2025-12-01T10:00:00Z'), // altro anno
  ];
  assert.deepEqual(punctuality(bills, 2026, '2026-12-01'), { onTime: 1, late: 1, overdue: 1, open: 1, paid: 2, share: 50 });
  assert.equal(punctuality([], 2026, '2026-12-01').share, null);
});

test('resoconto: consumi per tipo e unità, con la parte di ogni anno dei periodi a cavallo', () => {
  const bills = [
    bill('l1', 'Luce', 100, '2026-02-10', null, { consumption_value: 300, consumption_unit: 'kWh', period_start: '2026-01-01', period_end: '2026-01-31' }),
    bill('l0', 'Luce', 100, '2025-02-10', null, { consumption_value: 200, consumption_unit: 'kWh', period_start: '2025-01-01', period_end: '2025-01-31' }),
    // Dicembre 2025 e gennaio 2026 (31 + 31 giorni): metà per anno.
    bill('g1', 'Gas', 100, '2026-02-10', null, { consumption_value: 124, consumption_unit: 'Smc', period_start: '2025-12-01', period_end: '2026-01-31' }),
  ];
  const rows = yearConsumption(bills, 2026);
  const luce = rows.find(r => r.category === 'Luce'), gas = rows.find(r => r.category === 'Gas');
  assert.deepEqual([luce.value, luce.previous, luce.change, luce.unit], [300, 200, 50, 'kWh']);
  assert.deepEqual([gas.value, gas.previous, gas.unit], [62, 62, 'Smc']);
});

test('resoconto: totale, aree, mesi, mese più caro, bollette per tipo e 730 senza somme doppie', () => {
  const sources = {
    bills: [
      bill('b1', 'Luce', 100, '2026-01-20', '2026-01-15T10:00:00Z'),
      bill('b2', 'Luce', 80, '2025-01-20', '2025-01-15T10:00:00Z'),
      bill('b3', 'Gas', 300, '2026-02-20', '2026-02-18T10:00:00Z'),
      bill('b4', 'Internet', 30, '2025-03-01', '2025-03-01T10:00:00Z'),
    ],
    healthExpenses: [{ id: 'h1', amount_cents: 5000, spent_on: '2026-02-02', kind: 'visit' }],
    taxItems: [{ tax_year: 2026, amount_cents: 5000 }, { tax_year: 2025, amount_cents: 999 }],
  };
  const r = yearReport(sources, 2026, '2026-12-01');
  assert.equal(r.total, 45000);
  assert.equal(r.previous, 11000);
  assert.equal(r.change, 309);
  assert.deepEqual(r.areas.map(a => [a.area, a.cents, a.previous, a.share]), [['bills', 40000, 11000, 89], ['health', 5000, 0, 11]]);
  assert.equal(r.months.length, 12);
  assert.deepEqual(r.top, { month: '2026-02', cents: 35000 });
  assert.deepEqual(r.billCategories.map(c => [c.category, c.cents, c.previous, c.change]), [['Gas', 30000, 0, null], ['Luce', 10000, 8000, 25], ['Internet', 0, 3000, -100]]);
  assert.deepEqual(r.deductible, { cents: 5000, count: 1 }); // la spesa sanitaria resta contata una volta sola nel totale
  assert.equal(r.partial, true);
  assert.equal(yearReport(sources, 2025, '2026-12-01').partial, false);
  assert.equal(yearReport({}, 2026, '2026-12-01').top, null);
});

test('resoconto: anni da proporre (in corso, precedente e quelli con bollette)', () => {
  assert.deepEqual(reportYears([], '2026-12-01'), [2026, 2025]);
  assert.deepEqual(reportYears([bill('x', 'Luce', 1, '2023-05-01', '2023-05-02T10:00:00Z'), bill('y', 'Luce', 1, '2030-01-01', null)], '2026-12-01'), [2026, 2025, 2023]);
});
