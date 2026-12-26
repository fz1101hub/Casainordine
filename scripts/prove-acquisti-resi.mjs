// Acquisti, pacchi e resi (26 dicembre 2026, giro 15; migrate_v99), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 11 gennaio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - un acquisto online arriva («Annulla» compreso), si propongono 14 giorni, si rende, si aspetta il rimborso, arriva;
// - ordine annullato prima della consegna; comprato in negozio: già in casa; garanzia nel modulo giusto;
// - date sbagliate rifiutate; eliminato e rimesso; Home, Agenda e ricerca; Bruno legge soltanto; telefono; axe.
// Uso: node scripts/prove-acquisti-resi.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Acquisti, pacchi e resi');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`purchases.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-11T06:30:00Z';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_purchases', 'home_recycle_bin', 'maintenance_assets']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .purchases'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const waiting = area.locator('section[aria-labelledby="purchases-waiting"]'), open = area.locator('section[aria-labelledby="purchases-open"]');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (box, label) => box.getByLabel(label, { exact: true });
const save = async box => { await button(box, c('save')).click(); await pause(600); };
const undo = async () => { await toast.locator('.toast-action').click(); await pause(800); };
const named = title => fake.rows('home_purchases').find(p => p.title === title);
async function add(values, { shop = false } = {}) {
  await button(waiting, c('add')).click();
  if (shop) await waiting.getByLabel(c('online')).uncheck();
  for (const [key, value] of Object.entries(values)) await field(waiting, c(key)).fill(value);
  await save(waiting);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.purchases')); await area.waitFor({ timeout: 10000 }); await pause(500);

  // Online: arriva, si rende, torna il denaro.
  await add({ title: 'Scarpe da corsa', shop: 'Negozio online', amount: '89,90', bought: '2027-01-05', arrives: '2027-01-02', tracking: 'https://corriere.example/x/1' });
  check(await field(waiting, c('arrives')).evaluate(i => i.validity.rangeUnderflow) && !fake.rows('home_purchases').length, 'arrivo prima dell\'acquisto: non si salva');
  await field(waiting, c('arrives')).fill('2027-01-09'); await save(waiting);
  check((await text(waiting)).includes('In ritardo') && (await waiting.locator('a').getAttribute('href')) === 'https://corriere.example/x/1' && named('Scarpe da corsa').amount_cents === 8990, 'in arrivo, in ritardo, con il collegamento alla spedizione');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await button(waiting, c('arrivedNamed', { title: 'Scarpe da corsa' })).click(); await pause(700);
  check(named('Scarpe da corsa').arrived_on === '2027-01-11' && named('Scarpe da corsa').return_by === '2027-01-25' && (await text(open)).includes('ancora 14 giorni'), 'arrivato: 14 giorni per il reso');
  await undo();
  check(named('Scarpe da corsa').arrived_on === null && named('Scarpe da corsa').return_by === null && (await text(waiting)).includes('Scarpe da corsa'), '«Annulla»: di nuovo in arrivo');
  await button(waiting, c('arrivedNamed', { title: 'Scarpe da corsa' })).click(); await pause(700);
  await button(open, c('giveBackNamed', { title: 'Scarpe da corsa' })).click();
  check(await field(open, c('refundAmount')).inputValue() === '89.9' || await field(open, c('refundAmount')).inputValue() === '89,90' || await field(open, c('refundAmount')).inputValue() === '89,9', 'il rimborso proposto è il prezzo');
  await field(open, c('refundAmount')).fill('80,00'); await save(open);
  check(named('Scarpe da corsa').refund_cents === 8000 && named('Scarpe da corsa').refund_by === '2027-01-25' && (await text(open)).includes('80,00 €'), 'reso spedito: rimborso atteso di 80 euro');
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/acquisti.png`, fullPage: true });
  await button(open, c('refundedNamed', { title: 'Scarpe da corsa' })).click(); await pause(700);
  check(named('Scarpe da corsa').refunded_on === '2027-01-11' && (await text(open)).includes(c('closed', { count: 1 })), 'rimborso ricevuto: chiuso');

  // Ordine annullato; comprato in negozio; tenuto; garanzia.
  await add({ title: 'Lampada', amount: '25', bought: '2027-01-08' });
  await button(waiting, c('cancelOrderNamed', { title: 'Lampada' })).click(); await save(waiting);
  check(named('Lampada').returned_on === '2027-01-11' && named('Lampada').arrived_on === null && (await text(open)).includes('Lampada'), 'ordine annullato: si aspetta solo il rimborso');
  await add({ title: 'Frullatore', shop: 'Negozio in centro', bought: '2027-01-10', returnBy: '2027-01-13' }, { shop: true });
  check(named('Frullatore').arrived_on === '2027-01-10' && (await text(open)).includes('Frullatore') && await open.locator('.cards-soon', { hasText: 'ancora 2 giorni' }).count() === 1, 'comprato in negozio: è già in casa, reso in evidenza');
  await button(open, c('keepNamed', { title: 'Frullatore' })).click(); await pause(700);
  check(named('Frullatore').kept_on === '2027-01-11', '«Lo tengo»'); await undo(); check(named('Frullatore').kept_on === null, 'e «Annulla»');
  await button(open, c('deleteNamed', { title: 'Frullatore' })).click(); await ui.confirm(); check(!named('Frullatore'), 'eliminato'); await undo(); check(Boolean(named('Frullatore')), '«Annulla»: rimesso');
  axe = await ui.axe(); check(!axe.length, `axe con tutte le parti: ${axe.join(', ') || 'nessun problema'}`);

  // Home, Agenda, ricerca.
  await add({ title: 'Libro', bought: '2027-01-10', arrives: '2027-01-12' });
  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700);
  check((await text(box)).includes('In arrivo: Libro') && (await text(box)).includes('Ultimo giorno per il reso: Frullatore'), 'in Home il pacco di domani e il reso che scade');
  await ui.go(tr('nav.agenda')); await pause(900); check((await ui.main()).includes('In arrivo: Libro'), 'e nell\'Agenda');
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('Frullatore'); await pause(900);
  check(await search.locator('.search-result', { hasText: 'Frullatore' }).count() > 0, 'la ricerca lo trova'); await page.keyboard.press('Escape');
  await ui.go(tr('nav.purchases')); await pause(700); await button(open, c('warrantyNamed', { title: 'Frullatore' })).click(); await pause(1200);
  const values = await page.locator('main form input').evaluateAll(list => list.map(i => i.value));
  check(values.includes('Frullatore') && values.includes('2027-01-10') && values.includes('2029-01-10') && !(await page.locator('.capture-note').count()), 'la garanzia: il modulo è già scritto, due anni dalla consegna');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.purchases')); const hisArea = his.page.locator('main .purchases'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(!(await hisArea.getByRole('button').count()), 'Bruno legge soltanto');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await his.page.screenshot({ path: `${process.env.SCATTI}/acquisti-telefono.png`, fullPage: true });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
