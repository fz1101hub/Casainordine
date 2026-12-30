// Una casa fuori (scelta dell'utente del 30 dicembre 2026, giro 30; migrate_v135): quanto costa ogni mese la stanza di un figlio che studia o
// lavora altrove, chi paga che cosa, la caparra da riavere e il giorno entro cui dare la disdetta. Funzioni pure.
import { addDaysISO, addMonthsISO, daysInMonth } from './dates.mjs';
export const AWAY_LIMITS = Object.freeze({ rows: 60, who: 60, place: 160, title: 60, payer: 40, costs: 30, notes: 500, cents: 100000000 });
export const AWAY_COSTS = Object.freeze([['rent', 1], ['fees', 1], ['power', 2], ['internet', 1], ['food', 1], ['pass', 12], ['trips', 1], ['fun', 1]].map(Object.freeze));
export const AWAY_EVERY = Object.freeze([1, 2, 3, 4, 6, 12]);
// Detrazione per gli affitti degli studenti fuori sede: controllata il 30 dicembre 2026.
export const STUDENT_RENT = Object.freeze({ rate: 19, cap: 2633, km: 100, checked: '2026-12-30' });
const ISO = /^\d{4}-\d{2}-\d{2}$/, clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), fold = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const isDay = d => ISO.test(d || '') && Number(d.slice(5, 7)) >= 1 && Number(d.slice(5, 7)) <= 12 && Number(d.slice(8)) >= 1 && Number(d.slice(8)) <= daysInMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
const cents = value => { if (value === '' || value === null || value === undefined) return null; const n = Math.round(Number(String(value).replace(',', '.')) * 100); return Number.isFinite(n) && n >= 0 && n <= AWAY_LIMITS.cents ? n : NaN; };
export function normalizeAway(form = {}, id = () => String(Math.random()).slice(2)) {
  const who = clean(form.who, AWAY_LIMITS.who), deposit = cents(form.deposit), notice = form.notice_months === '' || form.notice_months === null || form.notice_months === undefined ? null : Number(form.notice_months); if (!who) return { error: 'away.error.who' };
  for (const k of ['starts_on', 'ends_on', 'deposit_back_on']) if (form[k] && !isDay(form[k])) return { error: 'away.error.dates' }; if (form.starts_on && form.ends_on && form.ends_on < form.starts_on) return { error: 'away.error.dates' }; if (Number.isNaN(deposit)) return { error: 'away.error.money' }; if (notice !== null && !(Number.isInteger(notice) && notice >= 0 && notice <= 24)) return { error: 'away.error.notice' };
  const costs = []; for (const c of form.costs || []) { const title = clean(c.title, AWAY_LIMITS.title), amount = cents(c.amount); if (!title && amount === null) continue; if (!title || amount === null || Number.isNaN(amount)) return { error: 'away.error.costs' }; costs.push({ id: c.id || id(), title, cents: amount, every: AWAY_EVERY.includes(Number(c.every)) ? Number(c.every) : 1, payer: clean(c.payer, AWAY_LIMITS.payer) }); }
  return { value: { student_id: form.student_id || null, who, place: clean(form.place, AWAY_LIMITS.place), starts_on: form.starts_on || null, ends_on: form.ends_on || null, notice_months: notice, deposit_cents: deposit, deposit_back_on: form.deposit_back_on || null, costs: costs.slice(0, AWAY_LIMITS.costs), notes: String(form.notes || '').trim().slice(0, AWAY_LIMITS.notes) } };
}
export const perMonth = cost => cost.cents / cost.every;
// Il conto: al mese, all'anno, e chi paga quanto (dal più al meno; senza nome resta a parte).
export function awayMoney(away) { const costs = away.costs || [], month = Math.round(costs.reduce((s, c) => s + perMonth(c), 0)), by = new Map(); for (const c of costs) { const k = fold(c.payer); if (!by.has(k)) by.set(k, { payer: c.payer, cents: 0 }); by.get(k).cents += perMonth(c); } return { month, year: Math.round(costs.reduce((s, c) => s + perMonth(c) * 12, 0)), payers: [...by.values()].map(p => ({ ...p, cents: Math.round(p.cents) })).sort((a, b) => Boolean(b.payer) - Boolean(a.payer) || b.cents - a.cents) }; }
// Il giorno entro cui la disdetta deve arrivare: tanti mesi prima della fine.
export const noticeOn = away => (away.ends_on && away.notice_months ? addMonthsISO(away.ends_on, -away.notice_months) : '');
export function awayState(away, today) { if (away.closed_on) return 'closed'; if (away.ends_on && away.ends_on < today) return away.deposit_cents && !away.deposit_back_on ? 'deposit' : 'over'; const notice = noticeOn(away); if (notice && today <= notice && addDaysISO(today, 60) >= notice) return 'notice'; if (away.starts_on && away.starts_on > today) return 'soon'; return 'live'; }
export const awayLists = (rows = [], today) => ({ live: rows.filter(r => !r.closed_on).sort((a, b) => a.who.localeCompare(b.who)), closed: rows.filter(r => r.closed_on).sort((a, b) => b.closed_on.localeCompare(a.closed_on)), today });
