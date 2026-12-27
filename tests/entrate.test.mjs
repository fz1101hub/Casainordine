// Entrate e bilancio del mese (lib/income.mjs, migrate_v111).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonth, balanceHistory, monthBalance, monthEnd, monthIncomes, normalizeIncome, normalizeReal, payDay, rentsToAdd } from '../lib/income.mjs';

const TODAY = '2027-06-15';
const pay = (extra = {}) => ({ id: 'a', name: 'Stipendio', who: 'Anna', kind: 'salary', amount_cents: 165000, every_months: 1, starts_on: '2027-01-31', ends_on: null, ...extra });

test('mesi e giorno in cui arriva', () => {
  assert.deepEqual([addMonth('2027-01', -1), addMonth('2026-11', 3), monthEnd('2028-02')], ['2026-12', '2027-02', '2028-02-29']);
  assert.deepEqual([payDay(pay(), '2027-02'), payDay(pay(), '2027-03'), payDay(pay(), '2026-12')], ['2027-02-28', '2027-03-31', null], 'il 31 torna 31');
  assert.deepEqual([payDay(pay({ every_months: 12, starts_on: '2026-12-15' }), '2027-12'), payDay(pay({ every_months: 12, starts_on: '2026-12-15' }), '2027-06'), payDay(pay({ every_months: 0 }), '2027-01'), payDay(pay({ every_months: 0 }), '2027-02')], ['2027-12-15', null, '2027-01-31', null]);
  assert.equal(payDay(pay({ ends_on: '2027-03-30' }), '2027-03'), null, 'finita il giorno prima');
});
test('le entrate di un mese: previsto, importo vero, anche fuori programma', () => {
  const entries = [{ id: 'e', income_id: 'a', month: '2027-06-01', amount_cents: 172000 }, { id: 'f', income_id: 'b', month: '2027-06-01', amount_cents: 0 }, { id: 'g', income_id: 'c', month: '2027-06-01', amount_cents: 30000 }];
  const list = monthIncomes([pay(), pay({ id: 'b', name: 'Affitto', starts_on: '2027-01-05' }), pay({ id: 'c', name: 'Premio', every_months: 12, starts_on: '2027-01-20' })], entries, '2027-06');
  assert.deepEqual(list.map(x => [x.income.name, x.date, x.cents, x.real]), [['Premio', '2027-06-01', 30000, true], ['Affitto', '2027-06-05', 0, true], ['Stipendio', '2027-06-30', 172000, true]]);
  assert.deepEqual(monthIncomes([pay()], entries, '2027-05').map(x => [x.cents, x.real]), [[165000, false]]); assert.deepEqual(monthIncomes([], [], '2027-05'), []);
});

const bill = (id, title, amount, due_date, paid_at = null, extra) => ({ id, title, supplier: title, category: 'Altro', amount, due_date, paid_at, ...extra });
const data = {
  incomes: [pay()], entries: [], utilities: [],
  bills: [bill('1', 'Luce', 60, '2027-06-10', '2027-06-08T10:00:00Z'), bill('2', 'Gas', 40, '2027-06-25'), bill('3', 'Acqua', 30, '2027-05-20'), bill('4', 'Stima', 99, '2027-05-20', null, { is_estimate: true }), bill('5', 'Internet', 25, '2027-07-05', '2027-06-12T10:00:00Z')],
  sources: { solarReadings: [{ month: '2027-06-01', earned_cents: 1500 }], expenses: [{ title: 'Spesa', category: 'Casa', amount: 100, incurred_on: '2027-06-03' }], plans: [{ id: 'p', title: 'Retta' }], installments: [], upcoming: [{ plan_id: 'p', label: 'Giugno', due_on: '2027-06-28', amount_cents: 20000 }],
    mortgages: [{ id: 'm', name: 'Mutuo', bank: '', principal_cents: 1200000, annual_rate: 0, months: 12, first_on: '2027-06-10' }], mortgageExtras: [], subscriptions: [] },
};
test('il mese in corso: già uscito, da pagare, scadute, e quanto resta', () => {
  const b = monthBalance(data, '2027-06', TODAY);
  assert.equal(b.state, 'current'); assert.equal(b.in, 166500); assert.equal(b.solar, 1500);
  assert.deepEqual(b.areas, [{ area: 'mortgages', cents: 100000 }, { area: 'home', cents: 10000 }, { area: 'bills', cents: 8500 }], 'Internet pagato a giugno conta a giugno');
  assert.deepEqual(b.toPay.map(x => [x.label, x.cents, Boolean(x.late)]), [['Acqua', 3000, true], ['Gas', 4000, false], ['Retta · Giugno', 20000, false]]);
  assert.deepEqual([b.spent, b.due, b.out, b.left], [118500, 27000, 145500, 21000]);
});
test('la rata del mutuo con la bolletta ancora da pagare conta una volta sola', () => {
  const b = monthBalance({ ...data, bills: [bill('9', 'Mutuo di giugno', 1000, '2027-06-10')] }, '2027-06', TODAY);
  assert.equal(b.areas.some(a => a.area === 'mortgages'), false); assert.deepEqual(b.toPay.filter(x => x.cents === 100000).length, 1);
});
test('mesi passati e futuri', () => {
  const past = monthBalance(data, '2027-05', TODAY); assert.deepEqual([past.state, past.in, past.out, past.toPay.length], ['past', 165000, 0, 0]);
  const future = monthBalance(data, '2027-07', TODAY); assert.deepEqual([future.state, future.spent, future.due], ['future', 0, 100000], 'la bolletta di luglio è già pagata');
  assert.equal(monthBalance({ incomes: [], entries: [], bills: [] }, '2027-06', TODAY).left, 0);
});
test('gli ultimi sei mesi e la media dei mesi finiti', () => {
  const h = balanceHistory(data, '2027-06', TODAY); assert.deepEqual(h.rows.map(r => r.month), ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']); assert.equal(h.months, 5); assert.equal(h.average, 165000); assert.equal(h.max, 166500);
  assert.equal(balanceHistory({ incomes: [], entries: [], bills: [] }, '2027-06', TODAY).average, null);
});
test('gli affitti da proporre', () => {
  const lease = { id: 'l', property_label: 'Bilocale', rent: 600, start_on: '2026-09-01', end_on: null, status: 'active' };
  assert.deepEqual(rentsToAdd([lease, { ...lease, id: 'x', status: 'invited' }, { ...lease, id: 'y', end_on: '2027-01-01' }], [], TODAY), [{ id: 'l', name: 'Bilocale', kind: 'rent', amount: 600, starts_on: '2026-09-01', ends_on: '' }]);
  assert.deepEqual(rentsToAdd([lease], [pay({ kind: 'rent', amount_cents: 60000 })], TODAY), [], 'già fra le entrate');
});
test('controlli prima di salvare', () => {
  const ok = { name: ' Stipendio ', amount: '1650,50', every_months: 1, starts_on: '2027-01-27' };
  assert.deepEqual(normalizeIncome(ok).value, { name: 'Stipendio', kind: 'other', who: '', amount_cents: 165050, every_months: 1, starts_on: '2027-01-27', ends_on: null, notes: '' });
  assert.equal(normalizeIncome({ ...ok, name: ' ' }).error, 'income.error.name'); for (const amount of ['', '0', '-1', 'x']) assert.equal(normalizeIncome({ ...ok, amount }).error, 'income.error.amount');
  assert.equal(normalizeIncome({ ...ok, starts_on: '2027-02-30' }).error, 'income.error.date'); assert.equal(normalizeIncome({ ...ok, ends_on: '2026-01-01' }).error, 'income.error.ends'); assert.equal(normalizeIncome({ ...ok, every_months: 0, ends_on: '2026-01-01' }).value.ends_on, null, 'una volta sola: la fine non serve');
  assert.deepEqual([normalizeReal('0'), normalizeReal(''), normalizeReal('12,34')], [{ value: 0 }, { error: 'income.error.amount' }, { value: 1234 }]);
});
