// Assicurazioni e sinistri (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v112). Funzioni pure per
// app/Policies.jsx, per l'Agenda, la Home, le uscite previste (lib/planned-costs.mjs) e gli avvisi (lib/policy-alerts.mjs).
// Regole italiane usate, controllate il 27 dicembre 2026:
// - un sinistro si comunica alla compagnia entro tre giorni (codice civile, art. 1913); la polizza può dare più tempo;
// - l'RC auto non si rinnova da sola e copre ancora per 15 giorni dopo la scadenza (guida IVASS sull'RC auto).
import { addDaysISO, alertDate, daysInMonth } from './dates.mjs';

export const POLICY_KINDS = Object.freeze(['car', 'home', 'health', 'accident', 'life', 'liability', 'travel', 'pet', 'other']);
export const PAY_MONTHS = Object.freeze([12, 6, 3, 1]);
export const POLICY_NOTICE = Object.freeze([0, 15, 30, 60, 90]);
export const POLICY_REMIND = Object.freeze([7, 15, 30, 45, 60]);
export const CLAIM_STATUS = Object.freeze(['todo', 'reported', 'survey', 'paid', 'refused']);
export const POLICY_LIMITS = Object.freeze({ perSpace: 60, claims: 200, name: 80, company: 80, number: 60, covered: 500, contact: 80, phone: 40, email: 120, notes: 500, what: 120, step: 160, claimContact: 120, maxLimit: 100000000000, maxCents: 1000000000, maxPremium: 100000000, reportDays: 3, graceDays: 15 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return !text ? null : Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
const addMonths = (iso, k) => { const [y, m, d] = iso.split('-').map(Number), i = y * 12 + m - 1 + k, year = Math.floor(i / 12), month = (i % 12) + 1; return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, month))).padStart(2, '0')}`; };
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
export const yearlyPremium = p => Math.round(Number(p.premium_cents) * 12 / (Number(p.pay_months) || 12));
export const claimOpen = c => !['paid', 'refused'].includes(c.status);

// La prossima scadenza: una polizza che si rinnova da sola riparte di anno in anno.
export function nextExpiry(p, today) {
  if (!p.auto_renew || p.expires_on >= today) return p.expires_on;
  let k = Math.max(1, Number(today.slice(0, 4)) - Number(p.expires_on.slice(0, 4))); while (addMonths(p.expires_on, k * 12) < today) k++;
  return addMonths(p.expires_on, k * 12);
}
// { state, expires, days, deadline, covered }: state «ended», «expired», «grace» (RC auto: ancora coperta fino a covered),
// «soon» (entro trenta giorni dalla scadenza o dall'ultimo giorno per disdire), «ok». deadline: ultimo giorno per disdire.
export function policyState(p, today) {
  if (p.ended_on) return { state: 'ended', expires: p.expires_on, days: null, deadline: null, covered: null };
  const expires = nextExpiry(p, today), days = daysTo(today, expires), deadline = p.auto_renew && Number(p.notice_days) > 0 ? addDaysISO(expires, -Number(p.notice_days)) : null;
  if (days < 0) { const covered = p.kind === 'car' ? addDaysISO(expires, POLICY_LIMITS.graceDays) : null; return { state: covered && covered >= today ? 'grace' : 'expired', expires, days, deadline: null, covered }; }
  const until = deadline && deadline >= today ? deadline : expires;
  return { state: daysTo(today, until) <= 30 && !(p.auto_renew && deadline && deadline < today) ? 'soon' : 'ok', expires, days, deadline, covered: null };
}
// Le polizze attive dalla prima che scade, quelle chiuse, e quanto costano in un anno.
export function policySummary(rows = [], today) {
  const active = rows.filter(p => !p.ended_on).map(policy => ({ policy, now: policyState(policy, today) })).sort((a, b) => a.now.expires.localeCompare(b.now.expires) || a.policy.name.localeCompare(b.policy.name));
  return { active, ended: rows.filter(p => p.ended_on).sort((a, b) => b.ended_on.localeCompare(a.ended_on) || a.name.localeCompare(b.name)), yearly: active.reduce((s, x) => s + yearlyPremium(x.policy), 0) };
}
// Il giorno entro cui avvisare la compagnia, e se è già passato.
export function claimState(c, today) {
  const reportBy = addDaysISO(c.happened_on, POLICY_LIMITS.reportDays), open = claimOpen(c);
  return { open, reportBy, late: c.status === 'todo' && reportBy < today, waiting: open ? daysTo(c.reported_on || c.happened_on, today) : null };
}

// Pagamenti del premio dal giorno from al giorno to, contati all'indietro e in avanti dalla scadenza. Prima di quando la
// polizza è stata segnata non si sa niente; dopo la chiusura non si paga più.
export function policyCharges(policies = [], from, to) {
  const out = [];
  for (const p of policies) {
    const every = Number(p.pay_months) || 12, value = Number(p.premium_cents); if (!(value > 0) || !valid(p.expires_on)) continue;
    const known = [p.created_at ? p.created_at.slice(0, 10) : p.expires_on, p.expires_on].sort()[0], start = [from, known].sort()[1];
    const gap = (Number(start.slice(0, 4)) - Number(p.expires_on.slice(0, 4))) * 12 + Number(start.slice(5, 7)) - Number(p.expires_on.slice(5, 7));
    for (let k = Math.floor(gap / every) - 1, n = 0; n < 400; k++, n++) {
      const date = addMonths(p.expires_on, k * every); if (date > to) break;
      if (date < start || (p.ended_on && date >= p.ended_on)) continue;
      out.push({ id: p.id, label: p.name, names: [p.name, p.company].filter(Boolean), insurance: true, date, cents: Number(p.premium_changed_on && date < p.premium_changed_on && p.old_premium_cents !== null && p.old_premium_cents !== undefined ? p.old_premium_cents : value) });
    }
  }
  return out.filter(x => x.cents > 0).sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

// Agenda: scadenza (o rinnovo) e ultimo giorno per disdire; dei sinistri aperti la denuncia e il prossimo passo.
export function policyEvents(policies = [], claims = [], from, to, today) {
  const out = [], active = new Map(policies.filter(p => !p.ended_on).map(p => [p.id, p]));
  for (const p of active.values()) {
    const now = policyState(p, today);
    out.push({ id: p.id, date: now.expires, title: p.name, detail: p.company || '', sub: p.auto_renew ? 'renews' : 'expires', open: now.state === 'grace' || now.state === 'expired' });
    if (now.deadline) out.push({ id: `${p.id}-notice`, date: now.deadline, title: p.name, detail: p.company || '', sub: 'notice', open: false });
  }
  for (const c of claims.filter(claimOpen)) {
    const p = active.get(c.policy_id); if (!p) continue;
    if (c.status === 'todo') out.push({ id: `claim-${c.id}`, date: claimState(c, today).reportBy, title: c.what, detail: p.company || p.name, sub: 'report', open: true });
    if (valid(c.next_on)) out.push({ id: `claim-${c.id}-step`, date: c.next_on, title: c.next_step || c.what, detail: c.next_step ? c.what : p.name, sub: 'step', open: true });
  }
  return out.filter(e => (e.date >= from && e.date <= to) || e.open);
}

// Avvisi: prima della scadenza o dell'ultimo giorno per disdire (nei giorni scelti e il giorno prima); il giorno dopo la
// scadenza dell'RC auto, che copre ancora per poco; la denuncia di un sinistro finché c'è tempo; il prossimo passo.
export function pendingPolicies(policies = [], claims = [], today) {
  const out = [], byId = new Map(policies.map(p => [p.id, p]));
  for (const p of policies) {
    const remind = Number(p.remind_days); if (p.ended_on || !remind) continue;
    const now = policyState(p, today);
    if (now.state === 'grace') { if (now.days === -1) out.push({ policy: p, what: 'grace', date: now.covered, event_date: today, days: POLICY_LIMITS.graceDays - 1 }); continue; }
    if (now.state === 'expired') continue;
    let { deadline, expires } = now; if (deadline && deadline < today) { expires = addMonths(expires, 12); deadline = addDaysISO(expires, -Number(p.notice_days)); }
    const target = deadline || expires, event_date = alertDate(target, remind, today);
    if (event_date) out.push({ policy: p, what: deadline ? 'notice' : p.auto_renew ? 'renews' : 'expires', date: target, expires, event_date, days: daysTo(today, target) });
  }
  for (const c of claims.filter(claimOpen)) {
    const p = byId.get(c.policy_id); if (!p || p.ended_on) continue;
    const { reportBy } = claimState(c, today);
    if (c.status === 'todo' && reportBy >= today) out.push({ policy: p, claim: c, what: 'report', date: reportBy, event_date: reportBy, days: daysTo(today, reportBy) });
    if (valid(c.next_on)) { const event_date = alertDate(c.next_on, 1, today); if (event_date && !(c.status === 'todo' && event_date === reportBy)) out.push({ policy: p, claim: c, what: 'step', date: c.next_on, event_date, days: daysTo(today, c.next_on) }); }
  }
  return out;
}

// La polizza rinnovata per un altro anno, da confermare: la data nuova e il premio di adesso.
export const renewal = (p, today) => { let next = addMonths(p.expires_on, 12); while (next < today) next = addMonths(next, 12); return { expires_on: next, premium: Number(p.premium_cents) / 100 }; };

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizePolicy(form = {}) {
  const L = POLICY_LIMITS, name = clean(form.name, L.name), premium = cents(form.premium) ?? 0, limit = cents(form.limit), deductible = cents(form.deductible), claim_phone = clean(form.claim_phone, L.phone), claim_email = clean(form.claim_email, L.email), notes = clean(form.notes, L.notes);
  if (!name) return { error: 'policy.error.name' };
  if (!(premium >= 0 && premium <= L.maxPremium) || (limit !== null && !(limit >= 0 && limit <= L.maxLimit)) || (deductible !== null && !(deductible >= 0 && deductible <= L.maxCents))) return { error: 'policy.error.amount' };
  if (!valid(form.expires_on)) return { error: 'policy.error.date' };
  if (claim_phone && !/^[+\d][\d\s./()-]{2,}$/.test(claim_phone)) return { error: 'policy.error.phone' };
  if (claim_email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(claim_email)) return { error: 'policy.error.email' };
  const kind = POLICY_KINDS.includes(form.kind) ? form.kind : 'other', auto_renew = kind !== 'car' && form.auto_renew === true, notice = Number(form.notice_days), remind = Number(form.remind_days);
  return { value: { name, kind, company: clean(form.company, L.company), number: clean(form.number, L.number), covered: clean(form.covered, L.covered), limit_cents: limit, deductible_cents: deductible, premium_cents: premium, pay_months: PAY_MONTHS.includes(Number(form.pay_months)) ? Number(form.pay_months) : 12, expires_on: form.expires_on, auto_renew,
    notice_days: auto_renew && Number.isInteger(notice) && notice >= 0 && notice <= 180 ? notice : 0, remind_days: Number.isInteger(remind) && remind >= 1 && remind <= 90 ? remind : null, contact: clean(form.contact, L.contact), claim_phone, claim_email, notes } };
}
export function normalizeClaim(form = {}, { today } = {}) {
  const L = POLICY_LIMITS, what = clean(form.what, L.what), status = CLAIM_STATUS.includes(form.status) ? form.status : 'todo', reported_on = status === 'todo' ? null : form.reported_on || null, next_on = form.next_on || null, asked = cents(form.asked), paid = status === 'paid' ? cents(form.paid) : null, closed = !['paid', 'refused'].includes(status);
  if (!what) return { error: 'policy.error.what' };
  if (!valid(form.happened_on) || form.happened_on > today || (reported_on && (!valid(reported_on) || reported_on > today)) || (next_on && !valid(next_on))) return { error: 'policy.error.date' };
  if (reported_on && reported_on < form.happened_on) return { error: 'policy.error.reported' };
  if ([asked, paid].some(v => v !== null && !(v >= 0 && v <= L.maxCents))) return { error: 'policy.error.amount' };
  return { value: { what, happened_on: form.happened_on, status, reported_on, number: clean(form.number, L.number), next_step: closed ? clean(form.next_step, L.step) : '', next_on: closed ? next_on : null, asked_cents: asked, paid_cents: paid, closed_on: closed ? null : form.closed_on && valid(form.closed_on) && form.closed_on <= today ? form.closed_on : today, contact: clean(form.contact, L.claimContact), notes: clean(form.notes, L.notes) } };
}
