// Ricettario di famiglia e «Cosa cucino con quello che c'è» (scelte dell'utente del 31 dicembre 2026, giro 34; migrate_v136). Funzioni pure
// per app/Recipes.jsx. Gli ingredienti sono quelli del menu della settimana ({ name, qty }): una ricetta diventa un pasto senza riscriverla.
// - Le dosi si ricalcolano sul numero scritto nella quantità («400 g», «1/2 bicchiere», «2-3»); «q.b.» resta com'è.
// - Una ricetta incollata si divide in ingredienti e passaggi con regole semplici: quello che non si capisce si corregge a mano.
// - Che cosa cucinare: prima i piatti che usano quello che scade, poi quelli a cui manca meno. Il confronto è per nome, e la pagina
//   dice sempre quale scorta ha riconosciuto.
import { addDaysISO } from './dates.mjs';
import { titleKey } from './stock.mjs';
import { lotsOf } from './food.mjs';

export const RECIPE_KINDS = Object.freeze(['first', 'main', 'single', 'side', 'soup', 'dessert', 'bread', 'breakfast', 'sauce', 'other']);
export const RECIPE_LIMITS = Object.freeze({ rows: 1000, title: 120, ingredients: 40, name: 80, qty: 30, steps: 6000, source: 300, notes: 600, servings: 60, minutes: 4320 });
export const COOK = Object.freeze({ soonDays: 5, missing: 2, shown: 6, base: 20 });
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const lines = value => String(value ?? '').replace(/\r/g, '').split('\n').map(l => l.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim());

// ===== Dosi =====
const HALVES = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }, NUM = '(?:\\d+\\s*[½¼¾⅓⅔]|\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?|[½¼¾⅓⅔])';
const START = new RegExp(`^(${NUM})(?:\\s*(-|–|a|to|bis|à|o)\\s*(${NUM}))?(.*)$`, 'i');
export function amountOf(text) {
  const t = String(text).trim(); let m;
  if ((m = /^(\d+)?\s*([½¼¾⅓⅔])$/.exec(t))) return Number(m[1] || 0) + HALVES[m[2]];
  if ((m = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(t))) return Number(m[3]) ? Number(m[1] || 0) + Number(m[2]) / Number(m[3]) : NaN;
  return Number(t.replace(',', '.'));
}
const METRIC = /^\s*(?:g|gr|grammi|grams?|gramos|grammes?|gramm|gramas|ml|cl|dl)\b/i;
// Il numero come lo si scrive in cucina: grammi e millilitri interi, il resto in quarti.
export function amountText(value, unit = '', decimal = ',') {
  if (!(value > 0)) return '0';
  if (METRIC.test(unit)) return String(value >= 100 ? Math.round(value / 5) * 5 : Math.max(1, Math.round(value)));
  if (value >= 10) return String(Math.round(value));
  const quarters = Math.max(1, Math.round(value * 4)), whole = Math.floor(quarters / 4), rest = ['', '¼', '½', '¾'][quarters % 4];
  if (/^\s*(?:kg|l|lt|litri|litro|liters?|litres?|liter|litros?)\b/i.test(unit)) return String(Math.round(value * 100) / 100).replace('.', decimal);
  return `${whole || ''}${whole && rest ? ' ' : ''}${rest}`;
}
export function scaleQty(qty, factor, decimal = ',') {
  const text = clean(qty, 60), m = START.exec(text); if (!m || !(factor > 0) || factor === 1) return text;
  const from = amountOf(m[1]), to = m[3] ? amountOf(m[3]) : null; if (!Number.isFinite(from) || (m[3] && !Number.isFinite(to))) return text;
  return `${amountText(from * factor, m[4], decimal)}${to ? `${m[2].length > 1 || /[a-zà]/i.test(m[2]) ? ` ${m[2]} ` : m[2]}${amountText(to * factor, m[4], decimal)}` : ''}${m[4]}`.slice(0, RECIPE_LIMITS.qty);
}
export const scaled = (recipe, servings, decimal) => (recipe.ingredients || []).map(i => ({ name: i.name, qty: i.qty ? scaleQty(i.qty, servings / (recipe.servings || servings), decimal) : '' }));
export const stepsOf = recipe => lines(recipe.steps).filter(Boolean).map(l => l.replace(/^(?:\d{1,2}[.)]|[-•*])\s*/, ''));

// ===== Una ricetta incollata =====
const UNIT = '(?:g|gr|grammi|kg|ml|cl|dl|l|lt|litr[io]|cucchiai(?:ni|no|o)?|tazz(?:a|e|ina|ine)|bicchier(?:e|i|ino|ini)|spicchi(?:o)?|pizzic(?:o|hi)|fett(?:a|e)|fogli(?:a|e)|ramett(?:o|i)|bustin(?:a|e)|vasett(?:o|i)|scatol(?:a|e)|confezion(?:e|i)|noc(?:e|i)|mazz(?:o|etto)|grams?|tbsp|tsp|tablespoons?|teaspoons?|cups?|oz|lb|cloves?|pinch(?:es)?|slices?|gramos|cucharad(?:a|as)|cucharadit(?:a|as)|tazas?|dientes?|pizcas?|vasos?|grammes?|cuill(?:è|e)res?(?: à (?:soupe|café))?|c\\. à [sc]\\.|tasses?|gousses?|pincées?|tranches?|verres?|gramm|el|tl|esslöffel|teelöffel|tassen?|zehen?|prisen?|scheiben?|becher|päckchen|gramas|colher(?:es)?(?: de (?:sopa|chá))?|chávenas?|dentes?|pitadas?|copos?)';
const OF = "(?:di |d['’]|del |della |dello |dei |degli |delle |of |de |du |des |da |do )", TASTE = '(?:q\\.? ?b\\.?|quanto basta|to taste|al gusto|c\\/n|à (?:votre )?goût|nach geschmack|a gosto|q\\.? ?s\\.?)';
const FIRST = new RegExp(`^(${NUM}(?:\\s*(?:-|–|a|to|bis|à)\\s*${NUM})?(?:\\s*${UNIT}(?![\\p{L}]))?)\\.?\\s+(?:${OF})?(.{2,})$`, 'iu'), LAST = new RegExp(`^(.{2,}?)[\\s:,–-]+(${NUM}(?:\\s*(?:-|–)\\s*${NUM})?(?:\\s*${UNIT}(?![\\p{L}]))?)\\.?$`, 'iu'), SOME = new RegExp(`^(.{2,}?)[\\s:,–-]+(${TASTE})$`, 'iu');
export function ingredientOf(line) {
  const text = clean(String(line).replace(/^\s*(?:[-•*▢□·]|\[ ?\])\s*/, ''), 160); let m; if (!text) return null;
  const made = (name, qty) => ({ name: clean(name.replace(/[;.,]$/, ''), RECIPE_LIMITS.name), ...(qty ? { qty: clean(qty, RECIPE_LIMITS.qty) } : {}) });
  if ((m = SOME.exec(text))) return made(m[1], m[2]); if ((m = FIRST.exec(text))) return made(m[2], m[1]); if ((m = LAST.exec(text))) return made(m[1], m[2]); return made(text, '');
}
const HEAD = { ingredients: /^(?:gli )?(?:ingredienti|ingredients|ingredientes|ingrédients|zutaten)\b/i, steps: /^(?:(?:la )?preparazione|(?:il )?procedimento|come si (?:fa|prepara)|method|instructions|directions|preparation|steps|preparación|elaboración|preparo|modo de (?:preparo|preparação)|préparation|étapes|recette|zubereitung|anleitung|preparação)\b/i };
const FOR = /(?:(?:per|for|para|pour|für)\s+)?(\d{1,2})\s*(?:persone|porzioni|servings?|people|personas|raciones|personnes|portions?|personen|portionen|pessoas|porções)/i, SERVES = /^\s*(?:serves|servings|porzioni|persone|dosi(?: per)?|raciones|portions?|portionen|personnes|porções|para)\s*:?\s*(\d{1,2})\b/im;
export function parseRecipe(text) {
  const all = lines(text).filter(Boolean); if (!all.length) return null;
  const headIn = all.findIndex(l => HEAD.ingredients.test(l) && l.length < 80), headSteps = all.findIndex((l, i) => i > headIn && HEAD.steps.test(l) && l.length < 60), top = all.slice(0, 12).join('\n'), servings = Number((FOR.exec(top) || SERVES.exec(top))?.[1]) || null;
  const looks = l => l.length <= 90 && (/^\s*[-•*▢□·]/.test(l) || FIRST.test(l) || LAST.test(l) || SOME.test(l));
  let from = headIn >= 0 ? headIn + 1 : all.findIndex((l, i) => i > 0 && looks(l)), to = headSteps >= 0 ? headSteps : -1; const title = headIn === 0 || from === 0 ? '' : clean(all[0], RECIPE_LIMITS.title); if (from < 0) from = all.length;
  if (to < 0) { to = from; while (to < all.length && (looks(all[to]) || (headIn >= 0 && all[to].length <= 40 && !/[.!]$/.test(all[to])))) to += 1; }
  const list = all.slice(from, to).filter(l => !SERVES.test(l)).filter(l => !FOR.test(l) || l.replace(FOR, '').trim().length > 6).map(ingredientOf).filter(Boolean), steps = (headSteps >= 0 ? all.slice(headSteps + 1) : from === all.length ? all.slice(1) : all.slice(to)).join('\n');
  return { title, servings, ingredients: list.slice(0, RECIPE_LIMITS.ingredients), steps: steps.slice(0, RECIPE_LIMITS.steps) };
}

// ===== Salvare =====
const whole = (text, min, max) => { const t = String(text ?? '').trim(); if (!t) return null; const n = Number(t); return Number.isInteger(n) && n >= min && n <= max ? n : NaN; };
export function normalizeRecipe(form = {}) {
  const title = clean(form.title, RECIPE_LIMITS.title); if (title.length < 2) return { error: 'recipes.error.title' };
  const servings = whole(form.servings, 1, RECIPE_LIMITS.servings), minutes = whole(form.minutes, 1, RECIPE_LIMITS.minutes); if (!servings) return { error: 'recipes.error.servings' }; if (Number.isNaN(minutes)) return { error: 'recipes.error.minutes' };
  const ingredients = []; for (const i of form.ingredients || []) { const name = clean(i?.name, RECIPE_LIMITS.name), qty = clean(i?.qty, RECIPE_LIMITS.qty); if (!name) { if (qty) return { error: 'recipes.error.ingredient' }; continue; } ingredients.push(qty ? { name, qty } : { name }); } if (ingredients.length > RECIPE_LIMITS.ingredients) return { error: 'recipes.error.many' };
  const steps = lines(form.steps).join('\n').replace(/\n{3,}/g, '\n\n').trim(); if (steps.length > RECIPE_LIMITS.steps) return { error: 'recipes.error.steps' };
  return { value: { title, kind: RECIPE_KINDS.includes(form.kind) ? form.kind : 'other', servings, minutes, ingredients, steps, source: clean(form.source, RECIPE_LIMITS.source), notes: clean(form.notes, RECIPE_LIMITS.notes) } };
}
// La ricetta da aprire arrivando dal menu della settimana.
export const recipeLink = { id: '' };
export const mealFrom = (recipe, servings, on_date, slot, decimal) => ({ on_date, slot, title: recipe.title, ingredients: scaled(recipe, servings, decimal).map(i => (i.qty ? i : { name: i.name })), notes: '', recipe_id: recipe.id });
// L'ultima volta che un piatto è stato nel menu (per collegamento o per nome), fino a oggi.
export function lastMade(recipe, meals = [], today) { const key = titleKey(recipe.title); return meals.filter(m => m.on_date <= today && (m.recipe_id === recipe.id || titleKey(m.title) === key)).reduce((last, m) => (m.on_date > last ? m.on_date : last), ''); }
export function findRecipes(recipes = [], query = '', kind = '') { const words = titleKey(query).split(' ').filter(Boolean); return recipes.filter(r => (kind === '' || (kind === 'favorite' ? r.favorite : r.kind === kind)) && words.every(w => titleKey([r.title, r.source, ...(r.ingredients || []).map(i => i.name)].join(' ')).includes(w))).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title)); }

// ===== Cosa cucino =====
const SMALL = new Set('di del dello della dei degli delle da al alla con in per e il lo la i gli le un una senza of the with and in de del la las los el con sin y du des le les un une au aux à avec et sans mit und ohne von der die das do da dos das com sem fresco freschi fresca fresche fresh frisch frische frais fraîche fraiche intero intera interi integrale biologico bio surgelati surgelato congelato frozen grande piccolo grandi piccoli'.split(' '));
const stem = w => (w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w), wordsOf = t => titleKey(t).split(/[^\p{L}\p{N}]+/u).filter(w => w && !SMALL.has(w) && !/^\d+[a-z]*$/.test(w)).map(stem);
// «Pomodori pelati» e «Pelati», «Zucchine» e «Zucchina»: tutte le parole di uno stanno nell'altro.
export function sameFood(a, b) { const x = wordsOf(a), y = wordsOf(b); if (!x.length || !y.length) return false; const inside = (p, q) => p.every(w => q.some(z => z === w || (w.length > 3 && z.length > 3 && (z.startsWith(w) || w.startsWith(z))))); return inside(x, y) || inside(y, x); }
// Quello che in casa c'è sempre: non si conta tra le cose che mancano.
const ALWAYS = 'sale pepe acqua olio zucchero|salt pepper water oil sugar|sal pimienta agua aceite azucar|sel poivre eau huile sucre|salz pfeffer wasser ol zucker|sal pimenta agua azeite oleo acucar'.split(/[ |]/).map(stem);
const always = name => { const w = wordsOf(name); return w.length > 0 && ALWAYS.includes(w[0]); };
const inHouse = stock => stock.filter(s => Number(s.quantity) > 0);
export function useBy(item, today, days = COOK.soonDays) { const first = lotsOf(item).map(l => l.on).sort()[0]; return first && first <= addDaysISO(today, days) ? first : ''; }
export function matchIngredients(ingredients = [], stock = [], today) { const have = inHouse(stock); return ingredients.map(i => { const item = have.find(s => titleKey(s.name) === titleKey(i.name)) || have.find(s => sameFood(s.name, i.name)) || null; return { ...i, item, by: item ? useBy(item, today) : '', status: item ? 'have' : always(i.name) ? 'always' : 'missing' }; }); }
// dishes: { id, title, ingredients, source: 'recipe' | 'meal' | 'base' }. Si propone un piatto se in casa c'è almeno una cosa e ne mancano poche.
export function cookIdeas(dishes = [], stock = [], today, { missing = COOK.missing } = {}) {
  const seen = new Set(), rank = { recipe: 0, meal: 1, base: 2 };
  return dishes.filter(d => (d.ingredients || []).length).sort((a, b) => rank[a.source] - rank[b.source]).filter(d => { const k = titleKey(d.title); if (seen.has(k)) return false; seen.add(k); return true; })
    .map(d => { const list = matchIngredients(d.ingredients, stock, today), have = list.filter(i => i.status === 'have'), soon = have.filter(i => i.by); return { ...d, have, soon, missing: list.filter(i => i.status === 'missing'), first: soon.map(i => i.by).sort()[0] || '' }; })
    .filter(d => d.have.length && d.missing.length <= missing && d.have.length >= d.missing.length).sort((a, b) => b.soon.length - a.soon.length || (a.first || '9').localeCompare(b.first || '9') || a.missing.length - b.missing.length || rank[a.source] - rank[b.source] || b.have.length - a.have.length || a.title.localeCompare(b.title));
}
// I piatti semplici già pronti: «Titolo|ingrediente|ingrediente».
export const baseDishes = tr => Array.from({ length: COOK.base }, (_, i) => { const [title, ...rest] = tr(`recipes.base.${i + 1}`).split('|'); return { id: `base-${i + 1}`, title, ingredients: rest.map(name => ({ name })), source: 'base' }; });
export function recipeText(recipe, servings, { tr, decimal } = {}) { return [recipe.title, [tr('recipes.for', { count: servings }), recipe.minutes ? tr('recipes.minutes', { count: recipe.minutes }) : ''].filter(Boolean).join(' · '), '', ...scaled(recipe, servings, decimal).map(i => `- ${[i.name, i.qty].filter(Boolean).join(': ')}`), '', ...stepsOf(recipe).map((s, i) => `${i + 1}. ${s}`), recipe.notes ? `\n${recipe.notes}` : ''].join('\n').trim(); }
