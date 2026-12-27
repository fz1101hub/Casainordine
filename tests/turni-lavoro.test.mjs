// Turni di lavoro e chi va a prendere i figli (lib/shifts.mjs, migrate_v113).
import test from 'node:test';
import assert from 'node:assert/strict';
import { isWeekly, normalizeDays, normalizeShift, schoolRuns, shiftConflicts, shiftOn, shiftWeek, slotParts, workingAt } from '../lib/shifts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaExtra, agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { translate } from '../lib/i18n.mjs';

// Lunedì 14 giugno 2027.
const MON = '2027-06-14', TUE = '2027-06-15', WED = '2027-06-16';
const anna = { id: 'a', who: 'Anna', starts_on: MON, ends_on: null, slots: ['08:00-16:00', '08:00-18:00', '', '22:00-06:00', '', '', ''], margin_minutes: 30 };
const bruno = { id: 'b', who: 'Bruno', starts_on: '2027-06-12', ends_on: null, slots: ['14:00-22:00', '', '06:00-14:00'], margin_minutes: 0 };
const sources = { students: [{ id: 's', name: 'Luca' }], studentSlots: [1, 2, 3, 4, 5].map(weekday => ({ id: `k${weekday}`, student_id: 's', kind: 'school', weekday, starts: '08:15:00', ends: '16:30:00', title: '', takes: 'Bruno', collects: 'anna' })), studentRides: [], studentEvents: [], shifts: [anna, bruno], shiftDays: [] };

test('il turno di un giorno: settimana, giro, cambi, periodo', () => {
  assert.deepEqual([shiftOn(anna, [], MON).from, shiftOn(anna, [], WED).from, shiftOn(anna, [], '2027-06-22').to], ['08:00', '', '18:00'], 'dopo sette giorni ricomincia'); assert.equal(shiftOn(anna, [], '2027-06-13'), null, 'non era cominciato');
  assert.deepEqual([MON, TUE, WED].map(d => shiftOn(bruno, [], d).from), ['06:00', '14:00', ''], 'un giro di tre giorni'); assert.equal(shiftOn(anna, [], '2027-06-17').overnight, true);
  const free = [{ id: 'x', shift_id: 'a', on_date: MON, slot: '' }]; assert.deepEqual([shiftOn(anna, free, MON).from, shiftOn(anna, free, MON).change.id, shiftOn(bruno, free, MON).from], ['', 'x', '06:00']); assert.equal(shiftOn({ ...anna, ends_on: TUE }, [], WED), null);
  assert.deepEqual([isWeekly(anna), isWeekly(bruno), isWeekly({ ...anna, starts_on: TUE })], [true, false, false]); assert.deepEqual([slotParts('08:00-16:00'), slotParts(''), slotParts('boh')], [{ from: '08:00', to: '16:00' }, { from: '', to: '' }, { from: '', to: '' }]);
});
test('a una certa ora: al lavoro, libero, non si sa', () => {
  const at = (who, day, time, days = []) => { const w = workingAt([anna, bruno], days, who, day, time); return w ? w.to : w; };
  assert.equal(at('anna ', MON, '12:00'), '16:00'); assert.equal(at('Anna', MON, '16:29'), '16:00', 'il viaggio conta'); assert.equal(at('Anna', MON, '16:30'), false); assert.equal(at('Anna', MON, '07:30'), false); assert.equal(at('Anna', MON, '07:31'), '16:00'); assert.equal(at('Nonna', MON, '12:00'), null);
  assert.equal(at('Anna', '2027-06-17', '23:00'), '06:00'); assert.equal(at('Anna', '2027-06-18', '06:20'), '06:00', 'la notte finisce il giorno dopo'); assert.equal(at('Anna', '2027-06-18', '08:15'), false); assert.equal(at('Anna', '2027-06-13', '12:00'), null, 'prima che cominci non si sa');
});
test('chi doveva andare è al lavoro: chi può', () => {
  assert.equal(schoolRuns(sources, MON, MON).length, 2); assert.deepEqual(schoolRuns(sources, MON, MON).map(r => [r.what, r.time, r.who]), [['take', '08:15', 'Bruno'], ['collect', '16:30', 'anna']]);
  const list = (s, from, to) => shiftConflicts(s, from, to).map(c => [c.date, c.what, c.who, c.until, c.free]);
  assert.deepEqual(list(sources, MON, WED), [[MON, 'take', 'Bruno', '14:00', []], [TUE, 'collect', 'anna', '18:00', []]], 'lunedì Anna attacca alle 8, martedì Bruno lavora');
  assert.deepEqual(list({ ...sources, shiftDays: [{ shift_id: 'b', on_date: TUE, slot: '' }] }, TUE, TUE), [[TUE, 'collect', 'anna', '18:00', ['Bruno']]]);
  assert.deepEqual(list({ ...sources, studentRides: [{ slot_id: 'k2', on_date: TUE, takes: 'Bruno', collects: 'Nonna' }] }, TUE, TUE), [], 'della nonna non si sa niente'); assert.deepEqual(shiftConflicts({ ...sources, shifts: [] }, MON, WED), []); assert.deepEqual(shiftConflicts({ ...sources, studentEvents: [{ id: 'e', student_id: 's', kind: 'closed', on_date: TUE, title: 'Chiusa' }] }, TUE, TUE), [], 'scuola chiusa');
});
test('la settimana in tabella', () => {
  const w = shiftWeek([bruno, anna, { ...anna, id: 'z', ends_on: '2027-06-01', starts_on: '2027-05-01' }], [], MON); assert.deepEqual(w.map(r => r.shift.id), ['a', 'b']); assert.equal(w[0].days.length, 7); assert.equal(w[0].days[3].on.from, '22:00');
});
test('Agenda, Home e avviso della sera', () => {
  const tr = (key, params) => translate('it', key, params), items = agendaItems(sources, { from: '2027-06-01', to: '2027-06-20', today: MON }).filter(i => i.kind === 'shift');
  assert.deepEqual(items.map(i => [i.date, i.sub, i.tab]).slice(0, 2), [[MON, 'take', 'school'], [TUE, 'collect', 'school']]); assert.equal(agendaTitle(items[1], tr), 'anna lavora fino alle 18:00: chi prende Luca?'); assert.equal(agendaExtra(items[1], tr), 'nessuno è libero'); assert.equal(agendaExtra({ ...items[1], free: ['Bruno'] }, tr), 'può: Bruno');
  assert.deepEqual(homeToday(sources, MON).filter(i => i.kind === 'shift').map(i => [i.group, i.sub]), [['today', 'take'], ['tomorrow', 'collect']]); assert.equal(homeToday(sources, MON)[0].kind, 'shift', 'in cima');
  const evening = eveningItems(sources, MON).filter(i => i.kind === 'shift'); assert.equal(evening.length, 1); assert.ok(eveningCopy(evening, 'it').body.startsWith('16:30 anna lavora fino alle 18:00'));
  for (const lang of ['en', 'es', 'fr', 'de', 'pt']) assert.ok(!/agenda\.shift|\{/.test(agendaTitle(items[0], (k, p) => translate(lang, k, p))));
});
test('controlli prima di salvare', () => {
  const ok = { who: ' Anna ', starts_on: MON, slots: [{ from: '08:00', to: '16:00' }, { from: '', to: '' }], margin_minutes: 15 };
  assert.deepEqual(normalizeShift(ok).value, { who: 'Anna', label: '', starts_on: MON, ends_on: null, slots: ['08:00-16:00', ''], margin_minutes: 15 });
  for (const [bad, error] of [[{ who: '' }, 'who'], [{ starts_on: '' }, 'date'], [{ ends_on: '2027-06-01' }, 'date'], [{ slots: [{ from: '08:00', to: '' }] }, 'times'], [{ slots: [{ from: '08:00', to: '08:00' }] }, 'times'], [{ slots: [] }, 'times'], [{ slots: [{}] }, 'empty'], [{ slots: Array(57).fill({ from: '08:00', to: '09:00' }) }, 'times']]) assert.equal(normalizeShift({ ...ok, ...bad }).error, `shifts.error.${error}`, JSON.stringify(bad));
  assert.deepEqual(normalizeDays({ on_date: MON, until_on: WED, free: true, from: '08:00', to: '', note: ' Ferie ' }).value, { dates: [MON, TUE, WED], slot: '', note: 'Ferie' }); assert.deepEqual(normalizeDays({ on_date: MON, until_on: '', free: false, from: '14:00', to: '22:00' }).value.dates, [MON]);
  for (const bad of [{ until_on: '2027-06-13' }, { until_on: '2027-09-01' }, { on_date: '' }]) assert.equal(normalizeDays({ on_date: MON, free: true, ...bad }).error, 'shifts.error.range'); assert.equal(normalizeDays({ on_date: MON, free: false, from: '', to: '' }).error, 'shifts.error.times');
});
