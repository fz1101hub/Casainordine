// Eventi di famiglia (migrate_v94_eventi_bacheca.sql): cene, visite, viaggi, appuntamenti che si ripetono.
// Funzioni pure: le usano la sezione (app/Board.jsx), l'Agenda, «Oggi in casa», il calendario e l'avviso
// (lib/event-alerts.mjs).
import { addDaysISO, alertDate, daysInMonth } from './dates.mjs';

export const EVENT_REPEATS = Object.freeze(['none', 'week', 'biweek', 'month', 'year']);
export const EVENT_REMIND = Object.freeze([0, 1, 2, 3, 7, 14]);
export const EVENT_LIMITS = Object.freeze({ perSpace: 500, title: 120, place: 160, person: 40, people: 12, notes: 1000, days: 60, aheadDays: 90 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const days = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
export const clock = value => (value ? String(value).slice(0, 5) : '');

// La volta numero n di un evento che si ripete. Il 31 diventa l'ultimo giorno del mese, senza spostare le
// volte dopo; il 29 febbraio, negli anni non bisestili, il 28.
function turn(event, n) {
  if (event.repeats === 'week' || event.repeats === 'biweek') return addDaysISO(event.on_date, n * (event.repeats === 'week' ? 7 : 14));
  const [year, month, day] = event.on_date.split('-').map(Number), index = year * 12 + month - 1 + n * (event.repeats === 'year' ? 12 : 1);
  const y = Math.floor(index / 12), m = index % 12 + 1;
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, daysInMonth(y, m))).padStart(2, '0')}`;
}
function firstTurn(event, from) {
  if (from <= event.on_date) return 0;
  if (event.repeats === 'week' || event.repeats === 'biweek') return Math.ceil(days(event.on_date, from) / (event.repeats === 'week' ? 7 : 14));
  const [y1, m1] = event.on_date.split('-').map(Number), [y2, m2] = from.split('-').map(Number), months = (y2 - y1) * 12 + m2 - m1;
  return Math.max(0, Math.floor(months / (event.repeats === 'year' ? 12 : 1)) - 1);
}
// Tutte le volte che toccano i giorni da from a to: { start, end } (uguali se dura un giorno).
export function eventTimes(event, from, to) {
  if (!valid(event?.on_date) || !valid(from) || !valid(to)) return [];
  if (!event.repeats || event.repeats === 'none') {
    const end = event.until_on || event.on_date;
    return event.on_date <= to && end >= from ? [{ start: event.on_date, end }] : [];
  }
  const out = [], last = event.repeat_until && event.repeat_until < to ? event.repeat_until : to;
  for (let n = firstTurn(event, from); out.length < 800; n++) {
    const date = turn(event, n);
    if (date > last) break;
    if (date >= from) out.push({ start: date, end: date });
  }
  return out;
}
export const nextTime = (event, today) => eventTimes(event, today, addDaysISO(today, 800))[0] || null;

// Una riga per giorno: un viaggio di quattro giorni sta in tutti e quattro (part: giorno 2 di 4).
export function familyEvents(events = [], from, to) {
  const out = [];
  for (const event of events) for (const { start, end } of eventTimes(event, from, to)) {
    const of = days(start, end) + 1;
    for (let day = start < from ? from : start; day <= (end < to ? end : to); day = addDaysISO(day, 1)) {
      const n = days(start, day) + 1;
      out.push({ id: `${event.id}-${day}`, eventId: event.id, date: day, start, end, title: event.title, place: event.place || '', people: event.people || [], part: of > 1 ? { n, of } : null,
        time: n === 1 ? clock(event.at_time) : n === of ? clock(event.ends_time) : '', ends: of === 1 ? clock(event.ends_time) : '' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '00').localeCompare(b.time || '00') || a.title.localeCompare(b.title));
}

// Avvisi di oggi: nei giorni di anticipo scelti e di nuovo il giorno prima, per ogni volta che si ripete.
// event_date è il giorno dell'evento per il primo avviso e quello prima per il secondo: se un giro salta si
// recupera, mai due volte, e un evento spostato avvisa di nuovo per la data nuova.
export function pendingEvents(events = [], today) {
  const out = new Map();
  for (const event of events) {
    if (!Number.isInteger(event.remind_days)) continue;
    for (const { start } of eventTimes(event, today, addDaysISO(today, 14))) {
      if (start < today) continue;
      const due = alertDate(start, event.remind_days, today);
      if (due && !out.has(`${event.id}|${due}`)) out.set(`${event.id}|${due}`, { event, event_date: due, date: start, days: days(today, start) });
    }
  }
  return [...out.values()];
}

// Prossimi (dal più vicino) e finiti (gli ultimi in alto).
export function eventLists(events = [], today) {
  const rows = events.map(event => ({ event, next: nextTime(event, today) }));
  return { next: rows.filter(r => r.next).sort((a, b) => a.next.start.localeCompare(b.next.start) || clock(a.event.at_time).localeCompare(clock(b.event.at_time)) || a.event.title.localeCompare(b.event.title)),
    past: rows.filter(r => !r.next).map(r => r.event).sort((a, b) => b.on_date.localeCompare(a.on_date) || a.title.localeCompare(b.title)) };
}
export const personList = text => { const seen = new Set(); return String(text ?? '').split(/[,;]/).map(p => clean(p, EVENT_LIMITS.person)).filter(p => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase())); };

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeEvent(form = {}) {
  const title = clean(form.title, EVENT_LIMITS.title), repeats = EVENT_REPEATS.includes(form.repeats) ? form.repeats : 'none';
  if (title.length < 2) return { error: 'board.error.title' };
  if (!valid(form.on_date)) return { error: 'board.error.date' };
  const until_on = repeats === 'none' && form.until_on && form.until_on !== form.on_date ? form.until_on : null;
  if (until_on && (!valid(until_on) || until_on < form.on_date || days(form.on_date, until_on) > EVENT_LIMITS.days)) return { error: 'board.error.until' };
  const repeat_until = repeats !== 'none' && form.repeat_until ? form.repeat_until : null;
  if (repeat_until && (!valid(repeat_until) || repeat_until < form.on_date)) return { error: 'board.error.repeatUntil' };
  const at_time = clock(form.at_time) || null, ends_time = clock(form.ends_time) || null;
  if ((at_time && !TIME.test(at_time)) || (ends_time && (!TIME.test(ends_time) || !at_time || (!until_on && ends_time <= at_time)))) return { error: 'board.error.times' };
  const people = personList([...(form.people || []), form.others || ''].join(','));
  if (people.length > EVENT_LIMITS.people) return { error: 'board.error.people' };
  const remind = form.remind_days === '' || form.remind_days === null || form.remind_days === undefined ? null : Number(form.remind_days);
  return { value: { title, on_date: form.on_date, until_on, at_time, ends_time, place: clean(form.place, EVENT_LIMITS.place), people, repeats, repeat_until,
    remind_days: Number.isInteger(remind) && remind >= 0 && remind <= 14 ? remind : null, notes: clean(form.notes, EVENT_LIMITS.notes) } };
}
