import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENT_KINDS, SCHOOL_LIMITS, dayOf, eventGroups, knownPeople, mondayOf, normalizeEvent, normalizeRide, normalizeSlot, normalizeStudent, pendingSchool, schoolEvents, schoolToday, studentDay, subjectList, weekdayOf } from '../lib/school.mjs';
import { schoolAlertCopy, processSchoolAlerts } from '../lib/school-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { agendaTitle, agendaExtra } from '../lib/agenda-text.mjs';
import { MENU_GROUPS } from '../lib/menu-groups.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const it = (key, params) => translate('it', key, params);
// Lunedì 11 gennaio 2027.
const MON = '2027-01-11', TUE = '2027-01-12';
const giulia = { id: 'g', name: 'Giulia', term_start: '2026-09-14', term_end: '2027-06-10' }, marco = { id: 'm', name: 'Marco', term_start: null, term_end: null };
const slots = [
  { id: 's1', student_id: 'g', kind: 'school', weekday: 1, title: '', subjects: 'Italiano, Motoria', starts: '08:20:00', ends: '16:20:00', bring: 'Tuta', takes: 'Papà', collects: 'Nonna' },
  { id: 's2', student_id: 'g', kind: 'school', weekday: 2, title: '', subjects: 'Storia', starts: '08:20:00', ends: '13:20:00', bring: '', takes: 'Papà', collects: 'Mamma' },
  { id: 'n', student_id: 'g', kind: 'activity', weekday: 1, title: 'Nuoto', subjects: '', starts: '17:30:00', ends: '18:15:00', place: 'Piscina', bring: 'Cuffia', takes: 'Nonna', collects: 'Mamma', from_on: '2026-10-01', until_on: '2027-05-31' },
  { id: 'k', student_id: 'm', kind: 'activity', weekday: 2, title: 'Calcio', subjects: '', starts: '17:00:00', ends: null, takes: '', collects: 'Mamma' },
];
const event = (id, kind, title, on_date, more = {}) => ({ id, student_id: 'g', kind, title, on_date, until_on: null, at_time: null, bring: '', remind_days: 1, stops_activities: false, done_on: null, ...more });

test('giorni della settimana', () => {
  assert.deepEqual([MON, TUE, '2027-01-17'].map(weekdayOf), [1, 2, 7]);
  assert.deepEqual([MON, '2027-01-17', '2027-01-18'].map(mondayOf), [MON, MON, '2027-01-18']);
  assert.deepEqual(subjectList(' Italiano,  Matematica ;Motoria,, '), ['Italiano', 'Matematica', 'Motoria']);
});

test('la giornata: lezioni e sport in ordine, con chi accompagna e il cambio di quel giorno', () => {
  const rides = [{ id: 'r', slot_id: 'n', student_id: 'g', on_date: MON, takes: '', collects: 'Zia' }];
  const day = studentDay(giulia, { slots, rides }, MON);
  assert.deepEqual(day.map(i => [i.type, i.time, i.takes, i.collects]), [['school', '08:20', 'Papà', 'Nonna'], ['activity', '17:30', '', 'Zia']]);
  assert.deepEqual(day[0].subjects, ['Italiano', 'Motoria']);
  assert.equal(studentDay(giulia, { slots, rides }, '2027-01-18')[1].collects, 'Mamma', 'il lunedì dopo è come al solito');
  assert.deepEqual(studentDay(giulia, { slots }, '2027-06-14'), [], 'finita la scuola e finito il corso');
  assert.deepEqual(studentDay(giulia, { slots }, '2026-09-07'), [], 'la scuola non è ancora cominciata');
  assert.deepEqual(studentDay(giulia, { slots }, 'domani'), []);
  assert.deepEqual(dayOf([marco, giulia], { slots }, TUE).map(i => i.student.name + i.time), ['Giulia08:20', 'Marco17:00']);
});

test('chiusure e gite di più giorni', () => {
  const closed = more => studentDay(giulia, { slots, events: [event('c', 'closed', 'Ponte', '2027-01-09', { until_on: TUE, ...more })] }, MON).map(i => i.type);
  assert.deepEqual(closed({}), ['event', 'activity'], 'scuola chiusa, il nuoto c\'è');
  assert.deepEqual(closed({ stops_activities: true }), ['event']);
  assert.deepEqual(studentDay(giulia, { slots, events: [event('t', 'trip', 'Campo', MON, { until_on: TUE })] }, TUE).map(i => i.type), ['event'], 'via per due giorni: niente lezioni');
  assert.deepEqual(studentDay(giulia, { slots, events: [event('t', 'trip', 'Museo', TUE, { at_time: '08:00:00' })] }, TUE).map(i => i.time), ['08:00', '08:20'], 'gita di un giorno: chi accompagna resta');
  assert.equal(studentDay(marco, { slots, events: [event('c', 'closed', 'Ponte', TUE, { stops_activities: true })] }, TUE).length, 1, 'la chiusura di Giulia non tocca Marco');
});

test('Agenda: appuntamenti, sport e corsi, non le lezioni di ogni giorno', () => {
  const events = [event('v', 'test', 'Storia', TUE, { at_time: '10:00:00' }), event('f', 'deadline', 'Autorizzazione', TUE, { done_on: MON })];
  const list = schoolEvents([giulia, marco], { slots, events }, MON, '2027-01-17');
  assert.deepEqual(list.map(e => [e.date, e.sub, e.name]), [[MON, 'activity', 'Giulia'], [TUE, 'test', 'Giulia'], [TUE, 'activity', 'Marco']]);
  const items = agendaItems({ students: [giulia, marco], studentSlots: slots, studentEvents: events }, { from: MON, to: '2027-01-17', today: MON });
  assert.deepEqual(items.map(i => [i.kind, i.tab, i.time]), [['school', 'school', '17:30'], ['school', 'school', '10:00'], ['school', 'school', '17:00']]);
  assert.equal(agendaTitle(items[1], it), 'Verifica: Storia');
  assert.equal(agendaExtra(items[0], it), 'Giulia · accompagna Nonna · va a prendere Mamma');
});

test('«Oggi in casa»: la scuola di oggi, quella di domani solo se c\'è da ricordare qualcosa', () => {
  const sources = { students: [giulia, marco], studentSlots: slots, studentRides: [], studentEvents: [event('v', 'test', 'Storia', '2027-01-15'), event('z', 'trip', 'Museo', '2027-02-20')] };
  const today = homeToday(sources, MON).map(i => [i.group, i.sub, i.title]);
  assert.deepEqual(today, [['today', 'activity', 'Nuoto'], ['today', 'lessons', 'Giulia'], ['tomorrow', 'activity', 'Calcio'], ['soon', 'test', 'Storia']]);
  assert.deepEqual(schoolToday([giulia], { slots }, '2027-01-10').map(i => i.date), [MON], 'domenica: lunedì serve la tuta');
  assert.deepEqual(schoolToday([giulia], { slots, rides: [{ slot_id: 's2', on_date: TUE, takes: 'Zio', collects: '' }] }, MON).map(i => i.date), [MON, TUE], 'martedì accompagna lo zio');
  const lesson = homeToday(sources, MON).find(i => i.sub === 'lessons');
  assert.equal(lesson.time, '08:20–16:20');
  assert.equal(agendaTitle(lesson, it), 'Scuola: Giulia');
  assert.equal(agendaExtra(lesson, it), 'portare: Tuta · accompagna Papà · va a prendere Nonna');
});

test('avvisi: nei giorni di anticipo e il giorno prima, una volta sola, finché non è fatto', () => {
  const due = event('v', 'test', 'Storia', '2027-01-15', { remind_days: 3 });
  const on = today => pendingSchool([due], today).map(p => [p.event_date, p.days]);
  assert.deepEqual(on(MON), []);
  assert.deepEqual(on(TUE), [['2027-01-12', 3]]);
  assert.deepEqual(on('2027-01-13'), [['2027-01-12', 2]], 'giro saltato: la stessa data, non parte due volte');
  assert.deepEqual(on('2027-01-14'), [['2027-01-15', 1]]);
  assert.deepEqual(on('2027-01-15'), [['2027-01-15', 0]]);
  assert.deepEqual(on('2027-01-16'), []);
  assert.deepEqual(pendingSchool([{ ...due, done_on: MON }, { ...due, remind_days: null }], TUE), []);
  assert.deepEqual(pendingSchool([{ ...due, remind_days: 0 }], '2027-01-15').map(p => p.event_date), ['2027-01-15']);
});

test('testo dell\'avviso in tutte le lingue, senza caratteri nascosti', () => {
  const copy = schoolAlertCopy({ kind: 'trip', title: 'Museo\u202e egizio', name: 'Giulia', on_date: TUE, at_time: '08:00:00', bring: 'Pranzo al sacco', days: 1 });
  assert.deepEqual(copy, { title: 'Domani: Museo egizio (Giulia)', body: 'Gita · ore 08:00 · Portare: Pranzo al sacco' });
  for (const lang of Object.keys(TRANSLATIONS)) for (const kind of EVENT_KINDS) for (const days of [0, 1, 5]) {
    const c = schoolAlertCopy({ kind, title: 'X', name: 'Y', on_date: TUE, days }, lang);
    assert.ok(c.title.includes('X') && c.title.includes('Y') && !/server\.|\{/.test(c.title + c.body), lang + kind);
  }
  assert.throws(() => schoolAlertCopy({ kind: 'party', title: 'X', name: 'Y', days: 1 }), TypeError);
  assert.throws(() => schoolAlertCopy({ kind: 'test', title: '', name: 'Y', days: 1 }), TypeError);
});

test('lavoro giornaliero: senza la v92 non succede niente', async () => {
  const q = { select: () => q, is: () => q, not: () => q, gte: () => q, lte: () => q, order: () => q, range: () => q, limit: () => q, then: ok => Promise.resolve({ data: null, error: { code: '42P01', message: 'no' } }).then(ok) };
  const counts = { errors: [] };
  await processSchoolAlerts({ from: () => q }, TUE, counts);
  assert.deepEqual(counts.errors, []);
});

test('controlli prima di salvare', () => {
  assert.equal(normalizeStudent({ name: ' ' }).error, 'school.error.name');
  assert.equal(normalizeStudent({ name: 'giulia ' }, [giulia]).error, 'school.error.sameName');
  assert.equal(normalizeStudent({ id: 'g', name: 'Giulia' }, [giulia]).value.name, 'Giulia');
  assert.equal(normalizeStudent({ name: 'A', term_start: '2027-06-10', term_end: '2026-09-14' }).error, 'school.error.term');
  const school = { kind: 'school', weekdays: ['3', 1, 1, 9], starts: '08:20', ends: '16:20', subjects: 'Italiano,Storia', title: 'boh', from_on: '2027-01-01' };
  assert.deepEqual([normalizeSlot(school).weekdays, normalizeSlot(school).value.title, normalizeSlot(school).value.subjects, normalizeSlot(school).value.from_on], [[1, 3], '', 'Italiano, Storia', null]);
  assert.equal(normalizeSlot(school, [1]).error, 'school.error.dayTaken');
  assert.equal(normalizeSlot({ ...school, weekdays: [] }).error, 'school.error.weekday');
  assert.equal(normalizeSlot({ ...school, ends: '08:20' }).error, 'school.error.times');
  assert.equal(normalizeSlot({ kind: 'activity', title: 'N', weekdays: [1] }).error, 'school.error.activity');
  assert.equal(normalizeSlot({ kind: 'activity', title: 'Nuoto', weekdays: [1], from_on: '2027-02-01', until_on: '2027-01-01' }).error, 'school.error.period');
  assert.equal(normalizeEvent({ kind: 'test', title: 'Storia' }).error, 'school.error.date');
  assert.equal(normalizeEvent({ kind: 'test', title: '', on_date: TUE }).error, 'school.error.event');
  assert.equal(normalizeEvent({ kind: 'closed', title: 'Estate', on_date: '2027-01-01', until_on: '2027-09-01' }).error, 'school.error.until');
  const e = normalizeEvent({ kind: 'test', title: 'Storia', on_date: TUE, until_on: TUE, at_time: '', remind_days: '', stops_activities: true }).value;
  assert.deepEqual([e.until_on, e.at_time, e.remind_days, e.stops_activities], [null, null, null, false]);
  assert.equal(normalizeRide({ takes: ' Zio  Ugo ', collects: undefined }).takes, 'Zio Ugo');
});

test('prossimi, passati, persone già scritte', () => {
  const g = eventGroups([event('a', 'test', 'A', '2027-01-20'), event('b', 'closed', 'B', '2027-01-01', { until_on: TUE }), event('c', 'test', 'C', '2027-01-02'), event('d', 'test', 'D', '2027-01-25', { done_on: MON })], MON);
  assert.deepEqual([g.next.map(e => e.id), g.past.map(e => e.id)], [['b', 'a'], ['d', 'c']]);
  assert.deepEqual(knownPeople(slots, [{ takes: 'nonna', collects: 'Zia' }]), ['Mamma', 'Nonna', 'Papà', 'Zia']);
});

test('calendario e collegamenti', () => {
  const ics = calendarText([], '20270111T000000Z', 'it', [], [], [{ uid: 'school-v', date: TUE, key: 'school', params: { schoolSub: 'test', title: 'Storia', name: 'Giulia', time: '10:00', place: '' } }]);
  assert.match(ics.replace(/\r\n /g, ''), /Verifica: Storia · 10:00 \(Giulia\)/);
  assert.match(read('app/api/calendar/[token]/route.js'), /schoolEvents\(students/);
  assert.match(read('lib/daily-jobs.mjs'), /await processSchoolAlerts\(admin,today,counts,/);
  assert.ok(MENU_GROUPS.find(g => g.id === 'kids').items.includes('school'));
  const sql = read('supabase/migrate_v92_scuola_figli.sql') + read('supabase/migrate_v131_vacanze_lezioni.sql');
  for (const kind of EVENT_KINDS) assert.ok(sql.includes(`'${kind}'`), kind);
  assert.ok(sql.includes(`n >= ${SCHOOL_LIMITS.slots} `) && sql.includes(`n >= ${SCHOOL_LIMITS.events} `) && sql.includes(`n >= ${SCHOOL_LIMITS.students} `));
});
