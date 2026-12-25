// Avvisi che non si coprono nel browser con accesso e il Supabase finto (scelta dell'utente del 2
// dicembre 2026; lib/toast.mjs). Prima, se un salvataggio riusciva ma poi i dati non si ricaricavano,
// l'errore spariva subito sotto «Salvato».
// - Bollette: pagamento registrato e ricarica non riuscita → tutti e due i messaggi, come errore
//   (role="alert", colore dell'errore), leggibile nei due temi (axe).
// - Una sezione (Contratti e tariffe): contratto registrato e ricarica non riuscita → tutti e due.
// - Errore da solo e poi una riuscita entro 15 secondi: insieme; oltre 15 secondi: solo la riuscita.
// - Due riuscite di fila: la seconda sostituisce la prima, senza accodarsi.
// Uso: node scripts/prove-avvisi.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Avvisi che non si coprono');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `87000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, title) => ({ id: id(n), user_id: A, home_id: HOME, title, supplier: 'Fornitore ' + n, category: 'Luce', amount: 40 + n, due_date: `2026-12-${String(10 + n).padStart(2, '0')}`,
  paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T00:00:00Z' });
fake.seed('bills', [bill(1, 'Luce'), bill(2, 'Gas'), bill(3, 'Acqua'), bill(4, 'Telefono'), bill(5, 'Rifiuti')]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const toast = page.locator('.toast');
const toastText = async () => (await toast.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const loadErrorStart = tr('v32.flow.loadError', { error: '' }).replace(/\s+/g, ' ').trim();
const failReads = table => page.route(`**/rest/v1/${table}?*`, route => route.request().method() === 'GET'
  ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'non disponibile' }) }) : route.continue());

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.bills'));
  await main.locator('.bills-table').waitFor({ timeout: 10000 });

  // 1. Pagamento registrato, poi la ricarica non riesce.
  await failReads('bills');
  await main.locator('.bills-table tr', { hasText: 'Luce' }).locator('.pay-action').click();
  await page.waitForTimeout(1500);
  const both = await toastText();
  check(both.startsWith(tr('v32.payment.paid')) && both.includes(loadErrorStart), `si vedono la riuscita e l'errore («${both}»)`);
  check(await toast.getAttribute('role') === 'alert' && await toast.evaluate(el => el.classList.contains('toast-error')), 'è un errore: role="alert" e colore dell\'errore');
  check(Boolean(fake.rows('bills').find(b => b.id === id(1))?.paid_at), 'il pagamento è salvato davvero');
  const light = await ui.axe();
  check(!light.length, `axe con l'errore, tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe con l'errore, tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await page.unroute('**/rest/v1/bills?*');

  // 2. Errore da solo (dati riletti tornando sull'app, senza rete), poi un pagamento 2 secondi dopo: è un'altra
  //    azione, quindi il messaggio di prima se ne va (audit del 25 dicembre 2026). Si sposta l'orologio della pagina (Date.now) invece di aspettare.
  const at = ms => page.clock.setFixedTime(new Date(Date.parse('2026-12-01T09:00:00Z') + ms));
  const reloadFails = async ms => {
    // Si chiude l'avviso di prima, così si aspetta quello nuovo.
    if (await toast.count()) await toast.getByRole('button', { name: tr('ui.close') }).click();
    await failReads('bills');
    await at(ms);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(text => document.querySelector('.toast')?.textContent.includes(text), loadErrorStart, { timeout: 15000 });
    await page.unroute('**/rest/v1/bills?*');
  };
  await reloadFails(2 * 60_000);
  check(await toast.getAttribute('role') === 'alert' && !(await toastText()).includes(tr('v32.payment.paid')), 'errore di ricarica da solo');
  await at(2 * 60_000 + 2000);
  await main.locator('.bills-table tr', { hasText: 'Gas' }).locator('.pay-action').click();
  await page.waitForTimeout(1200);
  const pair = await toastText();
  check(pair === tr('v32.payment.paid') && await toast.getAttribute('role') !== 'alert' && await page.locator('.toast-region[role="status"] .toast').count() === 1, `2 secondi dopo l'errore: solo la riuscita, nella zona degli avvisi («${pair}»)`);

  // 3. Oltre 15 secondi dall'errore: il messaggio nuovo non si porta dietro quello vecchio.
  await reloadFails(5 * 60_000);
  await at(5 * 60_000 + 16_000);
  await main.locator('.bills-table tr', { hasText: 'Acqua' }).locator('.pay-action').click();
  await page.waitForTimeout(1200);
  const later = await toastText();
  check(later === tr('v32.payment.paid') && await toast.getAttribute('role') !== 'alert', `16 secondi dopo: solo «${tr('v32.payment.paid')}» («${later}»)`);

  // Due riuscite di fila: la seconda sostituisce la prima, senza accodarsi.
  await main.locator('.bills-table tr', { hasText: 'Telefono' }).locator('.pay-action').click();
  await page.waitForTimeout(800);
  await main.locator('.bills-table tr', { hasText: 'Rifiuti' }).locator('.pay-action').click();
  await page.waitForTimeout(1200);
  check(await toastText() === tr('v32.payment.paid'), 'due riuscite di fila: un solo messaggio');

  // 4. Una sezione: contratto registrato, poi la ricarica non riesce.
  await ui.go(tr('nav.contracts'));
  const form = main.locator('form.extra-form').first();
  await form.waitFor({ timeout: 10000 });
  await failReads('home_contracts');
  await form.getByLabel(tr('form.supplier'), { exact: true }).fill('Luce Casa');
  await form.getByLabel(tr('extra.contracts.service'), { exact: true }).fill('Luce');
  await form.getByLabel(tr('extra.contracts.renewal'), { exact: true }).fill('2027-12-31');
  await form.getByRole('button', { name: tr('extra.contracts.add') }).click();
  // supabase-js riprova la lettura (1, 2 e 4 secondi): si aspetta l'avviso di errore.
  await page.waitForFunction(text => document.querySelector('.toast')?.textContent.includes(text), tr('errors.generic'), { timeout: 15000 }).catch(() => {});
  const section = await toastText();
  check(section.startsWith(tr('extra.contracts.saved')) && section.includes(tr('errors.generic')), `sezione: riuscita ed errore insieme («${section}»)`);
  check(await toast.getAttribute('role') === 'alert', 'sezione: è un errore');
  check((await main.innerText()).includes(tr('general.readPartial')), 'e la sezione dice che i dati possono non essere completi, con «Riprova»');
  check(fake.rows('home_contracts').some(c => c.supplier === 'Luce Casa'), 'il contratto è salvato davvero');
  await page.unroute('**/rest/v1/home_contracts?*');
  const unexpected = ui.errors.filter(e => !/503|non disponibile/i.test(e));
  check(!unexpected.length, `nessun altro errore nella pagina${unexpected.length ? ': ' + unexpected.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
