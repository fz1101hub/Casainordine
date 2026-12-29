// Riunione di famiglia (scelta dell'utente del 29 dicembre 2026, giro 23): lib/meeting.mjs e lib/meeting-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closingPoints, hints, meetingEvents, meetingHistory, meetingToday, nextMeeting, normalizePoint, normalizeSettings, openPoints, weekBehind } from '../lib/meeting.mjs';
import { meetingAlertCopy, processMeetingAlerts } from '../lib/meeting-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';

// Il 10 gennaio 2027 è una domenica.
const SUNDAY = '2027-01-10', RULE = { id: 'r', weekday: 7, at_time: '18:30:00' }, point = (id, more = {}) => ({ id, user_id: 'a', kind: 'talk', body: id, outcome: '', settled: false, meeting_id: null, created_at: `2027-01-0${id.length}`, ...more });

test('il prossimo giorno, oggi compreso; quello già fatto no', () => {
  assert.deepEqual(nextMeeting(RULE, [], SUNDAY), { date: SUNDAY, time: '18:30' }); assert.equal(nextMeeting(RULE, [{ held_on: SUNDAY }], SUNDAY).date, '2027-01-17'); assert.equal(nextMeeting({ weekday: 3, at_time: null }, [], SUNDAY).date, '2027-01-13'); assert.equal(nextMeeting(null, [], SUNDAY), null);
  assert.deepEqual(meetingEvents([RULE], '2027-01-04', '2027-01-20').map(e => [e.date, e.time]), [[SUNDAY, '18:30'], ['2027-01-17', '18:30']]); assert.deepEqual(meetingEvents([], '2027-01-04', '2027-01-20'), []);
});
test('com\'è andata: gli ultimi sette giorni', () => {
  const week = weekBehind({ tasks: [{ done_at: '2027-01-08T10:00:00Z' }, { done_at: '2027-01-02T10:00:00Z' }], choreLog: [{ done_on: '2027-01-09', done_by_name: 'Luca' }, { done_on: '2027-01-04', done_by_name: 'Luca' }, { done_on: '2027-01-05', done_by_name: 'Anna' }, { done_on: '2027-01-03', done_by_name: 'Anna' }], bills: [{ paid_at: '2027-01-07T09:00:00Z', amount: '45.50' }], expenses: [{ incurred_on: '2027-01-06', amount: 20 }, { incurred_on: '2026-12-30', amount: 99 }], exams: [{ title: 'Fisica', grade: '28', on_date: '2027-01-08' }, { title: 'X', grade: '', on_date: '2027-01-08' }] }, SUNDAY);
  assert.deepEqual([week.from, week.tasks, week.chores, week.paid, week.spent, week.exams, week.quiet], ['2027-01-04', 1, [{ name: 'Luca', count: 2 }, { name: 'Anna', count: 1 }], { count: 1, amount: 45.5 }, 20, [{ title: 'Fisica', grade: '28' }], false]); assert.equal(weekBehind({}, SUNDAY).quiet, true);
});
test('i punti: aperti, chiusi con la riunione, quelli rimasti tornano', () => {
  const all = [point('uno', { settled: true, outcome: 'sì' }), point('due2'), point('g', { kind: 'thanks' }), point('vecchio', { meeting_id: 'm', settled: true })]; assert.deepEqual(openPoints(all).map(p => p.id), ['uno', 'due2']); assert.deepEqual(openPoints(all, 'thanks').map(p => p.id), ['g']); assert.deepEqual(closingPoints(all).map(p => p.id), ['uno', 'g']);
  const [last] = meetingHistory([{ id: 'n', held_on: '2027-01-03' }, { id: 'm', held_on: '2027-01-17' }], all); assert.equal(last.id, 'm'); assert.deepEqual(last.talk.map(p => p.id), ['vecchio']);
  assert.deepEqual(hints({ items: [{ kind: 'task', date: '2027-01-08' }, { kind: 'break', sub: 'open', date: '2027-01-14', count: 3 }], decisions: [{ id: 'd', title: 'Il cane', status: 'open' }, { id: 'e', title: 'uno', status: 'open' }, { id: 'f', title: 'z', status: 'closed' }], points: all }, SUNDAY).map(h => h.id), ['breaks', 'late', 'vote-d']);
});
test('prima di salvare', () => {
  assert.deepEqual(normalizePoint({ body: '  Le   vacanze ', kind: 'luna' }).value, { body: 'Le vacanze', kind: 'talk' }); assert.equal(normalizePoint({ body: ' ' }).error, 'meeting.error.body'); assert.deepEqual(normalizeSettings({ weekday: '7', at_time: '' }).value, { weekday: 7, at_time: null }); assert.equal(normalizeSettings({ weekday: 8 }).error, 'meeting.error.day'); assert.equal(normalizeSettings({ weekday: 1, at_time: '25:00' }).error, 'meeting.error.time');
});
test('Agenda e Home: il giorno della riunione; avviso in tutte le lingue', async () => {
  const items = agendaItems({ meetingSettings: [RULE] }, { from: '2027-01-04', to: '2027-01-17', today: '2027-01-09' }).filter(i => i.kind === 'meeting'); assert.deepEqual(items.map(i => [i.date, i.time, i.tab]), [[SUNDAY, '18:30', 'meeting'], ['2027-01-17', '18:30', 'meeting']]);
  assert.deepEqual(homeToday({ meetingSettings: [RULE] }, '2027-01-09').map(i => [i.kind, i.group]), [['meeting', 'tomorrow']]); assert.deepEqual(homeToday({ meetingSettings: [RULE] }, '2027-01-05'), [], 'nei giorni prima no');
  const today = meetingToday({ settings: [RULE], points: [point('a'), point('g', { kind: 'thanks' })] }, SUNDAY); assert.deepEqual(today, { date: SUNDAY, time: '18:30', count: 1 }); assert.equal(meetingToday({ settings: [RULE], meetings: [{ held_on: SUNDAY }] }, SUNDAY), null); assert.equal(meetingToday({ settings: [RULE] }, '2027-01-11'), null);
  for (const lang of LANGUAGES) { assert.ok(!agendaTitle(items[0], (key, params) => translate(lang, key, params)).startsWith('agenda.')); for (const source of [today, { time: '', count: 0 }, { time: '', count: 3 }]) { const { title, body } = meetingAlertCopy(source, lang); assert.ok(title && body && !/[{}]|server\./.test(title + body), title + body); } } assert.throws(() => meetingAlertCopy({}), TypeError);
  const counts = { errors: [] }, admin = { from: () => { const q = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : key === 'range' ? async () => ({ data: null, error: { code: '42P01', message: 'x' } }) : () => q) }); return q; } }; await processMeetingAlerts(admin, SUNDAY, counts); assert.deepEqual(counts.errors, [], 'senza la tabella si va avanti');
});
