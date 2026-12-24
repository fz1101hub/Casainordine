// Avvisi di prestiti e chiavi (lib/loans.mjs), nel lavoro giornaliero: il giorno in cui una cosa deve tornare
// (il giorno prima se è da restituire), poi una volta a settimana per un mese finché non è segnata come tornata.
import { pendingLoans } from './loans.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { kind, title, person, due_on, when } con when «today», «tomorrow» o «late».
export function loanAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 80), person = clean(source?.person, 60);
  if (!what || !person || !['lent', 'borrowed', 'key'].includes(source?.kind) || !['today', 'tomorrow', 'late'].includes(source?.when)) throw new TypeError('Invalid loan alert');
  const back = source.kind === 'borrowed' ? 'give' : 'get';
  return { title: translate(lang, `server.loan.${back}.${source.when}`, { what }),
    body: [translate(lang, `server.loan.${source.kind}`, { person }), source.when === 'late' ? translate(lang, 'server.loan.since', { date: formatDate(source.due_on, lang) }) : ''].filter(Boolean).join(' · ') };
}

export async function processLoanAlerts(admin, today, counts, options = {}) {
  let list;
  try {
    list = await readAll(admin, 'home_loans', 'id,user_id,home_id,kind,title,person,due_on,remind,returned_on',
      q => q.is('returned_on', null).eq('remind', true).gte('due_on', addDaysISO(today, -35)).lte('due_on', addDaysISO(today, 1)).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Prestiti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = pendingLoans(list, today).map(({ loan, event_date, when }) => ({ item: { user_id: loan.user_id, home_id: loan.home_id || null },
    event: { kind: 'loan', reference_id: loan.id, event_date }, copy: language => loanAlertCopy({ ...loan, when }, language) }));
  counts.loan_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'prestiti', ...options });
}
