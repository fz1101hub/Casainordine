import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALWAYS_SHOWN, ESSENTIAL, MENU_IDS, MENU_LIMITS, findSections, menuView, moveFavorite, normalizeMenu, onlyEssential, readMenuCopy, sameMenu, saveMenuCopy, setShown, showAll, toggleFavorite } from '../lib/menu-preferences.mjs';
import { forgetHomePreferences, readHomePreferences } from '../lib/home-preferences-read.mjs';
import { MENU_GROUPS, MENU_TOP } from '../lib/menu-groups.mjs';
import { translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)) }; };
const placed = view => [...view.home, ...view.favorites, ...view.top, ...view.groups.flatMap(g => g.items), ...view.bottom];

test('senza preferenze il menu è completo e ogni voce c\'è una volta', () => {
  for (const nothing of [null, undefined, {}, { menu_favorites: null, menu_hidden: 'bills' }]) {
    const view = menuView(nothing);
    assert.deepEqual(placed(view), [...MENU_TOP, ...MENU_GROUPS.flatMap(g => g.items), 'settings']);
    assert.equal(view.hiddenCount, 0);
  }
});

test('preferiti in alto nell\'ordine scelto, nascoste fuori, nessun doppione', () => {
  const view = menuView({ menu_favorites: ['shopping', 'agenda', 'bills'], menu_hidden: ['fraud', 'year', ...MENU_GROUPS.find(g => g.id === 'tools').items] });
  assert.deepEqual(view.home, ['dashboard']);
  assert.deepEqual(view.favorites, ['shopping', 'agenda', 'bills']);
  assert.deepEqual(view.top, ['overview', 'control'], 'l\'Agenda è già tra i preferiti, il resoconto è nascosto');
  assert.equal(view.groups.some(g => g.id === 'tools'), false, 'un gruppo senza voci non si vede');
  assert.equal(view.groups.find(g => g.id === 'money').items.includes('bills'), false);
  assert.equal(new Set(placed(view)).size, placed(view).length);
  assert.equal(view.hiddenCount, 2 + MENU_GROUPS.find(g => g.id === 'tools').items.length);
});

test('una sezione nascosta ma aperta si vede finché ci si resta', () => {
  const prefs = { favorites: [], hidden: ['fraud', 'year'] };
  assert.ok(placed(menuView(prefs, 'fraud')).includes('fraud'));
  assert.ok(menuView(prefs, 'year').top.includes('year'));
  assert.equal(placed(menuView(prefs, 'bills')).includes('fraud'), false);
  assert.equal(menuView(prefs, 'fraud').hiddenCount, 2, 'il conto non cambia');
});

test('dati sporchi: sconosciute, doppie, fisse e troppe si scartano', () => {
  const clean = normalizeMenu({ menu_favorites: ['bills', 'bills', 'boh', 'dashboard', 7, null, 'tasks'], menu_hidden: ['settings', 'dashboard', 'bills', 'radar', 'radar'] });
  assert.deepEqual(clean, { favorites: ['bills', 'tasks'], hidden: ['radar'] });
  assert.equal(normalizeMenu({ favorites: MENU_IDS }).favorites.length, MENU_LIMITS.favorites);
});

test('modifiche: stella, spunta, ordine', () => {
  let prefs = toggleFavorite(null, 'bills');
  prefs = toggleFavorite(prefs, 'shopping');
  assert.deepEqual(prefs.favorites, ['bills', 'shopping']);
  assert.deepEqual(moveFavorite(prefs, 'shopping', -1).favorites, ['shopping', 'bills']);
  assert.deepEqual(moveFavorite(prefs, 'shopping', 1).favorites, ['bills', 'shopping'], 'già in fondo');
  assert.deepEqual(moveFavorite(prefs, 'radar', 1).favorites, ['bills', 'shopping']);
  assert.deepEqual(setShown(prefs, 'bills', false), { favorites: ['shopping'], hidden: ['bills'] }, 'nascosta: non è più preferita');
  assert.deepEqual(toggleFavorite({ favorites: [], hidden: ['bills'] }, 'bills'), { favorites: ['bills'], hidden: [] }, 'preferita: non è più nascosta');
  assert.deepEqual(toggleFavorite(prefs, 'bills').favorites, ['shopping']);
  for (const id of ALWAYS_SHOWN) { assert.deepEqual(setShown(prefs, id, false), prefs); assert.deepEqual(toggleFavorite(prefs, id), prefs); }
  let many = null; for (const id of ['bills', 'utilities', 'tasks', 'shopping', 'stock', 'waste', 'garden', 'pets', 'health']) many = toggleFavorite(many, id);
  assert.equal(many.favorites.length, 8);
  assert.equal(many.favorites.includes('health'), false, 'il nono non entra e non butta fuori nessuno');
});

test('solo l\'essenziale e mostra tutto', () => {
  assert.ok(ESSENTIAL.every(id => MENU_IDS.includes(id)));
  assert.ok(ALWAYS_SHOWN.every(id => ESSENTIAL.includes(id)));
  const few = onlyEssential({ favorites: ['pets'], hidden: [] });
  assert.deepEqual([...placed(menuView(few))].sort(), [...ESSENTIAL, 'pets'].sort());
  assert.deepEqual(showAll(few), { favorites: ['pets'], hidden: [] });
  assert.ok(sameMenu({ menu_favorites: ['pets'] }, { favorites: ['pets'], hidden: [] }));
});

test('la copia nel browser vale solo per la stessa persona', () => {
  const s = memory();
  saveMenuCopy(s, 'anna', { favorites: ['bills'], hidden: ['radar'] });
  assert.deepEqual(readMenuCopy(s, 'anna'), { favorites: ['bills'], hidden: ['radar'] });
  assert.equal(readMenuCopy(s, 'bruno'), null);
  s.setItem('cio-menu-su-misura', '{rotto');
  assert.equal(readMenuCopy(s, 'anna'), null);
  assert.equal(readMenuCopy({ getItem() { throw new Error('x'); } }, 'anna'), null);
  saveMenuCopy({ setItem() { throw new Error('x'); } }, 'anna', null);
});

test('la ricerca trova le sezioni per nome, senza accenti e in ogni lingua', () => {
  const it = id => translate('it', 'nav.' + id), de = id => translate('de', 'nav.' + id);
  assert.equal(findSections('BOLL', it)[0].id, 'bills');
  assert.ok(findSections('eta', it).every(s => MENU_IDS.includes(s.id)));
  assert.deepEqual(findSections('', it), []);
  assert.deepEqual(findSections('a', it), [], 'una lettera sola non basta');
  assert.ok(findSections('garten', de).some(s => s.id === 'garden'));
  assert.ok(findSections('e', it).length <= 5);
});

test('il menu usa le preferenze e il salvataggio tocca solo le sue colonne', () => {
  const page = read('app/MainApp.jsx'), hook = read('app/use-menu-preferences.js');
  assert.match(page, /navigation=menuView\(menuPrefs,tab\)/);
  assert.match(page, /className="nav-customize" onClick=\{customizeMenu\}/);
  assert.match(hook, /upsert\(\{ user_id: owner, menu_favorites: next\.favorites, menu_hidden: packHidden\(next\), updated_at/);
  assert.doesNotMatch(read('app/PersonalizedHome.jsx'), /menu_hidden|menu_favorites/);
  const sql = read('supabase/migrate_v91_menu_su_misura.sql');
  assert.ok(sql.includes(`cardinality(menu_favorites) <= ${MENU_LIMITS.favorites}`));
  for (const id of MENU_IDS) assert.match(id, /^[a-z]{2,20}$/, 'la forma accettata dal database');
});

test('la riga delle preferenze si chiede una volta sola all\'apertura', async () => {
  let asked = 0, answer = { data: { user_id: 'a' }, error: null };
  const q = { select: () => q, eq: () => q, maybeSingle: async () => { asked++; return answer; } }, client = { from: () => q };
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  await Promise.all([readHomePreferences(client, 'a', 40), readHomePreferences(client, 'a', 40)]);
  assert.equal(asked, 1);
  await readHomePreferences(client, 'b', 40); assert.equal(asked, 2, 'un\'altra persona');
  await wait(80); await readHomePreferences(client, 'b'); assert.equal(asked, 3, 'dopo un po\' si rilegge');
  forgetHomePreferences(); await readHomePreferences(client, 'b'); assert.equal(asked, 4, 'dopo un salvataggio anche');
  answer = { data: null, error: { code: 'XX000' } }; forgetHomePreferences();
  await readHomePreferences(client, 'b'); await wait(0); await readHomePreferences(client, 'b');
  assert.equal(asked, 6, 'una lettura non riuscita non si tiene');
});
