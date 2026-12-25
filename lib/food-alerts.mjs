// Avviso degli alimenti da usare presto (lib/food.mjs), nel lavoro giornaliero. Per ogni spazio e per ogni
// giorno di preavviso (scadenza meno i giorni scelti nella voce) un solo avviso «food» con tutti gli
// alimenti di quel giorno, a tutta la casa: chi fa la spesa il sabato non riceve dieci notifiche.
// Un giro saltato si recupera nei due giorni dopo; user_alerts è unico per persona, tipo, spazio e giorno.
// Quello che è già scaduto quando arriva il giro non si avvisa più: resta segnato nelle Scorte.
import { lotsOf, FOOD_LIMITS } from './food.mjs';
import { addDaysISO } from './dates.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { hiddenMedicines } from './medicines.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const GRACE = 2, SHOWN = 5;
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

// Gli avvisi di oggi: { sample, day, foods } per spazio e giorno di preavviso.
export function pendingFood(items, today) {
  const groups = new Map();
  for (const item of items) {
    if (item.expiry_remind_days === null || item.expiry_remind_days === undefined) continue;
    for (const lot of lotsOf(item)) {
      const day = addDaysISO(lot.on, -Number(item.expiry_remind_days));
      if (lot.on < today || day > today || day < addDaysISO(today, -GRACE)) continue;
      const key = `${item.home_id || item.user_id}|${day}`;
      if (!groups.has(key)) groups.set(key, { sample: item, day, foods: [] });
      groups.get(key).foods.push({ id: item.id, name: item.name, on: lot.on });
    }
  }
  for (const g of groups.values()) g.foods.sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name));
  return [...groups.values()];
}

export async function processFoodAlerts(admin, today, counts, options = {}) {
  let items;
  try {
    items = await readAll(admin, 'home_stock_items', 'id,user_id,home_id,name,quantity,expiries,next_expiry,expiry_remind_days',
      q => q.not('next_expiry', 'is', null).lte('next_expiry', addDaysISO(today, FOOD_LIMITS.maxRemind)).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Alimenti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const groups = pendingFood(items, today);
  // Il nome di una medicina solo a chi può vederlo (lib/medicines.mjs).
  let hidden;
  try { hidden = await hiddenMedicines(admin, groups.flatMap(g => g.foods.map(f => f.id))); }
  catch (error) { counts.errors.push(`Alimenti: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = groups.map(g => ({ item: { user_id: g.sample.user_id, home_id: g.sample.home_id || null },
    event: { kind: 'food', reference_id: g.sample.home_id || g.sample.user_id, event_date: g.day }, copy: (language, userId) => foodAlertCopy({ foods: g.foods.map(f => (hidden(f.id, userId) ? { ...f, name: translate(normalizeLanguage(language), 'server.food.medicine') } : f)) }, language) }));
  counts.food_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'alimenti', ...options });
}
