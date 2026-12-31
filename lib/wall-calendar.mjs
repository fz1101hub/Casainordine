// Calendario dell'anno da appendere (scelta dell'utente del 31 dicembre 2026, giro 35): dodici fogli, uno al mese, o tutto l'anno in un foglio.
// Niente nel database: le voci sono quelle dell'Agenda, le scelte restano sul dispositivo. Funzioni pure per app/WallCalendar.jsx.
import { addDaysISO } from './dates.mjs';
import { weekStart } from './agenda.mjs';
import { feastOn } from './holidays.mjs';
export const WALL_KEY = 'casainordine-calendario';
export const WALL_SHOW = Object.freeze(['feasts', 'birthdays', 'family', 'school', 'custody', 'deadlines', 'health']);
const KINDS = Object.freeze({ birthdays: ['occasion'], family: ['event', 'trip', 'party', 'countdown', 'meeting', 'break'], school: ['school'], custody: ['custody'], deadlines: ['bill', 'installment', 'tax', 'contract', 'subscription', 'policy', 'fine', 'document', 'maintenance', 'condo', 'benefit', 'procedure'], health: ['health', 'care'] });
const TONE = Object.freeze({ birthdays: 'rose', family: 'green', school: 'blue', custody: 'blue', deadlines: 'yellow', health: 'yellow' });
// Le visite mediche sono spente: il calendario appeso lo leggono tutti.
export const WALL_DEFAULT = Object.freeze({ off: Object.freeze(['health']), format: 'months', paper: 'landscape', ink: 'color', title: '' });
export function normalizeWall(value) { const v = value && typeof value === 'object' ? value : {}; return { off: Array.isArray(v.off) ? WALL_SHOW.filter(s => v.off.includes(s)) : [...WALL_DEFAULT.off], format: v.format === 'year' ? 'year' : 'months', paper: v.paper === 'portrait' ? 'portrait' : 'landscape', ink: v.ink === 'light' ? 'light' : 'color', title: String(v.title ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 40) }; }
export function readWall(storage) { try { return normalizeWall(JSON.parse(storage?.getItem(WALL_KEY) || 'null')); } catch { return normalizeWall(null); } }
export function saveWall(storage, value) { try { storage.setItem(WALL_KEY, JSON.stringify(normalizeWall(value))); } catch {} }
// Da ottobre si prepara l'anno dopo.
export const wallYear = today => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 10 ? 1 : 0);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export function monthWeeks(year, month) { const first = iso(year, month, 1), last = addDaysISO(month === 12 ? iso(year + 1, 1, 1) : iso(year, month + 1, 1), -1), weeks = []; for (let day = weekStart(first); day <= last; day = addDaysISO(day, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => { const d = addDaysISO(day, i); return d >= first && d <= last ? d : null; })); return weeks; }
const groupOf = kind => WALL_SHOW.find(g => KINDS[g]?.includes(kind));
// Le voci dei giorni scelti; quelle che durano più giorni diventano strisce (viaggi, eventi, scuola chiusa).
export function wallData(sources = {}, items = [], year, prefs = WALL_DEFAULT) {
  const from = iso(year, 1, 1), to = iso(year, 12, 31), on = g => !prefs.off.includes(g), days = new Map(), bars = new Map(), push = (map, date, value) => { if (date >= from && date <= to) map.set(date, [...(map.get(date) || []), value]); };
  const bar = (id, start, end, title, tone) => { for (let d = start < from ? from : start; d <= end && d <= to; d = addDaysISO(d, 1)) push(bars, d, { id, title, tone, first: d === start || d === from }); };
  if (on('family')) for (const t of sources.trips || []) if (t.ends_on > t.starts_on) bar(`trip-${t.id}`, t.starts_on, t.ends_on, t.title, 'green');
  const long = new Set(); if (on('family')) for (const e of sources.events || []) if ((e.repeats || 'none') === 'none' && e.until_on && e.until_on > e.on_date) { long.add(e.id); bar(`event-${e.id}`, e.on_date, e.until_on, e.title, 'green'); }
  const shut = new Set(); if (on('school')) { const seen = new Set(); for (const e of sources.studentEvents || []) if (e.kind === 'closed' && e.until_on && e.until_on > e.on_date) { shut.add(e.id); const k = `${e.on_date}|${e.until_on}|${String(e.title).toLowerCase()}`; if (!seen.has(k)) { seen.add(k); bar(`school-${e.id}`, e.on_date, e.until_on, e.title, 'blue'); } } }
  for (const i of items) { const g = groupOf(i.kind); if (!g || !on(g)) continue; if (i.kind === 'school' && (i.sub === 'activity' || i.sub === 'homework' || (i.sub === 'closed' && [...shut].some(id => i.id === `school-${id}`)))) continue; if (i.kind === 'trip' && (i.sub === 'booking' || (sources.trips || []).some(t => t.ends_on > t.starts_on && i.id.startsWith(`trip-${t.id}-`)))) continue; if (i.kind === 'event' && long.has(i.eventId)) continue; if (i.kind === 'party' && i.sub !== 'day') continue; if (i.kind === 'break' && i.sub === 'open') continue; if (i.kind === 'care' && i.sub !== 'visit') continue; push(days, i.date, { ...i, tone: TONE[g] }); }
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, weeks: monthWeeks(year, m + 1).map(w => w.map((date, i) => (date ? { date, day: Number(date.slice(8)), sunday: i === 6, feast: on('feasts') ? feastOn(date) : null, items: days.get(date) || [], bars: (bars.get(date) || []).map(b => ({ ...b, first: b.first || i === 0 || date.endsWith('-01') })) } : null))) }));
  return { year, months, count: [...days.values()].reduce((s, l) => s + l.length, 0) + new Set([...bars.values()].flat().map(b => b.id)).size };
}
// Quante righe ci stanno in una casella: il foglio è alto quanto la carta, un mese con sei settimane ha caselle più basse.
export const cellRoom = (weeks, paper, busy = 0) => Math.max(1, (paper === 'portrait' ? (weeks > 5 ? 5 : 6) : weeks > 5 ? 3 : 4) - busy);
