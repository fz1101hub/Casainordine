// Menu della settimana (migrate_v82_menu_settimana.sql): pasti per giorno e momento con gli ingredienti,
// e gli ingredienti che mancano da proporre nella lista della spesa. Funzioni pure per app/MealPlan.jsx.
// - Settimane da lunedì a domenica.
// - Gli ingredienti si confrontano per nome (senza maiuscole e accenti, come le Scorte): uno già nella
//   lista da comprare non si propone; uno nelle Scorte con quantità sufficiente nemmeno; uno nelle Scorte
//   finito o sotto soglia sì, con l'indicazione. Niente si aggiunge senza la conferma di chi usa l'app.
import { addDaysISO } from './dates.mjs';
import { titleKey, stockStatus } from './stock.mjs';

export const MEAL_SLOTS = Object.freeze(['breakfast', 'lunch', 'dinner', 'snack']);
export const MEAL_LIMITS = Object.freeze({ meals: 3000, title: 120, ingredients: 40, name: 80, qty: 30, notes: 300, perWeek: 200 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Lunedì della settimana di una data, e i sette giorni.
export function weekStart(iso) {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return addDaysISO(iso, -((day + 6) % 7));
}
export const weekDays = monday => Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i));

// Pasti di un giorno in ordine di momento (colazione, pranzo, cena, merenda) e poi di inserimento.
export function mealsOfDay(meals, iso) {
  return meals.filter(m => m.on_date === iso)
    .sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
}

// Ingredienti di uno o più pasti messi insieme per nome, con le quantità scritte e i piatti che li usano.
export function ingredientTotals(meals) {
  const map = new Map();
  for (const meal of meals) for (const item of meal.ingredients || []) {
    const name = clean(item?.name, MEAL_LIMITS.name), key = titleKey(name);
    if (!key) continue;
    const entry = map.get(key) || { key, name, qtys: [], dishes: [] };
    const qty = clean(item.qty, MEAL_LIMITS.qty);
    if (qty) entry.qtys.push(qty);
    if (!entry.dishes.includes(meal.title)) entry.dishes.push(meal.title);
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'it'));
}

// Che cosa fare di ogni ingrediente: già in lista (list), in casa nelle Scorte (stock), da comprare (buy;
// low: c'è nelle Scorte ma è finito o sotto soglia).
export function shoppingNeeds(meals, shoppingTitles = [], stock = []) {
  const inList = new Set(shoppingTitles.map(titleKey));
  const stockBy = new Map(stock.map(s => [titleKey(s.name), s]));
  return ingredientTotals(meals).map(entry => {
    if (inList.has(entry.key)) return { ...entry, status: 'list' };
    const item = stockBy.get(entry.key);
    if (item && stockStatus(item) === 'ok') return { ...entry, status: 'stock', stock: item };
    return { ...entry, status: 'buy', low: Boolean(item), stock: item || null };
  });
}

// Quantità da scrivere nella lista della spesa: quelle dei piatti, unite; la stessa ripetuta diventa
// «2 × 320 g» (due risotti da 320 g). Al massimo 40 caratteri.
export function quantityText(qtys = []) {
  const counts = new Map();
  for (const q of qtys) counts.set(q, (counts.get(q) || 0) + 1);
  const text = [...counts.entries()].map(([q, n]) => (n > 1 ? `${n} × ${q}` : q)).join(' + ');
  return (text || '1').slice(0, 40);
}

// Copia dei pasti di una settimana in un'altra (stesso giorno della settimana e momento).
export function copyWeek(meals, fromMonday, toMonday) {
  const days = Math.round((Date.parse(`${toMonday}T12:00:00Z`) - Date.parse(`${fromMonday}T12:00:00Z`)) / 86400000);
  const source = new Set(weekDays(fromMonday));
  return meals.filter(m => source.has(m.on_date)).map(m => ({ on_date: addDaysISO(m.on_date, days), slot: m.slot, title: m.title, ingredients: (m.ingredients || []).map(i => ({ ...i })), notes: m.notes || '' }));
}

// Piatti già fatti (il più recente per nome), per riusarli con i loro ingredienti.
export function recentDishes(meals, limit = 60) {
  const map = new Map();
  for (const meal of [...meals].sort((a, b) => b.on_date.localeCompare(a.on_date))) {
    const key = titleKey(meal.title);
    if (key && !map.has(key)) map.set(key, meal);
  }
  return [...map.values()].slice(0, limit);
}

// Controlli prima di salvare: { value } oppure { error }.
export function normalizeMeal(form = {}) {
  if (!validDate(form.on_date)) return { error: 'meals.error.date' };
  const slot = MEAL_SLOTS.includes(form.slot) ? form.slot : null;
  if (!slot) return { error: 'meals.error.slot' };
  const title = clean(form.title, MEAL_LIMITS.title);
  if (title.length < 2) return { error: 'meals.error.title' };
  const ingredients = [];
  for (const item of form.ingredients || []) {
    const name = clean(item?.name, MEAL_LIMITS.name);
    const qty = clean(item?.qty, MEAL_LIMITS.qty);
    if (!name) { if (qty) return { error: 'meals.error.ingredient' }; continue; }
    ingredients.push(qty ? { name, qty } : { name });
  }
  if (ingredients.length > MEAL_LIMITS.ingredients) return { error: 'meals.error.tooMany' };
  return { value: { on_date: form.on_date, slot, title, ingredients, notes: clean(form.notes, MEAL_LIMITS.notes) } };
}
