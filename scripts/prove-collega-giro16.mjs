// Le novità del giro 16 collegate al resto dell'app (26 dicembre 2026), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 1° febbraio 2027, casa «Casa Rossi».
// - carta d'identità in scadenza → pratica già compilata; la seconda volta si apre quella che c'è; conclusa → si torna
//   ad aggiornare la scadenza;
// - scuola nella Rubrica; carburante nel budget e nel resoconto dell'anno; «Meno caro da…» nelle Scorte; axe.
// Uso: node scripts/prove-collega-giro16.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Novità del giro 16 collegate');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-01T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (n, extra) => ({ id: `9e000000-0000-4000-8000-0000000000${n}`, user_id: A, home_id: HOME, notes: '', created_at: '2027-01-01T10:00:00Z', ...extra });
fake.seed('family_documents', [row(10, { holder: 'Anna', kind: 'identity_card', label: '', expires_on: '2027-03-20', notice_days: 120 }), row(11, { holder: 'Anna', kind: 'passport', label: '', expires_on: '2033-03-20', notice_days: 180 })]);
fake.seed('home_students', [row(20, { name: 'Luca', school: 'Primaria Rodari', class_name: '3B', contact: 'Segreteria 02 1234567' })]);
fake.seed('home_vehicles', [row(30, { name: 'Panda', plate: '', created_by: A })]);
fake.seed('home_fuel_logs', [row(31, { vehicle_id: row(30).id, on_date: '2027-02-01', km: 1000, unit: 'l', quantity: 30, total_cents: 5400, full_tank: true, station: '' }), row(32, { vehicle_id: row(30).id, on_date: '2027-01-10', km: 500, unit: 'l', quantity: 20, total_cents: 3600, full_tank: true, station: '' })]);
fake.seed('home_expenses', [row(40, { title: 'Treno', category: 'Trasporti', amount: 20, incurred_on: '2027-02-01', paid_by: A, created_by: A })]);
fake.seed('home_stock_items', [row(50, { name: 'Latte', unit: 'pz', quantity: 0, threshold: 2, usual_buy: 6, location: '', place: '', expiries: [], expiry_remind_days: 3 })]);
fake.seed('home_price_points', [['60', 'Coop', 160], ['61', 'Lidl', 120]].map(([n, shop, price_cents]) => row(n, { product: 'Latte', shop, price_cents, amount: 1, unit: 'l', promo: false, seen_on: '2027-01-20' })));
for (const t of ['home_procedures', 'home_procedure_docs', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const pause = ms => page.waitForTimeout(ms), main = async () => (await ui.main()).replace(/\s+/g, ' ');
const button = name => page.locator('main').getByRole('button', { name, exact: true });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.iddocs')); await pause(900);
  const start = tr('iddocs.procedureAria', { what: tr('iddocs.kind.identity_card'), holder: 'Anna' });
  check(await page.locator('main').getByText(tr('iddocs.procedure'), { exact: true }).count() === 1, '«Prepara la pratica» solo per il documento da rinnovare');
  await button(start).click(); await page.locator('main .procedures form').waitFor({ timeout: 10000 });
  const form = page.locator('main .procedures form').first();
  check(await form.locator('select').first().inputValue() === 'id_card' && await form.getByLabel(tr('procedures.who'), { exact: true }).inputValue() === 'Anna' && await form.getByLabel(tr('procedures.due'), { exact: true }).inputValue() === '2027-03-20', 'la pratica è già compilata: tipo, persona e scadenza');
  await button(tr('procedures.save')).click(); await pause(900);
  check(fake.rows('home_procedures').length === 1 && fake.rows('home_procedure_docs').length > 5, 'salvata con i suoi documenti');
  await ui.go(tr('nav.iddocs')); await pause(700); await button(start).click(); await pause(900);
  const title = fake.rows('home_procedures')[0].title;
  check(await page.locator('main .procedures form').first().getByLabel(tr('procedures.who'), { exact: true }).count() === 0 && (await page.locator('.toast').innerText()).includes(title), 'la seconda volta apre quella che c\'è già');
  await button(tr('procedures.to.doneNamed', { title })).click(); await pause(700); await page.locator('.cards-closed > summary').click(); await pause(300);
  const link = button(tr('procedures.updateDocument')); if (!(await link.count())) await button(title).click();
  await link.click(); await pause(700); check(await page.locator('main .iddocs').count() === 1, 'conclusa: si torna ad aggiornare la scadenza');

  await ui.go(tr('nav.contacts')); await pause(900); const people = await main(); check(people.includes('Primaria Rodari') && people.includes('Luca 3B') && await page.locator('main a[href="tel:021234567"]').count() === 1, 'la scuola è nella Rubrica, da chiamare con un tocco');
  await ui.go(tr('nav.budget')); await pause(1000); const budget = await main(); check(budget.includes('74,00') && budget.includes(tr('family.budgetFuel', { amount: '54,00 €' }).replace(/\s+/g, ' ')), 'nel budget di febbraio: 20 € di treno e 54 € di carburante');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await ui.go(tr('nav.year')); await pause(1200); const year = await main(); check(year.includes(tr('year.area.fuel')) && year.includes('90,00'), 'nel resoconto dell\'anno: 90 € di carburante');
  await ui.go(tr('nav.stock')); await pause(900); check((await main()).includes(tr('stock.cheapest', { shop: 'Lidl', price: '1,20 €/l' }).replace(/\s+/g, ' ')), 'nelle Scorte: il latte costa meno da Lidl');
  axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
