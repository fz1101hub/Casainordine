// Tessere e buoni (migrate_v95_tessere_buoni.sql): tessere fedeltà con il codice da mostrare alla cassa, carte
// regalo con il saldo e buoni da usare una volta. Funzioni pure: le usano la sezione (app/Cards.jsx), l'Agenda,
// «Oggi in casa», il calendario e l'avviso (lib/voucher-alerts.mjs).
import { alertDate, parseMoney } from './dates.mjs';
import { CODE_FORMATS, guessFormat, normalizeCode, validCode } from './barcode.mjs';

export const CARD_KINDS = Object.freeze(['loyalty', 'gift', 'voucher']);
export const CARD_REMIND = Object.freeze([1, 3, 7, 14, 30]);
export const CARD_LIMITS = Object.freeze({ perSpace: 200, uses: 300, title: 80, holder: 60, notes: 500, note: 120, maxCents: 10000000, soonDays: 30 });
// Nomi dei tipi per il lettore del browser (BarcodeDetector).
export const DETECTOR_FORMATS = Object.freeze({ ean_13: 'ean13', ean_8: 'ean8', upc_a: 'upca', code_128: 'code128', code_39: 'code39', qr_code: 'qr' });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const amount = typeof value === 'number' ? value : parseMoney(value); return amount === null || amount === undefined || !Number.isFinite(Number(amount)) ? null : Math.round(Number(amount) * 100); };
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

export const spentOf = (card, uses = []) => uses.filter(u => u.card_id === card.id).reduce((sum, u) => sum + Number(u.amount_cents), 0);
export const balanceOf = (card, uses = []) => (card.kind === 'gift' ? Number(card.amount_cents) - spentOf(card, uses) : null);
// «used» (usato o a saldo zero), «expired», «soon» (scade entro un mese) o «ok».
export function cardState(card, uses, today) {
  if (card.used_on || (card.kind === 'gift' && balanceOf(card, uses) <= 0)) return 'used';
  if (!valid(card.expires_on)) return 'ok';
  const days = daysTo(today, card.expires_on);
  return days < 0 ? 'expired' : days <= CARD_LIMITS.soonDays ? 'soon' : 'ok';
}
// Tessere in ordine alfabetico; buoni e carte regalo da usare, da chi scade prima; quelli finiti a parte.
export function cardGroups(cards = [], uses = [], today) {
  const open = c => !['used', 'expired'].includes(cardState(c, uses, today)), byTitle = (a, b) => a.title.localeCompare(b.title);
  return { loyalty: cards.filter(c => c.kind === 'loyalty' && !c.used_on).sort(byTitle),
    vouchers: cards.filter(c => c.kind !== 'loyalty' && open(c)).sort((a, b) => (a.expires_on || '9999').localeCompare(b.expires_on || '9999') || byTitle(a, b)),
    closed: cards.filter(c => (c.kind === 'loyalty' ? c.used_on : !open(c))).sort((a, b) => String(b.used_on || b.expires_on || '').localeCompare(String(a.used_on || a.expires_on || '')) || byTitle(a, b)) };
}
// Nell'Agenda e nel calendario: il giorno in cui scade qualcosa che si può ancora usare.
export function cardEvents(cards = [], uses = [], from, to) {
  return cards.filter(c => valid(c.expires_on) && c.expires_on >= from && c.expires_on <= to && cardState(c, uses, c.expires_on) !== 'used')
    .map(c => ({ id: c.id, date: c.expires_on, title: c.title, kind: c.kind, cents: balanceOf(c, uses) ?? c.amount_cents ?? null }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
// Avvisi di oggi: nei giorni di anticipo scelti e di nuovo il giorno prima. event_date è il giorno in cui
// l'avviso doveva partire: se un giro salta si recupera, e non parte mai due volte.
export function pendingCards(cards = [], uses = [], today) {
  const out = [];
  for (const card of cards) {
    if (!valid(card.expires_on) || card.expires_on < today || !Number.isInteger(card.remind_days) || cardState(card, uses, today) === 'used') continue;
    const due = alertDate(card.expires_on, card.remind_days, today);
    if (due) out.push({ card, event_date: due, days: daysTo(today, card.expires_on), cents: balanceOf(card, uses) ?? card.amount_cents ?? null });
  }
  return out;
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeCard(form = {}) {
  const kind = CARD_KINDS.includes(form.kind) ? form.kind : 'loyalty', title = clean(form.title, CARD_LIMITS.title);
  if (title.length < 2) return { error: 'cards.error.title' };
  const raw = String(form.code ?? '').trim();
  let code = '', code_format = null;
  if (raw) {
    code_format = CODE_FORMATS.includes(form.code_format) ? form.code_format : guessFormat(raw);
    // Tredici cifre che non tornano sono quasi sempre un EAN copiato male: prima diventava in silenzio un altro tipo.
    if (!form.code_format && code_format === 'code128' && raw.replace(/\s/g, '').length === 13 && /^[\d\s]+$/.test(raw)) return { error: 'cards.error.code.check' };
    code = normalizeCode(raw, code_format);
    if (!validCode(code, code_format)) return { error: 'cards.error.code.' + (['ean13', 'ean8', 'upca'].includes(code_format) ? 'digits' : 'text') };
  }
  let amount_cents = null;
  if (kind !== 'loyalty' && String(form.amount ?? '').trim()) {
    amount_cents = cents(form.amount);
    if (!amount_cents || amount_cents < 1 || amount_cents > CARD_LIMITS.maxCents) return { error: 'cards.error.amount' };
  }
  if (kind === 'gift' && amount_cents === null) return { error: 'cards.error.amount' };
  const expires_on = form.expires_on || null, remind = form.remind_days === '' || form.remind_days === null || form.remind_days === undefined ? null : Number(form.remind_days);
  if (expires_on && !valid(expires_on)) return { error: 'cards.error.date' };
  return { value: { kind, title, holder: clean(form.holder, CARD_LIMITS.holder), code, code_format, amount_cents, expires_on, remind_days: Number.isInteger(remind) && remind >= 0 && remind <= 60 ? remind : null, notes: clean(form.notes, CARD_LIMITS.notes) } };
}
export function normalizeUse(form = {}, { balance, today }) {
  const amount_cents = cents(form.amount), on_date = form.on_date || today;
  if (!amount_cents || amount_cents < 1) return { error: 'cards.error.use' };
  if (amount_cents > balance) return { error: 'cards.error.balance' };
  if (!valid(on_date) || on_date > today) return { error: 'cards.error.useDate' };
  return { value: { amount_cents, on_date, note: clean(form.note, CARD_LIMITS.note) } };
}
