// Prossima bolletta dalle autoletture (scelta dell'utente del 2 dicembre 2026). Dalle letture del
// contatore (meter_readings) il consumo al giorno; dal periodo dell'ultima bolletta dello stesso servizio
// la lunghezza del prossimo periodo; dal costo medio per unità delle bollette (lib/unit-price.mjs) la
// spesa. È una stima: il contatore non dice quando chiude la bolletta, e il costo medio comprende quota
// fissa e imposte di periodi passati.
import { addDaysISO } from './dates.mjs';

export const METER_FORECAST = Object.freeze({ windowDays: 120, minDays: 7, defaultPeriod: 30, minPeriod: 7, maxPeriod: 400, utilityGap: 0.2 });
// Servizio della lettura → unità e categoria delle bollette.
export const METER_UNITS = Object.freeze({ Luce: 'kWh', Gas: 'Smc', Acqua: 'm³' });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const days = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const round2 = n => Math.round(n * 100) / 100;

// Le due letture da cui si calcola il consumo al giorno: l'ultima e la più vecchia degli ultimi 120
// giorni (o, se è troppo vicina, quella prima), ad almeno 7 giorni di distanza.
function span(list) {
  const last = list[list.length - 1];
  const older = list.slice(0, -1);
  let base = older.find(r => days(r.read_on, last.read_on) <= METER_FORECAST.windowDays);
  if (!base || days(base.read_on, last.read_on) < METER_FORECAST.minDays) base = [...older].reverse().find(r => days(r.read_on, last.read_on) >= METER_FORECAST.minDays);
  return base ? { base, last } : null;
}

// readings: righe di meter_readings dello spazio; bills: bollette; prices: { kWh: 0.28, … } (€ per unità);
// utilities: utenze dello spazio (per confrontare la loro stima). Una voce per contatore.
export function meterForecasts(readings, bills, { today, prices = {}, utilities = [] } = {}) {
  if (!ISO.test(String(today || ''))) throw new TypeError('Invalid date');
  const groups = new Map();
  for (const r of readings || []) {
    if (!r || !ISO.test(String(r.read_on || '')) || r.read_on > today || METER_UNITS[r.utility_type] !== r.unit) continue;
    const value = Number(r.read_value);
    if (!Number.isFinite(value)) continue;
    const key = `${String(r.meter_name || '').trim().toLowerCase()}|${r.unit}`;
    groups.set(key, [...(groups.get(key) || []), { ...r, value }]);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.read_on.localeCompare(b.read_on) || String(a.id).localeCompare(String(b.id)));
    const { meter_name: meter, utility_type: type, unit } = list[list.length - 1];
    const base = { meter, type, unit, readings: list.length, last: list[list.length - 1].read_on };
    const pair = span(list);
    if (!pair) { out.push({ ...base, problem: 'few' }); continue; }
    const delta = pair.last.value - pair.base.value, length = days(pair.base.read_on, pair.last.read_on);
    if (delta < 0) { out.push({ ...base, problem: 'lower', from: pair.base.read_on, to: pair.last.read_on }); continue; }
    const rate = delta / length;
    // Prossimo periodo: lungo come quello dell'ultima bolletta dello stesso servizio, subito dopo.
    const lastBill = (bills || []).filter(b => b && !b.is_estimate && b.category === type && ISO.test(String(b.period_start || '')) && ISO.test(String(b.period_end || '')) && b.period_end >= b.period_start)
      .sort((a, b) => b.period_end.localeCompare(a.period_end))[0];
    let periodDays = METER_FORECAST.defaultPeriod, periodFrom = today;
    if (lastBill) {
      periodDays = Math.min(METER_FORECAST.maxPeriod, Math.max(METER_FORECAST.minPeriod, days(lastBill.period_start, lastBill.period_end) + 1));
      periodFrom = addDaysISO(lastBill.period_end, 1);
    }
    const consumption = Math.round(rate * periodDays);
    const price = Number(prices[unit]) > 0 ? Number(prices[unit]) : null;
    const cost = price ? round2(consumption * price) : null;
    const utility = (utilities || []).find(u => u && u.category === type && u.active !== false && Number(u.estimated_amount) > 0) || null;
    const estimate = utility ? Number(utility.estimated_amount) : null;
    out.push({ ...base, from: pair.base.read_on, to: pair.last.read_on, days: length, rate, periodDays, periodFrom, periodTo: addDaysISO(periodFrom, periodDays - 1),
      fromBill: Boolean(lastBill), consumption, price, cost,
      utility: utility ? { id: utility.id, supplier: utility.supplier || '', estimate, far: cost !== null && Math.abs(cost - estimate) / estimate > METER_FORECAST.utilityGap } : null });
  }
  return out.sort((a, b) => Object.keys(METER_UNITS).indexOf(a.type) - Object.keys(METER_UNITS).indexOf(b.type) || String(a.meter).localeCompare(String(b.meter)));
}
