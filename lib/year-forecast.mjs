// Previsione dell'anno prossimo nel Resoconto (scelta dell'utente del 1° dicembre 2026, sera): mese per
// mese, con la stessa previsione delle uscite della Home (lib/spending-forecast.mjs): bollette già
// registrate, utenze ricorrenti, stime dallo storico per le bollette che tornano, rate in calendario, mutuo e abbonamenti.
// Non sa niente di spese impreviste, salute, animali e lavori: per questo il confronto è con le
// bollette e le rate dell'anno in corso, non con tutte le uscite.
import { spendingForecast, FORECAST_PARTS } from './spending-forecast.mjs';
import { change } from './year-report.mjs';

const monthNumber = iso => Number(String(iso).slice(5, 7));

export function nextYearForecast({ bills = [], utilities = [], plans = [], installments = [], mortgages = [], mortgageExtras = [], subscriptions = [], policies = [], today }) {
  const year = Number(String(today).slice(0, 4)) + 1;
  // Dal mese in corso a dicembre dell'anno prossimo (al massimo 24 mesi: a gennaio sono proprio 24).
  const months = 12 - monthNumber(today) + 1 + 12;
  const forecast = spendingForecast({ bills, utilities, plans, installments, mortgages, mortgageExtras, subscriptions, policies, months, today });
  const rows = forecast.months.filter(m => m.month.startsWith(`${year}-`));
  const parts = Object.fromEntries(FORECAST_PARTS.map(p => [p, rows.reduce((s, m) => s + m[p], 0)]));
  const total = rows.reduce((s, m) => s + m.total, 0);
  const peak = rows.reduce((best, m) => (m.total > (best?.total || 0) ? m : best), null);
  return { year, months: rows.map(m => ({ month: m.month, cents: m.total })), parts, total, peak: peak ? { month: peak.month, cents: peak.total } : null, unknown: rows.reduce((s, m) => s + m.unknown, 0) };
}

// Bollette e rate (anche del mutuo) dell'anno, dal resoconto, da confrontare con la previsione. Gli abbonamenti restano
// fuori dal confronto: dell'anno in corso si conoscono solo da quando sono stati segnati.
export function comparableSpending(report) {
  return (report?.areas || []).filter(a => ['bills', 'installments', 'mortgages'].includes(a.area)).reduce((s, a) => s + a.cents, 0);
}
export const forecastChange = (forecast, report) => change(forecast.total - (forecast.parts?.subscriptions || 0), comparableSpending(report));
