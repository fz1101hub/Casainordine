// Colf, babysitter e badanti (migrate_v81_colf_badanti.sql): chi lavora per la famiglia, le ore, gli
// stipendi pagati e i contributi INPS versati, per trimestre e per anno. Funzioni pure: le usano la
// sezione (app/Staff.jsx) e gli avvisi (lib/staff-alerts.mjs).
// L'app non calcola i contributi (dipendono da ore, paga e tabelle INPS di ogni anno): si segnano quelli
// pagati con l'avviso pagoPA. Le scadenze sono quelle INPS: entro il 10 del mese dopo il trimestre
// (domesticInpsDue in lib/installments.mjs: di domenica o festivo il giorno dopo).
import { addDaysISO } from './dates.mjs';
import { domesticInpsDue } from './installments.mjs';

export const STAFF_ROLES = Object.freeze(['cleaner', 'babysitter', 'carer', 'other']);
export const PAY_TYPES = Object.freeze(['hourly', 'monthly']);
export const ENTRY_KINDS = Object.freeze(['hours', 'pay', 'inps']);
export const STAFF_LIMITS = Object.freeze({ workers: 20, entries: 5000, name: 80, code: 30, notes: 500, entryNotes: 300, maxCents: 10000000, maxWeekly: 80, maxDayHours: 24, alertDays: 10, graceDays: 7 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const pad = n => String(n).padStart(2, '0');

// Importi scritti in euro («9,50», «1.200,00», «12.5») → centesimi interi, o null.
export function euroToCents(value) {
  if (value === '' || value === null || value === undefined) return null;
  let text = String(value).trim().replace(/[€\s]/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(text)) return NaN;
  if (/,\d{1,2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  return Math.round(Number(text) * 100);
}
const hoursValue = value => (value === '' || value === null || value === undefined ? null : Number(String(value).replace(',', '.')));

// Trimestre di una data e sue chiavi.
export const quarterOf = iso => ({ year: Number(iso.slice(0, 4)), quarter: Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1 });
export const quarterKey = (year, quarter) => `${year}-Q${quarter}`;
export function quarterRange(year, quarter) {
  const from = `${year}-${pad((quarter - 1) * 3 + 1)}-01`;
  const end = new Date(Date.UTC(year, quarter * 3, 0, 12)).toISOString().slice(0, 10);
  return { from, to: end };
}
export const inpsDeadline = (year, quarter) => domesticInpsDue(year, quarter);

// Il rapporto era in corso in quel periodo?
export function activeBetween(worker, from, to) {
  if (!worker) return false;
  if (validDate(worker.started_on) && worker.started_on > to) return false;
  if (validDate(worker.ended_on) && worker.ended_on < from) return false;
  return true;
}

const entriesOf = (worker, entries) => entries.filter(e => e.worker_id === worker?.id);
const sum = (list, key) => list.reduce((t, e) => t + (Number(e[key]) || 0), 0);

// Riepilogo di un trimestre: ore, stipendi, contributi segnati, scadenza e stato.
// status: open (in corso), due (finito, da pagare), late (scadenza passata), paid, none (rapporto non attivo).
export function quarterSummary(worker, entries, year, quarter, today) {
  const { from, to } = quarterRange(year, quarter);
  const mine = entriesOf(worker, entries);
  const hours = sum(mine.filter(e => e.kind === 'hours' && e.on_date >= from && e.on_date <= to), 'hours');
  const months = [0, 1, 2].map(i => `${year}-${pad((quarter - 1) * 3 + 1 + i)}`);
  const pay = sum(mine.filter(e => e.kind === 'pay' && months.includes(e.period)), 'amount_cents');
  const paid = mine.filter(e => e.kind === 'inps' && e.period === quarterKey(year, quarter));
  const deadline = inpsDeadline(year, quarter);
  let status = 'none';
  if (activeBetween(worker, from, to)) status = paid.length ? 'paid' : today <= to ? 'open' : today <= deadline ? 'due' : 'late';
  else if (paid.length) status = 'paid';
  return { year, quarter, from, to, hours: Math.round(hours * 100) / 100, payCents: pay, inpsCents: sum(paid, 'amount_cents'), paidOn: paid[0]?.on_date || null, deadline, status };
}

// Riepilogo dell'anno (per il CAF): ore, stipendi (tredicesima compresa) e contributi versati per l'anno.
export function yearSummary(worker, entries, year) {
  const mine = entriesOf(worker, entries);
  const prefix = `${year}-`;
  return {
    year,
    hours: Math.round(sum(mine.filter(e => e.kind === 'hours' && e.on_date.startsWith(prefix)), 'hours') * 100) / 100,
    payCents: sum(mine.filter(e => e.kind === 'pay' && e.period?.startsWith(prefix)), 'amount_cents'),
    thirteenthCents: sum(mine.filter(e => e.kind === 'pay' && e.period === `${year}-13`), 'amount_cents'),
    inpsCents: sum(mine.filter(e => e.kind === 'inps' && e.period?.startsWith(prefix)), 'amount_cents'),
    // Contributi pagati in quell'anno solare (quelli del 4° trimestre si pagano a gennaio dell'anno dopo).
    inpsPaidInYearCents: sum(mine.filter(e => e.kind === 'inps' && e.on_date.startsWith(prefix)), 'amount_cents'),
  };
}

// Contributi da guardare adesso (o null): il trimestre appena finito se non è segnato, altrimenti quello
// in corso. I trimestri più vecchi non segnati si vedono nel riepilogo dell'anno.
export function nextInps(worker, entries, today) {
  const { year, quarter } = quarterOf(today);
  const previous = quarterSummary(worker, entries, quarter === 1 ? year - 1 : year, quarter === 1 ? 4 : quarter - 1, today);
  if (previous.status === 'due' || previous.status === 'late') return previous;
  const current = quarterSummary(worker, entries, year, quarter, today);
  return current.status === 'open' ? current : null;
}

// Avvisi da mandare oggi: contributi di un trimestre finito, da 10 giorni prima della scadenza fino a una
// settimana dopo, se non sono segnati; tredicesima a dicembre, se non è segnata.
export function staffNotices(worker, entries, today) {
  if (!worker?.remind) return [];
  const notices = [];
  const { year, quarter } = quarterOf(today);
  for (const back of [1, 2]) {
    const index = year * 4 + (quarter - 1) - back;
    const y = Math.floor(index / 4), q = (index % 4) + 1;
    const s = quarterSummary(worker, entries, y, q, today);
    if ((s.status === 'due' || s.status === 'late') && today >= addDaysISO(s.deadline, -STAFF_LIMITS.alertDays) && today <= addDaysISO(s.deadline, STAFF_LIMITS.graceDays))
      notices.push({ type: 'inps', year: y, quarter: q, hours: s.hours, event_date: s.deadline });
  }
  if (today.slice(5, 7) === '12' && activeBetween(worker, `${year}-12-01`, `${year}-12-31`) && !entriesOf(worker, entries).some(e => e.kind === 'pay' && e.period === `${year}-13`))
    notices.push({ type: 'thirteenth', year, event_date: `${year}-12-20` });
  return notices;
}

// Controlli prima di salvare un collaboratore: { value } oppure { error }.
export function normalizeWorker(form = {}) {
  const name = clean(form.name, STAFF_LIMITS.name);
  if (name.length < 2) return { error: 'staff.error.name' };
  const role = STAFF_ROLES.includes(form.role) ? form.role : null;
  if (!role) return { error: 'staff.error.role' };
  const pay_type = PAY_TYPES.includes(form.pay_type) ? form.pay_type : 'hourly';
  const pay = euroToCents(form.pay);
  if (Number.isNaN(pay) || (pay !== null && (pay < 1 || pay > STAFF_LIMITS.maxCents))) return { error: 'staff.error.pay' };
  const weekly = hoursValue(form.weekly_hours);
  if (weekly !== null && !(weekly > 0 && weekly <= STAFF_LIMITS.maxWeekly)) return { error: 'staff.error.weekly' };
  const started = form.started_on || null, ended = form.ended_on || null;
  if ((started && !validDate(started)) || (ended && !validDate(ended))) return { error: 'staff.error.date' };
  if (started && ended && ended < started) return { error: 'staff.error.ended' };
  return { value: { name, role, pay_type, pay_cents: pay, weekly_hours: weekly === null ? null : Math.round(weekly * 100) / 100, started_on: started, ended_on: ended,
    inps_code: clean(form.inps_code, STAFF_LIMITS.code), remind: form.remind !== false, notes: clean(form.notes, STAFF_LIMITS.notes) } };
}

// Controlli prima di salvare una voce: ore di un giorno, stipendio di un mese o contributi di un trimestre.
export function normalizeEntry(form = {}) {
  const kind = ENTRY_KINDS.includes(form.kind) ? form.kind : null;
  if (!kind) return { error: 'staff.error.kind' };
  if (!validDate(form.on_date)) return { error: 'staff.error.date' };
  const notes = clean(form.notes, STAFF_LIMITS.entryNotes), document_id = form.document_id || null;
  if (kind === 'hours') {
    const hours = hoursValue(form.hours);
    if (!(hours > 0 && hours <= STAFF_LIMITS.maxDayHours)) return { error: 'staff.error.hours' };
    return { value: { kind, on_date: form.on_date, hours: Math.round(hours * 100) / 100, amount_cents: null, period: null, document_id, notes } };
  }
  const amount = euroToCents(form.amount);
  if (!(amount >= 1 && amount <= STAFF_LIMITS.maxCents)) return { error: 'staff.error.amount' };
  const period = String(form.period || '');
  if (kind === 'pay' && !/^\d{4}-(0[1-9]|1[0-3])$/.test(period)) return { error: 'staff.error.month' };
  if (kind === 'inps' && !/^\d{4}-Q[1-4]$/.test(period)) return { error: 'staff.error.quarter' };
  return { value: { kind, on_date: form.on_date, hours: null, amount_cents: amount, period, document_id, notes } };
}
