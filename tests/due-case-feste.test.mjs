// Figli con due case: feste e vacanze, genitori, cose da portare, l'anno in numeri (lib/custody.mjs, migrate_v123).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bagFor, childrenOf, commonPeriods, custodyEvents, nextPeriods, nightOf, normalizeCustody, normalizeItem, normalizePeriod, periodIn, rideParents, schoolSwap, swapsBetween, withPeriods, yearNights } from '../lib/custody.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaExtra } from '../lib/agenda-text.mjs';
import { dayOf } from '../lib/school.mjs';
import { shiftConflicts } from '../lib/shifts.mjs';
import { translate } from '../lib/i18n.mjs';

// Lunedì 28 dicembre 2026: una settimana ciascuno, si comincia dalla mamma.
const c = { id: 'c', children: 'Luca e Sara', home_a: 'Mamma', home_b: 'Papà', parent_a: 'Anna', parent_b: 'Marco', starts_on: '2026-12-28', ends_on: null, nights: [...'aaaaaaabbbbbbb'], swap_time: '18:00:00', swap_place: 'a casa', share_a: 50, rides: true, swap_school: true };
const names = { christmas: 'Natale', newYear: 'Capodanno', easter: 'Pasqua' }, periods = commonPeriods(2026, names).map((p, i) => ({ ...p, id: `p${i}`, custody_id: 'c' })), [plan] = withPeriods([c], periods), tr = (key, params) => translate('it', key, params);
const place = (iso, days = []) => nightOf(plan, days, iso)?.place;

test('feste un anno per uno: Natale, Capodanno a cavallo dell\'anno, Pasqua', () => {
  assert.deepEqual(periodIn(periods[0], 2027), { from: '2027-12-24', to: '2027-12-30', place: 'b' }); assert.deepEqual(periodIn(periods[0], 2028).place, 'a'); assert.deepEqual(periodIn(periods[1], 2026), { from: '2026-12-31', to: '2027-01-06', place: 'b' }); assert.deepEqual(periodIn(periods[2], 2027), { from: '2027-03-25', to: '2027-03-30', place: 'a' }, 'Pasqua 2027 è il 28 marzo'); assert.equal(periodIn(periods[0], 2025), null, 'non prima del primo anno');
  assert.deepEqual(['2026-12-30', '2026-12-31', '2027-01-03', '2027-01-06', '2027-01-07', '2027-12-25'].map(d => place(d)), ['a', 'b', 'b', 'b', 'b', 'b']); assert.equal(nightOf(plan, [], '2027-01-01').period.name, 'Capodanno');
  assert.equal(place('2027-01-01', [{ custody_id: 'c', on_date: '2027-01-01', place: 'a' }]), 'a', 'una notte cambiata a mano vince'); assert.equal(place('2026-12-24'), undefined, 'il calendario non era cominciato');
});
test('fra due feste vince la più corta; una vacanza una volta sola; il 29 febbraio', () => {
  const summer = { id: 's', custody_id: 'c', name: 'Estate', rule: 'once', from_on: '2027-08-01', to_on: '2027-08-31', even_place: 'a', odd_place: 'a' }, party = { id: 'x', custody_id: 'c', name: 'Compleanno', rule: 'yearly', from_on: '2027-08-12', to_on: '2027-08-12', even_place: 'b', odd_place: 'b' }, [two] = withPeriods([c], [summer, party]);
  assert.deepEqual(['2027-08-11', '2027-08-12', '2028-08-12'].map(d => nightOf(two, [], d).place), ['a', 'b', 'b']); assert.equal(periodIn(summer, 2028), null); assert.equal(periodIn({ rule: 'yearly', from_on: '2028-02-29', to_on: '2028-02-29', even_place: 'a', odd_place: 'b' }, 2029).from, '2029-02-28');
  assert.deepEqual(nextPeriods(two, '2027-08-13').map(p => [p.period.name, p.next?.from]), [['Estate', '2027-08-01'], ['Compleanno', '2028-08-12']]); assert.equal(nextPeriods(two, '2027-09-01').at(-1).next, null, 'quella passata va in fondo');
});
test('i cambi seguono le feste', () => { assert.deepEqual(swapsBetween(plan, [], '2026-12-28', '2027-01-12').map(s => [s.date, s.to]), [['2026-12-31', 'b'], ['2027-01-11', 'a']]); });

const school = { students: [{ id: 's', name: 'Luca', school: 'Rodari' }, { id: 't', name: 'Lucia' }], studentSlots: [1, 2, 3, 4, 5].map(weekday => ({ id: `k${weekday}`, student_id: 's', kind: 'school', weekday, starts: '08:15:00', ends: '16:30:00', title: '', takes: '', collects: weekday === 3 ? 'Nonna' : 'anna' })), studentRides: [], studentEvents: [] };
test('i figli del calendario per nome intero, senza badare agli accenti', () => {
  assert.deepEqual(childrenOf(c, school.students).map(s => s.name), ['Luca']); assert.deepEqual(childrenOf({ children: 'Niccolò, Maria Sole' }, [{ name: 'Niccolo' }, { name: 'Maria Sole' }, { name: 'Maria' }, { name: 'Sole Rossi' }]).map(s => s.name), ['Niccolo', 'Maria Sole', 'Maria']);
});
test('il cambio all\'uscita da scuola, e nell\'Agenda con le cose da portare', () => {
  assert.deepEqual(schoolSwap(plan, '2027-01-11', school), { time: '16:30', place: 'Rodari' }); assert.equal(schoolSwap({ ...plan, swap_school: false }, '2027-01-11', school), null); assert.equal(schoolSwap(plan, '2027-01-10', school), null, 'domenica no'); assert.equal(schoolSwap(plan, '2027-01-11', { ...school, studentEvents: [{ student_id: 's', kind: 'closed', on_date: '2027-01-11' }] }), null, 'scuola chiusa');
  const items = [{ custody_id: 'c', title: 'Occhiali', follows: true, place: 'b' }, { custody_id: 'c', title: 'Bici', follows: false, place: 'b' }, { custody_id: 'c', title: 'Apparecchio', follows: true, place: 'b' }, { custody_id: 'c', title: 'Divisa', follows: true, place: 'a' }]; assert.deepEqual(bagFor(plan, items, 'a').map(i => i.title), ['Apparecchio', 'Occhiali']);
  const sources = { ...school, custody: [plan], custodyItems: items }, [event] = custodyEvents(sources, '2027-01-11', '2027-01-11'); assert.deepEqual([event.time, event.school, event.parent, event.bring], ['16:30', true, 'Anna', 'Apparecchio, Occhiali']);
  const item = agendaItems(sources, { from: '2027-01-11', to: '2027-01-11', today: '2027-01-11' }).find(i => i.kind === 'custody'); assert.equal(agendaExtra(item, tr), 'all\'uscita da scuola, va Anna · portare: Apparecchio, Occhiali'); assert.equal(item.tab, 'custody');
});
test('chi li ha li accompagna, se non c\'è scritto qualcun altro', () => {
  const parentOf = rideParents([plan], []), day = iso => dayOf(school.students, { slots: school.studentSlots, rides: [], events: [], parentOf }, iso).map(i => [i.takes, i.collects])[0];
  assert.deepEqual(day('2027-01-11'), ['Marco', 'Anna'], 'il giorno del cambio: la mattina uno, all\'uscita l\'altra'); assert.deepEqual(day('2027-01-12'), ['Anna', 'Anna']); assert.deepEqual(day('2027-01-20'), ['Marco', 'Nonna'], 'la nonna resta'); assert.equal(rideParents([{ ...plan, rides: false }], []), undefined);
  const shifts = [{ id: 'm', who: 'Marco', starts_on: '2027-01-18', slots: ['06:00-14:00', '14:00-22:00', '', '', '', '', ''], margin_minutes: 0 }]; assert.deepEqual(shiftConflicts({ ...school, custody: [plan], shifts }, '2027-01-18', '2027-01-20').map(p => [p.date, p.what, p.who]), [['2027-01-19', 'collect', 'Marco']], 'lunedì mattina li ha ancora la mamma');
});
test('l\'anno in numeri, con le notti in più', () => {
  const sum = yearNights(plan, [{ custody_id: 'c', on_date: '2027-02-01', place: 'a' }, { custody_id: 'c', on_date: '2027-02-02', place: 'a' }, { custody_id: 'c', on_date: '2027-02-09', place: 'a' }, { custody_id: 'z', on_date: '2027-02-03', place: 'a' }], 2027);
  assert.equal(sum.a + sum.b, 365); assert.equal(sum.months.length, 12); assert.deepEqual(sum.extra, { place: 'a', count: 2 }, 'il 9 febbraio era già lì'); assert.equal(yearNights(plan, [], 2025).share, null); assert.equal(yearNights(plan, [], 2027).extra, null);
});
test('controlli prima di salvare', () => {
  assert.deepEqual(normalizePeriod({ name: ' Mare ', rule: 'once', from_on: '2027-07-10', to_on: '2027-07-24', who: 'b' }).value, { name: 'Mare', rule: 'once', from_on: '2027-07-10', to_on: '2027-07-24', from_offset: null, to_offset: null, even_place: 'b', odd_place: 'b' }); assert.deepEqual([normalizePeriod({ name: 'P', rule: 'easter', from_offset: -3, to_offset: 2, who: 'alternate', first: 'b' }).value].map(v => [v.from_on, v.even_place, v.odd_place])[0], [null, 'b', 'a']);
  assert.deepEqual([{}, { name: 'X', from_on: '2027-01-02', to_on: '2027-01-01' }, { name: 'X', from_on: '2027-01-01', to_on: '2027-07-01' }, { name: 'X', rule: 'easter', from_offset: 3, to_offset: 1 }, { name: 'X', rule: 'easter' }].map(f => normalizePeriod(f).error), ['custody.error.periodName', 'custody.error.periodDays', 'custody.error.periodDays', 'custody.error.offsets', 'custody.error.offsets']);
  assert.equal(commonPeriods(2026, names, [{ name: 'natale' }]).length, 2, 'quella che c\'è già no'); assert.deepEqual(normalizeItem({ title: ' Occhiali ', follows: 1, place: 'x' }).value, { title: 'Occhiali', follows: true, place: 'a', note: '' }); assert.equal(normalizeItem({}).error, 'custody.error.item');
  const value = normalizeCustody({ ...c, pattern: 'week', share_a: '50', here: 'b', parent_a: ' Anna ' }).value; assert.deepEqual([value.here, value.parent_a, value.rides, value.swap_school], ['b', 'Anna', true, true]);
});
