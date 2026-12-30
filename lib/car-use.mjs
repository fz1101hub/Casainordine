// Chi usa l'auto (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v106). Funzioni pure per app/CarUse.jsx, per
// l'Agenda, la Home, l'avviso della sera e il calendario. Gli orari sono quelli dell'orologio di casa, scritti come
// «2027-02-01T09:00»: niente fusi, così l'ora legale non sposta una prenotazione.
import { addDaysISO } from './dates.mjs';
import { dateFormat } from './formats.mjs';

export const CAR_LIMITS = Object.freeze({ perVehicle: 3000, who: 60, purpose: 120, days: 60, repeats: 26, keepDays: 60 });

const DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validDay = iso => typeof iso === 'string' && DAY.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Il database risponde «2027-02-01T09:00:00»: si confrontano i primi 16 caratteri.
export const at = value => String(value ?? '').replace(' ', 'T').slice(0, 16);
export const dayOf = value => at(value).slice(0, 10), clockOf = value => at(value).slice(11, 16);
export const romeNow = (now = new Date()) => { const p = Object.fromEntries(dateFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
export const bookingOrder = (a, b) => at(a.starts_at).localeCompare(at(b.starts_at)) || at(a.ends_at).localeCompare(at(b.ends_at)) || String(a.id).localeCompare(String(b.id));

// Una che finisce alle 12 e una che comincia alle 12 non si sovrappongono.
export const overlaps = (a, b) => a.vehicle_id === b.vehicle_id && at(a.starts_at) < at(b.ends_at) && at(b.starts_at) < at(a.ends_at);
export const conflictsOf = (booking, bookings = []) => bookings.filter(b => b.id !== booking.id && overlaps(booking, b)).sort(bookingOrder);

// Adesso: { using } chi la sta usando, { next } la prossima; until: fino a quando resta occupata senza pause.
export function carNow(bookings = [], now) {
  const sorted = bookings.filter(b => at(b.ends_at) > now).sort(bookingOrder), using = sorted.filter(b => at(b.starts_at) <= now);
  let until = null; for (const b of sorted) { if (at(b.starts_at) <= (until || now)) { if (!until || at(b.ends_at) > until) until = at(b.ends_at); } else break; }
  return { using, until: using.length ? until : null, next: sorted.find(b => at(b.starts_at) > now) || null };
}

// Le stesse ore nelle settimane dopo: count volte in tutto.
export function repeatWeekly(value, count = 1) {
  const move = (stamp, days) => `${addDaysISO(dayOf(stamp), days)}T${clockOf(stamp)}`;
  return Array.from({ length: Math.min(Math.max(1, Math.round(Number(count)) || 1), CAR_LIMITS.repeats) }, (_, i) => ({ ...value, starts_at: move(value.starts_at, i * 7), ends_at: move(value.ends_at, i * 7) }));
}

// Un evento al giorno fra from e to: { id, date, car, who, purpose, time, until }. L'ora d'inizio c'è solo il primo
// giorno e quella di fine solo l'ultimo; a mezzanotte in punto il giorno dopo non conta.
export function carEvents(bookings = [], vehicles = [], from, to) {
  const names = new Map(vehicles.map(v => [v.id, v.name])), out = [];
  for (const b of bookings) {
    if (!names.has(b.vehicle_id)) continue;
    const first = dayOf(b.starts_at), end = clockOf(b.ends_at) === '00:00' && dayOf(b.ends_at) > first ? addDaysISO(dayOf(b.ends_at), -1) : dayOf(b.ends_at);
    if (!validDay(first) || !validDay(end)) continue;
    for (let day = first < from ? from : first, n = 0; day <= end && day <= to && n <= CAR_LIMITS.days; day = addDaysISO(day, 1), n++) out.push({ id: `${b.id}-${day}`, date: day, car: names.get(b.vehicle_id), who: b.who, purpose: b.purpose || '', time: day === first ? clockOf(b.starts_at) : null, until: day === end && dayOf(b.ends_at) === end ? clockOf(b.ends_at) : null });
  }
  return out;
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo). Senza giorno di fine finisce lo stesso
// giorno, o il giorno dopo se l'ora di fine viene prima (una cena che finisce all'una).
export function normalizeBooking(form = {}, { vehicles = [] } = {}) {
  const L = CAR_LIMITS, who = clean(form.who, L.who), from = String(form.from ?? '').slice(0, 5), to = String(form.to ?? '').slice(0, 5), on = form.on, until = form.until || on;
  if (!vehicles.some(v => v.id === form.vehicle_id)) return { error: 'caruse.error.vehicle' };
  if (!who) return { error: 'caruse.error.who' };
  if (!validDay(on) || !validDay(until) || on < '2000-01-01') return { error: 'caruse.error.date' };
  if (!TIME.test(from) || !TIME.test(to)) return { error: 'caruse.error.time' };
  const last = !form.until && to <= from ? addDaysISO(on, 1) : until, starts_at = `${on}T${from}`, ends_at = `${last}T${to}`;
  if (ends_at <= starts_at) return { error: 'caruse.error.order' };
  if (`${addDaysISO(on, L.days)}T${from}` < ends_at) return { error: 'caruse.error.long' };
  return { value: { vehicle_id: form.vehicle_id, who, purpose: clean(form.purpose, L.purpose), starts_at, ends_at } };
}
