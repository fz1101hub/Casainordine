// Stime vecchie da sistemare (scelta dell'utente del 2 dicembre 2026). Le stime automatiche delle utenze
// ricorrenti (source 'recurring', is_estimate) con la scadenza passata da più di STALE.graceDays giorni e
// mai pagate restano tra le bollette «in ritardo» e nel «da pagare», anche quando la bolletta vera è già
// arrivata o è stata pagata in altro modo. Qui si trovano, con la bolletta vera che le sostituisce se c'è
// (lib/bill-duplicates.mjs: stessa utenza o stesso fornitore e servizio, finestra secondo la frequenza).
// Niente si toglie da solo: decide chi usa l'app (togli, pagata, sostituisci).
import { addDaysISO } from './dates.mjs';
import { replacesEstimate } from './bill-duplicates.mjs';

export const STALE = Object.freeze({ graceDays: 7 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const days = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// [{ estimate, late: giorni di ritardo, replacement: bolletta vera o null }], dalla più vecchia.
export function staleEstimates(bills, { today, frequencies } = {}) {
  if (!ISO.test(String(today || ''))) throw new TypeError('Invalid date');
  const limit = addDaysISO(today, -STALE.graceDays), list = bills || [];
  return list
    .filter(b => b && b.is_estimate && !b.paid_at && ISO.test(String(b.due_date || '')) && b.due_date < limit)
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || String(a.id).localeCompare(String(b.id)))
    .map(estimate => {
      let replacement = null;
      for (const bill of list) {
        if (!replacesEstimate(bill, estimate, { frequencies })) continue;
        if (!replacement || Math.abs(days(bill.due_date, estimate.due_date)) < Math.abs(days(replacement.due_date, estimate.due_date))) replacement = bill;
      }
      return { estimate, late: days(estimate.due_date, today), replacement };
    });
}

// Somma delle stime (in centesimi, per non sommare decimali) e quante hanno già la bolletta vera.
export function staleSummary(rows) {
  const cents = rows.reduce((sum, r) => sum + Math.round(Number(r.estimate.amount || 0) * 100), 0);
  return { count: rows.length, amount: cents / 100, replaced: rows.filter(r => r.replacement).length };
}
