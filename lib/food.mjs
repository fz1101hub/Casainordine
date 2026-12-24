// Scadenze degli alimenti nelle Scorte (migrate_v84_scadenze_alimenti.sql). Funzioni pure: le usano le
// Scorte (app/Stock.jsx), il menu della settimana (app/MealPlan.jsx), l'Agenda, il calendario, il
// riepilogo e l'avviso del mattino (lib/food-alerts.mjs).
// - expiries: gruppi di pezzi con la stessa data ({ on, qty }), in ordine; la somma sta nella quantità;
// - si consuma prima quello che scade prima (come private.v84_consume nel database).
import { addDaysISO } from './dates.mjs';
import { titleKey } from './stock.mjs';

export const FOOD_PLACES = Object.freeze(['fridge', 'freezer', 'pantry']);
export const REMIND_CHOICES = Object.freeze([1, 2, 3, 5, 7, 14, 30]);
export const FOOD_LIMITS = Object.freeze({ lots: 12, defaultRemind: 3, maxRemind: 90 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const round2 = n => Math.round(n * 100) / 100;
// Vuoto → null; con la virgola o il punto; NaN se non è un numero.
const amount = value => (value === '' || value === null || value === undefined ? null : Number(String(value).replace(',', '.')));

// Le scadenze salvate di una scorta, in ordine (righe rotte ignorate).
export function lotsOf(item) {
  return (Array.isArray(item?.expiries) ? item.expiries : [])
    .filter(l => l && validDate(l.on) && Number(l.qty) > 0).map(l => ({ on: l.on, qty: round2(Number(l.qty)) }))
    .sort((a, b) => a.on.localeCompare(b.on));
}

// Dal modulo: righe { on, qty } come testi. Una riga senza quantità prende tutto il resto (di solito c'è
// una data sola: vale per tutti i pezzi). {value} oppure {error:'stock.error.*'}.
export function normalizeExpiries(rows = [], quantity = 0) {
  const filled = rows.filter(r => r && (r.on || String(r.qty ?? '').trim()));
  if (!filled.length) return { value: [] };
  if (filled.length > FOOD_LIMITS.lots) return { error: 'stock.error.lots' };
  const lots = [];
  for (const row of filled) {
    if (!validDate(row.on)) return { error: 'stock.error.expiryDate' };
    const qty = amount(row.qty);
    if (qty !== null && !(qty > 0)) return { error: 'stock.error.expiryQuantity' };
    lots.push({ on: row.on, qty: qty === null ? null : round2(qty) });
  }
  const open = lots.filter(l => l.qty === null), sum = round2(lots.reduce((n, l) => n + (l.qty || 0), 0));
  if (open.length > 1) return { error: 'stock.error.expiryQuantities' };
  if (sum > quantity || (open.length && round2(quantity - sum) <= 0)) return { error: 'stock.error.expiryTooMany' };
  if (open.length) open[0].qty = round2(quantity - sum);
  const byDay = new Map();
  for (const l of lots) byDay.set(l.on, round2((byDay.get(l.on) || 0) + l.qty));
  return { value: [...byDay].map(([on, qty]) => ({ on, qty })).sort((a, b) => a.on.localeCompare(b.on)) };
}

// Le righe del modulo per una scorta salvata: se una sola data vale per tutti i pezzi, quantità vuota.
export function lotRows(item) {
  const lots = lotsOf(item);
  if (lots.length === 1 && lots[0].qty === round2(Number(item.quantity) || 0)) return [{ on: lots[0].on, qty: '' }];
  return lots.map(l => ({ on: l.on, qty: String(l.qty) }));
}

export function consumeLots(lots, used) {
  let rest = Math.max(0, Number(used) || 0);
  const out = [];
  for (const lot of lots) {
    if (rest >= lot.qty) { rest = round2(rest - lot.qty); continue; }
    out.push({ on: lot.on, qty: round2(lot.qty - rest) }); rest = 0;
  }
  return out;
}

// Scaduto, da usare presto (entro i giorni di preavviso della voce, almeno 3) o c'è tempo.
export function expiryState(on, today, remindDays = FOOD_LIMITS.defaultRemind) {
  if (on < today) return 'expired';
  return on <= addDaysISO(today, Math.max(FOOD_LIMITS.defaultRemind, Number(remindDays) || 0)) ? 'soon' : 'ok';
}

// Da usare presto: per ogni scorta il gruppo più vicino (scaduto o vicino), in ordine di data.
export function useSoon(items = [], today) {
  return items.map(item => ({ item, lots: lotsOf(item) })).filter(({ lots }) => lots.length)
    .map(({ item, lots }) => ({ item, on: lots[0].on, qty: lots[0].qty, more: lots.length - 1, state: expiryState(lots[0].on, today, item.expiry_remind_days), days: daysBetween(today, lots[0].on) }))
    .filter(x => x.state !== 'ok').sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

// Per il menu di una settimana: gli alimenti (con un posto) che scadono dal lunedì (o da oggi) a due giorni
// dopo la domenica, e il pasto già previsto che li usa prima della scadenza. Settimane passate: niente.
export function foodForWeek(items = [], meals = [], monday, today) {
  const sunday = addDaysISO(monday, 6);
  if (sunday < today) return [];
  const until = addDaysISO(sunday, 2), start = monday > today ? monday : today;
  return items.filter(i => FOOD_PLACES.includes(i.place)).flatMap(item => {
    const lot = lotsOf(item).find(l => l.on >= start);
    if (!lot || lot.on > until) return [];
    const key = titleKey(item.name);
    const meal = meals.filter(m => m.on_date >= today && m.on_date <= lot.on && (m.ingredients || []).some(i => titleKey(i?.name) === key))
      .sort((a, b) => a.on_date.localeCompare(b.on_date))[0] || null;
    // Il giorno proposto: quello della scadenza, ma dentro la settimana e non nel passato.
    const day = [lot.on, sunday].sort()[0];
    return [{ item, on: lot.on, qty: lot.qty, meal, day: day < start ? start : day }];
  }).sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

// Voci con una data tra from e to (Agenda, calendario, riepilogo): un evento per scorta e data.
export function foodEvents(items = [], from, to) {
  return items.flatMap(item => lotsOf(item).filter(l => l.on >= from && l.on <= to).map(l => ({ id: `${item.id}-${l.on}`, date: l.on, name: item.name, qty: l.qty, unit: item.unit, item })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
