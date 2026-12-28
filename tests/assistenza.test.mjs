// Assistenza a un familiare (scelta dell'utente del 28 dicembre 2026): lib/care.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { careEvents, daysAlone, diary, knownHelpers, newItems, normalizePerson, normalizeSlot, normalizeVisit, shares, slotFalls, visitProblem, visitsBetween } from '../lib/care.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const today = '2026-12-28'; // lunedì
const slot = patch => ({ id: 's1', care_id: 'p', weekday: 1, at_time: '17:00:00', who: 'Anna', what: 'Spesa', every_weeks: 1, start_on: '2026-12-01', until_on: null, ...patch });
const visit = patch => ({ id: 'v1', care_id: 'p', care_slot_id: null, on_date: today, at_time: null, who: 'Marco', what: '', state: 'done', diary: '', ...patch });

test('una visita fissa cade nel suo giorno, ogni settimana o una sì e una no', () => {
  assert.ok(slotFalls(slot(), today) && !slotFalls(slot(), '2026-12-29') && !slotFalls(slot(), '2026-11-30')); assert.ok(!slotFalls(slot({ until_on: '2026-12-27' }), today));
  const two = slot({ every_weeks: 2, start_on: '2026-12-16' }); assert.deepEqual(['2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11'].map(d => slotFalls(two, d)), [false, true, false, true], 'si contano le settimane, anche se comincia di mercoledì');
});
test('quella scritta per un giorno vince sulla fissa; quelle in più si aggiungono', () => {
  const list = visitsBetween('p', { slots: [slot()], visits: [visit({ id: 'v1', care_slot_id: 's1', on_date: '2027-01-04', at_time: '18:30:00', state: 'open' }), visit({ id: 'v2', on_date: '2026-12-30', state: 'open', who: '' }), visit({ id: 'v3', care_id: 'altro' })] }, today, '2027-01-04');
  assert.deepEqual(list.map(v => [v.id, v.date, v.time, v.who]), [['s1-2026-12-28', today, '17:00', 'Anna'], ['v2', '2026-12-30', '', ''], ['v1', '2027-01-04', '18:30', 'Marco']]);
});
test('che cosa non va: nessuno, o chi va è al lavoro', () => {
  const shifts = [{ id: 't', who: 'anna', starts_on: today, ends_on: null, slots: ['14:00-22:00'], margin_minutes: 30 }], [v] = visitsBetween('p', { slots: [slot()] }, today, today);
  assert.deepEqual(visitProblem(v, { shifts, shiftDays: [] }), { what: 'busy', until: '22:00' }); assert.equal(visitProblem(v), null); assert.deepEqual(visitProblem({ ...v, who: '' }), { what: 'nobody' }); assert.equal(visitProblem({ ...v, who: '', state: 'skipped' }), null);
  assert.deepEqual(careEvents({ carePeople: [{ id: 'p', name: 'Nonna' }], careSlots: [slot()], careVisits: [], shifts }, today, '2027-01-05').map(e => [e.date, e.sub, e.until]), [[today, 'busy', '22:00'], ['2027-01-04', 'busy', '22:00']]);
});
test('nella Home oggi e domani, e prima se non va nessuno; nell\'avviso della sera domani', () => {
  const sources = { carePeople: [{ id: 'p', name: 'Nonna' }], careSlots: [slot(), slot({ id: 's2', weekday: 2 }), slot({ id: 's3', weekday: 4 }), slot({ id: 's4', weekday: 5, who: '' })], careVisits: [] };
  assert.deepEqual(homeToday(sources, today).filter(i => i.kind === 'care').map(i => [i.group, i.date, i.sub]), [['today', today, 'visit'], ['tomorrow', '2026-12-29', 'visit'], ['soon', '2027-01-01', 'nobody']]);
  assert.equal(eveningCopy(eveningItems(sources, today), 'it').body, '17:00 Anna va da Nonna (Spesa)');
  for (const lang of LANGUAGES) for (const who of ['Anna', '']) assert.ok(!/agenda\.|[{}]/.test(eveningCopy(eveningItems({ ...sources, careSlots: [slot({ weekday: 2, who })] }, today), lang).body), lang);
});
test('il diario, chi è andato e da quanto nessuno va', () => {
  const visits = [visit({ id: 'a', on_date: '2026-12-20' }), visit({ id: 'b', on_date: '2026-12-22', who: 'Anna' }), visit({ id: 'c', on_date: '2026-12-24', who: 'marco' }), visit({ id: 'd', on_date: '2026-11-20', who: 'Anna' }), visit({ id: 'e', on_date: '2026-12-26', state: 'skipped' })];
  assert.deepEqual(diary('p', visits).map(v => v.id), ['c', 'b', 'a', 'd']); assert.deepEqual(shares('p', visits, today), [{ who: 'marco', n: 2 }, { who: 'Anna', n: 1 }]); assert.equal(daysAlone('p', visits, today), 4); assert.equal(daysAlone('p', [], today), null);
  assert.deepEqual(knownHelpers([slot()], visits, [{ who: 'Zio' }]), ['Anna', 'Marco', 'Zio']);
});
test('più cose insieme, senza ripetere quelle ancora da portare', () => {
  assert.deepEqual(newItems('Latte, lampadina ; latte,  ', [{ title: 'Lampadina', done_on: null }, { title: 'Latte', done_on: '2026-12-01' }]), [{ title: 'Latte' }]); assert.deepEqual(newItems(''), []);
});
test('i controlli prima di salvare', () => {
  assert.equal(normalizePerson({ name: ' ' }).error, 'care.error.name'); assert.equal(normalizePerson({ name: 'Nonna', notes: 'uno\r\ndue\n\n\n\ntre' }).value.notes, 'uno\ndue\n\ntre');
  assert.deepEqual(normalizeSlot({ weekday: '3', at_time: '09:30:00', who: ' Anna ', every_weeks: '2' }, { today }).value, { weekday: 3, at_time: '09:30', who: 'Anna', what: '', every_weeks: 2, start_on: today, until_on: null });
  assert.equal(normalizeSlot({ weekday: 0 }, { today }).error, 'care.error.day'); assert.equal(normalizeSlot({ weekday: 1, at_time: '25:00' }, { today }).error, 'care.error.time'); assert.equal(normalizeSlot({ weekday: 1, until_on: '2026-01-01' }, { today }).error, 'care.error.date');
  assert.equal(normalizeVisit({ on_date: today, state: 'done', who: '' }).error, 'care.error.who'); assert.equal(normalizeVisit({ on_date: '' }).error, 'care.error.date'); assert.deepEqual(normalizeVisit({ on_date: today, who: '', state: 'open' }).value, { on_date: today, at_time: null, who: '', what: '', state: 'open', diary: '' });
});
