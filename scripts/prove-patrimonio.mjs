// Conti e patrimonio (28 dicembre 2026, giro 19; migrate_v117), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - il totale con il mutuo che si conta da solo, i mesi di spese coperti, il grafico; un conto nuovo, uno in rosso;
// - «Aggiorna i valori» tutti insieme; valori di prima; chiuso; «Annulla»; Bruno; telefono; tema scuro; axe.
// Uso: node scripts/prove-patrimonio.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Conti e patrimonio');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`worth.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', id = n => `9e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, at = '2027-01-01T00:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_accounts', [{ id: id(1), user_id: A, home_id: HOME, name: 'Conto di casa', kind: 'bank', who: 'Anna', closed_on: null, notes: '', created_at: at }, { id: id(2), user_id: A, home_id: HOME, name: 'Appartamento', kind: 'property', who: '', closed_on: null, notes: '', created_at: at }]);
fake.seed('home_account_values', [{ id: id(3), account_id: id(1), created_by: A, on_date: '2027-03-31', value_cents: 500000, created_at: at }, { id: id(4), account_id: id(1), created_by: A, on_date: '2027-04-10', value_cents: 600000, created_at: at }, { id: id(5), account_id: id(2), created_by: A, on_date: '2027-03-01', value_cents: 20000000, created_at: at }]);
fake.seed('home_mortgages', [{ id: id(6), user_id: A, home_id: HOME, name: 'Mutuo casa', kind: 'mortgage', bank: '', principal_cents: 12000000, annual_rate: 0, rate_type: 'fixed', months: 240, first_on: '2027-01-10', notes: '', created_at: at }]);
fake.seed('home_expenses', [['2027-04-02', 1500], ['2027-05-02', 1500]].map(([incurred_on, amount], i) => ({ id: id(10 + i), home_id: HOME, title: 'Spese varie', amount, category: 'Casa', incurred_on, paid_by: A, created_by: A, created_at: at })));
for (const t of ['home_mortgage_extras', 'home_recycle_bin', 'home_savings_goals', 'home_allowances']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .worth'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), accounts = () => fake.rows('home_accounts'), values = () => fake.rows('home_account_values');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true }), choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(800); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.savings')); await area.waitFor({ timeout: 10000 }); await pause(1500);
  let all = await text(area); check(all.includes('89.000,00 €') && all.includes('117.000,00 €') && all.includes(c('fromLoans', { page: tr('nav.installments') })), `6.000 sul conto più 200.000 di casa, meno 117.000 di mutuo (${all.slice(260, 520)})`);
  check(all.includes(c('covered', { time: '3', average: '2000,00 €' })), 'i soldi disponibili coprono tre mesi di spese, mutuo compreso');
  check(await area.locator('.worth-chart li').count() === 4 && all.includes(c('staleAll.one')), 'da marzo a giugno, e un valore è vecchio');
  await button(area, c('add')).click(); await field(c('name')).fill('Carta di Anna'); await field(c('amount')).fill('120,50'); await area.getByLabel(c('red')).check(); await save(); check(values().some(v => v.value_cents === -12050 && v.on_date === '2027-06-15') && (await text(area)).includes('-120,50 €'), 'un conto in rosso');
  await button(area, c('add')).click(); await field(c('name')).fill('Prestito dello zio'); await choose(c('kind'), 'debt'); await field(c('owed')).fill('1000'); await save(); check((await text(area)).includes('Prestito dello zio · −1000,00 €') && (await text(area)).includes('87.879,50 €'), 'un debito si toglie dal totale');
  await button(area, c('updateAll')).click(); check(await field('Conto di casa').inputValue() === '6000,00' && await area.getByLabel(c('redNamed', { name: 'Carta di Anna' })).isChecked(), 'i valori di adesso sono già scritti'); await field('Conto di casa').fill('6500'); await area.getByLabel(c('redNamed', { name: 'Carta di Anna' })).uncheck(); await field('Carta di Anna').fill('80');
  let axe = await ui.axe(); check(!axe.length, `modulo: axe ${axe.join(', ') || 'nessun problema'}`); await save(); check(values().filter(v => v.on_date === '2027-06-15').length === 4 && values().find(v => v.value_cents === 8000) && !values().some(v => v.value_cents === -12050), 'quattro valori di oggi: quello già scritto si corregge'); check((await text(area)).includes('88.580,00 €'), 'il totale nuovo');
  check((await text(area)).includes(c('since', { change: '+1000,00 €', date: '31 mag 2027' })), 'rispetto a fine maggio: 500 in più sul conto e 500 di mutuo in meno'); axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/patrimonio.png` });
  await button(area, c('pastNamed', { name: 'Conto di casa' })).click(); await button(area, c('deleteValue', { name: 'Conto di casa', date: '31 mar 2027' })).click(); await pause(700); check(!values().some(v => v.on_date === '2027-03-31'), 'tolto un valore vecchio'); await toast.locator('.toast-action').click(); await pause(900); check(values().some(v => v.on_date === '2027-03-31' && v.value_cents === 500000), '«Annulla»: torna');
  await button(area, c('closeNamed', { name: 'Carta di Anna' })).click(); await pause(700); check(accounts().find(a => a.name === 'Carta di Anna').closed_on === '2027-06-15' && await area.locator('details.cards-closed').count() === 1, 'non c\'è più'); await toast.locator('.toast-action').click(); await pause(800); check(accounts().find(a => a.name === 'Carta di Anna').closed_on === null, '«Annulla»: si conta di nuovo');
  await button(area, c('deleteNamed', { name: 'Conto di casa' })).click(); await ui.confirm(); check(accounts().length === 3 && !values().some(v => v.account_id === id(1)), 'eliminato con i suoi valori'); await toast.locator('.toast-action').click(); await pause(1000); check(accounts().length === 4 && values().filter(v => v.account_id === id(1)).length === 3, '«Annulla»: torna tutto');
  await button(area, c('openLoan', { name: 'Mutuo casa' })).click(); await pause(700); check((await ui.main()).includes(tr('nav.installments')), 'dal mutuo si apre la sua pagina');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } }); await his.page.emulateMedia({ colorScheme: 'dark' }); await his.page.addInitScript(() => localStorage.setItem('cio-theme', 'dark'));
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.savings')); const hisArea = his.page.locator('main .worth'); await hisArea.locator('.worth-chart').waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('add')).count() === 0 && (await text(hisArea)).includes('Conto di casa'), 'Bruno vede tutto e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono, tema scuro: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/patrimonio-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
