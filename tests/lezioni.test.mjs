// Orario delle lezioni (scelta dell'utente del 29 dicembre 2026, giro 22): lib/lessons.mjs, e gli appelli in lib/school.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bringList, examsOf, finalBase, fromSlots, gradeValue, lessonStop, lessonWeek, lessonsOn, nextLessons, normalizeLesson, overlaps, parseDay, subjectsOf, toneOf, weekLetter, withLessons } from '../lib/lessons.mjs';
import { normalizeEvent, normalizeStudent, schoolEvents, schoolToday } from '../lib/school.mjs';
import { schoolAlertCopy } from '../lib/school-alerts.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningItems } from '../lib/evening.mjs';
import { LANGUAGES } from '../lib/i18n.mjs';

// L'11 gennaio 2027 è un lunedì. Luca va a scuola, Sara all'università.
const LUCA = { id: 'luca', name: 'Luca', level: 'school', term_start: '2026-09-14', term_end: '2027-06-08', week_a_on: null }, SARA = { id: 'sara', name: 'Sara', level: 'university', week_a_on: '2027-01-11' };
let n = 0; const lesson = (student_id, weekday, starts_at, ends_at, subject, more = {}) => ({ id: `l${++n}`, student_id, weekday, starts_at: `${starts_at}:00`, ends_at: `${ends_at}:00`, subject, teacher: '', room: '', bring: '', url: '', weeks: 'all', from_on: null, until_on: null, ...more });
const ALL = [lesson('luca', 1, '08:10', '10:10', 'Italiano', { teacher: 'Bianchi', bring: 'il libro di lettura' }), lesson('luca', 1, '10:25', '11:25', 'Matematica', { teacher: 'Verdi' }), lesson('luca', 2, '08:10', '09:10', 'Motoria', { room: 'Palestra', bring: 'le scarpe' }), lesson('luca', 2, '09:10', '10:10', 'italiano', { teacher: 'Bianchi' }),
  lesson('sara', 1, '09:00', '11:00', 'Biochimica', { room: 'Aula Magna', from_on: '2027-01-11', until_on: '2027-02-28' }), lesson('sara', 1, '14:00', '16:00', 'Laboratorio', { weeks: 'b' })];
const subjects = list => list.map(l => l.subject);

test('le lezioni di un giorno: settimane alterne, semestre, festivi e chiusure', () => {
  assert.deepEqual(subjects(lessonsOn(LUCA, ALL, [], '2027-01-11')), ['Italiano', 'Matematica']); assert.deepEqual(lessonsOn(LUCA, ALL, [], '2027-01-13'), []);
  assert.equal(weekLetter(SARA, '2027-01-17'), 'a'); assert.equal(weekLetter(SARA, '2027-01-18'), 'b'); assert.equal(weekLetter(SARA, '2027-01-04'), 'b', 'anche all\'indietro'); assert.equal(weekLetter(LUCA, '2027-01-11'), null);
  assert.deepEqual(subjects(lessonsOn(SARA, ALL, [], '2027-01-11')), ['Biochimica']); assert.deepEqual(subjects(lessonsOn(SARA, ALL, [], '2027-01-18')), ['Biochimica', 'Laboratorio']); assert.deepEqual(subjects(lessonsOn(SARA, ALL, [], '2027-03-01')), ['Laboratorio'], 'finito il semestre');
  const closed = [{ student_id: 'luca', kind: 'closed', on_date: '2027-02-08', until_on: '2027-02-12' }], trip = [{ student_id: 'luca', kind: 'trip', on_date: '2027-02-15', until_on: '2027-02-16' }];
  assert.equal(lessonStop(LUCA, closed, '2027-02-08'), 'closed'); assert.equal(lessonStop(LUCA, trip, '2027-02-15'), 'away'); assert.equal(lessonStop(LUCA, [], '2027-06-14'), 'term'); assert.equal(lessonStop(SARA, closed, '2027-03-29'), 'holiday', 'lunedì di Pasqua'); assert.deepEqual(lessonsOn(LUCA, ALL, closed, '2027-02-08'), []); assert.equal(lessonsOn(LUCA, ALL, closed, '2027-02-08', { always: true }).length, 2);
});
test('la settimana a righe, un colore per materia, chi insegna che cosa', () => {
  const week = lessonWeek(LUCA, ALL, [], '2027-01-11'); assert.deepEqual(week.rows.map(r => r.time), ['08:10', '09:10', '10:25']); assert.equal(week.days.length, 5); assert.deepEqual(week.rows[0].cells.map(c => subjects(c).join()), ['Italiano', 'Motoria', '', '', '']); assert.equal(week.letter, null);
  assert.equal(lessonWeek(SARA, [...ALL, lesson('sara', 6, '09:00', '10:00', 'Seminario')], [], '2027-01-18').days.length, 6); assert.equal(lessonWeek(SARA, ALL, [], '2027-01-18').letter, 'b');
  const tone = toneOf(ALL, 'luca'); assert.equal(tone('Italiano'), tone('ITALIANO')); assert.notEqual(tone('Italiano'), tone('Matematica'));
  assert.deepEqual(subjectsOf(ALL, 'luca', '2027-01-11').map(s => [s.subject, s.teachers.join(), s.minutes]), [['Italiano', 'Bianchi', 180], ['Matematica', 'Verdi', 60], ['Motoria', '', 60]]); assert.equal(subjectsOf(ALL, 'sara', '2027-01-11').find(s => s.subject === 'Laboratorio').minutes, 60, 'una settimana sì e una no');
});
test('la prossima lezione e che cosa portare', () => {
  const now = nextLessons(LUCA, ALL, [], '2027-01-11', '09:00'); assert.equal(now.now.subject, 'Italiano'); assert.deepEqual(subjects(now.list), ['Italiano', 'Matematica']);
  const after = nextLessons(LUCA, ALL, [], '2027-01-11', '12:00'); assert.equal(after.iso, '2027-01-12'); assert.equal(after.now, null); assert.deepEqual(bringList(after.list), ['le scarpe']); assert.equal(nextLessons({ ...LUCA, term_end: '2027-01-08' }, ALL, [], '2027-01-11'), null);
});
test('una giornata in una riga', () => {
  assert.deepEqual(parseDay('Italiano, Matematica x2, intervallo 15, Inglese (aula 4)', { starts: '08:10', length: 60 }).lessons, [{ subject: 'Italiano', room: '', starts_at: '08:10', ends_at: '09:10' }, { subject: 'Matematica', room: '', starts_at: '09:10', ends_at: '11:10' }, { subject: 'Inglese', room: 'aula 4', starts_at: '11:25', ends_at: '12:25' }]);
  assert.deepEqual(parseDay('Storia; Storia\nRicreazione\n10.30 Arte', { starts: '08:00', length: 55, pause: 10 }).lessons.map(l => [l.subject, l.starts_at, l.ends_at]), [['Storia', '08:00', '09:50'], ['Arte', '10:30', '11:25']], 'due ore uguali di fila sono una');
  for (const word of ['recess', 'recreo', 'récré', 'große Pause', 'intervalo']) assert.equal(parseDay(`A, ${word}, B`).lessons[1].starts_at, '09:15', word);
  assert.equal(parseDay('').error, 'lessons.error.subject'); assert.equal(parseDay('A', { starts: 'x' }).error, 'lessons.error.times'); assert.equal(parseDay('A x9', { starts: '18:00' }).error, 'lessons.error.late'); assert.equal(parseDay(Array.from({ length: 16 }, (_, i) => `M${i}`).join(), { starts: '08:00', length: 20 }).error, 'lessons.error.many');
  assert.deepEqual(fromSlots(LUCA, [{ student_id: 'luca', kind: 'school', weekday: 1, starts: '08:00:00', ends: '13:00:00', subjects: 'Italiano, Storia, Arte, Arte, Musica' }, { student_id: 'luca', kind: 'activity', weekday: 2 }]).map(l => [l.weekday, l.subject, l.starts_at, l.ends_at]), [[1, 'Italiano', '08:00', '09:00'], [1, 'Storia', '09:00', '10:00'], [1, 'Arte', '10:00', '12:00'], [1, 'Musica', '12:00', '13:00']]);
});
test('sovrapposizioni: non fra settimane diverse né fra semestri', () => {
  const a = lesson('s', 1, '09:00', '11:00', 'A'), b = lesson('s', 1, '10:00', '12:00', 'B'); assert.deepEqual(overlaps([a, b], 's'), { [a.id]: 'B', [b.id]: 'A' });
  assert.deepEqual(overlaps([{ ...a, weeks: 'a' }, { ...b, weeks: 'b' }], 's'), {}); assert.deepEqual(overlaps([{ ...a, until_on: '2027-02-01' }, { ...b, from_on: '2027-02-02' }], 's'), {}); assert.deepEqual(overlaps([a, { ...b, starts_at: '11:00' }], 's'), {});
});
test('prima di salvare una lezione', () => {
  const form = { subject: ' Fisica  I ', weekdays: ['3', 1, 1], starts_at: '09:00', ends_at: '11:00', weeks: 'b', week_a_on: '2027-01-14', url: 'HTTPS://example.org/aula', room: 'A1' }, ok = normalizeLesson(form); assert.deepEqual(ok.weekdays, [1, 3]); assert.equal(ok.week_a_on, '2027-01-11'); assert.equal(ok.value.subject, 'Fisica I'); assert.equal(ok.value.url, 'https://example.org/aula');
  for (const [bad, key] of [[{ subject: '' }, 'subject'], [{ weekdays: [] }, 'weekday'], [{ ends_at: '08:00' }, 'times'], [{ url: 'http://example.org' }, 'url'], [{ url: 'javascript:alert(1)' }, 'url'], [{ from_on: '2027-02-01', until_on: '2027-01-01' }, 'period'], [{ week_a_on: '' }, 'weekA']]) assert.equal(normalizeLesson({ ...form, ...bad }).error, `lessons.error.${key}`);
});
test('esami: prossimi, voti, crediti e media', () => {
  const exam = more => ({ id: Math.random(), student_id: 'sara', kind: 'exam', title: 'X', on_date: '2027-01-20', at_time: null, done_on: null, credits: null, grade: '', ...more });
  const all = examsOf([exam({ title: 'Fisica' }), exam({ title: 'Chimica', on_date: '2026-06-20', grade: '30L', credits: 6 }), exam({ title: 'Istologia', on_date: '2026-07-01', grade: '24', credits: 12 }), exam({ title: 'Inglese', on_date: '2026-07-02', grade: 'idoneo', credits: 3 }), exam({ title: 'Statistica', on_date: '2027-01-08' }), exam({ title: 'Bocciato', on_date: '2026-06-10', done_on: '2026-06-10' })], 'sara', '2027-01-11');
  assert.deepEqual([all.next.map(e => e.title), all.waiting.map(e => e.title), all.passed.map(e => e.title)], [['Fisica'], ['Statistica'], ['Inglese', 'Istologia', 'Chimica']]); assert.equal(all.credits, 21); assert.equal(all.average, 27); assert.equal(all.weighted, 26); assert.equal(Math.round(finalBase(all.weighted) * 100), 9533);
  assert.deepEqual(gradeValue('30 e lode'), { value: 30, honours: true }); assert.deepEqual(gradeValue('27/30'), { value: 27, honours: false }); assert.equal(gradeValue('17'), null); assert.equal(gradeValue('A+'), null); assert.equal(finalBase(null), null);
});
test('un appello: salvato, in Agenda, con il suo avviso in tutte le lingue', () => {
  const { value } = normalizeEvent({ kind: 'exam', title: 'Biochimica', on_date: '2027-02-10', at_time: '09:00', place: ' Aula  Magna ', credits: '9', grade: '30L', remind_days: '7' }); assert.deepEqual([value.kind, value.place, value.credits, value.grade], ['exam', 'Aula Magna', 9, '30L']);
  assert.equal(normalizeEvent({ kind: 'exam', title: 'Bio', on_date: '2027-02-10', credits: '90' }).error, 'school.error.credits'); const test = normalizeEvent({ kind: 'test', title: 'Storia', on_date: '2027-02-10', credits: '9', grade: '8', place: 'x' }).value; assert.equal(test.credits, null); assert.equal(test.grade, '');
  assert.deepEqual(schoolEvents([SARA], { events: [{ id: 'e', student_id: 'sara', on_date: '2027-02-10', at_time: null, done_on: null, ...value }] }, '2027-02-01', '2027-02-28').map(e => [e.sub, e.title, e.place]), [['exam', 'Biochimica', 'Aula Magna']]);
  for (const lang of LANGUAGES) { const { title, body } = schoolAlertCopy({ kind: 'exam', title: 'Biochimica', name: 'Sara', on_date: '2027-02-10', at_time: '09:00', place: 'Aula Magna', days: 7 }, lang); assert.ok(title && body.includes('Aula Magna') && !/server\.|[{}]/.test(title + body), body); }
  const student = normalizeStudent({ name: 'Sara', level: 'university', course: 'Biologia', class_name: '2' }).value; assert.deepEqual([student.level, student.course], ['university', 'Biologia']); assert.deepEqual([normalizeStudent({ name: 'Luca', course: 'x' }).value.level, normalizeStudent({ name: 'Luca', course: 'x' }).value.course], ['school', '']);
});
test('Home e avviso della sera: quello che c\'è da portare per le materie', () => {
  const slots = [1, 2].map(weekday => ({ id: `s${weekday}`, student_id: 'luca', kind: 'school', weekday, starts: '08:10', ends: '13:10', takes: 'Anna', collects: '', bring: weekday === 2 ? 'la merenda' : '' })), sources = { students: [LUCA, SARA], studentSlots: slots, studentRides: [], studentEvents: [], lessons: ALL };
  const list = withLessons(schoolToday([LUCA, SARA], { slots, events: [] }, '2027-01-11'), [LUCA, SARA], ALL, [], '2027-01-11'); assert.deepEqual(list.map(i => [i.student.name, i.date, i.bring, i.subjects.join()]), [['Luca', '2027-01-11', 'il libro di lettura', 'Italiano,Matematica'], ['Luca', '2027-01-12', 'la merenda, le scarpe', 'Motoria,italiano'], ['Sara', '2027-01-11', '', 'Biochimica']]);
  const home = homeToday(sources, '2027-01-11').filter(i => i.kind === 'school'); assert.deepEqual(home.map(i => [i.title, i.group, i.time, i.bring]), [['Sara', 'today', '09:00–11:00', ''], ['Luca', 'today', '08:10–13:10', 'il libro di lettura'], ['Luca', 'tomorrow', '08:10–13:10', 'la merenda, le scarpe']]);
  assert.deepEqual(eveningItems(sources, '2027-01-11').filter(i => i.kind === 'school').map(i => [i.title, i.bring]), [['Luca', 'la merenda, le scarpe']]); assert.deepEqual(withLessons([], [LUCA], [], [], '2027-01-11'), []);
});
