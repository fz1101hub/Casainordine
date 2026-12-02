// Scorte e lista della spesa tra due persone, nel browser con accesso e il Supabase finto (Prove più
// solide, 7ª parte, 2 dicembre 2026):
// - «−» passa dalla funzione del database (v46_adjust_stock): Anna e Bruno toccano «−» sulla stessa scorta
//   quasi insieme e nessuno dei due tocchi va perso;
// - quando una scorta scende alla soglia lo dice, e la propone per la lista senza aggiungerla da sola;
// - «Metti in lista» (con il nome del prodotto) aggiunge solo quello scelto, «Metti in lista tutte» il
//   resto; quello che è già nella lista (anche scritto in minuscolo) non si ripete;
// - Bruno trova i prodotti nella lista della spesa della casa con la quantità; axe nei due temi.
// Uso: node scripts/prove-scorte.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Scorte e lista della spesa');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `93000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
const item = (n, name, unit, quantity, threshold, usual) => ({ id: id(n), user_id: A, home_id: HOME, name, unit, quantity, threshold, usual_buy: usual, location: '', created_at: '2026-11-01T00:00:00Z' });
fake.seed('home_stock_items', [
  item(1, 'Detersivo', 'pcs', 3, 2, 2),
  item(2, 'Caffè', 'pack', 5, 1, 4),
  item(3, 'Carta igienica', 'roll', 0, 4, 12),
  item(4, 'Sale', 'pack', 1, 1, 1),
]);
fake.seed('home_shopping', [{ id: id(20), home_id: HOME, title: 'carta igienica', quantity: '12 rotoli', checked: false, created_by: B, created_at: '2026-11-30T10:00:00Z' }]);
const stock = name => fake.rows('home_stock_items').find(i => i.name === name);
const shopping = () => fake.rows('home_shopping');

const browser = await launch();
const a = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const b = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const am = a.page.locator('main'), bm = b.page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const proposal = am.locator('.stock-proposal');

try {
  check(await a.login(anna), 'Anna entra');
  await a.page.locator('select.house-switch').selectOption(HOME);
  await a.page.waitForTimeout(1200);
  check(await b.login(bruno), 'Bruno entra');
  await b.page.locator('select.house-switch').selectOption(HOME);
  await b.page.waitForTimeout(1200);
  await a.go(tr('nav.stock'));
  await b.go(tr('nav.stock'));
  await proposal.waitFor({ timeout: 10000 });

  // All'inizio: carta igienica finita (già in lista, scritta in minuscolo) e sale alla soglia.
  const first = await text(proposal);
  check(first.includes('Carta igienica') && first.includes(tr('stock.inList')) && first.includes('Sale') && !first.includes('Detersivo') && !first.includes('Caffè'),
    'da comprare: carta igienica («già nella lista», anche se lì è in minuscolo) e sale; non detersivo e caffè');

  // 1. «−» quasi insieme sul caffè: 5 → 3, nessun tocco perso.
  const lessA = am.getByRole('button', { name: tr('stock.less', { name: 'Caffè' }), exact: true });
  const lessB = bm.getByRole('button', { name: tr('stock.less', { name: 'Caffè' }), exact: true });
  await Promise.all([lessA.click(), lessB.click()]);
  await a.page.waitForTimeout(1000);
  check(Number(stock('Caffè').quantity) === 3, `due «−» quasi insieme sul caffè: 5 → 3 nel database (${stock('Caffè').quantity})`);

  // 2. Il detersivo scende alla soglia: lo dice, e non lo aggiunge da solo.
  const before = shopping().length;
  await am.getByRole('button', { name: tr('stock.less', { name: 'Detersivo' }), exact: true }).click();
  check((await a.toast()).includes(tr('stock.nowLow', { name: 'Detersivo' })), `«${tr('stock.nowLow', { name: 'Detersivo' })}»`);
  check(shopping().length === before && (await text(proposal)).includes('Detersivo'), 'proposto per la lista, ma la lista non cambia da sola');

  // 3. «Metti in lista» per il sale soltanto, poi «Metti in lista tutte» per il resto.
  const addSale = proposal.getByRole('button', { name: tr('stock.addToListNamed', { name: 'Sale' }), exact: true });
  check(await addSale.count() === 1 && await proposal.getByRole('button', { name: tr('stock.addToListNamed', { name: 'Carta igienica' }), exact: true }).count() === 0,
    `pulsante con il nome («${tr('stock.addToListNamed', { name: 'Sale' })}»), niente per quello già in lista`);
  await addSale.click();
  await a.page.waitForTimeout(800);
  check(shopping().length === before + 1 && shopping().some(s => s.title === 'Sale' && s.quantity === '1 confezione' && s.created_by === A && s.home_id === HOME),
    `«Sale» nella lista della casa con «1 confezione» (${JSON.stringify(shopping().map(s => [s.title, s.quantity]))})`);
  const all = proposal.getByRole('button', { name: tr('stock.addAll', { count: 1 }), exact: true });
  const single = proposal.getByRole('button', { name: tr('stock.addToListNamed', { name: 'Detersivo' }), exact: true });
  check(await all.count() === 0 && await single.count() === 1, 'resta solo il detersivo: niente «tutte» per uno solo');
  await single.click();
  await a.page.waitForTimeout(800);
  const titles = shopping().map(s => s.title.toLowerCase()).sort();
  check(JSON.stringify(titles) === JSON.stringify(['carta igienica', 'detersivo', 'sale']), `nella lista una volta sola ciascuno (${titles.join(', ')})`);
  check((await a.toast()).includes(tr('stock.addedOne', { name: 'Detersivo' })), `«${tr('stock.addedOne', { name: 'Detersivo' })}»`);

  const light = await a.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await a.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await a.page.waitForTimeout(300);
  const dark = await a.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await a.page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // 4. Bruno apre la lista della spesa della casa.
  await b.go(tr('nav.shopping'));
  await b.page.waitForTimeout(1200);
  const list = await text(bm);
  check(list.includes('Detersivo') && list.includes('2 pz') && list.includes('Sale') && list.includes('1 confezione') && list.includes('carta igienica'), 'Bruno: detersivo (2 pz), sale (1 confezione) e la carta igienica che aveva scritto');
  check(!a.errors.length && !b.errors.length, `nessun errore nelle pagine${a.errors.length + b.errors.length ? ': ' + [...a.errors, ...b.errors].slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
