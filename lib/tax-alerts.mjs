// Scadenze fiscali di famiglia (lib/tax-calendar.mjs): ogni giorno, quando comincia il preavviso di
// una scadenza seguita e non ancora segnata come fatta, un avviso «tax» per chi l'ha scelta o per
// tutti i membri della casa. Una volta sola per scadenza (user_alerts è unico per persona, tipo,
// voce e data).
import { taxNotices } from './tax-calendar.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

// source: una scadenza ({key, year, date, days}) oppure più scadenze dello stesso giorno ({date, days,
// items:[{key, year}]}), che arrivano in un solo avviso.
export function taxAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language);
  const items = Array.isArray(source?.items) ? source.items : [source];
  if (!items.length || items.some(i => typeof i?.key !== 'string') || typeof source?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new TypeError('Invalid tax alert');
  const what = items.map(i => translate(lang, `taxes.cal.deadline.${i.key}`, { year: i.year }));
  const date = formatDate(source.date, lang), days = Math.max(0, Number(source.days) || 0);
  return { title: translate(lang, items.length > 1 ? 'server.tax.titleMany' : 'server.tax.title', { what: what.join(' · '), count: items.length }),
    body: [translate(lang, days === 0 ? 'server.tax.today' : 'server.tax.soon', { date, count: days }), ...items.map(i => translate(lang, `taxes.cal.hint.${i.key}`))].join(' ') };
}

export async function processTaxAlerts(admin, today, counts, options = {}) {
  let rows;
  try { rows = await readAll(admin, 'tax_calendar_settings', 'id,user_id,home_id,groups,remind_days,done', q => q.order('id')); }
  catch (error) { if (!MISSING_TABLE.has(error?.code)) counts.errors.push(`Scadenze fiscali: ${error?.message || error}`); return; }
  const entries = [];
  for (const row of rows) {
    // Un avviso per giorno di scadenza: l'avviso è unico per persona, voce (le impostazioni) e data, e
    // prima due scadenze dello stesso giorno (saldo Redditi e arretrati ISEE, il 30 giugno) ne
    // perdevano una. Ora arrivano insieme.
    const byDate = new Map();
    for (const n of taxNotices(row, today)) byDate.set(n.date, [...(byDate.get(n.date) || []), n]);
    for (const [date, notices] of byDate) entries.push({ item: { user_id: row.user_id, home_id: row.home_id },
      event: { kind: 'tax', reference_id: row.id, event_date: date },
      copy: language => taxAlertCopy({ date, days: notices[0].days, items: notices.map(n => ({ key: n.key, year: n.year })) }, language) });
  }
  counts.tax_matches = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'scadenze fiscali', ...options });
}
