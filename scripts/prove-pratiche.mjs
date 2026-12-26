// Pratiche e documenti (26 dicembre 2026, giro 16; migrate_v103), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 1° febbraio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - ISEE con l'elenco pronto: spunte, un documento in più, tolto e rimesso; consegnata, «Annulla», conclusa;
// - passaporto con l'appuntamento di domani: Home e Agenda; eliminata e rimessa; ricerca; Bruno; telefono; axe.
// Uso: node scripts/prove-pratiche.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';
import { parseDocs } from '../lib/procedures.mjs';

const { check, finish } = checker('Pratiche e documenti');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`procedures.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-01T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_procedures', 'home_procedure_docs', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .procedures'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const undo = async () => { await toast.locator('.toast-action').click(); await pause(900); };
const card = title => area.locator('.trip').filter({ has: page.getByRole('button', { name: title, exact: true }) });
const find = title => fake.rows('home_procedures').find(p => p.title === title), docs = title => fake.rows('home_procedure_docs').filter(d => d.procedure_id === find(title)?.id);

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.procedures')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, c('add')).click(); await field(c('who')).fill('Famiglia'); await field(c('due')).fill('2027-02-06'); await button(area, c('save')).click(); await pause(900);
  const isee = card('ISEE'), total = parseDocs(c('docs.isee')).length;
  check(find('ISEE')?.status === 'todo' && docs('ISEE').length === total && (await text(isee)).includes(c('hint.isee')) && (await text(isee)).includes(c('disclaimer')), `ISEE con i suoi ${total} documenti, dove si fa e l'invito a controllare`);
  await isee.locator('.trip-who label').nth(0).locator('input').click(); await isee.locator('.trip-who label').nth(1).locator('input').click(); await pause(500);
  check(docs('ISEE').filter(d => d.have).length === 2 && (await text(isee)).includes(c('progress', { have: 2, total })), 'due documenti già raccolti');
  await field(c('addDoc')).fill('Delega della nonna'); await button(isee, c('addButton')).click(); await pause(600);
  check(docs('ISEE').length === total + 1, 'un documento in più'); await button(isee, c('deleteNamed', { title: 'Delega della nonna' })).click(); await pause(700); check(docs('ISEE').length === total, 'tolto'); await undo(); check(docs('ISEE').length === total + 1 && (await text(isee)).includes('Delega della nonna'), '«Annulla»: rimesso');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/pratiche.png`, fullPage: true });
  await button(isee, c('to.waitingNamed', { title: 'ISEE' })).click(); await pause(600); check(find('ISEE').status === 'waiting' && (await text(area)).includes(c('group.waiting')), 'consegnata');
  await undo(); check(find('ISEE').status === 'todo', '«Annulla»: di nuovo da preparare');

  await button(area, c('add')).click(); await area.locator('.cards-form select').first().selectOption('passport'); await field(c('who')).fill('Anna'); await field(c('appointment')).fill('2027-02-02'); await field(c('time')).fill('09:30'); await field(c('office')).fill('Questura'); await button(area, c('save')).click(); await pause(900);
  check(find('Passaporto')?.appointment_time.startsWith('09:30') && (await area.locator('.trip h2').allInnerTexts()).map(t => t.trim()).join() === 'Passaporto,ISEE', 'passaporto con l\'appuntamento di domani, prima dell\'ISEE');
  const before = docs('Passaporto').length;
  await button(card('Passaporto'), c('deleteNamed', { title: 'Passaporto' })).click(); await ui.confirm(); check(!find('Passaporto') && !fake.rows('home_procedure_docs').some(d => !fake.rows('home_procedures').some(p => p.id === d.procedure_id)), 'eliminata con i suoi documenti'); await undo(); check(docs('Passaporto').length === before, '«Annulla»: torna con i documenti');
  await button(area, 'ISEE').click(); await pause(300); await button(isee, c('to.doneNamed', { title: 'ISEE' })).click(); await pause(600);
  check(find('ISEE').status === 'done' && find('ISEE').done_on === '2027-02-01' && (await text(area)).includes(c('closed', { count: 1 })), 'conclusa');

  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700); check((await text(box)).includes('Appuntamento: Passaporto') && (await text(box)).includes('09:30') && !(await text(box)).includes('ISEE'), 'in Home l\'appuntamento, non quella conclusa');
  await ui.go(tr('nav.agenda')); await pause(900); check((await ui.main()).includes('Appuntamento: Passaporto'), 'e nell\'Agenda');
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('questura'); await pause(900); check(await search.locator('.search-result', { hasText: 'Passaporto' }).count() > 0, 'la ricerca la trova dall\'ufficio'); await page.keyboard.press('Escape');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.procedures')); const hisArea = his.page.locator('main .procedures'); await hisArea.getByRole('button', { name: 'Passaporto', exact: true }).click(); await his.page.waitForTimeout(600);
  check(await hisArea.locator('input:not([disabled]), form, .icon-button, .btn').count() === 0 && await hisArea.locator('.trip-who li').count() === before, 'Bruno vede i documenti e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
