// Viaggi e valigie (26 dicembre 2026, giro 15; migrate_v100), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 30 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - un viaggio con chi parte, il documento che scade prima del ritorno, una prenotazione con il codice;
// - valigia: più cose insieme, lista pronta senza doppioni, spunte (anche quando non si salvano), modifica, «Annulla»;
// - la lista di un viaggio passato; eliminato e rimesso tutto; Home, Agenda, ricerca; Bruno; telefono; axe.
// Uso: node scripts/prove-viaggi-valigie.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';
import { parseItems } from '../lib/trips.mjs';

const { check, finish } = checker('Viaggi e valigie');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`trips.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', OLD = '94000000-0000-4000-8000-000000000001', NOW = '2027-06-30T06:30:00Z';
const { fake, person } = await startScenario({ tokenTtl: 400 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_trips', [{ id: OLD, user_id: A, home_id: HOME, title: 'Montagna', place: 'Trento', starts_on: '2026-12-27', ends_on: '2027-01-02', people: ['Anna', 'Zio Pino'], remind: true, notes: '', created_at: '2026-12-01T00:00:00Z' }]);
fake.seed('home_trip_items', [['Anna', 'Scarponi'], ['', 'Tombola'], ['Zio Pino', 'Pipa']].map(([who, title], n) => ({ id: `96000000-0000-4000-8000-00000000000${n}`, trip_id: OLD, who, title, qty: 1, packed: true, position: n, created_at: '2026-12-01T00:00:00Z' })));
fake.seed('family_documents', [{ id: '60000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, holder: 'Giulia', kind: 'identity_card', label: '', expires_on: '2027-07-05', remind_days: 30 }]);
for (const t of ['home_trip_bookings', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW });
const { page, context } = ui;
await context.grantPermissions(['clipboard-read', 'clipboard-write']);
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .trips'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (box, label) => box.getByLabel(label, { exact: true });
const save = async box => { await button(box, c('save')).click(); await pause(600); };
const undo = async () => { await toast.locator('.toast-action').click(); await pause(900); };
const trip = title => area.locator('.trip').filter({ has: page.getByRole('button', { name: title, exact: true }) });
const items = title => fake.rows('home_trip_items').filter(i => i.trip_id === fake.rows('home_trips').find(t => t.title === title)?.id);

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.trips')); await area.waitFor({ timeout: 10000 }); await pause(500);
  check((await text(area)).includes(c('none')) && (await text(area)).includes(c('past', { count: 1 })), 'nessun viaggio in programma, uno passato');

  await button(area, c('add')).click();
  await field(area, c('title')).fill('Settimana al mare'); await field(area, c('place')).fill('Rimini'); await field(area, c('starts')).fill('2027-07-03'); await field(area, c('ends')).fill('2027-07-10'); await field(area, c('people')).fill('Anna, Giulia'); await save(area);
  const sea = trip('Settimana al mare');
  check(fake.rows('home_trips').length === 2 && (await text(sea)).includes(c('in', { count: 3 })) && (await button(sea, 'Settimana al mare').getAttribute('aria-expanded')) === 'true', 'viaggio salvato e aperto: si parte fra 3 giorni');
  check((await text(sea)).includes('Carta d\'identità, Giulia: scade il 5 lug 2027'), 'la carta d\'identità di Giulia scade prima del ritorno');

  // Prenotazione con il codice.
  await button(sea, c('addBooking')).click();
  await field(sea, c('bookingTitle')).fill('Treno per Rimini'); await field(sea, c('time')).fill('08:15'); await field(sea, c('code')).fill('X7K2PQ'); await field(sea, c('where')).fill('Bologna Centrale'); await save(sea);
  const booking = fake.rows('home_trip_bookings')[0];
  check(booking?.kind === 'train' && booking.on_date === '2027-07-03' && booking.at_time.startsWith('08:15') && (await text(sea)).includes('Codice: X7K2PQ'), 'treno con ora e codice');
  await button(sea, c('copyNamed', { title: 'Treno per Rimini' })).click(); await pause(300);
  check(await page.evaluate(() => navigator.clipboard.readText()) === 'X7K2PQ', 'il codice si copia');

  // Valigia.
  const who = sea.locator('.cards-form label.extra-field').filter({ hasText: new RegExp(`^${c('who')}`) }).locator('select');
  await field(sea, c('addItems')).fill('3 magliette, costume'); await who.selectOption('Giulia'); await button(sea, c('addButton')).click(); await pause(700);
  check(items('Settimana al mare').map(i => `${i.who} ${i.title} ${i.qty}`).join('|') === 'Giulia Magliette 3|Giulia Costume 1' && (await text(sea)).includes('Magliette × 3'), 'due cose insieme per Giulia, con la quantità');
  await button(sea, c('kit.beach')).click(); await pause(700);
  const beach = parseItems(c('kit.beach.items')).length;
  check(items('Settimana al mare').length === 2 + beach - 1, 'lista «Mare»: il costume c\'era già'); await button(sea, c('kit.beach')).click(); await pause(500);
  check(items('Settimana al mare').length === 1 + beach && (await text(toast)).includes(c('nothingNew')), 'due volte non raddoppia');
  await sea.locator('.trip-who label', { hasText: 'Costume' }).locator('input').click(); await pause(500);
  check(items('Settimana al mare').find(i => i.title === 'Costume').packed === true && (await text(sea)).includes(c('progress', { packed: 1, total: 1 + beach })), 'una cosa in valigia');
  await page.route('**/rest/v1/home_trip_items*', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"guasto di prova"}' }) : route.continue());
  await sea.locator('.trip-who label', { hasText: 'Cappello' }).locator('input').click(); await pause(700);
  check(!(await sea.locator('.trip-who label', { hasText: 'Cappello' }).locator('input').isChecked()) && await toast.getAttribute('role') === 'alert', 'spunta non salvata: torna com\'era e lo dice');
  await page.unroute('**/rest/v1/home_trip_items*');
  await button(sea, c('editNamed', { title: 'Magliette' })).click(); await field(sea, c('qty')).fill('5'); await button(sea.locator('.trip-item-form'), c('save')).click(); await pause(600);
  check(items('Settimana al mare').find(i => i.title === 'Magliette').qty === 5, 'da tre a cinque magliette');
  await button(sea, c('deleteNamed', { title: 'Magliette' })).click(); await pause(700); check(!items('Settimana al mare').some(i => i.title === 'Magliette'), 'tolte'); await undo(); check(items('Settimana al mare').find(i => i.title === 'Magliette')?.qty === 5, '«Annulla»: rimesse');
  await sea.locator('label.extra-field').filter({ hasText: new RegExp(`^${c('copyList')}`) }).locator('select').selectOption(OLD); await pause(1000);
  const copied = items('Settimana al mare').filter(i => ['Scarponi', 'Tombola', 'Pipa'].includes(i.title));
  check(copied.map(i => `${i.who}:${i.title}:${i.packed}`).sort().join() === ':Tombola:false,Anna:Scarponi:false', 'dalla lista della montagna: senza le cose dello zio, che non parte');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/viaggi.png`, fullPage: true });
  await button(sea, c('reset')).click(); await ui.confirm(); check(items('Settimana al mare').every(i => !i.packed), 'tolte tutte le spunte, per il ritorno');

  // Eliminato e rimesso.
  const before = items('Settimana al mare').length;
  await button(sea, c('deleteNamed', { title: 'Settimana al mare' })).click(); await ui.confirm();
  check(fake.rows('home_trips').length === 1 && !fake.rows('home_trip_bookings').length, 'viaggio eliminato con tutto il resto'); await undo();
  check(items('Settimana al mare').length === before && fake.rows('home_trip_bookings').length === 1, '«Annulla»: torna tutto');

  // Home, Agenda, ricerca.
  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700);
  check((await text(box)).includes('Partenza: Settimana al mare'), 'in Home la partenza');
  await ui.go(tr('nav.agenda')); await pause(900); const agenda = await ui.main(); check(agenda.includes('Partenza: Settimana al mare') && agenda.includes('Treno per Rimini'), 'nell\'Agenda partenza e treno');
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('Rimini'); await pause(900);
  check(await search.locator('.search-result', { hasText: 'Settimana al mare' }).count() > 0, 'la ricerca lo trova'); await page.keyboard.press('Escape');
  const errors = ui.errors.filter(e => !e.includes('guasto di prova'));
  check(!errors.length, `nessun errore nella pagina${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.trips')); const hisArea = his.page.locator('main .trips'); await hisArea.locator('.trip-who').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('input:not([disabled]), select, form, .icon-button.danger').count() === 0, 'Bruno vede la valigia e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await his.page.screenshot({ path: `${process.env.SCATTI}/viaggi-telefono.png`, fullPage: true });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
