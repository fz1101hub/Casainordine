// Prezzi della spesa (26 dicembre 2026, giro 16; migrate_v105), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 10 marzo 2027, casa «Casa Rossi» con tre cose da comprare: Anna può scrivere, Bruno legge.
// - prezzi in due negozi con confezioni diverse: il meno caro al chilo, il suggerimento nella lista, la stima della lista;
// - il modulo resta aperto con lo stesso negozio; un'offerta finita; modifica; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-prezzi-spesa.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Prezzi della spesa');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`prices.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-03-10T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 120 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_shopping', [['1', 'Pasta', '1 kg'], ['2', 'Latte intero', '2'], ['3', 'Pane', '1']].map(([id, title, quantity]) => ({ id: `9c000000-0000-4000-8000-00000000000${id}`, home_id: HOME, title, quantity, checked: false, created_by: A, created_at: `2027-03-0${id}T09:00:00Z` })));
fake.seed('home_price_points', [{ id: '9d000000-0000-4000-8000-000000000001', user_id: B, home_id: HOME, product: 'Olio', shop: 'Lidl', price_cents: 499, amount: 1, unit: 'l', promo: true, seen_on: '2027-01-05', created_at: '2027-01-05T09:00:00Z' }]);
fake.seed('home_recycle_bin', []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .prices'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(600); };
const fill = async ({ product, shop, price, amount, unit }) => { await field(c('product')).fill(product); if (shop) await field(c('shop')).fill(shop); await field(c('price')).fill(price); if (amount) await field(c('amount')).fill(amount); if (unit) await area.locator('.cards-form select').selectOption(unit); };
const rows = () => fake.rows('home_price_points'), group = name => area.locator('.price-groups > li').filter({ has: page.locator('> b', { hasText: new RegExp(`^${name}$`) }) });
const item = title => page.locator('main .hub-item', { hasText: title }).first();

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.shopping')); await area.waitFor({ timeout: 10000 }); await pause(600);
  check((await text(group('Olio'))).includes(c('onlyPromo')), 'un\'offerta di due mesi fa non si confronta più');
  await button(area, c('add')).click(); await fill({ product: 'Pasta', shop: 'Coop', price: '0,95', amount: '500', unit: 'g' });
  check((await text(area)).includes(c('preview', { price: '1,90 €/kg' })), 'mentre si scrive: fa 1,90 € al chilo'); await save();
  check(rows().find(r => r.product === 'Pasta')?.amount === 0.5 && await field(c('shop')).inputValue() === 'Coop' && await field(c('product')).inputValue() === '' && await field(c('product')).evaluate(e => e === document.activeElement), 'salvato in chili; il modulo resta aperto con lo stesso negozio');
  await fill({ product: 'Latte intero', price: '1,60', amount: '1', unit: 'l' }); await save();
  await fill({ product: 'pasta', shop: 'Lidl' , price: '1,60' }); check(await field(c('amount')).inputValue() === '500', 'la confezione si propone come l\'ultima volta'); await field(c('amount')).fill('1'); await area.locator('.cards-form select').selectOption('kg'); await save();
  await fill({ product: 'Latte intero', price: '1,20' }); await save(); await button(area, c('close')).click();
  check(rows().length === 5 && rows().filter(r => r.product === 'Pasta').length === 2, 'quattro prezzi, con i nomi scritti uguali');
  check((await text(group('Pasta'))).includes(c('bestOf', { shop: 'Lidl', price: '1,60 €/kg' })) && (await text(group('Pasta'))).includes(c('saving', { percent: 16 })), 'la pasta costa meno da Lidl, anche se la confezione costa di più');
  check((await text(item('Pasta'))).includes(c('hint', { shop: 'Lidl', price: '1,60 €/kg' })) && !(await text(item('Pane'))).includes('Lidl'), 'e lo dice accanto alla voce della lista');
  const list = await text(area.locator('.price-list-estimate')); check(list.includes(c('listCount', { total: 3, priced: 2 })) && list.includes('4,00 €') && list.includes(c('listGain', { shop: 'Lidl', amount: '1,10 €', other: 'Coop' })), 'la lista: 4,00 € da Lidl, 1,10 in meno che da Coop');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await group('Pasta').locator('summary').click(); await pause(200);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/prezzi.png`, fullPage: true });
  const title = 'Pasta, Coop, 10 mar 2027';
  await button(area, c('editNamed', { title })).click(); await field(c('price')).fill('0,70'); await save(); check(rows().find(r => r.shop === 'Coop' && r.product === 'Pasta').price_cents === 70 && (await text(group('Pasta'))).includes(c('bestOf', { shop: 'Coop', price: '1,40 €/kg' })), 'modificato: ora conviene Coop');
  await button(area, c('deleteNamed', { title })).click(); await ui.confirm(); check(rows().length === 4 && !(await text(item('Pasta'))).includes('Coop'), 'eliminato'); await toast.locator('.toast-action').click(); await pause(900); check(rows().length === 5 && (await text(item('Pasta'))).includes('Coop'), '«Annulla»: torna, anche nella lista');
  await item('Pasta').locator('input[type=checkbox]').click(); await pause(700); check(!(await text(item('Pasta'))).includes('Coop'), 'comprata: il suggerimento va via');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.shopping')); const hisArea = his.page.locator('main .prices'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 }); await hisArea.locator('summary').last().click();
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('add')).count() === 0 && await hisArea.locator('.cards-row').count() === 3, 'Bruno vede i prezzi e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await his.page.screenshot({ path: `${process.env.SCATTI}/prezzi-telefono.png`, fullPage: true });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
