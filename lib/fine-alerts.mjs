// Avvisi delle multe (lib/fines.mjs), nel lavoro giornaliero: lo sconto che finisce, l'ultimo giorno per pagare e per dire chi
// guidava.
import { pendingFines } from './fines.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { formatDate, formatMoney, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const WHAT = new Set(['reduced', 'pay', 'driver']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { authority, vehicle, what, date, days, cents }.
export function fineAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), authority = clean(source?.authority, 80), vehicle = clean(source?.vehicle, 60), days = Number(source?.days), what = source?.what;
  if (!authority || !WHAT.has(what) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid fine alert');
  return { title: translate(lang, `server.fine.${what}`, { what: authority }),
    body: [source.cents > 0 && formatMoney(source.cents / 100, lang), translate(lang, days === 0 ? 'server.fine.today' : days === 1 ? 'server.fine.tomorrow' : 'server.fine.on', { date: formatDate(source.date, lang) }), vehicle].filter(Boolean).join(' · ') };
}

export async function processFineAlerts(admin, today, counts, options = {}) {
  let due;
  try { due = pendingFines(await readAll(admin, 'home_fines', 'id,user_id,home_id,authority,vehicle,happened_on,received_on,full_cents,reduced_cents,reduced_by,pay_by,driver_by,driver_sent_on,appeal,appeal_result,paid_on,paid_cents,remind', q => q.eq('remind', true).or(`and(paid_on.is.null,pay_by.gte.${today}),and(driver_sent_on.is.null,driver_by.gte.${today})`).order('id')), today); }
  catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Multe: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.fine_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ fine: f, what, date, cents, days, event_date }) => ({ item: { user_id: f.user_id, home_id: f.home_id || null },
    event: { kind: 'fine', reference_id: f.id, event_date }, copy: language => fineAlertCopy({ authority: f.authority, vehicle: f.vehicle, what, date, days, cents }, language) })), counts, { today, label: 'multe', ...options });
}
