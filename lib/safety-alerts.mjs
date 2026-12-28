// Avvisi del piano per le emergenze (lib/safety.mjs), nel lavoro giornaliero: quello che scade nel kit e il controllo ogni sei mesi.
import { pendingKit } from './safety.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { formatDate, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// source: { what: 'expires' | 'check', names, date, days }.
export function kitAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language); if (source?.what === 'check') return { title: translate(lang, 'server.kit.check'), body: translate(lang, 'server.kit.checkBody') };
  const names = clean(source?.names, 90), days = Number(source?.days); if (source?.what !== 'expires' || !names || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid kit alert');
  return { title: translate(lang, 'server.kit.expires', { what: names }), body: translate(lang, days === 0 ? 'server.kit.today' : days === 1 ? 'server.kit.tomorrow' : 'server.kit.on', { date: formatDate(source.date, lang) }) };
}
export async function processKitAlerts(admin, today, counts, options = {}) {
  let due; try { const plans = await readAll(admin, 'home_safety_plans', 'id,user_id,home_id,checked_on,remind', q => q.eq('remind', true).not('checked_on', 'is', null).order('id')), items = await readAll(admin, 'home_safety_items', 'id,user_id,home_id,name,place,expires_on,ready,remind', q => q.eq('remind', true).eq('ready', true).gte('expires_on', today).order('id')); due = pendingKit(plans, items, today); }
  catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Kit: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.kit_alerts = due.length; if (due.length) await deliverAlerts(admin, due.map(({ user_id, home_id, ref, event_date, ...source }) => ({ item: { user_id, home_id }, event: { kind: 'kit', reference_id: ref, event_date }, copy: language => kitAlertCopy(source, language) })), counts, { today, label: 'kit', ...options });
}
