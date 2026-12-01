// Dati recenti con una rete lenta, nel browser con accesso e il Supabase finto (scelta dell'utente del
// 1° dicembre 2026, «Rivedere i 61 avvisi»). Una lettura partita prima e arrivata dopo non deve coprire
// quella nuova (app/use-stable.js, useLatestRequest):
// - Scorte: la prima lettura è lenta, intanto si salva una scorta; l'elenco riletto dopo il salvataggio
//   la mostra, e la risposta vecchia, arrivata per ultima, non la fa sparire.
// - Affitti: i verbali del contratto A arrivano lenti; intanto si sceglie il contratto B: restano i
//   verbali di B (prima comparivano quelli di A sotto il nome di B, e una foto poteva finire nel verbale
//   sbagliato).
// Uso: node scripts/prove-dati-recenti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Dati recenti con una rete lenta');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const LEASE_A = '40000000-0000-4000-8000-00000000000a', LEASE_B = '40000000-0000-4000-8000-00000000000b';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_stock_items', [{ id: '50000000-0000-4000-8000-000000000001', home_id: HOME, user_id: A, name: 'Caffè in grani', unit: 'pack', quantity: 3, threshold: 1, usual_buy: 2, location: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }]);
const lease = (id, label) => ({ id, user_id: A, home_id: null, property_label: label, property_address: '', tenant_email: 'inquilino@example.org', tenant_id: null, status: 'active', start_on: '2026-01-01', end_on: '2029-12-31', rent: 700, deposit: 1400, created_at: '2026-01-01T00:00:00Z' });
fake.seed('home_leases', [lease(LEASE_A, 'Appartamento al mare'), lease(LEASE_B, 'Monolocale in centro')]);
const report = (id, leaseId, notes) => ({ id, lease_id: leaseId, kind: 'check_in', report_date: '2026-01-02', rooms: [], readings: [], notes, created_by: A, landlord_signed_at: null, tenant_signed_at: null, created_at: '2026-01-02T00:00:00Z' });
fake.seed('home_lease_reports', [report('60000000-0000-4000-8000-00000000000a', LEASE_A, 'Verbale del mare'), report('60000000-0000-4000-8000-00000000000b', LEASE_B, 'Verbale del centro')]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const text = async () => (await main.innerText()).replace(/\s+/g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');

  // 1. Scorte nella casa: prima lettura lenta, salvataggio nel frattempo.
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  let firstRead = true;
  await page.route('**/rest/v1/home_stock_items*', async route => {
    // Solo la lettura della sezione Scorte (select=*): anche i riquadri della Home leggono le scorte.
    // La risposta si prende subito (com'era prima del salvataggio) e arriva al browser 3 secondi dopo.
    if (route.request().method() === 'GET' && firstRead && route.request().url().includes('select=*')) {
      firstRead = false;
      const response = await route.fetch();
      await new Promise(r => setTimeout(r, 3000));
      await route.fulfill({ response });
      return;
    }
    await route.continue();
  });
  await ui.go(tr('nav.stock'));
  const name = main.getByLabel(tr('stock.name'));
  await name.waitFor({ timeout: 10000 });
  await name.fill('Detersivo piatti');
  await main.getByRole('button', { name: tr('stock.save') }).click();
  await main.getByText('Detersivo piatti').first().waitFor({ timeout: 8000 }).catch(() => {});
  check(fake.rows('home_stock_items').some(i => i.name === 'Detersivo piatti' && i.home_id === HOME), 'la scorta nuova è salvata nella casa');
  await page.waitForTimeout(3500); // arriva la risposta lenta della prima lettura
  const stock = await text();
  check(!firstRead, 'la prima lettura delle Scorte è stata davvero lenta');
  check(stock.includes('Detersivo piatti') && stock.includes('Caffè in grani'), `dopo la risposta lenta restano la scorta nuova e quella di prima (${stock.includes('Detersivo piatti')}/${stock.includes('Caffè in grani')})`);
  await page.unroute('**/rest/v1/home_stock_items*');

  // 2. Affitti nello spazio personale: verbali di A lenti, poi si sceglie B.
  await page.locator('select.house-switch').selectOption('');
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.rental'));
  await main.getByText('Appartamento al mare').first().waitFor({ timeout: 10000 });
  await page.route('**/rest/v1/home_lease_reports*', async route => {
    if (route.request().method() === 'GET' && route.request().url().includes(LEASE_A)) await new Promise(r => setTimeout(r, 2500));
    await route.continue();
  });
  await main.getByRole('button', { name: /Appartamento al mare/ }).first().click();
  await page.waitForTimeout(300);
  await main.getByRole('button', { name: /Monolocale in centro/ }).first().click();
  await page.waitForTimeout(3500);
  const notes = await main.locator('.rental-report textarea').evaluateAll(list => list.map(t => t.value));
  check(notes.includes('Verbale del centro') && !notes.includes('Verbale del mare'), `contratto B scelto: solo i suoi verbali (${JSON.stringify(notes)})`);
  check(await main.getByRole('button', { name: /Monolocale in centro/ }).first().getAttribute('aria-pressed') === 'true', 'il contratto scelto resta B');
  await page.unroute('**/rest/v1/home_lease_reports*');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
