// Settimana leggera (scelta dell'utente del 29 dicembre 2026, giro 25): quanto pesa ogni giorno dell'Agenda e che cosa si può
// spostare, chiedere o semplificare. Un impegno con un'ora pesa più di una scadenza; quello che si fa da solo pesa poco. Non decide
// niente: propone, e si sposta solo quello che si tocca. Funzioni pure per app/LightWeek.jsx.
import { addDaysISO } from './dates.mjs';

export const LOAD_LEVELS = Object.freeze({ full: 5, heavy: 8 });
const WEIGHT = { event: [2, 1], health: [2, 1.5], condo: [2, 1], care: [1.5, 1], procedure: [1.5, 1], task: [1, 1], shift: [2, 2], custody: [1, 1], trip: [2, 1.5], occasion: [1, 1], chore: [0.5, 0.5], maintenance: [1, 1], pet: [0.5, 0.5], garden: [0.5, 0.5], meeting: [1, 1], planb: [3, 3], meal: [0, 0], waste: [0.25, 0.25], work: [0, 0], food: [0.25, 0.25], car: [0, 0], cover: [0, 0], allowance: [0, 0] };
const SCHOOL = { exam: 2, test: 1, meeting: 1.5, activity: 0.75, trip: 0.5, homework: 0.5, closed: 1.5, deadline: 0.5 }, MINUTES = 45;
export const weightOf = item => (item.kind === 'school' ? SCHOOL[item.sub] ?? 0.5 : (WEIGHT[item.kind] || [0.5, 0.5])[item.time ? 0 : 1]);
const minutes = t => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
// I giorni: { date, load, level: '' | 'full' | 'heavy', count } e se la settimana è piena.
export function weekLoad(items = [], days = []) {
  const out = days.map(date => { const mine = items.filter(i => i.date === date && weightOf(i) > 0), load = Math.round(mine.reduce((s, i) => s + weightOf(i), 0) * 100) / 100; return { date, load, count: mine.length, items: mine, level: load >= LOAD_LEVELS.heavy ? 'heavy' : load >= LOAD_LEVELS.full ? 'full' : '' }; });
  return { days: out, busy: out.filter(d => d.level), most: Math.max(LOAD_LEVELS.heavy, ...out.map(d => d.load)) };
}
// Le proposte, solo per i giorni pieni da oggi in poi: spostare un'attività nel giorno più leggero che resta, chiedere aiuto per due
// cose insieme, una cena semplice.
export function lightIdeas(week, today, limit = 5) {
  const loads = new Map(week.days.map(d => [d.date, d.load])), out = [], busy = week.busy.filter(d => d.date >= today).sort((a, b) => b.load - a.load);
  for (const d of busy) {
    const timed = d.items.filter(i => i.time && !['meal', 'work'].includes(i.kind) && weightOf(i) >= 0.75).sort((a, b) => a.time.localeCompare(b.time));
    for (let i = 1; i < timed.length; i++) if (minutes(timed[i].time) - minutes(timed[i - 1].time) < MINUTES) out.push({ type: 'overlap', date: d.date, a: timed[i - 1], b: timed[i] });
    for (const item of d.items.filter(i => i.kind === 'task').slice(0, 3)) { const best = week.days.filter(x => x.date >= today && x.date !== d.date && loads.get(x.date) + 1 < Math.min(LOAD_LEVELS.full, loads.get(d.date) - 1)).sort((a, b) => loads.get(a.date) - loads.get(b.date) || Math.abs(Date.parse(a.date) - Date.parse(d.date)) - Math.abs(Date.parse(b.date) - Date.parse(d.date)))[0]; if (!best) break; out.push({ type: 'move', date: d.date, item, to: best.date }); loads.set(best.date, loads.get(best.date) + 1); loads.set(d.date, loads.get(d.date) - 1); }
    if (d.level === 'heavy') out.push({ type: 'dinner', date: d.date });
  }
  const rank = { overlap: 0, move: 1, dinner: 2 }; return out.sort((a, b) => rank[a.type] - rank[b.type] || a.date.localeCompare(b.date)).slice(0, limit);
}
export const weekOf = monday => Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i));
