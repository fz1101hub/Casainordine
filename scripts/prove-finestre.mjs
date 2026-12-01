// Finestra di conferma dell'app nel browser con accesso e il Supabase finto (scelta dell'utente del
// 1° dicembre 2026, «Prove più solide», terza parte; al posto delle prove sul testo di
// app/ConfirmDialog.jsx): finestra modale con il messaggio come nome, focus su «Annulla», pulsanti
// nella lingua scelta, pulsante rosso per eliminare; Esc, «Annulla» e il clic fuori non eliminano
// niente; una sola finestra nella pagina anche aprendola più volte; confermando si elimina.
// Uso: node scripts/prove-finestre.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Finestre di conferma');
const en = key => translate('en', key);
const { fake, person } = await startScenario();
const anna = person('anna', '11111111-1111-4111-8111-111111111111', 'anna@example.org');
fake.seed('user_language_preferences', [{ user_id: anna.id, language: 'en' }]);
fake.seed('bills', [{ id: '90000000-0000-4000-8000-000000000001', user_id: anna.id, home_id: null, title: 'Water bill', supplier: 'Aqua', category: 'Acqua', amount: 40, due_date: '2026-12-20', paid_at: null }]);

const browser = await launch();
const ui = await openPage(browser, { locale: 'en-GB', language: 'en', fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const dialog = page.locator('dialog.app-dialog');
const deletes = () => fake.state.requests.filter(r => r.method === 'DELETE' && r.path === '/rest/v1/bills');
const openDelete = async () => { await page.locator('.bills-table tr', { hasText: 'Water bill' }).getByRole('button', { name: en('ui.delete') }).click(); await dialog.waitFor({ state: 'visible', timeout: 5000 }); await page.waitForTimeout(250); };

try {
  check(await ui.login(anna), 'Anna entra (in inglese)');
  await ui.go(en('nav.bills'));
  await page.locator('.bills-table').waitFor({ timeout: 10000 });

  await openDelete();
  const info = await page.evaluate(() => {
    const d = document.querySelector('dialog.app-dialog');
    return { modal: d.matches(':modal'), name: document.getElementById(d.getAttribute('aria-labelledby'))?.textContent, focus: document.activeElement?.hasAttribute('data-cancel'),
      buttons: [...d.querySelectorAll('.app-dialog-actions button')].map(b => [b.textContent, b.className]), count: document.querySelectorAll('dialog.app-dialog').length };
  });
  check(info.modal, 'finestra modale (il resto della pagina non si usa)');
  check(info.name === en('v32.flow.deleteConfirm'), `nome della finestra = il messaggio («${info.name}»)`);
  check(info.focus, 'il focus parte su «Annulla»');
  check(info.buttons[0]?.[0] === en('general.cancel') && info.buttons[1]?.[0] === en('general.confirm'), `pulsanti in inglese (${info.buttons.map(b => b[0]).join(' / ')})`);
  check(/btn-danger/.test(info.buttons[1]?.[1] || ''), 'per eliminare il pulsante è rosso');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check(!(await dialog.isVisible()) && !deletes().length, 'Esc chiude senza eliminare');
  await openDelete();
  await dialog.getByRole('button', { name: en('general.cancel') }).click();
  await page.waitForTimeout(400);
  check(!(await dialog.isVisible()) && !deletes().length, '«Annulla» chiude senza eliminare');
  await openDelete();
  await page.mouse.click(5, 5);
  await page.waitForTimeout(400);
  check(!(await dialog.isVisible()) && !deletes().length, 'il clic fuori chiude senza eliminare');
  check(await page.locator('dialog.app-dialog').count() === 1, 'aperta tre volte: sempre una sola finestra nella pagina');

  await openDelete();
  await dialog.getByRole('button', { name: en('general.confirm') }).click();
  await page.waitForTimeout(1000);
  check(deletes().length === 1 && !fake.rows('bills').length, 'confermando la bolletta si elimina, una volta');
  const violations = await ui.axe();
  check(!violations.length, `axe: ${violations.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
