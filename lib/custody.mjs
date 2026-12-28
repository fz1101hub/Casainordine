// Figli con due case (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v119). Funzioni pure per app/Custody.jsx (dentro
// «Scuola e attività dei figli»), l'Agenda, la Home e l'avviso della sera.
// - Dove dormono è un elenco di notti che ricomincia da capo: 'a' una casa, 'b' l'altra. Una notte diversa dal solito vince.
// - Il cambio è il giorno in cui si dorme in una casa diversa dalla notte prima.
// - Di ogni spesa ognuno deve la sua parte: chi ha pagato aspetta quella dell'altro, finché non è segnata saldata.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { daysBetween } from './school.mjs';

export const COST_KINDS = Object.freeze(['school', 'health', 'sport', 'clothes', 'trip', 'other']);
// I modi più comuni. weekends: i figli stanno in una casa e vanno nell'altra un fine settimana sì e uno no; si comincia di lunedì.
const list = text => [...text.replace(/\s/g, '')];
export const PATTERNS = Object.freeze({ week: list('aaaaaaa bbbbbbb'), twoTwoThree: list('aabbaaa bbaabbb'), twoTwoFive: list('aabbaaa aabbbbb'), weekends: list('aaaabba aaaaaaa'), days: list('ab') });
export const CUSTODY_LIMITS = Object.freeze({ perSpace: 6, nights: 56, days: 1500, costs: 2000, children: 80, home: 40, place: 80, notes: 500, note: 80, title: 120, range: 60, maxCents: 100000000 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const hour = value => (value ? String(value).slice(0, 5) : '');
export const homeName = (custody, place) => (place === 'a' ? custody.home_a : custody.home_b);
// L'elenco è uno di quelli pronti?
export const patternOf = nights => Object.keys(PATTERNS).find(k => PATTERNS[k].join('') === (nights || []).join('')) || 'own';

// Dove dormono la notte di un giorno: { place, change }, oppure null fuori dal calendario.
export function nightOf(custody, days = [], iso) {
  if (iso < custody.starts_on || (custody.ends_on && iso > custody.ends_on) || !custody.nights?.length) return null;
  const change = days.find(d => d.custody_id === custody.id && d.on_date === iso) || null; return { place: change ? change.place : custody.nights[daysBetween(custody.starts_on, iso) % custody.nights.length], change };
}
// I giorni in cui cambiano casa fra due date.
export function swapsBetween(custody, days = [], from, to) {
  const out = []; for (let day = from, n = 0; day <= to && n < 800; day = addDaysISO(day, 1), n++) { const now = nightOf(custody, days, day), before = nightOf(custody, days, addDaysISO(day, -1)); if (now && before && now.place !== before.place) out.push({ date: day, to: now.place, time: hour(custody.swap_time), place: custody.swap_place || '' }); } return out;
}
export const custodyEvents = ({ custody = [], custodyDays = [] } = {}, from, to) => custody.flatMap(c => swapsBetween(c, custodyDays, from, to).map(s => ({ id: `${c.id}-${s.date}`, date: s.date, time: s.time || null, title: c.children, home: homeName(c, s.to), place: s.place }))).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
// Il mese a settimane che cominciano di lunedì: caselle vuote prima e dopo. E quante notti in ognuna delle due case.
export function monthGrid(custody, days = [], month) {
  const [y, m] = month.split('-').map(Number), first = `${month}-01`, lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7, cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => { const date = addDaysISO(first, i), night = nightOf(custody, days, date), before = nightOf(custody, days, addDaysISO(date, -1)); return { date, place: night?.place || null, change: night?.change || null, swap: Boolean(night && before && night.place !== before.place) }; })];
  while (cells.length % 7) cells.push(null); return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
export function countNights(custody, days = [], from, to) {
  const out = { a: 0, b: 0 }; for (let day = from, n = 0; day <= to && n < 800; day = addDaysISO(day, 1), n++) { const night = nightOf(custody, days, day); if (night) out[night.place]++; } return out;
}
// Il mese a parole, da mandare all'altro genitore: i periodi in ognuna delle due case.
export function monthPeriods(custody, days = [], month) {
  const out = []; for (const cell of monthGrid(custody, days, month).flat()) { if (!cell?.place) continue; const last = out.at(-1); if (last && last.place === cell.place && addDaysISO(last.to, 1) === cell.date) last.to = cell.date; else out.push({ place: cell.place, from: cell.date, to: cell.date }); } return out;
}

// La parte di una spesa che spetta a 'a' e a 'b': il centesimo che avanza va a chi non ha pagato.
export function costParts(cost, custody) {
  const share = Number(cost.share_a ?? custody.share_a), total = Number(cost.amount_cents), exact = total * share / 100, a = cost.paid_by === 'a' ? Math.floor(exact) : Math.ceil(exact); return { a, b: total - a };
}
// Il conto fra i due, sulle spese non ancora saldate: { open, from, to, cents }: from deve cents a to.
export function balance(costs = [], custody) {
  const open = costs.filter(c => c.custody_id === custody.id && !c.settled_on); let owedToA = 0;
  for (const c of open) { const part = costParts(c, custody); owedToA += c.paid_by === 'a' ? part.b : -part.a; }
  return { open, cents: Math.abs(owedToA), from: owedToA > 0 ? 'b' : 'a', to: owedToA > 0 ? 'a' : 'b' };
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeCustody(form = {}) {
  const L = CUSTODY_LIMITS, children = clean(form.children, L.children), home_a = clean(form.home_a, L.home), home_b = clean(form.home_b, L.home), nights = PATTERNS[form.pattern] || (form.nights || []).filter(n => n === 'a' || n === 'b'), share_a = Number(form.share_a), swap_time = form.swap_time || null, ends_on = form.ends_on || null;
  if (!children) return { error: 'custody.error.children' };
  if (!home_a || !home_b || home_a.toLowerCase() === home_b.toLowerCase()) return { error: 'custody.error.homes' };
  if (!valid(form.starts_on) || (ends_on && (!valid(ends_on) || ends_on < form.starts_on))) return { error: 'custody.error.date' };
  if (!nights.length || nights.length > L.nights) return { error: 'custody.error.nights' };
  if (swap_time && !TIME.test(hour(swap_time))) return { error: 'custody.error.time' };
  if (!Number.isInteger(share_a) || share_a < 0 || share_a > 100) return { error: 'custody.error.share' };
  return { value: { children, home_a, home_b, starts_on: form.starts_on, ends_on, nights: [...nights], swap_time: swap_time ? hour(swap_time) : null, swap_place: clean(form.swap_place, L.place), share_a, notes: clean(form.notes, L.notes) } };
}
// Una o più notti diverse dal solito: { value: { dates, place, note } }.
export function normalizeNights(form = {}) {
  const until = form.until_on || form.on_date; if (!valid(form.on_date) || !valid(until) || until < form.on_date || daysBetween(form.on_date, until) >= CUSTODY_LIMITS.range) return { error: 'custody.error.range' };
  if (!['a', 'b'].includes(form.place)) return { error: 'custody.error.homes' };
  return { value: { dates: Array.from({ length: daysBetween(form.on_date, until) + 1 }, (_, i) => addDaysISO(form.on_date, i)), place: form.place, note: clean(form.note, CUSTODY_LIMITS.note) } };
}
export function normalizeCost(form = {}, { today } = {}) {
  const L = CUSTODY_LIMITS, title = clean(form.title, L.title), text = String(form.amount ?? '').trim().replace(',', '.'), amount_cents = text && Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN, share_a = form.share_a === '' || form.share_a === null || form.share_a === undefined ? null : Number(form.share_a);
  if (!title) return { error: 'custody.error.title' };
  if (!(amount_cents >= 1 && amount_cents <= L.maxCents)) return { error: 'custody.error.amount' };
  if (!valid(form.on_date) || form.on_date > today) return { error: 'custody.error.date' };
  if (!['a', 'b'].includes(form.paid_by)) return { error: 'custody.error.homes' };
  if (share_a !== null && (!Number.isInteger(share_a) || share_a < 0 || share_a > 100)) return { error: 'custody.error.share' };
  return { value: { title, kind: COST_KINDS.includes(form.kind) ? form.kind : 'other', amount_cents, on_date: form.on_date, paid_by: form.paid_by, share_a } };
}
