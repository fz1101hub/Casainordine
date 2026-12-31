// Conto alla rovescia (scelta dell'utente del 31 dicembre 2026, giro 35; migrate_v136): quanti giorni mancano a un giorno scritto da voi, a un
// viaggio, una festa, un compleanno o alle vacanze da scuola. Funzioni pure per app/Countdown.jsx.
import { addDaysISO } from './dates.mjs';
import { occasionEvents } from './occasions.mjs';
import { treeBirthdays } from './together.mjs';
export const COUNT_ICONS = Object.freeze(['star', 'sea', 'mountain', 'plane', 'party', 'cake', 'school', 'gift', 'ball', 'heart', 'snow', 'sun']);
export const COUNT_LIMITS = Object.freeze({ rows: 200, title: 80, who: 60, ahead: 370, auto: 12, boxes: 98, weeks: 60 });
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
export const daysUntil = (today, date) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
export function normalizeCountdown(form = {}, today = '') {
  const title = clean(form.title, COUNT_LIMITS.title); if (!title) return { error: 'countdown.error.title' }; if (!valid(form.on_date)) return { error: 'countdown.error.date' };
  if (form.on_date < today && form.on_date !== form.was) return { error: 'countdown.error.past' }; if (daysUntil(today, form.on_date) > 3660) return { error: 'countdown.error.far' };
  return { value: { title, on_date: form.on_date, icon: COUNT_ICONS.includes(form.icon) ? form.icon : 'star', for_who: clean(form.for_who, COUNT_LIMITS.who) } };
}
export const ownWaits = (rows = [], today) => rows.map(r => ({ id: r.id, source: 'own', title: r.title, date: r.on_date, icon: r.icon, who: r.for_who || '', days: daysUntil(today, r.on_date), row: r })).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
const same = t => clean(t, 200).toLowerCase();
// Quello che è già nell'app: viaggi, feste, ricorrenze (anche dell'albero) e chiusure della scuola di almeno tre giorni. Una volta sola, e non
// quello che è già tra i conti scritti da voi.
export function autoWaits({ trips = [], parties = [], occasions = [], relatives = [], students = [], studentEvents = [] } = {}, own = [], today) {
  const to = addDaysISO(today, COUNT_LIMITS.ahead), out = [], add = (source, id, date, icon, title, extra = {}) => { if (valid(date) && date >= today && date <= to) out.push({ id: `${source}-${id}`, source, date, icon, title, who: '', days: daysUntil(today, date), ...extra }); };
  for (const t of trips) add('trip', t.id, t.starts_on, 'plane', t.title);
  for (const p of parties) if (!p.closed_on) add('party', p.id, p.on_date, 'party', p.title);
  for (const e of [...occasionEvents(occasions, today, to), ...treeBirthdays(relatives, occasions, today, to).map(e => ({ ...e, kind: 'birthday' }))]) add('occasion', e.id, e.date, e.kind === 'birthday' ? 'cake' : 'heart', e.name, { kind: e.kind, years: e.years });
  const names = new Map(students.map(s => [s.id, s.name])); for (const e of studentEvents) if (e.kind === 'closed' && e.until_on && daysUntil(e.on_date, e.until_on) >= 2) add('school', e.id, e.on_date, 'sun', e.title, { who: names.get(e.student_id) || '' });
  const seen = new Map(own.map(o => [`${o.date}|${same(o.title)}`, true])); return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)).filter(w => { const k = `${w.date}|${same(w.title)}`, before = seen.get(k); if (!before) { seen.set(k, w); return true; } if (before !== true && w.who && before.who && !before.who.split(', ').includes(w.who)) before.who = `${before.who}, ${w.who}`; return false; });
}
// La striscia da colorare: una casella al giorno fino a 98 giorni, poi una alla settimana. L'ultima è il giorno atteso.
export function strip(today, date) {
  const days = daysUntil(today, date); if (days < 1) return { by: 'day', boxes: [] };
  if (days <= COUNT_LIMITS.boxes) return { by: 'day', boxes: Array.from({ length: days }, (_, i) => ({ n: days - i, date: addDaysISO(today, i) })) };
  const weeks = Math.ceil(days / 7); return { by: 'week', boxes: Array.from({ length: Math.min(weeks, COUNT_LIMITS.weeks) }, (_, i) => ({ n: weeks - i, date: addDaysISO(today, i * 7) })), cut: weeks > COUNT_LIMITS.weeks };
}
