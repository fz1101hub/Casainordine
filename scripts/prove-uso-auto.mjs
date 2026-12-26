// Chi usa l'auto (26 dicembre 2026, giro 17; migrate_v106), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 1° febbraio 2027 alle 10, casa «Casa Rossi» con due veicoli: Anna scrive, Bruno legge.
// - adesso libera o occupata; due che si sovrappongono: avviso mentre si scrive, conferma, segno nell'elenco;
// - ogni settimana, più giorni, modifica, «Annulla»; Home e Agenda; Bruno; telefono; axe.
// Uso: node scripts/prove-uso-auto.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Chi usa l\'auto');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`caruse.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-01T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const PANDA = '9f000000-0000-4000-8000-000000000001', GOLF = '9f000000-0000-4000-8000-000000000002';
fake.seed('home_vehicles', [{ id: PANDA, home_id: HOME, name: 'Panda', plate: '', created_by: A, created_at: '2026-01-02T00:00:00Z' }, { id: GOLF, home_id: HOME, name: 'Golf', plate: '', created_by: A, created_at: '2026-01-01T00:00:00Z' }]);
const book = (n, who, starts_at, ends_at, purpose = '') => ({ id: `9f100000-0000-4000-8000-00000000000${n}`, user_id: B, home_id: HOME, vehicle_id: PANDA, who, purpose, starts_at, ends_at, created_at: '2027-01-20T10:00:00Z' });
fake.seed('home_vehicle_bookings', [book(1, 'Bruno', '2027-02-01T09:00:00', '2027-02-01T11:00:00', 'spesa'), book(2, 'Bruno', '2027-02-02T15:00:00', '2027-02-02T17:00:00'), book(3, 'Bruno', '2027-01-20T15:00:00', '2027-01-20T17:00:00')]);
fake.seed('home_recycle_bin', []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .caruse'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), rows = () => fake.rows('home_vehicle_bookings');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const car = name => area.locator('.car-now li', { hasText: name });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.vehicles')); await area.waitFor({ timeout: 10000 }); await pause(700);
  check((await text(car('Panda'))).includes(c('busy', { who: 'Bruno', until: '11:00' })) && (await text(car('Golf'))).includes(c('free')), 'adesso: la Panda la usa Bruno fino alle 11, la Golf è libera');
  await button(area, c('add')).click(); check(await field(c('who')).inputValue() !== '', 'il nome di chi scrive è già lì');
  await choose(c('vehicle'), PANDA); await field(c('who')).fill('Anna'); await field(c('on')).fill('2027-02-02'); await field(c('from')).fill('16:00'); await field(c('to')).fill('18:30'); await field(c('purpose')).fill('dentista'); await pause(300);
  check((await text(area.locator('form'))).includes(c('clash', { list: 'Bruno, domani, 15:00–17:00' })), 'mentre si scrive: si sovrappone a Bruno');
  await button(area, c('save')).click(); await pause(300); const dialog = page.getByRole('dialog').last(); check((await text(dialog)).includes('Bruno, domani') && rows().length === 3, 'chiede conferma prima di salvare');
  await dialog.getByRole('button', { name: c('saveAnyway') }).click(); await pause(800);
  check(rows().length === 4 && rows().at(-1).starts_at.startsWith('2027-02-02T16:00') && await area.locator('.cards-list .car-clash').count() === 2, 'salvata; le due sovrapposte sono segnate');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/uso-auto.png` });
  await button(area, c('add')).click(); await choose(c('vehicle'), GOLF); await field(c('who')).fill('Anna'); await field(c('on')).fill('2027-02-03'); await field(c('from')).fill('20:00'); await field(c('to')).fill('00:30'); await choose(c('repeat'), '4'); await button(area, c('save')).click(); await pause(800);
  const golf = rows().filter(b => b.vehicle_id === GOLF); check(golf.length === 4 && golf[3].starts_at.startsWith('2027-02-24T20:00') && golf[3].ends_at.startsWith('2027-02-25T00:30'), 'ogni settimana per quattro volte, fino a dopo mezzanotte');
  const mine = 'Anna, domani, 16:00–18:30'; await button(area, c('editNamed', { title: mine })).click(); await field(c('from')).fill('17:00'); await button(area, c('save')).click(); await pause(700); check(await area.locator('.cards-list .car-clash').count() === 0, 'spostata alle 17: non si sovrappone più');
  await button(area, c('deleteNamed', { title: 'Anna, domani, 17:00–18:30' })).click(); await ui.confirm(); check(rows().length === 7, 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(rows().length === 8 && (await text(area)).includes('dentista'), '«Annulla»: torna');
  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700); check((await text(box)).includes(tr('agenda.car.until', { what: 'Panda: Anna', until: '18:30' })), 'in Home si vede chi la usa domani');
  await ui.go(tr('nav.agenda')); await pause(900); check((await ui.main()).includes('Panda: Bruno'), 'e nell\'Agenda');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.vehicles')); const hisArea = his.page.locator('main .caruse'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('add')).count() === 0 && await hisArea.locator('.cards-row').count() === 8, 'Bruno, che legge soltanto, vede tutto e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/uso-auto-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
