// Bolletta più cara del solito: ogni giorno, per le bollette arrivate negli ultimi giorni (a mano, da
// un documento, dalla posta, da un estratto conto), un avviso «bill_high» con il confronto
// (lib/bill-anomaly.mjs). Una volta sola per bolletta (user_alerts è unico per persona, tipo, voce e
// data); nelle case lo ricevono tutti i membri, come gli altri avvisi della casa.
import { highBill } from './bill-anomaly.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { translate, normalizeLanguage, formatDate, formatMoney } from './i18n.mjs';

const DAY = 86400000;
export const BILL_HIGH = Object.freeze({ newDays: 3, historyDays: 470 });
const COLUMNS = 'id,user_id,home_id,utility_id,title,supplier,category,amount,due_date,paid_at,period_start,period_end,is_estimate,created_at';

export function billHighCopy({ title, amount, paid = false, percent, reference }, language = 'it') {
  const lang = normalizeLanguage(language);
  if (typeof title !== 'string' || !reference || !Number.isFinite(Number(percent))) throw new TypeError('Invalid bill alert');
  const detail = reference.kind === 'yearAgo'
    ? translate(lang, 'bill.high.yearAgo', { percent, date: formatDate(reference.due_date, lang, { month: 'long', year: 'numeric' }) })
    : translate(lang, 'bill.high.recent', { percent, count: reference.count });
  return { title: translate(lang, 'server.billHigh.title', { title }), body: translate(lang, paid ? 'server.billHigh.bodyPaid' : 'server.billHigh.body', { amount: formatMoney(Number(amount), lang), detail }) };
}

export async function processBillHighAlerts(admin, today, counts, options = {}) {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - BILL_HIGH.newDays * DAY).toISOString();
  let fresh;
  try { fresh = await readAll(admin, 'bills', COLUMNS, q => q.gte('created_at', since).eq('is_estimate', false).order('id')); }
  catch (error) { counts.errors.push(`Bollette care: ${String(error?.message || error).slice(0, 110)}`); return; }
  const spaces = new Map();
  for (const bill of fresh) {
    if (!(Number(bill.amount) > 0) || !bill.due_date) continue;
    const key = bill.home_id ? `h:${bill.home_id}` : `u:${bill.user_id}`;
    if (!spaces.has(key)) spaces.set(key, []);
    spaces.get(key).push(bill);
  }
  const entries = [];
  for (const [key, bills] of spaces) {
    const from = new Date(Date.parse(`${bills.map(b => b.due_date).sort()[0]}T00:00:00Z`) - BILL_HIGH.historyDays * DAY).toISOString().slice(0, 10);
    let history;
    try {
      history = await readAll(admin, 'bills', COLUMNS, q => (key.startsWith('h:') ? q.eq('home_id', key.slice(2)) : q.eq('user_id', key.slice(2)).is('home_id', null)).gte('due_date', from).order('id'));
    } catch (error) { counts.errors.push(`Bollette care (storico): ${String(error?.message || error).slice(0, 110)}`); continue; }
    for (const bill of bills) {
      const found = highBill(bill, history);
      if (!found) continue;
      entries.push({ item: { user_id: bill.user_id, home_id: bill.home_id || null },
        event: { kind: 'bill_high', reference_id: bill.id, event_date: bill.due_date },
        copy: language => billHighCopy({ title: bill.title || bill.supplier || '', amount: bill.amount, paid: Boolean(bill.paid_at), ...found }, language) });
    }
  }
  counts.bill_high_matches = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'bollette care', ...options });
}
