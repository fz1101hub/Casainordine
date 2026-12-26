// Quanto consuma ogni cosa (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v104). Funzioni pure per
// app/Appliances.jsx: consumo e costo stimati di un anno per ogni apparecchio elettrico.
// I valori di partenza sono indicativi, per non cominciare da un foglio bianco: quello vero sta sull'etichetta o sul
// libretto, e la pagina lo dice. Il prezzo al kWh è quello medio delle bollette (lib/unit-price.mjs) o scritto a mano.
import { monthlyConsumption } from './home-insights.mjs';
import { unitPriceSummary } from './unit-price.mjs';

export const APPLIANCE_MODES = Object.freeze(['hours', 'cycles', 'label']);
export const APPLIANCE_LIMITS = Object.freeze({ rows: 200, name: 80, notes: 200, watts: 50000, kwhCycle: 100, cycles: 200, kwhYear: 100000, standby: 500, quantity: 100, maxPrice: 5 });
export const APPLIANCE_PRESETS = Object.freeze({
  fridge: { mode: 'label', kwh_year: 250 }, freezer: { mode: 'label', kwh_year: 220 },
  washer: { mode: 'cycles', kwh_per_cycle: 0.8, cycles_per_week: 4 }, dryer: { mode: 'cycles', kwh_per_cycle: 1.8, cycles_per_week: 2 }, dishwasher: { mode: 'cycles', kwh_per_cycle: 0.9, cycles_per_week: 5 },
  oven: { mode: 'cycles', kwh_per_cycle: 0.9, cycles_per_week: 3 }, hob: { mode: 'hours', watts: 1500, hours_per_day: 1, days_per_week: 7 }, microwave: { mode: 'hours', watts: 1200, hours_per_day: 0.2, days_per_week: 7, standby_watts: 1 },
  boiler: { mode: 'hours', watts: 1200, hours_per_day: 2.5, days_per_week: 7 }, aircon: { mode: 'hours', watts: 900, hours_per_day: 5, days_per_week: 7, months_per_year: 3, standby_watts: 1 }, heater: { mode: 'hours', watts: 2000, hours_per_day: 2, days_per_week: 7, months_per_year: 3 }, dehumidifier: { mode: 'hours', watts: 300, hours_per_day: 6, days_per_week: 7, months_per_year: 4 },
  lights: { mode: 'hours', quantity: 10, watts: 8, hours_per_day: 4, days_per_week: 7 }, tv: { mode: 'hours', watts: 100, hours_per_day: 4, days_per_week: 7, standby_watts: 0.5 }, computer: { mode: 'hours', watts: 80, hours_per_day: 5, days_per_week: 5, standby_watts: 1 }, router: { mode: 'hours', watts: 10, hours_per_day: 24, days_per_week: 7 },
  iron: { mode: 'hours', watts: 2000, hours_per_day: 1, days_per_week: 1 }, vacuum: { mode: 'hours', watts: 700, hours_per_day: 0.5, days_per_week: 2 }, hairdryer: { mode: 'hours', watts: 1800, hours_per_day: 0.2, days_per_week: 5 },
  other: { mode: 'hours', watts: '', hours_per_day: '', days_per_week: 7 },
});
export const APPLIANCE_KINDS = Object.freeze(Object.keys(APPLIANCE_PRESETS));
const BLANK = Object.freeze({ quantity: 1, watts: '', hours_per_day: '', days_per_week: 7, kwh_per_cycle: '', cycles_per_week: '', kwh_year: '', months_per_year: 12, standby_watts: 0 });
export const presetOf = kind => ({ ...BLANK, ...(APPLIANCE_PRESETS[kind] || APPLIANCE_PRESETS.other) });

const HOURS_YEAR = 365 * 24, num = value => Number(value) || 0;
// kWh di un anno: quando lavora e quando resta attaccato alla presa. Con l'etichetta lo standby è già compreso.
export function yearlyUse(a) {
  const pieces = num(a.quantity) || 1, season = (num(a.months_per_year) || 12) / 12;
  if (a.mode === 'label') return { active: num(a.kwh_year) * pieces, standby: 0, total: num(a.kwh_year) * pieces };
  const hours = a.mode === 'hours' ? num(a.hours_per_day) * num(a.days_per_week) / 7 * 365 * season : 0;
  const active = (a.mode === 'hours' ? num(a.watts) / 1000 * hours : num(a.kwh_per_cycle) * num(a.cycles_per_week) / 7 * 365 * season) * pieces;
  const standby = num(a.standby_watts) / 1000 * Math.max(0, HOURS_YEAR - hours) * pieces;
  return { active, standby, total: active + standby };
}
// Quanto costa usarlo una volta: un'ora, o un ciclo. Con l'etichetta non si sa.
export function onceCost(a, price) {
  if (!(price > 0) || a.mode === 'label') return null;
  return a.mode === 'hours' ? { per: 'hour', cost: num(a.watts) / 1000 * (num(a.quantity) || 1) * price } : { per: 'cycle', cost: num(a.kwh_per_cycle) * price };
}
// Dal più caro: { rows: [{ row, use, cost, share }], total, standby, cost, standbyCost }. share: parte della somma.
export function applianceReport(appliances = [], { price = null } = {}) {
  const list = appliances.map(row => ({ row, use: yearlyUse(row) })), total = list.reduce((s, x) => s + x.use.total, 0), standby = list.reduce((s, x) => s + x.use.standby, 0), cost = kwh => (price > 0 ? kwh * price : null);
  return { total, standby, cost: cost(total), standbyCost: cost(standby), rows: list.sort((a, b) => b.use.total - a.use.total || String(a.row.name).localeCompare(String(b.row.name)) || String(a.row.id).localeCompare(String(b.row.id))).map(x => ({ ...x, cost: cost(x.use.total), share: total ? x.use.total / total : 0 })) };
}
// Prezzo medio al kWh delle bollette degli ultimi 12 mesi, o null.
export const billPrice = (bills, today) => unitPriceSummary(bills, { today }).find(s => s.unit === 'kWh')?.recent?.price || null;
// Consumo di un anno di tutta la casa, dai mesi completi degli ultimi dodici. Servono almeno tre mesi con il periodo di
// fatturazione; months dice quanti sono, così la pagina può avvisare che è una stima.
export function householdKwh(bills = [], today) {
  const [y, m] = today.split('-').map(Number), from = `${y - 1}-${String(m).padStart(2, '0')}`, to = today.slice(0, 7);
  const months = monthlyConsumption(bills.filter(b => b && !b.is_estimate)).filter(r => r.unit === 'kWh' && r.month >= from && r.month < to && r.coverage >= 0.9 && r.coverage <= 1.1);
  return months.length < 3 ? null : { months: months.length, kwh: months.reduce((s, r) => s + r.value, 0) / months.length * 12 };
}

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Il campo manda il numero con il punto; tre decimali (0,805 kWh) contano, quindi non si passa da parseMoney.
const parse = value => (typeof value === 'number' ? value : String(value ?? '').trim() ? Number(String(value).trim().replace(',', '.')) : NaN);
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;
export function normalizePrice(value) { const n = parse(value); return Number.isFinite(n) && n > 0 && n <= APPLIANCE_LIMITS.maxPrice ? round(n, 4) : null; }
// Controlli prima di salvare: { value } oppure { error } (chiave del testo). I campi degli altri modi restano vuoti.
export function normalizeAppliance(form = {}) {
  const L = APPLIANCE_LIMITS, mode = APPLIANCE_MODES.includes(form.mode) ? form.mode : 'hours', name = clean(form.name, L.name);
  const within = (raw, max, digits) => { const n = round(parse(raw), digits); return n > 0 && n <= max ? n : null; };
  if (!name) return { error: 'appliances.error.name' };
  const value = { name, kind: APPLIANCE_KINDS.includes(form.kind) ? form.kind : 'other', mode, quantity: Math.round(parse(form.quantity)), watts: null, hours_per_day: null, days_per_week: null, kwh_per_cycle: null, cycles_per_week: null, kwh_year: null, months_per_year: 12, standby_watts: 0, notes: clean(form.notes, L.notes) };
  if (!(value.quantity >= 1 && value.quantity <= L.quantity)) return { error: 'appliances.error.quantity' };
  if (mode === 'label') { value.kwh_year = within(form.kwh_year, L.kwhYear, 1); return value.kwh_year ? { value } : { error: 'appliances.error.kwhYear' }; }
  if (mode === 'hours') {
    value.watts = within(form.watts, L.watts, 1); value.hours_per_day = within(form.hours_per_day, 24, 2); value.days_per_week = Math.round(Number(form.days_per_week));
    if (!value.watts) return { error: 'appliances.error.watts' };
    if (!value.hours_per_day) return { error: 'appliances.error.hours' };
    if (!(value.days_per_week >= 1 && value.days_per_week <= 7)) return { error: 'appliances.error.days' };
  } else {
    value.kwh_per_cycle = within(form.kwh_per_cycle, L.kwhCycle, 3); value.cycles_per_week = within(form.cycles_per_week, L.cycles, 2);
    if (!value.kwh_per_cycle) return { error: 'appliances.error.kwhCycle' };
    if (!value.cycles_per_week) return { error: 'appliances.error.cycles' };
  }
  value.months_per_year = Math.round(Number(form.months_per_year)); value.standby_watts = String(form.standby_watts ?? '').trim() === '' ? 0 : round(parse(form.standby_watts), 1);
  if (!(value.months_per_year >= 1 && value.months_per_year <= 12)) return { error: 'appliances.error.months' };
  if (!(value.standby_watts >= 0 && value.standby_watts <= L.standby)) return { error: 'appliances.error.standby' };
  return { value };
}
