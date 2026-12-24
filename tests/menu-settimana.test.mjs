// Menu della settimana (scelta dell'utente del 24 dicembre 2026): lib/meals.mjs e i collegamenti con la
// lista della spesa, le Scorte e il backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MEAL_SLOTS, weekStart, weekDays, mealsOfDay, ingredientTotals, shoppingNeeds, quantityText, copyWeek, recentDishes, normalizeMeal } from '../lib/meals.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER } from '../lib/backup-restore.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'];
const pasta = { id: 'm1', on_date: '2026-12-28', slot: 'dinner', title: 'Pasta al pomodoro', ingredients: [{ name: 'Pasta', qty: '500 g' }, { name: 'Passata di pomodoro' }, { name: 'Basilico', qty: '1 mazzo' }], created_at: '2026-12-20T10:00:00Z' };
const frittata = { id: 'm2', on_date: '2026-12-28', slot: 'lunch', title: 'Frittata', ingredients: [{ name: 'Uova', qty: '6' }, { name: 'pasta', qty: '100 g' }], created_at: '2026-12-21T10:00:00Z' };
const colazione = { id: 'm3', on_date: '2026-12-28', slot: 'breakfast', title: 'Yogurt', ingredients: [{ name: 'Yogurt', qty: '4' }], created_at: '2026-12-22T10:00:00Z' };
const vecchio = { id: 'm4', on_date: '2026-12-21', slot: 'dinner', title: 'pasta al pomodoro', ingredients: [{ name: 'Spaghetti', qty: '400 g' }], created_at: '2026-12-15T10:00:00Z' };

test('settimane da lunedì e pasti di un giorno in ordine', () => {
  assert.equal(weekStart('2026-12-24'), '2026-12-21');
  assert.equal(weekStart('2026-12-27'), '2026-12-21', 'domenica');
  assert.equal(weekStart('2026-12-28'), '2026-12-28');
  assert.deepEqual(weekDays('2026-12-28'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.deepEqual(mealsOfDay([pasta, frittata, colazione, vecchio], '2026-12-28').map(m => m.title), ['Yogurt', 'Frittata', 'Pasta al pomodoro']);
  assert.deepEqual(MEAL_SLOTS, ['breakfast', 'lunch', 'dinner', 'snack']);
});

test('ingredienti uniti per nome; lista, Scorte e da comprare', () => {
  const totals = ingredientTotals([pasta, frittata]);
  assert.deepEqual(totals.find(t => t.key === 'pasta'), { key: 'pasta', name: 'Pasta', qtys: ['500 g', '100 g'], dishes: ['Pasta al pomodoro', 'Frittata'] });
  const needs = shoppingNeeds([pasta, frittata], ['basilico'], [
    { name: 'Pasta', quantity: 3, threshold: 1 }, { name: 'Uova', quantity: 1, threshold: 2 }, { name: 'Passata di pomodoro', quantity: 0, threshold: 0 }]);
  const by = Object.fromEntries(needs.map(n => [n.name, [n.status, Boolean(n.low)]]));
  assert.deepEqual(by, { Basilico: ['list', false], Pasta: ['stock', false], 'Passata di pomodoro': ['buy', true], Uova: ['buy', true] });
  assert.equal(quantityText(['500 g', '100 g', '500 g']), '2 × 500 g + 100 g', 'la stessa quantità due volte non si perde');
  assert.equal(quantityText([]), '1');
  assert.equal(quantityText(['x'.repeat(30), 'y'.repeat(30)]).length, 40);
  const fresh = shoppingNeeds([colazione], [], []);
  assert.deepEqual(fresh.map(n => [n.name, n.status, n.low]), [['Yogurt', 'buy', false]]);
});

test('copia della settimana prima e piatti già fatti', () => {
  const copied = copyWeek([vecchio, pasta], '2026-12-21', '2026-12-28');
  assert.deepEqual(copied, [{ on_date: '2026-12-28', slot: 'dinner', title: 'pasta al pomodoro', ingredients: [{ name: 'Spaghetti', qty: '400 g' }], notes: '' }]);
  copied[0].ingredients[0].name = 'cambiato';
  assert.equal(vecchio.ingredients[0].name, 'Spaghetti', 'la copia non cambia l\'originale');
  const dishes = recentDishes([vecchio, pasta, frittata]);
  assert.deepEqual(dishes.map(d => d.id), ['m1', 'm2'], 'per nome il più recente (Pasta al pomodoro del 28, non quella del 21)');
});

test('controlli prima di salvare', () => {
  assert.deepEqual(normalizeMeal({ on_date: '2026-12-28', slot: 'dinner', title: '  Pasta  al pomodoro ', ingredients: [{ name: ' Pasta ', qty: ' 500 g ' }, { name: '', qty: '' }, { name: 'Basilico', qty: '' }] }).value,
    { on_date: '2026-12-28', slot: 'dinner', title: 'Pasta al pomodoro', ingredients: [{ name: 'Pasta', qty: '500 g' }, { name: 'Basilico' }], notes: '' });
  assert.equal(normalizeMeal({ on_date: '28/12', slot: 'dinner', title: 'Pasta' }).error, 'meals.error.date');
  assert.equal(normalizeMeal({ on_date: '2026-12-28', slot: 'brunch', title: 'Pasta' }).error, 'meals.error.slot');
  assert.equal(normalizeMeal({ on_date: '2026-12-28', slot: 'dinner', title: 'P' }).error, 'meals.error.title');
  assert.equal(normalizeMeal({ on_date: '2026-12-28', slot: 'dinner', title: 'Pasta', ingredients: [{ name: '', qty: '500 g' }] }).error, 'meals.error.ingredient');
  assert.equal(normalizeMeal({ on_date: '2026-12-28', slot: 'dinner', title: 'Pasta', ingredients: Array.from({ length: 41 }, (_, i) => ({ name: `I${i}` })) }).error, 'meals.error.tooMany');
});

test('testi in sei lingue e collegamenti', () => {
  for (const lang of LANGS) {
    for (const slot of MEAL_SLOTS) assert.ok(TRANSLATIONS[lang][`meals.slot.${slot}`], `${lang} ${slot}`);
    assert.ok(translate(lang, 'meals.addAria', { day: 'x' }).startsWith(translate(lang, 'meals.add')), `${lang}: nome accessibile che comincia con il testo`);
    assert.ok(TRANSLATIONS[lang]['news.title.meals'] && TRANSLATIONS[lang]['news.item.meals']);
  }
  assert.equal(translate('it', 'meals.addToList', { count: 1 }), 'Aggiungi alla lista (1)');
  assert.match(read('app/HouseholdHub.jsx'), /<MealPlan client=\{client\} demo=\{demo\} user=\{user\} homeId=\{homeId\} canWrite=\{canWrite\} shopping=\{rows\.shopping\} onShoppingChanged=\{load\}/);
  assert.match(read('app/MealPlan.jsx'), /askConfirm\(tr\('meals\.addConfirm'/, 'niente nella lista senza conferma');
  assert.ok(BACKUP_TABLES.some(t => t.name === 'home_meals') && RESTORE_ORDER.includes('home_meals'));
});
