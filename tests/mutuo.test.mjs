// Mutuo e prestiti (26 dicembre 2026; migrate_v108).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loanSummary, normalizeChange, normalizeLoan, payment, schedule, simulateExtra } from '../lib/mortgage.mjs';

const TODAY = '2026-12-26', loan = { principal_cents: 10000000, annual_rate: '3.000', months: 240, first_on: '2020-01-31' };
const sum = (list, key) => list.reduce((s, x) => s + x[key], 0);

test('rata costante: valori noti e conto che chiude al centesimo', () => {
  assert.equal(payment(10000000, 0.03 / 12, 240), 55460, '100.000 € al 3% in 20 anni: 554,60 €'); assert.equal(payment(20000000, 0.04 / 12, 360), 95483); assert.equal(payment(120000, 0, 12), 10000);
  const s = schedule(loan); assert.equal(s.length, 240); assert.deepEqual([s[0].interest, s[0].principal, s[1].date, s[2].date], [25000, 30460, '2020-02-29', '2020-03-31']); assert.equal(sum(s, 'principal'), 10000000); assert.equal(s.at(-1).balance, 0); assert.ok(Math.abs(s.at(-1).total - 55460) < 200);
  const free = schedule({ ...loan, annual_rate: 0, principal_cents: 100000, months: 7 }); assert.deepEqual([free.length, sum(free, 'interest'), sum(free, 'principal')], [7, 0, 100000]);
  for (const annual_rate of [0.1, 1.75, 6.9, 19.99, 40]) for (const months of [1, 13, 84, 600]) { const all = schedule({ ...loan, annual_rate, months }); assert.ok(all.length <= months && all.length >= months - 3, `${annual_rate} ${months}: l'arrotondamento della rata può togliere una rata o due in cinquant'anni`); assert.equal(all.at(-1).balance, 0); assert.equal(sum(all, 'principal'), 10000000); assert.ok(all.every(x => x.principal >= 0 && x.interest >= 0)); }
});

test('com\'è oggi', () => {
  const r = loanSummary(loan, [], TODAY); assert.deepEqual([r.paid, r.left, r.next.date, r.end, r.done], [83, 157, '2026-12-31', '2039-12-31', false]); assert.equal(r.balance, 10000000 - sum(schedule(loan).slice(0, 83), 'principal')); assert.equal(r.years.length, 20); assert.equal(sum(r.years, 'principal'), 10000000); assert.equal(r.paidInterest + r.leftInterest, sum(schedule(loan), 'interest'));
  assert.deepEqual([loanSummary({ ...loan, first_on: '2027-02-01' }, [], TODAY).balance, loanSummary({ ...loan, first_on: '2000-01-01' }, [], TODAY).done], [10000000, true]);
});

test('versamenti, tasso nuovo e debito della banca', () => {
  const extra = effect => ({ id: '1', kind: 'extra', on_date: '2025-06-15', amount_cents: 1000000, effect }), before = loanSummary(loan, [], TODAY), short = loanSummary(loan, [extra('shorter')], TODAY), low = loanSummary(loan, [extra('lower')], TODAY);
  assert.equal(short.next.total, before.next.total, 'per finire prima la rata resta uguale'); assert.ok(short.end < before.end); assert.equal(low.end, before.end, 'per abbassare la rata la fine resta uguale'); assert.ok(low.next.total < before.next.total && low.leftInterest > short.leftInterest);
  const dear = loanSummary(loan, [{ id: '1', kind: 'rate', on_date: '2026-01-10', rate: '5.000' }], TODAY); assert.ok(dear.next.total > before.next.total); assert.equal(dear.end, before.end); assert.equal(dear.next.interest, Math.round(dear.balance * 0.05 / 12));
  assert.equal(loanSummary(loan, [{ id: '1', kind: 'balance', on_date: TODAY, amount_cents: 7000000 }], TODAY).balance, 7000000, 'vale da subito, anche fra una rata e l\'altra'); assert.equal(loanSummary(loan, [{ id: '1', kind: 'balance', on_date: TODAY, amount_cents: 0 }], TODAY).done, true);
  const same = schedule(loan, [{ id: '1', kind: 'extra', on_date: '2020-01-31', amount_cents: 1000000, effect: 'lower' }]); assert.deepEqual(same.slice(0, 2).map(x => x.type), ['due', 'extra'], 'nel giorno di una rata vale dopo quella rata');
  assert.equal(loanSummary(loan, [{ id: '1', kind: 'extra', on_date: '2021-01-15', amount_cents: 99999999, effect: 'shorter' }], TODAY).done, true, 'più del debito: finito, mai sotto zero');
});

test('«E se versassi…»', () => {
  const r = simulateExtra(loan, [], 1000000, '2025-06-15'); assert.deepEqual([r.shorter.months, r.shorter.next, r.lower.months, r.lower.next, r.lower.before], [27, 55460, 0, 48397, 55460]); assert.ok(r.shorter.saved > r.lower.saved && r.lower.saved > 0);
  const all = simulateExtra(loan, [], 999999999, TODAY); assert.equal(all.amount, loanSummary(loan, [], TODAY).balance); assert.equal(all.shorter.saved, loanSummary(loan, [], TODAY).leftInterest);
  assert.deepEqual([simulateExtra(loan, [], 0, TODAY), simulateExtra(loan, [], NaN, TODAY), simulateExtra({ ...loan, first_on: '2000-01-01' }, [], 100, TODAY)], [null, null, null]);
});

test('controlli prima di salvare', () => {
  const check = form => normalizeLoan({ name: 'Mutuo', kind: 'mortgage', principal: '120000', annual_rate: '3.25', months: '240', first_on: '2020-01-31', ...form });
  assert.deepEqual([check().value.principal_cents, check().value.annual_rate, check().value.months, check({ rate_type: 'variable' }).value.rate_type], [12000000, 3.25, 240, 'variable']);
  assert.deepEqual([check({ name: '' }), check({ principal: '' }), check({ annual_rate: '41' }), check({ annual_rate: '' }), check({ months: '601' }), check({ months: '12.5' }), check({ first_on: '2020-02-30' })].map(r => r.error?.replace('mortgage.error.', '')), ['name', 'principal', 'rate', 'rate', 'months', 'months', 'date']);
  const change = form => normalizeChange({ kind: 'extra', on_date: TODAY, amount: '5000', effect: 'lower', rate: '', ...form }, { today: TODAY });
  assert.deepEqual(change().value, { kind: 'extra', on_date: TODAY, amount_cents: 500000, effect: 'lower', rate: null }); assert.deepEqual(change({ kind: 'rate', rate: '4.1' }).value, { kind: 'rate', on_date: TODAY, amount_cents: null, effect: null, rate: 4.1 }); assert.equal(change({ kind: 'balance', amount: '0' }).value.amount_cents, 0);
  assert.deepEqual([change({ on_date: '2026-12-27' }), change({ amount: '0' }), change({ kind: 'rate' }), change({ kind: 'balance', amount: '' })].map(r => r.error?.replace('mortgage.error.', '')), ['changeDate', 'amount', 'rate', 'amount']);
});

test('collegato a backup, cestino e ricerca', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) for (const t of ['home_mortgages', 'home_mortgage_extras']) assert.match(read(path), new RegExp(`'${t}'`), path + t);
  assert.match(read('lib/backup-restore.mjs'), /mortgage_id: 'home_mortgages'/); assert.match(read('lib/search.mjs'), /'home_mortgages'/);
});
