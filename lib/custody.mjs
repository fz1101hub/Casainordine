// Figli con due case (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v119). Funzioni pure per app/Custody.jsx (dentro
// «Scuola e attività dei figli»), l'Agenda, la Home e l'avviso della sera.
// - Dove dormono è un elenco di notti che ricomincia da capo: 'a' una casa, 'b' l'altra. Una notte diversa dal solito vince.
// - Il cambio è il giorno in cui si dorme in una casa diversa dalla notte prima.
// - Di ogni spesa ognuno deve la sua parte: chi ha pagato aspetta quella dell'altro, finché non è segnata saldata.
// Dalla v123 (giro 20):
// - feste e vacanze (periods, dentro il calendario): ogni anno negli stessi giorni, contate da Pasqua, oppure una volta sola; un
//   anno a uno e un anno all'altro. Vincono sull'elenco, non su una notte cambiata a mano; fra due vince la più corta;
// - i nomi dei genitori: chi ha i figli quel giorno li accompagna e li va a prendere, se nella scuola non c'è scritto altro;
// - al cambio in un giorno di scuola chi li riceve può prenderli all'uscita; e le cose da portare ogni volta.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { easter } from './installments.mjs';
import { daysBetween, studentDay } from './school.mjs';

export const COST_KINDS = Object.freeze(['school', 'health', 'sport', 'clothes', 'trip', 'other']);
// I modi più comuni. weekends: i figli stanno in una casa e vanno nell'altra un fine settimana sì e uno no; si comincia di lunedì.
const list = text => [...text.replace(/\s/g, '')];
export const PATTERNS = Object.freeze({ week: list('aaaaaaa bbbbbbb'), twoTwoThree: list('aabbaaa bbaabbb'), twoTwoFive: list('aabbaaa aabbbbb'), weekends: list('aaaabba aaaaaaa'), days: list('ab') });
export const CUSTODY_LIMITS = Object.freeze({ perSpace: 6, nights: 56, days: 1500, costs: 2000, children: 80, home: 40, place: 80, notes: 500, note: 80, title: 120, range: 60, maxCents: 100000000, periods: 60, periodName: 60, periodDays: 120, offset: 14, items: 200, itemTitle: 80, itemNote: 120, parent: 40 });
export const PERIOD_RULES = Object.freeze(['yearly', 'easter', 'once']);
// Le feste più comuni, da mettere con un tocco: Natale a uno, Capodanno e Pasqua all'altro, e l'anno dopo al contrario.
export const COMMON_PERIODS = Object.freeze([['christmas', { rule: 'yearly', from: '12-24', to: '12-30', even_place: 'a', odd_place: 'b' }], ['newYear', { rule: 'yearly', from: '12-31', to: '01-06', even_place: 'b', odd_place: 'a' }], ['easter', { rule: 'easter', from_offset: -3, to_offset: 2, even_place: 'b', odd_place: 'a' }]].map(([key, value]) => Object.freeze({ key, ...value })));

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const hour = value => (value ? String(value).slice(0, 5) : '');
export const homeName = (custody, place) => (place === 'a' ? custody.home_a : custody.home_b);
// L'elenco è uno di quelli pronti?
export const patternOf = nights => Object.keys(PATTERNS).find(k => PATTERNS[k].join('') === (nights || []).join('')) || 'own';

// Una festa in un anno: { from, to, place }. L'anno è quello in cui comincia: il Capodanno 2027 è quello del 31 dicembre 2027.
export function periodIn(period, year) {
  const place = year % 2 ? period.odd_place : period.even_place;
  if (period.rule === 'easter') { const day = easter(year); return { from: addDaysISO(day, Number(period.from_offset)), to: addDaysISO(day, Number(period.to_offset)), place }; }
  if (period.rule === 'once') return Number(period.from_on.slice(0, 4)) === year ? { from: period.from_on, to: period.to_on, place } : null;
  const [m, d] = period.from_on.slice(5).split('-').map(Number), from = `${year}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, m))).padStart(2, '0')}`; return from < period.from_on ? null : { from, to: addDaysISO(from, daysBetween(period.from_on, period.to_on)), place };
}
// La festa di una notte, la più corta se ce n'è più d'una.
export function periodOn(custody, iso) {
  let best = null; const year = Number(iso.slice(0, 4));
  for (const period of custody.periods || []) for (const y of [year - 1, year]) { const range = periodIn(period, y); if (!range || iso < range.from || iso > range.to) continue; const length = daysBetween(range.from, range.to); if (!best || length < best.length) best = { ...range, period, length }; }
  return best;
}
// La prossima volta di ogni festa, da oggi.
export function nextPeriods(custody, today) {
  const year = Number(today.slice(0, 4)); return (custody.periods || []).map(period => ({ period, next: [year - 1, year, year + 1].map(y => periodIn(period, y)).find(r => r && r.to >= today) || null })).sort((a, b) => (a.next?.from || '9999').localeCompare(b.next?.from || '9999') || a.period.name.localeCompare(b.period.name));
}
// Dove dormono la notte di un giorno: { place, change, period }, oppure null fuori dal calendario.
export function nightOf(custody, days = [], iso) {
  if (iso < custody.starts_on || (custody.ends_on && iso > custody.ends_on) || !custody.nights?.length) return null;
  const change = days.find(d => d.custody_id === custody.id && d.on_date === iso) || null, holiday = custody.periods?.length ? periodOn(custody, iso) : null;
  return { place: change ? change.place : holiday ? holiday.place : custody.nights[daysBetween(custody.starts_on, iso) % custody.nights.length], change, period: holiday?.period || null };
}
// I calendari con dentro le loro feste, come servono a nightOf.
export const withPeriods = (custody = [], periods = []) => custody.map(c => ({ ...c, periods: periods.filter(p => p.custody_id === c.id) }));
// I giorni in cui cambiano casa fra due date.
export function swapsBetween(custody, days = [], from, to) {
  const out = []; for (let day = from, n = 0; day <= to && n < 800; day = addDaysISO(day, 1), n++) { const now = nightOf(custody, days, day), before = nightOf(custody, days, addDaysISO(day, -1)); if (now && before && now.place !== before.place) out.push({ date: day, to: now.place, time: hour(custody.swap_time), place: custody.swap_place || '' }); } return out;
}
// I figli del calendario fra quelli della scuola: il loro nome è scritto nel calendario.
const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const childrenOf = (custody, students = []) => { const words = fold(custody.children).split(/[^\p{L}\p{N}]+/u); return students.filter(s => { const name = fold(s.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean); return name.length && words.some((w, i) => w === name[0] && name.every((n, k) => words[i + k] === n)); }); };
// Il cambio all'uscita da scuola: { time, place }, se quel giorno c'è scuola e chi ha il calendario lo vuole.
export function schoolSwap(custody, iso, { students = [], studentSlots = [], studentRides = [], studentEvents = [] } = {}) {
  if (!custody.swap_school) return null; const found = childrenOf(custody, students).flatMap(s => studentDay(s, { slots: studentSlots, rides: studentRides, events: studentEvents }, iso).filter(i => i.type === 'school' && i.ends).map(i => ({ time: i.ends, place: s.school || '' }))).sort((a, b) => a.time.localeCompare(b.time)); return found[0] || null;
}
export const parentName = (custody, place) => (place === 'a' ? custody.parent_a : custody.parent_b) || '';
// Le cose che vanno con i figli a ogni cambio, tranne quelle che sono già dove si va.
export const bagFor = (custody, items = [], to) => items.filter(i => i.custody_id === custody.id && i.follows && i.place !== to).sort((a, b) => a.title.localeCompare(b.title));
export const custodyEvents = (sources = {}, from, to) => (sources.custody || []).flatMap(c => swapsBetween(c, sources.custodyDays, from, to).map(s => { const school = schoolSwap(c, s.date, sources); return { id: `${c.id}-${s.date}`, date: s.date, time: school?.time || s.time || null, title: c.children, home: homeName(c, s.to), place: school ? school.place : s.place, school: Boolean(school), parent: parentName(c, s.to), bring: bagFor(c, sources.custodyItems, s.to).map(i => i.title).join(', ') }; })).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
// Chi accompagna e chi va a prendere secondo il calendario: al mattino chi li aveva la notte prima, all'uscita chi li ha la
// notte dopo. Restituisce una funzione per studentDay (lib/school.mjs): il nome, oppure '' se il calendario non lo dice.
export function rideParents(custody = [], days = []) {
  const plans = custody.filter(c => c.rides && (c.parent_a || c.parent_b)); if (!plans.length) return undefined;
  return (student, iso, what, written = '') => {
    const plan = plans.find(c => childrenOf(c, [student]).length); if (!plan) return written;
    if (written && ![plan.parent_a, plan.parent_b].some(p => p && fold(p) === fold(written))) return written;
    const night = nightOf(plan, days, what === 'take' ? addDaysISO(iso, -1) : iso); return (night && parentName(plan, night.place)) || written;
  };
}
// Il mese a settimane che cominciano di lunedì: caselle vuote prima e dopo. E quante notti in ognuna delle due case.
export function monthGrid(custody, days = [], month) {
  const [y, m] = month.split('-').map(Number), first = `${month}-01`, lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7, cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => { const date = addDaysISO(first, i), night = nightOf(custody, days, date), before = nightOf(custody, days, addDaysISO(date, -1)); return { date, place: night?.place || null, change: night?.change || null, period: night?.period || null, swap: Boolean(night && before && night.place !== before.place) }; })];
  while (cells.length % 7) cells.push(null); return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
export function countNights(custody, days = [], from, to) {
  const out = { a: 0, b: 0 }; for (let day = from, n = 0; day <= to && n < 800; day = addDaysISO(day, 1), n++) { const night = nightOf(custody, days, day); if (night) out[night.place]++; } return out;
}
// L'anno in numeri: le notti in ogni casa, mese per mese, e quelle spostate a mano rispetto al solito (chi ne ha avute in più).
export function yearNights(custody, days = [], year) {
  const months = Array.from({ length: 12 }, (_, i) => { const month = `${year}-${String(i + 1).padStart(2, '0')}`; return { month, ...countNights(custody, days, `${month}-01`, `${month}-${String(daysInMonth(year, i + 1)).padStart(2, '0')}`) }; }), a = months.reduce((n, m) => n + m.a, 0), b = months.reduce((n, m) => n + m.b, 0), moved = { a: 0, b: 0 };
  for (const d of days) { if (d.custody_id !== custody.id || d.on_date.slice(0, 4) !== String(year)) continue; const usual = nightOf(custody, [], d.on_date); if (usual && usual.place !== d.place) moved[d.place]++; }
  return { months, a, b, share: a + b ? Math.round(a * 100 / (a + b)) : null, extra: moved.a === moved.b ? null : { place: moved.a > moved.b ? 'a' : 'b', count: Math.abs(moved.a - moved.b) } };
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
  const open = costs.filter(c => c.custody_id === custody.id && !c.settled_on && !c.planned); let owedToA = 0;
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
  if ([[form.reply_days ?? 10, 90], [form.refund_days ?? 15, 180]].some(([n, max]) => !Number.isInteger(Number(n)) || Number(n) < 1 || Number(n) > max)) return { error: 'custody.error.terms' };
  return { value: { children, home_a, home_b, starts_on: form.starts_on, ends_on, nights: [...nights], swap_time: swap_time ? hour(swap_time) : null, swap_place: clean(form.swap_place, L.place), share_a, notes: clean(form.notes, L.notes), here: form.here === 'b' ? 'b' : 'a', parent_a: clean(form.parent_a, L.parent), parent_b: clean(form.parent_b, L.parent), swap_school: Boolean(form.swap_school), rides: Boolean(form.rides), reply_days: Number(form.reply_days ?? 10), refund_days: Number(form.refund_days ?? 15) } };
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
  if (!valid(form.on_date) || (!form.planned && form.on_date > today)) return { error: 'custody.error.date' };
  if (!['a', 'b'].includes(form.paid_by)) return { error: 'custody.error.homes' };
  if (share_a !== null && (!Number.isInteger(share_a) || share_a < 0 || share_a > 100)) return { error: 'custody.error.share' };
  return { value: { title, kind: COST_KINDS.includes(form.kind) ? form.kind : 'other', amount_cents, on_date: form.on_date, paid_by: form.paid_by, share_a, planned: Boolean(form.planned) } };
}
// Una festa o una vacanza. who: 'a' o 'b' tutti gli anni, 'alternate' un anno per uno (first: chi ce li ha negli anni pari).
export function normalizePeriod(form = {}) {
  const L = CUSTODY_LIMITS, name = clean(form.name, L.periodName), rule = PERIOD_RULES.includes(form.rule) ? form.rule : 'yearly', places = ['a', 'b'].includes(form.who) ? { even_place: form.who, odd_place: form.who } : form.first === 'b' ? { even_place: 'b', odd_place: 'a' } : { even_place: 'a', odd_place: 'b' };
  if (!name) return { error: 'custody.error.periodName' };
  if (rule === 'easter') { const from = Number(form.from_offset), to = Number(form.to_offset); if (String(form.from_offset ?? '') === '' || String(form.to_offset ?? '') === '' || !Number.isInteger(from) || !Number.isInteger(to) || Math.abs(from) > L.offset || Math.abs(to) > L.offset || to < from) return { error: 'custody.error.offsets' }; return { value: { name, rule, from_on: null, to_on: null, from_offset: from, to_offset: to, ...places } }; }
  if (!valid(form.from_on) || !valid(form.to_on) || form.to_on < form.from_on || daysBetween(form.from_on, form.to_on) >= L.periodDays) return { error: 'custody.error.periodDays' };
  return { value: { name, rule, from_on: form.from_on, to_on: form.to_on, from_offset: null, to_offset: null, ...places } };
}
// Le feste più comuni a partire da un anno, con il nome nella lingua di chi le mette; quelle che hanno già quel nome no.
export const commonPeriods = (year, names, taken = []) => COMMON_PERIODS.filter(p => !taken.some(t => fold(t.name) === fold(names[p.key]))).map(({ key, from, to, from_offset = null, to_offset = null, ...value }) => ({ ...value, name: names[key], from_on: from ? `${year}-${from}` : null, to_on: to ? `${to < from ? year + 1 : year}-${to}` : null, from_offset, to_offset }));
export function normalizeItem(form = {}) {
  const title = clean(form.title, CUSTODY_LIMITS.itemTitle); if (!title) return { error: 'custody.error.item' };
  return { value: { title, follows: Boolean(form.follows), place: form.place === 'b' ? 'b' : 'a', note: clean(form.note, CUSTODY_LIMITS.itemNote) } };
}
