// Gli anni di contributi (scelta dell'utente del 30 dicembre 2026, giro 30; migrate_v135): i periodi di lavoro in fila, i buchi, e quando si
// arriverebbe alla pensione di vecchiaia e a quella anticipata con le regole ordinarie. È una stima sulle settimane scritte: il conto
// che vale è quello dell'INPS, e la pagina lo dice. Non copre lavori gravosi e usuranti, precoci, contributivo puro. Funzioni pure.
import { addDaysISO, daysInMonth } from './dates.mjs';
export const PENSION_LIMITS = Object.freeze({ rows: 60, periods: 200, who: 60, title: 120, notes: 300, weeks: 3200 });
export const PENSION_KINDS = Object.freeze(['employee', 'self', 'separate', 'public', 'unemployed', 'maternity', 'military', 'study', 'abroad', 'voluntary', 'other']);
// Requisiti ordinari in mesi: circolare INPS 28 del 16 marzo 2026, confermati dalla legge di bilancio 2027; controllati il 30 dicembre 2026.
// Dal 2029 possono salire ancora: fino ad allora si usa l'ultimo anno conosciuto.
export const PENSION_RULES = Object.freeze({ checked: '2026-12-30', known: 2028, least: 240, window: 3, years: Object.freeze({ 2026: { age: 804, m: 514, f: 502 }, 2027: { age: 805, m: 515, f: 503 }, 2028: { age: 807, m: 517, f: 505 } }) });
export const rulesOf = year => PENSION_RULES.years[Math.min(PENSION_RULES.known, Math.max(2026, year))];
const ISO = /^\d{4}-\d{2}-\d{2}$/, clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), isDay = d => ISO.test(d || '') && d >= '1900-01-01' && Number(d.slice(5, 7)) >= 1 && Number(d.slice(5, 7)) <= 12 && Number(d.slice(8)) >= 1 && Number(d.slice(8)) <= daysInMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7))), stamp = iso => Date.parse(`${iso}T12:00:00Z`), daysOf = (a, b) => Math.round((stamp(b) - stamp(a)) / 864e5) + 1;
export function normalizePension(form = {}, today) { const who = clean(form.who, PENSION_LIMITS.who); if (!who) return { error: 'pension.error.who' }; if (form.born_on && (!isDay(form.born_on) || form.born_on > today)) return { error: 'pension.error.born' }; return { value: { who, born_on: form.born_on || null, sex: ['f', 'm'].includes(form.sex) ? form.sex : '', notes: String(form.notes || '').trim().slice(0, 500) } }; }
export function normalizePeriod(form = {}, today) { const weeks = form.weeks === '' || form.weeks === null || form.weeks === undefined ? null : Number(form.weeks); if (!isDay(form.from_on) || form.from_on < '1930-01-01' || form.from_on > today || (form.to_on && (!isDay(form.to_on) || form.to_on < form.from_on || form.to_on > addDaysISO(today, 3660)))) return { error: 'pension.error.dates' }; if (weeks !== null && !(Number.isInteger(weeks) && weeks >= 0 && weeks <= PENSION_LIMITS.weeks)) return { error: 'pension.error.weeks' }; return { value: { kind: PENSION_KINDS.includes(form.kind) ? form.kind : 'other', title: clean(form.title, PENSION_LIMITS.title), from_on: form.from_on, to_on: form.to_on || null, weeks, notes: clean(form.notes, PENSION_LIMITS.notes) } }; }
export const periodsOf = (rows, id) => rows.filter(p => p.pension_id === id).sort((a, b) => a.from_on.localeCompare(b.from_on));
// Le settimane anno per anno, mai più di 52. Le settimane scritte (dall'estratto conto) si dividono tra gli anni in proporzione ai giorni;
// i periodi senza settimane si contano dalle date, senza contare due volte i giorni in comune.
export function weeksByYear(periods, until) {
  const years = new Map(), add = (y, w) => years.set(y, (years.get(y) || 0) + w), cut = p => ({ from: p.from_on, to: !p.to_on || p.to_on > until ? until : p.to_on }), yearDays = y => (daysInMonth(y, 2) === 29 ? 366 : 365), spread = (from, to, each) => { for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) { const a = from > `${y}-01-01` ? from : `${y}-01-01`, b = to < `${y}-12-31` ? to : `${y}-12-31`; each(y, daysOf(a, b)); } };
  for (const p of periods.filter(x => x.weeks !== null && x.weeks !== undefined)) { const { from, to } = cut(p), full = p.to_on || until; if (to < from) continue; const total = daysOf(from, full); spread(from, to, (y, d) => add(y, p.weeks * d / total)); }
  let end = ''; for (const p of periods.filter(x => x.weeks === null || x.weeks === undefined).sort((a, b) => a.from_on.localeCompare(b.from_on))) { let { from, to } = cut(p); if (end && from <= end) from = addDaysISO(end, 1); if (to < from) continue; end = to; spread(from, to, (y, d) => add(y, d / yearDays(y) * 52)); }
  return new Map([...years].sort((a, b) => a[0] - b[0]).map(([y, w]) => [y, Math.min(52, w)]));
}
export const totalWeeks = (periods, until) => Math.floor([...weeksByYear(periods, until).values()].reduce((s, w) => s + w, 0) + 1e-6);
// 52 settimane sono un anno: { years, months }.
export const asYears = weeks => { const months = Math.floor(weeks * 12 / 52 + 1e-6); return { years: Math.floor(months / 12), months: months % 12 }; };
// I buchi di almeno un mese tra il primo periodo e oggi.
export function gapsOf(periods, today) { const out = []; let end = ''; for (const p of [...periods].sort((a, b) => a.from_on.localeCompare(b.from_on))) { if (end && p.from_on > addDaysISO(end, 30)) out.push({ from: addDaysISO(end, 1), to: addDaysISO(p.from_on, -1) }); const to = p.to_on || today; if (to > end) end = to; } if (end && end < addDaysISO(today, -30)) out.push({ from: addDaysISO(end, 1), to: '' }); return out; }
const monthsBetween = (born, iso) => (Number(iso.slice(0, 4)) - Number(born.slice(0, 4))) * 12 + Number(iso.slice(5, 7)) - Number(born.slice(5, 7)) - (iso.slice(8) < born.slice(8) ? 1 : 0);
// Quando si arriva, mese per mese da oggi, se il lavoro di adesso continua. { old, early }: '' se non si arriva entro 50 anni o manca un dato.
export function pensionDates(person, periods, today) {
  const running = periods.some(p => !p.to_on), base = totalWeeks(periods, today), out = { old: '', early: '', running, base }; if (!periods.length) return out; let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  for (let i = 0; i <= 600 && (!out.old || (person.sex && !out.early)); i++) { const day = i === 0 ? today : `${y}-${String(m).padStart(2, '0')}-01`, rules = rulesOf(y), months = (base + (running ? Math.max(0, daysOf(today, day) - 1) / 365.25 * 52 : 0)) * 12 / 52; if (!out.old && person.born_on && months >= PENSION_RULES.least && monthsBetween(person.born_on, day) >= rules.age) out.old = day; if (!out.early && person.sex && months >= rules[person.sex]) out.early = day; m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}
