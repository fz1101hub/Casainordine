// Eventi e bacheca (25 dicembre 2026, giro 14; migrate_v94), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 11 gennaio 2027, casa «Casa Rossi»: Anna (proprietaria), Bruno (può scrivere), Carla (legge).
// - messaggio in alto e con scadenza; Bruno lo trova in Home, lo legge e lo segna; Anna vede chi l'ha letto;
// - il testo lo cambia solo chi scrive; eliminazioni con «Annulla»; messaggi scaduti a parte;
// - cena con chi partecipa, coro ogni settimana, viaggio di più giorni: elenco, Home e Agenda; ore sbagliate;
// - Carla vede tutto, segna che ha letto e non scrive; telefono; axe.
// Uso: node scripts/prove-eventi-bacheca.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Eventi e bacheca');
const tr = (key, params) => translate('it', key, params), b = (key, params) => tr(`board.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-11T06:30:00Z';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org'), carla = person('carla', C, 'carla@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [[A, anna, 'owner'], [B, bruno, 'editor'], [C, carla, 'viewer']].map(([user_id, who, role]) => ({ home_id: HOME, user_id, email: who.email, role, joined_at: '2025-01-01T00:00:00Z' })));
for (const t of ['home_events', 'home_notes', 'home_note_reads', 'home_recycle_bin']) fake.seed(t, []);
fake.seed('home_notes', [{ id: 'a0000000-0000-4000-8000-000000000001', user_id: B, home_id: HOME, author: B, body: 'Vecchio avviso', pinned: false, until_on: '2027-01-05', notified_at: null, edited_at: null, created_at: '2027-01-02T09:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const enter = async (view, who) => { const ok = await view.login(who); await view.page.locator('select.house-switch').selectOption(HOME); await view.page.waitForTimeout(1000); return ok; };
const open = async view => { await view.go(tr('nav.board')); const area = view.page.locator('main .board'); await area.waitFor({ timeout: 10000 }); await view.page.waitForTimeout(600); return area; };
const panels = area => ({ notes: area.locator('section[aria-labelledby="board-notes"]'), events: area.locator('section[aria-labelledby="board-events"]') });
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (box, label) => box.getByLabel(label, { exact: true }), pause = ms => page.waitForTimeout(ms);
const picker = (box, label) => box.locator('label.extra-field').filter({ hasText: new RegExp(`^${label}`) }).locator('select');
const NOTE = 'Domani alle 9 arriva il tecnico';

try {
  check(await enter(ui, anna), 'Anna entra');
  const { notes, events } = panels(await open(ui)), toast = page.locator('.toast');
  const undo = async title => { await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click(); await pause(900); };
  check((await text(notes)).includes(b('expired', { count: 1 })) && !(await notes.locator('.board-note').first().isVisible().catch(() => false)), 'il messaggio scaduto sta a parte');
  await field(notes, b('writeAll')).fill(NOTE); await notes.getByLabel(b('pin'), { exact: true }).check(); await field(notes, b('untilOn')).fill('2027-01-12');
  await button(notes, b('publish')).click(); await pause(700);
  const row = () => fake.rows('home_notes').find(n => n.body.startsWith('Domani'));
  check(row()?.author === A && row().pinned && row().until_on === '2027-01-12' && await field(notes, b('writeAll')).inputValue() === '', 'messaggio pubblicato, in alto e fino a domani');

  // Eventi.
  await button(events, b('addEvent')).click();
  await field(events, b('title')).fill('Cena dai nonni'); await field(events, b('date')).fill('2027-01-16'); await field(events, b('time')).fill('20:00'); await field(events, b('ends')).fill('19:00');
  await button(events, b('save')).click(); await pause(400);
  check((await text(toast)).includes(b('error.times')) && !fake.rows('home_events').length, 'finisce prima di cominciare: non si salva');
  await field(events, b('ends')).fill('22:30'); await field(events, b('place')).fill('Via Po 3'); await events.getByLabel('bruno', { exact: true }).check(); await field(events, b('others')).fill('Nonna, Zio Ugo');
  await button(events, b('save')).click(); await pause(600);
  check(fake.rows('home_events')[0]?.people.join() === 'bruno,Nonna,Zio Ugo' && (await text(events)).includes('20:00–22:30'), 'cena con Bruno, la nonna e lo zio');
  await button(events, b('addEvent')).click();
  await field(events, b('title')).fill('Coro'); await field(events, b('date')).fill('2027-01-04'); await picker(events, b('repeats')).selectOption('week');
  await button(events, b('save')).click(); await pause(600);
  await button(events, b('addEvent')).click();
  await field(events, b('title')).fill('Montagna'); await field(events, b('date')).fill('2027-01-10'); await field(events, b('untilDay')).fill('2027-01-13');
  await button(events, b('save')).click(); await pause(600);
  const order = (await events.locator('.board-event b').allInnerTexts()).join();
  check(order === 'Montagna,Coro,Cena dai nonni' && (await text(events)).includes(b('repeats.week')), 'dal più vicino: il viaggio in corso, il coro di oggi, la cena');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/bacheca.png`, fullPage: true });

  // Bruno: Home, lettura, niente modifiche al testo degli altri.
  const his = await openPage(browser, { fixedTime: NOW });
  await enter(his, bruno);
  const home = his.page.locator('main .home-today'); await home.waitFor({ timeout: 10000 }); await his.page.waitForTimeout(600);
  let t = await text(home);
  check(t.includes(NOTE) && t.includes(tr('home.today.note')) && t.includes('Coro') && t.split('Montagna').length === 2 && t.includes('Cena dai nonni'), 'in Home: il messaggio da leggere, il coro, il viaggio una volta sola e la cena');
  await home.getByRole('button', { name: new RegExp(NOTE) }).click(); await his.page.waitForTimeout(900);
  const hisPanels = panels(his.page.locator('main .board'));
  check(!(await button(hisPanels.notes, b('editNamed', { title: NOTE })).count()) && !(await button(hisPanels.notes, b('deleteNamed', { title: NOTE })).count()), 'il testo di Anna non si cambia e non si elimina');
  await button(hisPanels.notes, b('readNamed', { title: NOTE })).click(); await his.page.waitForTimeout(700);
  check(fake.rows('home_note_reads').length === 1 && fake.rows('home_note_reads')[0].user_id === B, '«Ho letto»');
  await his.go(tr('nav.dashboard')); await his.page.waitForTimeout(1200);
  check(!(await text(his.page.locator('main .home-today'))).includes(NOTE), 'letto: in Home non c\'è più');
  check(!his.errors.length, `nessun errore da Bruno${his.errors.length ? ': ' + his.errors[0] : ''}`);

  // Anna vede chi ha letto; corregge; elimina con «Annulla».
  await ui.go(tr('nav.dashboard')); await open(ui);
  check((await text(notes)).includes(b('readBy', { names: 'bruno' })), 'Anna vede che l\'ha letto Bruno');
  await button(notes, b('editNamed', { title: NOTE })).click(); await notes.locator('.board-note textarea').fill(NOTE + ' della caldaia'); await button(notes, b('save')).click(); await pause(600);
  check(row().body.endsWith('della caldaia'), 'messaggio corretto');
  const title = await notes.locator('.board-note .icon-button.danger').first().getAttribute('aria-label').then(l => l.replace(b('deleteNamed', { title: '' }), ''));
  await notes.locator('.board-note .icon-button.danger').first().click(); await ui.confirm();
  check(!row(), 'messaggio eliminato'); await undo(title);
  check(Boolean(row()) && (await text(notes)).includes(b('readBy', { names: 'bruno' })), '«Annulla»: torna con chi l\'ha letto');
  await button(events, b('deleteNamed', { title: 'Coro' })).click(); await ui.confirm();
  check(!fake.rows('home_events').some(e => e.title === 'Coro'), 'coro eliminato con tutte le volte'); await undo('Coro');
  check(fake.rows('home_events').some(e => e.title === 'Coro' && e.repeats === 'week'), '«Annulla»: torna ogni settimana');

  // Agenda e ricerca.
  await ui.go(tr('nav.agenda')); await pause(1000);
  t = await ui.main();
  check(t.includes('Cena dai nonni') && t.split('Montagna').length === 4 && t.includes(tr('agenda.event.part', { part: 2, total: 4 })), 'nell\'Agenda di questa settimana: il viaggio nei suoi tre giorni, la cena');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog'); await search.locator('input').first().fill('caldaia'); await pause(900);
  check((await text(search)).includes('caldaia'), 'la ricerca trova il messaggio');
  await page.keyboard.press('Escape');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Carla legge soltanto, dal telefono.
  const hers = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await enter(hers, carla); const area = await open(hers), her = panels(area);
  check(!(await area.locator('textarea, .icon-button').count()) && (await text(her.events)).includes('Cena dai nonni'), 'Carla vede tutto e non può scrivere');
  await her.notes.getByRole('button', { name: /^Ho letto/ }).first().click(); await hers.page.waitForTimeout(700);
  check(fake.rows('home_note_reads').some(r => r.user_id === C), 'ma segna che ha letto');
  const wide = await hers.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await hers.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hers.page.screenshot({ path: `${process.env.SCATTI}/bacheca-telefono.png`, fullPage: true });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
