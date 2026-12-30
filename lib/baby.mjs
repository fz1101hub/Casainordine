// Il diario del bambino piccolo (scelta dell'utente del 30 dicembre 2026, giro 30; migrate_v135): poppate, sonno, pannolini e peso con un
// tocco, per chi si dà il cambio e per il pediatra. Conta soltanto: non dice se è tanto o poco. Funzioni pure.
import { addDaysISO, todayRome } from './dates.mjs';
export const BABY_LIMITS = Object.freeze({ rows: 20000, child: 60, note: 200, days: 45 });
export const BABY_KINDS = Object.freeze(['feed', 'sleep', 'diaper', 'weight', 'other']);
export const BABY_DETAILS = Object.freeze({ feed: ['left', 'right', 'both', 'bottle', 'solid'], diaper: ['wet', 'dirty', 'mixed'], sleep: [], weight: [], other: [] });
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), fold = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim(), DAY = 864e5;
export const dayOf = iso => todayRome(new Date(iso));
export const childrenOf = (rows = [], more = []) => [...new Map([...rows.map(r => r.child), ...more].filter(Boolean).map(n => [fold(n), n])).values()].sort((a, b) => a.localeCompare(b));
export const ofChild = (rows, child) => rows.filter(r => fold(r.child) === fold(child)).sort((a, b) => b.at.localeCompare(a.at));
// at e until arrivano come data e ora scritte da chi usa l'app, già trasformate in momenti veri.
export function normalizeEntry(form = {}, now = new Date()) {
  const child = clean(form.child, BABY_LIMITS.child), at = new Date(form.at), until = form.until ? new Date(form.until) : null, kind = BABY_KINDS.includes(form.kind) ? form.kind : null; if (!child) return { error: 'baby.error.child' }; if (!kind) return { error: 'baby.error.kind' }; if (Number.isNaN(at.getTime()) || at - now > 5 * 60000) return { error: 'baby.error.time' };
  if (until && (Number.isNaN(until.getTime()) || until < at || until - at > DAY || until - now > 5 * 60000)) return { error: 'baby.error.until' }; const amount = form.amount === '' || form.amount === null || form.amount === undefined ? null : Math.round(Number(String(form.amount).replace(',', '.')) * (kind === 'weight' ? 1000 : 1)); if (amount !== null && !(amount > 0 && amount <= (kind === 'weight' ? 40000 : 2000))) return { error: kind === 'weight' ? 'baby.error.weight' : 'baby.error.amount' }; if (kind === 'weight' && amount === null) return { error: 'baby.error.weight' };
  return { value: { child, kind, at: at.toISOString(), until_at: until ? until.toISOString() : null, detail: BABY_DETAILS[kind].includes(form.detail) ? form.detail : '', amount: ['feed', 'weight'].includes(kind) ? amount : null, note: clean(form.note, BABY_LIMITS.note) } };
}
// Sta dormendo: conta solo l'ultimo sonno, se non ha ancora un risveglio e non è di più di un giorno fa.
export const asleep = (rows, now = new Date()) => { const last = rows.find(r => r.kind === 'sleep'); return last && !last.until_at && now - new Date(last.at) < DAY ? last : null; };
const minutesIn = (r, from, to) => { const a = Math.max(new Date(r.at), from), b = Math.min(new Date(r.until_at), to); return Math.max(0, Math.round((b - a) / 60000)); };
// Un giorno: quante poppate e quanti ml, quanti pannolini, quanto sonno. Il sonno a cavallo di mezzanotte si divide tra i due giorni.
export function dayTotals(rows, day, midnight) { const own = rows.filter(r => dayOf(r.at) === day), from = midnight(day), to = midnight(addDaysISO(day, 1)), feeds = own.filter(r => r.kind === 'feed'); return { day, feeds: feeds.length, ml: feeds.reduce((s, r) => s + (r.amount || 0), 0), diapers: own.filter(r => r.kind === 'diaper').length, dirty: own.filter(r => r.kind === 'diaper' && r.detail !== 'wet').length, sleep: rows.filter(r => r.kind === 'sleep' && r.until_at).reduce((s, r) => s + minutesIn(r, from, to), 0) }; }
// La mezzanotte di Roma di un giorno, come momento.
export function romeMidnight(day) { for (const h of [22, 23]) { const d = new Date(`${addDaysISO(day, -1)}T${h}:00:00Z`); if (todayRome(d) === day && todayRome(new Date(d - 1)) !== day) return d; } return new Date(`${day}T00:00:00Z`); }
export function babyNow(rows, now = new Date()) { const feed = rows.find(r => r.kind === 'feed'), side = rows.find(r => r.kind === 'feed' && ['left', 'right', 'both'].includes(r.detail)), weights = rows.filter(r => r.kind === 'weight'); return { feed, since: feed ? Math.max(0, Math.round((now - new Date(feed.at)) / 60000)) : null, next: side && side.detail !== 'both' ? (side.detail === 'left' ? 'right' : 'left') : '', sleeping: asleep(rows, now), weight: weights[0] || null, gain: weights.length > 1 ? { grams: weights[0].amount - weights[1].amount, days: Math.max(1, Math.round((new Date(weights[0].at) - new Date(weights[1].at)) / DAY)) } : null }; }
export const lastDays = (rows, today, midnight = romeMidnight, n = 7) => Array.from({ length: n }, (_, i) => dayTotals(rows, addDaysISO(today, -i), midnight)).filter(d => d.feeds || d.diapers || d.sleep);
export const split = minutes => ({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });
