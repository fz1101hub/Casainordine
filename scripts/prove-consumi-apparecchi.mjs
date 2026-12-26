// Quanto consuma ogni cosa (26 dicembre 2026, giro 16; migrate_v104), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 10 febbraio 2027, casa «Casa Rossi» con dodici bollette della luce: Anna può scrivere, Bruno legge.
// - frigorifero con i valori proposti, lavatrice a cicli, televisore a ore: ordine, costi, parte dei consumi di casa;
// - un altro prezzo e ritorno a quello delle bollette; modifica; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-consumi-apparecchi.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Quanto consuma ogni cosa');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`appliances.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-10T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('bills', Array.from({ length: 12 }, (_, i) => { const start = new Date(Date.UTC(2027, 0 - i, 1)).toISOString().slice(0, 10), end = new Date(Date.UTC(2027, 1 - i, 0)).toISOString().slice(0, 10); return { id: `20000000-0000-4000-8000-0000000000${String(i + 10)}`, user_id: A, home_id: HOME, title: 'Luce', supplier: 'Luce Prova', category: 'Luce', amount: 60, due_date: end, paid_at: `${end}T09:00:00Z`, is_estimate: false, source: 'manual', period_start: start, period_end: end, consumption_value: 200, consumption_unit: 'kWh', created_at: `${start}T00:00:00Z` }; }));
for (const t of ['home_appliances', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .appliances'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(700); };
const order = async () => (await area.locator('.appliance-list b').allInnerTexts()).join();
const rows = () => fake.rows('home_appliances');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.insights')); await area.waitFor({ timeout: 10000 }); await pause(500);
  check((await text(area)).includes(c('priceBills', { price: '0,30 €/kWh' })) && (await text(area)).includes(c('none')), 'il prezzo viene dalle bollette: 0,30 € al kWh');
  await button(area, c('add')).click(); check(await field(c('name')).inputValue() === c('kind.fridge') && await field(c('kwhYear')).inputValue() === '250' && (await text(area)).includes(c('indicative')), 'frigorifero: valori proposti, e c\'è scritto che sono indicativi'); await save();
  await button(area, c('add')).click(); await choose(c('kindLabel'), 'washer'); await field(c('kwhCycle')).fill('0,805'); await field(c('cycles')).fill('7'); await save();
  await button(area, c('add')).click(); await choose(c('kindLabel'), 'tv'); await field(c('name')).fill('TV del salotto'); await save();
  check(rows().length === 3 && rows().find(r => r.kind === 'washer').kwh_per_cycle === 0.805 && rows().find(r => r.kind === 'tv').watts === 100, 'lavatrice a cicli e televisore a ore: salvati');
  check(await order() === 'Lavatrice,Frigorifero,TV del salotto' && (await text(area)).includes(c('rowCost', { cost: '75,00 €', kwh: '250' })) && (await text(area)).includes(c('once.hour', { cost: '0,03 €' })), 'dal più caro; 75 € il frigo, 3 centesimi un\'ora di TV');
  check((await text(area)).includes(c('shareNote', { kwh: '2400', count: 12 })) || (await text(area)).includes(c('shareNote', { kwh: '2.400', count: 12 })), 'e quanto pesano sui 2400 kWh delle bollette');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/apparecchi.png` });
  await button(area, c('priceChange')).click(); await field(c('priceLabel')).fill('0,2'); await button(area, c('priceSave')).click(); await pause(300);
  check((await text(area)).includes(c('rowCost', { cost: '50,00 €', kwh: '250' })) && (await text(area)).includes(c('priceTyped', { price: '0,20 €/kWh' })), 'con un altro prezzo il frigo costa 50 €');
  await button(area, c('priceReset', { price: '0,30 €/kWh' })).click(); await pause(300); check((await text(area)).includes(c('rowCost', { cost: '75,00 €', kwh: '250' })), 'e si torna a quello delle bollette');
  await button(area, c('editNamed', { title: 'TV del salotto' })).click(); await field(c('watts')).fill('400'); await save(); check(rows().find(r => r.kind === 'tv').watts === 400 && (await order()).startsWith('TV del salotto'), 'modificato: ora è il più caro');
  await button(area, c('editNamed', { title: 'TV del salotto' })).click(); await choose(c('modeLabel'), 'label'); await field(c('kwhYear')).fill('90'); await save(); check(rows().find(r => r.kind === 'tv').mode === 'label' && rows().find(r => r.kind === 'tv').watts === null, 'cambiato modo: restano solo i suoi dati');
  await button(area, c('deleteNamed', { title: 'Lavatrice' })).click(); await ui.confirm(); check(rows().length === 2, 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(rows().length === 3 && (await order()).startsWith('Lavatrice'), '«Annulla»: torna');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.insights')); const hisArea = his.page.locator('main .appliances'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('add')).count() === 0 && await hisArea.locator('.cards-row').count() === 3, 'Bruno vede i consumi e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/apparecchi-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
