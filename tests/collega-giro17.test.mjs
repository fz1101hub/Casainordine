// Mutuo, abbonamenti, riscaldamento e fotovoltaico nella previsione, nel resoconto e nel budget (27 dicembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { alreadyListed, budgetPlanned, mortgageDues, sameName, subscriptionCharges } from '../lib/planned-costs.mjs';
import { spendingForecast } from '../lib/spending-forecast.mjs';
import { comparableSpending, forecastChange, nextYearForecast } from '../lib/year-forecast.mjs';
import { yearReport } from '../lib/year-report.mjs';
import { loadYearSources } from '../lib/year-recap.mjs';

const loan = { id: 'm', name: 'Mutuo casa', bank: 'Banca Alfa', principal_cents: 1200000, annual_rate: 0, months: 12, first_on: '2026-07-31' };
const sub = (extra = {}) => ({ id: 's', name: 'Netflix', price_cents: 1300, every_months: 1, renews_on: '2026-10-05', trial_until: null, cancelled_on: null, old_price_cents: null, price_changed_on: null, created_at: '2026-09-20T10:00:00Z', ...extra });

test('lo stesso nome, a parole intere', () => {
  assert.ok(sameName('Netflix', 'Abbonamento NETFLIX')); assert.ok(sameName('Caffè & Co.', 'caffe co')); assert.ok(!sameName('Net', 'Netflix')); assert.ok(!sameName('', 'Netflix')); assert.ok(!sameName('TV', 'TV'), 'troppo corto per esserne sicuri');
});
test('una bolletta uguale conta una volta sola: nome, importo vicino, stesso periodo', () => {
  const due = { date: '2026-08-31', cents: 100000, names: ['Mutuo casa', 'Banca Alfa'], loan: true };
  assert.ok(alreadyListed(due, [{ label: 'Rata Banca Alfa', cents: 100500, date: '2026-09-02' }])); assert.ok(alreadyListed(due, [{ label: 'Prestito', cents: 99000, date: null }]));
  assert.ok(!alreadyListed(due, [{ label: 'Banca Alfa: canone', cents: 500, date: '2026-08-31' }]), 'importo lontano'); assert.ok(!alreadyListed(due, [{ label: 'Banca Alfa', cents: 100000, date: '2026-10-31' }]), 'un altro mese'); assert.ok(!alreadyListed({ ...due, loan: false }, [{ label: 'Mutuo zia', cents: 100000, date: '2026-08-31' }]));
});
test('rate del mutuo fra due date', () => {
  assert.deepEqual(mortgageDues([loan], [], '2026-08-01', '2026-09-30').map(x => [x.date, x.cents]), [['2026-08-31', 100000], ['2026-09-30', 100000]]);
  assert.equal(mortgageDues([loan], [{ id: 'x', mortgage_id: 'm', kind: 'extra', on_date: '2026-08-01', amount_cents: 1100000, effect: 'shorter' }], '2026-08-01', '2027-12-31').length, 0, 'estinto prima: niente rate');
});
test('pagamenti degli abbonamenti: da quando si conoscono, prova gratuita, disdetta, aumento', () => {
  const days = (s, from = '2026-01-01', to = '2026-12-31') => subscriptionCharges([s], from, to).map(x => [x.date.slice(5), x.cents]);
  assert.deepEqual(days(sub()), [['10-05', 1300], ['11-05', 1300], ['12-05', 1300]], 'prima di averlo segnato non si inventa niente');
  assert.deepEqual(days(sub({ cancelled_on: '2026-11-05' })), [['10-05', 1300]]);
  assert.deepEqual(days(sub({ old_price_cents: 1000, price_changed_on: '2026-11-20' })), [['10-05', 1000], ['11-05', 1000], ['12-05', 1300]]);
  assert.deepEqual(days(sub({ trial_until: '2026-11-05' })), [['11-05', 1300], ['12-05', 1300]]); assert.deepEqual(days(sub({ trial_until: '2026-11-10' })), [['11-10', 1300], ['12-05', 1300]], 'finita la prova si paga quel giorno');
  assert.deepEqual(days(sub({ trial_until: '2026-11-03' })), [['11-05', 1300], ['12-05', 1300]], 'il rinnovo è subito dopo: una volta sola');
  assert.deepEqual(days(sub({ price_cents: 0 })), []); assert.deepEqual(days(sub({ every_months: 12, renews_on: '2024-12-20', created_at: '2026-01-01T10:00:00Z' })), [['12-20', 1300]]);
});
test('previsione: le due parti nuove, senza contare due volte', () => {
  const base = { today: '2026-12-10', months: 2, mortgages: [loan], subscriptions: [sub()] }, f = spendingForecast(base);
  assert.deepEqual(f.months.map(m => [m.mortgages, m.subscriptions, m.total]), [[100000, 1300, 101300], [100000, 1300, 101300]]); assert.deepEqual(f.months[0].items.map(i => i.label), ['Mutuo casa', 'Netflix']);
  const bills = [{ id: 'b', title: 'Netflix', supplier: '', category: 'Altro', amount: 12.99, due_date: '2026-12-05' }], plans = [{ id: 'p', title: 'Mutuo' }], installments = [{ plan_id: 'p', label: 'Gennaio', due_on: '2027-01-31', amount_cents: 100000 }];
  assert.deepEqual(spendingForecast({ ...base, bills, plans, installments }).months.map(m => [m.bills, m.installments, m.mortgages, m.subscriptions]), [[1299, 0, 100000, 0], [0, 100000, 0, 1300]]);
  assert.equal(spendingForecast({ today: '2026-12-10', months: 2 }).total, 0);
});
test('anno prossimo: il confronto con quest\'anno lascia fuori gli abbonamenti', () => {
  const f = nextYearForecast({ today: '2026-12-10', mortgages: [loan], subscriptions: [sub()] }); assert.equal(f.parts.mortgages, 6 * 100000); assert.equal(f.parts.subscriptions, 12 * 1300);
  const report = yearReport({ mortgages: [loan], subscriptions: [sub()] }, 2026, '2026-12-31'); assert.equal(comparableSpending(report), 600000); assert.equal(forecastChange(f, report), 0);
});
test('resoconto: rate e rinnovi già passati, consegne, fotovoltaico', () => {
  const heatingStocks = [{ id: 'h', name: 'Pellet', supplier: 'Brico' }], heatingMoves = [{ id: '1', stock_id: 'h', kind: 'delivery', on_date: '2026-10-01', total_cents: 40000 }, { id: '2', stock_id: 'h', kind: 'level', on_date: '2026-11-01', total_cents: null }, { id: '3', stock_id: 'h', kind: 'delivery', on_date: '2025-10-01', total_cents: 20000 }];
  const solarReadings = [{ month: '2026-05-01', produced_kwh: '420.4', exported_kwh: 200, earned_cents: 1500 }, { month: '2025-05-01', produced_kwh: 1, exported_kwh: 0, earned_cents: 0 }];
  const sources = { mortgages: [loan], subscriptions: [sub()], heatingStocks, heatingMoves, solarReadings }, r = yearReport(sources, 2026, '2026-12-10');
  assert.deepEqual(r.areas.map(a => [a.area, a.cents, a.previous]), [['mortgages', 500000, 0], ['subscriptions', 3900, 0], ['heating', 40000, 20000]], 'la rata del 31 dicembre non è ancora passata');
  assert.deepEqual(r.solar, { months: 1, produced: 420, exported: 200, earned: 1500 }); assert.equal(yearReport({}, 2026, '2026-12-10').solar, null);
  const paid = yearReport({ ...sources, expenses: [{ amount: 390, incurred_on: '2026-10-03', category: 'Casa', title: 'Pellet Brico' }] }, 2026, '2026-12-10'); assert.equal(paid.areas.find(a => a.area === 'heating').cents, 0, 'il pellet già scritto fra le spese non si conta due volte');
  assert.equal(yearReport(sources, 2025, '2026-12-10').total, 20000);
});
test('budget del mese: fino a oggi, e senza le spese già scritte', () => {
  const sources = { mortgages: [loan], subscriptions: [sub()], heatingStocks: [{ id: 'h', name: 'Pellet', supplier: '' }], heatingMoves: [{ stock_id: 'h', kind: 'delivery', on_date: '2026-10-01', total_cents: 40000 }] };
  assert.deepEqual(budgetPlanned(sources, [], '2026-10', '2026-12-10'), { mortgages: 1000, subscriptions: 13, policies: 0, fines: 0, heating: 400 }); assert.deepEqual(budgetPlanned(sources, [], '2026-12', '2026-12-10'), { mortgages: 0, subscriptions: 13, policies: 0, fines: 0, heating: 0 }); assert.deepEqual(budgetPlanned(sources, [], '2027-02', '2026-12-10'), { mortgages: 0, subscriptions: 0, policies: 0, fines: 0, heating: 0 });
  assert.equal(budgetPlanned(sources, [{ title: 'Netflix', amount: 13, incurred_on: '2026-10-05' }], '2026-10', '2026-12-10').subscriptions, 0); assert.deepEqual(budgetPlanned(undefined, [], '2026-10', '2026-12-10'), { mortgages: 0, subscriptions: 0, policies: 0, fines: 0, heating: 0 });
});
test('l\'email del resoconto legge le stesse tabelle', async () => {
  const data = { home_mortgages: [{ ...loan, home_id: 'h', user_id: 'u' }], home_mortgage_extras: [{ id: 'e', mortgage_id: 'm', kind: 'rate', on_date: '2026-08-01', rate: 1 }], home_subscriptions: [{ ...sub(), home_id: 'h', user_id: 'u' }], home_heating_stocks: [{ id: 'k', home_id: 'h', user_id: 'u', name: 'Pellet' }], home_heating_moves: [{ id: 'd', stock_id: 'k', kind: 'delivery', on_date: '2026-10-01', total_cents: 100 }] };
  const admin = { from(table) { let person = false; const answer = () => ({ data: person ? [] : data[table] || [], error: null, count: 1 }); const q = new Proxy({}, { get: (_, name) => (name === 'then' ? (ok, no) => Promise.resolve(answer()).then(ok, no) : (...args) => { if (name === 'is') person = true; return q; }) }); return q; } };
  const space = (await loadYearSources(admin, { userIds: ['u'], homeIds: ['h'], year: 2026 })).get('h:h'); assert.deepEqual(['mortgages', 'mortgageExtras', 'subscriptions', 'heatingStocks', 'heatingMoves'].map(k => space[k].length), [1, 1, 1, 1, 1]);
});
