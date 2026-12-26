// Acquisti, pacchi e resi (migrate_v99_acquisti_resi.sql): che cosa deve arrivare, fino a quando si può rendere e i
// rimborsi che si aspettano. Funzioni pure: le usano la sezione (app/Purchases.jsx), l'Agenda, «Oggi in casa», il
// calendario e l'avviso (lib/purchase-alerts.mjs).
import { addDaysISO, alertDate, parseMoney } from './dates.mjs';

// Acquisti a distanza: 14 giorni dalla consegna per ripensarci e 14 per il rimborso (direttiva 2011/83/UE, in Italia
// articoli 52 e 56 del Codice del consumo). Ci sono eccezioni e negozi più generosi: la data proposta si cambia.
export const RETURN_DAYS = 14;
export const REFUND_DAYS = 14;
export const PURCHASE_LIMITS = Object.freeze({ perSpace: 1000, title: 120, shop: 80, tracking: 300, notes: 500, maxCents: 100000000, soonDays: 3, weeksLate: 3 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const amount = typeof value === 'number' ? value : parseMoney(value); return amount === null || amount === undefined || !Number.isFinite(Number(amount)) ? null : Math.round(Number(amount) * 100); };
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// «waiting» (deve arrivare), «open» (arrivato, si può ancora rendere), «refund» (reso o annullato, si aspetta il
// rimborso) o «closed» (rimborsato, tenuto, o non si può più rendere).
export function purchaseState(p, today) {
  if (p.refunded_on || p.kept_on) return 'closed';
  if (p.returned_on) return 'refund';
  if (!p.arrived_on) return 'waiting';
  return valid(p.return_by) && p.return_by >= today ? 'open' : 'closed';
}
// La data che conta adesso: quando arriva, fino a quando si rende, entro quando torna il denaro.
export function purchaseDate(p, today) {
  const state = purchaseState(p, today);
  return (state === 'waiting' ? p.arrives_on : state === 'open' ? p.return_by : state === 'refund' ? p.refund_by : null) || null;
}
export const isLate = (p, today) => { const on = purchaseDate(p, today); return Boolean(on) && on < today; };
export const refundOf = p => p.refund_cents ?? p.amount_cents ?? null;

export function purchaseGroups(list = [], today) {
  const out = { waiting: [], open: [], refund: [], closed: [] };
  for (const p of list) out[purchaseState(p, today)].push(p);
  const soonest = (a, b) => (purchaseDate(a, today) || '9999').localeCompare(purchaseDate(b, today) || '9999') || String(a.bought_on).localeCompare(String(b.bought_on)) || a.title.localeCompare(b.title);
  for (const key of ['waiting', 'open', 'refund']) out[key].sort(soonest);
  const last = p => [p.refunded_on, p.kept_on, p.return_by, p.arrived_on, p.bought_on].find(Boolean);
  out.closed.sort((a, b) => last(b).localeCompare(last(a)) || a.title.localeCompare(b.title));
  return out;
}
// Quanto denaro deve ancora tornare, dove l'importo si sa.
export const refundTotal = (list = [], today) => list.filter(p => purchaseState(p, today) === 'refund').reduce((sum, p) => sum + (Number(refundOf(p)) || 0), 0);

// Nell'Agenda: il giorno previsto di quello che si aspetta e l'ultimo giorno per rendere.
export function purchaseEvents(list = [], from, to, today) {
  const out = [];
  for (const p of list) {
    const state = purchaseState(p, today), on = purchaseDate(p, today);
    if (state === 'closed' || !valid(on) || on < from || on > to) continue;
    out.push({ id: `${p.id}-${state}`, date: on, sub: state, title: p.title, shop: p.shop || '', cents: state === 'refund' ? refundOf(p) : null, late: state !== 'open' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// Avvisi di oggi. Reso: tre giorni e un giorno prima della fine. Pacco o rimborso in ritardo: il giorno dopo quello
// previsto, poi una volta a settimana per tre settimane. event_date è il giorno a cui l'avviso si riferisce: se un giro
// salta si recupera, e non parte mai due volte.
export function pendingPurchases(list = [], today) {
  const out = [];
  for (const p of list) {
    const state = purchaseState(p, today), on = purchaseDate(p, today);
    if (!p.remind || state === 'closed' || !valid(on)) continue;
    if (state === 'open') {
      const due = alertDate(on, PURCHASE_LIMITS.soonDays, today);
      if (due) out.push({ purchase: p, what: 'return', event_date: due, days: daysTo(today, on) });
      continue;
    }
    const late = daysTo(on, today), week = Math.floor((late - 1) / 7);
    if (late < 1 || week > PURCHASE_LIMITS.weeksLate) continue;
    out.push({ purchase: p, what: state === 'refund' ? 'refund' : 'arrival', event_date: addDaysISO(on, 1 + week * 7), days: -late });
  }
  return out;
}

// L'indirizzo della spedizione, se è un collegamento; un codice resta un testo da copiare.
export function trackingLink(text) {
  const value = String(text ?? '').trim();
  if (!/^https?:\/\/\S+$/i.test(value)) return null;
  try { return new URL(value).href; } catch { return null; }
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
// old: la voce com'era, quando si modifica: le date già segnate devono restare in ordine.
export function normalizePurchase(form = {}, { today, old = null } = {}) {
  const title = clean(form.title, PURCHASE_LIMITS.title), online = form.online !== false;
  if (title.length < 2) return { error: 'purchases.error.title' };
  const bought_on = form.bought_on || today;
  if (!valid(bought_on) || bought_on > today || (old?.returned_on && bought_on > old.returned_on)) return { error: 'purchases.error.bought' };
  let amount_cents = null;
  if (String(form.amount ?? '').trim()) {
    amount_cents = cents(form.amount);
    if (!amount_cents || amount_cents < 1 || amount_cents > PURCHASE_LIMITS.maxCents) return { error: 'purchases.error.amount' };
  }
  const arrives_on = form.arrives_on || null, return_by = form.return_by || null;
  // Comprato in negozio e portato a casa: è già arrivato.
  const arrived_on = form.arrived_on || (!online && !arrives_on ? bought_on : null);
  if ([arrives_on, arrived_on, return_by].some(d => d && !valid(d))) return { error: 'purchases.error.date' };
  if ((arrives_on && arrives_on < bought_on) || (arrived_on && (arrived_on < bought_on || arrived_on > today))) return { error: 'purchases.error.arrival' };
  if (return_by && return_by < (arrived_on || bought_on)) return { error: 'purchases.error.returnBy' };
  return { value: { title, shop: clean(form.shop, PURCHASE_LIMITS.shop), amount_cents, online, bought_on, tracking: clean(form.tracking, PURCHASE_LIMITS.tracking), arrives_on, arrived_on,
    return_by: return_by || (online && arrived_on ? addDaysISO(arrived_on, RETURN_DAYS) : null), remind: form.remind !== false, notes: clean(form.notes, PURCHASE_LIMITS.notes),
    // Tolto il giorno di arrivo, non può più essere una cosa che si tiene.
    ...(old?.kept_on && !arrived_on ? { kept_on: null } : {}) } };
}
// «È arrivato»: per un acquisto a distanza parte anche il termine per il reso, se non c'è già.
export const arrivedPatch = (p, day) => ({ arrived_on: day < p.bought_on ? p.bought_on : day, return_by: p.return_by || (p.online ? addDaysISO(day, RETURN_DAYS) : null) });
// Reso spedito, o ordine annullato prima della consegna.
export function normalizeReturn(form = {}, p, { today } = {}) {
  const returned_on = form.returned_on || today;
  if (!valid(returned_on) || returned_on > today || returned_on < p.bought_on) return { error: 'purchases.error.returned' };
  let refund_cents = null;
  if (String(form.amount ?? '').trim()) {
    refund_cents = cents(form.amount);
    if (!refund_cents || refund_cents < 1 || refund_cents > PURCHASE_LIMITS.maxCents) return { error: 'purchases.error.amount' };
  }
  return { value: { returned_on, refund_cents, refund_by: addDaysISO(returned_on, REFUND_DAYS), kept_on: null } };
}
// Un passo indietro: da rimborsato a in attesa, da reso o tenuto a com'era.
export const reopenPatch = p => (p.refunded_on ? { refunded_on: null } : p.returned_on ? { returned_on: null, refund_cents: null, refund_by: null } : { kept_on: null });
