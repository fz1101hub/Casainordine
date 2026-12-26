// Avvisi degli acquisti (lib/purchases.mjs), nel lavoro giornaliero: fine del reso (tre giorni e un giorno prima),
// pacchi e rimborsi in ritardo.
import { pendingPurchases, refundOf } from './purchases.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { translate, normalizeLanguage, formatDate, formatMoney } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { title, shop, what, days, date, cents } con what «return», «arrival» o «refund».
export function purchaseAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 80), shop = clean(source?.shop, 60), days = Number(source?.days);
  if (!what || !['return', 'arrival', 'refund'].includes(source?.what) || !Number.isInteger(days)) throw new TypeError('Invalid purchase alert');
  const date = formatDate(source.date, lang), money = Number(source.cents) > 0 ? formatMoney(source.cents / 100, lang) : '';
  if (source.what === 'return') return { title: translate(lang, `server.purchase.return.${days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon'}`, { what, date }),
    body: [translate(lang, 'server.purchase.returnBody'), shop, money].filter(Boolean).join(' · ') };
  return { title: translate(lang, `server.purchase.${source.what}`, { what }), body: [translate(lang, 'server.purchase.expected', { date }), shop, money].filter(Boolean).join(' · ') };
}

export async function processPurchaseAlerts(admin, today, counts, options = {}) {
  let list;
  try {
    list = await readAll(admin, 'home_purchases', 'id,user_id,home_id,title,shop,amount_cents,arrives_on,arrived_on,return_by,returned_on,refund_cents,refund_by,refunded_on,kept_on,remind',
      q => q.is('refunded_on', null).is('kept_on', null).eq('remind', true).or(`arrived_on.is.null,return_by.gte.${today},returned_on.not.is.null`).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Acquisti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = pendingPurchases(list, today).map(({ purchase: p, what, event_date, days }) => ({ item: { user_id: p.user_id, home_id: p.home_id || null },
    event: { kind: 'purchase', reference_id: p.id, event_date }, copy: language => purchaseAlertCopy({ title: p.title, shop: p.shop, what, days,
      date: what === 'return' ? p.return_by : what === 'refund' ? p.refund_by : p.arrives_on, cents: what === 'refund' ? refundOf(p) : null }, language) }));
  counts.purchase_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'acquisti', ...options });
}
