// Lingua dell'account nel browser con accesso e il Supabase finto (scelta dell'utente del 1° dicembre
// 2026, «Prove più solide», seconda parte): prende il posto delle prove che cercavano pezzi di codice
// in app/LanguageProvider.jsx. Qui si guarda cosa succede con una rete lenta e due persone sullo
// stesso dispositivo:
// - la lingua salvata nell'account arriva all'accesso (anche nell'attributo lang della pagina);
// - una scelta fatta a mano vince su una lettura lenta della lingua salvata;
// - cambiando account non si vede mai la lingua dell'altra persona, nemmeno mentre si legge la sua;
// - un salvataggio non riuscito si dice (nella lingua scelta), e l'errore di una scelta vecchia non
//   compare dopo una scelta più recente andata a buon fine.
// Uso: node scripts/prove-lingua-account.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker("Lingua dell'account");
const A = '11111111-1111-4111-8111-111111111111', L = '33333333-3333-4333-8333-333333333333';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const luca = person('luca', L, 'luca@example.org');
fake.seed('user_language_preferences', [{ user_id: A, language: 'en', updated_at: '2026-11-01T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const lang = () => page.evaluate(() => document.documentElement.lang);
const pick = code => page.locator('#topbar-language').selectOption(code);
const saved = id => fake.rows('user_language_preferences').find(r => r.user_id === id)?.language;
const PREFS = '**/rest/v1/user_language_preferences*';
// Risposta presa subito dal server e consegnata al browser più tardi (rete lenta).
let pendingReads = 0;
const slowRead = ms => page.route(PREFS, async route => {
  if (route.request().method() !== 'GET') return route.continue();
  pendingReads++;
  const response = await route.fetch();
  await new Promise(r => setTimeout(r, ms));
  await route.fulfill({ response });
  pendingReads--;
});

try {
  // 1. La lingua dell'account arriva all'accesso.
  check(await ui.login(anna), 'Anna entra');
  await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 8000 }).catch(() => {});
  check(await lang() === 'en', `la lingua salvata nell'account (inglese) arriva all'accesso (lang=${await lang()})`);
  check(await page.getByRole('button', { name: translate('en', 'nav.settings'), exact: true }).count() > 0, 'menu in inglese');
  check(await ui.logout(translate('en', 'ui.signOut')), 'Anna esce');

  // 2. Lettura lenta della lingua salvata, scelta a mano nel frattempo: vince la scelta.
  await slowRead(3000);
  check(await ui.login(anna), 'Anna rientra con la rete lenta');
  check(pendingReads > 0, 'la lettura della lingua salvata è ancora in corso quando Anna sceglie');
  await pick('fr');
  await page.waitForTimeout(3800);
  check(await lang() === 'fr', `scelta a mano (francese) dopo l'accesso: la lettura lenta dell'inglese non la copre (lang=${await lang()})`);
  check(saved(A) === 'fr', `la scelta è salvata nell'account (${saved(A)})`);
  check(await ui.logout(translate('fr', 'ui.signOut')), 'Anna esce');

  // 3. Un'altra persona sullo stesso dispositivo: mai la lingua di Anna, nemmeno durante la lettura.
  check(await ui.login(luca), 'Luca entra sullo stesso dispositivo (lettura ancora lenta)');
  const during = await lang(), reading = pendingReads > 0;
  await page.waitForTimeout(3800);
  check(reading && during === 'it' && await lang() === 'it', `Luca vede l'italiano del dispositivo, non il francese di Anna, anche durante la lettura (${reading}: ${during} → ${await lang()})`);
  await page.unroute(PREFS);

  // 4. Salvataggio non riuscito: l'errore si dice, nella lingua scelta; un salvataggio riuscito lo toglie.
  await page.route(PREFS, route => (route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'errore finto' }) })
    : route.continue()));
  await pick('de');
  const alert = page.locator('.language-picker [role=alert]').first();
  await alert.waitFor({ timeout: 6000 }).catch(() => {});
  check((await alert.innerText().catch(() => '')) === translate('de', 'settings.language.error'), 'salvataggio non riuscito: errore mostrato, in tedesco');
  check(saved(L) === undefined, 'nel database non c\'è niente di Luca');
  await page.unroute(PREFS);
  await pick('es');
  await page.waitForTimeout(1200);
  check(!(await page.locator('.language-picker [role=alert]').count()) && saved(L) === 'es', 'scelta successiva riuscita: errore sparito, spagnolo salvato');

  // 5. L'errore di una scelta vecchia (lenta) non compare dopo una più recente andata bene.
  let first = true;
  await page.route(PREFS, async route => {
    if (route.request().method() === 'POST' && first) {
      first = false;
      await new Promise(r => setTimeout(r, 2000));
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'errore finto' }) });
    }
    return route.continue();
  });
  await pick('pt');
  await page.waitForTimeout(200);
  await pick('it');
  await page.waitForTimeout(3000);
  check(await lang() === 'it' && !(await page.locator('.language-picker [role=alert]').count()), 'nessun errore della scelta vecchia sopra quella nuova');
  check(saved(L) === 'it', `salvata l'ultima scelta (${saved(L)})`);
  await page.unroute(PREFS);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
