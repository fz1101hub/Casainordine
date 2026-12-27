// Vista semplice (26 dicembre 2026, giro 17), nel browser con accesso e il Supabase finto. Giorno fisso: sabato 26
// dicembre 2026, casa «Casa Rossi».
// - si accende dalle Impostazioni: niente menu, scritte più grandi, data, medicine da segnare, oggi in casa, telefoni;
// - i pulsanti sono i preferiti del menu; «Indietro»; resta dopo una ricarica; si torna alla vista completa con una
//   conferma; sul telefono senza scorrimento di lato; axe, anche con il tema scuro.
// Uso: node scripts/prove-vista-semplice.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Vista semplice');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2026-12-26T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (n, extra) => ({ id: `a5000000-0000-4000-8000-0000000000${n}`, user_id: A, home_id: HOME, notes: '', created_at: '2026-12-01T10:00:00Z', ...extra });
fake.seed('home_contacts', [row(10, { name: 'Dottor Verdi', role: 'medico', category: 'health', phone: '0521 123456', phone2: '', email: '', address: '', hours: '', favorite: true }), row(11, { name: 'Idraulico', role: '', category: 'services', phone: '333 1112223', phone2: '', email: '', address: '', hours: '', favorite: false })]);
fake.seed('bills', [row(20, { title: 'Luce', supplier: 'Luce Prova', category: 'Luce', amount: 60, due_date: '2026-12-30', paid_at: null, is_estimate: false, source: 'manual' })]);
fake.seed('health_people', [row(30, { name: 'Nonna Pina', relation: 'parent', birth_on: '1940-01-01', vaccine_plan: 'off', checkup_plan: false })]);
fake.seed('health_therapies', [row(31, { person_id: row(30).id, kind: 'medicine', name: 'Pastiglia pressione', dose: '1', instructions: '', times: ['08:00', '20:00'], every_days: 1, weekdays: [], start_on: '2026-12-01', end_on: null, remind: true, stock_item_id: null, stock_use: 0 })]);
fake.seed('home_events', [row(40, { title: 'Pranzo da Luca', on_date: '2026-12-26', until_on: null, at_time: '13:00:00', ends_time: null, place: '', people: '', repeats: 'none', repeat_until: null, remind_days: null })]);
for (const t of ['health_doses', 'home_shopping', 'user_home_preferences', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const pause = ms => page.waitForTimeout(ms), home = page.locator('main .simple-home'), text = async l => (await l.innerText().catch(() => '')).replace(/\s+/g, ' ');
const tiles = async (target = page) => (await target.locator('.simple-tiles b').allInnerTexts()).map(t => t.trim());

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  const before = await page.locator('main h1').first().evaluate(e => e.getBoundingClientRect().height);
  await ui.go(tr('nav.settings')); await page.getByLabel(tr('settings.simple.toggle'), { exact: true }).click(); await home.waitFor({ timeout: 10000 }); await pause(1200);
  check(!(await page.locator('#menu').isVisible()) && await page.locator('html[data-simple]').count() === 1 && before > 0, 'accesa dalle Impostazioni: il menu non c\'è più');
  const all = await text(home); check(/sabato 26 dicembre/i.test(all) && all.includes('Pranzo da Luca') && all.includes('Pastiglia pressione'), 'la data, le medicine e il pranzo di oggi');
  check((await tiles()).join() === ['shopping', 'contacts', 'health', 'agenda', 'bills', 'tasks'].map(id => tr('nav.' + id)).join() && all.includes(tr('home.simple.bills', { count: 1 })), 'sei pulsanti grandi, con una bolletta da pagare');
  check(await home.locator('a[href="tel:0521123456"]').count() === 1 && await home.locator('a[href="tel:3331112223"]').count() === 0 && await home.locator('a[href="tel:112"]').count() === 1, 'da chiamare: il medico preferito e il 112');
  await home.locator('.home3-check').first().click(); await pause(800); check(fake.rows('health_doses').some(d => d.status === 'taken'), 'la medicina si segna presa da qui');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/semplice.png`, fullPage: true });
  await page.locator('.simple-tiles button', { hasText: tr('nav.shopping') }).click(); await pause(900);
  check((await ui.main()).includes(tr('nav.shopping')) && await page.locator('.simple-back').isVisible(), 'un pulsante apre la sezione');
  await page.locator('.simple-back').click(); await pause(700); check(await home.isVisible(), '«Indietro» torna ai pulsanti');
  await page.reload({ waitUntil: 'load' }); await home.waitFor({ timeout: 20000 }); check(!(await page.locator('#menu').isVisible()), 'dopo una ricarica resta la vista semplice');

  const phone = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 740 } });
  await phone.page.addInitScript(() => { try { localStorage.setItem('casa-vista-semplice', '1'); localStorage.setItem('casainordine-theme', 'dark'); } catch {} });
  await phone.page.goto('about:blank'); await phone.login(anna); await phone.page.locator('select.house-switch').selectOption(HOME); await phone.page.waitForTimeout(1500);
  const wide = () => phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await phone.axe();
  check((await wide()) <= 0 && !axe.length && await phone.page.locator('.simple-tiles button').count() === 6, `sul telefono, tema scuro: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${await wide()}`);
  if (process.env.SCATTI) await phone.page.screenshot({ path: `${process.env.SCATTI}/semplice-telefono.png`, fullPage: true });
  for (const name of ['shopping', 'bills', 'health']) { await phone.page.locator('.simple-tiles button', { hasText: tr('nav.' + name) }).click(); await phone.page.waitForTimeout(900); const over = await wide(); check(over <= 0, `${tr('nav.' + name)}: niente scorrimento di lato (${over})`); await phone.page.locator('.simple-back').click(); await phone.page.waitForTimeout(500); }

  await home.getByRole('button', { name: tr('simple.exit'), exact: true }).click(); await ui.confirm(); await pause(600);
  check(await page.locator('#menu').isVisible() && !(await home.count()) && await page.locator('html[data-simple]').count() === 0, 'con una conferma si torna alla vista completa');
  check(!ui.errors.length && !phone.errors.length, `nessun errore nella pagina${[...ui.errors, ...phone.errors].length ? ': ' + [...ui.errors, ...phone.errors].slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
