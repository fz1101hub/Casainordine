// Aggiunta rapida (25 dicembre 2026, giro 14), nel browser con accesso e il Supabase finto. Giorno fisso: lunedì
// 11 gennaio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - dalla Home: spesa (senza quello che è già in lista), evento, attività; la bolletta apre il modulo già scritto;
// - dalla ricerca, con la frase già scritta; tipo cambiato a mano; messaggio in bacheca; Esc e fuoco;
// - nello spazio personale la spesa non c'è; Bruno non ha il pulsante; telefono; axe.
// Uso: node scripts/prove-aggiunta-rapida.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Aggiunta rapida');
const tr = (key, params) => translate('it', key, params), q = (key, params) => tr(`quick.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-11T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_shopping', [{ id: 's1', home_id: HOME, title: 'Pane', quantity: '1', checked: false, created_by: A, created_at: '2027-01-10T09:00:00Z' }, { id: 's2', home_id: HOME, title: 'Latte', quantity: '1', checked: true, created_by: A, created_at: '2027-01-02T09:00:00Z' }]);
for (const t of ['house_tasks', 'home_events', 'home_notes', 'home_note_reads']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const dialog = page.getByRole('dialog', { name: q('heading') }), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => dialog.getByLabel(label, { exact: true });
const open = async () => { await page.locator('.quick-bar').click(); await dialog.waitFor({ timeout: 8000 }); await pause(300); };
const say = async phrase => { await open(); await field(q('phrase')).fill(phrase); await pause(200); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('.quick-bar').waitFor({ timeout: 10000 });
  await say('latte e pane');
  check(!(await dialog.getByRole('radio', { name: q('type.shopping'), exact: true }).count()) && await button(dialog, q('save.task')).count() === 1, 'nello spazio personale non c\'è la lista della spesa: diventa un\'attività');
  // Con una frase scritta Esc chiede prima di buttarla via (audit del 25 dicembre 2026).
  const ask = page.locator('dialog.app-dialog');
  await page.keyboard.press('Escape'); await ask.waitFor({ timeout: 8000 });
  await button(ask, tr('unsaved.stay')).click(); await pause(400);
  check(await dialog.count() === 1 && await field(q('phrase')).inputValue() === 'latte e pane', 'Esc chiede conferma: «Resta qui» tiene la frase');
  await page.keyboard.press('Escape'); await ask.waitFor({ timeout: 8000 });
  await button(ask, tr('unsaved.discard')).click(); await pause(400);
  check(!(await dialog.count()) && await page.evaluate(() => document.activeElement?.className) === 'quick-bar', 'confermato: si chiude e il fuoco torna al pulsante');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1200);

  // Spesa.
  await say('2 litri di latte, pane e uova');
  check((await dialog.locator('.quick-items li').allInnerTexts()).map(t => t.trim()).join('|') === '2 litri Latte|Pane|Uova' && (await text(dialog)).includes(q('where', { space: 'Casa Rossi' })), 'tre cose, con la quantità e la casa giusta');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/rapida.png` });
  await button(dialog, q('save.shopping')).click(); await pause(900);
  const list = () => fake.rows('home_shopping').filter(r => !r.checked).map(r => `${r.quantity} ${r.title}`).sort().join('|');
  check(list() === '1 Pane|1 Uova|2 litri Latte' && (await text(toast)).includes(q('alreadySome', { count: 1 })), 'il pane c\'era già: aggiunti latte e uova');

  // Evento, con l'ora corretta a mano; compare subito in Home.
  await say('cena dai nonni sabato alle 20');
  check(await field(q('day')).inputValue() === '2027-01-16' && await field(q('time')).inputValue() === '20:00', 'sabato 16 alle 20');
  await field(q('time')).fill('20:30'); await button(dialog, q('save.event')).click(); await pause(1200);
  check(fake.rows('home_events')[0]?.title === 'Cena dai nonni' && fake.rows('home_events')[0].at_time.startsWith('20:30') && fake.rows('home_events')[0].home_id === HOME, 'evento salvato con l\'ora corretta');
  check((await text(page.locator('main .home-today'))).includes('Cena dai nonni'), 'e la Home lo mostra subito');

  // Attività, poi bolletta nel modulo di sempre.
  await say("chiamare l'idraulico domani"); await button(dialog, q('save.task')).click(); await pause(900);
  check(fake.rows('house_tasks')[0]?.title === "Chiamare l'idraulico" && fake.rows('house_tasks')[0].due_date === '2027-01-12', 'attività per domani');
  await say('bolletta gas 82,50 € il 20'); await button(dialog, q('save.bill')).click(); await pause(600);
  const bill = page.locator('.modal[role="dialog"]');
  check(!(await dialog.count()) && await bill.locator('input').first().inputValue() === 'Bolletta gas' && await bill.locator('select').first().inputValue() === 'Gas' && await bill.locator('input[type=date]').first().inputValue() === '2027-01-20' && (await bill.locator('input').nth(2).inputValue()).includes('82,5') && !fake.rows('bills').length, 'la bolletta apre il modulo già scritto, da confermare');
  await bill.getByRole('button', { name: tr('general.cancel'), exact: true }).click(); await pause(300);
  // Una scadenza che non si capisce resta vuota: prima compariva «fra sette giorni», come se fosse stata detta.
  await say('bolletta gas 82,50 €'); await button(dialog, q('save.bill')).click(); await pause(600);
  check(await bill.locator('input[type=date]').first().inputValue() === '', 'senza scadenza detta il campo resta vuoto');
  await bill.getByRole('button', { name: tr('general.cancel'), exact: true }).click(); await pause(300);
  await say('montagna dal 14 al 16 gennaio'); await button(dialog, q('save.event')).click(); await pause(900);
  const trip = fake.rows('home_events').find(e => e.title === 'Montagna');
  check(trip?.on_date === '2027-01-14' && trip.until_on === '2027-01-16', 'evento di più giorni: dal 14 al 16');

  // Dalla ricerca, con il tipo cambiato a mano.
  await page.locator('.search-button').click(); await page.locator('.search-dialog input').fill('domani manca acqua'); await pause(900);
  await page.locator('.search-add').click(); await dialog.waitFor({ timeout: 8000 }); await pause(400);
  check(await field(q('phrase')).inputValue() === 'domani manca acqua', 'dalla ricerca la frase è già scritta');
  await dialog.getByText(q('type.note'), { exact: true }).click(); await button(dialog, q('save.note')).click(); await pause(900);
  check(fake.rows('home_notes')[0]?.body === 'Domani manca acqua' && fake.rows('home_notes')[0].author === A, 'cambiato in messaggio: è in bacheca');
  await button(toast, q('open')).click(); await pause(1000);
  check((await text(page.locator('main .board'))).includes('Domani manca acqua'), '«Apri» porta alla bacheca');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0, `niente scorrimento di lato (${wide})`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(1200);
  await his.page.keyboard.press('Control+k'); await his.page.locator('.search-dialog input').fill('latte'); await his.page.waitForTimeout(900);
  check(!(await his.page.locator('.quick-bar, .search-add').count()), 'chi legge soltanto non ha l\'aggiunta rapida');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
