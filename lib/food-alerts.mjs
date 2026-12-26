// Avviso degli alimenti da usare presto (lib/food.mjs), nel lavoro giornaliero: un avviso «food» per alimento e
// scadenza, dal giorno di preavviso alla scadenza, a tutta la casa. Quelli nuovi dello stesso giro diventano una
// notifica sola: chi fa la spesa il sabato non ne riceve dieci. Prima l'avviso era uno per spazio e giorno di
// preavviso, recuperato per due giorni: un alimento comprato già dentro il preavviso, o aggiunto dopo il giro
// del mattino, non avvisava mai (audit del 25 dicembre 2026). Quello che è già scaduto non si avvisa più:
// resta segnato nelle Scorte.
import { lotsOf, FOOD_LIMITS } from './food.mjs';
import { addDaysISO } from './dates.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { hiddenMedicines } from './medicines.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const SHOWN = 5;
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();

// foods: [{ name, on }], in ordine di data. Fino a cinque nomi, poi quanti altri.
export function foodAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language);
  const foods = (source?.foods || []).map(f => ({ name: clean(f.name), on: f.on })).filter(f => f.name && /^\d{4}-\d{2}-\d{2}$/.test(f.on));
  if (!foods.length) throw new TypeError('Missing foods');
  const list = foods.slice(0, SHOWN).map(f => translate(lang, 'server.food.item', { name: f.name, date: formatDate(f.on, lang) })).join(', ');
  const more = foods.length - SHOWN;
  return { title: foods.length === 1 ? translate(lang, 'server.food.titleOne', { name: foods[0].name }) : translate(lang, 'server.food.title', { count: foods.length }),
    body: more > 0 ? translate(lang, 'server.food.bodyMore', { list, count: more }) : translate(lang, 'server.food.body', { list }) };
}

// Gli avvisi di oggi: { item, on }, uno per alimento e scadenza, dal più vicino.
export function pendingFood(items, today) {
  return items.flatMap(item => (item.expiry_remind_days === null || item.expiry_remind_days === undefined ? [] : lotsOf(item)
    .filter(lot => lot.on >= today && addDaysISO(lot.on, -Number(item.expiry_remind_days)) <= today).map(lot => ({ item, on: lot.on }))))
    .sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

export async function processFoodAlerts(admin, today, counts, options = {}) {
  let items;
  try {
    items = await readAll(admin, 'home_stock_items', 'id,user_id,home_id,name,quantity,expiries,next_expiry,expiry_remind_days',
      q => q.not('next_expiry', 'is', null).lte('next_expiry', addDaysISO(today, FOOD_LIMITS.maxRemind)).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Alimenti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const pending = pendingFood(items, today);
  // Il nome di una medicina solo a chi può vederlo (lib/medicines.mjs).
  let hidden;
  try { hidden = await hiddenMedicines(admin, pending.map(p => p.item.id)); }
  catch (error) { counts.errors.push(`Alimenti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const shown = (p, language, userId) => ({ name: hidden(p.item.id, userId) ? translate(normalizeLanguage(language), 'server.food.medicine') : p.item.name, on: p.on });
  const entries = pending.map(p => ({ item: { user_id: p.item.user_id, home_id: p.item.home_id || null }, food: p, group: `food:${p.item.home_id || p.item.user_id}`,
    event: { kind: 'food', reference_id: p.item.id, event_date: p.on }, copy: (language, userId) => foodAlertCopy({ foods: [shown(p, language, userId)] }, language),
    groupCopy: (language, userId, list) => foodAlertCopy({ foods: list.map(e => shown(e.food, language, userId)).sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name)) }, language) }));
  counts.food_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'alimenti', ...options });
}
