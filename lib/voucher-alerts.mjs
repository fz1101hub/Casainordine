// Avvisi di buoni, carte regalo e tessere in scadenza (lib/cards.mjs), nel lavoro giornaliero: nei giorni di
// anticipo scelti e il giorno prima, finché si possono ancora usare.
import { pendingCards } from './cards.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { translate, normalizeLanguage, formatDate, formatMoney } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { title, kind, expires_on, days, cents }.
export function voucherAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 80), days = Number(source?.days);
  if (!what || !['loyalty', 'gift', 'voucher'].includes(source?.kind) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid voucher alert');
  return { title: translate(lang, `server.voucher.${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon'}`, { what, date: formatDate(source.expires_on, lang) }),
    body: [translate(lang, `server.voucher.${source.kind}`), Number(source.cents) > 0 ? translate(lang, 'server.voucher.left', { amount: formatMoney(source.cents / 100, lang) }) : ''].filter(Boolean).join(' · ') };
}

export async function processVoucherAlerts(admin, today, counts, options = {}) {
  let due;
  try {
    const cards = await readAll(admin, 'home_cards', 'id,user_id,home_id,kind,title,amount_cents,expires_on,remind_days,used_on',
      q => q.is('used_on', null).not('remind_days', 'is', null).gte('expires_on', today).lte('expires_on', addDaysISO(today, 60)).order('id'));
    const gifts = cards.filter(c => c.kind === 'gift').map(c => c.id);
    due = pendingCards(cards, gifts.length ? await readIn(admin, 'home_card_uses', 'id,card_id,amount_cents', 'card_id', gifts, q => q.order('id')) : [], today);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Buoni: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.voucher_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ card, event_date, days, cents }) => ({ item: { user_id: card.user_id, home_id: card.home_id || null },
    event: { kind: 'voucher', reference_id: card.id, event_date }, copy: language => voucherAlertCopy({ ...card, days, cents }, language) })), counts, { today, label: 'buoni', ...options });
}
