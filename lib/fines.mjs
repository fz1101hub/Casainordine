// Multe e verbali (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v116). Funzioni pure per app/Fines.jsx, l'Agenda e
// gli avvisi. Le regole sono quelle del Codice della Strada italiano, controllate il 28 dicembre 2026: sconto del 30% entro 5
// giorni, importo intero entro 60 (art. 202), ricorso al Giudice di Pace entro 30 (art. 204-bis) o al Prefetto entro 60 (art. 203),
// chi guidava entro 60 (art. 126-bis), verbale spedito entro 90 dal fatto (art. 201). I giorni si contano da quello dopo l'arrivo.
// Le date sono una proposta: valgono quelle scritte sul verbale. Se l'ultimo giorno è festivo la legge lo sposta al
// primo non festivo: qui resta il giorno prima, più prudente, e lo spostamento si dice soltanto.
import { addDaysISO } from './dates.mjs';

export const FINE_KINDS = Object.freeze(['speed', 'parking', 'ztl', 'light', 'phone', 'belt', 'insurance', 'other']);
export const FINE_LIMITS = Object.freeze({ perSpace: 300, authority: 80, number: 60, vehicle: 60, driver: 60, place: 120, notes: 500, maxCents: 10000000, points: 30, reducedDays: 5, payDays: 60, judgeDays: 30, prefectDays: 60, driverDays: 60, sentDays: 90, discount: 30 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return !text ? null : Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// Domenica, feste nazionali italiane e Pasquetta: San Francesco è di nuovo festa dal 2026.
const FEASTS = new Set(['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '10-04', '11-01', '12-08', '12-25', '12-26']);
function easterMonday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), month = Math.floor((h + l - 7 * m + 90) / 25), day = (h + l - 7 * m + 33 * month + 19) % 32;
  return addDaysISO(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, 1);
}
const holiday = iso => new Date(`${iso}T12:00:00Z`).getUTCDay() === 0 || (FEASTS.has(iso.slice(5)) && !(iso.slice(5) === '10-04' && iso < '2026')) || iso === easterMonday(Number(iso.slice(0, 4)));
// Il primo giorno non festivo, se quello indicato lo è; altrimenti null.
export function movedTo(iso) { if (!valid(iso) || !holiday(iso)) return null; let day = iso; while (holiday(day)) day = addDaysISO(day, 1); return day; }

// Le date e lo sconto da proporre, dal giorno in cui il verbale è arrivato.
export function proposal({ received_on, full, points } = {}) {
  if (!valid(received_on)) return null;
  const L = FINE_LIMITS, amount = cents(full), at = days => addDaysISO(received_on, days);
  return { reduced: amount > 0 ? Math.round(amount * (100 - L.discount) / 100) / 100 : '', reduced_by: at(L.reducedDays), pay_by: at(L.payDays), judge_by: at(L.judgeDays), prefect_by: at(L.prefectDays), driver_by: Number(points) > 0 ? at(L.driverDays) : '' };
}

// A che punto è una multa: { state, pay, by, days, driver, tooLate }.
// state: reduced (si paga con lo sconto), full (per intero), late (scaduta), appeal (ricorso in corso), won, paid.
export function fineState(fine, today) {
  const driver = fine.driver_by && !fine.driver_sent_on && fine.appeal_result !== 'won' ? { by: fine.driver_by, days: daysTo(today, fine.driver_by) } : null, tooLate = daysTo(fine.happened_on, fine.received_on) > FINE_LIMITS.sentDays, base = { driver, tooLate };
  if (fine.paid_on) return { ...base, state: 'paid', pay: Number(fine.paid_cents), by: null, days: null };
  if (fine.appeal_result === 'won') return { ...base, state: 'won', pay: 0, by: null, days: null };
  if (fine.appeal && !fine.appeal_result) return { ...base, state: 'appeal', pay: Number(fine.full_cents), by: null, days: null };
  const reduced = fine.reduced_by && today <= fine.reduced_by, by = reduced ? fine.reduced_by : fine.pay_by;
  return { ...base, state: reduced ? 'reduced' : today <= fine.pay_by ? 'full' : 'late', pay: Number(reduced ? fine.reduced_cents : fine.full_cents), by, days: daysTo(today, by) };
}
const open = state => ['reduced', 'full', 'late'].includes(state);
// Prima quelle da pagare, dalla più urgente; poi quelle con un ricorso o con il conducente da dire; poi le altre.
export function fineGroups(fines = [], today) {
  const all = fines.map(fine => ({ fine, now: fineState(fine, today) })), first = x => [x.now.by, x.now.driver?.by].filter(Boolean).sort()[0] || '9999';
  const todo = all.filter(x => open(x.now.state) || x.now.driver || x.now.state === 'appeal').sort((a, b) => first(a).localeCompare(first(b)) || a.fine.authority.localeCompare(b.fine.authority)), done = all.filter(x => !todo.includes(x)).sort((a, b) => b.fine.received_on.localeCompare(a.fine.received_on));
  return { todo, done, due: todo.filter(x => open(x.now.state)).reduce((s, x) => s + x.now.pay, 0), points: fines.filter(f => f.appeal_result !== 'won').reduce((map, f) => (f.points ? map.set(f.driver || '', (map.get(f.driver || '') || 0) + f.points) : map), new Map()) };
}

// Per l'Agenda, la Home e il calendario: ultimo giorno con lo sconto, ultimo giorno per pagare, chi guidava.
export function fineEvents(fines = [], from, to, today) {
  const out = [];
  for (const fine of fines) {
    const now = fineState(fine, today), add = (sub, date, amount) => out.push({ id: sub === 'pay' ? fine.id : `${fine.id}-${sub}`, sub, date, title: fine.authority, detail: fine.vehicle || '', cents: amount || 0, open: true });
    if (now.state === 'reduced') add('reduced', fine.reduced_by, fine.reduced_cents);
    if (open(now.state)) add('pay', fine.pay_by, fine.full_cents);
    if (now.driver) add('driver', fine.driver_by, 0);
  }
  return out.filter(e => (e.date >= from && e.date <= to) || (e.open && e.date < today));
}

// Gli avvisi di oggi: due giorni prima e l'ultimo giorno per lo sconto; una settimana e un giorno prima per pagare; dieci giorni e
// due giorni prima per dire chi guidava. event_date: il giorno in cui l'avviso doveva partire, così un giro saltato si recupera.
const STEPS = { reduced: [2, 0], pay: [7, 1], driver: [10, 2] };
export function pendingFines(fines = [], today) {
  const out = [];
  for (const fine of fines) {
    if (!fine.remind) continue;
    const now = fineState(fine, today), add = (what, date, amount) => {
      if (!date || date < today) return;
      const step = STEPS[what].filter(days => addDaysISO(date, -days) <= today).at(-1); if (step === undefined) return;
      const event_date = addDaysISO(date, -step); if (daysTo(event_date, today) > 3) return;
      out.push({ fine, what, date, cents: amount, days: daysTo(today, date), event_date });
    };
    // Arrivata oggi o ieri: lo sconto è già vicino, e basta un avviso.
    if (now.state === 'reduced') add('reduced', fine.reduced_by, fine.reduced_cents);
    if (now.state === 'full') add('pay', fine.pay_by, fine.full_cents);
    if (now.driver) add('driver', fine.driver_by, 0);
  }
  return out;
}

// Quello che è già uscito e quello che uscirà, per il Resoconto dell'anno e per la Previsione.
export const fineCharges = (fines = [], today) => fines.map(fine => ({ fine, now: fineState(fine, today) })).filter(x => x.fine.paid_on || open(x.now.state)).map(({ fine, now }) => ({ id: fine.id, label: fine.authority, names: [fine.authority, fine.number].filter(Boolean), date: fine.paid_on || (now.by < today ? today : now.by), cents: now.pay, paid: Boolean(fine.paid_on) }));

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeFine(form = {}, { today } = {}) {
  const L = FINE_LIMITS, authority = clean(form.authority, L.authority), full_cents = cents(form.full), reduced_cents = cents(form.reduced), points = Number(form.points || 0), date = key => form[key] || null, happened_on = date('happened_on'), received_on = date('received_on'), pay_by = date('pay_by');
  if (!authority) return { error: 'fines.error.authority' };
  if (!(full_cents >= 1 && full_cents <= L.maxCents)) return { error: 'fines.error.amount' };
  if (!valid(happened_on) || !valid(received_on) || happened_on > today || received_on > today) return { error: 'fines.error.date' };
  if (received_on < happened_on) return { error: 'fines.error.received' };
  if (!valid(pay_by) || pay_by < received_on) return { error: 'fines.error.payBy' };
  const reduced_by = reduced_cents === null ? null : date('reduced_by');
  if (reduced_cents !== null && (!(reduced_cents >= 1 && reduced_cents <= full_cents) || !valid(reduced_by) || reduced_by < received_on || reduced_by > pay_by)) return { error: 'fines.error.reduced' };
  const optional = ['judge_by', 'prefect_by', 'driver_by', 'driver_sent_on'].map(date); if (optional.some(d => d && !valid(d))) return { error: 'fines.error.date' };
  if (!Number.isInteger(points) || points < 0 || points > L.points) return { error: 'fines.error.points' };
  const [judge_by, prefect_by, driver_by, driver_sent_on] = optional;
  return { value: { authority, kind: FINE_KINDS.includes(form.kind) ? form.kind : 'other', number: clean(form.number, L.number), vehicle: clean(form.vehicle, L.vehicle), driver: clean(form.driver, L.driver), place: clean(form.place, L.place), happened_on, received_on, full_cents, reduced_cents, reduced_by, pay_by, judge_by, prefect_by, driver_by, driver_sent_on, points, remind: form.remind !== false, notes: clean(form.notes, L.notes) } };
}
export function normalizeFinePayment(form = {}, fine, { today } = {}) {
  const paid_cents = cents(form.amount), paid_on = form.on || today;
  if (!(paid_cents >= 1 && paid_cents <= FINE_LIMITS.maxCents * 2)) return { error: 'fines.error.amount' };
  if (!valid(paid_on) || paid_on > today || paid_on < fine.happened_on) return { error: 'fines.error.date' };
  return { value: { paid_on, paid_cents } };
}
