// Menu su misura (25 dicembre 2026, giro 13; migrate_v91), nel browser con accesso e il Supabase finto.
// - dal fondo del menu si arriva a «Il tuo menu»; preferiti in alto, in ordine, senza doppioni;
// - una sezione nascosta sparisce dal menu, la ricerca la trova e finché è aperta si vede;
// - «Solo l'essenziale» con «Annulla»; salvataggio non riuscito: il menu torna com'era e un messaggio lo dice;
// - le scelte restano dopo una ricarica e su un altro dispositivo; Bruno ha il suo menu completo; axe.
// Uso: node scripts/prove-menu-su-misura.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Menu su misura');
const tr = (key, params) => translate('it', key, params), nav = id => tr('nav.' + id);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('user_home_preferences', [{ user_id: A, widget_order: ['bills', 'tasks'], layout: 'expanded', show_today: false, menu_favorites: [], menu_hidden: [] }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-25T09:00:00Z' });
const { page } = ui;
const names = async (target = page) => (await target.locator('nav.nav .nav-item').allInnerTexts()).map(t => t.trim());
const favorites = async (target = page) => (await target.locator('nav.nav .nav-favorites .nav-item').allInnerTexts()).map(t => t.trim());
const prefs = () => fake.rows('user_home_preferences').find(p => p.user_id === A);
const editor = page.locator('main .menu-editor'), toast = page.locator('.toast');
const star = id => editor.getByRole('button', { name: tr('menu.favoriteNamed', { name: nav(id) }), exact: true });
const box = id => editor.getByRole('checkbox', { name: nav(id), exact: true });
const pause = ms => page.waitForTimeout(ms);

try {
  check(await ui.login(anna), 'Anna entra');
  await ui.openMenu();
  const all = await names();
  check(all.length >= 50 && new Set(all).size === all.length, `menu completo: ${all.length} sezioni, nessuna ripetuta`);

  // Dal fondo del menu alla scelta.
  await page.getByRole('button', { name: nav('customize'), exact: true }).click();
  await editor.waitFor({ timeout: 10000 }); await pause(500);
  check(await editor.locator('details').evaluate(d => d.open) && await editor.locator('h2').evaluate(h => h === document.activeElement && h.getBoundingClientRect().top < innerHeight), '«Personalizza il menu» apre la scelta delle sezioni');
  await star('shopping').click(); await star('bills').click(); await star('agenda').click(); await pause(400);
  check((await favorites()).join() === [nav('shopping'), nav('bills'), nav('agenda')].join(), 'tre preferiti in alto, nell\'ordine scelto');
  await editor.getByRole('button', { name: tr('menu.upNamed', { name: nav('bills') }), exact: true }).click(); await pause(600);
  let now = await names();
  check((await favorites())[0] === nav('bills') && now.length === all.length && new Set(now).size === now.length, 'Bollette per prime; ogni voce c\'è una volta sola');
  check(prefs().menu_favorites.join() === 'bills,shopping,agenda' && prefs().layout === 'expanded' && prefs().widget_order.join() === 'bills,tasks' && prefs().show_today === false, 'salvato, e la Home resta come l\'aveva scelta');

  // Nascondere, ricerca, sezione aperta.
  await box('fraud').uncheck(); await box('radar').uncheck(); await box('shopping').uncheck(); await pause(700);
  now = await names();
  check(![nav('fraud'), nav('radar'), nav('shopping')].some(n => now.includes(n)) && (await favorites()).length === 2, 'tre sezioni nascoste; la Spesa non è più tra i preferiti');
  check(prefs().menu_hidden.slice().sort().join() === 'fraud,radar,shopping' && await page.getByRole('button', { name: tr('nav.hiddenCount', { count: 3 }), exact: true }).count() === 1, 'il fondo del menu dice che sono 3');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog');
  await search.locator('input').first().fill(nav('radar').slice(0, 5)); await pause(700);
  await search.locator('.search-section', { hasText: nav('radar') }).first().click(); await pause(1200);
  check((await page.locator('.crumb b').innerText()) === nav('radar') && (await names()).includes(nav('radar')), 'la ricerca la trova; aperta, si vede nel menu');
  await ui.go(nav('bills'));
  check(!(await names()).includes(nav('radar')), 'cambiando pagina torna nascosta');

  // Essenziale con «Annulla».
  await page.getByRole('button', { name: tr('nav.hiddenCount', { count: 3 }), exact: true }).click(); await editor.waitFor(); await pause(400);
  await editor.getByRole('button', { name: tr('menu.essential'), exact: true }).click(); await pause(600);
  now = await names();
  check(now.length <= 17 && now.includes(nav('bills')) && !now.includes(nav('pets')) && now.includes(nav('settings')), `«Solo l'essenziale»: ${now.length} sezioni`);
  await toast.getByRole('button', { name: tr('undo.action'), exact: true }).click(); await pause(700);
  check((await names()).length === all.length - 3 && prefs().menu_hidden.length === 3, '«Annulla»: come prima');

  // Salvataggio non riuscito.
  await page.route('**/rest/v1/user_home_preferences*', route => route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"guasto di prova","code":"XX000"}' }) : route.continue());
  await box('pets').click(); await pause(900); // click: la casella torna subito com'era
  check(await box('pets').isChecked() && (await names()).includes(nav('pets')) && (await toast.count()) > 0, 'salvataggio non riuscito: la voce torna e un messaggio lo dice');
  await page.unroute('**/rest/v1/user_home_preferences*');
  await editor.getByRole('button', { name: tr('menu.all'), exact: true }).click(); await pause(700);
  check((await names()).length === all.length && !prefs().menu_hidden.length && (await favorites()).length === 2, '«Mostra tutto»: menu completo, preferiti al loro posto');
  await box('taxes').uncheck(); await pause(700);
  await page.reload({ waitUntil: 'networkidle' }); await page.locator('nav .nav-group-head').first().waitFor({ timeout: 20000 }); await pause(600); await ui.openMenu();
  check(!(await names()).includes(nav('taxes')) && (await favorites()).join() === [nav('bills'), nav('agenda')].join(), 'dopo una ricarica il menu è quello scelto');
  const errors = ui.errors.filter(e => !e.includes('guasto di prova'));
  check(!errors.length, `nessun errore nella pagina${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);

  // Stesso browser, un'altra persona: il suo menu.
  await ui.logout(); await ui.login(bruno); await pause(800); await ui.openMenu();
  check((await names()).length === all.length && !(await favorites()).length, 'Bruno, sullo stesso computer, ha il menu completo');

  // Anna dal telefono.
  const hers = await openPage(browser, { fixedTime: '2026-12-25T09:00:00Z', viewport: { width: 390, height: 844 } });
  await hers.login(anna); await hers.page.waitForTimeout(800); await hers.openMenu();
  check((await favorites(hers.page)).join() === [nav('bills'), nav('agenda')].join() && !(await names(hers.page)).includes(nav('taxes')), 'sul telefono di Anna lo stesso menu');
  await hers.page.locator('.nav-customize').click(); await hers.page.locator('main .menu-editor').waitFor(); await hers.page.waitForTimeout(500);
  const wide = await hers.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0 && !(await hers.page.locator('.sidebar-show').count()), `il menu si chiude, niente scorrimento di lato (${wide})`);
  if (process.env.SCATTI) { await hers.page.screenshot({ path: `${process.env.SCATTI}/menu-telefono.png` }); await hers.openMenu(); await hers.page.waitForTimeout(600); await hers.page.locator('nav.nav').evaluate(n => n.scrollTo(0, 0)); await hers.page.screenshot({ path: `${process.env.SCATTI}/menu-aperto.png` }); await hers.page.keyboard.press('Escape'); await hers.page.waitForTimeout(400); }
  // Aperto il menu, un tocco fuori lo chiude: da inerte lo sfondo non riceveva più i tocchi.
  await hers.openMenu(); await hers.page.waitForTimeout(500); await hers.page.locator('.mobile-backdrop').click({ position: { x: 380, y: 400 }, timeout: 5000 }).catch(() => {}); await hers.page.waitForTimeout(400);
  check(!(await hers.page.locator('.sidebar-show').count()), 'un tocco fuori dal menu lo chiude');
  axe = await hers.axe();
  check(!axe.length, `axe sul telefono: ${axe.join(', ') || 'nessun problema'}`);
} catch (error) {
  // Se la pagina non è quella attesa, si vede che cosa mostra.
  check(false, `errore: ${error.message}\nNella pagina: ${(await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}\n${ui.errors.slice(-5).join(' | ')}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
