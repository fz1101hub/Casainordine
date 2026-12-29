// Scuola e attività dei figli (migrate_v92_scuola_figli.sql): la settimana tipo di ogni figlio (giorni di
// scuola, sport e corsi), chi accompagna e chi va a prendere, verifiche, gite e chiusure. I figli non hanno
// bisogno di un account. Funzioni pure: le usano la sezione (app/School.jsx), l'Agenda, «Oggi in casa», il
// calendario e l'avviso (lib/school-alerts.mjs).
import { addDaysISO, alertDate } from './dates.mjs';

export const SLOT_KINDS = Object.freeze(['school', 'activity']);
export const EVENT_KINDS = Object.freeze(['test', 'exam', 'trip', 'meeting', 'deadline', 'closed', 'other']);
export const WEEKDAYS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);
export const REMIND_DAYS = Object.freeze([0, 1, 2, 3, 7, 14]);
export const SCHOOL_LIMITS = Object.freeze({ students: 12, slots: 60, events: 500, name: 40, school: 120, className: 40, contact: 160, notes: 500, title: 80, eventTitle: 120, subjects: 400, place: 120, bring: 160, eventBring: 200, person: 40, eventDays: 120, course: 120, grade: 12, credits: 60 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const hour = value => (value ? String(value).slice(0, 5) : '');
export const weekdayOf = iso => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7 + 1;
export const mondayOf = iso => addDaysISO(iso, 1 - weekdayOf(iso));
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
export const subjectList = text => clean(text, SCHOOL_LIMITS.subjects).split(/\s*[,;]\s*/).filter(Boolean);
const covers = (event, iso) => event.on_date <= iso && (event.until_on || event.on_date) >= iso;

// Che cosa ferma la settimana tipo in un giorno: una chiusura toglie le lezioni (e, se si vuole, sport e
// corsi); una gita di più giorni toglie tutto, perché il figlio è via.
function stopped(events, iso) {
  const today = events.filter(e => covers(e, iso));
  const away = today.some(e => e.kind === 'trip' && e.until_on && e.until_on > e.on_date), closed = today.filter(e => e.kind === 'closed');
  return { school: away || closed.length > 0, activity: away || closed.some(e => e.stops_activities) };
}
function slotOn(student, slot, iso) {
  if (slot.weekday !== weekdayOf(iso) || (slot.from_on && iso < slot.from_on) || (slot.until_on && iso > slot.until_on)) return false;
  return slot.kind !== 'school' || !((student.term_start && iso < student.term_start) || (student.term_end && iso > student.term_end));
}

// La giornata di un figlio: lezioni, sport e corsi con chi accompagna (il cambio di quel giorno, se c'è),
// e gli appuntamenti. In ordine di orario; prima le chiusure e quello che dura tutto il giorno.
export function studentDay(student, { slots = [], rides = [], events = [], parentOf } = {}, iso) {
  if (!valid(iso)) return [];
  const mine = events.filter(e => e.student_id === student.id), off = stopped(mine, iso), out = [];
  // Con due case accompagna chi li ha quel giorno (rideParents, lib/custody.mjs), se non c'è scritto qualcun altro.
  const usual = (slot, what, written) => (parentOf ? parentOf(student, iso, what, written) : written);
  for (const e of mine) if (covers(e, iso)) out.push({ id: `event-${e.id}-${iso}`, type: 'event', sub: e.kind, date: iso, first: e.on_date === iso, student, event: e, title: e.title, time: hour(e.at_time), ends: '', place: e.place || '', bring: e.bring || '', done: Boolean(e.done_on) });
  for (const s of slots) {
    if (s.student_id !== student.id || off[s.kind] || !slotOn(student, s, iso)) continue;
    const ride = rides.find(r => r.slot_id === s.id && r.on_date === iso) || null;
    out.push({ id: `slot-${s.id}-${iso}`, type: s.kind, sub: s.kind, date: iso, student, slot: s, ride, title: s.title || '', subjects: subjectList(s.subjects), place: s.place || '', bring: s.bring || '',
      time: hour(s.starts), ends: hour(s.ends), takes: ride ? ride.takes : usual(s, 'take', s.takes || ''), collects: ride ? ride.collects : usual(s, 'collect', s.collects || '') });
  }
  const rank = item => (item.time ? 1 : 0);
  return out.sort((a, b) => rank(a) - rank(b) || a.time.localeCompare(b.time) || (a.type === 'event' ? 0 : 1) - (b.type === 'event' ? 0 : 1) || a.title.localeCompare(b.title));
}
const byName = (a, b) => a.name.localeCompare(b.name);
export const dayOf = (students = [], sources = {}, iso) => [...students].sort(byName).flatMap(s => studentDay(s, sources, iso))
  .sort((a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || a.time.localeCompare(b.time));

// Nell'Agenda e nel calendario: appuntamenti non ancora fatti (il primo giorno) e sport e corsi. Le lezioni
// di tutti i giorni no: stanno nella sezione e in «Oggi in casa».
export function schoolEvents(students = [], sources = {}, from, to) {
  if (!valid(from) || !valid(to)) return [];
  const out = [], names = new Map(students.map(s => [s.id, s]));
  for (const e of sources.events || []) {
    const student = names.get(e.student_id);
    if (student && !e.done_on && e.on_date >= from && e.on_date <= to) out.push({ id: e.id, date: e.on_date, sub: e.kind, title: e.title, name: student.name, time: hour(e.at_time), place: e.place || '' });
  }
  for (let day = from; day <= to; day = addDaysISO(day, 1)) for (const student of students) for (const item of studentDay(student, sources, day))
    if (item.type === 'activity') out.push({ id: `${item.slot.id}-${day}`, date: day, sub: 'activity', title: item.title, name: student.name, time: item.time, place: item.place, takes: item.takes, collects: item.collects });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
}
// Per «Oggi in casa»: la scuola di oggi; quella di domani solo se c'è da portare qualcosa o se cambia chi accompagna.
export function schoolToday(students = [], sources = {}, today) {
  const tomorrow = addDaysISO(today, 1);
  return [today, tomorrow].flatMap(day => dayOf(students, sources, day).filter(i => i.type === 'school' && (day === today || i.bring || i.ride)));
}

// Avvisi di oggi: nei giorni di anticipo scelti e di nuovo il giorno prima. event_date è il giorno in cui
// l'avviso doveva partire: se un giro salta si recupera, e non parte mai due volte.
export function pendingSchool(events = [], today) {
  const out = [];
  for (const e of events) {
    if (e.done_on || !valid(e.on_date) || e.on_date < today || !Number.isInteger(e.remind_days)) continue;
    const due = alertDate(e.on_date, e.remind_days, today);
    if (due) out.push({ event: e, event_date: due, days: daysBetween(today, e.on_date) });
  }
  return out;
}

// Prossimi appuntamenti e quelli passati o fatti (gli ultimi in alto).
export function eventGroups(events = [], today) {
  const past = e => Boolean(e.done_on) || (e.until_on || e.on_date) < today;
  return { next: events.filter(e => !past(e)).sort((a, b) => a.on_date.localeCompare(b.on_date) || hour(a.at_time).localeCompare(hour(b.at_time)) || a.title.localeCompare(b.title)),
    past: events.filter(past).sort((a, b) => b.on_date.localeCompare(a.on_date) || a.title.localeCompare(b.title)) };
}
// Persone già scritte, per suggerirle nei campi «accompagna» e «va a prendere».
export function knownPeople(slots = [], rides = []) {
  const seen = new Map();
  for (const row of [...slots, ...rides]) for (const name of [row.takes, row.collects]) if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ===== Controlli prima di salvare: { value } oppure { error } (chiave del testo) =====
export function normalizeStudent(form = {}, others = []) {
  const name = clean(form.name, SCHOOL_LIMITS.name), term_start = form.term_start || null, term_end = form.term_end || null;
  if (!name) return { error: 'school.error.name' };
  if (others.some(s => s.id !== form.id && s.name.trim().toLowerCase() === name.toLowerCase())) return { error: 'school.error.sameName' };
  if ((term_start && !valid(term_start)) || (term_end && !valid(term_end)) || (term_start && term_end && term_end < term_start)) return { error: 'school.error.term' };
  const level = form.level === 'university' ? 'university' : 'school';
  return { value: { name, level, course: level === 'university' ? clean(form.course, SCHOOL_LIMITS.course) : '', school: clean(form.school, SCHOOL_LIMITS.school), class_name: clean(form.class_name, SCHOOL_LIMITS.className), contact: clean(form.contact, SCHOOL_LIMITS.contact), term_start, term_end, notes: clean(form.notes, SCHOOL_LIMITS.notes) } };
}
// weekdays: i giorni scelti nel modulo; ne esce una riga per giorno. taken: giorni di scuola già scritti.
export function normalizeSlot(form = {}, taken = []) {
  const kind = SLOT_KINDS.includes(form.kind) ? form.kind : 'school', title = clean(form.title, SCHOOL_LIMITS.title);
  const weekdays = [...new Set((form.weekdays || []).map(Number))].filter(d => WEEKDAYS.includes(d)).sort();
  if (kind === 'activity' && title.length < 2) return { error: 'school.error.activity' };
  if (!weekdays.length) return { error: 'school.error.weekday' };
  if (kind === 'school' && weekdays.some(d => taken.includes(d))) return { error: 'school.error.dayTaken' };
  const starts = hour(form.starts) || null, ends = hour(form.ends) || null;
  if ((starts && !TIME.test(starts)) || (ends && !TIME.test(ends)) || (starts && ends && ends <= starts)) return { error: 'school.error.times' };
  const from_on = (kind === 'activity' && form.from_on) || null, until_on = (kind === 'activity' && form.until_on) || null;
  if ((from_on && !valid(from_on)) || (until_on && !valid(until_on)) || (from_on && until_on && until_on < from_on)) return { error: 'school.error.period' };
  return { weekdays, value: { title: kind === 'school' ? '' : title, subjects: kind === 'school' ? subjectList(form.subjects).join(', ') : '', starts, ends, place: clean(form.place, SCHOOL_LIMITS.place), bring: clean(form.bring, SCHOOL_LIMITS.bring),
    takes: clean(form.takes, SCHOOL_LIMITS.person), collects: clean(form.collects, SCHOOL_LIMITS.person), from_on, until_on } };
}
export function normalizeEvent(form = {}) {
  const kind = EVENT_KINDS.includes(form.kind) ? form.kind : 'other', title = clean(form.title, SCHOOL_LIMITS.eventTitle), until_on = form.until_on && form.until_on !== form.on_date ? form.until_on : null;
  if (title.length < 2) return { error: 'school.error.event' };
  if (!valid(form.on_date)) return { error: 'school.error.date' };
  if (until_on && (!valid(until_on) || until_on < form.on_date || daysBetween(form.on_date, until_on) > SCHOOL_LIMITS.eventDays)) return { error: 'school.error.until' };
  const at_time = kind === 'closed' ? null : hour(form.at_time) || null;
  if (at_time && !TIME.test(at_time)) return { error: 'school.error.times' };
  // Crediti e voto solo per un esame (dalla v131).
  const credits = kind === 'exam' && form.credits !== '' && form.credits != null ? Number(form.credits) : null;
  if (credits !== null && !(Number.isInteger(credits) && credits >= 1 && credits <= SCHOOL_LIMITS.credits)) return { error: 'school.error.credits' };
  const remind = form.remind_days === '' || form.remind_days === null || form.remind_days === undefined ? null : Number(form.remind_days);
  return { value: { kind, title, on_date: form.on_date, until_on, at_time, place: kind === 'closed' ? '' : clean(form.place, SCHOOL_LIMITS.place), credits, grade: kind === 'exam' ? clean(form.grade, SCHOOL_LIMITS.grade) : '', bring: clean(form.bring, SCHOOL_LIMITS.eventBring), notes: clean(form.notes, SCHOOL_LIMITS.notes),
    remind_days: Number.isInteger(remind) && remind >= 0 && remind <= 14 ? remind : null, stops_activities: kind === 'closed' && Boolean(form.stops_activities) } };
}
export const normalizeRide = form => ({ takes: clean(form.takes, SCHOOL_LIMITS.person), collects: clean(form.collects, SCHOOL_LIMITS.person) });
