// Pellet, legna e GPL (26 dicembre 2026, giro 17; migrate_v110), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 20 gennaio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - una scorta di pellet: consegna, conteggio, consumo al giorno, quando finisce, «È ora di riordinare» con il telefono;
// - prezzo salito; «Annulla» su una riga e sulla scorta; Bruno; telefono; axe.
// Uso: node scripts/prove-riscaldamento.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Pellet, legna e GPL');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`heating.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-20T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_heating_stocks', 'home_heating_moves', 'home_solar_systems', 'home_solar_readings', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .heating'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), moves = () => fake.rows('home_heating_moves');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(700); };
const deliver = async (quantity, on, total) => { await button(area, c('delivery')).click(); await field(c('deliveryAmount', { unit: 'sacchi' })).fill(quantity); await field(c('date')).fill(on); await field(c('total')).fill(total); await save(); };
const count = async (quantity, on) => { await button(area, c('count')).click(); await field(c('countAmount', { unit: 'sacchi' })).fill(quantity); await field(c('date')).fill(on); await save(); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.energy')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, c('add')).click(); check(await field(c('name')).inputValue() === 'Pellet', 'il pellet è già proposto'); await field(c('low')).fill('10'); await field(c('supplier')).fill('Legna Rossi'); await field(c('phone')).fill('0521 123456'); await save();
  check(fake.rows('home_heating_stocks')[0]?.unit === 'bag' && (await text(area)).includes(c('start')), 'salvata: si comincia da quello che c\'è');
  await deliver('60', '2026-10-15', '300'); check((await text(area)).includes(c('needCount')) && (await text(area)).includes('60 sacchi'), 'dopo la consegna serve un conteggio');
  await count('29', '2026-12-16'); check((await text(area.locator('.fuel-stats'))).includes('0,5 sacchi') && (await text(area.locator('.fuel-stats'))).includes('circa 11,5 sacchi'), 'mezzo sacco al giorno: ne restano circa 11 e mezzo');
  check((await text(area)).includes(c('reorder')) && await area.locator('a[href="tel:0521123456"]').count() === 1, 'è ora di riordinare, con il numero da chiamare');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await deliver('50', '2027-01-18', '275'); check((await text(area.locator('.fuel-stats'))).includes(c('priceUp', { percent: 10 })) && !(await text(area)).includes(c('reorder')) && moves().length === 3, 'arrivati altri 50: il prezzo è salito del 10%, l\'avviso va via');
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/riscaldamento.png` });
  await area.locator('.price-history .danger').first().click(); await pause(800); check(moves().length === 2 && (await text(area)).includes(c('reorder')), 'tolta la consegna'); await toast.locator('.toast-action').click(); await pause(900); check(moves().length === 3, '«Annulla»: torna');
  await button(area, c('deleteNamed', { name: 'Pellet' })).click(); await ui.confirm(); check(!fake.rows('home_heating_stocks').length && !moves().length, 'eliminata con le sue righe'); await toast.locator('.toast-action').click(); await pause(1000); check(moves().length === 3, '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.energy')); const hisArea = his.page.locator('main .heating'); await hisArea.locator('.price-history li').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('button').count() === 0 && await hisArea.locator('.price-history li').count() === 3, 'Bruno vede tutto e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/riscaldamento-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
