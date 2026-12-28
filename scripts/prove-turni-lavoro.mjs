// Turni di lavoro e chi va a prendere i figli (27 dicembre 2026, giro 18; migrate_v113), nel browser con accesso e il
// Supabase finto. Giorno fisso: lunedì 14 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - nella pagina «Turni di lavoro» la settimana di Anna; nella pagina della scuola chi non può accompagnare o prendere Luca;
// - martedì ci va Bruno; dopo una notte Bruno dorme; Home; chi legge soltanto; telefono; axe. Il mese è in prove-turni-mese.mjs.
// Uso: node scripts/prove-turni-lavoro.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Turni di lavoro');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`shifts.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-14T07:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const S = '9e000000-0000-4000-8000-000000000010';
fake.seed('home_students', [{ id: S, user_id: A, home_id: HOME, name: 'Luca', school: 'Rodari', class_name: '3B', contact: '', term_start: null, term_end: null, notes: '', created_at: '2026-09-01T00:00:00Z' }]);
fake.seed('home_student_slots', [1, 2, 3, 4, 5].map(weekday => ({ id: `9e000000-0000-4000-8000-00000000002${weekday}`, student_id: S, created_by: A, kind: 'school', weekday, title: '', subjects: '', starts: '08:15:00', ends: '16:30:00', place: '', bring: '', takes: 'Bruno', collects: 'Anna', from_on: null, until_on: null, created_at: '2026-09-01T00:00:00Z' })));
for (const t of ['home_shifts', 'home_shift_days', 'home_shift_types', 'home_shift_leaves', 'home_shift_swaps', 'home_student_rides', 'home_student_events', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .shifts'), pause = ms => page.waitForTimeout(ms), shifts = () => fake.rows('home_shifts');
const button = (box, name) => box.getByRole('button', { name, exact: true });
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.school')); await area.waitFor({ timeout: 10000 }); await pause(600);
  check((await text(area)).includes(c('link')), 'senza turni la scuola spiega a che cosa servono'); await button(area, c('open')).click(); const roster = page.locator('main .roster'); await roster.waitFor({ timeout: 10000 }); await pause(600);
  const form = roster.locator('form.cards-form').first(), field2 = label => form.getByLabel(label, { exact: true }), hours = async (name, from, to) => { await field2(c('startOf', { day: name })).fill(from); await field2(c('endOf', { day: name })).fill(to); };
  await button(roster, c('add')).click(); await field2(c('who')).fill('Anna'); await form.locator('label.extra-field', { hasText: c('repeat') }).locator('select').selectOption('1'); await hours('lunedì', '08:30', '16:00'); await hours('martedì', '09:00', '18:00'); await button(form, c('sameNamed', { day: 'mercoledì' })).click(); await button(form, c('save')).click(); await pause(900);
  check(JSON.stringify(shifts()[0]?.slots) === JSON.stringify(['08:30-16:00', '09:00-18:00', '09:00-18:00', '', '', '', '']) && shifts()[0].starts_on === '2027-05-31' && shifts()[0].roster === false, `la settimana di Anna (${JSON.stringify(shifts()[0])})`);
  await button(roster.locator('.roster-people'), c('add')).click(); await field2(c('who')).fill('Bruno'); await form.locator('label.extra-field', { hasText: c('repeat') }).locator('select').selectOption('days'); await field2(c('cycleDays')).fill('4'); await field2(c('fromCycle')).fill('2027-06-14'); await hours('Giorno 1', '06:00', '14:00'); await hours('Giorno 3', '22:00', '06:00'); await field2(tr('roster.sleep')).fill('13:00'); await button(form, c('save')).click(); await pause(900);
  check(shifts().length === 2 && JSON.stringify(shifts()[1].slots) === JSON.stringify(['06:00-14:00', '', '22:00-06:00', '']) && shifts()[1].sleep_until === '13:00', 'il giro di quattro giorni di Bruno, con la notte');
  await ui.go(tr('nav.school')); await area.waitFor({ timeout: 10000 }); await pause(900);
  let all = await text(area); check(all.includes(c('problemTake', { who: 'Bruno', from: '06:00', name: 'Luca' })) && all.includes(c('problemCollect', { who: 'Anna', until: '18:00', name: 'Luca' })), `lunedì Bruno è già al lavoro, martedì Anna non fa in tempo (${all.slice(0, 420)})`);
  check(all.includes('giovedì 17 giu, 08:15') && all.includes(c('asleepTake', { who: 'Bruno', until: '13:00', name: 'Luca' })), 'giovedì, dopo la notte, Bruno dorme');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/turni.png` });
  await button(area, c('goesNamed', { person: 'Bruno', name: 'Luca', date: 'martedì 15 giu' })).click(); await pause(900);
  const ride = fake.rows('home_student_rides')[0]; check(ride?.on_date === '2027-06-15' && ride.collects === 'Bruno' && ride.takes === 'Bruno' && !(await text(area)).includes('martedì 15 giu, 16:30'), 'martedì va Bruno, solo per quel giorno');
  await ui.go(tr('nav.dashboard')); await pause(1400); check((await ui.main()).includes(tr('agenda.shift.take', { who: 'Bruno', name: 'Luca' })), 'nella Home: chi accompagna Luca?');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.school')); const hisArea = his.page.locator('main .shifts'); await hisArea.locator('.shift-problems').waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  check(await hisArea.locator('.shift-problems button').count() === 0 && (await text(hisArea)).includes('Bruno'), 'Bruno vede chi manca e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/turni-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
