// Abbonamenti (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v107). Funzioni pure per app/Subscriptions.jsx,
// per l'Agenda, la Home e gli avvisi (lib/subscription-alerts.mjs): quanto costano in un anno, quando si rinnovano, entro
// quando disdire e quali conviene rivedere.
import { addDaysISO, alertDate, daysInMonth } from './dates.mjs';

export const SUB_CATEGORIES = Object.freeze(['video', 'music', 'software', 'cloud', 'gaming', 'news', 'fitness', 'delivery', 'other']);
export const SUB_EVERY = Object.freeze([1, 2, 3, 6, 12, 24]);
export const SUB_USAGE = Object.freeze(['often', 'sometimes', 'rarely']);
export const SUB_NOTICE = Object.freeze([0, 1, 2, 3, 7, 14, 30, 60, 90]);
export const SUB_REMIND = Object.freeze([1, 3, 7, 14, 30]);
export const SUB_LIMITS = Object.freeze({ perSpace: 200, name: 80, who: 60, payment: 80, link: 300, notes: 300, maxCents: 10000000, trialRemind: 3 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
export const isActive = s => !s.cancelled_on;
export const inTrial = (s, today) => valid(s.trial_until) && s.trial_until >= today;
export const yearlyCents = s => Math.round(Number(s.price_cents) * 12 / (Number(s.every_months) || 1));

// Il primo rinnovo dal giorno indicato in poi. Il 31 diventa l'ultimo giorno dei mesi più corti e poi torna 31.
export function renewalFrom(s, day) {
  if (!valid(s.renews_on) || !valid(day)) return null;
  const every = Number(s.every_months) || 1, [y, m, d] = s.renews_on.split('-').map(Number), [ty, tm] = day.split('-').map(Number);
  const on = k => { const i = y * 12 + m - 1 + k * every, year = Math.floor(i / 12), month = (i % 12) + 1; return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, month))).padStart(2, '0')}`; };
  let k = Math.floor((ty * 12 + tm - y * 12 - m) / every) - 1;
  while (on(k) < day) k++;
  return on(k);
}
// La prossima volta che si paga: la fine della prova gratuita, oppure il rinnovo. deadline: ultimo giorno per disdire.
export function nextCharge(s, today) {
  if (!isActive(s)) return null;
  const notice = Number(s.notice_days) || 0;
  if (inTrial(s, today)) return { what: 'trial', date: s.trial_until, deadline: addDaysISO(s.trial_until, -notice) };
  const date = renewalFrom(s, today); return date && { what: 'renewal', date, deadline: addDaysISO(date, -notice) };
}

// { active (dal più caro), cancelled (dal più recente), yearly, monthly, rare, rareCents, saved, categories }.
// saved: quanto non si spende più in un anno per quelli disdetti negli ultimi dodici mesi.
export function subscriptionSummary(rows = [], today) {
  const active = rows.filter(isActive).sort((a, b) => yearlyCents(b) - yearlyCents(a) || a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id))), cancelled = rows.filter(s => !isActive(s)).sort((a, b) => b.cancelled_on.localeCompare(a.cancelled_on) || a.name.localeCompare(b.name));
  const sum = list => list.reduce((n, s) => n + yearlyCents(s), 0), rare = active.filter(s => s.usage === 'rarely' && Number(s.price_cents) > 0), since = addDaysISO(today, -365), byCategory = new Map();
  for (const s of active) byCategory.set(s.category, (byCategory.get(s.category) || 0) + yearlyCents(s));
  return { active, cancelled, yearly: sum(active), monthly: Math.round(sum(active) / 12), rare, rareCents: sum(rare), saved: sum(cancelled.filter(s => s.cancelled_on > since)), categories: [...byCategory].map(([id, cents]) => ({ id, cents })).filter(c => c.cents).sort((a, b) => b.cents - a.cents) };
}

// Agenda: la fine della prova sempre; i rinnovi solo se sono almeno trimestrali o se si è chiesto l'avviso (quelli di
// ogni mese riempirebbero l'elenco).
export function subscriptionEvents(rows = [], from, to) {
  const out = [];
  for (const s of rows.filter(isActive)) {
    const trial = valid(s.trial_until) ? s.trial_until : null;
    if (trial && trial >= from && trial <= to) out.push({ id: `${s.id}-trial`, date: trial, title: s.name, who: s.who || '', sub: 'trial', cents: Number(s.price_cents) || null });
    if (Number(s.every_months) < 3 && !s.remind_days) continue;
    for (let date = renewalFrom(s, from), n = 0; date && date <= to && n < 60; date = renewalFrom(s, addDaysISO(date, 1)), n++) if (!trial || date > trial) out.push({ id: `${s.id}-${date}`, date, title: s.name, who: s.who || '', sub: 'renewal', cents: Number(s.price_cents) || null });
  }
  return out;
}

// Avvisi: nei giorni di anticipo scelti prima dell'ultimo giorno per disdire, e il giorno prima. La fine di una prova
// gratuita si ricorda anche se non lo si è chiesto: è il momento in cui si comincia a pagare senza accorgersene.
export function pendingSubscriptions(rows = [], today) {
  const out = [];
  for (const s of rows.filter(isActive)) {
    const trial = inTrial(s, today), remind = Number(s.remind_days) || (trial ? SUB_LIMITS.trialRemind : 0); if (!remind) continue;
    let next = nextCharge(s, today); if (next?.what === 'renewal' && next.deadline < today) { const date = renewalFrom(s, addDaysISO(next.date, 1)); next = { what: 'renewal', date, deadline: addDaysISO(date, -(Number(s.notice_days) || 0)) }; }
    const event_date = next && alertDate(next.deadline, remind, today); if (event_date) out.push({ subscription: s, ...next, event_date, days: daysTo(today, next.deadline) });
  }
  return out;
}

const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return text && Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeSubscription(form = {}) {
  const L = SUB_LIMITS, name = clean(form.name, L.name), price_cents = cents(form.price), trial_until = form.trial_until || null, link = clean(form.link, L.link), payment = clean(form.payment, L.payment), notes = clean(form.notes, L.notes);
  if (!name) return { error: 'subs.error.name' };
  if (!(price_cents >= 0 && price_cents <= L.maxCents)) return { error: 'subs.error.price' };
  if (!valid(form.renews_on) || form.renews_on < '2000-01-01' || (trial_until && !valid(trial_until))) return { error: 'subs.error.date' };
  if (link && !/^https:\/\/[^\s]+\.[^\s]+$/.test(link)) return { error: 'subs.error.link' };
  // Il numero intero di una carta qui non serve: bastano le ultime cifre.
  if ([payment, notes].some(t => /(?:\d[ .-]?){13,}/.test(t))) return { error: 'subs.error.card' };
  const every = Number(form.every_months), notice = Number(form.notice_days), remind = Number(form.remind_days);
  return { value: { name, category: SUB_CATEGORIES.includes(form.category) ? form.category : 'other', price_cents, every_months: Number.isInteger(every) && every >= 1 && every <= 36 ? every : 1, renews_on: form.renews_on, trial_until, notice_days: Number.isInteger(notice) && notice >= 0 && notice <= 180 ? notice : 1,
    remind_days: Number.isInteger(remind) && remind >= 1 && remind <= 60 ? remind : null, usage: SUB_USAGE.includes(form.usage) ? form.usage : 'often', who: clean(form.who, L.who), payment, link, notes } };
}
