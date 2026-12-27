// Entrate e bilancio del mese (27 dicembre 2026, giro 18; migrate_v111), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - lo stipendio, l'affitto proposto da «Affitti»; quanto resta con le uscite delle altre sezioni; l'importo vero di un
//   mese e ritorno al previsto con «Annulla»; mesi prima e dopo; ultimi sei mesi; Bruno; telefono; tema scuro; axe.
// Uso: node scripts/prove-entrate.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Entrate e bilancio del mese');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`income.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (n, extra) => ({ id: `9e000000-0000-4000-8000-0000000000${n}`, user_id: A, home_id: HOME, notes: '', created_at: '2027-01-01T10:00:00Z', ...extra });
const bill = (n, title, amount, due_date, paid_at = null) => ({ ...row(n), utility_id: null, title, supplier: title, category: 'Altro', amount, due_date, paid_at, is_estimate: false, source: 'manual' });
fake.seed('bills', [bill(10, 'Luce', 60, '2027-06-10', '2027-06-08T10:00:00Z'), bill(11, 'Gas', 40, '2027-06-25'), bill(12, 'Acqua', 30, '2027-05-20'), bill(13, 'Vecchia luce', 55, '2027-04-10', '2027-04-09T10:00:00Z')]);
fake.seed('home_mortgages', [row(20, { name: 'Mutuo casa', kind: 'mortgage', bank: '', principal_cents: 12000000, annual_rate: 0, rate_type: 'fixed', months: 240, first_on: '2027-01-10' })]);
fake.seed('home_leases', [{ ...row(30), property_label: 'Bilocale al mare', property_address: '', tenant_id: B, tenant_email: bruno.email, start_on: '2027-01-05', end_on: null, rent: 600, deposit: 0, status: 'active' }]);
for (const t of ['home_incomes', 'home_income_entries', 'home_recycle_bin', 'home_expenses', 'home_budgets', 'utilities', 'payment_plans', 'payment_installments', 'home_subscriptions', 'home_mortgage_extras', 'home_solar_systems']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .income'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), entries = () => fake.rows('home_income_entries');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(700); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.budget')); await area.waitFor({ timeout: 10000 }); await pause(700);
  check((await text(area)).includes(c('none')) && (await text(area)).includes(c('privacy')) && await area.locator('.income-month').count() === 0, 'vuoto: da dove cominciare e chi le vede');
  await button(area, c('add')).click(); await field(c('name')).fill('Stipendio'); await field(c('amount')).fill('1650'); await field(c('who')).fill('Anna'); await field(c('starts')).fill('2027-01-27'); await save();
  check(fake.rows('home_incomes')[0]?.amount_cents === 165000 && fake.rows('home_incomes')[0]?.home_id === HOME, 'lo stipendio è salvato');
  await button(area, c('rentAdd')).click(); check(await field(c('name')).inputValue() === 'Bilocale al mare' && await field(c('starts')).inputValue() === '2027-01-05', 'l\'affitto di «Affitti» è già compilato'); await save();
  check(fake.rows('home_incomes').length === 2 && await button(area, c('rentAdd')).count() === 0, 'aggiunto, e non si propone più');
  let all = await text(area); check(all.includes('giugno 2027') && all.includes('Entrate 2250,00 €') && all.includes(c('outNote', { spent: '560,00 €', due: '70,00 €' }).replace(/\s+/g, ' ')) && all.includes('Resta 1620,00 €') && all.includes(c('share', { percent: 72 })), `giugno: 2.250 entrano, 630 escono, ne restano 1.620 (${all.slice(150, 420)})`);
  check(all.includes('Mutuo e prestiti 500,00 €') && all.includes(`20 mag · Acqua · ${c('late')}`) && all.includes('25 giu · Gas'), 'dove sono andati e che cosa manca, con la scaduta in cima');
  await button(area, c('realNamed', { name: 'Stipendio', month: 'giugno 2027' })).click(); await field(c('realAmount', { month: 'giugno 2027' })).fill('1720,50'); await save();
  check(entries().length === 1 && entries()[0].amount_cents === 172050 && (await text(area)).includes(c('expected', { amount: '1650,00 €' }).replace(/\s+/g, ' ')) && (await text(area)).includes('Entrate 2320,50 €'), 'l\'importo vero vale per questo mese');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await button(area, c('previous')).click(); await pause(900); check((await text(area)).includes('maggio 2027') && (await text(area)).includes('Entrate 2250,00 €') && (await text(area)).includes('Uscite 500,00 €') && !(await text(area)).includes(c('dueTitle')), 'maggio: l\'importo previsto e solo il mutuo');
  await button(area, c('thisMonth')).click(); await button(area, c('next')).click(); await pause(900); check((await text(area)).includes('luglio 2027') && (await text(area)).includes(c('outFuture')), 'luglio è una previsione'); await button(area, c('thisMonth')).click(); await pause(900);
  const table = await text(area.locator('table')); check(await area.locator('.income-chart > div').count() === 6 && table.includes('aprile 2027 2250,00 € 555,00 € 1695,00 €') && (await text(area)).includes(c('average', { count: 5, amount: '1739,00 €' }).replace(/\s+/g, ' ')), `sei mesi e la media (${table.slice(0, 200)})`);
  if (process.env.SCATTI) { await area.screenshot({ path: `${process.env.SCATTI}/entrate.png` }); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await pause(300); await area.screenshot({ path: `${process.env.SCATTI}/entrate-scuro.png` }); axe = await ui.axe(); check(!axe.length, `tema scuro, axe: ${axe.join(', ') || 'nessun problema'}`); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); }
  await button(area, c('realNamed', { name: 'Stipendio', month: 'giugno 2027' })).click(); await button(area, c('realDrop')).click(); await pause(800); check(entries().length === 0 && (await text(area)).includes('Entrate 2250,00 €'), 'si torna al previsto'); await toast.locator('.toast-action').click(); await pause(900); check(entries().length === 1 && (await text(area)).includes('Entrate 2320,50 €'), '«Annulla»: torna l\'importo vero');
  await button(area, c('deleteNamed', { name: 'Stipendio' })).click(); await ui.confirm(); check(fake.rows('home_incomes').length === 1 && entries().length === 0, 'eliminata con i suoi mesi'); await toast.locator('.toast-action').click(); await pause(1000); check(fake.rows('home_incomes').length === 2 && entries().length === 1 && (await text(area)).includes('Entrate 2320,50 €'), '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.budget')); const hisArea = his.page.locator('main .income'); await hisArea.locator('table').waitFor({ timeout: 10000 });
  check(await button(hisArea, c('add')).count() === 0 && await hisArea.locator('.price-history .icon-button').count() === 0 && (await text(hisArea)).includes('Resta'), 'Bruno vede il bilancio e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/entrate-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
