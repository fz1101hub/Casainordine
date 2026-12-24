// Prestiti e chiavi (migrate_v90_prestiti_chiavi.sql): che cosa si è prestato o preso in prestito, a chi, da
// quando e quando deve tornare; chi ha una copia delle chiavi. Funzioni pure: le usano la parte in
// «Inventario, prestiti e chiavi» (app/Loans.jsx), l'Agenda e l'avviso (lib/loan-alerts.mjs).
import { addDaysISO } from './dates.mjs';

export const LOAN_KINDS = Object.freeze(['lent', 'borrowed', 'key']);
export const LOAN_LIMITS = Object.freeze({ perSpace: 300, title: 120, person: 80, contact: 80, notes: 500, copies: 20, soonDays: 7, weeksLate: 4 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const daysFrom = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// «closed» (tornato), «late» (doveva già tornare), «today», «soon» (entro una settimana) o «out».
export function loanState(loan, today) {
  if (loan?.returned_on) return 'closed';
  if (!valid(loan?.due_on)) return 'out';
  const days = daysFrom(today, loan.due_on);
  return days < 0 ? 'late' : days === 0 ? 'today' : days <= LOAN_LIMITS.soonDays ? 'soon' : 'out';
}
const RANK = { late: 0, today: 1, soon: 2, out: 3, closed: 4 };

// Voci aperte (prima quelle in ritardo, poi per data) e chiuse (le ultime tornate in alto) di un tipo o più.
export function loanGroups(loans = [], today, kinds = LOAN_KINDS) {
  const mine = loans.filter(l => kinds.includes(l.kind));
  const open = mine.filter(l => !l.returned_on).sort((a, b) => RANK[loanState(a, today)] - RANK[loanState(b, today)] || String(a.due_on || '9999').localeCompare(String(b.due_on || '9999'))
    || String(a.since_on || '').localeCompare(String(b.since_on || '')) || a.title.localeCompare(b.title));
  const closed = mine.filter(l => l.returned_on).sort((a, b) => b.returned_on.localeCompare(a.returned_on) || a.title.localeCompare(b.title));
  return { open, closed };
}
export const keysOut = (loans = []) => loans.filter(l => l.kind === 'key' && !l.returned_on).reduce((sum, l) => sum + (Number(l.copies) || 1), 0);

// Nell'Agenda: il giorno in cui deve tornare, finché non è tornato.
export function loanEvents(loans = [], from, to) {
  return loans.filter(l => !l.returned_on && valid(l.due_on) && l.due_on >= from && l.due_on <= to)
    .sort((a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title)).map(l => ({ id: l.id, date: l.due_on, kind: l.kind, title: l.title, person: l.person, loan: l }));
}

// Avvisi di oggi: il giorno prima per quello da restituire, il giorno previsto, poi una volta a settimana per
// quattro settimane. event_date è il giorno a cui l'avviso si riferisce: se un giro salta si recupera il
// giorno dopo, e non parte mai due volte.
export function pendingLoans(loans = [], today) {
  const out = [];
  for (const loan of loans) {
    if (loan.returned_on || !loan.remind || !valid(loan.due_on)) continue;
    const late = daysFrom(loan.due_on, today);
    if (late === -1 && loan.kind === 'borrowed') { out.push({ loan, event_date: today, when: 'tomorrow' }); continue; }
    const week = Math.floor(late / 7);
    if (late < 0 || week > LOAN_LIMITS.weeksLate) continue;
    out.push({ loan, event_date: addDaysISO(loan.due_on, week * 7), when: late === 0 ? 'today' : 'late' });
  }
  return out;
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeLoan(form = {}, { today } = {}) {
  const kind = LOAN_KINDS.includes(form.kind) ? form.kind : 'lent';
  const title = clean(form.title, LOAN_LIMITS.title), person = clean(form.person, LOAN_LIMITS.person);
  if (title.length < 2) return { error: kind === 'key' ? 'loans.error.keys' : 'loans.error.title' };
  if (!person) return { error: 'loans.error.person' };
  const since_on = form.since_on || null, due_on = form.due_on || null;
  if (since_on && (!valid(since_on) || since_on > today)) return { error: 'loans.error.since' };
  if (due_on && (!valid(due_on) || (since_on && due_on < since_on))) return { error: 'loans.error.due' };
  const copies = kind === 'key' ? Number(form.copies || 1) : 1;
  if (!Number.isInteger(copies) || copies < 1 || copies > LOAN_LIMITS.copies) return { error: 'loans.error.copies' };
  return { value: { kind, title, person, contact: clean(form.contact, LOAN_LIMITS.contact), copies, since_on, due_on, remind: form.remind !== false, notes: clean(form.notes, LOAN_LIMITS.notes) } };
}
