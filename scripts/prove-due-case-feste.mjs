// Figli con due case, feste e cose da portare (28 dicembre 2026, giro 20; migrate_v123), nel browser con accesso e il Supabase
// finto. Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - i genitori, la scuola e il cambio all'uscita; Natale, Capodanno e Pasqua con un tocco; una vacanza;
// - le cose da portare; l'anno in numeri; la pagina della scuola con chi accompagna; Home; «Annulla»; telefono; axe.
// Uso: node scripts/prove-due-case-feste.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Figli con due case, feste e cose da portare');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`custody.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T07:00:00Z', S = '9e000000-0000-4000-8000-000000000010';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_students', [{ id: S, user_id: A, home_id: HOME, name: 'Luca', school: 'Rodari', class_name: '3B', contact: '', term_start: null, term_end: null, notes: '', created_at: '2026-09-01T00:00:00Z' }]);
fake.seed('home_student_slots', [1, 2, 3, 4, 5].map(weekday => ({ id: `9e000000-0000-4000-8000-00000000002${weekday}`, student_id: S, created_by: A, kind: 'school', weekday, title: '', subjects: '', starts: '08:15:00', ends: '16:30:00', place: '', bring: '', takes: '', collects: '', from_on: null, until_on: null, created_at: '2026-09-01T00:00:00Z' })));
for (const t of ['home_custody', 'home_custody_days', 'home_custody_costs', 'home_custody_periods', 'home_custody_items', 'home_custody_requests', 'home_custody_log', 'home_custody_support', 'home_custody_payments', 'home_shifts', 'home_shift_days', 'home_student_rides', 'home_student_events', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .custody'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), plans = () => fake.rows('home_custody'), periods = () => fake.rows('home_custody_periods'), items = () => fake.rows('home_custody_items');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (label, box = area) => box.getByLabel(label, { exact: true }), choose = (label, value, box = area) => box.locator('label.extra-field').filter({ hasText: label }).locator('select').first().selectOption(value), panel = id => area.locator(`section[aria-labelledby="${id}"]`), view = async v => { await area.locator('.custody-views').getByRole('button', { name: new RegExp(`^${c('view.' + v)}`) }).click(); await pause(250); }, save = async box => { await button(box, c('save')).click(); await pause(900); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.custody')); await area.waitFor({ timeout: 10000 }); await pause(900);
  await button(area, c('add')).click(); check(await field(c('children')).inputValue() === 'Luca', 'propone il figlio della scuola');
  await field(c('homeA')).fill('Mamma'); await field(c('homeB')).fill('Papà'); await field(c('starts')).fill('2027-06-07'); await field(c('swapTime')).fill('18:00'); await field(c('parentOf', { home: 'Mamma' })).fill('Anna'); await field(c('parentOf', { home: 'Papà' })).fill('Marco'); await area.getByLabel(c('rides')).check(); await area.getByLabel(c('swapSchool')).check(); await save(area);
  const plan = plans()[0]; check(plan?.parent_a === 'Anna' && plan.parent_b === 'Marco' && plan.rides === true && plan.swap_school === true && plan.here === 'a' && plan.nights.length === 14, `il calendario, con i genitori (${JSON.stringify(plan)})`);
  let where = await text(panel('custody-month')); check(where.includes(c('tonight', { home: 'Papà' })) && where.includes(c('next', { date: 'lunedì 21 giugno', home: 'Mamma' })) && where.includes(c('atSchoolBy', { time: '16:30', parent: 'Anna' })), `il prossimo cambio è all'uscita da scuola (${where.slice(0, 260)})`);
  // Feste con un tocco, una vacanza, una modifica.
  const feasts = panel('custody-periods'); await button(feasts, c('addCommon')).click(); await pause(900);
  check(periods().length === 3 && periods().every(p => p.custody_id === plan.id) && periods().find(p => p.name === 'Natale')?.from_on === '2027-12-24' && periods().find(p => p.name === 'Pasqua')?.from_offset === -3 && (await text(feasts)).includes(c('periodNext', { when: '24 dic – 30 dic 2027', home: 'Papà' })), `Natale, Capodanno e Pasqua, un anno per uno (${await text(feasts)})`);
  await button(feasts, c('addPeriod')).click(); await field(c('periodName'), feasts).fill('Mare'); await field(c('periodFrom'), feasts).fill('2027-06-26'); await field(c('periodTo'), feasts).fill('2027-07-04'); await choose(c('periodWho'), 'b', feasts); await save(feasts);
  check(periods().find(p => p.name === 'Mare')?.rule === 'once' && periods().find(p => p.name === 'Mare').even_place === 'b' && (await text(panel('custody-month'))).includes(c('feastsShown', { names: 'Mare' })), 'due settimane al mare: si vedono nel calendario');
  check(await panel('custody-month').locator('.custody-feast').count() === 5, 'cinque notti di giugno al mare');
  await button(feasts, c('editNamed', { name: 'Natale' })).click(); await choose(c('evenYears'), 'b', feasts); await save(feasts); check(periods().find(p => p.name === 'Natale').even_place === 'b' && periods().find(p => p.name === 'Natale').odd_place === 'a', 'Natale al contrario');
  // Le cose da portare.
  const bag = panel('custody-bag'); await button(bag, c('addItem')).click(); await field(c('item'), bag).fill('Apparecchio'); await save(bag); check(items()[0]?.place === 'b' && items()[0].follows === true && (await text(panel('custody-month'))).includes(c('bring', { what: 'Apparecchio' })), 'l\'apparecchio va con lui: si vede nel prossimo cambio');
  await button(bag, c('addItem')).click(); await field(c('item'), bag).fill('Divisa'); await choose(c('itemWhere'), 'a', bag); await save(bag); check((await text(bag)).includes(c('left', { home: 'Papà', what: 'Divisa' })), 'la divisa è rimasta dalla mamma'); await button(bag, c('arrived')).click(); await pause(800); check(items().every(i => i.place === 'b') && !(await text(bag)).includes('altra casa'), 'ora le ha con sé');
  await button(bag, c('moveNamed', { name: 'Divisa', home: 'Mamma' })).click(); await pause(700); check(items().find(i => i.title === 'Divisa').place === 'a', 'spostata');
  await button(bag, c('deleteNamed', { name: 'Divisa' })).click(); await pause(700); check(items().length === 1, 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(items().length === 2, '«Annulla»: torna');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/due-case-feste.png` });
  await view('more'); check(/Mamma: \d+ notti/.test(await text(panel('custody-year'))), `l'anno in numeri (${(await text(panel('custody-year'))).slice(0, 160)})`);
  axe = await ui.axe(); check(!axe.length, `numeri e impostazioni, axe: ${axe.join(', ') || 'nessun problema'}`);
  // Scuola e Home.
  await ui.go(tr('nav.school')); await page.locator('main .school-days').waitFor({ timeout: 10000 }); await pause(900); const lessons = await text(page.locator('main .school-days')); check((lessons.match(/accompagna Marco/g) || []).length === 4 && (lessons.match(/Anna/g) || []).length === 1, `da martedì accompagna Marco (${lessons.slice(0, 200)})`);
  await page.locator('main').getByRole('button', { name: tr('school.nextWeek'), exact: true }).click(); await pause(900); const monday = await text(page.locator('main .school-day').first()); check(monday.includes('Marco') && monday.includes('Anna'), `lunedì 21 uno lo porta e l'altra lo prende (${monday})`);
  await page.clock.setFixedTime(new Date('2027-06-20T07:00:00Z')).catch(() => {}); await page.reload(); await pause(2500); await page.locator('select.house-switch').selectOption(HOME).catch(() => {}); await ui.go(tr('nav.dashboard')); await pause(1500); const home = await ui.main(); check(home.includes(tr('agenda.custody', { children: 'Luca', home: 'Mamma' })) && home.includes('Apparecchio'), 'la sera prima, nella Home: il cambio con le cose da portare');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const phone = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await phone.login(bruno); await phone.page.locator('select.house-switch').selectOption(HOME); await phone.page.waitForTimeout(800);
  await phone.go(tr('nav.custody')); const seen = phone.page.locator('main .custody'); await seen.locator('.custody-month').waitFor({ timeout: 10000 }); await phone.page.waitForTimeout(800);
  const words = await text(seen); check(words.includes('Mare') && words.includes('Apparecchio') && await seen.getByRole('button', { name: c('addItem'), exact: true }).count() === 0 && await seen.locator('.custody-month button').count() === 0, 'Bruno guarda e non cambia niente');
  const wide = await phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await phone.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await seen.screenshot({ path: `${process.env.SCATTI}/due-case-feste-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
