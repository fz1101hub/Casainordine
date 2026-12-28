// Avvisi dei figli con due case (lib/custody-deals.mjs), nel lavoro giornaliero: domani si cambia casa, una proposta da guardare,
// l'assegno, le spese da concordare e da rimborsare.
import { withPeriods } from './custody.mjs';
import { pendingCustody } from './custody-deals.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { formatDate, formatMoney, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const WHAT = new Set(['swap', 'clash', 'request', 'pay', 'missing', 'costAsk', 'noReply', 'refund', 'refundLate', 'saidYes', 'saidNo', 'costYes', 'costNo', 'costNew', 'note']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: quello che restituisce pendingCustody.
export function custodyAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), t = (key, params) => translate(lang, `server.custody.${key}`, params), children = clean(source?.children, 80), home = clean(source?.home, 40), what = source?.what;
  if (!children || !home || !WHAT.has(what)) throw new TypeError('Invalid custody alert');
  const day = source.date ? formatDate(source.date, lang) : '', amount = source.cents > 0 ? formatMoney(source.cents / 100, lang) : '', body = {
    swap: [clean(source.time, 5), source.bring && t('bring', { what: clean(source.bring, 140) })], clash: [day, t('clashBody', { home })], request: [t('requestBody', { date: day })], pay: [amount, t('by', { date: day })], missing: [amount, t('expected', { date: day })],
    costAsk: [clean(source.title, 80), amount, t('replyBy', { date: day })], noReply: [clean(source.title, 80), amount], refund: [clean(source.title, 80), t('by', { date: day })], refundLate: [clean(source.title, 80), t('expected', { date: day })],
    saidYes: [t('nightOf', { date: day })], saidNo: [t('nightOf', { date: day }), clean(source.title, 120)], costYes: [clean(source.title, 80)], costNo: [clean(source.title, 80)], costNew: [clean(source.title, 80), amount], note: [t('noteBody')] }[what];
  return { title: t(what, { children, home, who: clean(source.who, 40) }), body: body.filter(Boolean).join(' · ') || children };
}

// only: un solo calendario, subito dopo quello che l'altro genitore ha scritto dalla sua pagina.
export async function processCustodyAlerts(admin, today, counts, { only, ...deliver } = {}) {
  let due;
  try {
    const plans = await readAll(admin, 'home_custody', 'id,user_id,home_id,children,home_a,home_b,starts_on,ends_on,nights,swap_time,swap_place,share_a,here,parent_a,parent_b,swap_school,rides,reply_days,refund_days', q => (only ? q.eq('id', only) : q).or(`ends_on.is.null,ends_on.gte.${today}`).order('id')); if (!plans.length) { counts.custody_alerts = 0; return; }
    const ids = plans.map(p => p.id), read = (table, columns, refine = q => q) => readIn(admin, table, columns, 'custody_id', ids, q => refine(q).order('id'));
    const [periods, custodyDays, custodyItems, custodyRequests, custodyCosts, custodySupports, custodyPayments, custodyLog] = await Promise.all([read('home_custody_periods', '*'), read('home_custody_days', 'id,custody_id,on_date,place', q => q.gte('on_date', addDaysISO(today, -1)).lte('on_date', addDaysISO(today, 60))), read('home_custody_items', 'id,custody_id,title,follows,place', q => q.eq('follows', true)),
      read('home_custody_requests', 'id,custody_id,asked_by,from_on,to_on,place,back_from,back_to,state,created_at,answer,answered_on,by_link', q => q.or(`state.eq.open,answered_on.gte.${addDaysISO(today, -3)}`)), read('home_custody_costs', 'id,custody_id,title,amount_cents,on_date,paid_by,share_a,settled_on,planned,agreed,asked_on,sent_on,answered_on,by_link', q => q.is('settled_on', null)), read('home_custody_support', 'id,custody_id,payer,amount_cents,due_day,starts_on,ends_on'), read('home_custody_payments', 'id,custody_id,month,amount_cents', q => q.gte('month', addDaysISO(`${today.slice(0, 7)}-01`, -62))), read('home_custody_log', 'id,custody_id,author,created_at', q => q.gte('created_at', `${addDaysISO(today, -3)}T00:00:00Z`))]);
    // Le notti scoperte si guardano una volta al giorno, non a ogni risposta arrivata dal link.
    const shifts = only ? [] : await readAll(admin, 'home_shifts', 'id,user_id,home_id,who,starts_on,ends_on,slots,margin_minutes,roster', q => q.order('id')).catch(e => { if (MISSING.has(e?.code)) return []; throw e; }), shiftDays = shifts.length ? await readIn(admin, 'home_shift_days', 'id,shift_id,on_date,slot,kind', 'shift_id', shifts.map(s => s.id), q => q.gte('on_date', addDaysISO(today, 6)).lte('on_date', addDaysISO(today, 9)).order('id')) : [];
    const covers = shifts.length ? await readAll(admin, 'home_covers', 'id,user_id,home_id,on_date,starts_at,ends_at,state', q => q.eq('state', 'yes').gte('on_date', addDaysISO(today, 6)).lte('on_date', addDaysISO(today, 9)).order('id')).catch(e => { if (MISSING.has(e?.code)) return []; throw e; }) : [];
    due = pendingCustody({ shifts, shiftDays, covers, custody: withPeriods(plans, periods), custodyDays, custodyItems, custodyRequests, custodyCosts, custodySupports, custodyPayments, custodyLog }, today);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Figli con due case: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.custody_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ custody: c, ref, event_date, ...source }) => ({ item: { user_id: c.user_id, home_id: c.home_id || null }, event: { kind: 'custody', reference_id: ref, event_date }, copy: language => custodyAlertCopy(source, language) })), counts, { today, label: 'figli con due case', ...deliver });
}
