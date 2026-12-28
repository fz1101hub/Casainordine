// Avvisi dei bonus (lib/benefits.mjs), nel lavoro giornaliero: la domanda da fare e il rinnovo, due settimane prima e il giorno prima.
import { pendingBenefits } from './benefits.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { formatDate, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']), WHAT = new Set(['ask', 'renew']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// source: { title, who, what, date, days }.
export function benefitAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), title = clean(source?.title, 80), days = Number(source?.days); if (!title || !WHAT.has(source?.what) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid benefit alert');
  return { title: translate(lang, `server.benefit.${source.what}`, { what: title }), body: [translate(lang, days === 0 ? 'server.benefit.today' : days === 1 ? 'server.benefit.tomorrow' : 'server.benefit.on', { date: formatDate(source.date, lang) }), clean(source.who, 60)].filter(Boolean).join(' · ') };
}
export async function processBenefitAlerts(admin, today, counts, options = {}) {
  let due; try { due = pendingBenefits(await readAll(admin, 'home_benefits', 'id,user_id,home_id,title,who,status,next_on,remind', q => q.eq('remind', true).in('status', ['todo', 'active']).gte('next_on', today).order('id')), today); }
  catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Bonus: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.benefit_alerts = due.length; if (due.length) await deliverAlerts(admin, due.map(({ benefit: b, what, days, event_date }) => ({ item: { user_id: b.user_id, home_id: b.home_id || null }, event: { kind: 'benefit', reference_id: b.id, event_date }, copy: language => benefitAlertCopy({ title: b.title, who: b.who, what, date: b.next_on, days }, language) })), counts, { today, label: 'bonus', ...options });
}
