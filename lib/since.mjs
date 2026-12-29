// «Da quanto tempo…» (scelta dell'utente del 29 dicembre 2026, giro 25; migrate_v134): girare il materasso, tagliare i capelli ai
// bambini, chiamare lo zio. Niente scadenze e niente avvisi: si segna quando la si fa, e si vede da quanto non la si fa. Se si dice
// ogni quanto di solito, o se lo si capisce dalle volte già segnate, in cima ci sono quelle passate da più tempo. Funzioni pure.
import { addDaysISO, daysInMonth } from './dates.mjs';

export const SINCE_LIMITS = Object.freeze({ items: 300, times: 1000, title: 120, who: 60, notes: 300, note: 120, days: 3650 });
export const SINCE_EVERY = Object.freeze([7, 14, 30, 60, 90, 180, 365, 730]);
// Gli esempi da toccare: con quanto passa di solito.
export const SINCE_IDEAS = Object.freeze([['mattress', 180], ['hair', 60], ['call', 14], ['hood', 90], ['fridge', 60], ['photos', 90], ['friends', 30], ['blood', 180], ['curtains', 365], ['tyres', 60]]);
const ISO = /^\d{4}-\d{2}-\d{2}$/, clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const real = iso => ISO.test(iso || '') && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && Number(iso.slice(8)) <= daysInMonth(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const median = list => { const s = [...list].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };

// Ogni quanto di solito: quello che si è detto, altrimenti la metà delle ultime sei distanze (ne servono almeno due).
export function usualGap(item, times) {
  if (item.usual_days) return { days: item.usual_days, guessed: false };
  const gaps = times.slice(0, 7).map((t, i, all) => (all[i + 1] ? daysBetween(all[i + 1].done_on, t.done_on) : 0)).filter(n => n > 0); return gaps.length >= 2 ? { days: median(gaps), guessed: true } : null;
}
// Le voci con l'ultima volta, da quanti giorni e quanto sono indietro (over: 1 = proprio adesso). Prima le più indietro, poi quelle
// senza un ritmo dalla più lontana; quelle mai segnate in fondo.
export function sinceRows(items = [], log = [], today) {
  const by = new Map(); for (const t of log) by.set(t.since_id, [...(by.get(t.since_id) || []), t]);
  const rows = items.map(item => { const times = (by.get(item.id) || []).sort((a, b) => b.done_on.localeCompare(a.done_on)), last = times.find(t => t.done_on <= today) || null, days = last ? daysBetween(last.done_on, today) : null, usual = usualGap(item, times); return { item, times, last, days, usual, over: last && usual ? days / usual.days : null }; });
  const rank = r => (r.over !== null && r.over >= 1 ? 0 : r.last ? 1 : 2); return rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.over - a.over : (b.days ?? 0) - (a.days ?? 0)) || a.item.title.localeCompare(b.item.title));
}
// Quanto tempo, come lo si dice: { key, count }. «3 mesi» da 60 giorni in su, «2 anni» da 730.
export function agoKey(days) {
  if (days <= 0) return { key: 'today', count: 0 }; if (days === 1) return { key: 'yesterday', count: 1 }; if (days < 14) return { key: 'days', count: days }; if (days < 60) return { key: 'weeks', count: Math.round(days / 7) }; if (days < 700) return { key: 'months', count: Math.max(2, Math.round(days / 30.44)) }; return { key: 'years', count: Math.round(days / 365.25) };
}
export const everyKey = days => (days % 365 === 0 ? { key: 'years', count: days / 365 } : days % 30 === 0 ? { key: 'months', count: days / 30 } : days % 7 === 0 ? { key: 'weeks', count: days / 7 } : days >= 60 ? { key: 'months', count: Math.round(days / 30.44) } : { key: 'days', count: days });
export function normalizeSince(form = {}) {
  const title = clean(form.title, SINCE_LIMITS.title), usual = form.usual_days === '' || form.usual_days === null || form.usual_days === undefined ? null : Number(form.usual_days); if (!title) return { error: 'since.error.title' };
  if (usual !== null && !(Number.isInteger(usual) && usual >= 1 && usual <= SINCE_LIMITS.days)) return { error: 'since.error.every' };
  return { value: { title, who: clean(form.who, SINCE_LIMITS.who), usual_days: usual, notes: clean(form.notes, SINCE_LIMITS.notes) } };
}
// Una volta: il giorno non può essere nel futuro né già segnato.
export function normalizeTime(form = {}, times = [], today) {
  if (!real(form.done_on)) return { error: 'since.error.date' }; if (form.done_on > today) return { error: 'since.error.future' }; if (times.some(t => t.done_on === form.done_on && t.id !== form.id)) return { error: 'since.error.twice' };
  return { value: { done_on: form.done_on, note: clean(form.note, SINCE_LIMITS.note) } };
}
export const nextTime = row => (row.last && row.usual ? addDaysISO(row.last.done_on, row.usual.days) : null);
