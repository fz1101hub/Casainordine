import { addDaysISO, nextRecurringDue, daysInMonth } from './dates.mjs';

// Promemoria: tutte le bollette non pagate che scadono da oggi a REMINDER_DAYS giorni.
// Se il cron salta un giorno, o una bolletta arriva con meno anticipo, il promemoria parte lo
// stesso; la deduplica per bolletta evita di mandarlo più volte.
export const REMINDER_DAYS = 3;
export function reminderWindow(today, days = REMINDER_DAYS) {
  return { from: today, to: addDaysISO(today, days) };
}
export function daysUntil(today, due) {
  const diff = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  return Number.isFinite(diff) ? Math.max(0, diff) : 0;
}
// Utenze ricorrenti: prima data utile da oggi in poi, senza creare stime per il passato.
// Una data molto vecchia (per esempio 0026 invece di 2026) si porta prima vicino a oggi saltando anni
// interi; se dopo maxSteps passi la data è ancora nel passato si risponde null. Prima si rispondeva
// con quella data passata e il lavoro notturno creava 30 bollette stimate di decenni fa ogni giorno.
export function firstRecurringFrom(date, today, frequency, billingDay = null, maxSteps = 400) {
  let current = date, steps = 0;
  const yearsBehind = current && today ? Number(today.slice(0, 4)) - Number(current.slice(0, 4)) - 2 : 0;
  const yearly = { monthly: 12, bimonthly: 6, quarterly: 4, yearly: 1, biennial: 0.5 }[frequency];
  if (yearsBehind > 0 && yearly) {
    const jump = frequency === 'biennial' ? yearsBehind - (yearsBehind % 2) : yearsBehind;
    const [y, m, d] = current.split('-').map(Number);
    current = `${String(y + jump).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(y + jump, m))).padStart(2, '0')}`;
  }
  while (current && current < today && steps < maxSteps) {
    current = nextRecurringDue(current, frequency, billingDay);
    steps++;
  }
  return current && current >= today ? current : null;
}
