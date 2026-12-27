// Avvisi delle assicurazioni (lib/policies.mjs), nel lavoro giornaliero: scadenza, ultimo giorno per disdire, RC auto scaduta
// da un giorno, denuncia di un sinistro da fare e prossimo passo.
import { pendingPolicies } from './policies.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const WHAT = new Set(['expires', 'renews', 'notice', 'grace', 'report', 'step']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { name, what, date, days, expires, claim, step, phone }.
export function policyAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = source?.what, days = Number(source?.days), claim = what === 'report' || what === 'step', title = clean(claim ? source?.claim : source?.name, 80), day = value => formatDate(value, lang);
  if (!title || !WHAT.has(what) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid policy alert');
  const phone = clean(source.phone, 40), when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'on';
  return { title: translate(lang, `server.policy.${what}`, { what: title }),
    body: [what === 'step' && clean(source.step, 120), translate(lang, what === 'grace' ? 'server.policy.covered' : `server.policy.${when}`, { date: day(source.date) }), what === 'notice' && translate(lang, 'server.policy.then', { date: day(source.expires) }), claim && phone && translate(lang, 'server.policy.call', { phone })].filter(Boolean).join(' · ') };
}

export async function processPolicyAlerts(admin, today, counts, options = {}) {
  let due;
  try {
    const policies = await readAll(admin, 'home_policies', 'id,user_id,home_id,name,kind,expires_on,auto_renew,notice_days,remind_days,ended_on,claim_phone', q => q.is('ended_on', null).order('id'));
    const claims = policies.length ? await readIn(admin, 'home_claims', 'id,policy_id,what,happened_on,status,next_step,next_on,reported_on', 'policy_id', policies.map(p => p.id), q => q.in('status', ['todo', 'reported', 'survey']).order('id')) : [];
    due = pendingPolicies(policies, claims, today);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Assicurazioni: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.policy_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ policy: p, claim: c, what, date, expires, days, event_date }) => ({ item: { user_id: p.user_id, home_id: p.home_id || null },
    event: { kind: 'policy', reference_id: c ? c.id : p.id, event_date }, copy: language => policyAlertCopy({ name: p.name, claim: c?.what, step: c?.next_step, phone: p.claim_phone, what, date, expires, days }, language) })), counts, { today, label: 'assicurazioni', ...options });
}
