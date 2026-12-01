// Password nel browser con accesso e il Supabase finto (scelta dell'utente del 1° dicembre 2026,
// «Prove più solide», terza parte): prende il posto delle prove che cercavano pezzi di codice in
// app/AccountSecurity.jsx, app/AuthScreen.jsx, app/page.jsx e app/MainApp.jsx.
// - «Password dimenticata?»: senza email chiede di scriverla; con un indirizzo registrato o no la
//   risposta è la stessa (non si rivela chi è iscritto), anche se la rete non risponde.
// - Accesso con una password vecchia più corta di 8 caratteri: entra, poi deve sceglierne una nuova.
// - Nuova password: troppo corta non parte; errore del server o rete assente → messaggio tradotto e la
//   finestra resta usabile; con 8 caratteri si salva e vale per l'accesso successivo.
// Uso: node scripts/prove-password.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch, BASE } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Password');
const tr = key => translate('it', key);
const { fake, person } = await startScenario();
const anna = person('anna', '11111111-1111-4111-8111-111111111111', 'anna@example.org');
// Account di prima della regola degli 8 caratteri.
const OLD = 'corta1', NEW = 'nuova-password-lunga';
fake.addUser('22222222-2222-4222-8222-222222222222', 'vecchio@example.org', { password: OLD });
fake.seed('profiles', [{ id: '22222222-2222-4222-8222-222222222222', email: 'vecchio@example.org', reminders_enabled: true }]);

const browser = await launch();
const ui = await openPage(browser);
const { page } = ui;
const message = async () => (await page.locator('.auth-card').innerText()).replace(/\s+/g, ' ');
const recovers = () => fake.state.requests.filter(r => r.path === '/auth/v1/recover');

try {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const forgot = page.getByRole('button', { name: tr('account.forgot') });
  // 1. Password dimenticata.
  await forgot.click();
  await page.waitForTimeout(300);
  check((await message()).includes(tr('account.forgotNeedEmail')) && !recovers().length, 'senza email: chiede di scriverla e non manda niente');
  await page.locator('input[type=email]').fill('nessuno@example.org');
  await forgot.click();
  await page.waitForTimeout(800);
  const unknown = await message();
  await page.locator('input[type=email]').fill(anna.email);
  await forgot.click();
  await page.waitForTimeout(800);
  const known = await message();
  check(unknown.includes(tr('account.resetSent')) && known.includes(tr('account.resetSent')), 'indirizzo registrato o no: la stessa risposta');
  check(recovers().length === 2 && recovers().every(r => /@example\.org/.test(JSON.stringify(r.body))), 'la richiesta di recupero parte per l\'indirizzo scritto');
  await page.route('**/auth/v1/recover**', route => route.abort('internetdisconnected'));
  await forgot.click();
  await page.waitForTimeout(800);
  check((await message()).includes(tr('account.resetSent')) && !ui.errors.length, 'rete assente: stessa risposta, nessun errore nella pagina');
  await page.unroute('**/auth/v1/recover**');

  // 2. Password vecchia più corta: entra, poi la finestra per sceglierne una nuova.
  check(await ui.login({ email: 'vecchio@example.org', password: OLD }), 'con la password vecchia di 6 caratteri si entra');
  const dialog = page.getByRole('dialog', { name: tr('account.newPasswordTitle') });
  await dialog.waitFor({ timeout: 8000 }).catch(() => {});
  check(await dialog.isVisible() && (await dialog.innerText()).includes(tr('account.passwordUpgrade')), 'e subito si chiede una password nuova di almeno 8 caratteri');
  const field = dialog.locator('input[type=password]');
  const save = dialog.getByRole('button', { name: tr('account.savePassword') });
  const puts = () => fake.state.requests.filter(r => r.method === 'PUT' && r.path === '/auth/v1/user');
  await field.fill('1234567');
  await save.click();
  await page.waitForTimeout(500);
  check(!puts().length && await dialog.isVisible(), '7 caratteri: non parte niente');

  // 3. Errore del server e rete assente: messaggio tradotto, finestra ancora usabile.
  for (const [label, handler] of [['errore del server', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"msg":"errore finto"}' })], ['rete assente', route => route.abort('internetdisconnected')]]) {
    await page.route('**/auth/v1/user**', route => (route.request().method() === 'PUT' ? handler(route) : route.continue()));
    await field.fill(NEW);
    await save.click();
    await dialog.locator('.auth-error').waitFor({ timeout: 6000 }).catch(() => {});
    check((await dialog.locator('.auth-error').innerText().catch(() => '')) === tr('account.passwordFailed') && await save.isEnabled(), `${label}: «${tr('account.passwordFailed')}» e si può riprovare`);
    await page.unroute('**/auth/v1/user**');
  }
  check(fake.state.passwords.get('22222222-2222-4222-8222-222222222222') === OLD, 'finché non riesce la password resta quella di prima');

  // 4. Riuscita: salvata, finestra chiusa, vale per l'accesso successivo.
  await save.click();
  await page.waitForTimeout(1200);
  check(!(await dialog.isVisible()) && (await ui.toast()).includes(tr('account.passwordSaved')), 'password nuova salvata: finestra chiusa e conferma');
  check(fake.state.passwords.get('22222222-2222-4222-8222-222222222222') === NEW, 'nel server c\'è quella nuova');
  check(await ui.logout(), 'esce');
  check(await ui.login({ email: 'vecchio@example.org', password: NEW }), 'e rientra con la password nuova');
  await page.waitForTimeout(1000);
  check(!(await page.getByRole('dialog', { name: tr('account.newPasswordTitle') }).count()), 'senza più la richiesta di cambiarla');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
