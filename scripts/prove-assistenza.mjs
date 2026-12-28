// Assistenza a un familiare (28 dicembre 2026, giro 19; migrate_v118), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - visite fisse, una scoperta e una con chi va al lavoro; una segnata fatta con il diario, una saltata, una in più;
// - le cose da portare; Home e Agenda; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-assistenza.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Assistenza a un familiare');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`care.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', id = n => `9e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, at = '2027-01-01T00:00:00Z', NONNA = id(1);
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_care_people', [{ id: NONNA, user_id: A, home_id: HOME, name: 'Nonna Rita', address: 'Via Verdi 3', phone: '02 1234567', doctor: 'Dott. Neri', notes: 'Le chiavi le ha la vicina', created_at: at }]);
const slot = (n, weekday, at_time, who, what) => ({ id: id(n), care_id: NONNA, created_by: A, weekday, at_time, who, what, every_weeks: 1, start_on: '2027-01-01', until_on: null, created_at: at });
fake.seed('home_care_slots', [slot(2, 2, '17:00:00', 'Anna', 'Spesa'), slot(3, 4, '18:00:00', 'Marco', ''), slot(4, 6, null, '', 'Doccia')]);
fake.seed('home_care_notes', [{ id: id(5), care_id: NONNA, created_by: A, care_slot_id: null, on_date: '2027-06-10', at_time: null, who: 'Marco', what: '', state: 'done', diary: 'Un po\' stanca', created_at: at }]);
fake.seed('home_shifts', [{ id: id(6), user_id: A, home_id: HOME, who: 'Marco', label: '', starts_on: '2027-06-14', ends_on: null, slots: ['09:00-13:00', '09:00-13:00', '09:00-13:00', '14:00-22:00', '', '', ''], margin_minutes: 30, created_at: at }]);
for (const t of ['home_care_items', 'home_shift_days', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .care'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), visits = () => fake.rows('home_care_notes'), items = () => fake.rows('home_care_items'), slots = () => fake.rows('home_care_slots');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(800); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1300);
  let home = await ui.main(); check(home.includes(tr('agenda.care.visit', { who: 'Anna', name: 'Nonna Rita' })) && home.includes(tr('agenda.care.nobody', { name: 'Nonna Rita' })) && home.includes(tr('agenda.care.busy', { who: 'Marco', name: 'Nonna Rita', until: '22:00' })), 'nella Home: oggi va Anna, sabato nessuno, giovedì Marco lavora');
  await ui.go(tr('nav.care')); await area.locator('.care-person').waitFor({ timeout: 10000 }); await pause(700); let all = await text(area);
  check(all.includes(c('alone', { count: 5 })) && all.includes(c('needed')) && all.includes(c('busy', { who: 'Marco', until: '22:00' })) && await area.locator('a[href="tel:021234567"]').count() === 1, 'nessuno da cinque giorni, una visita scoperta, una con chi lavora, il telefono');
  await button(area, c('changeNamed', { name: 'Nonna Rita, sab 19 giu' })).click(); await field(c('who')).fill('Bruno'); await save(); check(visits().some(v => v.on_date === '2027-06-19' && v.who === 'Bruno' && v.care_slot_id === id(4) && v.what === 'Doccia' && v.state === 'open') && !(await text(area)).includes(c('needed')), 'sabato va Bruno, solo per questa volta');
  await button(area, c('markDoneNamed', { name: 'Nonna Rita, mar 15 giu' })).click(); check(await field(c('who')).inputValue() === 'Anna', 'chi va è già scritto'); await field(c('diaryField')).fill('Sta bene.\nHa mangiato.');
  let axe = await ui.axe(); check(!axe.length, `modulo: axe ${axe.join(', ') || 'nessun problema'}`); await save(); all = await text(area); check(visits().some(v => v.on_date === '2027-06-15' && v.state === 'done' && v.diary === 'Sta bene.\nHa mangiato.') && all.includes('Sta bene. Ha mangiato.') && !all.includes(c('alone', { count: 5 })) && all.includes(c('shares', { limit: 30, list: 'Anna 1, Marco 1' })), 'fatta: nel diario, con quante visite ha fatto ognuno');
  await button(area, c('skipNamed', { name: 'Nonna Rita, gio 17 giu' })).click(); await pause(700); check(visits().some(v => v.on_date === '2027-06-17' && v.state === 'skipped'), 'giovedì si salta'); await toast.locator('.toast-action').click(); await pause(900); check(!visits().some(v => v.on_date === '2027-06-17'), '«Annulla»: torna la visita fissa');
  await button(area, c('addVisit')).click(); await field(c('day')).fill('2027-06-16'); await field(c('who')).fill('Anna'); await field(c('time')).fill('10:00'); await save(); check(visits().some(v => v.on_date === '2027-06-16' && v.care_slot_id === null && v.at_time.startsWith('10:00')), 'una visita in più domani');
  await field(c('addItem')).fill('Latte, lampadina del bagno'); await button(area, c('addButton')).click(); await pause(900); check(items().length === 2, 'due cose da portare'); await area.getByLabel('Latte', { exact: true }).click(); await pause(800); check(items().find(i => i.title === 'Latte').done_on === '2027-06-15' && (await text(area)).includes(c('itemsDone', { count: 1 })), 'il latte è portato');
  axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/assistenza.png` });
  await area.locator('details summary', { hasText: 'Visite fisse' }).click(); await button(area, c('addSlot')).click(); await field(c('who')).fill('Marco'); await area.locator('label.extra-field', { hasText: c('weekday') }).locator('select').selectOption('7'); await area.locator('label.extra-field', { hasText: c('every') }).locator('select').selectOption('2'); await save(); check(slots().length === 4 && slots()[3].weekday === 7 && slots()[3].every_weeks === 2, 'una domenica sì e una no, Marco');
  await area.locator('details summary', { hasText: 'Visite fisse' }).click().catch(() => {}); if (!(await button(area, c('deleteNamed', { name: 'Nonna Rita, giovedì' })).isVisible())) await area.locator('details summary', { hasText: 'Visite fisse' }).click(); await button(area, c('deleteNamed', { name: 'Nonna Rita, giovedì' })).click(); await pause(800); check(slots().length === 3, 'tolta la visita fissa del giovedì'); await toast.locator('.toast-action').click(); await pause(900); check(slots().length === 4, '«Annulla»: torna');
  await ui.go(tr('nav.agenda')); await pause(1300); check((await ui.main()).includes(tr('agenda.care.visit', { who: 'Bruno', name: 'Nonna Rita' })), 'nell\'Agenda: sabato va Bruno'); await ui.go(tr('nav.care')); await area.locator('.care-person').waitFor(); await pause(700);
  await button(area, c('deleteNamed', { name: 'Nonna Rita' })).click(); await ui.confirm(); check(fake.rows('home_care_people').length === 0 && visits().length === 0, 'eliminata con tutto'); await toast.locator('.toast-action').click(); await pause(1200); check(fake.rows('home_care_people').length === 1 && visits().length === 4 && slots().length === 4 && items().length === 2, '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.care')); const hisArea = his.page.locator('main .care'); await hisArea.locator('.care-person').waitFor({ timeout: 10000 }); await his.page.waitForTimeout(700);
  check(await hisArea.locator('button').count() === 0 && (await text(hisArea)).includes('Ha mangiato'), 'Bruno legge il diario e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  const mine = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }); await mine.login(anna); await mine.page.locator('select.house-switch').selectOption(HOME); await mine.page.waitForTimeout(800); await mine.go(tr('nav.care')); await mine.page.locator('main .care-person').waitFor({ timeout: 10000 }); await mine.page.waitForTimeout(700); const wider = await mine.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await mine.axe(); check(wider <= 0 && !axe.length, `Anna sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wider}`); if (process.env.SCATTI) await mine.page.locator('main .care').screenshot({ path: `${process.env.SCATTI}/assistenza-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
