// Orario delle lezioni, ora per ora (scelta dell'utente del 29 dicembre 2026, giro 22; migrate_v131): per i figli a scuola e per chi
// va all'università. Funzioni pure per app/Lessons.jsx (dentro «Scuola e attività»), per la Home e per l'avviso della sera.
// - Una lezione torna ogni settimana, oppure solo nelle settimane A o B: la A comincia dal lunedì scritto nel figlio (week_a_on).
//   Con due date vale solo per un semestre. Nei festivi, quando la scuola è chiusa e in gita di più giorni non c'è lezione.
// - Una giornata si scrive in una riga: «Italiano, Matematica x2, intervallo 15, Inglese (aula 4)».
// - Gli appelli sono gli appuntamenti di tipo 'exam', con aula, crediti e voto. La media si fa solo con i voti da 18 a 30.
import { addDaysISO } from './dates.mjs';
import { isHoliday } from './installments.mjs';
import { WEEKDAYS, daysBetween, mondayOf, weekdayOf } from './school.mjs';

export const LESSON_WEEKS = Object.freeze(['all', 'a', 'b']);
export const STUDENT_LEVELS = Object.freeze(['school', 'university']);
export const LESSON_LIMITS = Object.freeze({ subject: 80, teacher: 80, room: 120, bring: 160, url: 300, perStudent: 120, perDay: 14, tones: 7, course: 120 });
const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const fold = text => clean(text, 80).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
export const hm = time => String(time || '').slice(0, 5);
const minutes = time => Number(hm(time).slice(0, 2)) * 60 + Number(hm(time).slice(3, 5)), clock = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const lessonMinutes = lesson => minutes(lesson.ends_at) - minutes(lesson.starts_at);

// Settimana A o B di un giorno; null se non si sa da quando contare.
export const weekLetter = (student, iso) => (student.week_a_on ? (Math.floor(daysBetween(student.week_a_on, mondayOf(iso)) / 7) % 2 ? 'b' : 'a') : null);
// Che cosa ferma le lezioni in un giorno: null, 'holiday', 'closed', 'away' o 'term'.
export function lessonStop(student, events = [], iso) {
  if (isHoliday(iso)) return 'holiday';
  if ((student.term_start && iso < student.term_start) || (student.term_end && iso > student.term_end)) return 'term';
  const mine = events.filter(e => e.student_id === student.id && e.on_date <= iso && (e.until_on || e.on_date) >= iso);
  return mine.some(e => e.kind === 'closed') ? 'closed' : mine.some(e => e.kind === 'trip' && e.until_on && e.until_on > e.on_date) ? 'away' : null;
}
const onWeek = (student, lesson, iso) => { if (lesson.weeks !== 'a' && lesson.weeks !== 'b') return true; const letter = weekLetter(student, iso); return !letter || letter === lesson.weeks; };
const inside = (lesson, iso) => !(lesson.from_on && iso < lesson.from_on) && !(lesson.until_on && iso > lesson.until_on);
const byTime = (a, b) => hm(a.starts_at).localeCompare(hm(b.starts_at)) || hm(a.ends_at).localeCompare(hm(b.ends_at)) || a.subject.localeCompare(b.subject);
// Le lezioni di un giorno, in ordine. always: anche se quel giorno la scuola è chiusa (per vedere l'orario com'è di solito).
export function lessonsOn(student, lessons = [], events = [], iso, { always = false } = {}) {
  if (!always && lessonStop(student, events, iso)) return [];
  return lessons.filter(l => l.student_id === student.id && l.weekday === weekdayOf(iso) && inside(l, iso) && onWeek(student, l, iso)).sort(byTime);
}
// Il colore di ogni materia: sempre lo stesso, dall'ordine alfabetico.
export function toneOf(lessons = [], studentId) {
  const names = [...new Set(lessons.filter(l => l.student_id === studentId).map(l => fold(l.subject)))].sort(), map = new Map(names.map((name, i) => [name, (i % LESSON_LIMITS.tones) + 1]));
  return subject => map.get(fold(subject)) || 1;
}
// La settimana: { days: [{ iso, stop }], rows: [{ time, cells: [[lezioni]] }], letter }. Una riga per ora di inizio.
export function lessonWeek(student, lessons = [], events = [], monday) {
  const all = WEEKDAYS.map(n => { const iso = addDaysISO(monday, n - 1); return { iso, stop: lessonStop(student, events, iso), list: lessonsOn(student, lessons, events, iso, { always: true }) }; });
  const last = Math.max(5, ...all.map((d, i) => (d.list.length ? i + 1 : 0))), days = all.slice(0, last), times = [...new Set(days.flatMap(d => d.list.map(l => hm(l.starts_at))))].sort();
  return { letter: lessons.some(l => l.student_id === student.id && l.weeks !== 'all') ? weekLetter(student, monday) : null, days: days.map(({ iso, stop }) => ({ iso, stop })), rows: times.map(time => ({ time, cells: days.map(d => d.list.filter(l => hm(l.starts_at) === time)) })) };
}
// Il prossimo giorno con lezione, da adesso: { iso, list, now } (now: la lezione in corso). Al massimo due settimane avanti.
export function nextLessons(student, lessons = [], events = [], today, time = '00:00') {
  for (let i = 0; i < 15; i++) { const iso = addDaysISO(today, i), list = lessonsOn(student, lessons, events, iso).filter(l => i || hm(l.ends_at) > time); if (list.length) return { iso, list, now: i ? null : list.find(l => hm(l.starts_at) <= time) || null }; }
  return null;
}
export const bringList = list => [...new Set(list.map(l => clean(l.bring, LESSON_LIMITS.bring)).filter(Boolean))];
// Ogni materia con chi la insegna, le aule e le ore alla settimana (le settimane alterne contano metà).
export function subjectsOf(lessons = [], studentId, iso) {
  const map = new Map();
  for (const l of lessons) { if (l.student_id !== studentId || (l.until_on && l.until_on < iso)) continue; const key = fold(l.subject), one = map.get(key) || { subject: l.subject, teachers: new Set(), rooms: new Set(), minutes: 0 }; if (l.teacher) one.teachers.add(l.teacher); if (l.room) one.rooms.add(l.room); one.minutes += lessonMinutes(l) / (l.weeks === 'all' ? 1 : 2); map.set(key, one); }
  return [...map.values()].map(s => ({ ...s, teachers: [...s.teachers], rooms: [...s.rooms] })).sort((a, b) => a.subject.localeCompare(b.subject));
}
const together = (a, b) => (a.weeks === 'all' || b.weeks === 'all' || a.weeks === b.weeks) && !(a.until_on && b.from_on && a.until_on < b.from_on) && !(b.until_on && a.from_on && b.until_on < a.from_on);
// Lezioni che si sovrappongono: { id: materia dell'altra }.
export function overlaps(lessons = [], studentId) {
  const mine = lessons.filter(l => l.student_id === studentId).sort((a, b) => a.weekday - b.weekday || byTime(a, b)), out = {};
  for (const [i, a] of mine.entries()) for (const b of mine.slice(i + 1)) if (a.weekday === b.weekday && hm(b.starts_at) < hm(a.ends_at) && together(a, b)) { out[a.id] ||= b.subject; out[b.id] ||= a.subject; }
  return out;
}

// ----- Una giornata in una riga -----
const PAUSE = /^(intervallo|ricreazione|pausa|mensa|pranzo|break|recess|lunch|recreo|descanso|comida|recre|recreation|pause|dejeuner|gro(?:ss|ß)e pause|mittagspause|mittag|intervalo|recreio|almoco)(?:\s+(\d{1,3}))?$/;
export const isPause = text => PAUSE.test(fold(text).replace(/[^\p{L}\d ]+/gu, ' ').replace(/\s+/g, ' ').trim());
// { lessons: [{ subject, room, starts_at, ends_at }] } oppure { error }. Un orario davanti («10:15 Inglese») sposta l'ora.
export function parseDay(text, { starts = '08:00', length = 60, pause = 15 } = {}) {
  if (!TIME.test(starts) || !(length >= 20 && length <= 300)) return { error: 'lessons.error.times' };
  let at = minutes(starts); const out = [];
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    let item = clean(raw, 200); if (!item) continue;
    const when = item.match(/^(\d{1,2})[:.](\d{2})\s*(?:[-–—:]\s*)?/); if (when && Number(when[1]) < 24 && Number(when[2]) < 60) { at = Number(when[1]) * 60 + Number(when[2]); item = item.slice(when[0].length).trim(); if (!item) continue; }
    const rest = fold(item).match(PAUSE); if (rest) { at += Math.min(240, Number(rest[2]) || pause); continue; }
    const times = item.match(/\s*[x×]\s*(\d)$/i) || item.match(/\s+\((\d)\s*h\)$/i), count = times ? Math.max(1, Number(times[1])) : 1; if (times) item = item.slice(0, times.index).trim();
    const room = item.match(/\(([^)]{1,120})\)$/); if (room) item = item.slice(0, room.index).trim();
    const subject = clean(item, LESSON_LIMITS.subject); if (!subject) return { error: 'lessons.error.subject' };
    const end = at + length * count; if (end > 1439) return { error: 'lessons.error.late' };
    const last = out.at(-1); if (last && !room && fold(last.subject) === fold(subject) && minutes(last.ends_at) === at) last.ends_at = clock(end); else out.push({ subject, room: room ? clean(room[1], LESSON_LIMITS.room) : '', starts_at: clock(at), ends_at: clock(end) });
    at = end;
  }
  return out.length > LESSON_LIMITS.perDay ? { error: 'lessons.error.many' } : out.length ? { lessons: out } : { error: 'lessons.error.subject' };
}
// Dai giorni di scuola già scritti con le materie: ogni giorno diviso in parti uguali.
export function fromSlots(student, slots = []) {
  return slots.filter(s => s.student_id === student.id && s.kind === 'school' && s.subjects && s.starts && s.ends).flatMap(s => {
    const names = s.subjects.split(/\s*[,;]\s*/).filter(Boolean), length = Math.floor((minutes(s.ends) - minutes(s.starts)) / names.length / 5) * 5, day = length >= 20 ? parseDay(names.join(','), { starts: hm(s.starts), length }) : null;
    return day?.lessons ? day.lessons.map(l => ({ ...l, weekday: s.weekday })) : [];
  });
}

// ----- Prima di salvare -----
export function normalizeLesson(form = {}) {
  const subject = clean(form.subject, LESSON_LIMITS.subject), weekdays = [...new Set((form.weekdays || []).map(Number))].filter(d => WEEKDAYS.includes(d)).sort(), starts = hm(form.starts_at), ends = hm(form.ends_at), url = String(form.url || '').trim(), from_on = form.from_on || null, until_on = form.until_on || null, weeks = LESSON_WEEKS.includes(form.weeks) ? form.weeks : 'all';
  if (!subject) return { error: 'lessons.error.subject' };
  if (!weekdays.length) return { error: 'lessons.error.weekday' };
  if (!TIME.test(starts) || !TIME.test(ends) || ends <= starts) return { error: 'lessons.error.times' };
  if (url && !(/^https:\/\/[^\s]+$/i.test(url) && url.length <= LESSON_LIMITS.url)) return { error: 'lessons.error.url' };
  if ((from_on && !valid(from_on)) || (until_on && !valid(until_on)) || (from_on && until_on && until_on < from_on)) return { error: 'lessons.error.period' };
  if (weeks !== 'all' && !valid(form.week_a_on)) return { error: 'lessons.error.weekA' };
  return { weekdays, week_a_on: weeks === 'all' ? null : mondayOf(form.week_a_on), value: { subject, starts_at: starts, ends_at: ends, room: clean(form.room, LESSON_LIMITS.room), teacher: clean(form.teacher, LESSON_LIMITS.teacher), bring: clean(form.bring, LESSON_LIMITS.bring), url: url.replace(/^https/i, 'https'), weeks, from_on, until_on } };
}

// ----- Esami -----
export const gradeValue = grade => { const m = fold(grade).match(/^(1[89]|2\d|30)(?:\s*\/\s*30)?(?:\s*(?:e\s*)?(l|lode))?$/); return m ? { value: Number(m[1]), honours: Boolean(m[2]) && m[1] === '30' } : null; };
// next: appelli da dare; passed: quelli con un voto. average e weighted (sui crediti) solo con i voti da 18 a 30.
export function examsOf(events = [], studentId, today) {
  const mine = events.filter(e => e.kind === 'exam' && e.student_id === studentId), passed = mine.filter(e => e.grade).sort((a, b) => b.on_date.localeCompare(a.on_date) || a.title.localeCompare(b.title)), next = mine.filter(e => !e.grade && !e.done_on && e.on_date >= today).sort((a, b) => a.on_date.localeCompare(b.on_date) || hm(a.at_time).localeCompare(hm(b.at_time))), waiting = mine.filter(e => !e.grade && !e.done_on && e.on_date < today).sort((a, b) => b.on_date.localeCompare(a.on_date));
  const marks = passed.map(e => ({ n: gradeValue(e.grade)?.value, credits: Number(e.credits) || 0 })), known = marks.filter(m => m.n), heavy = known.filter(m => m.credits), sum = heavy.reduce((t, m) => t + m.credits, 0);
  return { next, waiting, passed, credits: marks.reduce((t, m) => t + m.credits, 0), average: known.length ? known.reduce((t, m) => t + m.n, 0) / known.length : null, weighted: sum ? heavy.reduce((t, m) => t + m.n * m.credits, 0) / sum : null };
}
export const finalBase = weighted => (weighted ? weighted * 110 / 30 : null);

// ----- Home e avviso della sera -----
// Le lezioni di oggi, e quelle di domani se c'è qualcosa da portare; per chi va all'università anche senza. out: le voci di scuola
// già pronte (lib/school.mjs, schoolToday), a cui si aggiunge quello che c'è da portare per le materie.
export function withLessons(items = [], students = [], lessons = [], events = [], today) {
  const out = items.map(i => ({ ...i }));
  if (lessons.length) for (const student of students) for (const iso of [today, addDaysISO(today, 1)]) {
    const list = lessonsOn(student, lessons, events, iso); if (!list.length) continue;
    const bring = bringList(list), subjects = [...new Set(list.map(l => l.subject))], found = out.find(i => i.type === 'school' && i.student.id === student.id && i.date === iso);
    if (found) { found.bring = [found.bring, ...bring].filter(Boolean).join(', '); if (!found.subjects?.length) found.subjects = subjects; continue; }
    if (iso !== today && !bring.length && student.level !== 'university') continue;
    out.push({ id: `lessons-${student.id}-${iso}`, type: 'school', sub: 'school', date: iso, student, slot: null, ride: null, title: '', subjects, place: list[0].room || '', bring: bring.join(', '), time: hm(list[0].starts_at), ends: list.map(l => hm(l.ends_at)).sort().at(-1), takes: '', collects: '' });
  }
  return out;
}
