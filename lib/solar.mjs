// Fotovoltaico (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v109). Funzioni pure per app/Solar.jsx: quanto
// produce l'impianto, quanto si usa in casa, quanto si risparmia e quando si ripaga.
// Con meno di dodici mesi l'anno si stima pesando i mesi: SHARE dice quanta parte dell'energia di un anno arriva in media
// in ogni mese in Italia. È una media indicativa (cambia con il posto e l'orientamento), e la pagina dice che è una stima.
import { daysInMonth } from './dates.mjs';

export const SOLAR_LIMITS = Object.freeze({ perSpace: 5, readings: 600, name: 80, notes: 500, maxPower: 1000, maxCents: 1000000000, maxKwh: 1000000, maxEarned: 100000000 });
export const SHARE = Object.freeze([4.5, 5.7, 8.5, 9.7, 11.3, 11.9, 12.6, 11.4, 9.1, 6.9, 4.6, 3.8]);
export const LOW_RATIO = 0.75;

const DAY = /^\d{4}-\d{2}-\d{2}$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const validDay = iso => typeof iso === 'string' && DAY.test(iso) && iso >= '1990-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const number = value => (typeof value === 'number' ? value : String(value ?? '').trim() ? Number(String(value).trim().replace(',', '.')) : NaN);
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;
const monthIndex = iso => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
export const monthAt = i => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const addMonths = (iso, k) => { const i = monthIndex(iso) + k, m = monthAt(i); return `${m}-${String(Math.min(Number(iso.slice(8, 10)), daysInMonth(Math.floor(i / 12), (i % 12) + 1))).padStart(2, '0')}`; };

// L'ultimo mese finito che non è ancora segnato, da proporre nel modulo.
export function monthToAdd(readings = [], today, installed) {
  const known = new Set(readings.map(r => r.month.slice(0, 7))), last = monthIndex(today) - 1, first = Math.max(installed ? monthIndex(installed) : 0, last - 11);
  for (let i = last; i >= first; i--) if (!known.has(monthAt(i))) return monthAt(i);
  return monthAt(monthIndex(today));
}

// price: euro al kWh che non si comprano. saved in centesimi (null senza prezzo): energia usata in casa + incasso.
export function solarSummary(system, readings = [], { price = null, today, gridKwh = null } = {}) {
  const rows = readings.map(r => { const produced = Number(r.produced_kwh), exported = Number(r.exported_kwh), self = Math.max(0, produced - exported), earned = Number(r.earned_cents) || 0; return { ...r, produced, exported, self, earned, saved: price > 0 ? Math.round(self * price * 100) + earned : null }; }).sort((a, b) => b.month.localeCompare(a.month));
  const sum = (list, key) => list.reduce((s, x) => s + (x[key] || 0), 0), now = monthIndex(today), recent = rows.filter(r => { const i = monthIndex(r.month); return i < now && i >= now - 12; }), weight = recent.reduce((s, r) => s + SHARE[monthIndex(r.month) % 12], 0) / 100, enough = recent.length >= 3;
  const yearly = key => (enough ? sum(recent, key) / weight : null), produced = yearly('produced'), self = yearly('self'), saved = price > 0 && enough ? yearly('saved') : null;
  const net = Number(system.cost_cents) - Number(system.support_cents), months = saved > 0 && net > 0 ? net / saved * 12 : null, elapsed = Math.max(0, now - monthIndex(system.installed_on));
  // Il mese più recente a confronto con lo stesso mese degli altri anni: un calo forte può essere un guasto.
  const last = rows.find(r => monthIndex(r.month) < now) || null, twins = last ? rows.filter(r => r !== last && r.month.slice(5, 7) === last.month.slice(5, 7)) : [], usual = twins.length ? sum(twins, 'produced') / twins.length : 0;
  return {
    rows, months: recent.length, estimated: enough && recent.length < 12, produced, self, saved, selfShare: produced > 0 ? self / produced : null, perKwp: produced === null ? null : produced / Number(system.power_kwp),
    cover: self !== null && gridKwh > 0 ? self / (self + gridKwh) : null, totalProduced: sum(rows, 'produced'), totalSaved: price > 0 ? sum(rows, 'saved') : null,
    payback: months ? { years: months / 12, date: addMonths(system.installed_on, Math.ceil(months)), share: Math.min(1, elapsed / months), net } : null,
    low: usual > 0 && last.produced < usual * LOW_RATIO ? { month: last.month, percent: Math.round((1 - last.produced / usual) * 100) } : null,
  };
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeSystem(form = {}, { today } = {}) {
  const L = SOLAR_LIMITS, name = clean(form.name, L.name), power_kwp = round(number(form.power_kwp), 2), money = value => (String(value ?? '').trim() === '' ? 0 : Math.round(number(value) * 100)), cost_cents = money(form.cost), support_cents = money(form.support);
  if (!name) return { error: 'solar.error.name' };
  if (!(power_kwp > 0 && power_kwp <= L.maxPower)) return { error: 'solar.error.power' };
  if (!validDay(form.installed_on) || form.installed_on > today) return { error: 'solar.error.date' };
  if (![cost_cents, support_cents].every(c => c >= 0 && c <= L.maxCents)) return { error: 'solar.error.cost' };
  if (support_cents > cost_cents) return { error: 'solar.error.support' };
  return { value: { name, power_kwp, installed_on: form.installed_on, cost_cents, support_cents, battery: form.battery === true, notes: clean(form.notes, L.notes) } };
}
export function normalizeReading(form = {}, { today, readings = [] } = {}) {
  const L = SOLAR_LIMITS, month = String(form.month ?? '').slice(0, 7), produced = round(number(form.produced), 1), exported = String(form.exported ?? '').trim() === '' ? 0 : round(number(form.exported), 1), earned = String(form.earned ?? '').trim() === '' ? 0 : Math.round(number(form.earned) * 100);
  if (!MONTH.test(month) || month < '1990-01' || month > today.slice(0, 7)) return { error: 'solar.error.month' };
  if (readings.some(r => r.id !== form.id && r.month.slice(0, 7) === month)) return { error: 'solar.error.taken' };
  if (!(produced >= 0 && produced <= L.maxKwh)) return { error: 'solar.error.produced' };
  if (!(exported >= 0)) return { error: 'solar.error.exportedValue' };
  if (exported > produced) return { error: 'solar.error.exported' };
  if (!(earned >= 0 && earned <= L.maxEarned)) return { error: 'solar.error.earned' };
  return { value: { month: `${month}-01`, produced_kwh: produced, exported_kwh: exported, earned_cents: earned } };
}
