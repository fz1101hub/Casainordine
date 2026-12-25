// Scuola e attività dei figli (25 dicembre 2026, giro 13; migrate_v92), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 11 gennaio 2027, casa «Casa Rossi»; Anna può scrivere, Bruno legge soltanto.
// - due figli senza account, orario di cinque giorni, nuoto; la settimana con chi accompagna;
// - il cambio di un giorno solo e «Come al solito»; verifica, gita, chiusura per tutti; date sbagliate;
// - Home, Agenda e ricerca; «Annulla» su attività e figlio; Bruno dal telefono vede senza pulsanti; axe.
// Uso: node scripts/prove-scuola-figli.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Scuola e attività');
const tr = (key, params) => translate('it', key, params), s = (key, params) => tr(`school.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-11T06:30:00Z';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_students', 'home_student_slots', 'home_student_rides', 'home_student_events', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .school'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const panel = name => area.locator('section.extra-panel', { has: page.getByRole('heading', { name, exact: true, level: 2 }) });
const button = (box, name) => box.getByRole('button', { name, exact: true });
const save = async box => { await button(box, s('save')).click(); await pause(600); };
const picker = (box, label) => box.locator('label.extra-field').filter({ hasText: new RegExp(`^${label}`) }).locator('select');
const fill = async (box, fields) => { for (const [label, value, select] of fields) { if (select) { await picker(box, label).selectOption(value); continue; } const f = box.getByLabel(label, { exact: true }); if (typeof value === 'boolean') await f.setChecked(value); else await f.fill(value); } };
const undo = async title => { await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click(); await pause(900); };
const today = area.locator('.school-today');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.school')); await area.waitFor({ timeout: 10000 }); await pause(500);
  for (const name of ['Giulia', 'Marco']) { await button(area, s('addStudent')).click(); await fill(area, [[s('name'), name], [s('school'), 'Primaria Rodari']]); await save(area); }
  check(fake.rows('home_students').length === 2 && fake.rows('home_students').every(r => r.home_id === HOME && r.user_id === A), 'due figli, senza account');

  // Orario: cinque giorni insieme, poi le materie e la tuta del lunedì.
  const giulia = panel('Giulia');
  await button(giulia, `${s('addDay')}, Giulia`).click();
  await fill(giulia, [[s('starts'), '16:20'], [s('ends'), '08:20'], [s('takes'), 'Papà'], [s('collects'), 'Nonna']]); await save(giulia);
  check((await text(toast)).includes(s('error.times')) && !fake.rows('home_student_slots').length, 'finisce prima di iniziare: non si salva');
  await fill(giulia, [[s('starts'), '08:20'], [s('ends'), '16:20']]); await save(giulia);
  check(fake.rows('home_student_slots').map(r => r.weekday).sort().join() === '1,2,3,4,5', 'cinque giorni di scuola in una volta');
  await button(giulia, s('editNamed', { title: 'lunedì' })).click();
  await fill(giulia, [[s('subjects'), 'Italiano, Motoria'], [s('bring'), 'Tuta']]); await save(giulia);
  await button(giulia, `${s('addActivity')}, Giulia`).click();
  await fill(giulia, [[s('activity'), 'Nuoto'], ['lunedì', true], ['giovedì', true], [s('starts'), '17:30'], [s('ends'), '18:15'], [s('place'), 'Piscina'], [s('takes'), 'Nonna'], [s('collects'), 'Mamma']]); await save(giulia);
  let t = await text(today);
  check(t.includes('08:20–16:20') && t.includes('Italiano, Motoria') && t.includes(s('bringShown', { what: 'Tuta' })) && t.indexOf('08:20') < t.indexOf('17:30') && t.includes(s('collectsShown', { person: 'Mamma' })), 'oggi: scuola con la tuta, poi nuoto, con chi accompagna e chi va a prendere');

  // Un giorno solo.
  const swim = today.locator('.school-activity');
  await swim.getByRole('button', { name: /^Cambia chi accompagna: Nuoto, Giulia/ }).click();
  await fill(swim, [[s('collects'), 'Zia Pina']]); await save(swim);
  check((await text(swim)).includes('Zia Pina') && (await text(swim)).includes(s('onlyToday')) && fake.rows('home_student_rides').length === 1 && fake.rows('home_student_rides')[0].on_date === '2027-01-11', 'oggi va a prendere zia Pina, solo oggi');
  await button(area, s('nextWeek')).click(); await pause(300);
  check(!(await text(area.locator('.school-days'))).includes('Zia Pina') && (await area.locator('.school-activity').count()) === 2, 'la settimana dopo è come al solito');
  await button(area, s('thisWeek')).click(); await pause(300);

  // Verifica, gita e chiusura.
  const events = panel(s('events'));
  await button(events, s('addEvent')).click();
  await fill(events, [[s('what'), 'Storia, i Romani'], [s('date'), '2027-01-14'], [s('time'), '10:00'], [s('remind'), '3', true]]); await save(events);
  await button(events, s('addEvent')).click();
  await fill(events, [[s('forWhom'), '', true], [s('kind'), 'closed', true], [s('what'), 'Ponte'], [s('date'), '2027-01-15'], [s('untilDay'), '2027-01-13']]); await save(events);
  check((await text(toast)).includes(s('error.until')), 'chiusura che finisce prima di iniziare: non si salva');
  await fill(events, [[s('untilDay'), '2027-01-16'], [s('stopsActivities'), true]]); await save(events);
  const rows = fake.rows('home_student_events');
  check(rows.length === 3 && rows.filter(r => r.kind === 'closed' && r.stops_activities).length === 2 && rows.find(r => r.kind === 'test').remind_days === 3, 'verifica per Giulia, chiusura per tutti e due');
  const friday = area.locator('.school-day').nth(4);
  check((await text(friday)).includes('Ponte') && !(await text(friday)).includes('08:20'), 'venerdì niente lezioni');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/scuola.png`, fullPage: true });
  await button(events, s('doneNamed', { title: 'Storia, i Romani' })).click(); await pause(500);
  check(rows.find(r => r.kind === 'test').done_on === '2027-01-11', 'verifica segnata come fatta');
  await toast.getByRole('button', { name: tr('undo.action'), exact: true }).click(); await pause(500);
  check(fake.rows('home_student_events').find(r => r.kind === 'test').done_on === null, '«Annulla»: di nuovo in arrivo');

  // Home, Agenda, ricerca.
  await ui.go(tr('nav.dashboard'));
  const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700);
  t = await text(box);
  check(t.includes(tr('agenda.school.lessons', { what: 'Giulia' })) && t.includes(tr('agenda.school.bring', { what: 'Tuta' })) && t.includes(tr('agenda.school.collects', { person: 'Zia Pina' })) && t.includes(tr('agenda.school.test', { what: 'Storia, i Romani' })), 'in Home: scuola con la tuta, nuoto con zia Pina e la verifica di giovedì');
  await ui.go(tr('nav.agenda')); await pause(900);
  check((await ui.main()).includes(tr('agenda.school.test', { what: 'Storia, i Romani' })), 'la verifica è nell\'Agenda');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog');
  await search.locator('input').first().fill('Motoria'); await pause(900);
  check((await text(search)).includes('Italiano, Motoria'), 'la ricerca trova la materia');
  await page.keyboard.press('Escape'); await pause(300);

  // Eliminazioni con «Annulla».
  await ui.go(tr('nav.school')); await area.waitFor(); await pause(700);
  await button(giulia, s('deleteNamed', { title: 'Nuoto · lunedì' })).click(); await ui.confirm();
  check(fake.rows('home_student_slots').filter(r => r.kind === 'activity').length === 1 && !(await text(today)).includes('Nuoto'), 'nuoto del lunedì eliminato');
  await undo('Nuoto · lunedì');
  check((await text(today)).includes('Zia Pina'), '«Annulla»: torna con il cambio di oggi');
  await button(swim, 'Cambia chi accompagna: Nuoto, Giulia, ' + (await swim.getByRole('button').first().getAttribute('aria-label')).split(', ').slice(2).join(', ')).click();
  await button(swim, s('usual')).click(); await pause(600);
  check(!fake.rows('home_student_rides').length && (await text(swim)).includes('Mamma'), '«Come al solito»: di nuovo la mamma');
  await button(giulia, s('deleteNamed', { title: 'Giulia' })).click(); await ui.confirm();
  check(fake.rows('home_students').length === 1 && !fake.rows('home_student_slots').length, 'figlia eliminata con il suo orario');
  await undo('Giulia');
  check(fake.rows('home_students').length === 2 && fake.rows('home_student_slots').length === 7 && (await text(today)).includes('08:20–16:20'), '«Annulla»: tutto come prima');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Bruno legge soltanto, dal telefono.
  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.school'));
  const hisArea = his.page.locator('main .school'); await hisArea.locator('.school-today .school-item').first().waitFor({ timeout: 10000 });
  check((await hisArea.locator('.icon-button.danger, .btn-primary, .school-item .btn').count()) === 0 && (await text(hisArea)).includes('Nuoto'), 'Bruno vede la settimana e non ha pulsanti per cambiarla');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0, `sul telefono niente scorrimento di lato (${wide})`);
  if (process.env.SCATTI) { await his.page.screenshot({ path: `${process.env.SCATTI}/scuola-telefono.png` }); }
  axe = await his.axe();
  check(!axe.length, `axe sul telefono: ${axe.join(', ') || 'nessun problema'}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
