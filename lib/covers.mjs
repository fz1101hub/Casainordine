// Chi sta con i figli quando chi li ha è al lavoro (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v126): la
// babysitter, una nonna, un'amica. Funzioni pure per app/Covers.jsx, per i figli con due case, per l'Agenda e per gli avvisi.
// - Una sera o una notte ha un giorno, un'ora di inizio e una di fine: se finisce prima di cominciare finisce il giorno dopo.
// - Una notte è coperta quando qualcuno ha detto di sì e ci sta per almeno metà del tempo che serve.
// - Le ore si segnano dopo, con un tocco, fra quelle della babysitter: qui non si calcola nessuna paga.
// - Nessuno in casa: le ore in cui sono al lavoro tutti quelli con i turni segnati (almeno due persone), fuori dall'orario di
//   scuola. Di chi non ha i turni segnati non si sa niente, e non si dice.
import { addDaysISO } from './dates.mjs';
import { childrenOf, nightOf } from './custody.mjs';
import { isHoliday } from './installments.mjs';
import { daysBetween, weekdayOf } from './school.mjs';
import { shiftOn, works } from './shifts.mjs';

export const COVER_STATES = Object.freeze(['asked', 'yes', 'no']);
export const COVER_LIMITS = Object.freeze({ who: 80, children: 80, notes: 200, perSpace: 1000, days: 28, back: 31 });
const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const minutes = time => Number(String(time).slice(0, 2)) * 60 + Number(String(time).slice(3, 5)), clock = n => { const m = ((Math.round(n) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const hm = time => String(time || '').slice(0, 5);

// Quanto dura, in minuti, e le ore da segnare (al quarto d'ora).
export const coverMinutes = cover => { const n = minutes(cover.ends_at) - minutes(cover.starts_at); return n > 0 ? n : n + 1440; };
export const coverHours = cover => Math.max(0.25, Math.round(coverMinutes(cover) / 15) / 4);
const endsNextDay = cover => minutes(cover.ends_at) <= minutes(cover.starts_at);
// È finita? Il giorno dopo per una notte.
export const isOver = (cover, today) => (endsNextDay(cover) ? addDaysISO(cover.on_date, 1) : cover.on_date) < today;

// Quando serve qualcuno per una notte scoperta (lib/family-shifts.mjs): di notte tutto il turno con il viaggio; la sera dalle
// quattro del pomeriggio al ritorno; la mattina presto da quando esce fino alle otto.
export function needFor(clash, margin = 30) {
  const from = minutes(clash.from), to = minutes(clash.to), pad = Number(margin) || 0;
  if (clash.kind === 'early') return { on_date: addDaysISO(clash.date, 1), starts_at: clock(Math.max(0, from - pad)), ends_at: clock(Math.min(480, from + 240)) };
  if (clash.kind === 'evening') return { on_date: clash.date, starts_at: clock(Math.max(960, from - pad)), ends_at: clock(to + pad) };
  return { on_date: clash.date, starts_at: clock(from - pad), ends_at: clock(to + pad) };
}
const span = (row, base) => { const start = daysBetween(base, row.on_date) * 1440 + minutes(row.starts_at); return [start, start + coverMinutes(row)]; };
// Chi ci sarà in quelle ore: { yes: riga | null, asked: riga | null }.
export function coverFor(covers = [], need) {
  const [a, b] = span(need, need.on_date), enough = c => { const [x, y] = span(c, need.on_date); return Math.min(b, y) - Math.max(a, x) >= (b - a) / 2; }, near = covers.filter(c => c.state !== 'no' && Math.abs(daysBetween(need.on_date, c.on_date)) <= 1 && enough(c));
  return { yes: near.find(c => c.state === 'yes') || null, asked: near.find(c => c.state === 'asked') || null };
}
export const isCovered = (covers, clash, margin) => clash.kind !== 'swap' && Boolean(coverFor(covers, needFor(clash, margin)).yes);

// Le prossime, e quelle finite di una babysitter con le ore ancora da segnare.
export const nextCovers = (covers = [], today) => covers.filter(c => !isOver(c, today)).sort((a, b) => a.on_date.localeCompare(b.on_date) || String(a.starts_at).localeCompare(String(b.starts_at)) || String(a.id).localeCompare(String(b.id)));
export const hoursToLog = (covers = [], today) => covers.filter(c => c.state === 'yes' && c.worker_id && !c.logged && isOver(c, today) && c.on_date >= addDaysISO(today, -COVER_LIMITS.back)).sort((a, b) => a.on_date.localeCompare(b.on_date));
export const coverEvents = (covers = [], from, to) => covers.filter(c => c.state !== 'no' && c.on_date >= from && c.on_date <= to).map(c => ({ id: c.id, date: c.on_date, time: hm(c.starts_at), until: hm(c.ends_at), who: c.who, children: c.children || '', sub: c.state })).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

// Le ore in cui sono tutti al lavoro, viaggio compreso, da una data in poi. school: quando i figli sono a scuola nei giorni
// feriali (minuti); restano fuori le finestre sotto la mezz'ora.
export function nobodyHome(shifts = [], days = [], from, { count = COVER_LIMITS.days, school = [480, 990] } = {}) {
  const people = new Map(); for (const s of shifts) { const key = s.who.trim().toLowerCase(); people.set(key, [...(people.get(key) || []), s]); } if (people.size < 2) return [];
  const busy = mine => { const out = []; for (const shift of mine) for (let i = -1; i < count; i++) { const on = shiftOn(shift, days, addDaysISO(from, i)); if (!works(on)) continue; const pad = Number(shift.margin_minutes) || 0, start = i * 1440 + minutes(on.from), end = i * 1440 + minutes(on.to) + (on.overnight ? 1440 : 0); out.push([start - pad, end + pad]); } return join(out); };
  const join = list => list.sort((a, b) => a[0] - b[0]).reduce((out, [a, b]) => { const last = out.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); return out; }, []);
  const both = (x, y) => x.flatMap(([a, b]) => y.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([p, q]) => q > p));
  let all = null; for (const mine of people.values()) all = all ? both(all, busy(mine)) : busy(mine);
  // Via l'orario di scuola, dal lunedì al venerdì non festivi.
  for (let i = 0; i < count; i++) { const iso = addDaysISO(from, i); if (weekdayOf(iso) > 5 || isHoliday(iso)) continue; const a = i * 1440 + school[0], b = i * 1440 + school[1]; all = all.flatMap(([c, d]) => (d <= a || c >= b ? [[c, d]] : [[c, Math.min(d, a)], [Math.max(c, b), d]].filter(([p, q]) => q > p))); }
  return all.filter(([a, b]) => b - a >= 30 && a >= 0 && a < count * 1440).sort((x, y) => x[0] - y[0]).map(([a, b]) => { const date = addDaysISO(from, Math.floor(a / 1440)); return { id: `away-${date}-${clock(a)}`, on_date: date, starts_at: clock(a), ends_at: clock(b), minutes: b - a }; });
}
// I figli sono tutti dall'altro genitore quella notte? (Solo se tutti hanno un calendario delle due case.)
export function kidsAway(custody = [], days = [], students = [], iso) {
  if (!custody.length || students.some(s => !custody.some(c => childrenOf(c, [s]).length))) return false;
  return custody.every(c => { const night = nightOf(c, days, iso); return night && night.place !== (c.here || 'a'); });
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo). workers: le babysitter dello spazio.
export function normalizeCover(form = {}, workers = []) {
  const worker = workers.find(w => w.id === form.worker_id) || null, who = worker ? worker.name : clean(form.who, COVER_LIMITS.who);
  if (!who) return { error: 'covers.error.who' };
  if (!valid(form.on_date)) return { error: 'covers.error.date' };
  if (!TIME.test(form.starts_at || '') || !TIME.test(form.ends_at || '') || hm(form.starts_at) === hm(form.ends_at)) return { error: 'covers.error.times' };
  return { value: { on_date: form.on_date, starts_at: hm(form.starts_at), ends_at: hm(form.ends_at), who, worker_id: worker?.id || null, children: clean(form.children, COVER_LIMITS.children), state: COVER_STATES.includes(form.state) ? form.state : 'asked', notes: clean(form.notes, COVER_LIMITS.notes) } };
}
