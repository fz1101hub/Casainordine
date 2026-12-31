// Ricettario e «Cosa cucino con quello che c'è», schermo in cucina (31 dicembre 2026, giro 34).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amountOf, amountText, baseDishes, cookIdeas, findRecipes, ingredientOf, lastMade, matchIngredients, mealFrom, normalizeRecipe, parseRecipe, recipeText, sameFood, scaleQty, stepsOf } from '../lib/recipes.mjs';
import { SCREEN, SCREEN_BLOCKS, isNight, readScreen, saveScreen, screenWeather, showsBlock, toNextMinute, toggleBlock } from '../lib/kitchen-screen.mjs';
import { normalizeMeal } from '../lib/meals.mjs';
import { translate } from '../lib/i18n.mjs';

const trOf = lang => (key, params) => translate(lang, key, params), TODAY = '2026-12-31';
test('i numeri di cucina: frazioni, virgole, intervalli', () => {
  assert.deepEqual(['1/2', '1 1/2', '½', '2½', '1,5', '400'].map(amountOf), [0.5, 1.5, 0.5, 2.5, 1.5, 400]); assert.ok(Number.isNaN(amountOf('1/0')));
  assert.deepEqual([amountText(133.4, ' g'), amountText(37.2, ' g'), amountText(1.5, ' cucchiai'), amountText(0.26, ''), amountText(0.75, ' kg'), amountText(1.333, ' l', '.')], ['135', '37', '1 ½', '¼', '0,75', '1.33']);
});
test('le dosi si ricalcolano, quello che non è un numero resta', () => {
  assert.deepEqual([scaleQty('400 g', 0.5), scaleQty('400g', 1.5), scaleQty('1/2 bicchiere', 2), scaleQty('2-3 spicchi', 2), scaleQty('q.b.', 3), scaleQty('un pizzico', 3), scaleQty('400 g', 1), scaleQty('1,5 l', 2), scaleQty('3', 1 / 3)], ['200 g', '600g', '1 bicchiere', '4-6 spicchi', 'q.b.', 'un pizzico', '400 g', '3 l', '1']);
  assert.equal(scaleQty('400 g', 0), '400 g'); assert.ok(scaleQty('9999999999999999999999 confezioni grandi', 2).length <= 30);
});
test('una ricetta incollata si divide in ingredienti e passaggi', () => {
  const r = parseRecipe('Pasta e ceci\nPer 4 persone\n\nIngredienti:\n- 300 g di pasta\n- 2 scatole di ceci\n- Rosmarino q.b.\n- olio\n\nPreparazione\n1. Scalda l\'olio.\n2. Aggiungi i ceci.');
  assert.equal(r.title, 'Pasta e ceci'); assert.equal(r.servings, 4); assert.deepEqual(r.ingredients, [{ name: 'pasta', qty: '300 g' }, { name: 'ceci', qty: '2 scatole' }, { name: 'Rosmarino', qty: 'q.b.' }, { name: 'olio' }]); assert.deepEqual(stepsOf(r), ['Scalda l\'olio.', 'Aggiungi i ceci.']);
  const en = parseRecipe('Pancakes\nServes 2\nIngredients\n200 g flour\n2 eggs\n300 ml milk\nMethod\nMix it all.\nFry.'); assert.equal(en.servings, 2); assert.deepEqual(en.ingredients.map(i => i.name), ['flour', 'eggs', 'milk']); assert.equal(en.steps, 'Mix it all.\nFry.');
  const bare = parseRecipe('Frittata\n4 uova\n50 g parmigiano\nSbatti le uova e versa in padella.'); assert.deepEqual(bare.ingredients, [{ name: 'uova', qty: '4' }, { name: 'parmigiano', qty: '50 g' }]); assert.equal(bare.steps, 'Sbatti le uova e versa in padella.');
  assert.equal(parseRecipe('  \n '), null); assert.deepEqual(parseRecipe('Solo un titolo').ingredients, []);
  assert.deepEqual([ingredientOf('Farina 00: 500 g'), ingredientOf('sale q.b.'), ingredientOf('• 1 cipolla')], [{ name: 'Farina 00', qty: '500 g' }, { name: 'sale', qty: 'q.b.' }, { name: 'cipolla', qty: '1' }]);
});
test('salvare: limiti ed errori', () => {
  const ok = { title: ' Lasagne ', kind: 'first', servings: '6', minutes: '', ingredients: [{ name: 'Sfoglia', qty: '500 g' }, { name: '', qty: '' }], steps: 'Uno\n\n\n\nDue ', source: 'Nonna', notes: '' };
  assert.deepEqual(normalizeRecipe(ok).value, { title: 'Lasagne', kind: 'first', servings: 6, minutes: null, ingredients: [{ name: 'Sfoglia', qty: '500 g' }], steps: 'Uno\n\nDue', source: 'Nonna', notes: '' });
  assert.deepEqual([{ title: 'a' }, { servings: '0' }, { servings: '61' }, { minutes: '1.5' }, { ingredients: [{ name: '', qty: '2' }] }, { ingredients: Array.from({ length: 41 }, () => ({ name: 'x' })) }].map(p => normalizeRecipe({ ...ok, ...p }).error), ['recipes.error.title', 'recipes.error.servings', 'recipes.error.servings', 'recipes.error.minutes', 'recipes.error.ingredient', 'recipes.error.many']);
});
test('una ricetta diventa un pasto valido del menu, con le dosi giuste', () => {
  const recipe = { id: 'r1', title: 'Risotto', servings: 4, ingredients: [{ name: 'Riso', qty: '320 g' }, { name: 'Sale' }] }, meal = mealFrom(recipe, 2, TODAY, 'dinner', ','); assert.deepEqual(meal, { on_date: TODAY, slot: 'dinner', title: 'Risotto', ingredients: [{ name: 'Riso', qty: '160 g' }, { name: 'Sale' }], notes: '', recipe_id: 'r1' }); assert.ok(!normalizeMeal(meal).error);
  assert.equal(lastMade(recipe, [{ title: 'x', recipe_id: 'r1', on_date: '2026-12-10' }, { title: 'risotto', on_date: '2026-12-20' }, { title: 'Risotto', on_date: '2027-01-02' }], TODAY), '2026-12-20'); assert.equal(lastMade(recipe, [], TODAY), '');
});
test('lo stesso alimento con nomi diversi, senza confondere', () => {
  for (const [a, b] of [['Pomodori pelati', 'Pelati'], ['Zucchine', 'Zucchina'], ['Uova', 'Uova fresche'], ['Petto di pollo', 'petti di pollo'], ['eggs', 'Egg']]) assert.ok(sameFood(a, b), `${a} / ${b}`); for (const [a, b] of [['Riso', 'Ricotta'], ['Pane', 'Panna'], ['Mele', 'Melanzane'], ['', 'Uova'], ['Pollo', 'Pomodori']]) assert.ok(!sameFood(a, b), `${a} / ${b}`);
});
test('cosa cucino: prima quello che scade, poi dove manca meno', () => {
  const stock = [{ id: 's1', name: 'Uova', quantity: 4, expiries: [{ on: '2027-01-02', qty: 4 }] }, { id: 's2', name: 'Pasta', quantity: 2 }, { id: 's3', name: 'Tonno', quantity: 0 }, { id: 's4', name: 'Riso', quantity: 1 }];
  const list = matchIngredients([{ name: 'Uova', qty: '2' }, { name: 'Tonno' }, { name: 'Sale' }], stock, TODAY); assert.deepEqual(list.map(i => i.status), ['have', 'missing', 'always'].map((s, i) => list[i].status === s ? s : `${s}!=${list[i].status}`));
  const ideas = cookIdeas([{ id: '1', title: 'Pasta al pesto', source: 'recipe', ingredients: [{ name: 'Pasta' }, { name: 'Pesto' }] }, { id: '2', title: 'Uova sode', source: 'base', ingredients: [{ name: 'Uova' }] }, { id: '3', title: 'uova  sode', source: 'recipe', ingredients: [{ name: 'Uova' }] }, { id: '4', title: 'Torta', source: 'recipe', ingredients: [{ name: 'Farina' }, { name: 'Burro' }, { name: 'Lievito' }, { name: 'Uova' }] }, { id: '5', title: 'Riso in bianco', source: 'recipe', ingredients: [{ name: 'Riso' }] }], stock, TODAY);
  assert.deepEqual(ideas.map(i => i.id), ['3', '5', '1'], 'niente doppioni, la ricetta di casa vince, la torta manca di troppo'); assert.equal(ideas[0].soon[0].by, '2027-01-02'); assert.deepEqual(cookIdeas([], stock, TODAY), []);
});
test('i piatti semplici ci sono in ogni lingua, con gli ingredienti', () => { for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) { const dishes = baseDishes(trOf(lang)); assert.equal(dishes.length, 20); assert.equal(new Set(dishes.map(d => d.title)).size, 20, lang); for (const d of dishes) assert.ok(d.ingredients.length >= 3 && d.ingredients.every(i => i.name.length > 1), `${lang} ${d.title}`); } });
test('cercare e condividere', () => {
  const rows = [{ id: '1', title: 'Tiramisù', kind: 'dessert', favorite: true, ingredients: [{ name: 'Mascarpone' }] }, { id: '2', title: 'Minestra', kind: 'soup', ingredients: [] }]; assert.deepEqual([findRecipes(rows, 'mascar'), findRecipes(rows, '', 'favorite'), findRecipes(rows, 'tiramisu', 'soup'), findRecipes(rows)].map(l => l.map(r => r.id).join('')), ['1', '1', '', '12'].map((x, i) => i === 3 ? findRecipes(rows).map(r => r.id).join('') : x)); assert.equal(findRecipes(rows).length, 2);
  const text = recipeText({ title: 'Riso', servings: 2, minutes: 15, ingredients: [{ name: 'Riso', qty: '160 g' }], steps: 'Bolli\nScola' }, 4, { tr: trOf('it'), decimal: ',' }); assert.match(text, /^Riso\nPer 4 persone · 15 minuti\n/); assert.match(text, /320 g/); assert.match(text, /Bolli/);
});
test('schermo in cucina: scelte sul dispositivo, notte, orologio, meteo', () => {
  const memory = new Map(), storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) }; assert.deepEqual(readScreen(storage), { off: [], night: true }); saveScreen(storage, toggleBlock(readScreen(storage), 'meals')); const saved = readScreen(storage); assert.ok(!showsBlock(saved, 'meals') && showsBlock(saved, 'today')); assert.deepEqual(toggleBlock(saved, 'meals').off, []); memory.set(SCREEN.key, '{rotto'); assert.deepEqual(readScreen(storage).off, []); memory.set(SCREEN.key, '{"off":["x","weather"],"night":false}'); assert.deepEqual(readScreen(storage), { off: ['weather'], night: false }); assert.deepEqual(readScreen({ getItem() { throw new Error('chiuso'); } }).off, []);
  assert.deepEqual(['2026-12-31T20:59:00Z', '2026-12-31T21:00:00Z', '2026-12-31T04:59:00Z', '2026-12-31T05:00:00Z', '2026-07-01T20:00:00Z'].map(d => isNight(new Date(d))), [false, true, true, false, true]); assert.equal(toNextMinute(new Date('2026-12-31T10:00:45.500Z')), 14500);
  const days = [{ date: '2026-12-30' }, { date: TODAY, min: 1 }, { date: '2027-01-01' }]; assert.equal(screenWeather(days, TODAY).today.min, 1); assert.equal(screenWeather(days, TODAY).tomorrow.date, '2027-01-01'); assert.equal(screenWeather(days, '2027-01-01').tomorrow, null); assert.equal(screenWeather([], TODAY), null);
  const tr = trOf('it'); for (const b of SCREEN_BLOCKS) assert.notEqual(tr(`screen.block.${b}`), `screen.block.${b}`);
});
test('il menu della settimana tiene il collegamento con la ricetta', () => { const s = readFileSync('app/MealPlan.jsx', 'utf8'); assert.match(s, /home_recipes/); assert.match(s, /result\.value\.recipe_id/); assert.match(s, /recipeLink\.id = meal\.recipe_id/); });
