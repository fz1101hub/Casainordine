// Pellet, legna, GPL e gasolio (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v110). Funzioni pure per
// app/Heating.jsx e per l'avviso (lib/heating-alerts.mjs): quanto se ne consuma al giorno, quanto ne resta adesso e quando
// conviene riordinare.
// Il consumo viene da due conteggi («ne restano 22 sacchi») con le consegne in mezzo. Si contano solo i giorni da ottobre
// ad aprile, quando si scalda; il GPL serve anche per cucinare e per l'acqua calda, quindi vale tutto l'anno.
import { addDaysISO } from './dates.mjs';

export const HEATING_FUELS = Object.freeze(['pellet', 'wood', 'lpg', 'oil', 'other']);
export const HEATING_UNITS = Object.freeze(['bag', 'kg', 'quintal', 'litre', 'm3']);
export const FUEL_UNIT = Object.freeze({ pellet: 'bag', wood: 'quintal', lpg: 'litre', oil: 'litre', other: 'kg' });
export const MOVE_KINDS = Object.freeze(['delivery', 'level']);
export const HEATING_LIMITS = Object.freeze({ perSpace: 10, moves: 2000, name: 80, supplier: 80, phone: 40, notes: 500, maxQuantity: 1000000, maxCents: 100000000, soonDays: 14, staleDays: 60, horizon: 400, sampleDays: 14 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const number = value => (typeof value === 'number' ? value : String(value ?? '').trim() ? Number(String(value).trim().replace(',', '.')) : NaN);
const round = value => Math.round(value * 10) / 10;
export const moveOrder = (a, b) => a.on_date.localeCompare(b.on_date) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id));

const burns = (fuel, iso) => fuel === 'lpg' || ![5, 6, 7, 8, 9].includes(Number(iso.slice(5, 7)));
// Giorni in cui si consuma, dal giorno dopo from fino a to compreso.
export function burnDays(fuel, from, to) { let n = 0; for (let day = addDaysISO(from, 1), i = 0; day <= to && i < 4000; day = addDaysISO(day, 1), i++) if (burns(fuel, day)) n++; return n; }

// { entries, perDay, left, asOf, lowOn, emptyOn, low, year: { quantity, cents }, price, change, moves }.
// left è una stima se sono passati dei giorni dall'ultimo conteggio (estimated); perDay è null se non si può dire.
export function heatingSummary(stock, moves = [], today) {
  const list = [...moves].filter(m => m.on_date <= today).sort(moveOrder), spans = [];
  let have = null, since = null, counted = false;
  for (const m of list) {
    const quantity = Number(m.quantity);
    if (m.kind === 'delivery') { have = (have ?? 0) + quantity; since ??= m.on_date; continue; }
    // Se ne resta più di quanto ce ne doveva essere mancava qualcosa: si riparte da qui, senza inventare un consumo.
    const days = since ? burnDays(stock.fuel, since, m.on_date) : 0;
    if (have !== null && days > 0 && have - quantity > 0) spans.push({ days, used: have - quantity });
    have = quantity; since = m.on_date; counted = true;
  }
  let days = 0, used = 0;
  for (const s of spans.reverse()) { if (days >= HEATING_LIMITS.sampleDays) break; days += s.days; used += s.used; }
  const perDay = days > 0 ? used / days : null, passed = since ? burnDays(stock.fuel, since, today) : 0, left = have === null ? null : Math.max(0, round(have - (perDay || 0) * passed)), low_level = Number(stock.low_level) || 0;
  const when = target => { if (!perDay || left === null) return null; if (left <= target) return today; let rest = left; for (let day = addDaysISO(today, 1), i = 0; i < HEATING_LIMITS.horizon; day = addDaysISO(day, 1), i++) { if (!burns(stock.fuel, day)) continue; rest -= perDay; if (rest <= target) return day; } return null; };
  const deliveries = list.filter(m => m.kind === 'delivery'), priced = deliveries.filter(m => Number(m.total_cents) > 0), unitCents = m => Number(m.total_cents) / Number(m.quantity), recent = deliveries.filter(m => m.on_date > addDaysISO(today, -365)), last = priced.at(-1) || null, before = priced.at(-2) || null;
  return {
    perDay, left, asOf: since, counted, estimated: Boolean(perDay && passed > 0), lowOn: when(low_level), emptyOn: when(0), low: left !== null && left <= low_level && have !== null,
    year: { quantity: round(recent.reduce((s, m) => s + Number(m.quantity), 0)), cents: recent.reduce((s, m) => s + (Number(m.total_cents) || 0), 0) }, price: last ? { cents: unitCents(last), on: last.on_date } : null,
    change: last && before ? Math.round((unitCents(last) / unitCents(before) - 1) * 100) : null, last: list.at(-1) || null,
  };
}

// Avviso: la scorta è sotto il limite, o ci arriva entro due settimane. Uno per ogni conteggio o consegna; se non si
// scrive niente da due mesi non si avvisa più, perché la stima non vale.
export function pendingHeating(stocks = [], moves = [], today) {
  const out = [];
  for (const stock of stocks.filter(s => s.remind)) {
    const h = heatingSummary(stock, moves.filter(m => m.stock_id === stock.id), today);
    if (!h.last || h.last.on_date < addDaysISO(today, -HEATING_LIMITS.staleDays)) continue;
    if (h.low || (h.lowOn && h.lowOn <= addDaysISO(today, HEATING_LIMITS.soonDays))) out.push({ stock, left: h.left, emptyOn: h.emptyOn, event_date: h.last.on_date });
  }
  return out;
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeStock(form = {}) {
  const L = HEATING_LIMITS, name = clean(form.name, L.name), fuel = HEATING_FUELS.includes(form.fuel) ? form.fuel : 'other', low = String(form.low_level ?? '').trim() === '' ? 0 : round(number(form.low_level)), phone = clean(form.phone, L.phone);
  if (!name) return { error: 'heating.error.name' };
  if (!(low >= 0 && low <= L.maxQuantity)) return { error: 'heating.error.low' };
  if (phone && !/^[+\d][\d\s./()-]{2,}$/.test(phone)) return { error: 'heating.error.phone' };
  return { value: { name, fuel, unit: HEATING_UNITS.includes(form.unit) ? form.unit : FUEL_UNIT[fuel], low_level: low, supplier: clean(form.supplier, L.supplier), phone, remind: form.remind !== false, notes: clean(form.notes, L.notes) } };
}
export function normalizeMove(form = {}, { today } = {}) {
  const L = HEATING_LIMITS, kind = form.kind === 'level' ? 'level' : 'delivery', quantity = round(number(form.quantity)), typed = String(form.total ?? '').trim(), total = kind === 'delivery' && typed ? Math.round(number(typed) * 100) : null;
  if (!valid(form.on_date) || form.on_date > today) return { error: 'heating.error.date' };
  if (!(quantity >= 0 && quantity <= L.maxQuantity) || (kind === 'delivery' && !quantity)) return { error: 'heating.error.quantity' };
  if (total !== null && !(total >= 0 && total <= L.maxCents)) return { error: 'heating.error.total' };
  return { value: { kind, on_date: form.on_date, quantity, total_cents: total } };
}
