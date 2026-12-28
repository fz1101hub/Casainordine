// Turni di lavoro e figli con due case insieme (lib/family-shifts.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clashEvents, clashesBetween, exchangesFor, freeDays, kidNights, nightWork, planMonth } from '../lib/family-shifts.mjs';
import { nightOf } from '../lib/custody.mjs';

// Lunedì 7 giugno 2027: una settimana ciascuno. Anna (Mamma) fa mattina, pomeriggio, notte, smonto, riposo; Marco lavora in ufficio.
const c = { id: 'c', children: 'Luca', home_a: 'Mamma', home_b: 'Papà', here: 'a', parent_a: 'Anna', parent_b: 'Marco', starts_on: '2027-06-07', ends_on: null, nights: [...'aaaaaaabbbbbbb'], swap_time: '18:00:00', swap_school: false };
const anna = { id: 'x', who: 'anna', starts_on: '2027-06-07', slots: ['07:30-14:00', '14:00-22:00', '22:00-06:00', '', ''], margin_minutes: 30 }, marco = { id: 'y', who: 'Marco', starts_on: '2027-06-07', slots: ['09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', '', ''], margin_minutes: 30 };
const kinds = (shifts, from, to, days = [], shiftDays = []) => clashesBetween(c, days, shifts, shiftDays, from, to).map(x => [x.date.slice(8), x.kind]);

test('la notte di una persona: libera, sera tardi, esce presto, notte, reperibile, non si sa', () => {
  assert.deepEqual(['07', '08', '09', '10', '11'].map(d => nightWork([anna], [], 'Anna', `2027-06-${d}`).kind), ['free', 'evening', 'night', 'free', 'free'], 'la mattina alle 7:30 si esce alle 7: va bene'); assert.equal(nightWork([{ ...anna, slots: ['06:00-14:00', ''] }], [], 'Anna', '2027-06-08').kind, 'early', 'il giorno dopo esce prima delle sette');
  assert.equal(nightWork([anna], [], 'Marco', '2027-06-09'), null); assert.equal(nightWork([anna], [{ shift_id: 'x', on_date: '2027-06-10', slot: '20:00-08:00', kind: 'oncall' }], 'Anna', '2027-06-10').kind, 'oncall'); assert.equal(nightWork([{ ...anna, roster: true }], [], 'Anna', '2027-06-09'), null, 'turno non ancora scritto');
});
test('le notti scoperte: solo quando i figli dormono da chi lavora', () => {
  assert.deepEqual(kinds([anna], '2027-06-07', '2027-06-20'), [['08', 'evening'], ['09', 'night'], ['13', 'evening']], 'nella settimana del papà niente'); assert.deepEqual(kinds([], '2027-06-07', '2027-06-20'), []);
  assert.deepEqual(kinds([{ ...anna, slots: ['12:00-20:00'] }], '2027-06-21', '2027-06-21'), [['21', 'swap']], 'al cambio delle 18 è al lavoro'); assert.deepEqual(clashesBetween({ ...c, parent_a: '', parent_b: '' }, [], [anna], [], '2027-06-07', '2027-06-20'), []);
});
test('i cambi possibili: vicini, con chi è libero, senza cambiare il numero di notti', () => {
  const [, night] = clashesBetween(c, [], [anna, marco], [], '2027-06-07', '2027-06-13'), best = exchangesFor(c, [], [anna, marco], [], night, '2027-06-07'); assert.equal(best.length, 3); assert.equal(best[0].date, '2027-06-20', 'attaccata alla sua settimana: meno cambi di casa'); assert.ok(best.every(b => nightOf(c, [], b.date).place === 'b' && nightWork([anna], [], 'Anna', b.date).kind === 'free' && b.known));
  assert.deepEqual(exchangesFor(c, [], [anna, { ...marco, slots: ['22:00-06:00'] }], [], night, '2027-06-07'), [], 'anche il papà lavora di notte: niente'); assert.equal(exchangesFor(c, [], [anna], [], night, '2027-06-07')[0].known, false, 'del papà non si sa'); assert.ok(exchangesFor(c, [], [anna], [], night, '2027-06-20').every(b => b.date >= '2027-06-20'));
});
test('tutto il mese insieme: nessuna notte due volte, e le notti di ognuno restano le stesse', () => {
  const { pairs, left } = planMonth(c, [], [anna, marco], [], '2027-06-07', '2027-07-04', '2027-06-07'), all = pairs.flatMap(p => [p.date, p.back]); assert.ok(pairs.length >= 2); assert.equal(new Set(all).size, all.length); assert.deepEqual(left, []); assert.ok(pairs.every(p => p.place === 'b'));
  const days = pairs.flatMap(p => [{ custody_id: 'c', on_date: p.date, place: 'b' }, { custody_id: 'c', on_date: p.back, place: 'a' }]); assert.deepEqual(clashesBetween(c, days, [anna, marco], [], '2027-06-07', '2027-07-04').filter(x => x.kind === 'night'), [], 'dopo non resta nessuna notte di lavoro con i figli');
});
test('giorni liberi con i figli e senza, notti con i figli per chi scrive i turni', () => {
  const free = freeDays(c, [], [anna], [], 'a', '2027-06-07', 21); assert.deepEqual(free, { with: ['2027-06-11', '2027-06-26'], without: ['2027-06-16'] }); assert.deepEqual(freeDays(c, [], [], [], 'a', '2027-06-07'), { with: [], without: [] });
  const nights = kidNights([c], [{ custody_id: 'c', on_date: '2027-06-14', place: 'a' }], 'ANNA', '2027-06-12', '2027-06-15'); assert.deepEqual([...nights], [['2027-06-12', 'Luca'], ['2027-06-13', 'Luca'], ['2027-06-14', 'Luca']]); assert.equal(kidNights([c], [], 'Nonna', '2027-06-12', '2027-06-15').size, 0);
});
test('per l\'Agenda solo notti e cambi, e solo i turni dello stesso spazio', () => {
  assert.deepEqual(clashEvents({ custody: [c], shifts: [anna] }, '2027-06-07', '2027-06-13').map(e => [e.date, e.kind, e.home, e.here]), [['2027-06-09', 'night', 'Mamma', true]]); assert.deepEqual(clashEvents({ custody: [{ ...c, home_id: 'h' }], shifts: [{ ...anna, home_id: 'z' }] }, '2027-06-07', '2027-06-13'), []);
});
