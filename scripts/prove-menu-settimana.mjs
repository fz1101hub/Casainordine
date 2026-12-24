// Menu della settimana nel browser con accesso e il Supabase finto (24 dicembre 2026), sotto la lista della spesa:
// - pasto con gli ingredienti; un piatto già fatto ripropone i suoi ingredienti;
// - spesa: già in lista, in casa (Scorte), da comprare (anche finito nelle Scorte); niente nella lista senza
//   conferma; dopo la conferma solo le voci spuntate, con le quantità, e la lista si aggiorna;
// - copia della settimana prima; modifica ed eliminazione; chi legge soltanto non ha i pulsanti; axe.
// Uso: node scripts/prove-menu-settimana.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Menu della settimana');
const tr = (key, params) => translate('it', key, params);
const m = (key, params) => tr(`meals.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [
  { home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' },
]);
fake.seed('home_shopping', [{ id: 's1', home_id: HOME, title: 'Basilico', quantity: '1', checked: false, created_by: A, created_at: '2026-12-20T10:00:00Z' }]);
fake.seed('home_stock_items', [
  { id: 'k1', home_id: HOME, user_id: A, name: 'Pasta', unit: 'kg', quantity: 3, threshold: 1 },
  { id: 'k2', home_id: HOME, user_id: A, name: 'Uova', unit: 'pz', quantity: 1, threshold: 2 },
]);
// Settimana scorsa (dal 14 dicembre): un piatto già fatto, da riusare e copiare.
fake.seed('home_meals', [{ id: 'old1', user_id: A, home_id: HOME, on_date: '2026-12-15', slot: 'dinner', title: 'Risotto ai funghi', ingredients: [{ name: 'Riso', qty: '320 g' }, { name: 'Funghi', qty: '300 g' }], notes: '', created_at: '2026-12-15T10:00:00Z' }]);

const browser = await launch();
// Lunedì 21 dicembre 2026.
const ui = await openPage(browser, { fixedTime: '2026-12-21T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const meals = () => fake.rows('home_meals').filter(r => r.on_date >= '2026-12-21');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.shopping'));
  const plan = main.locator('section.meal-plan');
  await plan.waitFor({ timeout: 10000 });
  check((await text(plan)).includes(m('week', { range: '21 dic – 27 dic 2026' })), 'settimana dal lunedì 21 dicembre');

  // 1. Copia della settimana prima (con conferma).
  await plan.getByRole('button', { name: m('copyPrevious.one') }).click();
  check((await text(page.locator('dialog.app-dialog'))).includes(flat(m('copyConfirm.one'))), 'copia: chiede conferma');
  await ui.confirm();
  check(meals().some(r => r.title === 'Risotto ai funghi' && r.on_date === '2026-12-22' && r.home_id === HOME), 'risotto copiato a martedì 22');

  // 2. Cena di mercoledì con gli ingredienti.
  await plan.getByRole('button', { name: m('addAria', { day: 'mer 23 dic' }) }).click();
  const form = plan.locator('form.meal-form');
  await combo(form, m('slotLabel')).selectOption('dinner');
  await form.getByLabel(m('dish'), { exact: true }).fill('Pasta al pomodoro');
  await form.getByLabel(m('ingredientName', { number: 1 }), { exact: true }).fill('Pasta');
  await form.getByLabel(m('ingredientQty', { number: 1 }), { exact: true }).fill('500 g');
  await form.getByRole('button', { name: m('addIngredient') }).click();
  await form.getByLabel(m('ingredientName', { number: 2 }), { exact: true }).fill('Passata di pomodoro');
  await form.getByRole('button', { name: m('addIngredient') }).click();
  await form.getByLabel(m('ingredientName', { number: 3 }), { exact: true }).fill('basilico');
  await form.getByRole('button', { name: m('save') }).click();
  await page.waitForTimeout(1000);
  const dinner = meals().find(r => r.title === 'Pasta al pomodoro');
  check(dinner?.on_date === '2026-12-23' && dinner.slot === 'dinner' && JSON.stringify(dinner.ingredients) === JSON.stringify([{ name: 'Pasta', qty: '500 g' }, { name: 'Passata di pomodoro' }, { name: 'basilico' }]), 'cena salvata con gli ingredienti');

  // 3. Piatto già fatto: gli ingredienti tornano da soli.
  await plan.getByRole('button', { name: m('addAria', { day: 'gio 24 dic' }) }).click();
  await plan.locator('form.meal-form').getByLabel(m('dish'), { exact: true }).fill('Risotto ai funghi');
  check(await plan.locator('form.meal-form').getByLabel(m('ingredientName', { number: 2 }), { exact: true }).inputValue() === 'Funghi', 'il risotto ripropone riso e funghi');
  await plan.locator('form.meal-form').getByLabel(m('ingredientName', { number: 2 }), { exact: true }).fill('Uova');
  await plan.locator('form.meal-form').getByLabel(m('ingredientQty', { number: 2 }), { exact: true }).fill('2');
  await plan.locator('form.meal-form').getByRole('button', { name: m('save') }).click();
  await page.waitForTimeout(1000);

  // 4. Spesa: lista, Scorte, da comprare; niente senza conferma.
  const shopping = plan.locator('.meal-shopping');
  const shopText = await text(shopping);
  check(shopText.includes(`basilico ${m('status.list')}`) || shopText.includes(m('status.list')), 'basilico: già nella lista');
  check(shopText.includes(`Pasta · 500 g ${m('status.stock')}`), 'pasta: in casa nelle Scorte');
  check(shopText.includes(m('status.low')) && shopText.includes('Uova'), 'uova: da comprare, quasi finite nelle Scorte');
  check(shopText.includes('Riso · 2 × 320 g'), 'riso da comprare per i due risotti (2 × 320 g)');
  const before = fake.rows('home_shopping').length;
  await shopping.getByRole('checkbox', { name: /^Funghi/ }).uncheck().catch(() => {});
  await shopping.getByRole('checkbox', { name: /^Passata di pomodoro/ }).uncheck();
  const addButton = shopping.getByRole('button', { name: /^Aggiungi alla lista/ });
  const label = await addButton.innerText();
  await addButton.click();
  check((await text(page.locator('dialog.app-dialog'))).includes('Uova') && !(await text(page.locator('dialog.app-dialog'))).includes('Passata'), `conferma con l'elenco (${label.trim()})`);
  check(fake.rows('home_shopping').length === before, 'prima della conferma la lista non cambia');
  await ui.confirm();
  await page.waitForTimeout(1000);
  const added = fake.rows('home_shopping').slice(before);
  check(added.some(r => r.title === 'Uova' && r.quantity === '2' && r.home_id === HOME) && added.some(r => r.title === 'Riso' && r.quantity === '2 × 320 g') && !added.some(r => /passata|pasta|basilico/i.test(r.title)),
    `nella lista solo le voci spuntate, con le quantità (${added.map(r => `${r.title} ${r.quantity}`).join(', ')})`);
  check((await text(main)).includes('Uova · 2'), 'la lista della spesa si aggiorna subito');
  check((await text(shopping)).includes(`Uova · 2 ${m('status.list')}`), 'ora le uova risultano già nella lista');

  // 5. Modifica ed eliminazione.
  await plan.getByRole('button', { name: m('editAria', { title: 'Pasta al pomodoro', day: 'mer 23 dic' }) }).click();
  await combo(plan.locator('form.meal-form'), m('slotLabel')).selectOption('lunch');
  await plan.locator('form.meal-form').getByRole('button', { name: m('saveChanges') }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_meals').find(r => r.id === dinner.id)?.slot === 'lunch', 'pasta spostata a pranzo');
  await plan.getByRole('button', { name: m('deleteAria', { title: 'Pasta al pomodoro', day: 'mer 23 dic' }) }).click();
  await ui.confirm();
  check(!fake.rows('home_meals').some(r => r.id === dinner.id), 'pasto eliminato');
  await plan.getByRole('button', { name: m('nextWeek') }).click();
  await page.waitForTimeout(900);
  check((await text(plan)).includes(m('week', { range: '28 dic – 3 gen 2027' })) && (await text(plan)).includes(m('thisWeek')), 'settimana dopo, con «Questa settimana»');

  const axe = await ui.axe();
  check(!axe.length, `axe nel menu della settimana: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // 6. Bruno (sola lettura).
  const viewer = await openPage(browser, { fixedTime: '2026-12-21T09:00:00Z' });
  check(await viewer.login(bruno), 'Bruno entra');
  await viewer.page.locator('select.house-switch').selectOption(HOME);
  await viewer.page.waitForTimeout(1200);
  await viewer.go(tr('nav.shopping'));
  const vplan = viewer.page.locator('main section.meal-plan');
  await vplan.waitFor({ timeout: 10000 });
  await viewer.page.waitForTimeout(800);
  check((await text(vplan)).includes('Risotto ai funghi'), 'Bruno vede il menu');
  check(!(await vplan.getByRole('button', { name: /^Aggiungi/ }).count()) && !(await vplan.getByRole('checkbox').count()), 'Bruno non ha pulsanti né caselle');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
