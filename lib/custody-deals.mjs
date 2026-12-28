// Figli con due case, accordi e soldi (scelta dell'utente del 28 dicembre 2026, giro 20; migrate_v124). Funzioni pure per
// app/CustodyDeals.jsx e app/CustodyMoney.jsx, per l'Agenda, per gli avvisi (lib/custody-alerts.mjs) e per la pagina dell'altro
// genitore. Il calendario è in lib/custody.mjs.
// - Una proposta sposta certe notti e, se si vuole, ne dà altre in cambio. Le notti cambiano solo con il sì.
// - Una spesa da concordare non entra nel conto finché non è fatta. I giorni per rispondere e per rimborsare li scrivono loro:
//   10 e 15 sono quelli delle linee guida del Tribunale di Milano del 2025, altrove possono essere diversi.
// - L'assegno ha una riga per importo: vale quella con l'inizio più recente. Un mese si può pagare in più volte.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { bagFor, costParts, homeName, nightOf, schoolSwap, swapsBetween } from './custody.mjs';
import { clashEvents } from './family-shifts.mjs';
import { daysBetween } from './school.mjs';

export const DEAL_LIMITS = Object.freeze({ requests: 500, log: 3000, supports: 60, payments: 1000, message: 300, body: 1000, note: 120, range: 60, maxCents: 100000000 });
export const LOG_KINDS = Object.freeze(['health', 'school', 'food', 'sleep', 'mood', 'other']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), lines = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return text && Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
export const other = place => (place === 'a' ? 'b' : 'a');
const mine = (list = [], custody) => list.filter(x => x.custody_id === custody.id), datesOf = (from, to) => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDaysISO(from, i));

// ===== Proposte di cambio =====
// Le notti che cambierebbero davvero: [{ on_date, place }], quelle chieste e quelle date in cambio.
export function requestNights(custody, days = [], request) {
  const wanted = [...datesOf(request.from_on, request.to_on).map(on_date => ({ on_date, place: request.place })), ...(request.back_from ? datesOf(request.back_from, request.back_to).map(on_date => ({ on_date, place: other(request.place) })) : [])];
  return wanted.filter(w => { const now = nightOf(custody, days, w.on_date); return now && now.place !== w.place; });
}
// Prima quelle da decidere, poi le altre dalla più recente. late: le notti sono già passate senza risposta.
export const sortRequests = (requests = [], custody, today) => mine(requests, custody).map(r => ({ ...r, late: r.state === 'open' && r.to_on < today })).sort((a, b) => Number(b.state === 'open' && !b.late) - Number(a.state === 'open' && !a.late) || (a.state === 'open' && !a.late ? a.from_on.localeCompare(b.from_on) : b.from_on.localeCompare(a.from_on)));
export function normalizeRequest(form = {}, { custody, days = [], today } = {}) {
  const to_on = form.to_on || form.from_on, back = Boolean(form.back), back_from = back ? form.back_from : null, back_to = back ? form.back_to || form.back_from : null, bad = (from, to) => !valid(from) || !valid(to) || to < from || daysBetween(from, to) >= DEAL_LIMITS.range;
  if (!['a', 'b'].includes(form.asked_by) || !['a', 'b'].includes(form.place)) return { error: 'custody.error.homes' };
  if (bad(form.from_on, to_on) || (back && bad(back_from, back_to))) return { error: 'custody.error.range' };
  if (to_on < today) return { error: 'custody.error.pastRequest' };
  if (back && back_from <= to_on && back_to >= form.from_on) return { error: 'custody.error.sameNights' };
  const value = { asked_by: form.asked_by, from_on: form.from_on, to_on, place: form.place, back_from, back_to, message: clean(form.message, DEAL_LIMITS.message) };
  return requestNights(custody, days, value).length ? { value } : { error: 'custody.error.nothingChanges' };
}

// ===== Quaderno =====
export const sortLog = (log = [], custody) => mine(log, custody).sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at).localeCompare(String(a.created_at)));
export function normalizeLog(form = {}, { today } = {}) {
  const body = lines(form.body, DEAL_LIMITS.body); if (!body) return { error: 'custody.error.log' };
  if (!valid(form.on_date) || form.on_date > today) return { error: 'custody.error.date' };
  return { value: { on_date: form.on_date, kind: LOG_KINDS.includes(form.kind) ? form.kind : 'other', body, shared: form.shared !== false } };
}

// ===== Spese =====
// A che punto è una spesa: planned (da proporre), asked, agreed, refused; poi open, sent, late, settled. by: entro quando.
export function costStage(cost, custody, today) {
  if (cost.settled_on) return { stage: 'settled', by: null, late: false };
  if (cost.planned) { if (cost.agreed === 'yes') return { stage: 'agreed', by: null, late: false }; if (cost.agreed === 'no') return { stage: 'refused', by: null, late: false }; if (cost.agreed !== 'asked' || !cost.asked_on) return { stage: 'planned', by: null, late: false }; const by = addDaysISO(cost.asked_on, Number(custody.reply_days) || 10); return { stage: 'asked', by, late: by < today }; }
  if (!cost.sent_on) return { stage: 'open', by: null, late: false }; const by = addDaysISO(cost.sent_on, Number(custody.refund_days) || 15); return { stage: 'sent', by, late: by < today };
}

// Le spese di un anno per tipo, con la parte di ognuno: serve per la dichiarazione dei redditi e per fare il punto.
export function yearCosts(costs = [], custody, year) {
  const rows = new Map(); for (const x of mine(costs, custody)) { if (x.planned || x.on_date.slice(0, 4) !== String(year)) continue; const part = costParts(x, custody), row = rows.get(x.kind) || { kind: x.kind, total: 0, a: 0, b: 0 }; row.total += Number(x.amount_cents); row.a += part.a; row.b += part.b; rows.set(x.kind, row); }
  return [...rows.values()].sort((x, y) => y.total - x.total);
}

// ===== Mantenimento =====
const monthOf = iso => iso.slice(0, 7), dueOn = (support, month) => `${month}-${String(Math.min(Number(support.due_day), daysInMonth(...month.split('-').map(Number)))).padStart(2, '0')}`, nextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
// L'importo di un mese: la riga con l'inizio più recente.
export const supportIn = (supports = [], month) => [...supports].filter(s => monthOf(s.starts_on) <= month).sort((a, b) => b.starts_on.localeCompare(a.starts_on)).find((s, i) => i === 0 && (!s.ends_on || monthOf(s.ends_on) >= month)) || null;
// I mesi dal primo importo fino a oggi, dal più recente: { month, support, due, date, paid, missing, state }.
export function supportMonths(supports = [], payments = [], today, { ahead = 0 } = {}) {
  if (!supports.length) return []; let month = supports.map(s => monthOf(s.starts_on)).sort()[0], last = monthOf(today); for (let i = 0; i < ahead; i++) last = nextMonth(last); const out = [];
  for (let n = 0; month <= last && n < 600; month = nextMonth(month), n++) {
    const support = supportIn(supports, month), list = payments.filter(p => monthOf(p.month) === month), paid = list.reduce((sum, p) => sum + Number(p.amount_cents), 0); if (!support && !paid) continue;
    const due = support ? Number(support.amount_cents) : 0, date = support ? dueOn(support, month) : null, missing = Math.max(0, due - paid); out.push({ month, support, payments: list, due, date, paid, missing, state: !missing ? 'paid' : date < today ? 'late' : paid ? 'part' : 'due' });
  }
  return out.reverse();
}
// Dopo un anno dall'ultimo importo di solito si rivaluta. null: niente assegno in corso.
export function nextRevaluation(supports = [], today) { const now = supportIn(supports, monthOf(today)); if (!now) return null; const on = `${Number(now.starts_on.slice(0, 4)) + 1}${now.starts_on.slice(4, 7)}-01`; return { support: now, on, due: on <= today && !supports.some(s => s.starts_on > now.starts_on) }; }
export const revalued = (amount, percent) => Math.round(Number(amount) * (1 + Number(percent) / 100));
export function normalizeSupport(form = {}, others = []) {
  const amount_cents = cents(form.amount), due_day = Number(form.due_day), starts_on = valid(form.starts_on) ? `${form.starts_on.slice(0, 7)}-01` : '', ends_on = form.ends_on || null, text = String(form.revalued ?? '').trim().replace(',', '.'), percent = text ? Number(text) : null;
  if (!['a', 'b'].includes(form.payer)) return { error: 'custody.error.homes' };
  if (!(amount_cents >= 1 && amount_cents <= DEAL_LIMITS.maxCents)) return { error: 'custody.error.amount' };
  if (!Number.isInteger(due_day) || due_day < 1 || due_day > 31) return { error: 'custody.error.dueDay' };
  if (!starts_on || (ends_on && (!valid(ends_on) || ends_on < starts_on))) return { error: 'custody.error.date' };
  if (percent !== null && !(percent >= -50 && percent <= 100)) return { error: 'custody.error.percent' };
  if (others.some(s => s.id !== form.id && s.starts_on === starts_on)) return { error: 'custody.error.sameSupport' };
  return { value: { payer: form.payer, amount_cents, due_day, starts_on, ends_on, revalued: percent === null ? null : Math.round(percent * 100) / 100, note: clean(form.note, DEAL_LIMITS.note) } };
}
export function normalizePayment(form = {}, { today } = {}) {
  const amount_cents = cents(form.amount); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.month || '')) return { error: 'custody.error.month' };
  if (!(amount_cents >= 1 && amount_cents <= DEAL_LIMITS.maxCents)) return { error: 'custody.error.amount' };
  if (!valid(form.paid_on) || form.paid_on > today) return { error: 'custody.error.date' };
  return { value: { month: `${form.month}-01`, paid_on: form.paid_on, amount_cents, note: clean(form.note, DEAL_LIMITS.note) } };
}

// ===== Agenda e avvisi =====
// Le scadenze dei soldi e delle risposte: l'assegno, i rimborsi, le proposte da decidere. open: resta in vista anche dopo.
export function dealEvents({ custody = [], custodyDays = [], custodyRequests = [], custodyCosts = [], custodySupports = [], custodyPayments = [] } = {}, from, to, today) {
  const out = [];
  for (const c of custody) {
    const here = c.here || 'a', add = (sub, id, date, more) => out.push({ id: `${sub}-${id}`, sub, custody: c, date, children: c.children, ...more });
    for (const m of supportMonths(mine(custodySupports, c), mine(custodyPayments, c), today, { ahead: 2 })) if (m.missing && m.date && (m.date >= today || daysBetween(m.date, today) <= 31)) add(m.support.payer === here ? 'pay' : 'income', `${m.support.id}-${m.month}`, m.date, { cents: m.missing, home: homeName(c, other(here)), open: m.support.payer === here });
    for (const x of mine(custodyCosts, c)) { const now = costStage(x, c, today); if (now.stage === 'sent' && x.paid_by !== here) add('refund', x.id, now.by, { title: x.title, home: homeName(c, x.paid_by), open: true }); if (now.stage === 'asked' && x.paid_by !== here) add('costReply', x.id, now.by, { title: x.title, home: homeName(c, x.paid_by), open: true }); }
    for (const r of mine(custodyRequests, c)) if (r.state === 'open' && r.asked_by !== here && r.to_on >= today && requestNights(c, custodyDays, r).length) add('request', r.id, today, { home: homeName(c, r.asked_by), when: r.from_on, open: false });
  }
  return out.filter(e => (e.date >= from && e.date <= to) || (e.open && e.date < today)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
// Gli avvisi di oggi. event_date: il giorno in cui l'avviso doveva partire; un giro saltato si recupera entro tre giorni.
export function pendingCustody(sources = {}, today) {
  // Una notte scoperta si dice una settimana prima: c'è ancora il tempo per un cambio.
  const week = addDaysISO(today, 7), clashes = clashEvents(sources, week, week);
  const out = [], { custody = [], custodyDays = [], custodyItems = [], custodyRequests = [], custodyCosts = [], custodySupports = [], custodyPayments = [], custodyLog = [] } = sources;
  for (const c of custody) {
    const here = c.here || 'a', add = (what, ref, event_date, more) => { const late = daysBetween(event_date, today); if (late >= 0 && late <= 3) out.push({ custody: c, what, ref, event_date, children: c.children, ...more }); };
    for (const s of swapsBetween(c, custodyDays, addDaysISO(today, 1), addDaysISO(today, 1))) { const school = schoolSwap(c, s.date, sources); add('swap', c.id, today, { date: s.date, home: homeName(c, s.to), time: school?.time || s.time || '', bring: bagFor(c, custodyItems, s.to).map(i => i.title).join(', ') }); }
    for (const x of clashes) if (x.kind === 'night' && x.here && x.id.startsWith(`${c.id}-`)) add('clash', c.id, today, { date: x.date, home: homeName(c, other(here)), who: x.who });
    for (const r of mine(custodyRequests, c)) if (r.state === 'open' && r.asked_by !== here && r.to_on >= today) add('request', r.id, String(r.created_at).slice(0, 10), { date: r.from_on, home: homeName(c, r.asked_by) });
    // Quello che l'altro genitore ha scritto dalla sua pagina (v125).
    for (const r of mine(custodyRequests, c)) if (r.by_link && r.asked_by === here && r.answered_on && (r.state === 'yes' || r.state === 'no')) add(r.state === 'yes' ? 'saidYes' : 'saidNo', r.id, r.answered_on, { date: r.from_on, home: homeName(c, other(here)), title: r.answer });
    for (const x of mine(custodyCosts, c)) if (x.by_link) { if (x.planned && x.paid_by === here && x.answered_on && (x.agreed === 'yes' || x.agreed === 'no')) add(x.agreed === 'yes' ? 'costYes' : 'costNo', x.id, x.answered_on, { home: homeName(c, other(here)), title: x.title }); if (!x.planned && x.paid_by !== here && x.sent_on) add('costNew', x.id, x.sent_on, { home: homeName(c, other(here)), title: x.title, cents: Number(x.amount_cents) }); }
    for (const l of mine(custodyLog, c)) if (l.author !== here) add('note', l.id, String(l.created_at).slice(0, 10), { home: homeName(c, other(here)) });
    for (const m of supportMonths(mine(custodySupports, c), mine(custodyPayments, c), today, { ahead: 1 })) if (m.missing && m.date) { const pays = m.support.payer === here; add(pays ? 'pay' : 'missing', m.support.id, addDaysISO(m.date, pays ? -2 : 3), { date: m.date, cents: m.missing, home: homeName(c, other(here)) }); }
    for (const x of mine(custodyCosts, c)) {
      const now = costStage(x, c, today), ours = x.paid_by === here, more = { title: x.title, cents: Number(x.amount_cents), home: homeName(c, other(here)) };
      if (now.stage === 'asked') { if (ours) add('noReply', x.id, addDaysISO(now.by, 1), { ...more, date: now.by }); else add('costAsk', x.id, x.asked_on, { ...more, date: now.by }); }
      if (now.stage === 'sent') { if (ours) add('refundLate', x.id, addDaysISO(now.by, 1), { ...more, date: now.by }); else add('refund', x.id, addDaysISO(now.by, -2), { ...more, date: now.by }); }
    }
  }
  return out;
}
