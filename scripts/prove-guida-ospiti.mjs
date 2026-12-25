// Guida per gli ospiti (25 dicembre 2026, giro 13; migrate_v93), nel browser con accesso e il Supabase finto.
// Casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto; un ospite apre il link senza account.
// - guida, Wi-Fi (password corta rifiutata, nascosta finché non si tocca), istruzioni e numeri, ordine;
// - link per ospiti e per chi bada alla casa: che cosa vede ciascuno; revoca, scadenza, codice sbagliato;
// - foglio da stampare senza le voci riservate; ricerca; «Annulla»; telefono; axe.
// Uso: node scripts/prove-guida-ospiti.mjs [http://localhost:3000]   (server con SUPABASE_SECRET_KEY)
import { BASE, checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Guida per gli ospiti');
const tr = (key, params) => translate('it', key, params), g = (key, params) => tr(`guide.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', PASSWORD = 'estate2026!';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_guides', 'home_guide_items', 'home_guide_links', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser);
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .guide'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const panel = id => area.locator(`section[aria-labelledby="${id}"]`), button = (box, name) => box.getByRole('button', { name, exact: true });
const save = async box => { await button(box, g('save')).click(); await pause(600); };
const field = (box, label) => box.getByLabel(label, { exact: true });
async function addItem(id, add, fields, sitter = false) {
  const box = panel(id); await button(box, add).click();
  for (const [label, value] of fields) await field(box, label).fill(value);
  if (sitter) await field(box, g('sitterOnly')).check();
  await save(box);
}
async function newLink(label, sitter) {
  const box = panel('guide-links'); await button(box, g('addLink')).click();
  await field(box, g('linkLabel')).fill(label);
  if (sitter) await box.locator('.guide-choice input').nth(1).check();
  await button(box, g('createLink')).click(); await pause(1200);
  return text(box.locator('.guide-made code'));
}
const visitor = await browser.newContext({ locale: 'it-IT', viewport: { width: 390, height: 844 } }), guest = await visitor.newPage(), guestErrors = [];
guest.on('pageerror', e => guestErrors.push(e.message));
const openGuest = async url => { await guest.goto(url, { waitUntil: 'networkidle' }); return text(guest.locator('main')); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.guide')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, g('create')).click();
  check(await field(area, g('name')).inputValue() === 'Casa Rossi', 'il nome della casa è già scritto');
  await field(area, g('welcome')).fill('Benvenuti!\nFate come a casa vostra.'); await field(area, g('address')).fill('Via Roma 1, Torino'); await save(area);

  // Wi-Fi.
  const wifi = panel('guide-wifi');
  await button(wifi, g('addWifi')).click();
  await field(wifi, g('wifiName')).fill('CasaRossi'); await field(wifi, g('wifiPassword')).fill('corta'); await save(wifi);
  check((await text(toast)).includes(g('error.wifiPassword')) && !fake.rows('home_guides')[0].wifi_name, 'password troppo corta: non si salva');
  await field(wifi, g('wifiPassword')).fill(PASSWORD); await save(wifi); await pause(600);
  check(!(await text(wifi)).includes(PASSWORD) && await wifi.locator('img.guide-qr').count() === 1, 'QR del Wi-Fi; la password è nascosta');
  await button(wifi, g('showPassword')).click();
  check((await text(wifi)).includes(PASSWORD), '«Mostra la password»');

  // Istruzioni e numeri.
  await button(panel('guide-info'), g('addInfo')).click(); await button(panel('guide-info'), g('topic.heating')).click();
  check(await field(panel('guide-info'), g('title')).inputValue() === g('topic.heating'), 'argomento suggerito: il titolo è scritto');
  await field(panel('guide-info'), g('body')).fill('Il termostato è in corridoio.'); await save(panel('guide-info'));
  await addItem('guide-info', g('addInfo'), [[g('title'), 'Rifiuti'], [g('body'), 'Umido il lunedì sera.']]);
  await addItem('guide-info', g('addInfo'), [[g('title'), 'Allarme'], [g('body'), 'Si spegne dal pannello.']], true);
  await addItem('guide-phone', g('addPhone'), [[g('who'), 'Idraulico'], [g('phone'), '011 123456']]);
  await button(panel('guide-info'), g('upNamed', { title: 'Rifiuti' })).click(); await pause(700);
  const titles = () => panel('guide-info').locator('.guide-item b').allInnerTexts();
  check((await titles()).join() === 'Rifiuti,Riscaldamento,Allarme', 'ordine cambiato con le frecce');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  // Link: per gli ospiti e per chi bada alla casa.
  const forGuest = await newLink('Zia Pina', false);
  check(/\/ospiti\/[0-9a-f]{64}$/.test(forGuest) && fake.rows('home_guide_links').every(l => !JSON.stringify(l).includes(forGuest.slice(-64))), 'link creato; nel database solo l\'impronta del codice');
  check(!(await area.locator('.guide-blocked').count()), 'il server ha la chiave: nessun avviso');
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/guida.png`, fullPage: true });
  const forSitter = await newLink('Vicina', true);
  let t = await openGuest(forGuest);
  check(t.includes('Casa Rossi') && t.includes(PASSWORD) && t.includes('Umido il lunedì sera.') && t.includes('011 123456') && t.includes('Fate come a casa vostra.'), 'l\'ospite, senza account, vede Wi-Fi, istruzioni e numeri');
  check(!t.includes('Allarme') && !(await guest.content()).includes('Allarme'), 'ma non le voci per chi bada alla casa, nemmeno nel codice della pagina');
  check(await guest.locator('a[href="tel:011123456"]').count() === 1 && await guest.locator('meta[name="robots"][content*="noindex"]').count() === 1 && !(await guest.title()).includes('Rossi'), 'numero da toccare, pagina fuori dai motori di ricerca, titolo senza il nome della casa');
  if (process.env.SCATTI) await guest.screenshot({ path: `${process.env.SCATTI}/ospite.png`, fullPage: true });
  await guest.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  axe = await guest.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map(v => `${v.id}:${v.nodes.length}`));
  const wide = await guest.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(!axe.length && wide <= 0, `pagina dell'ospite: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  check((await openGuest(forSitter)).includes('Allarme'), 'chi bada alla casa vede anche l\'allarme');
  check((await openGuest(`${BASE}/ospiti/${'a'.repeat(64)}`)).includes(tr('guest.unavailable')) && (await openGuest(`${BASE}/ospiti/ciao`)).includes(tr('guest.unavailable')), 'codice sbagliato: niente');
  await button(panel('guide-links'), g('revokeNamed', { title: 'Zia Pina' })).click(); await ui.confirm();
  t = await openGuest(forGuest);
  check(t.includes(tr('guest.unavailable')) && !t.includes(PASSWORD) && (await text(panel('guide-links'))).includes(g('ended', { count: 1 })), 'revocato: non si apre più');
  fake.rows('home_guide_links').find(l => l.label === 'Vicina').expires_at = new Date(Date.now() - 60e3).toISOString();
  check((await openGuest(forSitter)).includes(tr('guest.unavailable')), 'scaduto: non si apre più');
  check(!guestErrors.length, `nessun errore nella pagina dell'ospite${guestErrors.length ? ': ' + guestErrors[0] : ''}`);

  // Foglio da stampare: compare solo per la stampa, senza le voci riservate.
  await page.evaluate(() => { window.print = () => { window.stampato = document.querySelector('.guide-sheet')?.textContent || ''; window.dispatchEvent(new Event('afterprint')); }; });
  await button(area, g('print')).click(); await pause(1000);
  const sheet = await page.evaluate(() => window.stampato || '');
  check(sheet.includes(PASSWORD) && sheet.includes('Rifiuti') && !sheet.includes('Allarme') && !(await area.locator('.guide-sheet').count()), 'foglio da stampare con Wi-Fi e istruzioni, senza le voci riservate');

  // Ricerca ed eliminazione con «Annulla».
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog');
  await search.locator('input').first().fill('termostato'); await pause(900);
  check((await text(search)).includes(g('topic.heating')), 'la ricerca trova l\'istruzione');
  await search.locator('input').first().fill(PASSWORD); await pause(900);
  check(!(await search.locator('.search-result').count()), 'la password del Wi-Fi no');
  await page.keyboard.press('Escape'); await pause(300);
  await button(panel('guide-name'), g('deleteNamed', { title: 'Casa Rossi' })).click(); await ui.confirm();
  check(!fake.rows('home_guides').length && !fake.rows('home_guide_items').length, 'guida eliminata');
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Casa Rossi' }), exact: true }).click(); await pause(1000);
  check(fake.rows('home_guides').length === 1 && fake.rows('home_guide_items').length === 4 && (await titles()).length === 3, '«Annulla»: torna con le sue voci');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Bruno legge soltanto, dal telefono.
  const his = await openPage(browser, { viewport: { width: 390, height: 844 } });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.guide'));
  const hisArea = his.page.locator('main .guide'); await hisArea.locator('.guide-item').first().waitFor({ timeout: 10000 });
  check(!(await hisArea.locator('.icon-button.danger, section[aria-labelledby="guide-links"]').count()) && (await text(hisArea)).includes('Rifiuti'), 'Bruno legge la guida: niente modifiche né link');
  const side = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  axe = await his.axe();
  check(side <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${side}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
