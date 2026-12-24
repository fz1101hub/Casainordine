// Ritiri della differenziata, turni delle faccende, scadenze di colf e badanti e pasti come voci con una
// data (24 dicembre 2026): le usano l'Agenda (lib/agenda.mjs), il calendario del telefono
// (app/api/calendar) e il riepilogo (lib/summary-extras.mjs). Funzioni pure, senza testi.
import { addDaysISO } from './dates.mjs';
import { collectionsBetween } from './waste.mjs';
import { quarterOf, quarterSummary, activeBetween } from './staff.mjs';
import { MEAL_SLOTS } from './meals.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso);
export const spaceOf = row => row.home_id || `u:${row.user_id || ''}`;
export function bySpace(rows = []) {
  const map = new Map();
  for (const row of rows) { const key = spaceOf(row); if (!map.has(key)) map.set(key, []); map.get(key).push(row); }
  return map;
}

// Ritiri di uno spazio, un evento per giorno con tutti i tipi, più gli ingombranti non ancora ritirati.
export function wasteEvents(rules = [], days = [], from, to) {
  if (!valid(from) || !valid(to) || to < from) return [];
  const out = [];
  for (const day of collectionsBetween(rules, days, from, to)) {
    if (day.items.length) out.push({ sub: 'collection', id: `${day.date}`, date: day.date, rules: day.items.map(x => x.rule) });
    for (const b of day.bulky) out.push({ sub: 'bulky', id: `bulky-${b.id}`, date: day.date, notes: b.notes || '', day: b });
  }
  return out;
}

// Turni di una faccenda fino a `to`: il prossimo (open: si può segnare «Fatto») e quelli dopo, con la
// persona a cui toccherà. Se il prossimo è in ritardo, i successivi si contano da oggi, come fa «Fatto».
export function choreEvents(chore, to, today, limit = 100) {
  const people = Array.isArray(chore?.people) ? chore.people : [], every = Number(chore?.every_days) || 0;
  if (!people.length || !valid(chore.next_on) || !valid(to) || every < 1) return [];
  const turn = Math.min(Math.max(Number(chore.turn) || 0, 0), people.length - 1);
  const base = chore.next_on < today ? today : chore.next_on, out = [];
  for (let k = 0; k < limit; k++) {
    const date = k === 0 ? chore.next_on : addDaysISO(base, every * k);
    if (date > to) break;
    out.push({ id: k === 0 ? chore.id : `${chore.id}-${date}`, date, title: chore.title, person: people[(turn + k) % people.length], open: k === 0, chore });
  }
  return out;
}

// Contributi INPS ancora da segnare con la scadenza tra from e to, e la tredicesima di dicembre.
export function staffEvents(worker, entries = [], from, to, today) {
  if (!worker?.id || !valid(from) || !valid(to)) return [];
  const out = [], first = quarterOf(from), last = quarterOf(to);
  // La scadenza cade nel trimestre dopo: si guarda dal trimestre prima di `from`.
  for (let index = first.year * 4 + first.quarter - 2; index <= last.year * 4 + last.quarter - 1; index++) {
    const year = Math.floor(index / 4), quarter = (index % 4) + 1;
    const s = quarterSummary(worker, entries, year, quarter, today);
    if (['open', 'due', 'late'].includes(s.status) && s.deadline >= from && s.deadline <= to) out.push({ sub: 'inps', id: `${worker.id}-${year}-Q${quarter}`, date: s.deadline, name: worker.name, year, quarter, worker });
  }
  for (let year = first.year; year <= last.year; year++) {
    const date = `${year}-12-20`;
    if (date >= from && date <= to && activeBetween(worker, `${year}-12-01`, `${year}-12-31`)
      && !entries.some(e => e.worker_id === worker.id && e.kind === 'pay' && e.period === `${year}-13`)) out.push({ sub: 'thirteenth', id: `${worker.id}-${year}-13`, date, name: worker.name, year, worker });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Pasti tra from e to, in ordine di giorno e momento.
export function mealEvents(meals = [], from, to) {
  return meals.filter(m => valid(m.on_date) && m.on_date >= from && m.on_date <= to)
    .sort((a, b) => a.on_date.localeCompare(b.on_date) || MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) || String(a.id).localeCompare(String(b.id)))
    .map(m => ({ id: m.id, date: m.on_date, slot: m.slot, title: m.title, meal: m }));
}
