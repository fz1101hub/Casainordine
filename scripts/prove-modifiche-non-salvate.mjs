// Avviso modifiche non salvate nel browser con accesso e il Supabase finto (scelta dell'utente del
// 6 dicembre 2026; lib/unsaved.mjs):
// - un modulo con dati scritti e non salvati: cambiando pagina l'app chiede; «Resta qui» lascia tutto
//   com'era e porta al campo scritto; «Esci senza salvare» cambia pagina;
// - dopo il salvataggio, o se si è cambiata solo una scelta, si cambia pagina senza domande;
// - cambio di casa: stessa domanda, e la casa resta quella se si resta;
// - finestra della bolletta chiusa per sbaglio (clic fuori, Esc): si chiede; «Annulla» in fondo chiude
//   subito; chiudendo la pagina del browser lo chiede il browser; axe con la domanda aperta.
// Uso: node scripts/prove-modifiche-non-salvate.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Avviso modifiche non salvate');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', HOME2 = '10000000-0000-4000-8000-000000000002';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }, { id: HOME2, name: 'Casa al mare', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME2, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const dialog = page.locator('dialog.app-dialog');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const meterForm = main.locator('form.extra-form').filter({ has: page.getByLabel(tr('extra.insights.meterName'), { exact: true }) }).first();
const meterName = () => meterForm.getByLabel(tr('extra.insights.meterName'), { exact: true });
const onInsights = async () => (await meterForm.count()) > 0;
const asked = async () => (await dialog.isVisible().catch(() => false)) ? flat(await dialog.locator('#app-dialog-message').innerText()) : '';
const dialogButton = which => dialog.locator(which === 'stay' ? 'button[data-cancel]' : 'button[type=submit]');
const unloadBlocked = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.insights'));
  await meterForm.waitFor({ timeout: 10000 });

  // 1. Solo una scelta cambiata: niente domanda.
  await meterForm.getByRole('combobox', { name: tr('extra.insights.utility') }).selectOption('Gas');
  check(!(await unloadBlocked()), 'cambiata solo una scelta: il browser non chiede niente');

  // 2. Dati scritti e non salvati: la domanda.
  await meterName().fill('Luce cantina');
  await meterForm.getByLabel(tr('extra.insights.meterReading', { unit: 'Smc' }), { exact: true }).fill('1234');
  check(await unloadBlocked(), 'con dati scritti, chiudendo la pagina chiede il browser');
  await ui.go(tr('nav.bills'));
  const question = await asked();
  check(question === tr('unsaved.leaveConfirm'), `cambiando pagina: «${tr('unsaved.leaveConfirm')}»`);
  check((await dialogButton('stay').innerText()).trim() === tr('unsaved.stay') && (await dialogButton('leave').innerText()).trim() === tr('unsaved.leave'),
    `pulsanti «${tr('unsaved.stay')}» e «${tr('unsaved.leave')}»`);
  const axe = await ui.axe();
  check(!axe.length, `axe con la domanda aperta: ${axe.join(', ') || 'nessun problema'}`);
  await dialogButton('stay').click();
  await page.waitForTimeout(400);
  check(await onInsights() && await meterName().inputValue() === 'Luce cantina' && await page.evaluate(() => document.activeElement?.value) === 'Luce cantina',
    '«Resta qui»: stessa pagina, dati intatti, il cursore sul campo scritto');

  // 3. «Esci senza salvare».
  await ui.go(tr('nav.bills'));
  await dialogButton('leave').click();
  await page.waitForTimeout(1000);
  check(!(await onInsights()) && !(await unloadBlocked()), '«Esci senza salvare»: cambia pagina e non resta niente da salvare');

  // 4. Salvato: niente domanda.
  await ui.go(tr('nav.insights'));
  await meterForm.waitFor({ timeout: 10000 });
  await meterName().fill('Luce casa');
  await meterForm.getByRole('combobox', { name: tr('extra.insights.utility') }).selectOption('Luce');
  await meterForm.getByLabel(tr('extra.insights.meterReading', { unit: 'kWh' }), { exact: true }).fill('1000');
  await meterForm.locator('button.btn-primary').click();
  await page.waitForTimeout(1200);
  check(fake.rows('meter_readings').length === 1, 'lettura salvata');
  await ui.go(tr('nav.bills'));
  check(!(await asked()) && !(await onInsights()), 'dopo il salvataggio si cambia pagina senza domande');

  // 5. Cambio di casa con dati scritti.
  await ui.go(tr('nav.insights'));
  await meterForm.waitFor({ timeout: 10000 });
  await meterName().fill('Gas cucina');
  await page.locator('select.house-switch').selectOption(HOME2);
  await page.waitForTimeout(500);
  check((await asked()) === tr('unsaved.leaveConfirm'), 'cambiando casa: la stessa domanda');
  await dialogButton('stay').click();
  await page.waitForTimeout(500);
  check(await page.locator('select.house-switch').inputValue() === HOME && await meterName().inputValue() === 'Gas cucina', '«Resta qui»: la casa resta «Casa Rossi», dati intatti');
  await meterName().fill('');
  check(!(await unloadBlocked()), 'campo svuotato: niente più da salvare');

  // 6. Finestra della bolletta.
  await ui.go(tr('nav.bills'));
  await main.getByRole('button', { name: tr('bills.add') }).first().click();
  const modal = page.locator('.modal form');
  await modal.waitFor();
  await modal.getByLabel(tr('form.description'), { exact: true }).fill('Luce di dicembre');
  await page.mouse.click(5, 5);
  await page.waitForTimeout(400);
  check((await asked()) === tr('unsaved.modalConfirm'), `clic fuori dalla finestra: «${tr('unsaved.modalConfirm')}»`);
  await dialogButton('stay').click();
  await page.waitForTimeout(400);
  check(await modal.isVisible() && await modal.getByLabel(tr('form.description'), { exact: true }).inputValue() === 'Luce di dicembre', '«Resta qui»: la finestra resta aperta con la descrizione');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check((await asked()) === tr('unsaved.modalConfirm'), 'Esc: la stessa domanda');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check(!(await asked()) && await modal.isVisible(), 'Esc sulla domanda: la domanda si chiude, la finestra resta');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await dialogButton('leave').click();
  await page.waitForTimeout(500);
  check(!(await page.locator('.modal').count()), '«Chiudi senza salvare»: finestra chiusa');
  await main.getByRole('button', { name: tr('bills.add') }).first().click();
  await modal.waitFor();
  await modal.getByLabel(tr('form.description'), { exact: true }).fill('Gas di dicembre');
  await page.locator('.modal').getByRole('button', { name: tr('general.cancel'), exact: true }).click();
  await page.waitForTimeout(400);
  check(!(await asked()) && !(await page.locator('.modal').count()), '«Annulla» in fondo alla finestra chiude subito, senza domande');
  check(!fake.rows('bills').length, 'nessuna bolletta salvata per sbaglio');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
