// Riunione di famiglia (scelta dell'utente del 29 dicembre 2026, giro 23; migrate_v132): il giorno fisso, com'è andata la settimana,
// di che cosa parlare, i grazie e quello che si è deciso. Funzioni pure per app/Meeting.jsx, l'Agenda, la Home e l'avviso.
// - La settimana passata sono gli ultimi sette giorni, oggi compreso; quella che viene i sette dopo.
// - Un punto resta aperto finché non si chiude una riunione con quello che si è deciso; i grazie si chiudono tutti.
import { addDaysISO } from './dates.mjs';
import { weekdayOf } from './school.mjs';

export const MEETING_LIMITS = Object.freeze({ body: 300, outcome: 300, summary: 1000, points: 300, meetings: 200, past: 6, ahead: 7 });
export const POINT_KINDS = Object.freeze(['talk', 'thanks']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d/;
const clean = (value, max, lines = false) => String(value ?? '').replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ').replace(/[^\S\n]+/g, ' ').trim().slice(0, max).trim();
export const hm = time => String(time || '').slice(0, 5);

// Il prossimo giorno di riunione, oggi compreso (se non è già stata fatta).
export function nextMeeting(settings, meetings = [], today) { if (!settings) return null; const n = (settings.weekday - weekdayOf(today) + 7) % 7, date = addDaysISO(today, n); return { date: meetings.some(m => m.held_on === date) ? addDaysISO(date, 7) : date, time: hm(settings.at_time) }; }
export function meetingEvents(settings = [], from, to) { const [one] = settings, out = []; if (!one) return out; for (let iso = addDaysISO(from, (one.weekday - weekdayOf(from) + 7) % 7); iso <= to; iso = addDaysISO(iso, 7)) out.push({ id: iso, date: iso, time: hm(one.at_time) }); return out; }

const count = (map, name, n = 1) => { if (name) map.set(name, (map.get(name) || 0) + n); };
const ranked = map => [...map].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
// Com'è andata: { tasks, chores: [{ name, count }], paid: { count, amount }, spent, exams: [{ title, grade }], quiet }.
export function weekBehind({ tasks = [], choreLog = [], bills = [], expenses = [], exams = [] } = {}, today) {
  const from = addDaysISO(today, -MEETING_LIMITS.past), inside = value => { const iso = String(value || '').slice(0, 10); return iso >= from && iso <= today; }, chores = new Map(); for (const c of choreLog) if (inside(c.done_on)) count(chores, c.done_by_name);
  const paid = bills.filter(b => inside(b.paid_at)), spent = expenses.filter(e => inside(e.incurred_on)).reduce((t, e) => t + (Number(e.amount) || 0), 0), done = tasks.filter(t => inside(t.done_at)).length, graded = exams.filter(e => e.grade && inside(e.on_date)).map(e => ({ title: e.title, grade: e.grade }));
  const out = { from, tasks: done, chores: ranked(chores), paid: { count: paid.length, amount: paid.reduce((t, b) => t + (Number(b.amount) || 0), 0) }, spent, exams: graded }; return { ...out, quiet: !out.tasks && !out.chores.length && !out.paid.count && !out.spent && !graded.length };
}
// Che cosa vale la pena dire, ricavato da quello che c'è: attività in ritardo, vacanze scoperte, decisioni da votare.
export function hints({ items = [], decisions = [], points = [] } = {}, today) {
  const late = items.filter(i => i.kind === 'task' && i.date < today).length, open = items.filter(i => i.kind === 'break' && i.sub === 'open').reduce((n, i) => n + (i.count || 0), 0), votes = decisions.filter(d => d.status === 'open'), out = [];
  if (open) out.push({ id: 'breaks', count: open, tab: 'breaks' }); if (late) out.push({ id: 'late', count: late, tab: 'tasks' }); for (const d of votes.slice(0, 3)) if (!points.some(p => !p.meeting_id && p.body === d.title)) out.push({ id: `vote-${d.id}`, title: d.title, tab: 'decisions' }); for (const i of items.filter(x => x.kind === 'pact' && x.date <= addDaysISO(today, 7)).slice(0, 3)) out.push({ id: i.id, title: i.title, key: 'pact', tab: 'pacts' }); return out;
}
export const openPoints = (points = [], kind = 'talk') => points.filter(p => !p.meeting_id && p.kind === kind).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
// Quelli che si chiudono con la riunione: decisi, e tutti i grazie.
export const closingPoints = (points = []) => points.filter(p => !p.meeting_id && (p.kind === 'thanks' || p.settled));
export function meetingHistory(meetings = [], points = []) { return [...meetings].sort((a, b) => b.held_on.localeCompare(a.held_on)).map(m => { const mine = points.filter(p => p.meeting_id === m.id); return { ...m, talk: mine.filter(p => p.kind === 'talk'), thanks: mine.filter(p => p.kind === 'thanks') }; }); }

export function normalizePoint(form = {}) { const body = clean(form.body, MEETING_LIMITS.body); return body ? { value: { body, kind: POINT_KINDS.includes(form.kind) ? form.kind : 'talk' } } : { error: 'meeting.error.body' }; }
export function normalizeSettings(form = {}) { const weekday = Number(form.weekday), at = hm(form.at_time); if (!(weekday >= 1 && weekday <= 7)) return { error: 'meeting.error.day' }; if (at && !TIME.test(at)) return { error: 'meeting.error.time' }; return { value: { weekday, at_time: at || null } }; }
export const cleanSummary = text => clean(text, MEETING_LIMITS.summary, true), cleanOutcome = text => clean(text, MEETING_LIMITS.outcome);
// L'avviso del giorno: { date, time, count } oppure null.
export function meetingToday({ settings = [], meetings = [], points = [] } = {}, today) { const [one] = settings; if (!one || one.weekday !== weekdayOf(today) || meetings.some(m => m.held_on === today)) return null; return { date: today, time: hm(one.at_time), count: openPoints(points).length }; }
