// Finestre dell'app e misure per il tocco nel browser con accesso e il Supabase finto («Prove più solide»,
// quinta parte, scelta dell'utente del 2 dicembre 2026). Prende il posto delle prove che cercavano pezzi
// di codice in app/MainApp.jsx e app/globals.css (tests/v33-accessibilita.test.mjs).
// - Finestra della bolletta: role="dialog", aria-modal, nome dal titolo, fuoco dentro; Esc e tocco sullo
//   sfondo la chiudono e il fuoco torna al pulsante che l'aveva aperta.
// - Bolletta letta da un documento (testo incollato): Esc e tocco sullo sfondo NON la chiudono (non si
//   perde quello che è stato letto); la chiude il pulsante «Chiudi».
// - Piano rate (testo incollato): finestra con nome, «Chiudi» funziona senza errori, Esc la chiude.
// - Telefono (390 px): campi a 16 px (niente zoom di iOS), casella delle attività e «Chiudi»
//   dell'avviso toccabili anche un po' fuori dal disegno (almeno 44 px).
// Uso: node scripts/prove-finestre-app.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Finestre dell\'app e tocco');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('bills', [{ id: '88000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, title: 'Luce', supplier: 'Enel', category: 'Luce', amount: 50, due_date: '2026-12-15', paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T00:00:00Z' }]);
fake.seed('house_tasks', [{ id: '88000000-0000-4000-8000-000000000002', user_id: A, home_id: HOME, title: 'Cambiare il filtro', due_date: '2026-12-05', done_at: null, created_at: '2026-11-01T00:00:00Z' }]);
const BILL_TEXT = 'Enel Energia S.p.A. Bolletta luce\nPeriodo novembre 2026\nTotale da pagare 84,50 euro\nScadenza 20/12/2026\nCodice cliente 123456';
const RATES_TEXT = 'Rata 1 scadenza 10/01/2027 importo 120,00\nRata 2 scadenza 10/04/2027 importo 120,00\nRata 3 scadenza 10/07/2027 importo 120,00';

const browser = await launch();
try {
  const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
  const { page } = ui;
  const main = page.locator('main');
  const dialog = page.locator('.modal[role=dialog]');
  const focusInside = selector => page.evaluate(s => Boolean(document.activeElement?.closest(s)), selector);
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);

  // 1. Finestra della bolletta.
  await ui.go(tr('nav.bills'));
  const add = main.getByRole('button', { name: tr('bills.add') });
  await add.click();
  await dialog.waitFor({ timeout: 5000 });
  const title = (await dialog.locator('#modal-title').innerText()).trim();
  check(await dialog.getAttribute('aria-modal') === 'true' && await page.getByRole('dialog', { name: title }).count() === 1, `finestra con nome «${title}» e aria-modal`);
  check(await focusInside('.modal'), 'il fuoco è dentro la finestra');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check(await dialog.count() === 0, 'Esc la chiude');
  check(await add.evaluate(el => el === document.activeElement), 'il fuoco torna su «Aggiungi bolletta»');
  await add.click();
  await dialog.waitFor({ timeout: 5000 });
  await page.mouse.click(5, 5);
  await page.waitForTimeout(300);
  check(await dialog.count() === 0, 'il tocco sullo sfondo la chiude');

  // 2. Bolletta letta da un testo incollato: resta aperta con Esc e con il tocco sullo sfondo.
  await ui.go(tr('nav.connect'));
  await main.locator('details.csv-secondary', { has: page.locator('textarea.bill-paste') }).locator('summary').click();
  await main.locator('textarea.bill-paste').fill(BILL_TEXT);
  await main.getByRole('button', { name: tr('billPaste.recognize') }).click();
  await dialog.waitFor({ timeout: 5000 });
  check(await focusInside('.modal'), 'bolletta letta: il fuoco è dentro la finestra');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await page.waitForTimeout(300);
  check(await dialog.count() === 1, 'bolletta letta: Esc e tocco sullo sfondo non la chiudono');
  await dialog.getByRole('button', { name: tr('ui.close'), exact: true }).click();
  await page.waitForTimeout(300);
  check(await dialog.count() === 0, 'bolletta letta: «Chiudi» la chiude');

  // 3. Piano rate da testo incollato.
  await main.locator('details.rate-paste summary').click();
  await main.locator('details.rate-paste textarea').fill(RATES_TEXT);
  await main.getByRole('button', { name: tr('rateImport.recognize') }).click();
  const rates = page.locator('.rate-modal[role=dialog]');
  await rates.waitFor({ timeout: 8000 });
  const ratesTitle = (await rates.locator('#rate-modal-title').innerText()).trim();
  check(await page.getByRole('dialog', { name: ratesTitle }).count() === 1, `piano rate: finestra con nome «${ratesTitle}»`);
  await rates.getByRole('button', { name: tr('ui.close'), exact: true }).click();
  await page.waitForTimeout(300);
  check(await rates.count() === 0, 'piano rate: «Chiudi» la chiude');
  await main.getByRole('button', { name: tr('rateImport.recognize') }).click();
  await rates.waitFor({ timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check(await rates.count() === 0, 'piano rate: Esc la chiude');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
  await ui.context.close();

  // 4. Telefono: campi a 16 px e aree di tocco di almeno 44 px.
  const phone = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z', viewport: { width: 390, height: 844 }, device: { isMobile: true, hasTouch: true } });
  const p = phone.page;
  check(await phone.login(anna), 'telefono: Anna entra');
  await p.locator('select.house-switch').selectOption(HOME);
  await p.waitForTimeout(1000);
  await phone.go(tr('nav.bills'));
  await p.locator('main').getByRole('button', { name: tr('bills.add') }).click();
  await p.locator('.modal[role=dialog]').waitFor({ timeout: 5000 });
  const sizes = await p.locator('.modal').evaluate(modal => [...modal.querySelectorAll('input:not([type=checkbox]), select, textarea')]
    .map(el => parseFloat(getComputedStyle(el).fontSize)));
  check(sizes.length > 3 && sizes.every(size => size >= 16), `telefono: campi della finestra a 16 px o più (${[...new Set(sizes)].join(', ')})`);
  await p.keyboard.press('Escape');
  await phone.go(tr('nav.tasks'));
  // Tocco 8 px fuori dal disegno della casella: arriva ancora alla casella.
  const reach = async locator => {
    const box = await locator.boundingBox();
    if (!box) return { ok: false, size: 0 };
    const ok = await p.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.task-check, .toast button')), { x: box.x + box.width + 8, y: box.y + box.height / 2 });
    return { ok, size: Math.round(Math.min(box.width, box.height)) };
  };
  const box = await reach(p.locator('.task-check').first());
  check(box.ok, `telefono: casella dell'attività (${box.size} px disegnata) toccabile anche 8 px più in là`);
  // Un avviso: pagamento della bolletta.
  await phone.go(tr('nav.bills'));
  await p.locator('main .pay-action').first().click();
  await p.locator('.toast').waitFor({ timeout: 5000 });
  const close = await reach(p.locator('.toast button'));
  check(close.ok, `telefono: «Chiudi» dell'avviso (${close.size} px disegnato) toccabile anche 8 px più in là`);
  check(!phone.errors.length, `telefono: nessun errore nella pagina${phone.errors.length ? ': ' + phone.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
