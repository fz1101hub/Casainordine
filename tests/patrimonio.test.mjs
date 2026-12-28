// Conti e patrimonio (scelta dell'utente del 28 dicembre 2026): lib/networth.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isStale, loanLeft, monthlyOuts, monthsCovered, netWorth, normalizeAccount, normalizeValue, valueAt, worthChange, worthHistory } from '../lib/networth.mjs';

const today = '2026-12-28';
const accounts = [{ id: 'a', name: 'Conto', kind: 'bank' }, { id: 'b', name: 'Libretto', kind: 'savings' }, { id: 'c', name: 'Casa', kind: 'property' }, { id: 'd', name: 'Zio', kind: 'debt' }];
const v = (account_id, on_date, euro) => ({ id: `${account_id}${on_date}`, account_id, on_date, value_cents: euro * 100 });
const values = [v('a', '2026-10-31', 2000), v('a', '2026-12-20', 3000), v('b', '2026-11-15', 10000), v('c', '2026-10-01', 200000), v('d', '2026-10-01', 500)];
const loan = { id: 'm', name: 'Mutuo', principal_cents: 12000000, annual_rate: 0, months: 120, first_on: '2026-11-10' };

test('di ogni conto vale l\'ultimo valore fino a quel giorno', () => {
  assert.equal(valueAt(values, 'a', '2026-12-19').value_cents, 200000); assert.equal(valueAt(values, 'a', today).value_cents, 300000); assert.equal(valueAt(values, 'b', '2026-11-14'), null);
});
test('il mutuo: niente prima che cominci, poi quello che resta', () => {
  assert.equal(loanLeft(loan, [], '2026-09-30'), null); assert.equal(loanLeft(loan, [], '2026-10-15'), 12000000); assert.equal(loanLeft(loan, [], today), 11800000); assert.equal(loanLeft(loan, [], '2040-01-01'), 0);
  assert.equal(loanLeft(loan, [{ id: 'e', mortgage_id: 'm', kind: 'extra', on_date: '2026-12-15', amount_cents: 1000000, effect: 'shorter' }, { id: 'x', mortgage_id: 'altro', kind: 'extra', on_date: '2026-12-15', amount_cents: 1000000, effect: 'shorter' }], today), 10800000);
});
test('il totale: conti e beni, meno debiti e mutuo', () => {
  const now = netWorth({ accounts, values, mortgages: [loan] }, today);
  assert.equal(now.assets, 21300000); assert.equal(now.debts, 50000 + 11800000); assert.equal(now.net, now.assets - now.debts); assert.equal(now.liquid, 1300000); assert.ok(now.known);
  assert.equal(netWorth({ accounts: [{ ...accounts[0], closed_on: '2026-12-01' }], values }, today).rows.length, 0, 'un conto chiuso non si conta più'); assert.equal(netWorth({ accounts: [{ ...accounts[0], closed_on: '2026-12-01' }], values }, '2026-11-30').net, 200000, 'ma prima sì');
  assert.equal(netWorth({ mortgages: [loan] }, today).known, false, 'con il solo mutuo non si dice niente'); assert.equal(netWorth({}, today).net, 0);
});
test('mese per mese, dal primo in cui si sa qualcosa', () => {
  const h = worthHistory({ accounts, values }, today); assert.deepEqual(h.map(m => [m.month, m.net / 100]), [['2026-10', 201500], ['2026-11', 211500], ['2026-12', 212500]]);
});
test('il cambiamento guarda solo i conti che c\'erano anche prima', () => {
  assert.deepEqual(worthChange({ accounts, values }, today, 1), { since: '2026-11-30', cents: 100000 }); assert.deepEqual(worthChange({ accounts, values }, today, 2), { since: '2026-10-31', cents: 100000 }, 'il libretto, aggiunto a novembre, non è un guadagno');
  assert.equal(worthChange({ accounts, values }, today, 6), null); assert.equal(worthChange({ accounts, values, mortgages: [loan] }, today, 1).cents, 100000 + 100000, 'la rata di dicembre ha tolto debito');
});
test('quanti mesi di spese si coprono', () => {
  assert.deepEqual(monthsCovered(1300000, [200000, 300000, 0]), { months: 5, average: 250000 }); assert.equal(monthsCovered(1300000, [200000]), null, 'un mese solo è poco'); assert.equal(monthsCovered(0, [1, 2]), null);
});
test('la media delle uscite comincia da quando c\'è qualcosa di scritto', () => {
  const e = (area, date, cents) => ({ area, date, cents }), entries = [e('mortgages', '2026-07-10', 500), e('mortgages', '2026-08-10', 500), e('home', '2026-09-02', 1500), e('mortgages', '2026-09-10', 500), e('bills', '2026-10-02', 900), e('home', '2026-12-02', 9999)];
  assert.deepEqual(monthlyOuts(entries, '2026-07-01', '2026-11-30'), [2000, 900]); assert.deepEqual(monthlyOuts(entries.slice(0, 2), '2026-07-01', '2026-11-30'), [], 'il solo mutuo non basta');
});
test('i valori vecchi: due mesi per un conto, un anno per la casa', () => {
  assert.equal(isStale({ account: accounts[0], value: v('a', '2026-10-20', 1) }, today), true); assert.equal(isStale({ account: accounts[0], value: v('a', '2026-11-20', 1) }, today), false); assert.equal(isStale({ account: accounts[2], value: v('c', '2026-01-20', 1) }, today), false); assert.equal(isStale({ account: accounts[0], value: null }, today), true);
});
test('i controlli prima di salvare', () => {
  assert.deepEqual(normalizeAccount({ name: ' Conto  Alfa ', kind: 'boh', who: 'Anna' }).value, { name: 'Conto Alfa', kind: 'other', who: 'Anna', notes: '' }); assert.equal(normalizeAccount({ name: ' ' }).error, 'worth.error.name');
  assert.deepEqual(normalizeValue('1234,56', today, { today, kind: 'bank' }), { value: { on_date: today, value_cents: 123456 } }); assert.deepEqual(normalizeValue(-20, today, { today, kind: 'bank' }).value.value_cents, -2000); assert.equal(normalizeValue('0', today, { today, kind: 'cash' }).value.value_cents, 0);
  assert.equal(normalizeValue(-20, today, { today, kind: 'savings' }).error, 'worth.error.negative'); assert.equal(normalizeValue('', today, { today }).error, 'worth.error.amount'); assert.equal(normalizeValue('1', '2026-12-29', { today }).error, 'worth.error.date');
});
