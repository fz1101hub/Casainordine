// Compiti dei figli (scelta dell'utente del 29 dicembre 2026, giro 24; migrate_v133_compiti_posti_gruppi.sql). Funzioni pure per
// app/Homework.jsx, l'Agenda, «Oggi in casa» e l'avviso della sera. I compiti passati da più di un anno si cancellano da soli
// (lib/daily-jobs.mjs): altrimenti in due anni di scuola si arriverebbe al limite.
import { addDaysISO } from './dates.mjs';
import { lessonsOn } from './lessons.mjs';

export const HOMEWORK_LIMITS = Object.freeze({ title: 600, subject: 80, perStudent: 2000, late: 21, recent: 14, ahead: 120, keep: 400 });
export const HOMEWORK_COLUMNS = 'id,student_id,due_on,subject,title,done_on,created_at';
const ISO = /^\d{4}-\d{2}-\d{2}$/, fold = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const valid = iso => ISO.test(iso || '') && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso && iso >= '2000-01-01';
export const tidyHomework = text => String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, HOMEWORK_LIMITS.title).trim();
export function normalizeHomework(form = {}) {
  const title = tidyHomework(form.title); if (!title) return { error: 'homework.error.title' }; if (!valid(form.due_on)) return { error: 'homework.error.date' };
  return { value: { due_on: form.due_on, subject: String(form.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, HOMEWORK_LIMITS.subject), title } };
}
const order = (a, b) => a.due_on.localeCompare(b.due_on) || a.subject.localeCompare(b.subject) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id));
// { late: da recuperare, days: [{ iso, list }] da oggi in poi, done: fatti di recente }. Uno fatto resta nel suo giorno finché il giorno non è passato.
export function homeworkDays(rows = [], today) {
  const late = [], done = [], map = new Map();
  for (const h of [...rows].sort(order)) { if (h.due_on >= today) map.set(h.due_on, [...(map.get(h.due_on) || []), h]); else if (h.done_on) done.push(h); else if (h.due_on >= addDaysISO(today, -HOMEWORK_LIMITS.late)) late.push(h); }
  return { late, days: [...map].map(([iso, list]) => ({ iso, list })), done: done.filter(h => h.due_on >= addDaysISO(today, -HOMEWORK_LIMITS.recent)).reverse() };
}
// Il prossimo giorno in cui c'è quella materia, da domani, secondo l'orario delle lezioni. '' se non si sa.
export function nextLesson(student, lessons = [], events = [], subject, today) {
  const key = fold(subject); if (!student || !key) return '';
  for (let i = 1; i <= 21; i++) { const iso = addDaysISO(today, i); if (lessonsOn(student, lessons, events, iso).some(l => fold(l.subject) === key)) return iso; } return '';
}
export const sameHomework = (a, b) => a.due_on === b.due_on && fold(a.subject) === fold(b.subject) && fold(a.title).replace(/\s+/g, ' ') === fold(b.title).replace(/\s+/g, ' ');
// Quelli ancora da fare, un figlio e un giorno per volta: { id, date, name, count, subjects }.
export function homeworkEvents(students = [], rows = [], from, to) {
  const map = new Map(); for (const h of [...rows].sort(order)) { if (h.done_on || h.due_on < from || h.due_on > to) continue; const key = `${h.student_id}-${h.due_on}`; map.set(key, [...(map.get(key) || []), h]); }
  return [...map].flatMap(([key, list]) => { const student = students.find(s => s.id === list[0].student_id); return student ? [{ id: `homework-${key}`, date: list[0].due_on, name: student.name, count: list.length, subjects: [...new Set(list.map(h => h.subject || h.title.split('\n')[0].slice(0, 40)))] }] : []; }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
