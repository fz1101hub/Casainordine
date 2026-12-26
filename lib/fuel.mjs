// Rifornimenti e consumi dell'auto (migrate_v102_carburante.sql). Funzioni pure per app/Fuel.jsx.
// Il consumo si misura fra un pieno e il successivo: quello che si mette nel secondo pieno è quello che si è consumato
// da quando il serbatoio era pieno. I rifornimenti a metà si sommano al pieno che li segue.
import { addDaysISO, parseMoney } from './dates.mjs';

export const FUEL_UNITS = Object.freeze(['l', 'kwh', 'kg']);
export const FUEL_LIMITS = Object.freeze({ perVehicle: 3000, maxKm: 3000000, maxQuantity: 2000, maxCents: 1000000, station: 80, notes: 200 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const number = value => (typeof value === 'number' ? value : parseMoney(value));
export const fuelOrder = (a, b) => a.km - b.km || a.on_date.localeCompare(b.on_date) || String(a.id).localeCompare(String(b.id));

// Tratti da un pieno all'altro: { from, to, km, quantity, per100 } per ogni unità (un'ibrida può avere litri e kWh).
export function fuelLegs(logs = [], unit = 'l') {
  const out = []; let start = null, used = 0;
  for (const log of [...logs].filter(l => l.unit === unit).sort(fuelOrder)) {
    if (start) used += Number(log.quantity);
    if (!log.full_tank) continue;
    if (start && log.km > start.km) out.push({ from: start, to: log, km: log.km - start.km, quantity: used, per100: used / (log.km - start.km) * 100 });
    start = log; used = 0;
  }
  return out;
}
export function fuelAverage(logs = [], unit = 'l') {
  const legs = fuelLegs(logs, unit);
  if (!legs.length) return null;
  const km = legs.reduce((s, l) => s + l.km, 0), quantity = legs.reduce((s, l) => s + l.quantity, 0);
  return { km, quantity, per100: quantity / km * 100, kmPerUnit: km / quantity, last: legs[legs.length - 1] };
}
// Gli ultimi 365 giorni: spesa, chilometri, prezzo medio per unità e costo al chilometro. I chilometri partono
// dall'ultimo rifornimento prima del periodo, se c'è, altrimenti dal primo del periodo (che allora non conta nella spesa
// al chilometro: è benzina per la strada dopo).
export function fuelYear(logs = [], today) {
  const from = addDaysISO(today, -365), sorted = [...logs].sort(fuelOrder), recent = sorted.filter(l => l.on_date > from && l.on_date <= today);
  if (!recent.length) return null;
  const before = sorted.filter(l => l.on_date <= from).pop() || null, start = before || recent[0], end = recent[recent.length - 1], km = end.km - start.km;
  const cents = recent.reduce((s, l) => s + Number(l.total_cents), 0), driven = (before ? recent : recent.slice(1)).reduce((s, l) => s + Number(l.total_cents), 0);
  const prices = FUEL_UNITS.map(unit => { const list = recent.filter(l => l.unit === unit), quantity = list.reduce((s, l) => s + Number(l.quantity), 0); return quantity ? { unit, quantity, price: list.reduce((s, l) => s + Number(l.total_cents), 0) / 100 / quantity } : null; }).filter(Boolean);
  return { count: recent.length, cents, km: km > 0 ? km : 0, perKm: km > 0 && driven > 0 ? driven / 100 / km : null, prices, since: start.on_date };
}
// Le altre spese dello stesso anno: le bollette nate dalle scadenze del veicolo (bollo, assicurazione, tagliando…).
export function vehicleCosts(vehicleId, deadlines = [], bills = [], today) {
  const from = addDaysISO(today, -365), mine = deadlines.filter(d => d.vehicle_id === vehicleId), ids = new Set(mine.map(d => d.bill_id).filter(Boolean)), utilities = new Set(mine.map(d => d.utility_id).filter(Boolean));
  const list = bills.filter(b => (ids.has(b.id) || (b.utility_id && utilities.has(b.utility_id))) && b.due_date > from && b.due_date <= today && Number(b.amount) > 0);
  return { count: list.length, cents: list.reduce((s, b) => s + Math.round(Number(b.amount) * 100), 0) };
}

// Controlli prima di salvare: { value } oppure { error, params } (chiave del testo). logs: gli altri dello stesso veicolo.
export function normalizeFuel(form = {}, { today, logs = [] } = {}) {
  const on_date = form.on_date || today, km = Number(String(form.km ?? '').replace(/[.\s]/g, '')), quantity = number(form.quantity), total = number(form.total);
  if (!valid(on_date) || on_date > today) return { error: 'fuel.error.date' };
  if (!String(form.km ?? '').trim() || !Number.isInteger(km) || km < 0 || km > FUEL_LIMITS.maxKm) return { error: 'fuel.error.km' };
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > FUEL_LIMITS.maxQuantity) return { error: 'fuel.error.quantity' };
  if (!Number.isFinite(total) || total < 0 || Math.round(total * 100) > FUEL_LIMITS.maxCents) return { error: 'fuel.error.total' };
  const others = logs.filter(l => l.id !== form.id), before = others.filter(l => l.on_date < on_date).reduce((m, l) => (!m || l.km > m.km ? l : m), null), after = others.filter(l => l.on_date > on_date).reduce((m, l) => (!m || l.km < m.km ? l : m), null);
  if (before && km < before.km) return { error: 'fuel.error.kmLow', params: { km: before.km, date: before.on_date } };
  if (after && km > after.km) return { error: 'fuel.error.kmHigh', params: { km: after.km, date: after.on_date } };
  return { value: { on_date, km, unit: FUEL_UNITS.includes(form.unit) ? form.unit : 'l', quantity: Math.round(quantity * 100) / 100, total_cents: Math.round(total * 100), full_tank: form.full_tank !== false, station: clean(form.station, FUEL_LIMITS.station), notes: clean(form.notes, FUEL_LIMITS.notes) } };
}
