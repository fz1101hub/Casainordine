// Banca dei favori (scelta dell'utente del 29 dicembre 2026, giro 26; migrate_v134): passaggi, pomeriggi e serate scambiati con altre
// famiglie, in minuti. Non è una contabilità: serve a non dimenticarsi di ricambiare. Funzioni pure.
import { addDaysISO, daysInMonth } from './dates.mjs';
export const FAVOR_KINDS = Object.freeze(['ride', 'afternoon', 'evening', 'night', 'errand', 'other']);
// Quanto dura di solito, in minuti.
export const FAVOR_USUAL = Object.freeze({ ride: 30, afternoon: 180, evening: 240, night: 720, errand: 60, other: 60 });
export const FAVOR_LIMITS = Object.freeze({ rows: 3000, who: 80, note: 200, min: 15, max: 43200 });
export const FAVOR_TIMES = Object.freeze([15, 30, 60, 90, 120, 180, 240, 360, 480, 720, 1440, 2880]);
const ISO = /^\d{4}-\d{2}-\d{2}$/, clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), plain = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export function normalizeFavor(form = {}, today) {
  const who = clean(form.who, FAVOR_LIMITS.who), minutes = Number(form.minutes), date = form.on_date; if (!who) return { error: 'favors.error.who' }; if (!(Number.isInteger(minutes) && minutes >= FAVOR_LIMITS.min && minutes <= FAVOR_LIMITS.max)) return { error: 'favors.error.minutes' };
  if (!ISO.test(date || '') || Number(date.slice(8)) > daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7))) || date > addDaysISO(today, 366)) return { error: 'favors.error.date' };
  return { value: { who, minutes, on_date: date, direction: form.direction === 'received' ? 'received' : 'given', kind: FAVOR_KINDS.includes(form.kind) ? form.kind : 'other', note: clean(form.note, FAVOR_LIMITS.note) } };
}
// Per famiglia: { who, given, received, balance (sopra zero: devono loro), last, rows }. Prima chi aspetta di più da noi.
export function favorBalances(rows = [], today) {
  const by = new Map(); for (const r of rows) { const key = plain(r.who); if (!by.has(key)) by.set(key, { who: r.who, given: 0, received: 0, rows: [] }); const one = by.get(key); if (r.on_date <= today) one[r.direction === 'given' ? 'given' : 'received'] += r.minutes; one.rows.push(r); }
  return [...by.values()].map(f => { const sorted = f.rows.sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at || '').localeCompare(String(a.created_at || ''))); return { ...f, rows: sorted, who: sorted[0].who, last: sorted[0].on_date, balance: f.given - f.received }; }).sort((a, b) => a.balance - b.balance || a.who.localeCompare(b.who));
}
// 210 → { hours: 3, minutes: 30 }; oltre due giorni in giorni.
export function span(minutes) { const n = Math.abs(minutes); return { days: n >= 2880 ? Math.round(n / 1440) : 0, hours: Math.floor(n / 60), minutes: n % 60 }; }
export const familiesOf = rows => [...new Map(rows.map(r => [plain(r.who), r.who])).values()].sort((a, b) => a.localeCompare(b));
