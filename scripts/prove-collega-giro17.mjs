// Mutuo, abbonamenti, riscaldamento e fotovoltaico nel resto dell'app (27 dicembre 2026), nel browser con accesso e il
// Supabase finto. Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi».
// - previsione: le due parti nuove in legenda e in tabella; l'abbonamento già pagato con una bolletta non si ripete;
// - Home: «Uscite del mese»; budget: tre categorie nuove con la pagina da cui arrivano;
// - resoconto dell'anno: aree nuove, fotovoltaico, nota; telefono; tema scuro; axe.
// Uso: node scripts/prove-collega-giro17.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Novità del giro 17 collegate');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (n, extra) => ({ id: `9e000000-0000-4000-8000-0000000000${n}`, user_id: A, home_id: HOME, notes: '', created_at: '2027-01-01T10:00:00Z', ...extra });
fake.seed('home_mortgages', [row(10, { name: 'Mutuo casa', kind: 'mortgage', bank: 'Banca Alfa', principal_cents: 12000000, annual_rate: 0, rate_type: 'fixed', months: 240, first_on: '2027-01-10' })]);
const sub = (n, name, price_cents, extra) => row(n, { name, category: 'video', price_cents, every_months: 1, renews_on: '2027-01-05', trial_until: null, notice_days: 1, remind_days: null, usage: 'often', who: '', payment: '', link: '', cancelled_on: null, old_price_cents: null, price_changed_on: null, ...extra });
fake.seed('home_subscriptions', [sub(20, 'Netflix', 1300), sub(21, 'Palestra', 24000, { every_months: 12, renews_on: '2027-09-20' })]);
fake.seed('home_heating_stocks', [row(30, { name: 'Pellet', fuel: 'pellet', unit: 'bag', low_level: 0, supplier: 'Legna Verdi', phone: '', remind: false })]);
fake.seed('home_heating_moves', [row(31, { stock_id: row(30).id, kind: 'delivery', on_date: '2027-06-03', quantity: 70, total_cents: 38500 })]);
fake.seed('home_solar_systems', [row(40, { name: 'Tetto', power_kwp: 4, installed_on: '2026-01-01', cost_cents: 0, support_cents: 0, battery: false })]);
fake.seed('home_solar_readings', [row(41, { system_id: row(40).id, month: '2027-05-01', produced_kwh: 520, exported_kwh: 200, earned_cents: 2400 })]);
fake.seed('bills', [{ ...row(50), utility_id: null, title: 'Netflix', supplier: 'Netflix', category: 'Altro', amount: 12.99, due_date: '2027-06-05', paid_at: '2027-06-05T10:00:00Z', is_estimate: false, source: 'manual' }]);
for (const t of ['home_mortgage_extras', 'home_recycle_bin', 'home_budgets', 'home_expenses', 'utilities', 'payment_plans', 'payment_installments']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui, main = page.locator('main');
const pause = ms => page.waitForTimeout(ms), text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const shot = async (locator, name) => { if (process.env.SCATTI) await locator.screenshot({ path: `${process.env.SCATTI}/${name}.png` }); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.insights')); const panel = main.locator('.forecast-panel'); await panel.locator('.forecast-chart').waitFor({ timeout: 15000 });
  const legend = await text(panel.locator('.forecast-legend')); check(legend.includes(tr('extra.forecast.part.mortgages')) && legend.includes(tr('extra.forecast.part.subscriptions')), 'nella legenda: mutuo e abbonamenti');
  await panel.locator('.forecast-col').nth(0).click(); let detail = await text(panel.locator('.forecast-detail'));
  check(detail.startsWith('giugno 2027 · 512,99 €') && detail.includes('Mutuo casa · 10 giu') && detail.split('Netflix').length === 2, `giugno: mutuo e la bolletta di Netflix, una volta sola (${detail.slice(0, 160)})`);
  await panel.locator('.forecast-col').nth(3).click(); detail = await text(panel.locator('.forecast-detail')); check(detail.startsWith('settembre 2027 · 753,00 €') && detail.includes('Palestra · 20 set'), `settembre: mutuo, Netflix e la palestra (${detail.slice(0, 160)})`);
  await panel.locator('.forecast-table summary').click(); check(await panel.locator('.forecast-table thead th').count() === 8, 'la tabella ha le colonne nuove');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); await shot(panel, 'previsione-17');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await pause(300); await shot(panel, 'previsione-17-scuro'); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

  await ui.go(tr('nav.budget')); await pause(1200); const budget = await text(main);
  check(budget.includes(`Mutuo e prestiti 500,00 €`) && budget.includes(tr('family.budgetPlanned', { amount: '500,00 €', page: tr('nav.installments') }).replace(/\s+/g, ' ')), 'budget: la rata del mutuo e da dove arriva');
  check(budget.includes('Abbonamenti 13,00 €') && budget.includes('Riscaldamento 385,00 €'), 'budget: abbonamenti e pellet di giugno');
  axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  await ui.go(tr('nav.year')); await pause(1500); const year = await text(main);
  check(year.includes('Mutuo e prestiti 3000,00 €') || year.includes('Mutuo e prestiti 3.000,00 €'), 'resoconto: sei rate del mutuo'); check(/Abbonamenti e polizze 65,00 €/.test(year), 'resoconto: cinque mesi di Netflix (giugno è già nelle bollette)');
  check(year.includes('Pellet, legna e GPL 385,00 €') && year.includes(tr('year.plannedNote')), 'resoconto: pellet, e come si conta');
  check(year.includes('Prodotti 520 kWh (1 mese segnato)') && year.includes('Usati in casa 320 kWh') && year.includes('Incassati 24,00 €'), 'resoconto: il fotovoltaico');
  axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); await shot(main, 'resoconto-17');

  await ui.go(tr('nav.dashboard')); await pause(800); await main.getByRole('button', { name: tr('home.personalize') }).click();
  await main.locator('.home3-editor-row', { hasText: tr('home.widget.spending') }).getByRole('checkbox').check(); await main.getByRole('button', { name: tr('home.editor.save') }).click(); await pause(1200);
  const card = await text(main.locator('.home3-card', { hasText: tr('home.widget.spending') })); check(card.includes('512,99 €') && card.includes('Mutuo e prestiti 500,00 €'), `Home: le uscite del mese con il mutuo (${card.slice(0, 200)})`);
  await page.setViewportSize({ width: 360, height: 780 }); await ui.go(tr('nav.insights')); await panel.locator('.forecast-chart').waitFor({ timeout: 15000 }); await pause(400);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); check(wide <= 0, `sul telefono non esce niente (${wide})`); await shot(panel, 'previsione-17-telefono');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
