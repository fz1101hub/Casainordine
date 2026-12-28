// Turni di lavoro, il mese (lib/roster.mjs, lib/shifts.mjs, migrate_v122).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CYCLES, FIRST_TYPES, addMonth, dayInfo, extraMinutes, isFestive, leaveUse, monthEnd, nextTogether, normalizeLeave, normalizePay, normalizeSwap, normalizeType, ownTimes, parseRoster, restWarnings, rosterEvents, rosterGrid, rosterSummary, swapBalance, togetherOn, typeFor } from '../lib/roster.mjs';
import { normalizeDays, normalizeShift, shiftConflicts, shiftNotes, shiftOn, workingAt, works } from '../lib/shifts.mjs';
import { isHoliday, nextWorkingDay } from '../lib/installments.mjs';

// Lunedì 7 giugno 2027: mattina, pomeriggio, notte, smonto, riposo.
const MON = '2027-06-07', anna = { id: 'a', who: 'Anna', starts_on: MON, ends_on: null, slots: CYCLES.fifth, margin_minutes: 30, night_from: '22:00:00', night_to: '06:00:00' };
const types = FIRST_TYPES.map((t, i) => ({ ...t, id: `t${i}`, shift_id: 'a', code: 'MPNGRFX'[i], name: t.key }));
const day = (on_date, more) => ({ id: on_date, shift_id: 'a', on_date, slot: '', kind: 'work', code: '', note: '', extra_minutes: 0, ...more });

test('la sigla di un giorno: scritta, oppure dall\'orario; e un giorno di riposo', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => dayInfo(anna, types, [], `2027-06-${String(7 + i).padStart(2, '0')}`).label), ['M', 'P', 'N', 'R', 'R', 'M']); assert.equal(dayInfo(anna, types, [], '2027-06-06'), null, 'prima non si sa');
  const leave = dayInfo(anna, types, [day(MON, { kind: 'leave', code: 'F' })], MON); assert.deepEqual([leave.label, leave.tone, leave.minutes, works(leave.on)], ['F', 5, 0, false]);
  assert.equal(dayInfo(anna, types, [day(MON, { slot: '10:00-14:00' })], MON).label, '10:00', 'un orario senza sigla'); assert.equal(typeFor(types, null), null);
});
test('turni che cambiano ogni mese: un giorno non scritto non è libero', () => {
  const roster = { ...anna, roster: true, slots: [''] }, days = [day(MON, { slot: '06:00-14:00', code: 'M' }), day('2027-06-08', { kind: 'rest', code: 'R' })];
  assert.deepEqual([MON, '2027-06-08', '2027-06-09'].map(d => shiftOn(roster, days, d)?.kind), ['work', 'rest', undefined]); assert.equal(workingAt([roster], days, 'Anna', '2027-06-09', '10:00'), null, 'non si sa'); assert.equal(workingAt([roster], days, 'Anna', '2027-06-08', '10:00'), false);
  assert.equal(rosterSummary(roster, types, days, '2027-06-01', '2027-06-30').unknown, 28); assert.equal(rosterSummary(roster, types, days, '2027-06-01', '2027-06-30').average, null, 'due giorni non fanno una media');
});
test('reperibile non è al lavoro; dopo la notte dorme', () => {
  assert.equal(workingAt([anna], [day(MON, { slot: '08:00-20:00', kind: 'oncall' })], 'Anna', MON, '10:00'), false); const sleepy = { ...anna, sleep_until: '14:00:00' };
  assert.deepEqual([workingAt([sleepy], [], 'Anna', '2027-06-10', '12:00').asleep, workingAt([sleepy], [], 'Anna', '2027-06-10', '12:00').to], [true, '14:00']); assert.equal(workingAt([sleepy], [], 'Anna', '2027-06-10', '14:30'), false); assert.equal(workingAt([anna], [], 'Anna', '2027-06-10', '12:00'), false, 'senza l\'ora non si sa che dorme');
  const sources = { students: [{ id: 's', name: 'Luca' }], studentSlots: [{ id: 'k', student_id: 's', kind: 'school', weekday: 4, starts: '08:15:00', ends: '13:15:00', title: '', takes: 'Anna', collects: 'Anna' }], studentRides: [], studentEvents: [], shifts: [sleepy], shiftDays: [] };
  assert.deepEqual(shiftConflicts(sources, '2027-06-10', '2027-06-10').map(p => [p.what, p.asleep, p.until]), [['take', true, '14:00'], ['collect', true, '14:00']]); assert.equal(shiftNotes([anna], [day(MON, { slot: '08:00-20:00', kind: 'oncall' })], MON).length, 0);
});
test('ore, notturno a minuti, domeniche e feste, straordinario, indennità', () => {
  const paid = { ...anna, night_cents: 200, holiday_cents: 300, overtime_cents: 1500 }, sat = dayInfo(anna, types, [], '2027-06-19');
  assert.deepEqual([sat.label, sat.night, sat.festive, sat.minutes, sat.isNight], ['N', 480, 360, 480, true], 'la notte fra sabato e domenica è festiva da mezzanotte');
  const sum = rosterSummary(paid, types, [day('2027-06-08', { slot: '14:00-22:00', code: 'P', extra_minutes: 90 }), day('2027-06-12', { slot: '06:00-14:00', code: 'M', extra_minutes: -120 })], MON, '2027-06-13');
  assert.deepEqual([sum.shifts, sum.minutes, sum.nights, sum.over, sum.under, sum.festives], [5, 5 * 480 + 90 - 120, 1, 90, 120, 1]); assert.deepEqual(sum.cents, { night: 1600, festive: 2400, over: 2250, total: 6250 });
  assert.equal(dayInfo(anna, types, [day(MON, { slot: '08:00-17:00', code: 'G' })], MON).minutes, 480, 'la pausa non si conta'); assert.equal(rosterSummary({ ...anna, slots: ['20:00-06:00'], night_from: '00:00', night_to: '05:00' }, [], [], MON, MON).night, 300, 'una fascia che comincia a mezzanotte');
  assert.ok(isFestive('2027-06-02') && isFestive('2027-06-06') && !isFestive('2027-06-07')); assert.ok(isHoliday('2027-10-04') && !isHoliday('2025-10-04')); assert.equal(nextWorkingDay('2027-10-04'), '2027-10-05');
});
test('riposo corto e troppi giorni di fila', () => {
  assert.deepEqual(restWarnings(anna, [], '2027-06-01', '2027-06-30'), []); assert.deepEqual(restWarnings(anna, [day('2027-06-09', { slot: '06:00-14:00' })], '2027-06-01', '2027-06-30').map(w => [w.date, w.kind, w.minutes]), [['2027-06-09', 'rest', 480]]);
  assert.deepEqual(restWarnings({ ...anna, slots: ['08:00-16:00'] }, [], '2027-06-01', '2027-06-30').map(w => [w.date, w.kind]), [['2027-06-13', 'streak']], 'una volta sola');
});
test('ferie e permessi: usati, segnati, restano; un riposo non si conta', () => {
  const list = ['2027-06-07', '2027-06-08', '2027-06-10', '2027-06-14'].map(d => day(d, { kind: 'leave', code: 'F' })), leave = { year: 2027, kind: 'leave', unit: 'days', amount: 26.5 };
  assert.deepEqual(leaveUse(anna, types, list, leave, '2027-06-08'), { amount: 26.5, used: 2, planned: 1, left: 23.5 }, 'il 10 era smonto'); assert.deepEqual(leaveUse(anna, types, list, { ...leave, unit: 'hours', amount: '100' }, '2027-12-31'), { amount: 100, used: 24, planned: 0, left: 76 });
  assert.equal(leaveUse({ ...anna, roster: true, slots: [''] }, types, list, leave, '2027-12-31').used, 4, 'se i turni cambiano ogni mese contano i giorni scritti'); assert.equal(leaveUse(anna, types, [day(MON, { slot: '06:00-14:00', extra_minutes: -90 })], { year: 2027, kind: 'permit', unit: 'hours', amount: 32 }, '2027-06-30').left, 30.5); assert.equal(leaveUse(anna, types, list, { ...leave, year: 2026 }, '2027-06-08').used, 0);
});
test('le prime sigle prendono gli orari del giro', () => {
  assert.deepEqual(ownTimes(CYCLES.twelve), { day: '07:00-19:00', night: '19:00-07:00' }); assert.deepEqual(ownTimes(['07:00-14:12', '', '14:00-21:12', '07:30-14:00']), { morning: '07:00-14:12', afternoon: '14:00-21:12' });
});
test('turni incollati', () => {
  assert.deepEqual(parseRoster('M m  P,N\nR', types), { codes: ['M', 'M', 'P', 'N', 'R'], unknown: [] }); assert.deepEqual(parseRoster('MMPNR', types).codes, ['M', 'M', 'P', 'N', 'R']); assert.deepEqual(parseRoster('1 M 2 - 3 boh', types), { codes: ['M', null, null], unknown: ['boh'] });
  assert.deepEqual(parseRoster('N1N M', [...types, { code: 'N1' }]).codes, ['N1', 'N', 'M'], 'la sigla più lunga prima'); assert.deepEqual(parseRoster('', types), { codes: [], unknown: [] });
});
test('cambi con i colleghi: chi deve a chi', () => {
  const s = (colleague, given_on, taken_on, closed_on = null) => ({ shift_id: 'a', colleague, given_on, taken_on, closed_on });
  assert.deepEqual(swapBalance([s('Marta', '2027-06-01', null), s('marta', '2027-06-02', null), s('Ivo', null, '2027-06-03'), s('Rosa', '2027-06-01', '2027-06-05'), s('Ugo', '2027-06-01', null, '2027-06-02')], 'a'), [{ colleague: 'Ivo', count: -1 }, { colleague: 'Marta', count: 2 }]);
});
test('liberi insieme: tutto il giorno o qualche ora, e niente se non si sa', () => {
  const bruno = { id: 'b', who: 'Bruno', starts_on: MON, slots: ['08:00-16:00', '08:00-16:00', '08:00-16:00', '08:00-16:00', '08:00-16:00', '', ''], margin_minutes: 0 };
  assert.deepEqual(togetherOn([anna, bruno], [], MON), { whole: false, windows: [{ from: '16:00', to: '23:00', minutes: 420 }] }); assert.deepEqual(togetherOn([{ ...anna, sleep_until: '13:00' }, { ...bruno, slots: [''] }], [], '2027-06-10').windows, [{ from: '13:00', to: '23:00', minutes: 600 }], 'dopo la notte dorme');
  assert.equal(togetherOn([anna], [], MON), null, 'da soli no'); assert.equal(togetherOn([anna, { ...bruno, roster: true }], [], MON), null); assert.ok(nextTogether([anna, bruno], [], MON).some(d => d.date === '2027-06-20' && d.whole), 'domenica 20 riposano tutti e due');
});
test('nel calendario del telefono solo chi l\'ha chiesto', () => {
  assert.equal(rosterEvents([anna], types, [], MON, '2027-06-13').length, 0); assert.deepEqual(rosterEvents([{ ...anna, in_calendar: true }], types, [day('2027-06-10', { kind: 'leave', code: 'F', note: 'mare' })], MON, '2027-06-11').map(e => [e.date, e.code, e.kind, e.note]), [[MON, 'M', 'work', ''], ['2027-06-08', 'P', 'work', ''], ['2027-06-09', 'N', 'work', ''], ['2027-06-10', 'F', 'leave', 'mare']]);
  assert.match(readFileSync(new URL('../app/api/calendar/[token]/route.js', import.meta.url), 'utf8'), /eq\('in_calendar',true\)/);
});
test('il mese a settimane, e i controlli prima di salvare', () => {
  const grid = rosterGrid(anna, types, [], '2027-06'); assert.deepEqual([grid.length, grid[0].filter(Boolean).length, grid[0][2].festive], [5, 6, true]); assert.deepEqual([addMonth('2027-12', 1), addMonth('2027-01', -1), monthEnd('2028-02')], ['2028-01', '2026-12', '2028-02-29']);
  assert.deepEqual(normalizeType({ code: ' n1 ', name: 'Notte lunga', kind: 'work', from: '20:00', to: '08:00', break_minutes: '30', tone: 3 }).value, { code: 'n1', name: 'Notte lunga', slot: '20:00-08:00', kind: 'work', break_minutes: 30, tone: 3 }); assert.equal(normalizeType({ code: 'F', kind: 'leave', from: '20:00', to: '08:00' }).value.slot, '');
  assert.deepEqual([{ code: '' }, { code: 'troppo' }, { code: '-' }, { code: 'm', from: '08:00', to: '09:00' }, { code: 'Z', from: '08:00' }, { code: 'Z', from: '08:00', to: '09:00', break_minutes: 60 }].map(f => normalizeType(f, types).error), ['roster.error.code', 'roster.error.code', 'roster.error.code', 'roster.error.sameCode', 'shifts.error.times', 'roster.error.break']);
  assert.deepEqual(normalizeLeave({ year: '2027', amount: '26,5' }).value, { year: 2027, kind: 'leave', unit: 'days', amount: 26.5 }); assert.deepEqual([{ year: 1, amount: 1 }, { year: 2027, amount: '' }, { year: 2027, amount: 1 }].map(f => normalizeLeave(f, [{ id: 'x', year: 2027, kind: 'leave' }]).error), ['roster.error.year', 'roster.error.amount', 'roster.error.sameLeave']);
  assert.equal(normalizeSwap({ colleague: 'Marta' }).error, 'roster.error.swapDay'); assert.deepEqual(normalizeSwap({ colleague: ' Marta ', given_on: MON }).value, { colleague: 'Marta', given_on: MON, taken_on: null, note: '' });
  assert.deepEqual(normalizePay({ week_hours: '36', night_from: '22:00', night_to: '06:00', night_rate: '2,15', sleep_until: '', in_calendar: true }).value, { week_minutes: 2160, sleep_until: null, night_from: '22:00', night_to: '06:00', night_cents: 215, holiday_cents: null, overtime_cents: null, in_calendar: true, roster: false }); assert.deepEqual([{ week_hours: 90 }, { night_rate: 'x' }, {}].map(f => normalizePay({ night_from: '22:00', ...f }).error), ['roster.error.week', 'roster.error.rate', 'roster.error.night']);
  assert.deepEqual([extraMinutes({ extra: '1,5' }).value, extraMinutes({ extra: 2, less: true }).value, extraMinutes({ extra: 17 }).error], [90, -120, 'roster.error.extra']);
  assert.equal(normalizeShift({ who: 'Anna', starts_on: MON, slots: [{}], margin_minutes: 30, roster: true }).value.slots[0], ''); assert.equal(normalizeShift({ who: 'Anna', starts_on: MON, slots: [{}] }).error, 'shifts.error.empty'); assert.equal(normalizeDays({ on_date: MON, free: true }).value.slot, '');
});
