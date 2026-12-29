// Il controllo della busta paga (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v127): quello che risulta dai turni
// segnati accanto a quello che c'è scritto sulla busta paga. Funzioni pure per app/Payslip.jsx; i conti dei turni sono in
// lib/roster.mjs.
// - Il mese è quello in cui si è lavorato: di solito notti e festivi arrivano nella busta paga del mese dopo.
// - Notturno e festivo si contano a ore oppure a turni, come fa il contratto. Quello che resta vuoto non si confronta.
// - Un quarto d'ora di differenza non conta: gli orologi arrotondano. Gli importi sono lordi e servono solo a dire quanto manca.
import { addDaysISO } from './dates.mjs';
import { addMonth, dayInfo, leaveUse, monthEnd, rosterSummary } from './roster.mjs';
import { works } from './shifts.mjs';

export const PAY_UNITS = Object.freeze(['hours', 'shifts']);
export const PAYSLIP_LIMITS = Object.freeze({ perShift: 600, hours: 744, cents: 10000000, note: 200, back: 6, slack: 0.25 });
const round = n => Math.round(n * 100) / 100, hoursOf = minutes => round(minutes / 60);

// Quello che risulta dai turni di un mese.
export function fromShifts(shift, types = [], days = [], month) {
  const sum = rosterSummary(shift, types, days, `${month}-01`, monthEnd(month));
  return { known: sum.known, unknown: sum.unknown, worked: hoursOf(sum.minutes), night: { hours: hoursOf(sum.night), shifts: sum.nights }, holiday: { hours: hoursOf(sum.festive), shifts: sum.festives }, overtime: hoursOf(sum.over) };
}
// I giorni di una voce, per il messaggio all'ufficio paghe: [{ date, hours }].
export function daysOf(shift, types = [], days = [], month, key) {
  const out = []; for (let day = `${month}-01`; day <= monthEnd(month); day = addDaysISO(day, 1)) { const d = dayInfo(shift, types, days, day); if (!works(d?.on)) continue; const minutes = key === 'night' ? d.night : key === 'holiday' ? d.festive : key === 'overtime' ? Math.max(0, d.extra) : 0; if (minutes > 0) out.push({ date: day, hours: hoursOf(minutes) }); } return out;
}
const RATES = Object.freeze({ night: 'night_cents', holiday: 'holiday_cents', overtime: 'overtime_cents' });
// Il confronto, una voce per riga: { key, unit, mine, paid, diff, state, cents, rate }.
// state: 'ok', 'less' (sulla busta paga ce n'è meno), 'more'. cents: quanto vale la differenza, se si sa. rate: le ore tornano ma
// sono pagate a una cifra diversa da quella scritta nei turni: { paid, own } in centesimi l'ora.
export function compare(shift, mine, slip, { leave = null } = {}) {
  const out = [], add = (key, unit, own, paid, cents) => {
    if (paid === null || paid === undefined) return; const diff = round(own - Number(paid)), state = Math.abs(diff) <= (unit === 'hours' ? PAYSLIP_LIMITS.slack : 0) ? 'ok' : diff > 0 ? 'less' : 'more';
    const agreed = unit === 'hours' ? Number(shift[RATES[key]]) || 0 : 0, real = Number(cents) > 0 && Number(paid) > 0 ? Number(cents) / Number(paid) : 0, each = agreed || real;
    out.push({ key, unit, mine: own, paid: Number(paid), diff, state, cents: state !== 'ok' && each ? Math.round(Math.abs(diff) * each) : null, rate: agreed && real && Math.abs(real - agreed) > Math.max(1, agreed * 0.02) ? { paid: Math.round(real), own: agreed } : null });
  };
  add('worked', 'hours', mine.worked, slip.worked_hours); add('night', slip.night_unit || 'hours', mine.night[slip.night_unit || 'hours'], slip.night_qty, slip.night_cents); add('holiday', slip.holiday_unit || 'hours', mine.holiday[slip.holiday_unit || 'hours'], slip.holiday_qty, slip.holiday_cents); add('overtime', 'hours', mine.overtime, slip.overtime_hours, slip.overtime_cents);
  if (leave !== null && slip.leave_left !== null && slip.leave_left !== undefined) { const diff = round(leave - Number(slip.leave_left)); out.push({ key: 'leave', unit: 'days', mine: leave, paid: Number(slip.leave_left), diff, state: Math.abs(diff) < 0.01 ? 'ok' : diff > 0 ? 'less' : 'more', cents: null, rate: null }); }
  return out;
}
export const stateOf = (rows, slip) => (slip.settled_on ? 'settled' : rows.some(r => r.state === 'less' || (r.rate && r.rate.paid < r.rate.own)) ? 'less' : rows.some(r => r.state === 'more' || r.rate) ? 'more' : rows.length ? 'ok' : 'empty');
// Le ferie che dovevano restare alla fine del mese, se sono scritte in giorni.
export function leaveAt(shift, types, days, leaves = [], month) { const row = leaves.find(l => l.shift_id === shift.id && l.kind === 'leave' && l.unit === 'days' && Number(l.year) === Number(month.slice(0, 4))); if (!row) return null; const end = monthEnd(month), use = leaveUse(shift, types, days.filter(d => d.on_date <= end), row, end); return round(use.amount - use.used); }
// I mesi già finiti, con turni scritti, che non si sono ancora controllati.
export function toCheck(shift, types, days, slips = [], today) {
  const out = []; for (let k = 1; k <= PAYSLIP_LIMITS.back; k++) { const month = addMonth(today.slice(0, 7), -k); if (monthEnd(month) < shift.starts_on || slips.some(s => s.shift_id === shift.id && String(s.month).slice(0, 7) === month)) continue; if (rosterSummary(shift, types, days, `${month}-01`, monthEnd(month)).shifts > 0) out.push(month); } return out.reverse();
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo). Un campo vuoto resta vuoto.
const amount = (value, max, scale = 1, low = 0) => { const text = String(value ?? '').trim().replace(',', '.'); if (!text) return null; const n = Number(text); return Number.isFinite(n) && n >= low && n <= max ? Math.round(n * 100 * scale) / 100 : NaN; };
export function normalizePayslip(form = {}) {
  const L = PAYSLIP_LIMITS, hours = ['worked_hours', 'night_qty', 'holiday_qty', 'overtime_hours'].map(k => amount(form[k], L.hours)), euros = ['night_euro', 'holiday_euro', 'overtime_euro'].map(k => amount(form[k], L.cents / 100)), left = amount(form.leave_left, 2000, 1, -1000), unit = value => (PAY_UNITS.includes(value) ? value : 'hours');
  if ([...hours, left].some(Number.isNaN)) return { error: 'payslip.error.hours' }; if (euros.some(Number.isNaN)) return { error: 'payslip.error.euros' };
  if ([...hours, left].every(v => v === null)) return { error: 'payslip.error.empty' };
  const cents = euros.map(e => (e === null ? null : Math.round(e * 100)));
  return { value: { worked_hours: hours[0], night_qty: hours[1], night_unit: unit(form.night_unit), night_cents: cents[0], holiday_qty: hours[2], holiday_unit: unit(form.holiday_unit), holiday_cents: cents[1], overtime_hours: hours[3], overtime_cents: cents[2], leave_left: left, note: String(form.note ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, L.note) } };
}
