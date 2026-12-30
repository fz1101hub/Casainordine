// Avvisi delle scorte per scaldarsi (lib/heating.mjs), nel lavoro giornaliero: quando sta per finire, in tempo per
// riordinare.
import { pendingHeating } from './heating.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';
import { numberFormat } from './formats.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { name, unit, left, emptyOn, supplier }.
export function heatingAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.name, 80), left = Number(source?.left), supplier = clean(source?.supplier, 60);
  if (!what || !(left >= 0)) throw new TypeError('Invalid heating alert');
  const amount = `${numberFormat(lang, { maximumFractionDigits: 1 }).format(left)} ${translate(lang, `heating.${left === 1 ? 'unitOne' : 'unit'}.${source.unit}`)}`;
  return { title: translate(lang, left > 0 ? 'server.heating.soon' : 'server.heating.empty', { what }),
    body: [left > 0 ? translate(lang, 'server.heating.left', { amount }) : '', source.emptyOn && left > 0 ? translate(lang, 'server.heating.until', { date: formatDate(source.emptyOn, lang) }) : '', supplier ? translate(lang, 'server.heating.call', { supplier }) : ''].filter(Boolean).join(' · ') || translate(lang, 'server.heating.order') };
}

export async function processHeatingAlerts(admin, today, counts, options = {}) {
  let due;
  try {
    const stocks = await readAll(admin, 'home_heating_stocks', 'id,user_id,home_id,name,fuel,unit,low_level,supplier,remind', q => q.eq('remind', true).order('id'));
    due = pendingHeating(stocks, stocks.length ? await readIn(admin, 'home_heating_moves', 'id,stock_id,kind,on_date,quantity,total_cents,created_at', 'stock_id', stocks.map(s => s.id), q => q.order('id')) : [], today);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Scorte per scaldarsi: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.heating_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ stock: s, left, emptyOn, event_date }) => ({ item: { user_id: s.user_id, home_id: s.home_id || null },
    event: { kind: 'heating', reference_id: s.id, event_date }, copy: language => heatingAlertCopy({ ...s, left, emptyOn }, language) })), counts, { today, label: 'scorte per scaldarsi', ...options });
}
