// Turni di lavoro e figli con due case insieme (scelta dell'utente del 28 dicembre 2026, giro 20). Funzioni pure per
// app/CustodyShifts.jsx, per il mese dei turni, per l'Agenda e per gli avvisi. Nessuna tabella in più.
// - Una notte è scoperta quando il genitore che ha i figli è al lavoro: di notte, fino a tardi la sera, o esce prima delle sette.
//   In reperibilità si dice, ma non è una notte scoperta. Di chi non ha i turni segnati non si dice niente.
// - Un cambio possibile: quella notte all'altro genitore e in cambio una delle sue, vicina, in cui il primo è libero. Così le
//   notti di ognuno restano le stesse. Se anche l'altro ha i turni segnati, quella notte dev'essere libero anche lui.
import { addDaysISO } from './dates.mjs';
import { isCovered } from './covers.mjs';
import { homeName, nightOf, parentName, swapsBetween } from './custody.mjs';
import { daysBetween } from './school.mjs';
import { shiftOn, slotMinutes, workingAt, works } from './shifts.mjs';

const other = place => (place === 'a' ? 'b' : 'a'), minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)), same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const EVENING = 1260, MIDNIGHT = 1440, DAWN = 1740, MORNING = 1860;
export const FAMILY_LIMITS = Object.freeze({ reach: 14, days: 62, options: 3 });

// Una notte di una persona: null se non si sa; altrimenti { kind: 'free' | 'night' | 'early' | 'evening' | 'oncall', from, to }.
export function nightWork(shifts = [], days = [], who, iso) {
  const mine = shifts.filter(s => who && same(s.who, who)); let known = false, found = null; const rank = { free: 0, oncall: 1, evening: 2, early: 3, night: 4 }, keep = value => { if (!found || rank[value.kind] > rank[found.kind]) found = value; };
  for (const shift of mine) for (const [date, base] of [[iso, 0], [addDaysISO(iso, 1), MIDNIGHT]]) {
    const on = shiftOn(shift, days, date); if (!on) continue; if (!base) known = true; if (!on.from) continue;
    const start = base + minutes(on.from), end = start + slotMinutes(`${on.from}-${on.to}`), margin = Number(shift.margin_minutes) || 0, value = kind => keep({ kind, from: on.from, to: on.to, margin });
    if (!works(on)) { if (on.kind === 'oncall' && start < DAWN && end > MIDNIGHT) value('oncall'); continue; }
    if (start < DAWN && end > MIDNIGHT) value('night'); else if (start >= DAWN && start - margin < MORNING) value('early'); else if (!base && end + margin > EVENING && start < MIDNIGHT) value('evening');
  }
  return known ? found || { kind: 'free', from: '', to: '' } : null;
}
// Le notti scoperte fra due giorni, e i cambi in cui chi riceve i figli è al lavoro.
export function clashesBetween(custody, days = [], shifts = [], shiftDays = [], from, to) {
  const out = []; if (!shifts.length || !(custody.parent_a || custody.parent_b)) return out;
  for (let day = from, n = 0; day <= to && n <= FAMILY_LIMITS.days; day = addDaysISO(day, 1), n++) { const night = nightOf(custody, days, day), who = night && parentName(custody, night.place), work = who && nightWork(shifts, shiftDays, who, day); if (work && work.kind !== 'free') out.push({ id: `${custody.id}-${day}`, date: day, place: night.place, who, ...work }); }
  if (custody.swap_time && !custody.swap_school) for (const s of swapsBetween(custody, days, from, to)) { const who = parentName(custody, s.to), busy = who && workingAt(shifts, shiftDays, who, s.date, String(custody.swap_time).slice(0, 5)); if (busy) out.push({ id: `${custody.id}-${s.date}-swap`, date: s.date, place: s.to, who, kind: 'swap', from: busy.from, to: busy.to }); }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
export const isOpenNight = clash => ['night', 'early', 'evening'].includes(clash.kind);

const changed = (custody, dates) => dates.map(([on_date, place]) => ({ custody_id: custody.id, on_date, place })), merged = (days, more) => [...days.filter(d => !more.some(m => m.custody_id === d.custody_id && m.on_date === d.on_date)), ...more];
// Le notti da dare in cambio di una notte scoperta, le migliori prima: vicine, e con meno cambi di casa.
export function exchangesFor(custody, days = [], shifts = [], shiftDays = [], clash, today, { busy = [] } = {}) {
  const out = [], there = other(clash.place), help = nightWork(shifts, shiftDays, parentName(custody, there), clash.date); if (help && help.kind !== 'free' && help.kind !== 'oncall') return out;
  const from = addDaysISO(clash.date, -FAMILY_LIMITS.reach), to = addDaysISO(clash.date, FAMILY_LIMITS.reach), swaps = list => swapsBetween(custody, list, addDaysISO(from, -1), addDaysISO(to, 1)).length, before = swaps(days);
  for (let day = from < today ? today : from; day <= to; day = addDaysISO(day, 1)) {
    if (day === clash.date || busy.includes(day)) continue; const night = nightOf(custody, days, day); if (!night || night.place !== there) continue;
    const free = nightWork(shifts, shiftDays, clash.who, day); if (!free || free.kind !== 'free') continue;
    const more = swaps(merged(days, changed(custody, [[clash.date, there], [day, clash.place]]))) - before; out.push({ date: day, place: clash.place, known: Boolean(help), score: Math.abs(daysBetween(clash.date, day)) + more * 3 });
  }
  return out.sort((a, b) => a.score - b.score || a.date.localeCompare(b.date)).slice(0, FAMILY_LIMITS.options);
}
// Le notti di lavoro sistemate insieme, dove si può (le sere e le mattine presto di solito si risolvono in casa): { pairs: [{ date, back, place }], left: [date] }. Una notte non si usa due volte.
// covers: le notti in cui i figli stanno già con qualcuno (lib/covers.mjs) non si toccano.
export function planMonth(custody, days = [], shifts = [], shiftDays = [], from, to, today, covers = []) {
  const pairs = [], left = []; let now = days; const used = [];
  for (const clash of clashesBetween(custody, days, shifts, shiftDays, from, to).filter(x => x.kind === 'night' && !isCovered(covers, x, x.margin))) {
    if (clash.date < today) continue; const [best] = exchangesFor(custody, now, shifts, shiftDays, clash, today, { busy: used }); if (!best) { left.push(clash.date); continue; }
    pairs.push({ date: clash.date, back: best.date, place: other(clash.place) }); used.push(clash.date, best.date); now = merged(now, changed(custody, [[clash.date, other(clash.place)], [best.date, clash.place]]));
  }
  return { pairs, left };
}
// Chi altro è a casa quella notte: le altre persone con i turni segnati, se sono libere.
export const alsoHome = (custody, shifts = [], shiftDays = [], clash) => [...new Map(shifts.map(s => [s.who.trim().toLowerCase(), s.who])).values()].filter(who => ![custody.parent_a, custody.parent_b].some(p => p && same(p, who)) && nightWork(shifts, shiftDays, who, clash.date)?.kind === 'free').sort((a, b) => a.localeCompare(b));
// I giorni in cui un genitore non lavora: con i figli (dormono da lui la notte prima e quella dopo) o senza.
export function freeDays(custody, days = [], shifts = [], shiftDays = [], place, from, count = 28) {
  const who = parentName(custody, place), mine = shifts.filter(s => who && same(s.who, who)), out = { with: [], without: [] }; if (!mine.length) return out;
  for (let i = 0; i < count; i++) {
    const day = addDaysISO(from, i), today = mine.map(s => shiftOn(s, shiftDays, day)).filter(Boolean), before = mine.map(s => shiftOn(s, shiftDays, addDaysISO(day, -1))).filter(Boolean); if (!today.length || today.some(on => on.from) || before.some(on => works(on) && on.overnight)) continue;
    const a = nightOf(custody, days, addDaysISO(day, -1)), b = nightOf(custody, days, day); if (!b) continue; if (b.place === place && (!a || a.place === place)) out.with.push(day); else if (b.place !== place && (!a || a.place !== place)) out.without.push(day);
  }
  return out;
}
// Le notti in cui una persona dei turni ha i figli: per vederle mentre si scrivono i turni.
export function kidNights(custody = [], days = [], who, from, to) {
  const out = new Map(); for (const c of custody) { const place = c.parent_a && same(c.parent_a, who) ? 'a' : c.parent_b && same(c.parent_b, who) ? 'b' : ''; if (!place) continue; for (let day = from, n = 0; day <= to && n <= FAMILY_LIMITS.days; day = addDaysISO(day, 1), n++) if (nightOf(c, days, day)?.place === place) out.set(day, [out.get(day), c.children].filter(Boolean).join(', ')); }
  return out;
}
// I turni dello stesso spazio di un calendario: gli avvisi leggono quelli di tutti insieme.
export const spaceShifts = (custody, shifts = []) => shifts.filter(s => (s.home_id ?? null) === (custody.home_id ?? null) && (custody.home_id || s.user_id === custody.user_id));
export const clashEvents = ({ custody = [], custodyDays = [], shifts = [], shiftDays = [], covers = [] } = {}, from, to) => custody.flatMap(c => clashesBetween(c, custodyDays, spaceShifts(c, shifts), shiftDays, from, to).filter(x => (x.kind === 'night' && !isCovered(spaceShifts(c, covers), x, x.margin)) || x.kind === 'swap').map(x => ({ ...x, children: c.children, home: homeName(c, x.place), here: x.place === (c.here || 'a') })));
