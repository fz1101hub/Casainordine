// Avviso della sera (25 dicembre 2026, giro 14; migrate_v96), nel browser con accesso e il Supabase finto:
// l'ora si sceglie tra le preferenze degli avvisi, resta dopo una ricarica e si spegne; la Raccolta differenziata
// dice che i ritiri di domani sono già lì. Il testo e l'invio sono in tests/avviso-sera.test.mjs.
// Uso: node scripts/prove-avviso-sera.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Avviso della sera');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('user_alert_preferences', [{ user_id: A, push_waste: true, waste_hour: 21 }]);
fake.seed('home_waste_rules', []); fake.seed('home_waste_days', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-25T09:00:00Z', viewport: { width: 390, height: 844 } });
const { page } = ui, prefs = () => fake.rows('user_alert_preferences').find(p => p.user_id === A), pause = ms => page.waitForTimeout(ms);
const picker = () => page.locator('main label.extra-field').filter({ hasText: new RegExp(`^${tr('extra.alerts.evening')}`) }).locator('select');
try {
  check(await ui.login(anna), 'Anna entra');
  await ui.go(tr('nav.alerts')); await picker().waitFor({ timeout: 10000 }); await pause(600);
  check(await picker().inputValue() === '', 'di partenza è spento');
  await picker().selectOption('20'); await pause(900);
  check(prefs().evening_hour === 20 && prefs().waste_hour === 21 && prefs().push_waste === true, 'scelte le 20; il resto delle preferenze com\'era');
  const axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await page.reload({ waitUntil: 'networkidle' }); await pause(600);
  await ui.go(tr('nav.alerts')); await picker().waitFor(); await pause(600);
  check(await picker().inputValue() === '20', 'dopo una ricarica sono ancora le 20');
  await ui.go(tr('nav.waste')); await pause(900);
  check((await ui.main()).includes(tr('waste.inEvening', { hour: '20:00' })), 'la Raccolta differenziata dice che i ritiri sono nell\'avviso della sera');
  await ui.go(tr('nav.alerts')); await picker().waitFor(); await pause(600); await picker().selectOption(''); await pause(900);
  check(prefs().evening_hour === null, 'spento di nuovo');
  await ui.go(tr('nav.waste')); await pause(900);
  check((await ui.main()).includes(tr('waste.hourHelp')), 'e la differenziata torna ad avvisare da sola');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
