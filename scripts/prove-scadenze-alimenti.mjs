// Scadenze degli alimenti nelle Scorte (24 dicembre 2026, giro 11), nel browser con accesso e il Supabase
// finto. Giorno fisso: giovedì 24 dicembre 2026, casa «Casa Rossi».
// - Scorta nuova con due date e i pezzi per ciascuna; errori con le parole dell'app;
// - «Da usare presto» con scaduti e vicini; «−» toglie prima quello che scade prima; «Finito» con «Annulla»;
// - «+» propone di indicare la data dei pezzi nuovi; avviso scelto o nessuno;
// - menu della settimana: «Metti in un pasto» con l'ingrediente già scritto, poi il pasto previsto;
// - Agenda; chi legge soltanto vede le date senza pulsanti; preferenza delle notifiche; axe.
// Uso: node scripts/prove-scadenze-alimenti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Scadenze degli alimenti');
const tr = (key, params) => translate('it', key, params);
const s = (key, params) => tr(`stock.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const item = (id, name, quantity, expiries, extra = {}) => ({ id, user_id: A, home_id: HOME, name, unit: 'pcs', quantity, threshold: 0, usual_buy: 1, location: '', place: 'fridge', expiries, next_expiry: expiries[0]?.on || null, expiry_remind_days: 3, created_at: '2026-12-01T00:00:00Z', ...extra });
fake.seed('home_stock_items', [
  item('latte', 'Latte', 2, [{ on: '2026-12-26', qty: 2 }]),
  item('prosciutto', 'Prosciutto cotto', 1, [{ on: '2026-12-22', qty: 1 }]),
  item('pasta', 'Pasta', 6, [], { place: 'pantry' }),
]);
fake.seed('home_meals', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label) });
const stock = name => fake.rows('home_stock_items').find(i => i.name === name);
const soon = main.locator('.stock-soon');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.stock'));
  await soon.waitFor({ timeout: 10000 });
  let t = await text(soon);
  check(t.includes('Prosciutto cotto') && t.includes(s('expiredOn', { date: '22 dic' })) && t.includes('Latte') && t.includes(s('expiresOn', { date: '26 dic' })) && !t.includes('Pasta'), 'da usare presto: prosciutto scaduto e latte');
  check(t.includes('1169/2011'), 'la differenza tra «entro» e «preferibilmente entro»');

  // 1. Yogurt: 6 pezzi, 2 al 27 dicembre e il resto al 10 gennaio.
  const form = main.locator('form.extra-form').first();
  await form.getByLabel(s('name'), { exact: true }).fill('Yogurt');
  await form.getByLabel(s('quantity'), { exact: true }).fill('6');
  await combo(form, s('place')).selectOption('fridge');
  await form.getByLabel(s('expiryDateOnly'), { exact: true }).fill('2026-12-27');
  await form.getByLabel(s('expiryQtyOnly'), { exact: true }).fill('9');
  await form.getByRole('button', { name: s('save'), exact: true }).click();
  await page.waitForTimeout(500);
  check((await text(toast)).includes(s('error.expiryTooMany')) && !stock('Yogurt'), 'nove con la data su sei: rifiutato con il motivo');
  await form.getByLabel(s('expiryQtyOnly'), { exact: true }).fill('2');
  await form.getByRole('button', { name: s('expiryAdd') }).click();
  await form.getByLabel(s('expiryDate', { row: 2 }), { exact: true }).fill('2027-01-10');
  await combo(form, s('remind')).selectOption('5');
  await form.getByRole('button', { name: s('save'), exact: true }).click();
  await page.waitForTimeout(1200);
  let y = stock('Yogurt');
  check(y && JSON.stringify(y.expiries) === JSON.stringify([{ on: '2026-12-27', qty: 2 }, { on: '2027-01-10', qty: 4 }]) && y.place === 'fridge' && y.expiry_remind_days === 5, `yogurt salvato con due gruppi (${JSON.stringify(y?.expiries)})`);
  check((await text(main)).includes(s('expiriesLine', { list: '27 dic (2), 10 gen 2027 (4)' })), 'le due date nella voce');
  let axe = await ui.axe();
  check(!axe.length, `axe Scorte: ${axe.join(', ') || 'nessun problema'}`);

  // 2. «−»: prima quello che scade prima. Poi «Finito» e «Annulla».
  await main.getByRole('button', { name: s('less', { name: 'Yogurt' }), exact: true }).click();
  await page.waitForTimeout(700);
  check(stock('Yogurt').quantity === 5 && stock('Yogurt').expiries[0].qty === 1, '«−»: un pezzo in meno tra quelli del 27 dicembre');
  await soon.getByRole('button', { name: s('finishedNamed', { name: 'Yogurt', quantity: '1 pz' }), exact: true }).click();
  await page.waitForTimeout(700);
  y = stock('Yogurt');
  check(y.quantity === 4 && y.expiries.length === 1 && y.expiries[0].on === '2027-01-10' && !(await text(soon)).includes('Yogurt'), '«Finito»: via il gruppo del 27, restano i 4 di gennaio');
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Yogurt' }), exact: true }).click();
  await page.waitForTimeout(900);
  y = stock('Yogurt');
  check(y.quantity === 5 && JSON.stringify(y.expiries) === JSON.stringify([{ on: '2026-12-27', qty: 1 }, { on: '2027-01-10', qty: 4 }]) && (await text(soon)).includes('Yogurt'), '«Annulla»: quantità e date come prima');
  await soon.getByRole('button', { name: s('finishedNamed', { name: 'Prosciutto cotto', quantity: '1 pz' }), exact: true }).click();
  await page.waitForTimeout(700);
  check(stock('Prosciutto cotto').quantity === 0 && !stock('Prosciutto cotto').expiries.length && (await text(main.locator('.stock-proposal'))).includes('Prosciutto cotto'), 'prosciutto finito: tra le cose da comprare');

  // 3. «+» sul latte: i pezzi nuovi non hanno data, si può indicarla subito.
  await main.getByRole('button', { name: s('more', { name: 'Latte' }), exact: true }).click();
  await toast.getByRole('button', { name: s('setExpiryNamed', { name: 'Latte' }), exact: true }).click();
  await page.waitForTimeout(500);
  check(await form.getByLabel(s('expiryDate', { row: 1 }), { exact: true }).inputValue() === '2026-12-26' && await form.getByLabel(s('expiryDate', { row: 2 }), { exact: true }).inputValue() === '', 'il modulo ha la data di prima e una riga per i nuovi');
  await form.getByLabel(s('expiryDate', { row: 2 }), { exact: true }).fill('2027-01-02');
  await combo(form, s('remind')).selectOption('');
  await form.getByRole('button', { name: s('update'), exact: true }).click();
  await page.waitForTimeout(1200);
  check(JSON.stringify(stock('Latte').expiries) === JSON.stringify([{ on: '2026-12-26', qty: 2 }, { on: '2027-01-02', qty: 1 }]) && stock('Latte').expiry_remind_days === null, 'latte: 2 al 26 dicembre, 1 al 2 gennaio, nessun avviso');

  // 4. Menu della settimana.
  await ui.go(tr('nav.shopping'));
  const box = main.locator('.meal-soon');
  await box.waitFor({ timeout: 10000 });
  t = await text(box);
  check(t.includes('Latte') && t.includes('2 pz') && t.includes(tr('meals.soonBy', { day: 'sab 26 dic' })) && t.includes('Yogurt'), 'menu: latte e yogurt da usare in settimana');
  await box.getByRole('button', { name: tr('meals.soonUseAria', { name: 'Latte', day: 'sab 26 dic' }), exact: true }).click();
  const meal = main.locator('form.meal-form');
  check(await meal.getByLabel(tr('meals.ingredientName', { number: 1 }), { exact: true }).inputValue() === 'Latte' && await meal.locator('input[type=date]').inputValue() === '2026-12-26', 'il pasto del 26 con il latte già tra gli ingredienti');
  await meal.getByLabel(tr('meals.dish'), { exact: true }).fill('Crema pasticcera');
  await meal.getByRole('button', { name: tr('meals.save'), exact: true }).click();
  await page.waitForTimeout(1200);
  check(fake.rows('home_meals').some(m => m.title === 'Crema pasticcera' && m.ingredients[0].name === 'Latte' && m.ingredients[0].qty === '2 pz'), 'pasto salvato con la quantità');
  check((await text(box)).includes(tr('meals.soonPlanned', { title: 'Crema pasticcera', day: 'sab 26 dic' })) && !(await box.getByRole('button', { name: /Latte/ }).count()), 'il latte ora è previsto nella crema');
  axe = await ui.axe();
  check(!axe.length, `axe menu: ${axe.join(', ') || 'nessun problema'}`);

  // 5. Agenda e preferenza delle notifiche.
  await ui.go(tr('nav.agenda'));
  await main.getByText('Crema pasticcera').first().waitFor({ timeout: 15000 });
  t = await text(main.getByRole('region', { name: /26 dicembre/ }));
  check(t.includes(tr('agenda.kind.food')) && t.includes('Latte'), 'Agenda: il latte scade il 26 dicembre');
  await ui.go(tr('nav.alerts'));
  await main.getByText(tr('extra.alerts.food')).first().waitFor({ timeout: 8000 });
  check(true, 'notifiche: «Alimenti in scadenza» tra le preferenze');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);

  // 6. Bruno legge soltanto.
  const reader = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
  await reader.login(bruno);
  await reader.page.locator('select.house-switch').selectOption(HOME);
  await reader.page.waitForTimeout(1200);
  await reader.go(tr('nav.stock'));
  const rsoon = reader.page.locator('main .stock-soon');
  await rsoon.waitFor({ timeout: 10000 });
  check((await text(rsoon)).includes('Latte') && !(await rsoon.getByRole('button').count()), 'Bruno vede le scadenze, senza pulsanti');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
