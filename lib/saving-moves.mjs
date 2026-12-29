// Una mossa alla settimana (scelta dell'utente del 29 dicembre 2026, giro 25; migrate_v134): un gesto solo per spendere meno, scelto
// tra quelli che pesano di più sulle bollette di questa casa. Le percentuali sono prudenti: la parte bassa di quello che indicano
// ENEA (un grado in meno: 5–10% del combustibile; spegnere lo standby: fino al 10% della luce) ed Energy Saving Trust. Funzioni pure.
import { addDaysISO } from './dates.mjs';
import { weekStart } from './meals.mjs';

const COLD = [10, 11, 12, 1, 2, 3, 4], HOT = [6, 7, 8, 9];
// of: su che cosa si calcola (categoria delle bollette o fuel); share: la parte che si risparmia in un anno; months: quando ha senso.
export const MOVES = Object.freeze([
  { id: 'heat-degree', of: 'Gas', share: 0.05, months: COLD }, { id: 'heat-hour', of: 'Gas', share: 0.04, months: COLD }, { id: 'draughts', of: 'Gas', share: 0.03, months: COLD }, { id: 'standby', of: 'Luce', share: 0.05 },
  { id: 'dryer', of: 'Luce', share: 0.04 }, { id: 'cool-degree', of: 'Luce', share: 0.03, months: HOT }, { id: 'wash-cold', of: 'Luce', share: 0.02 }, { id: 'led', of: 'Luce', share: 0.02 }, { id: 'fridge', of: 'Luce', share: 0.02 }, { id: 'dishwasher', of: 'Luce', share: 0.015 },
  { id: 'shower', of: 'Gas', share: 0.04 }, { id: 'aerator', of: 'Acqua', share: 0.05 }, { id: 'leak', of: 'Acqua', share: 0.05 }, { id: 'tyres', of: 'fuel', share: 0.02 },
  { id: 'subscription', of: 'subscription' }, { id: 'compare', of: '' }, { id: 'leftovers', of: '' },
].map(Object.freeze));
export const moveById = id => MOVES.find(m => m.id === id) || null;
const DAYS = { done: 330, skipped: 120 };

// Quanto si è speso negli ultimi dodici mesi, in centesimi: per categoria di bolletta e per il carburante; e l'abbonamento più caro.
export function yearSpend({ bills = [], fuelLogs = [], subscriptions = [] } = {}, today) {
  const from = addDaysISO(today, -365), out = { fuel: fuelLogs.filter(f => f.on_date > from && f.on_date <= today).reduce((s, f) => s + (Number(f.total_cents) || 0), 0) }; for (const b of bills) { const day = String(b.paid_at || b.due_date || '').slice(0, 10); if (b.is_estimate || !(day > from && day <= today)) continue; out[b.category] = (out[b.category] || 0) + Math.round((Number(b.amount) || 0) * 100); }
  const priced = subscriptions.filter(s => !s.cancelled_on && s.price_cents > 0).map(s => ({ name: s.name, cents: Math.round(s.price_cents * 12 / (s.every_months || 1)) })).sort((a, b) => b.cents - a.cents)[0]; if (priced) out.subscription = priced.cents; return { spend: out, subscription: priced || null };
}
export const savedBy = (move, spend) => { const base = move.of ? spend[move.of] || 0 : 0; return !base ? null : Math.round(base * (move.share || 1) / 100) * 100; };
// La mossa di questa settimana: quella già scelta, altrimenti la prima tra quelle buone. row: la riga, se c'è.
export function weeklyMove(rows = [], data, today) {
  const week = weekStart(today), mine = rows.filter(r => r.week_on === week), row = mine.find(r => r.state === 'chosen') || mine.find(r => r.state === 'done'); if (row && moveById(row.move)) return { move: moveById(row.move), row, cents: row.saved_cents ?? null };
  const recent = new Set(rows.filter(r => r.state !== 'chosen' && r.week_on > addDaysISO(week, -DAYS[r.state])).map(r => r.move)), month = Number(today.slice(5, 7)), good = MOVES.filter(m => !recent.has(m.id) && (!m.months || m.months.includes(month)) && (m.of !== 'subscription' || data.subscription)).map(move => ({ move, row: null, cents: savedBy(move, data.spend) })).sort((a, b) => (b.move.of === 'subscription' ? 0 : b.cents || 0) - (a.move.of === 'subscription' ? 0 : a.cents || 0)); return good[0] || null;
}
// Quelle fatte nell'ultimo anno e quanto valgono in dodici mesi. L'abbonamento conta solo se si è disdetto davvero: chi lo sa è la persona.
export function movesDone(rows = [], today) { const list = rows.filter(r => r.state === 'done' && r.done_on > addDaysISO(today, -365)).sort((a, b) => b.done_on.localeCompare(a.done_on)); return { list, cents: list.reduce((s, r) => s + (r.saved_cents || 0), 0) }; }
export const moveEvents = (rows = [], from, to) => rows.filter(r => r.state === 'chosen' && moveById(r.move)).map(r => ({ id: r.id, date: addDaysISO(r.week_on, 6), move: r.move })).filter(e => e.date >= from && e.date <= to);
