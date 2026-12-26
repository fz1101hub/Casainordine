// Avvisi degli abbonamenti (lib/subscriptions.mjs), nel lavoro giornaliero: fine della prova gratuita e rinnovo, contati
// dall'ultimo giorno utile per disdire.
import { pendingSubscriptions } from './subscriptions.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { translate, normalizeLanguage, formatDate, formatMoney } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { name, what, date, deadline, days, price_cents } con what «trial» o «renewal»; days: quanto manca all'ultimo giorno per disdire.
export function subscriptionAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.name, 80), days = Number(source?.days);
  if (!what || !['trial', 'renewal'].includes(source?.what) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid subscription alert');
  const amount = Number(source.price_cents) > 0 ? formatMoney(source.price_cents / 100, lang) : '';
  return { title: translate(lang, `server.subscription.${source.what}`, { what, date: formatDate(source.date, lang) }),
    body: [amount && translate(lang, 'server.subscription.cost', { amount }), translate(lang, `server.subscription.${days === 0 ? 'lastDay' : days === 1 ? 'tomorrow' : 'until'}`, { date: formatDate(source.deadline, lang) })].filter(Boolean).join(' · ') };
}

export async function processSubscriptionAlerts(admin, today, counts, options = {}) {
  let due;
  try {
    due = pendingSubscriptions(await readAll(admin, 'home_subscriptions', 'id,user_id,home_id,name,price_cents,every_months,renews_on,trial_until,notice_days,remind_days,cancelled_on',
      q => q.is('cancelled_on', null).or(`remind_days.not.is.null,trial_until.gte.${today}`).order('id')), today);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Abbonamenti: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.subscription_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ subscription: s, what, date, deadline, days, event_date }) => ({ item: { user_id: s.user_id, home_id: s.home_id || null },
    event: { kind: 'subscription', reference_id: s.id, event_date }, copy: language => subscriptionAlertCopy({ name: s.name, price_cents: s.price_cents, what, date, deadline, days }, language) })), counts, { today, label: 'abbonamenti', ...options });
}
