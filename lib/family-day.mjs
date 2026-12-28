// Chi c'è a tavola e chi può fare le faccende (scelta dell'utente del 28 dicembre 2026, giro 21): il menu della settimana e i turni
// delle faccende guardano i turni di lavoro e il calendario dei figli con due case. Funzioni pure per app/MealPlan.jsx e
// app/Chores.jsx; le letture sono in app/use-family-day.js. Senza turni o calendari non si dice niente.
// - A pranzo si dice chi manca solo se il suo turno cambia da un giorno all'altro: di chi lavora sempre agli stessi orari si sa già.
// - Le persone delle faccende sono scritte a mano o prese dall'account: si riconoscono dal primo nome.
import { addDaysISO } from './dates.mjs';
import { childrenOf, nightOf } from './custody.mjs';
import { nightWork } from './family-shifts.mjs';
import { shiftOn, workingAt } from './shifts.mjs';

const MEALS = Object.freeze({ lunch: '13:00', dinner: '20:00' });
const first = name => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)[0] || '';
export const sameFirst = (a, b) => Boolean(first(a)) && first(a) === first(b);
const everyone = shifts => [...new Map(shifts.map(s => [s.who.trim().toLowerCase(), s.who])).values()].sort((a, b) => a.localeCompare(b));
const varies = (shift, days, iso) => { const on = shiftOn(shift, days, iso); return Boolean(on?.change) || new Set(shift.slots.filter(Boolean)).size > 1; };

// { lunch: [nomi], dinner: [nomi], here: [figli], away: [figli] } di un giorno.
export function tableOn({ shifts = [], shiftDays = [], custody = [], custodyDays = [] } = {}, iso) {
  const missing = (time, always) => everyone(shifts).filter(who => { const busy = workingAt(shifts, shiftDays, who, iso, time); return busy && !busy.asleep && (always || varies(busy.shift, shiftDays, iso)); }), kids = place => custody.filter(c => { const night = nightOf(c, custodyDays, iso); return night && (night.place === (c.here || 'a')) === place; }).map(c => c.children);
  return { lunch: missing(MEALS.lunch, false), dinner: missing(MEALS.dinner, true), here: kids(true), away: kids(false) };
}
// Perché una persona quel giorno non può: 'night' (fa la notte), 'evening' (torna tardi), 'away' (è dall'altro genitore), o ''.
export function cannot({ shifts = [], shiftDays = [], custody = [], custodyDays = [] } = {}, name, iso) {
  const plan = custody.find(c => childrenOf(c, [{ name: first(name) }]).length);
  if (plan) { const away = day => { const night = nightOf(plan, custodyDays, day); return Boolean(night) && night.place !== (plan.here || 'a'); }; return away(iso) && away(addDaysISO(iso, -1)) ? 'away' : ''; }
  const who = everyone(shifts).find(w => sameFirst(w, name)), work = who && nightWork(shifts, shiftDays, who, iso); return work && ['night', 'evening'].includes(work.kind) ? work.kind : '';
}
// La faccenda di oggi (o in ritardo, o di domani) tocca a chi non può: { why, name, swap: { index, name } | null }.
export function choreHint(chore, sources, today) {
  const people = Array.isArray(chore?.people) ? chore.people : [], turn = Math.min(Math.max(Number(chore?.turn) || 0, 0), people.length - 1), day = chore?.next_on > today ? chore.next_on : today; if (people.length < 2 || day > addDaysISO(today, 1)) return null;
  const why = cannot(sources, people[turn].name, day); if (!why) return null;
  for (let i = 1; i < people.length; i++) { const index = (turn + i) % people.length; if (!cannot(sources, people[index].name, day)) return { why, day, name: people[turn].name, swap: { index, name: people[index].name } }; }
  return { why, day, name: people[turn].name, swap: null };
}
export const hasFamilyDay = ({ shifts = [], custody = [] } = {}) => shifts.length > 0 || custody.length > 0;
