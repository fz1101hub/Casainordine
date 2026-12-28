// Il controllo della busta paga (lib/payslip.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, daysOf, fromShifts, leaveAt, normalizePayslip, stateOf, toCheck } from '../lib/payslip.mjs';

// Giugno 2027 di Anna: due notti (una fra sabato e domenica), una mattina di domenica con mezz'ora in più, il resto riposo.
const anna = { id: 'x', who: 'Anna', starts_on: '2027-06-01', ends_on: null, slots: [''], roster: false, margin_minutes: 0, night_from: '22:00', night_to: '06:00', night_cents: 215, holiday_cents: 250, overtime_cents: null }, types = [];
const day = (on_date, slot, extra = 0) => ({ shift_id: 'x', on_date, slot, kind: 'work', code: '', note: '', extra_minutes: extra }), days = [day('2027-06-05', '22:00-06:00'), day('2027-06-09', '22:00-06:00'), day('2027-06-13', '07:00-14:00', 30)];
const mine = fromShifts(anna, types, days, '2027-06'), slip = more => ({ worked_hours: null, night_qty: null, night_unit: 'hours', night_cents: null, holiday_qty: null, holiday_unit: 'hours', holiday_cents: null, overtime_hours: null, overtime_cents: null, leave_left: null, asked_on: null, settled_on: null, ...more });

test('quello che risulta dai turni: ore, notti, festivi, straordinari, con i giorni', () => {
  assert.deepEqual(mine, { known: 30, unknown: 0, worked: 23.5, night: { hours: 16, shifts: 2 }, holiday: { hours: 13, shifts: 2 }, overtime: 0.5 });
  assert.deepEqual(daysOf(anna, types, days, '2027-06', 'night'), [{ date: '2027-06-05', hours: 8 }, { date: '2027-06-09', hours: 8 }]); assert.deepEqual(daysOf(anna, types, days, '2027-06', 'holiday'), [{ date: '2027-06-05', hours: 6 }, { date: '2027-06-13', hours: 7 }], 'la notte di sabato è festiva dalla mezzanotte'); assert.deepEqual(daysOf(anna, types, days, '2027-06', 'overtime'), [{ date: '2027-06-13', hours: 0.5 }]); assert.deepEqual(daysOf(anna, types, days, '2027-06', 'worked'), []);
});
test('il confronto: solo le voci scritte, e quanto vale quello che manca', () => {
  const rows = compare(anna, mine, slip({ night_qty: '8.00', night_cents: 1720, holiday_qty: 13 })); assert.deepEqual(rows.map(r => [r.key, r.mine, r.paid, r.diff, r.state, r.cents]), [['night', 16, 8, 8, 'less', 1720], ['holiday', 13, 13, 0, 'ok', null]]); assert.equal(rows[0].rate, null, '17,20 € per 8 ore: è la sua cifra'); assert.equal(stateOf(rows, slip()), 'less'); assert.equal(stateOf(rows, slip({ settled_on: '2027-08-01' })), 'settled');
  const [quarter] = compare(anna, mine, slip({ night_qty: 15.75 })); assert.equal(quarter.state, 'ok', 'un quarto d\'ora non conta'); const [more] = compare(anna, mine, slip({ overtime_hours: 2 })); assert.deepEqual([more.state, more.diff, more.cents], ['more', -1.5, null]); assert.equal(stateOf([more], slip()), 'more'); assert.deepEqual(compare(anna, mine, slip()), []); assert.equal(stateOf([], slip()), 'empty');
});
test('a turni invece che a ore; e pagate a una cifra diversa', () => {
  const [night] = compare(anna, mine, slip({ night_unit: 'shifts', night_qty: 1, night_cents: 2500 })); assert.deepEqual([night.mine, night.diff, night.state, night.cents, night.rate], [2, 1, 'less', 2500, null], 'manca una notte: vale quanto l\'altra'); const [cheap] = compare(anna, mine, slip({ night_qty: 16, night_cents: 3200 })); assert.deepEqual([cheap.state, cheap.rate], ['ok', { paid: 200, own: 215 }]); assert.equal(stateOf([cheap], slip()), 'less', 'le ore ci sono, i soldi no');
});
test('le ferie rimaste alla fine del mese', () => {
  const leaves = [{ shift_id: 'x', year: 2027, kind: 'leave', unit: 'days', amount: 20 }], work = { ...anna, slots: ['07:00-14:00'] }, off = ['2027-06-10', '2027-06-11', '2027-07-02'].map(on_date => ({ ...day(on_date, ''), kind: 'leave' })); assert.equal(leaveAt(work, types, off, leaves, '2027-06'), 18, 'quelle di luglio non contano ancora'); assert.equal(leaveAt(work, types, off, [], '2027-06'), null); const [row] = compare(work, mine, slip({ leave_left: 17 }), { leave: 18 }); assert.deepEqual([row.key, row.diff, row.state], ['leave', 1, 'less']); assert.deepEqual(compare(work, mine, slip({ leave_left: 17 }), { leave: null }), []);
});
test('i mesi ancora da controllare', () => {
  const more = [...days, day('2027-07-03', '22:00-06:00')]; assert.deepEqual(toCheck(anna, types, more, [], '2027-09-10'), ['2027-06', '2027-07'], 'agosto non ha turni'); assert.deepEqual(toCheck(anna, types, more, [{ shift_id: 'x', month: '2027-06-01' }], '2027-09-10'), ['2027-07']); assert.deepEqual(toCheck(anna, types, more, [], '2027-06-20'), [], 'giugno non è finito');
});
test('controlli prima di salvare', () => {
  assert.deepEqual(normalizePayslip({ night_qty: '20,5', night_unit: 'boh', night_euro: '44,08', overtime_hours: '', leave_left: '-1', note: ' ok ' }).value, { worked_hours: null, night_qty: 20.5, night_unit: 'hours', night_cents: 4408, holiday_qty: null, holiday_unit: 'hours', holiday_cents: null, overtime_hours: null, overtime_cents: null, leave_left: -1, note: 'ok' });
  assert.equal(normalizePayslip({ night_qty: '0' }).value.night_qty, 0, 'zero è scritto: si confronta'); for (const [form, error] of [[{}, 'empty'], [{ night_euro: '5' }, 'empty'], [{ night_qty: '745' }, 'hours'], [{ night_qty: 'x' }, 'hours'], [{ night_qty: '1', night_euro: '-3' }, 'euros']]) assert.equal(normalizePayslip(form).error, `payslip.error.${error}`);
});
